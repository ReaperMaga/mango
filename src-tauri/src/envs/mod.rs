//! Remote environments in the desktop app. What they do lives in the `mango-envs` crate
//! (`crates/mango-envs`), which Mango Server runs too; here are only their Tauri commands, the shell
//! around them ([`context`]) and what needs a window: the `mango://` deep link.

pub mod commands;
pub mod join;

use std::path::PathBuf;

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager};

pub use mango_envs::*;

/// Tauri as the environments see it: the app data folder, and events to every window.
struct TauriShell(AppHandle);

impl Shell for TauriShell {
    fn data_dir(&self) -> Result<PathBuf, String> {
        self.0.path().app_data_dir().map_err(|e| format!("Could not locate the app data folder: {e}"))
    }
    fn emit(&self, event: &str, payload: Value) {
        let _ = self.0.emit(event, payload);
    }
    fn version(&self) -> &str {
        env!("CARGO_PKG_VERSION")
    }
}

/// The app's one [`Ctx`], managed as Tauri state from `setup`.
pub fn context(app: &AppHandle) -> Ctx {
    Ctx::new(TauriShell(app.clone()))
}

/// The app's [`Ctx`], for code that has the app handle.
pub fn ctx(app: &AppHandle) -> Ctx {
    app.state::<Ctx>().inner().clone()
}

/// The saved servers, by the app handle.
pub mod hosts {
    use super::*;

    /// The saved server `id`, or an error for one that was removed.
    pub fn get(app: &AppHandle, id: &str) -> Result<EnvHost, String> {
        mango_envs::hosts::get(&ctx(app), id)
    }
}
