//! Terminals: `mango_envs::pty` keeps them; here are the Tauri commands and the shell this computer opens
//! when none is named.

use mango_envs::Ctx;
use tauri::State;

/// The shell for a terminal opened without an explicit choice: the user's
/// login shell on Unix, PowerShell on Windows (see `shells::discover`).
fn default_shell() -> (String, Vec<String>) {
    if let Some(p) = crate::shells::default_profile() {
        return (p.path, p.args);
    }
    #[cfg(windows)]
    {
        ("powershell.exe".to_string(), vec!["-NoLogo".to_string()])
    }
    #[cfg(not(windows))]
    {
        ("/bin/sh".to_string(), vec!["-l".to_string()])
    }
}

#[tauri::command]
pub async fn pty_spawn(
    ctx: State<'_, Ctx>,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
    command: Option<Vec<String>>,
) -> Result<String, String> {
    match command.filter(|c| !c.is_empty()) {
        // A specific program (e.g. `claude auth login` from Settings) or the login shell.
        Some(argv) => start(&ctx, cwd, cols, rows, argv, &[]),
        None => {
            let (shell, args) = default_shell();
            mango_envs::pty::start_shell(&ctx, cwd, cols, rows, &shell, &args)
        }
    }
}

pub(crate) use mango_envs::pty::start;

#[tauri::command]
pub async fn pty_write(ctx: State<'_, Ctx>, id: String, data: String) -> Result<(), String> {
    mango_envs::pty::pty_write(ctx.inner().clone(), id, data).await
}

#[tauri::command]
pub async fn pty_resize(ctx: State<'_, Ctx>, id: String, cols: u16, rows: u16) -> Result<(), String> {
    mango_envs::pty::pty_resize(ctx.inner().clone(), id, cols, rows).await
}

#[tauri::command]
pub async fn pty_kill(ctx: State<'_, Ctx>, id: String) -> Result<(), String> {
    mango_envs::pty::pty_kill(ctx.inner().clone(), id).await
}
