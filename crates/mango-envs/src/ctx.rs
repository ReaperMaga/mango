//! What this crate needs from the program around it: a folder to keep its files in and a way to send
//! events. The desktop app gives it Tauri's, Mango Server its own folder and WebSocket.

use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

use crate::pty::PtyState;
use crate::remote::DesktopState;

/// The program around the environments.
pub trait Shell: Send + Sync + 'static {
    /// Where `environments.json`, `env-keys/` and `gitlab-hosts.json` live. It need not exist yet.
    fn data_dir(&self) -> Result<PathBuf, String>;
    /// Send an event (`pty://data`, `pty://exit`) to whoever listens.
    fn emit(&self, event: &str, payload: serde_json::Value);
    /// Which Mango this is, for a terminal's `TERM_PROGRAM_VERSION` and the user agent.
    fn version(&self) -> &str {
        "0"
    }
}

struct Inner {
    shell: Box<dyn Shell>,
    terminals: PtyState,
    tunnels: DesktopState,
    hosts: Mutex<()>,
}

/// Everything a command needs: the shell around it, the terminals and tunnels that are open, and the
/// lock on the saved list. Cheap to clone; every clone is the same one.
#[derive(Clone)]
pub struct Ctx(Arc<Inner>);

impl Ctx {
    pub fn new(shell: impl Shell) -> Ctx {
        Ctx(Arc::new(Inner {
            shell: Box::new(shell),
            terminals: PtyState::default(),
            tunnels: DesktopState::default(),
            hosts: Mutex::new(()),
        }))
    }

    pub fn data_dir(&self) -> Result<PathBuf, String> {
        self.0.shell.data_dir()
    }

    pub(crate) fn emit(&self, event: &str, payload: impl serde::Serialize) {
        self.0.shell.emit(event, serde_json::to_value(payload).unwrap_or_default());
    }

    pub(crate) fn version(&self) -> &str {
        self.0.shell.version()
    }

    pub(crate) fn user_agent(&self) -> String {
        format!("Mango/{}", self.version())
    }

    /// The open terminals.
    pub fn terminals(&self) -> &PtyState {
        &self.0.terminals
    }

    /// The open desktop tunnels.
    pub fn tunnels(&self) -> &DesktopState {
        &self.0.tunnels
    }

    /// Held while the saved list is read, changed and written.
    pub(crate) fn hosts_lock(&self) -> MutexGuard<'_, ()> {
        self.0.hosts.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// End every terminal and tunnel; used when the program exits.
    pub fn shutdown(&self) {
        self.0.terminals.kill_all();
        self.0.tunnels.kill_all();
    }
}

#[cfg(test)]
pub(crate) mod testing {
    use super::*;

    /// A shell on a scratch folder that remembers the events.
    #[derive(Clone)]
    pub struct TestShell {
        pub dir: PathBuf,
        pub events: Arc<Mutex<Vec<(String, serde_json::Value)>>>,
    }

    impl Shell for TestShell {
        fn data_dir(&self) -> Result<PathBuf, String> {
            Ok(self.dir.clone())
        }
        fn emit(&self, event: &str, payload: serde_json::Value) {
            self.events.lock().unwrap().push((event.to_string(), payload));
        }
    }

    impl TestShell {
        pub fn new(name: &str) -> TestShell {
            let dir = std::env::temp_dir().join(format!("mango-envs-{name}-{}", uuid::Uuid::new_v4()));
            TestShell { dir, events: Arc::default() }
        }
    }
}
