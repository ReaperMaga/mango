//! Sign-in state of the agent CLIs. Signing in itself is interactive, so the
//! frontend runs `<cli> login` in a terminal (see `pty_spawn`'s `command`).

use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use mango_envs::agent_auth::{first_line, opencode_providers_v1, opencode_providers_v2, opencode_status, parse_claude, parse_codex};
pub use mango_envs::agent_auth::AuthStatus;

/// Run a CLI to completion with a timeout. Returns (success, stdout, stderr).
pub fn run_capture(bin: &Path, args: &[&str], timeout: Duration) -> Option<(bool, String, String)> {
    let mut cmd = Command::new(bin);
    crate::bin::hide_console(&mut cmd);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(path) = crate::bin::augmented_path(bin.parent()) {
        cmd.env("PATH", path);
    }
    let mut child = cmd.spawn().ok()?;
    let mut stdout = child.stdout.take()?;
    let mut stderr = child.stderr.take()?;
    let out = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = stdout.read_to_string(&mut s);
        s
    });
    let err = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = stderr.read_to_string(&mut s);
        s
    });

    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(25)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
        }
    };
    let stdout = out.join().unwrap_or_default();
    let stderr = err.join().unwrap_or_default();
    Some((status.map(|s| s.success()).unwrap_or(false), stdout, stderr))
}

/// Account email and ChatGPT plan from the claims of Codex's `id_token` in `auth.json`.
/// Only those two claims are read; no token ever leaves this function.
fn codex_claims(auth_json: &str) -> (Option<String>, Option<String>) {
    use base64::Engine as _;
    let claims = serde_json::from_str::<serde_json::Value>(auth_json)
        .ok()
        .and_then(|v| v.pointer("/tokens/id_token")?.as_str().map(str::to_string))
        .and_then(|jwt| {
            let payload = jwt.split('.').nth(1)?;
            let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(payload.trim_end_matches('=')).ok()?;
            serde_json::from_slice::<serde_json::Value>(&bytes).ok()
        });
    let Some(claims) = claims else { return (None, None) };
    let text = |v: Option<&serde_json::Value>| v.and_then(|s| s.as_str()).map(str::to_string);
    (
        text(claims.get("email")),
        text(claims.pointer("/https:~1~1api.openai.com~1auth/chatgpt_plan_type")),
    )
}

fn read_codex_claims() -> (Option<String>, Option<String>) {
    let home = std::env::var_os("CODEX_HOME")
        .map(std::path::PathBuf::from)
        .or_else(|| dirs::home_dir().map(|h| h.join(".codex")));
    home.and_then(|h| std::fs::read_to_string(h.join("auth.json")).ok())
        .map(|s| codex_claims(&s))
        .unwrap_or((None, None))
}

fn opencode_check(bin: &Path, status: &mut AuthStatus) {
    let v2 = crate::agents::version_of(bin)
        .and_then(|v| v.chars().skip_while(|c| !c.is_ascii_digit()).collect::<String>().split('.').next().and_then(|m| m.parse::<u32>().ok()))
        .is_some_and(|major| major >= 2);
    // 2.x talks to a background service unless told to run alone; a status read must not start one.
    let args: &[&str] = if v2 { &["auth", "list", "--standalone", "--format", "json"] } else { &["auth", "list"] };
    let providers = match run_capture(bin, args, Duration::from_secs(15)) {
        Some((true, stdout, _)) => {
            if v2 { opencode_providers_v2(&stdout) } else { Some(opencode_providers_v1(&stdout)) }
        }
        _ => None,
    };
    match providers {
        Some(p) => opencode_status(p, status),
        // Installed, so usable, though what it is connected to is unknown.
        None => {
            status.logged_in = true;
            status.method = Some("opencode".into());
        }
    }
}

fn status_of(agent: &str) -> Result<AuthStatus, String> {
    let name = crate::agent_proc::binary_for(agent)?;
    let mut status = AuthStatus { agent: agent.to_string(), ..Default::default() };
    let Some(bin) = crate::bin::find(name) else { return Ok(status) };
    status.installed = true;

    if agent == "opencode" {
        opencode_check(&bin, &mut status);
        return Ok(status);
    }
    let args: &[&str] = if agent == "claude" { &["auth", "status"] } else { &["login", "status"] };
    match run_capture(&bin, args, Duration::from_secs(10)) {
        Some((ok, stdout, stderr)) => {
            if agent == "claude" {
                parse_claude(&stdout, &mut status);
                if status.detail.is_none() && !status.logged_in {
                    status.detail = first_line(&stderr);
                }
            } else {
                parse_codex(ok, &stdout, &stderr, &mut status);
                if status.logged_in {
                    (status.account, status.plan) = read_codex_claims();
                }
            }
        }
        None => status.detail = Some(format!("{name} did not answer in time")),
    }
    Ok(status)
}

/// A provider (`providers.rs`) is signed in when its key is saved; its CLI is not asked.
#[tauri::command]
pub async fn agent_auth_status(app: tauri::AppHandle, agent: String) -> Result<AuthStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if crate::providers::is_provider(&agent) {
            crate::providers::auth_status(&app, &agent)
        } else {
            status_of(&agent)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Signing out of a provider takes its key out of the keychain.
#[tauri::command]
pub async fn agent_logout(app: tauri::AppHandle, agent: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if crate::providers::is_provider(&agent) {
            return crate::providers::forget_key(&app, &agent);
        }
        if agent == "opencode" {
            // Its credentials are per provider and `auth logout` asks which: that is for a terminal.
            return Err("OpenCode keeps one sign-in per provider: run `opencode auth logout` in a terminal".into());
        }
        let name = crate::agent_proc::binary_for(&agent)?;
        let bin = crate::bin::find(name).ok_or_else(|| format!("{name} is not installed"))?;
        let args: &[&str] = if agent == "claude" { &["auth", "logout"] } else { &["logout"] };
        match run_capture(&bin, args, Duration::from_secs(15)) {
            Some((true, _, _)) => Ok(()),
            Some((false, out, err)) => Err(first_line(&err).or_else(|| first_line(&out)).unwrap_or_else(|| "Sign-out failed".into())),
            None => Err(format!("{name} did not answer in time")),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_codex_plan_from_id_token() {
        use base64::Engine as _;
        let enc = |s: &str| base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(s);
        let payload = r#"{"email":"a@b.c","https://api.openai.com/auth":{"chatgpt_plan_type":"plus"}}"#;
        let json = format!(r#"{{"tokens":{{"id_token":"{}.{}.sig"}}}}"#, enc("{}"), enc(payload));
        assert_eq!(codex_claims(&json), (Some("a@b.c".into()), Some("plus".into())));
        assert_eq!(codex_claims("{}"), (None, None));
    }

}
