//! The Lore CLI's local service on this computer. Lore can carry commands out in a background
//! service (`[service] use_automatically = true`, or always for FUSE instances); when it is not
//! running, commands fail with exit code 32 ("Lore service unavailable") until someone runs
//! `lore service start`. Mango keeps that service running: a healthcheck at start-up and every 30
//! seconds, a check (at most every few seconds) before commands, and a start — or a stop and start
//! when the service answers wrongly — after a command failed to reach it.

use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use crate::git::{run_process, Output};
use crate::lore_servers::{self, QUIET};

const STATUS_TIMEOUT: Duration = Duration::from_secs(5);
const START_TIMEOUT: Duration = Duration::from_secs(20);
const STOP_TIMEOUT: Duration = Duration::from_secs(15);
const CAP: usize = 128 * 1024;
/// A healthy reading is good for this long before the next command asks again.
const HEALTHY_FOR: Duration = Duration::from_secs(10);
/// Do not retry a failed start or probe on every command.
const RETRY_AFTER: Duration = Duration::from_secs(10);
/// How often the healthcheck runs while Mango is open.
const WATCH_EVERY: Duration = Duration::from_secs(30);
/// Lore before 0.10 has no `service` subcommand; do not ask it on every check.
const UNSUPPORTED_FOR: Duration = Duration::from_secs(600);

/// What `lore service status` answered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Health {
    Running,
    Stopped,
    /// The status command failed (another build's service, a hung socket, …): restart it.
    Unhealthy,
    /// This CLI has no `service` subcommand.
    Unsupported,
}

#[derive(Default)]
struct State {
    healthy_at: Option<Instant>,
    failed_at: Option<Instant>,
    unsupported_at: Option<Instant>,
}

fn state() -> &'static Mutex<State> {
    static STATE: OnceLock<Mutex<State>> = OnceLock::new();
    STATE.get_or_init(Default::default)
}

/// Reads `lore service status` (lore 0.14): exit 0 means the answer is "running" or "none running";
/// exit 32 and other failures mean a service exists but did not answer as this CLI expects.
pub(crate) fn read_health(out: &Output) -> Health {
    let text = out.combined();
    let lower = text.to_ascii_lowercase();
    if out.ok() {
        // "No Lore service is running" contains "lore service is running", so ask about none first.
        if lower.contains("no lore service") || lower.contains("lore service is not running") {
            Health::Stopped
        } else if lower.contains("lore service is running") {
            Health::Running
        } else {
            Health::Unhealthy
        }
    } else if lower.contains("unrecognized subcommand")
        || lower.contains("invalid subcommand")
        || (lower.contains("service") && (lower.contains("unexpected argument") || lower.contains("wasn't recognized")))
    {
        Health::Unsupported
    } else {
        Health::Unhealthy
    }
}

/// A failed command's reason: was it that the CLI could not reach its local service?
pub(crate) fn is_unavailable(out: &Output) -> bool {
    !out.ok() && is_unavailable_text(&out.combined())
}

pub(crate) fn is_unavailable_text(text: &str) -> bool {
    let text = text.to_ascii_lowercase();
    text.contains("lore service unavailable")
        || text.contains("failed to send command to lore service")
        || text.contains("service is not running")
        || text.contains("no service is running")
        || text.contains("no service could be reached or started")
        || (text.contains("lore service") && (text.contains("not running") || text.contains("unavailable")))
}

fn run(bin: &Path, args: &[&str], timeout: Duration) -> Result<Output, String> {
    let mut cmd = lore_servers::command(bin);
    cmd.args(QUIET).args(args);
    run_process(cmd, None, CAP, timeout, "lore", lore_servers::MISSING)
}

fn health(bin: &Path) -> Health {
    match run(bin, &["service", "status"], STATUS_TIMEOUT) {
        Ok(out) => read_health(&out),
        Err(_) => Health::Unhealthy,
    }
}

fn start(bin: &Path) -> Result<(), String> {
    let out = run(bin, &["service", "start"], START_TIMEOUT)?;
    if !out.ok() {
        return Err(format!("Could not start the Lore service: {}", out.error("lore service start")));
    }
    // `start` can exit 0 while another build's service still holds the socket and refuses this
    // CLI's status call; only a reading of the status we ask for counts as running.
    match health(bin) {
        Health::Running => Ok(()),
        _ => Err("The Lore service was started but did not answer as running.".into()),
    }
}

fn stop(bin: &Path) {
    // A service that was already gone answers 0 with "No Lore service is running"; a failed stop
    // is followed by a start anyway, which succeeds when the old one has ended.
    let _ = run(bin, &["service", "stop"], STOP_TIMEOUT);
}

fn mark_ok(st: &mut State) {
    st.healthy_at = Some(Instant::now());
    st.failed_at = None;
    st.unsupported_at = None;
}

fn mark_failed(st: &mut State, error: String) -> Result<(), String> {
    st.healthy_at = None;
    st.failed_at = Some(Instant::now());
    Err(error)
}

/// Check the service and start it if it is not running (restarting it when it does not answer as
/// healthy). With `force` — after a command failed to reach the service — restart a running one
/// too, in case it is a stale build or has stopped answering commands. Never an error callers
/// should show: a service that cannot start leaves the command's own result, or Lore's error, to
/// speak.
fn ensure(bin: &Path, force: bool) -> Result<(), String> {
    let mut st = state().lock().unwrap_or_else(|e| e.into_inner());
    let now = Instant::now();
    if !force {
        if let Some(at) = st.unsupported_at {
            if now.duration_since(at) < UNSUPPORTED_FOR {
                return Ok(());
            }
        }
        if let Some(at) = st.healthy_at {
            if now.duration_since(at) < HEALTHY_FOR {
                return Ok(());
            }
        }
        if let Some(at) = st.failed_at {
            if now.duration_since(at) < RETRY_AFTER {
                return Err("The Lore service could not be started just now.".into());
            }
        }
    }
    match health(bin) {
        Health::Unsupported => {
            st.healthy_at = None;
            st.failed_at = None;
            st.unsupported_at = Some(now);
            Ok(())
        }
        Health::Running if !force => {
            mark_ok(&mut st);
            Ok(())
        }
        Health::Running | Health::Unhealthy => {
            stop(bin);
            match start(bin) {
                Ok(()) => {
                    mark_ok(&mut st);
                    Ok(())
                }
                Err(e) => mark_failed(&mut st, e),
            }
        }
        Health::Stopped => match start(bin) {
            Ok(()) => {
                mark_ok(&mut st);
                Ok(())
            }
            Err(e) => mark_failed(&mut st, e),
        },
    }
}

/// Before a local Lore command: cheaply make sure the background service is up.
pub(crate) fn before_command(bin: &Path) {
    let _ = ensure(bin, false);
}

/// After a local Lore command failed to reach the service: start it, or restart a service that
/// claims to be running but refused the command. The caller retries the command once.
pub(crate) fn recover(bin: &Path) {
    let _ = ensure(bin, true);
}

/// Keep the Lore service running while Mango is open, starting it at start-up and checking every
/// 30 seconds. A missing or too-old Lore CLI is skipped until it is installed or updated.
pub(crate) fn watch() {
    let _ = std::thread::Builder::new().name("lore-service".into()).spawn(|| loop {
        if let Some(bin) = lore_servers::find() {
            let _ = ensure(&bin, false);
        }
        std::thread::sleep(WATCH_EVERY);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn output(code: i32, text: &str) -> Output {
        Output { code: Some(code), stdout: text.as_bytes().to_vec(), stderr: Vec::new(), truncated: false }
    }

    #[cfg(unix)]
    fn reset() {
        let mut st = state().lock().unwrap_or_else(|e| e.into_inner());
        st.healthy_at = None;
        st.failed_at = None;
        st.unsupported_at = None;
    }

    #[test]
    fn reads_service_status() {
        assert_eq!(
            read_health(&output(0, "Lore service is running\n  Executable: /usr/bin/lore\n  Uptime: 1s\n")),
            Health::Running
        );
        assert_eq!(
            read_health(&output(0, "No Lore service is running\nExternal directories: /home/a/.local/share/lore/external\n")),
            Health::Stopped
        );
        // Another build's service, or an answer that is not Lore's status at all.
        assert_eq!(
            read_health(&output(32, "[Error] Failed to send command to Lore service because: Lore service unavailable: the Lore service is of a build whose messages differ")),
            Health::Unhealthy
        );
        assert_eq!(read_health(&output(0, "[Error] something unexpected")), Health::Unhealthy);
        assert_eq!(read_health(&output(2, "error: unrecognized subcommand 'service'")), Health::Unsupported);
        assert_eq!(read_health(&output(2, "error: unexpected argument 'service' found")), Health::Unsupported);
    }

    #[test]
    fn recognizes_service_failures() {
        for text in [
            "[Error] Failed to send command to Lore service because: Lore service unavailable: no service executable set",
            "[Error] A FUSE instance is mounted by the Lore service, and no service is running",
            "[Error] This instance is served through a FUSE mount only the Lore service may use, and no service could be reached or started: boom",
            "[Error] Failed to send command to Lore service because: service is not running",
        ] {
            assert!(is_unavailable_text(text), "{text}");
        }
        assert!(!is_unavailable_text("[Error] Disconnected from server"));
        assert!(!is_unavailable_text("[Error] Branch has diverged, sync to merge remote changes"));
        assert!(!is_unavailable(&output(0, "[Warn] Failed to send command to Lore service")));
    }

    #[cfg(unix)]
    #[test]
    fn starts_restarts_and_learns_when_unsupported() {
        use std::os::unix::fs::PermissionsExt;

        let root = std::env::temp_dir().join(format!("mango-lore-service-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&root).unwrap();
        let log = root.join("calls");
        let running = root.join("running");
        let broken = root.join("broken");
        let fail_start = root.join("fail-start");
        let script = root.join("lore");
        let body = format!(
            r#"#!/bin/sh
printf '%s\n' "$*" >> "{log}"
case "$*" in
  *"service status"*)
    if [ -f "{broken}" ]; then echo "[Error] Lore service unavailable: stale" >&2; exit 32; fi
    if [ -f "{running}" ]; then echo "Lore service is running"; else echo "No Lore service is running"; fi
    exit 0 ;;
  *"service start"*)
    if [ -f "{fail_start}" ]; then echo "[Error] start failed" >&2; exit 1; fi
    rm -f "{broken}"
    touch "{running}"
    echo "Lore service is running"
    exit 0 ;;
  *"service stop"*)
    rm -f "{running}"
    echo "No Lore service is running"
    exit 0 ;;
esac
echo "unexpected: $*" >&2
exit 2
"#,
            log = log.display(),
            running = running.display(),
            broken = broken.display(),
            fail_start = fail_start.display(),
        );
        std::fs::write(&script, body).unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let calls = || -> Vec<String> {
            std::fs::read_to_string(&log)
                .unwrap_or_default()
                .lines()
                .map(|l| l.split_whitespace().filter(|w| *w != "-P" && *w != "--non-interactive").collect::<Vec<_>>().join(" "))
                .collect()
        };
        let clear = || {
            let _ = std::fs::remove_file(&log);
            let _ = std::fs::remove_file(&running);
            let _ = std::fs::remove_file(&broken);
            let _ = std::fs::remove_file(&fail_start);
            reset();
        };

        // Nothing running: starts it once and remembers the healthy reading.
        clear();
        before_command(&script);
        assert!(running.exists());
        assert_eq!(calls(), ["service status", "service start", "service status"]);
        // A second command just after uses the cached reading (no new calls).
        before_command(&script);
        assert_eq!(calls().len(), 3);

        // A command failed to reach it: a forced recovery restarts it, even while it looks healthy.
        clear();
        std::fs::write(&running, "").unwrap();
        recover(&script);
        assert!(running.exists());
        assert_eq!(calls(), ["service status", "service stop", "service start", "service status"]);

        // A status that fails (another build, a stuck socket): stop and start.
        clear();
        std::fs::write(&broken, "").unwrap();
        before_command(&script);
        assert!(running.exists() && !broken.exists());
        assert_eq!(calls(), ["service status", "service stop", "service start", "service status"]);

        // A start that fails leaves the failed state alone and reports why; commands do not retry
        // immediately.
        clear();
        std::fs::write(&fail_start, "").unwrap();
        before_command(&script);
        assert_eq!(calls(), ["service status", "service start"]);
        before_command(&script);
        assert_eq!(calls().len(), 2);

        // A CLI without `service` is left alone (not asked again for a while).
        clear();
        let old = root.join("old-lore");
        std::fs::write(&old, "#!/bin/sh\necho \"error: unrecognized subcommand 'service'\" >&2\nexit 2\n").unwrap();
        std::fs::set_permissions(&old, std::fs::Permissions::from_mode(0o755)).unwrap();
        before_command(&old);
        before_command(&old);
        assert!(state().lock().unwrap().unsupported_at.is_some());

        std::fs::remove_dir_all(&root).unwrap();
    }

    /// Against the real `lore` CLI (lore 0.14), in a scratch HOME and on a socket of its own:
    /// `MANGO_LORE_BIN=/path/to/lore cargo test --lib lore::service::tests::real_service -- --ignored --nocapture`.
    #[cfg(unix)]
    #[test]
    #[ignore]
    fn real_service() {
        let Ok(bin) = std::env::var("MANGO_LORE_BIN") else {
            eprintln!("MANGO_LORE_BIN is not set; skipping");
            return;
        };
        let bin = std::path::PathBuf::from(bin);
        let root = std::env::temp_dir().join(format!("mango-lore-service-real-{}", uuid::Uuid::new_v4().simple()));
        let home = root.join("home");
        let repo = root.join("repo");
        std::fs::create_dir_all(home.join(".config").join("lore")).unwrap();
        std::fs::create_dir_all(&repo).unwrap();
        std::env::set_var("HOME", &home);
        std::env::set_var("XDG_CONFIG_HOME", home.join(".config"));
        std::env::set_var("XDG_DATA_HOME", home.join(".local").join("share"));
        std::env::set_var("LORE_SERVICE_SOCKET", format!("mango-test-{}", uuid::Uuid::new_v4().simple()));

        let lore = |args: &[&str], dir: &Path| -> Output {
            let mut cmd = lore_servers::command(&bin);
            cmd.args(QUIET).args(args).current_dir(dir);
            run_process(cmd, None, CAP, Duration::from_secs(20), "lore", lore_servers::MISSING).unwrap()
        };

        // The setup that fails: commands go through the service, no executable is named.
        assert!(lore(&["--offline", "repository", "create", "--", "demo"], &repo).ok());
        std::fs::write(home.join(".config").join("lore").join("config.toml"), "[service]\nuse_automatically = true\n").unwrap();
        let failed = lore(&["status", "--revision-only"], &repo);
        assert_eq!(failed.code, Some(32));
        assert!(is_unavailable(&failed), "{}", failed.combined());

        // Mango's healthcheck starts the service, and the same command now works.
        reset();
        before_command(&bin);
        assert_eq!(health(&bin), Health::Running);
        assert!(lore(&["status", "--revision-only"], &repo).ok());

        // Stopped behind Mango's back: before_command starts it again.
        stop(&bin);
        assert_eq!(health(&bin), Health::Stopped);
        reset();
        before_command(&bin);
        assert_eq!(health(&bin), Health::Running);

        // A running service recovers by stopping and starting.
        reset();
        recover(&bin);
        assert_eq!(health(&bin), Health::Running);

        stop(&bin);
        let _ = std::fs::remove_dir_all(&root);
    }
}
