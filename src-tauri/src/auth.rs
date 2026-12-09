//! Sign-in state of the agent CLIs. Signing in itself is interactive, so the
//! frontend runs `<cli> login` in a terminal (see `pty_spawn`'s `command`).

use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::Serialize;

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    pub agent: String,
    pub installed: bool,
    pub logged_in: bool,
    /// e.g. the account email, when the CLI reports one.
    pub account: Option<String>,
    /// e.g. "max", "pro", when the CLI reports one.
    pub plan: Option<String>,
    /// The organization the account belongs to, when the CLI names one that says more than the email.
    pub organization: Option<String>,
    /// How the CLI is authenticated, e.g. "claude.ai", "ChatGPT", "API key".
    pub method: Option<String>,
    /// Raw first line of the CLI's status output, for display when nothing else parses.
    pub detail: Option<String>,
    /// OpenCode only: an OpenCode Go entry (`opencode-go`) is connected, so its subscription's models work.
    pub opencode_go: bool,
}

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

fn first_line(s: &str) -> Option<String> {
    s.lines().map(str::trim).find(|l| !l.is_empty()).map(str::to_string)
}

fn parse_claude(stdout: &str, status: &mut AuthStatus) {
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(stdout) {
        status.logged_in = v.get("loggedIn").and_then(|b| b.as_bool()).unwrap_or(false);
        let text = |k: &str| v.get(k).and_then(|s| s.as_str()).map(str::to_string);
        status.account = text("email");
        status.plan = text("subscriptionType");
        status.method = text("authMethod");
        // A personal account is named "<email>'s Organization": that adds nothing.
        status.organization = text("orgName").filter(|org| match &status.account {
            Some(email) => !org.starts_with(email.as_str()),
            None => true,
        });
    } else {
        let lower = stdout.to_lowercase();
        status.logged_in = lower.contains("logged in") && !lower.contains("not logged in");
        status.detail = first_line(stdout);
    }
}

fn parse_codex(ok: bool, stdout: &str, stderr: &str, status: &mut AuthStatus) {
    // `codex login status` prints e.g. "Logged in using ChatGPT" or "Not logged in".
    let line = first_line(stdout).or_else(|| first_line(stderr)).unwrap_or_default();
    let lower = line.to_lowercase();
    status.logged_in = ok && lower.contains("logged in") && !lower.contains("not logged in");
    if status.logged_in {
        status.method = line
            .split_once("using ")
            .map(|(_, m)| m.trim().trim_end_matches('.').to_string());
    }
    status.detail = Some(line).filter(|l| !l.is_empty());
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

/// Strip ANSI colour sequences (`ESC [ ... letter`) from CLI output.
fn strip_ansi(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for n in chars.by_ref() {
                    if n.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// Names of the providers OpenCode 1.x's `auth list` shows: lines like `●  Anthropic oauth` (stored
/// credentials) and `●  OpenAI OPENAI_API_KEY` (environment variables); the last word is the kind or
/// variable, the rest the provider.
fn opencode_providers_v1(stdout: &str) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    for line in strip_ansi(stdout).lines() {
        let Some(rest) = line.trim().strip_prefix('\u{25cf}') else { continue };
        let words: Vec<&str> = rest.split_whitespace().collect();
        let name = if words.len() > 1 { words[..words.len() - 1].join(" ") } else { words.join(" ") };
        if !name.is_empty() && !names.contains(&name) {
            names.push(name);
        }
    }
    names
}

/// Names from OpenCode 2.x's `auth list --format json`: `[{"id","name","connections":[...]}]`.
fn opencode_providers_v2(stdout: &str) -> Option<Vec<String>> {
    let v = serde_json::from_str::<serde_json::Value>(stdout).ok()?;
    let mut names: Vec<String> = Vec::new();
    for item in v.as_array()? {
        let id = item.get("id").and_then(|n| n.as_str()).unwrap_or("").trim();
        let name = item.get("name").and_then(|n| n.as_str()).map(str::trim).filter(|n| !n.is_empty());
        let name = if id == "opencode-go" { "OpenCode Go" } else { name.unwrap_or(id) };
        if !name.is_empty() && !names.iter().any(|n| n == name) {
            names.push(name.to_string());
        }
    }
    Some(names)
}

/// The OpenCode Go entry: "OpenCode Go" in both lines' lists, `opencode-go` as an id.
fn is_opencode_go(name: &str) -> bool {
    let n: String = name.chars().filter(|c| c.is_alphanumeric()).collect::<String>().to_lowercase();
    n == "opencodego"
}

/// OpenCode works without any sign-in (it ships free models), so an installed one is usable:
/// `logged_in` only says the status could be read. The providers it is connected to go in `account`.
fn opencode_status(providers: Vec<String>, status: &mut AuthStatus) {
    status.logged_in = true;
    status.method = Some("opencode".into());
    status.opencode_go = providers.iter().any(|p| is_opencode_go(p));
    status.account = Some(if providers.is_empty() { "Free models only".to_string() } else { providers.join(", ") });
    status.detail = status.account.clone();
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

/// The agents' sign-in state inside an environment: for each CLI installed there, its status command between
/// markers (`sh -c`, as the agent user). The phone runs the same script (`mobile/src/remote/auth.ts` `AUTH_SCRIPT`):
/// keep them in step. Only what the CLIs print is read; no credential file is opened.
pub(crate) const ENV_AUTH_SCRIPT: &str = r#"if command -v timeout >/dev/null 2>&1; then T="timeout 10"; else T=""; fi
if command -v claude >/dev/null 2>&1; then echo "@@claude"; $T claude auth status 2>/dev/null </dev/null; echo "@@exit $?"; fi
if command -v codex >/dev/null 2>&1; then echo "@@codex"; $T codex login status 2>&1 </dev/null; echo "@@exit $?"; fi
if command -v opencode >/dev/null 2>&1; then echo "@@opencode"; v=$(opencode --version 2>/dev/null </dev/null); case "$v" in 0.*|1.*) $T opencode auth list 2>&1 </dev/null ;; *) $T opencode auth list --standalone --format json 2>/dev/null </dev/null ;; esac; echo "@@exit $?"; fi
exit 0"#;

const ENV_AGENTS: [&str; 3] = ["claude", "codex", "opencode"];

/// [`ENV_AUTH_SCRIPT`]'s output: one status per agent, in order; one that printed nothing is not installed.
/// OpenCode's list that can't be read claims nothing beyond "usable", as here.
pub(crate) fn parse_env_auth(stdout: &str) -> Vec<AuthStatus> {
    let mut found: Vec<AuthStatus> = Vec::new();
    let mut current: Option<AuthStatus> = None;
    let mut body: Vec<&str> = Vec::new();
    for line in stdout.lines() {
        let line = line.trim_end_matches('\r');
        let mark = line.strip_prefix("@@").map(str::trim_end);
        if let Some(agent) = mark.filter(|m| ENV_AGENTS.contains(m)) {
            current = Some(AuthStatus { agent: agent.to_string(), installed: true, ..Default::default() });
            body.clear();
        } else if let Some(code) = mark.and_then(|m| m.strip_prefix("exit ")).filter(|_| current.is_some()) {
            let Some(mut s) = current.take() else { continue };
            let ok = code.trim() == "0";
            let output = body.join("\n");
            match s.agent.as_str() {
                "claude" => parse_claude(&output, &mut s),
                "codex" => parse_codex(ok, &output, "", &mut s),
                _ => {
                    let trimmed = output.trim();
                    let providers = if !ok {
                        None
                    } else if trimmed.starts_with('[') {
                        opencode_providers_v2(trimmed)
                    } else {
                        Some(opencode_providers_v1(&output))
                    };
                    match providers {
                        Some(p) => opencode_status(p, &mut s),
                        None => {
                            s.logged_in = true;
                            s.method = Some("opencode".into());
                        }
                    }
                }
            }
            if !s.logged_in && s.detail.is_none() {
                s.detail = first_line(&output);
            }
            found.push(s);
        } else if current.is_some() {
            body.push(line);
        }
    }
    ENV_AGENTS
        .iter()
        .map(|a| found.iter().find(|s| s.agent == *a).cloned().unwrap_or_else(|| AuthStatus { agent: a.to_string(), ..Default::default() }))
        .collect()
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
    fn parses_claude_json() {
        let mut s = AuthStatus::default();
        parse_claude(r#"{"loggedIn":true,"authMethod":"claude.ai","email":"a@b.c","subscriptionType":"max"}"#, &mut s);
        assert!(s.logged_in);
        assert_eq!(s.account.as_deref(), Some("a@b.c"));
        assert_eq!(s.plan.as_deref(), Some("max"));
        assert_eq!(s.organization, None);

        let mut s = AuthStatus::default();
        parse_claude(r#"{"loggedIn":true,"email":"a@b.c","orgName":"a@b.c's Organization"}"#, &mut s);
        assert_eq!(s.organization, None);
        parse_claude(r#"{"loggedIn":true,"email":"a@b.c","orgName":"Acme"}"#, &mut s);
        assert_eq!(s.organization.as_deref(), Some("Acme"));
    }

    #[test]
    fn reads_codex_plan_from_id_token() {
        use base64::Engine as _;
        let enc = |s: &str| base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(s);
        let payload = r#"{"email":"a@b.c","https://api.openai.com/auth":{"chatgpt_plan_type":"plus"}}"#;
        let json = format!(r#"{{"tokens":{{"id_token":"{}.{}.sig"}}}}"#, enc("{}"), enc(payload));
        assert_eq!(codex_claims(&json), (Some("a@b.c".into()), Some("plus".into())));
        assert_eq!(codex_claims("{}"), (None, None));
    }

    #[test]
    fn parses_env_auth_output() {
        let out = "@@claude\n{\"loggedIn\":true,\"email\":\"a@b.c\",\"subscriptionType\":\"max\"}\n@@exit 0\n\
                   @@opencode\n[{\"id\":\"opencode-go\",\"name\":\"OpenCode Go\",\"connections\":[{\"type\":\"credential\",\"method\":\"key\"}]}]\n@@exit 0\n";
        let s = parse_env_auth(out);
        assert_eq!(s.iter().map(|a| a.agent.as_str()).collect::<Vec<_>>(), ["claude", "codex", "opencode"]);
        assert!(s[0].installed && s[0].logged_in);
        assert_eq!(s[0].account.as_deref(), Some("a@b.c"));
        assert!(!s[1].installed && !s[1].logged_in, "codex printed nothing: not installed");
        assert!(s[2].installed && s[2].logged_in && s[2].opencode_go);
        assert_eq!(s[2].account.as_deref(), Some("OpenCode Go"));

        let s = parse_env_auth("@@codex\nNot logged in\n@@exit 1\n@@opencode\n[]\n@@exit 0\n");
        assert!(s[1].installed && !s[1].logged_in);
        assert_eq!(s[1].detail.as_deref(), Some("Not logged in"));
        assert!(s[2].logged_in && !s[2].opencode_go);
        assert_eq!(s[2].account.as_deref(), Some("Free models only"));
        // An OpenCode list that failed claims nothing about Go.
        let s = parse_env_auth("@@opencode\n@@exit 124\n");
        assert!(s[2].installed && s[2].logged_in && !s[2].opencode_go && s[2].account.is_none());
        assert!(parse_env_auth("").iter().all(|a| !a.installed));
    }

    #[test]
    fn parses_opencode_lists() {
        // 1.19.6, empty (captured, colour codes included).
        let empty = "\u{250c}  Credentials \u{1b}[90m~/.local/share/opencode/auth.json\n\u{2502}\n\u{2514}  0 credentials\n";
        assert!(opencode_providers_v1(empty).is_empty());
        // 1.x with credentials and an environment variable (shape from its source; not captured with real keys).
        let some = "\u{250c}  Credentials ~/.local/share/opencode/auth.json\n\u{2502}\n\u{25cf}  \u{1b}[0mAnthropic \u{1b}[90moauth\n\u{2502}\n\u{25cf}  OpenAI \u{1b}[90mapi\n\u{2514}  2 credentials\n\n\u{250c}  Environment\n\u{2502}\n\u{25cf}  OpenAI \u{1b}[90mOPENAI_API_KEY\n\u{2514}  1 environment variable\n";
        assert_eq!(opencode_providers_v1(some), ["Anthropic", "OpenAI"]);
        assert!(opencode_providers_v1("").is_empty());
        // 2.4.6 `auth list --standalone --format json`, empty (captured).
        assert_eq!(opencode_providers_v2("[]\n"), Some(vec![]));
        let json = r#"[{"id":"anthropic","name":"Anthropic","connections":[{"type":"credential","label":"x"}]},{"id":"o","name":"OpenAI","connections":[]}]"#;
        assert_eq!(opencode_providers_v2(json), Some(vec!["Anthropic".into(), "OpenAI".into()]));
        assert_eq!(opencode_providers_v2("not json"), None);
        assert_eq!(opencode_providers_v2("{}"), None);

        let mut s = AuthStatus::default();
        opencode_status(vec![], &mut s);
        assert!(s.logged_in);
        assert_eq!(s.account.as_deref(), Some("Free models only"));
        let mut s = AuthStatus::default();
        opencode_status(vec!["Anthropic".into(), "OpenAI".into()], &mut s);
        assert_eq!(s.account.as_deref(), Some("Anthropic, OpenAI"));
        assert_eq!(s.method.as_deref(), Some("opencode"));
        assert!(!s.opencode_go);
        let mut s = AuthStatus::default();
        opencode_status(vec!["OpenCode".into(), "OpenCode Go".into()], &mut s);
        assert!(s.opencode_go);
        assert_eq!(s.account.as_deref(), Some("OpenCode, OpenCode Go"));
        let v2 = r#"[{"id":"opencode-go","name":"Go","connections":[]}]"#;
        assert_eq!(opencode_providers_v2(v2), Some(vec!["OpenCode Go".into()]));
        assert!(is_opencode_go("opencode-go") && !is_opencode_go("OpenCode"));
    }

    #[test]
    fn parses_codex_lines() {
        let mut s = AuthStatus::default();
        parse_codex(true, "Logged in using ChatGPT\n", "", &mut s);
        assert!(s.logged_in);
        assert_eq!(s.method.as_deref(), Some("ChatGPT"));
        let mut s = AuthStatus::default();
        parse_codex(false, "", "Not logged in\n", &mut s);
        assert!(!s.logged_in);
    }
}
