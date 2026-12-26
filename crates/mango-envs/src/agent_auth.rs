//! Reading what the agent CLIs say about their sign-in: here (`auth.rs` in the desktop app) and inside
//! an environment ([`ENV_AUTH_SCRIPT`], [`parse_env_auth`]). Nothing here signs in or out.

use serde::Serialize;

use crate::text::strip_ansi;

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

pub fn first_line(s: &str) -> Option<String> {
    s.lines().map(str::trim).find(|l| !l.is_empty()).map(str::to_string)
}

pub fn parse_claude(stdout: &str, status: &mut AuthStatus) {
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

pub fn parse_codex(ok: bool, stdout: &str, stderr: &str, status: &mut AuthStatus) {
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

/// Names of the providers OpenCode 1.x's `auth list` shows: lines like `●  Anthropic oauth` (stored
/// credentials) and `●  OpenAI OPENAI_API_KEY` (environment variables); the last word is the kind or
/// variable, the rest the provider.
pub fn opencode_providers_v1(stdout: &str) -> Vec<String> {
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
pub fn opencode_providers_v2(stdout: &str) -> Option<Vec<String>> {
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
pub fn is_opencode_go(name: &str) -> bool {
    let n: String = name.chars().filter(|c| c.is_alphanumeric()).collect::<String>().to_lowercase();
    n == "opencodego"
}

/// OpenCode works without any sign-in (it ships free models), so an installed one is usable:
/// `logged_in` only says the status could be read. The providers it is connected to go in `account`.
pub fn opencode_status(providers: Vec<String>, status: &mut AuthStatus) {
    status.logged_in = true;
    status.method = Some("opencode".into());
    status.opencode_go = providers.iter().any(|p| is_opencode_go(p));
    status.account = Some(if providers.is_empty() { "Free models only".to_string() } else { providers.join(", ") });
    status.detail = status.account.clone();
}

/// The agents' sign-in state inside an environment: for each CLI installed there, its status command between
/// markers (`sh -c`, as the agent user). The phone runs the same script (`mobile/src/remote/auth.ts` `AUTH_SCRIPT`):
/// keep them in step. Only what the CLIs print is read; no credential file is opened.
pub const ENV_AUTH_SCRIPT: &str = r#"if command -v timeout >/dev/null 2>&1; then T="timeout 10"; else T=""; fi
if command -v claude >/dev/null 2>&1; then echo "@@claude"; $T claude auth status 2>/dev/null </dev/null; echo "@@exit $?"; fi
if command -v codex >/dev/null 2>&1; then echo "@@codex"; $T codex login status 2>&1 </dev/null; echo "@@exit $?"; fi
if command -v opencode >/dev/null 2>&1; then echo "@@opencode"; v=$(opencode --version 2>/dev/null </dev/null); case "$v" in 0.*|1.*) $T opencode auth list 2>&1 </dev/null ;; *) $T opencode auth list --standalone --format json 2>/dev/null </dev/null ;; esac; echo "@@exit $?"; fi
exit 0"#;

pub const ENV_AGENTS: [&str; 3] = ["claude", "codex", "opencode"];

/// [`ENV_AUTH_SCRIPT`]'s output: one status per agent, in order; one that printed nothing is not installed.
/// OpenCode's list that can't be read claims nothing beyond "usable", as here.
pub fn parse_env_auth(stdout: &str) -> Vec<AuthStatus> {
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
