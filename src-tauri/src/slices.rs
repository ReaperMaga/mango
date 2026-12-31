//! The disk of an Orchestrator run in slices, for runs this window drives (`slice_op`): one Node helper per operation, the
//! coordinator's own script with `--slices` (`app/coordinator/sliceDisk.ts`), in the project folder. What it does there and
//! what holds then is said in that file; here a helper is started, timed and ended.
//!
//! - The request goes in an environment variable, the script on standard input: nothing of it is on a command line. (In a
//!   remote environment the request does travel on ssh's, like every other call there.)
//! - A cancelled helper is asked first (SIGTERM): it ends its command with everything that started and finishes Git work.
//!   What is still there after a while is killed as a tree. So is everything when Mango goes, and Windows does that
//!   itself when Mango crashes (`lsp::tree`). Elsewhere the helper notices that its parent is gone.

use std::collections::{HashMap, VecDeque};
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde_json::Value;
use tauri::{AppHandle, State, Window};

use crate::coordinator::SCRIPT;
use crate::envs::{self, hosts, ssh};
use crate::lsp::tree::Tree;

/// What the helper can do (`DiskOps` in `app/slices/contract.ts`).
const OPS: &[&str] = &["look", "rules", "begin", "open", "gather", "revert", "restore", "run", "seal", "land", "picture", "close", "tidy"];
/// What this computer may ask of a remote environment, whose coordinator does the rest itself.
const REMOTE_OPS: &[&str] = &["look", "close", "tidy"];
/// Windows takes no longer variable.
const MAX_REQUEST: usize = 32_000;
/// A picture of 10 MB in base64, and some room.
const MAX_ANSWER: u64 = 24 * 1024 * 1024;
const MAX_REASON: u64 = 64 * 1024;
/// `LIMITS.commandMs` in `app/slices/contract.ts`.
const COMMAND_LIMIT_MS: u64 = 15 * 60_000;
/// For what only asks, and for what copies or checks out files (`GIT_FILES_LIMIT_MS` in `sliceDisk.ts`).
const ASK_LIMIT: Duration = Duration::from_secs(180);
const FILES_LIMIT: Duration = Duration::from_secs(30 * 60);
const ASKS: &[&str] = &["look", "rules", "seal", "picture"];
/// How long a helper that was asked to end has: its command's five seconds, and putting the copy back.
const END_GRACE: Duration = Duration::from_secs(10);
/// How many ids are remembered to tell an early cancel from a late one.
const MAX_REMEMBERED: usize = 128;
const NEEDS_NODE: &str = "Runs need Node 20 or newer on this computer. Install it, then try again.";
const REQUEST: &str = "MANGO_SLICES_REQUEST";

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// One call: whether it was cancelled, and its processes once they run.
#[derive(Default)]
struct Job {
    owner: String,
    cancelled: AtomicBool,
    tree: Mutex<Option<Arc<Tree>>>,
}

#[derive(Default)]
struct Jobs {
    /// Mango is exiting: nothing starts any more.
    closed: bool,
    by_id: HashMap<String, Arc<Job>>,
    /// Cancels for ids not seen yet: they can overtake the async `slice_op`.
    cancelled_early: VecDeque<String>,
}

#[derive(Default)]
pub struct SlicesState(Mutex<Jobs>);

impl SlicesState {
    fn begin(&self, owner: &str, id: &str) -> Result<Arc<Job>, String> {
        let mut jobs = lock(&self.0);
        if jobs.closed {
            return Err("Mango is closing.".into());
        }
        if let Some(at) = jobs.cancelled_early.iter().position(|i| i == id) {
            jobs.cancelled_early.remove(at);
            return Err(CANCELLED.into());
        }
        if jobs.by_id.contains_key(id) {
            return Err("This operation is already running.".into());
        }
        let job = Arc::new(Job { owner: owner.to_string(), ..Job::default() });
        jobs.by_id.insert(id.to_string(), job.clone());
        Ok(job)
    }

    fn end(&self, id: &str) {
        lock(&self.0).by_id.remove(id);
    }

    /// Only raises the flag: the thread that waits for the helper does the rest.
    fn cancel(&self, id: &str) {
        let mut jobs = lock(&self.0);
        if let Some(job) = jobs.by_id.get(id) {
            job.cancelled.store(true, Ordering::Relaxed);
            return;
        }
        jobs.cancelled_early.push_back(id.to_string());
        if jobs.cancelled_early.len() > MAX_REMEMBERED {
            jobs.cancelled_early.pop_front();
        }
    }

    /// A window closed or loaded its page anew: nobody waits for its operations any more.
    pub fn window_gone(&self, owner: &str) {
        for job in lock(&self.0).by_id.values().filter(|j| j.owner == owner) {
            job.cancelled.store(true, Ordering::Relaxed);
        }
    }

    /// Mango exits: no time to ask.
    pub fn kill_all(&self) {
        let jobs = {
            let mut jobs = lock(&self.0);
            jobs.closed = true;
            jobs.by_id.values().cloned().collect::<Vec<_>>()
        };
        for job in jobs {
            job.cancelled.store(true, Ordering::Relaxed);
            // Taken out first: killing waits for `ps`, and must not hold up a helper that is just starting.
            let tree = lock(&job.tree).clone();
            if let Some(tree) = tree {
                tree.kill();
            }
        }
    }

    fn closed(&self) -> bool {
        lock(&self.0).closed
    }
}

const CANCELLED: &str = "Cancelled.";

fn valid_id(id: &str) -> Result<(), String> {
    let ok = !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    ok.then_some(()).ok_or_else(|| "Bad operation id.".into())
}

/// The request as the helper gets it, when it is one. Its values are checked there.
fn checked(request: &Value, remote: bool) -> Result<(String, Duration), String> {
    let op = request["op"].as_str().unwrap_or_default();
    if !OPS.contains(&op) {
        return Err("Mango does not know this operation.".into());
    }
    if remote && !REMOTE_OPS.contains(&op) {
        return Err("A run in an environment works there by itself.".into());
    }
    let run = request["run"].as_str().unwrap_or_default();
    if run.is_empty() || run.len() > 48 || !run.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Bad run id.".into());
    }
    let data = request.to_string();
    if data.len() > MAX_REQUEST {
        return Err("This is too much for one step. Shorten the command or the message.".into());
    }
    Ok((data, limit(request)))
}

/// The helper ends a command at its limit by itself; five minutes more are for getting the copy ready and back.
fn limit(request: &Value) -> Duration {
    let op = request["op"].as_str().unwrap_or_default();
    if op != "run" {
        return if ASKS.contains(&op) { ASK_LIMIT } else { FILES_LIMIT };
    }
    let asked = request["limitMs"].as_u64().unwrap_or(COMMAND_LIMIT_MS).min(COMMAND_LIMIT_MS);
    Duration::from_millis(asked) + Duration::from_secs(5 * 60)
}

/// Asks the helper to end by itself. Windows has no way to ask.
#[cfg(unix)]
fn ask(pid: u32, _tree: &Tree) {
    if let Ok(pid) = libc::pid_t::try_from(pid) {
        if pid > 1 {
            // SAFETY: plain syscall. The caller has not heard of the helper's end yet, so the pid is still its own.
            unsafe { libc::kill(pid, libc::SIGTERM) };
        }
    }
}
#[cfg(not(unix))]
fn ask(_pid: u32, tree: &Tree) {
    tree.kill();
}

/// Everything a pipe gives, `max` bytes of it kept: a helper that says too much must not hang on a full pipe.
fn drain(mut from: impl Read + Send + 'static, max: u64) -> std::thread::JoinHandle<(Vec<u8>, bool)> {
    std::thread::spawn(move || {
        let mut kept = Vec::new();
        let _ = from.by_ref().take(max).read_to_end(&mut kept);
        let more = std::io::copy(&mut from, &mut std::io::sink()).unwrap_or(0);
        (kept, more > 0)
    })
}

/// One operation in `dir`, to its end. Blocks.
fn help(state: &SlicesState, job: &Job, node: &Path, dir: &str, data: &str, limit: Duration) -> Result<Value, String> {
    let mut cmd = Command::new(node);
    cmd.current_dir(dir).args(["--input-type=module", "-", "--slices"]).env(REQUEST, data).env_remove("NODE_OPTIONS");
    if let Some(path) = crate::bin::augmented_path(None) {
        cmd.env("PATH", path);
    }
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    crate::bin::hide_console(&mut cmd);
    let (mut child, tree) = Tree::spawn(&mut cmd).map_err(|e| format!("The helper could not be started: {e}"))?;
    let tree = Arc::new(tree);
    let pid = child.id();
    *lock(&job.tree) = Some(tree.clone());
    // `kill_all` may have looked before the tree was there.
    if state.closed() {
        tree.kill();
    }

    let mut stdin = child.stdin.take().expect("piped");
    let answer = drain(child.stdout.take().expect("piped"), MAX_ANSWER);
    let reason = drain(child.stderr.take().expect("piped"), MAX_REASON);
    // A helper that ends early does not read all of it: its exit says why.
    std::thread::spawn(move || {
        let _ = stdin.write_all(SCRIPT.as_bytes());
    });
    let (tell, ended) = mpsc::channel::<std::io::Result<ExitStatus>>();
    let waiting = tree.clone();
    std::thread::spawn(move || {
        let _ = tell.send(waiting.wait(&mut child));
    });

    let start = Instant::now();
    let mut asked: Option<Instant> = None;
    let mut killed = false;
    let mut late = false;
    let status = loop {
        match ended.recv_timeout(Duration::from_millis(30)) {
            Ok(status) => break status.map_err(|e| e.to_string())?,
            Err(mpsc::RecvTimeoutError::Disconnected) => return Err("The helper stopped unexpectedly.".into()),
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
        match asked {
            None if job.cancelled.load(Ordering::Relaxed) || start.elapsed() > limit => {
                late = !job.cancelled.load(Ordering::Relaxed);
                ask(pid, &tree);
                asked = Some(Instant::now());
            }
            Some(since) if !killed && since.elapsed() > END_GRACE => {
                tree.kill();
                killed = true;
            }
            _ => {}
        }
    };
    let (reason, _) = reason.join().unwrap_or_default();
    let (answer, cut) = answer.join().unwrap_or_default();
    if !status.success() {
        if job.cancelled.load(Ordering::Relaxed) {
            return Err(CANCELLED.into());
        }
        if late {
            return Err("This took too long and was ended. Try again.".into());
        }
        if too_old(node) {
            return Err(NEEDS_NODE.into());
        }
        let reason: String = String::from_utf8_lossy(&reason).trim().chars().take(600).collect();
        return Err(if reason.is_empty() { "The helper stopped unexpectedly.".into() } else { reason });
    }
    if cut {
        return Err("The answer was too large.".into());
    }
    serde_json::from_slice(&answer).map_err(|_| "The helper's answer could not be read.".into())
}

/// Asked only after a failure: a Node that is too old does not even read the script.
fn too_old(node: &Path) -> bool {
    let mut cmd = Command::new(node);
    crate::bin::hide_console(&mut cmd);
    let Ok(out) = cmd.arg("--version").stdin(Stdio::null()).output() else { return false };
    major(&String::from_utf8_lossy(&out.stdout)).is_some_and(|v| v < 20)
}

fn major(version: &str) -> Option<u32> {
    version.trim().trim_start_matches('v').split('.').next()?.parse().ok()
}

fn remote(app: &AppHandle, at: envs::EnvFolder, data: String, limit: Duration) -> Result<Value, String> {
    let host = hosts::get(app, &at.host_id)?;
    let argv = ["node", "--input-type=module", "-", "--slices"].map(String::from);
    let inner = ssh::as_agent(Some(&at.dir), &[(REQUEST.into(), data)], &argv);
    let line = ssh::in_instance(&host, &at.instance, ssh::Mode::Batch, &inner)?;
    let out = ssh::run_input(&host, &line, SCRIPT.as_bytes().to_vec(), limit)?;
    serde_json::from_str(out.trim()).map_err(|_| "The environment's answer could not be read.".into())
}

/// One disk operation of a run in slices for the project at `path` (see `slice_op` in `app/types/ipc.ts`).
#[tauri::command]
pub async fn slice_op(app: AppHandle, window: Window, state: State<'_, SlicesState>, path: String, id: String, request: Value) -> Result<Value, String> {
    valid_id(&id)?;
    let folder = envs::parse_env_path(&path).transpose()?;
    let (data, limit) = checked(&request, folder.is_some())?;
    if folder.is_none() && !Path::new(&path).is_absolute() {
        return Err("Choose a project folder.".into());
    }
    let job = state.begin(window.label(), &id)?;
    let result = envs::blocking(move || match folder {
        Some(at) => remote(&app, at, data, limit),
        None => {
            use tauri::Manager;
            if !Path::new(&path).is_dir() {
                return Err("The project folder does not exist any more.".into());
            }
            let node = crate::bin::find("node").ok_or(NEEDS_NODE)?;
            help(&app.state::<SlicesState>(), &job, &node, &path, &data, limit)
        }
    })
    .await;
    state.end(&id);
    result
}

/// Ends an operation with every process it started. Returns at once; `slice_op` answers when they are gone.
/// Synchronous on purpose: it must not fall behind the operation it is for.
#[tauri::command]
pub fn slice_op_cancel(state: State<'_, SlicesState>, id: String) -> Result<(), String> {
    valid_id(&id)?;
    state.cancel(&id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn checks_the_request() {
        let ok = |r: Value, remote| checked(&r, remote).is_ok();
        assert!(ok(json!({ "op": "look", "run": "o-1" }), false));
        assert!(ok(json!({ "op": "look", "run": "o-1" }), true));
        assert!(ok(json!({ "op": "tidy", "run": "o-1", "keep": [] }), true));
        for op in ["run", "land", "open", "gather", "begin", "picture", "rules"] {
            assert!(ok(json!({ "op": op, "run": "o-1" }), false), "{op}");
            assert!(!ok(json!({ "op": op, "run": "o-1" }), true), "{op}");
        }
        assert!(!ok(json!({ "op": "format", "run": "o-1" }), false));
        assert!(!ok(json!({ "run": "o-1" }), false));
        for run in ["", "../x", "a b", &"x".repeat(49)] {
            assert!(!ok(json!({ "op": "look", "run": run }), false), "{run}");
        }
        assert!(!ok(json!({ "op": "gather", "run": "o-1", "message": "x".repeat(MAX_REQUEST) }), false));
        for id in ["", "a b", "a/b", &"x".repeat(65)] {
            assert!(valid_id(id).is_err(), "{id}");
        }
        assert!(valid_id("3f2a-1").is_ok());
    }

    #[test]
    fn gives_a_command_its_time() {
        for op in ["look", "rules", "seal", "picture"] {
            assert_eq!(limit(&json!({ "op": op })), ASK_LIMIT, "{op}");
        }
        for op in ["begin", "open", "gather", "revert", "restore", "land", "close", "tidy"] {
            assert_eq!(limit(&json!({ "op": op })), FILES_LIMIT, "{op}");
        }
        assert_eq!(limit(&json!({ "op": "run", "limitMs": 5000 })), Duration::from_secs(305));
        assert_eq!(limit(&json!({ "op": "run", "limitMs": u64::MAX })), Duration::from_secs(20 * 60));
        assert_eq!(limit(&json!({ "op": "run" })), Duration::from_secs(20 * 60));
        assert_eq!((major("v20.1.0\n"), major("v9.0.0"), major("nonsense")), (Some(20), Some(9), None));
    }

    #[test]
    fn cancels_early_late_and_by_window() {
        let state = SlicesState::default();
        state.cancel("a");
        assert_eq!(state.begin("main", "a").err().as_deref(), Some(CANCELLED));
        let job = state.begin("main", "a").unwrap();
        assert!(state.begin("main", "a").is_err());
        let other = state.begin("w-1", "b").unwrap();
        state.window_gone("main");
        assert!(job.cancelled.load(Ordering::Relaxed) && !other.cancelled.load(Ordering::Relaxed));
        state.end("a");
        state.cancel("b");
        assert!(other.cancelled.load(Ordering::Relaxed));
        state.kill_all();
        assert!(state.begin("main", "c").is_err());
    }

    /// The real script in a real repository. `None` without Git or Node 20: nothing to test with there.
    #[cfg(unix)]
    struct Real {
        dir: std::path::PathBuf,
        node: std::path::PathBuf,
    }
    #[cfg(unix)]
    impl Real {
        fn new() -> Option<Real> {
            let node = crate::bin::find("node").filter(|n| !too_old(n))?;
            crate::bin::find("git")?;
            let parent = std::env::temp_dir().join(format!("mango-slices-{}", uuid::Uuid::new_v4()));
            let dir = parent.join("app");
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("a.txt"), "a\n").unwrap();
            for args in [&["init", "-q"][..], &["add", "-A"], &["-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "start"]] {
                let mut cmd = Command::new("git");
                crate::bin::hide_console(&mut cmd);
                assert!(cmd.args(args).current_dir(&dir).status().unwrap().success());
            }
            Some(Real { dir, node })
        }
        fn op(&self, state: &SlicesState, id: &str, request: Value) -> Result<Value, String> {
            let (data, limit) = checked(&request, false)?;
            let job = state.begin("main", id)?;
            let result = help(state, &job, &self.node, self.dir.to_str().unwrap(), &data, limit);
            state.end(id);
            result
        }
    }
    #[cfg(unix)]
    impl Drop for Real {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(self.dir.parent().unwrap());
        }
    }

    #[cfg(unix)]
    fn gone(pid: i32) -> bool {
        let deadline = Instant::now() + Duration::from_secs(5);
        while Instant::now() < deadline {
            // SAFETY: signal 0 only asks whether the process is there.
            let there = unsafe { libc::kill(pid, 0) } == 0;
            let zombie = std::fs::read_to_string(format!("/proc/{pid}/stat")).is_ok_and(|s| s.contains(") Z "));
            if !there || zombie {
                return true;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        false
    }

    /// Starts a command with children in a helper, ends it with `end`, and expects nothing to be left.
    #[cfg(unix)]
    fn ends_with_its_children(end: fn(&SlicesState)) {
        let Some(real) = Real::new() else { return };
        let state = SlicesState::default();
        let look = real.op(&state, "look", json!({ "op": "look", "run": "o-1" })).unwrap();
        assert_eq!(look["dirty"], 0);
        let branch = look["branch"].as_str().unwrap();
        let copy = real.op(&state, "open", json!({ "op": "open", "run": "o-1", "place": "s", "branch": branch })).unwrap();
        let refused = real.op(&state, "bad", json!({ "op": "open", "run": "o-1", "place": "S", "branch": branch }));
        assert_eq!(refused.unwrap_err(), "This is no name for a copy of the project.");

        let pids = real.dir.join("pids");
        let command = format!("sleep 300 & echo $! > '{0}'; (trap '' TERM; sleep 300) & echo $! >> '{0}'; echo done >> '{0}'; wait", pids.display());
        let run = json!({ "op": "run", "run": "o-1", "place": "s", "commit": null, "command": command, "limitMs": 60_000 });
        std::thread::scope(|scope| {
            let running = scope.spawn(|| real.op(&state, "run", run));
            let deadline = Instant::now() + Duration::from_secs(30);
            let children: Vec<i32> = loop {
                assert!(Instant::now() < deadline && !running.is_finished(), "the command did not start");
                let text = std::fs::read_to_string(&pids).unwrap_or_default();
                if text.contains("done") {
                    break text.lines().filter_map(|l| l.parse().ok()).collect();
                }
                std::thread::sleep(Duration::from_millis(20));
            };
            assert_eq!(children.len(), 2);
            end(&state);
            assert_eq!(running.join().unwrap().unwrap_err(), CANCELLED);
            for pid in children {
                assert!(gone(pid), "{pid} is still there");
            }
        });
        assert!(Path::new(copy["path"].as_str().unwrap()).join("a.txt").exists());
    }

    #[cfg(unix)]
    #[test]
    fn a_cancelled_command_ends_with_its_children() {
        ends_with_its_children(|state| state.cancel("run"));
    }

    #[cfg(unix)]
    #[test]
    fn everything_ends_when_mango_goes() {
        ends_with_its_children(SlicesState::kill_all);
    }
}
