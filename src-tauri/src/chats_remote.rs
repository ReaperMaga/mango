//! Chats of remote projects, kept inside their environment too, so every computer that
//! opens the environment sees them (`app/utils/remoteChats.ts` decides what to send).
//!
//! The local chat history (`chats.rs`) stays the working copy; this is the shared one. It
//! lives in the agent user's home inside the instance, one folder per environment:
//!
//! ```text
//! ~/.local/share/mango/chats/<id>.json   the chat, as the frontend's JSON
//! ~/.local/share/mango/chats/<id>.at     its revision (when it was last saved there, ms): listing reads only these
//! ~/.local/share/mango/chats/<id>.gone   deleted: empty, kept so other computers drop it too
//! ```
//!
//! Orchestrator runs of remote projects are kept the same way, beside them, in a folder of their own
//! (`app/utils/remoteRuns.ts` decides what to send, and who may drive a run):
//!
//! ```text
//! ~/.local/share/mango/runs/<id>.json    the run, in an envelope naming the computer driving it
//! ~/.local/share/mango/runs/<id>.at      its revision
//! ~/.local/share/mango/runs/<id>.gone    deleted
//! ~/.local/share/mango/runs/<id>.history/<rev>.json   earlier copies (checkpoints), the newest 40
//! ~/.local/share/mango/runs/<id>.tip     the newest event of the copy the coordinator last saved
//! ```
//!
//! A run's save (`RUN_PUT`) differs from a chat's: one writer at a time (a lock the coordinator takes too, so checking
//! the revision and writing are one step), refused (`busy`) while the run's coordinator is alive (only it writes the
//! run then: Pause, Stop and messages go through its control file and inbox), and the copy it replaces is kept as a
//! checkpoint when the newest one is ten minutes older, or when it was the coordinator's. Keep
//! `app/coordinator/shared.ts` in step. Deleting one (`RUN_REMOVE`) is refused in the same way while its coordinator is alive.
//!
//! The phone app reads and writes `chats/` only (`mobile/src/remote/`): `runs/` is never in its way.
//!
//! Each command is one fixed `sh` script run as the agent user over the environment's
//! shared SSH connection; ids are checked here and reach the scripts only as arguments.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::envs::{hosts, valid_instance, AGENT_HOME};
use crate::git::{blocking, lossy, EnvAt, Output, LOCAL_TIMEOUT};

/// A larger answer than this is refused rather than half read.
const FETCH_CAP: usize = 512 * 1024 * 1024;
const MAX_IDS: usize = 500;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteChatEntry {
    pub id: String,
    /// The saved copy's revision (when it was saved, ms); `None`: the chat was deleted.
    pub rev: Option<i64>,
    /// Only meaningful for a running envelope whose driver is the environment.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub coordinator_gone: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RemotePut {
    /// Saved.
    Ok,
    /// Not saved: the copy there changed since `base` (another computer saved it).
    Stale,
    /// Not saved: the chat was deleted elsewhere.
    Gone,
    /// Not saved (runs only): the run's coordinator is alive in the environment and drives it, or another save held it.
    Busy,
}

/// What a folder keeps: chats, or Orchestrator runs. Picks the folder in the scripts (fixed words, never input).
#[derive(Debug, Clone, Copy, PartialEq)]
enum Kind {
    Chats,
    Runs,
}

impl Kind {
    fn noun(self) -> &'static str {
        match self {
            Kind::Chats => "chats",
            Kind::Runs => "Orchestrator runs",
        }
    }
    /// `script` for this kind's folder: the chats' scripts with `runs` for `chats` in the folder's path.
    fn script(self, script: &str) -> String {
        match self {
            Kind::Chats => script.to_string(),
            Kind::Runs => script.replace("/.local/share/mango/chats\"", "/.local/share/mango/runs\""),
        }
    }
}

fn valid_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err(format!("{id:?} is not a chat id."));
    }
    Ok(())
}

fn env_at(app: &AppHandle, host_id: &str, instance: &str) -> Result<EnvAt, String> {
    valid_instance(instance)?;
    Ok(EnvAt { host: hosts::get(app, host_id)?, instance: instance.to_string(), dir: AGENT_HOME.to_string() })
}

/// Run `script` with `args` as `$1…` (and `stdin`) in the instance; a failure is an error.
fn sh(env: &EnvAt, kind: Kind, script: &str, args: &[String], stdin: Option<Vec<u8>>, cap: usize, timeout: Duration) -> Result<Output, String> {
    let script = kind.script(script);
    let mut argv: Vec<String> = ["sh", "-c", script.as_str(), "sh"].map(String::from).to_vec();
    argv.extend(args.iter().cloned());
    let out = env.run_plain(&[], &argv, stdin, cap, timeout)?;
    if out.truncated {
        return Err(format!("The {} saved in {} are too large to read.", kind.noun(), env.instance));
    }
    if !out.ok() {
        return Err(format!("Could not reach the {} saved in {}: {}", kind.noun(), env.instance, out.error("The command")));
    }
    Ok(out)
}

const LIST: &str = r#"
d="$HOME/.local/share/mango/chats"
[ -d "$d" ] || exit 0
cd "$d" || exit 1
for f in *.at; do [ -f "$f" ] && { printf '%s ' "${f%.at}"; head -n 1 -- "$f"; }; done
for f in *.gone; do [ -f "$f" ] && printf '%s -\n' "${f%.gone}"; done
exit 0
"#;

/// Sample liveness even when the revision hasn't moved. Like RUN_PUT, respect either
/// live pid or a fresh heartbeat. A new handoff gets 90 s to start its coordinator.
/// Use the server's clock and file times, since desktop revision clocks can differ.
const RUN_LIST: &str = r#"
d="$HOME/.local/share/mango/runs"
c="$HOME/.local/share/mango/coordinator"
[ -d "$d" ] || exit 0
cd "$d" || exit 1
now=$(date +%s) || exit 1
gone() {
  for file in "$f" "$c/$id.alive"; do
    [ -f "$file" ] || continue
    modified=$(stat -c %Y -- "$file" 2>/dev/null) || return 1
    [ $((now - modified)) -ge 90 ] || return 1
  done
  for file in "$c/$id.owner" "$HOME/.cache/mango/runs/coord-$id/pid"; do
    [ -f "$file" ] || continue
    pid=$(head -n 1 -- "$file") || return 1
    case "$pid" in ''|*[!0-9]*) continue ;; esac
    if kill -0 "$pid" 2>/dev/null; then return 1; fi
  done
  return 0
}
for f in *.at; do
  [ -f "$f" ] || continue
  id=${f%.at}
  rev=$(head -n 1 -- "$f") || continue
  marker=
  if gone; then marker=" gone"; fi
  printf '%s %s%s\n' "$id" "$rev" "$marker"
done
for f in *.gone; do [ -f "$f" ] && printf '%s -\n' "${f%.gone}"; done
exit 0
"#;

fn parse_list(text: &str) -> Vec<RemoteChatEntry> {
    let mut out: Vec<RemoteChatEntry> = Vec::new();
    for line in text.lines() {
        let Some((id, at)) = line.split_once(' ') else { continue };
        if valid_id(id).is_err() {
            continue;
        }
        let gone = at.strip_suffix(" gone");
        let rev = match gone.unwrap_or(at).trim() {
            "-" => None,
            n => match n.parse::<i64>() {
                Ok(n) => Some(n),
                Err(_) => continue,
            },
        };
        // A tombstone wins over a copy left behind (a delete cut off half way).
        match out.iter_mut().find(|e| e.id == id) {
            Some(e) => {
                if rev.is_none() {
                    e.rev = None;
                    e.coordinator_gone = false;
                }
            }
            None => out.push(RemoteChatEntry { id: id.to_string(), rev, coordinator_gone: rev.is_some() && gone.is_some() }),
        }
    }
    out
}

const FETCH: &str = r#"
d="$HOME/.local/share/mango/chats"
cd "$d" 2>/dev/null || exit 0
for id; do [ -f "$id.json" ] && { cat -- "$id.json"; printf '\0'; }; done
exit 0
"#;

/// The NUL-separated chats `FETCH` printed (JSON never holds a raw NUL), only valid JSON.
fn parse_fetch(bytes: &[u8]) -> Vec<String> {
    bytes
        .split(|&b| b == 0)
        .filter(|c| !c.is_empty())
        .map(lossy)
        .filter(|s| serde_json::from_str::<serde::de::IgnoredAny>(s).is_ok())
        .collect()
}

const PUT: &str = r#"
d="$HOME/.local/share/mango/chats"
mkdir -p "$d" && chmod 700 "$d" && cd "$d" || exit 1
if [ -f "$1.gone" ]; then cat >/dev/null; echo gone; exit 0; fi
if [ -f "$1.at" ]; then
  have=$(head -n 1 -- "$1.at")
  case "$have" in ''|*[!0-9]*) ;; *) if [ "$have" -gt "$2" ]; then cat >/dev/null; echo stale; exit 0; fi ;; esac
fi
cat > ".$1.tmp" && mv -f ".$1.tmp" "$1.json" && printf '%s\n' "$3" > ".$1.at.tmp" && mv -f ".$1.at.tmp" "$1.at" || exit 1
echo ok
"#;

/// A run's `PUT`: `$1` = id, `$2` = base, `$3` = rev, stdin = the envelope. As `PUT`, under the run's lock, refused while
/// its coordinator is alive (as `coordinator.rs` `STATE` judges it: its process, or `.alive` touched within 90 s), and
/// keeping the copy it replaces in `<id>.history/` (see the module's header).
const RUN_PUT: &str = r#"
d="$HOME/.local/share/mango/runs"
c="$HOME/.local/share/mango/coordinator"
mkdir -p "$d" && chmod 700 "$d" && cd "$d" || exit 1
l=".$1.lock"
i=0
until mkdir "$l" 2>/dev/null; do
  if [ $i -ge 50 ]; then
    if [ -n "$(find "$l" -maxdepth 0 -mmin +1 2>/dev/null)" ]; then rmdir "$l" 2>/dev/null; i=0; continue; fi
    cat >/dev/null; echo busy; exit 0
  fi
  sleep 0.1; i=$((i + 1))
done
trap 'rmdir "$l" 2>/dev/null' EXIT
if [ -f "$1.gone" ]; then cat >/dev/null; echo gone; exit 0; fi
for p in "$c/$1.owner" "$HOME/.cache/mango/runs/coord-$1/pid"; do
  if [ -f "$p" ] && kill -0 "$(head -n 1 -- "$p")" 2>/dev/null; then cat >/dev/null; echo busy; exit 0; fi
done
if [ -f "$c/$1.alive" ] && [ $(( $(date +%s) - $(stat -c %Y "$c/$1.alive") )) -lt 90 ]; then cat >/dev/null; echo busy; exit 0; fi
have=
[ -f "$1.at" ] && have=$(head -n 1 -- "$1.at")
case "$have" in ''|*[!0-9]*) have= ;; esac
if [ -n "$have" ] && [ "$have" -gt "$2" ]; then cat >/dev/null; echo stale; exit 0; fi
if [ -n "$have" ] && [ -f "$1.json" ]; then
  h="$1.history"
  mkdir -p "$h" || exit 1
  last=$(ls "$h" | sed -n 's/^\([0-9][0-9]*\)\.json$/\1/p' | sort -n | tail -n 1)
  if [ -z "$last" ] || [ $((have - last)) -ge 600000 ] || head -c 200 "$1.json" | grep -q '"driver":"environment"'; then
    cp -f "$1.json" "$h/.$have.tmp" && mv -f "$h/.$have.tmp" "$h/$have.json" || exit 1
    ls "$h" | sed -n 's/^\([0-9][0-9]*\)\.json$/\1/p' | sort -rn | awk 'NR > 40' | while read -r r; do rm -f "$h/$r.json"; done
  fi
fi
cat > ".$1.tmp" && mv -f ".$1.tmp" "$1.json" && printf '%s\n' "$3" > ".$1.at.tmp" && mv -f ".$1.at.tmp" "$1.at" || exit 1
echo ok
"#;

const REMOVE: &str = r#"
d="$HOME/.local/share/mango/chats"
mkdir -p "$d" && chmod 700 "$d" && cd "$d" || exit 1
for id; do : > "$id.gone" && rm -f -- "$id.json" "$id.at" || exit 1; done
"#;

/// A run's `REMOVE`: one whose coordinator is alive (as in `RUN_PUT`) stays, and is printed.
const RUN_REMOVE: &str = r#"
d="$HOME/.local/share/mango/runs"
c="$HOME/.local/share/mango/coordinator"
mkdir -p "$d" && chmod 700 "$d" && cd "$d" || exit 1
alive() {
  for p in "$c/$1.owner" "$HOME/.cache/mango/runs/coord-$1/pid"; do
    if [ -f "$p" ] && kill -0 "$(head -n 1 -- "$p")" 2>/dev/null; then return 0; fi
  done
  [ -f "$c/$1.alive" ] && [ $(( $(date +%s) - $(stat -c %Y "$c/$1.alive") )) -lt 90 ]
}
for id; do
  if alive "$id"; then printf '%s\n' "$id"; continue; fi
  : > "$id.gone" && rm -f -- "$id.json" "$id.at" || exit 1
done
exit 0
"#;

fn ids_checked(ids: &[String]) -> Result<(), String> {
    if ids.len() > MAX_IDS {
        return Err(format!("At most {MAX_IDS} chats at a time."));
    }
    ids.iter().try_for_each(|id| valid_id(id))
}

fn list_in(app: AppHandle, kind: Kind, host_id: String, instance: String) -> Result<Vec<RemoteChatEntry>, String> {
    let env = env_at(&app, &host_id, &instance)?;
    let script = if kind == Kind::Runs { RUN_LIST } else { LIST };
    let out = sh(&env, kind, script, &[], None, 16 * 1024 * 1024, LOCAL_TIMEOUT)?;
    Ok(parse_list(&out.text()))
}

fn fetch_in(app: AppHandle, kind: Kind, host_id: String, instance: String, ids: Vec<String>) -> Result<Vec<String>, String> {
    let env = env_at(&app, &host_id, &instance)?;
    let out = sh(&env, kind, FETCH, &ids, None, FETCH_CAP, LOCAL_TIMEOUT)?;
    Ok(parse_fetch(&out.stdout))
}

fn put_checked(id: &str, base: i64, rev: i64, data: &str) -> Result<(), String> {
    valid_id(id)?;
    if base < 0 || rev <= base {
        return Err("A revision must be newer than the one it replaces.".into());
    }
    serde_json::from_str::<serde::de::IgnoredAny>(data).map_err(|_| format!("{id:?} was not saved: its data is not valid JSON."))?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn put_in(app: AppHandle, kind: Kind, host_id: String, instance: String, id: String, base: i64, rev: i64, data: String) -> Result<RemotePut, String> {
    let env = env_at(&app, &host_id, &instance)?;
    let script = match kind {
        Kind::Chats => PUT,
        Kind::Runs => RUN_PUT,
    };
    let out = sh(&env, kind, script, &[id, base.to_string(), rev.to_string()], Some(data.into_bytes()), 4096, LOCAL_TIMEOUT)?;
    match out.line().as_str() {
        "ok" => Ok(RemotePut::Ok),
        "stale" => Ok(RemotePut::Stale),
        "gone" => Ok(RemotePut::Gone),
        "busy" if kind == Kind::Runs => Ok(RemotePut::Busy),
        other => Err(format!("Saving in {} gave an unexpected answer: {other}", env.instance)),
    }
}

/// The ids that stay (runs only).
fn remove_in(app: AppHandle, kind: Kind, host_id: String, instance: String, ids: Vec<String>) -> Result<Vec<String>, String> {
    let env = env_at(&app, &host_id, &instance)?;
    let script = if kind == Kind::Runs { RUN_REMOVE } else { REMOVE };
    let out = sh(&env, kind, script, &ids, None, 64 * 1024, LOCAL_TIMEOUT)?;
    Ok(out.text().lines().map(|l| l.trim().to_string()).filter(|l| ids.contains(l)).collect())
}

/// Every chat saved in the environment, with when it last changed (no contents).
#[tauri::command]
pub async fn chats_remote_list(app: AppHandle, host_id: String, instance: String) -> Result<Vec<RemoteChatEntry>, String> {
    blocking(move || list_in(app, Kind::Chats, host_id, instance)).await
}

/// These chats' saved JSON (missing ones are left out).
#[tauri::command]
pub async fn chats_remote_fetch(app: AppHandle, host_id: String, instance: String, ids: Vec<String>) -> Result<Vec<String>, String> {
    ids_checked(&ids)?;
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    blocking(move || fetch_in(app, Kind::Chats, host_id, instance, ids)).await
}

/// Save one chat in the environment as revision `rev`, unless the copy there is newer than
/// `base` (the revision this computer last saw) or the chat was deleted there.
#[tauri::command]
pub async fn chats_remote_put(
    app: AppHandle,
    host_id: String,
    instance: String,
    id: String,
    base: i64,
    rev: i64,
    data: String,
) -> Result<RemotePut, String> {
    put_checked(&id, base, rev, &data)?;
    blocking(move || put_in(app, Kind::Chats, host_id, instance, id, base, rev, data)).await
}

/// Delete chats from the environment, leaving a mark so other computers drop them too.
#[tauri::command]
pub async fn chats_remote_remove(app: AppHandle, host_id: String, instance: String, ids: Vec<String>) -> Result<(), String> {
    ids_checked(&ids)?;
    if ids.is_empty() {
        return Ok(());
    }
    blocking(move || remove_in(app, Kind::Chats, host_id, instance, ids).map(|_| ())).await
}

/// Every Orchestrator run saved in the environment, with its revision (no contents). Same rules as the chats'.
#[tauri::command]
pub async fn runs_remote_list(app: AppHandle, host_id: String, instance: String) -> Result<Vec<RemoteChatEntry>, String> {
    blocking(move || list_in(app, Kind::Runs, host_id, instance)).await
}

/// These runs' saved envelopes (missing ones are left out).
#[tauri::command]
pub async fn runs_remote_fetch(app: AppHandle, host_id: String, instance: String, ids: Vec<String>) -> Result<Vec<String>, String> {
    ids_checked(&ids)?;
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    blocking(move || fetch_in(app, Kind::Runs, host_id, instance, ids)).await
}

/// Save one run's envelope as revision `rev`, unless the copy there is newer than `base` or the run was deleted there.
#[tauri::command]
pub async fn runs_remote_put(
    app: AppHandle,
    host_id: String,
    instance: String,
    id: String,
    base: i64,
    rev: i64,
    data: String,
) -> Result<RemotePut, String> {
    put_checked(&id, base, rev, &data)?;
    blocking(move || put_in(app, Kind::Runs, host_id, instance, id, base, rev, data)).await
}

/// Delete runs from the environment, leaving a mark so other computers drop them too. Answers with the ones that stay:
/// their coordinator is alive.
#[tauri::command]
pub async fn runs_remote_remove(app: AppHandle, host_id: String, instance: String, ids: Vec<String>) -> Result<Vec<String>, String> {
    ids_checked(&ids)?;
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    blocking(move || remove_in(app, Kind::Runs, host_id, instance, ids)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_ids() {
        assert!(valid_id("t-lq3k9x2a_1").is_ok());
        for bad in ["", "../x", "a b", "a;b", "a/b", &"x".repeat(65)] {
            assert!(valid_id(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn parses_listing_with_tombstones_first() {
        let got = parse_list("a 12\nb 7 gone\nx 13 gone\nbad id 3\nc x\nb -\nd -\n");
        assert_eq!(
            got,
            vec![
                RemoteChatEntry { id: "a".into(), rev: Some(12), coordinator_gone: false },
                RemoteChatEntry { id: "b".into(), rev: None, coordinator_gone: false },
                RemoteChatEntry { id: "x".into(), rev: Some(13), coordinator_gone: true },
                RemoteChatEntry { id: "d".into(), rev: None, coordinator_gone: false },
            ]
        );
    }

    #[test]
    fn parses_fetched_chats() {
        assert_eq!(parse_fetch(b"{\"id\":\"a\"}\0{bad\0{\"id\":\"b\"}\0"), vec![r#"{"id":"a"}"#, r#"{"id":"b"}"#]);
    }

    /// Run one of the scripts, for `kind`, with the local `sh` against the scratch `home`.
    #[cfg(unix)]
    fn run_in(home: &std::path::Path, kind: Kind, script: &str, args: &[&str], stdin: &str) -> String {
        use std::io::Write;
        use std::process::Command;
        let mut child = Command::new("sh")
            .arg("-c")
            .arg(kind.script(script))
            .arg("sh")
            .args(args)
            .env("HOME", home)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        child.stdin.take().unwrap().write_all(stdin.as_bytes()).unwrap();
        let out = child.wait_with_output().unwrap();
        assert!(out.status.success(), "{script}");
        String::from_utf8(out.stdout).unwrap()
    }

    /// Runs go in a folder of their own, with the chats' rules; the chats (which the phone reads too) are left alone.
    #[cfg(unix)]
    #[test]
    fn runs_keep_their_own_folder() {
        for script in [LIST, FETCH, PUT, REMOVE] {
            let runs = Kind::Runs.script(script);
            assert!(runs.contains("/.local/share/mango/runs\"") && !runs.contains("/mango/chats"), "{runs}");
        }
        let home = std::env::temp_dir().join(format!("mango-remote-runs-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&home).unwrap();
        let chats = |script: &str, args: &[&str], stdin: &str| run_in(&home, Kind::Chats, script, args, stdin);
        let runs = |script: &str, args: &[&str], stdin: &str| run_in(&home, Kind::Runs, script, args, stdin);
        assert_eq!(chats(PUT, &["t-1", "0", "5"], r#"{"id":"t-1"}"#).trim(), "ok");
        assert_eq!(runs(PUT, &["o-1", "0", "7"], r#"{"mango":"orchestration","run":{"id":"o-1"}}"#).trim(), "ok");
        // Another computer that saw an older revision is refused, as with chats.
        assert_eq!(runs(PUT, &["o-1", "3", "8"], "{}").trim(), "stale");
        assert_eq!(parse_list(&runs(RUN_LIST, &[], "")), vec![RemoteChatEntry { id: "o-1".into(), rev: Some(7), coordinator_gone: false }]);
        assert_eq!(parse_list(&chats(LIST, &[], "")), vec![RemoteChatEntry { id: "t-1".into(), rev: Some(5), coordinator_gone: false }]);
        assert_eq!(runs(RUN_REMOVE, &["o-1"], ""), "");
        assert_eq!(parse_list(&runs(RUN_LIST, &[], "")), vec![RemoteChatEntry { id: "o-1".into(), rev: None, coordinator_gone: false }]);
        // The chat is untouched.
        assert_eq!(parse_fetch(chats(FETCH, &["t-1"], "").as_bytes()), vec![r#"{"id":"t-1"}"#]);
        assert!(home.join(".local/share/mango/runs/o-1.gone").exists() && home.join(".local/share/mango/chats/t-1.json").exists());
        let _ = std::fs::remove_dir_all(&home);
    }

    /// A run's save: refused while its coordinator is alive, and the coordinator's copy it replaces is kept.
    /// (`tests/runRegression.test.ts` runs the same script with Node, on Windows too.)
    #[cfg(unix)]
    #[test]
    fn run_saves_wait_for_the_coordinator_and_keep_checkpoints() {
        let home = std::env::temp_dir().join(format!("mango-remote-run-put-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(home.join(".local/share/mango/coordinator")).unwrap();
        let put = |args: &[&str], stdin: &str| run_in(&home, Kind::Runs, RUN_PUT, args, stdin);
        let mine = r#"{"mango":"orchestration","v":1,"driver":"environment","run":{"id":"o-1","title":"coordinator"}}"#;
        assert_eq!(put(&["o-1", "0", "1000"], mine).trim(), "ok");
        let owner = home.join(".local/share/mango/coordinator/o-1.owner");
        std::fs::write(&owner, format!("{}\n", std::process::id())).unwrap();
        assert_eq!(put(&["o-1", "1000", "2000"], r#"{"run":{"title":"stale"}}"#).trim(), "busy");
        std::fs::remove_file(&owner).unwrap();
        assert_eq!(put(&["o-1", "1000", "2000"], r#"{"run":{"title":"resumed"}}"#).trim(), "ok");
        let kept = std::fs::read_to_string(home.join(".local/share/mango/runs/o-1.history/1000.json")).unwrap();
        assert_eq!(kept, mine);
        assert_eq!(put(&["o-1", "1000", "3000"], "{}").trim(), "stale");
        assert!(!home.join(".local/share/mango/runs/.o-1.lock").exists());
        let _ = std::fs::remove_dir_all(&home);
    }

    /// A run is not deleted under its coordinator, whichever of its signs of life there is; the others asked for go.
    #[cfg(unix)]
    #[test]
    fn a_run_at_work_is_not_deleted() {
        let home = std::env::temp_dir().join(format!("mango-remote-run-remove-{}", uuid::Uuid::new_v4()));
        let there = home.join(".local/share/mango/coordinator");
        let process = home.join(".cache/mango/runs/coord-o-pid");
        std::fs::create_dir_all(&there).unwrap();
        std::fs::create_dir_all(&process).unwrap();
        let ids = ["o-owner", "o-pid", "o-alive", "o-idle"];
        for id in ids {
            assert_eq!(run_in(&home, Kind::Runs, RUN_PUT, &[id, "0", "5"], "{}").trim(), "ok");
        }
        let me = format!("{}\n", std::process::id());
        std::fs::write(there.join("o-owner.owner"), &me).unwrap();
        std::fs::write(process.join("pid"), &me).unwrap();
        std::fs::write(there.join("o-alive.alive"), "").unwrap();
        // One whose coordinator has ended long ago.
        std::fs::write(there.join("o-idle.owner"), "999999999\n").unwrap();
        let stays = run_in(&home, Kind::Runs, RUN_REMOVE, &ids, "");
        assert_eq!(stays.lines().collect::<Vec<_>>(), ["o-owner", "o-pid", "o-alive"]);
        let gone: Vec<String> = parse_list(&run_in(&home, Kind::Runs, RUN_LIST, &[], "")).into_iter().filter(|e| e.rev.is_none()).map(|e| e.id).collect();
        assert_eq!(gone, ["o-idle"]);
        let _ = std::fs::remove_dir_all(&home);
    }

    /// The scripts themselves, run by the local `sh` against a scratch HOME.
    #[cfg(unix)]
    #[test]
    fn scripts_round_trip() {
        let home = std::env::temp_dir().join(format!("mango-remote-chats-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&home).unwrap();
        let run = |script: &str, args: &[&str], stdin: &str| -> String { run_in(&home, Kind::Chats, script, args, stdin) };
        assert_eq!(run(LIST, &[], ""), "");
        assert_eq!(run(PUT, &["a", "0", "10"], r#"{"id":"a","v":1}"#).trim(), "ok");
        // Another computer that last saw nothing (or an older revision) is refused.
        assert_eq!(run(PUT, &["a", "5", "11"], r#"{"id":"a","v":0}"#).trim(), "stale");
        assert_eq!(run(PUT, &["a", "10", "12"], r#"{"id":"a","v":2}"#).trim(), "ok");
        assert_eq!(run(PUT, &["b", "0", "3"], r#"{"id":"b"}"#).trim(), "ok");
        let list = parse_list(&run(LIST, &[], ""));
        assert_eq!(list.len(), 2);
        assert!(list.contains(&RemoteChatEntry { id: "a".into(), rev: Some(12), coordinator_gone: false }));
        let fetched = parse_fetch(run(FETCH, &["a", "missing"], "").as_bytes());
        assert_eq!(fetched, vec![r#"{"id":"a","v":2}"#]);
        run(REMOVE, &["b"], "");
        assert_eq!(run(PUT, &["b", "3", "99"], "{}").trim(), "gone");
        let list = parse_list(&run(LIST, &[], ""));
        assert!(list.contains(&RemoteChatEntry { id: "b".into(), rev: None, coordinator_gone: false }));
        assert!(parse_fetch(run(FETCH, &["b"], "").as_bytes()).is_empty());
        let _ = std::fs::remove_dir_all(&home);
    }
}
