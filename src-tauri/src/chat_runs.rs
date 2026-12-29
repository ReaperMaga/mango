//! Chats of remote projects run inside their environment by themselves: a small Node program there (the runner,
//! `app/chatRunner/`, built into `resources/chat-runner.mjs`) drives the agent's CLI and writes the turn's events to a
//! file. So a turn goes on with Mango closed, offline or on another computer, until the agent is done or the user stops
//! it. This module puts the runner there, starts a run, attaches to one again from where this computer stopped reading
//! it, and stops one; the lines themselves are the frontend's (`app/agents/relay.ts`), over `agent_write` and the
//! `agent://…` events.
//!
//! In the environment, under the agent user's home:
//!
//! ```text
//! ~/.local/share/mango/chat/runner-<hash>.mjs   the runner, one file per version
//! ~/.local/share/mango/chat/node/               a Node.js of its own, only where the environment has none
//! ~/.cache/mango/runs/<run id>/                 the run (`agent_proc::remote::RUN_SCRIPT`): its output, who has it
//! ```
//!
//! A provider's key goes to the runner in the first line of its input (the coordinator's handoff, see
//! `coordinator.rs`): never on a command line or in a file. The scripts are fixed (`resources/chat-run/`, shared with
//! the phone), and every value from the webview is checked and reaches them only as an argument.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, State};

use crate::agent_proc::{binary_for, remote, AgentProcState, Entry};
use crate::envs::{self, hosts, ssh, EnvHost, EnvRemote};

const RUNNER: &str = include_str!("../resources/chat-runner.mjs");
const CLAIM: &str = include_str!("../resources/chat-run/claim.sh");
/// These four start with `node.sh`, which finds the Node.js to use.
const PREPARE: &str = concat!(include_str!("../resources/chat-run/node.sh"), include_str!("../resources/chat-run/prepare.sh"));
const UPLOAD: &str = concat!(include_str!("../resources/chat-run/node.sh"), include_str!("../resources/chat-run/upload.sh"));
const INSTALL: &str = concat!(include_str!("../resources/chat-run/node.sh"), include_str!("../resources/chat-run/install.sh"));
const LAUNCH: &str = concat!(include_str!("../resources/chat-run/node.sh"), include_str!("../resources/chat-run/launch.sh"));

/// How long an environment found ready is taken to be so without asking.
const READY_FOR: Duration = Duration::from_secs(10 * 60);

#[derive(Default)]
pub struct ChatRunsState {
    ready: Mutex<HashMap<(String, String), Instant>>,
}

impl ChatRunsState {
    fn ready(&self) -> std::sync::MutexGuard<'_, HashMap<(String, String), Instant>> {
        self.ready.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// The runner's version: the start of its hash.
fn runner_hash() -> String {
    Sha256::digest(RUNNER.as_bytes()).iter().take(6).map(|b| format!("{b:02x}")).collect()
}

/// A device's id as the run's folder keeps it.
fn valid_device(id: &str) -> Result<(), String> {
    let ok = !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    ok.then_some(()).ok_or_else(|| "Bad device id.".into())
}

/// `sh -c <script> mango-chat <args…>`, as [`remote::start_line`] takes a program.
fn program(script: &str, args: &[&str]) -> Vec<String> {
    // include_str! preserves Windows line endings, so sh would read `do\r` instead of `do`.
    let mut argv = vec!["-c".into(), script.replace("\r\n", "\n"), "mango-chat".into()];
    argv.extend(args.iter().map(|s| s.to_string()));
    argv
}

/// The master-side argv of one of the scripts as the agent user, in a login shell (its PATH decides which Node.js).
fn script_line(host: &EnvHost, instance: &str, script: &str, args: &[&str]) -> Result<Vec<String>, String> {
    envs::valid_instance(instance)?;
    let mut inner = vec!["sh".to_string()];
    inner.extend(program(script, args));
    ssh::in_instance(host, instance, ssh::Mode::Batch, &ssh::as_agent(None, &[], &inner))
}

/// The last thing a script said: a login profile may print before it.
fn answer(out: &str) -> &str {
    out.lines().rev().map(str::trim).find(|l| !l.is_empty()).unwrap_or("")
}

/// Make sure the runner can run there. `Ok(Some(reason))`: it cannot, and the chat runs the way it did before.
fn prepare(host: &EnvHost, instance: &str) -> Result<Option<String>, String> {
    let hash = runner_hash();
    let said = ssh::run(host, &script_line(host, instance, PREPARE, &[&hash])?, Duration::from_secs(30))?;
    let has = |what: &str| said.lines().any(|l| l.trim() == what);
    if !has("node=yes") {
        let line = script_line(host, instance, INSTALL, &[])?;
        // Its own connection: a download holds up nothing else.
        if let Err(e) = ssh::run_alone(host, &line, Duration::from_secs(300)) {
            return Ok(Some(e.trim_start_matches("Mango: ").to_string()));
        }
    }
    if !has("runner=yes") {
        let line = script_line(host, instance, UPLOAD, &[&hash])?;
        ssh::run_input(host, &line, RUNNER.as_bytes().to_vec(), Duration::from_secs(120))?;
    }
    Ok(None)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRunStarted {
    /// What the run's events and `agent_write` name it by here.
    id: Option<String>,
    /// Why the environment cannot run chats by itself.
    unavailable: Option<String>,
}

/// Start a turn's runner in the chat's folder. What it is to do goes over `agent_write`.
#[tauri::command]
pub async fn chat_run_start(
    app: AppHandle,
    state: State<'_, AgentProcState>,
    runs: State<'_, ChatRunsState>,
    remote: EnvRemote,
    run_id: String,
    agent: String,
    cwd: String,
) -> Result<ChatRunStarted, String> {
    let name = binary_for(&agent)?;
    let place = (remote.host_id.clone(), remote.instance.clone());
    let known = runs.ready().get(&place).is_some_and(|t| t.elapsed() < READY_FOR);
    let (app2, instance, id) = (app.clone(), remote.instance.clone(), run_id.clone());
    let made = envs::blocking(move || {
        let host = hosts::get(&app2, &remote.host_id)?;
        let mut providers = serde_json::Map::new();
        if crate::providers::is_provider(&agent) {
            providers.insert(agent.clone(), crate::providers::handoff_entry(&app2, &agent)?);
        }
        let start = remote::start_line(&host, &instance, &cwd, None, &id, "sh", &program(LAUNCH, &[&runner_hash()]))?;
        if !known {
            if let Some(why) = prepare(&host, &instance)? {
                return Ok(Err(why));
            }
        }
        Ok(Ok((host, start, format!("{}\n", json!({ "v": 1, "providers": providers })))))
    })
    .await?;
    let (host, start, handoff) = match made {
        Ok(m) => m,
        Err(why) => return Ok(ChatRunStarted { id: None, unavailable: Some(why) }),
    };
    if !known {
        runs.ready().insert(place.clone(), Instant::now());
    }
    let key = uuid::Uuid::new_v4().to_string();
    let run = remote::Run { host, instance: place.1, id: run_id };
    let live = Arc::new(remote::Live::new(app, run, name, key.clone(), true));
    state.procs().insert(key.clone(), Entry::Remote(live.clone()));
    // The handoff goes first: the frontend has not got the id yet.
    if let Err(e) = live.begin(start).and_then(|_| live.write(handoff.into_bytes())) {
        live.kill();
        state.procs().remove(&key);
        return Err(e);
    }
    Ok(ChatRunStarted { id: Some(key), unavailable: None })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRunClaim {
    /// `mine`, `held` (another device has it) or `gone`.
    state: &'static str,
    /// With `mine`, unless only the state was asked for: as in [`ChatRunStarted`].
    id: Option<String>,
}

fn claimed(out: &str) -> Result<&'static str, String> {
    match answer(out) {
        "mine" => Ok("mine"),
        "held" => Ok("held"),
        "gone" => Ok("gone"),
        _ => Err("The environment's answer about the chat's run was not understood.".into()),
    }
}

/// Take a run for this device (`force`: whoever has it) and follow its output from byte `out`.
#[tauri::command]
pub async fn chat_run_attach(
    app: AppHandle,
    state: State<'_, AgentProcState>,
    remote: EnvRemote,
    run_id: String,
    device: String,
    out: u64,
    force: bool,
) -> Result<ChatRunClaim, String> {
    remote::valid_run_id(&run_id)?;
    valid_device(&device)?;
    let (app2, id, instance) = (app.clone(), run_id.clone(), remote.instance.clone());
    let (host, said) = envs::blocking(move || {
        let host = hosts::get(&app2, &remote.host_id)?;
        let line = script_line(&host, &remote.instance, CLAIM, &[&id, &device, if force { "yes" } else { "no" }])?;
        let said = claimed(&ssh::run(&host, &line, Duration::from_secs(30))?)?;
        Ok((host, said))
    })
    .await?;
    if said != "mine" {
        return Ok(ChatRunClaim { state: said, id: None });
    }
    let key = uuid::Uuid::new_v4().to_string();
    let live = Arc::new(remote::Live::new(app, remote::Run { host, instance, id: run_id }, "sh", key.clone(), true));
    state.procs().insert(key.clone(), Entry::Remote(live.clone()));
    if let Err(e) = live.join(out) {
        state.procs().remove(&key);
        return Err(e);
    }
    Ok(ChatRunClaim { state: said, id: Some(key) })
}

/// The device a run belongs to now, or nothing when it is not there.
const HOLDER: &str = r#"cat "$HOME/.cache/mango/runs/$1/by" 2>/dev/null; echo ok"#;

#[tauri::command]
pub async fn chat_run_holder(app: AppHandle, remote: EnvRemote, run_id: String) -> Result<Option<String>, String> {
    remote::valid_run_id(&run_id)?;
    envs::blocking(move || {
        let host = hosts::get(&app, &remote.host_id)?;
        let said = ssh::run(&host, &script_line(&host, &remote.instance, HOLDER, &[&run_id])?, Duration::from_secs(30))?;
        let mut lines = said.lines().rev().map(str::trim).skip(1);
        Ok(lines.next().filter(|l| valid_device(l).is_ok()).map(String::from))
    })
    .await
}

/// Stop following a run; it goes on. Its queued lines are dropped.
#[tauri::command]
pub async fn chat_run_leave(state: State<'_, AgentProcState>, id: String) -> Result<(), String> {
    let mut procs = state.procs();
    if let Some(Entry::Remote(live)) = procs.get(&id) {
        if live.stays {
            live.kill();
            procs.remove(&id);
        }
    }
    Ok(())
}

/// End a run in its environment. An error: it may still be running there (out of reach).
#[tauri::command]
pub async fn chat_run_stop(app: AppHandle, remote: EnvRemote, run_id: String) -> Result<(), String> {
    remote::valid_run_id(&run_id)?;
    envs::blocking(move || {
        let run = remote::Run { host: hosts::get(&app, &remote.host_id)?, instance: remote.instance, id: run_id };
        envs::valid_instance(&run.instance)?;
        run.stop(Duration::from_secs(30))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn host() -> EnvHost {
        serde_json::from_value(json!({ "id": "h", "name": "Lab", "ssh": "me@lab", "incusRemote": "os1" })).unwrap()
    }

    #[test]
    fn windows_line_endings_are_removed_from_the_script_only() {
        let script = "for c in node; do\r\n  echo \"$c\"\r\ndone\r\n";
        assert_eq!(
            program(script, &["a\r\nb"]),
            ["-c", "for c in node; do\n  echo \"$c\"\ndone\n", "mango-chat", "a\r\nb"]
        );
    }

    #[test]
    fn a_run_starts_through_the_run_script() {
        let argv = remote::start_line(&host(), "dev", "/home/agent/app", None, "r-1", "sh", &program(LAUNCH, &["abc"])).unwrap();
        let l = ssh::line(&argv);
        assert!(l.contains(" MANGO_RUN=r-1 bash -lc "), "{l}");
        assert!(l.contains("mango /home/agent/app sh -c "), "{l}");
        assert!(l.ends_with("' mango-chat abc"), "{l}");
        // Room for Windows' command line limit (32,767 characters).
        assert!(ssh::windows_length(&argv) < 24_000, "{}", ssh::windows_length(&argv));
    }

    #[test]
    fn answers() {
        assert_eq!(claimed("Welcome\nmine\n").unwrap(), "mine");
        assert_eq!(claimed("held\n\n").unwrap(), "held");
        assert!(claimed("mine or not").is_err());
        assert!(valid_device("c-12ab").is_ok());
        assert!(valid_device("a b").is_err() && valid_device("").is_err() && valid_device("$(x)").is_err());
        assert_eq!(runner_hash().len(), 12);
    }
}
