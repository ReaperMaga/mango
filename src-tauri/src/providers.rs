//! Anthropic-compatible providers (DeepSeek, the coding plans of Z.ai, Kimi and MiniMax, and a custom
//! endpoint): each is the Claude Code CLI started with the provider's endpoint, models and API key in its
//! environment, shown in the app as an agent of its own beside Claude Code on the user's own sign-in.
//!
//! This module is the only place that knows the endpoints and the environment ([`PRESETS`]); the frontend
//! only names an id. The API key lives in the OS keychain (Windows Credential Manager, macOS Keychain,
//! Secret Service) under the app's identifier, so the dev build keeps keys of its own. It goes nowhere
//! but the keychain and the environment of the Claude Code process a run starts: never into a file, a log,
//! an error message or a command line. A provider runs in remote environments only when the user turned that on
//! for it ("Use in remote environments", `remote` in `providers.json`, off by default); the key then travels on
//! the SSH connection's standard input, never its command line: a first line a start wrapper reads and exports
//! before it runs Claude Code ([`remote_wrap`]), or the coordinator's handoff line ([`handoff_entry`]).
//!
//! The custom provider's endpoint and models (no secrets) are kept in `providers.json` in the app data folder.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

const FILE: &str = "providers.json";
const MODELS_MAX: usize = 12;
const MODEL_MAX: usize = 128;
const NAME_MAX: usize = 40;
const URL_MAX: usize = 2048;
const KEY_MAX: usize = 1024;

/// Every provider id, in the order the app shows them.
pub const IDS: [&str; 5] = ["deepseek", "zai", "kimi", "minimax", "custom"];

pub fn is_provider(id: &str) -> bool {
    IDS.contains(&id)
}

#[derive(Default)]
pub struct ProvidersState {
    lock: Mutex<()>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Billing {
    /// Per token, from a prepaid balance or an account.
    Tokens,
    /// A monthly coding plan.
    Plan,
}

impl Billing {
    fn id(self) -> &'static str {
        match self {
            Billing::Tokens => "tokens",
            Billing::Plan => "plan",
        }
    }
}

/// Where Claude Code sends the key: `ANTHROPIC_AUTH_TOKEN` is a bearer token, `ANTHROPIC_API_KEY` the x-api-key header.
const AUTH_TOKEN: &str = "ANTHROPIC_AUTH_TOKEN";
const API_KEY: &str = "ANTHROPIC_API_KEY";

struct Preset {
    id: &'static str,
    name: &'static str,
    billing: Billing,
    base_url: &'static str,
    auth_var: &'static str,
    env: &'static [(&'static str, &'static str)],
    key_url: &'static str,
    manage_url: &'static str,
}

/// The fixed providers, from each vendor's own Claude Code instructions (checked 2026-12-02).
const PRESETS: [Preset; 4] = [
    Preset {
        id: "deepseek",
        name: "DeepSeek",
        billing: Billing::Tokens,
        base_url: "https://api.deepseek.com/anthropic",
        auth_var: AUTH_TOKEN,
        env: &[
            ("ANTHROPIC_MODEL", "deepseek-flash[1m]"),
            ("ANTHROPIC_DEFAULT_OPUS_MODEL", "deepseek-v4-pro[1m]"),
            ("ANTHROPIC_DEFAULT_SONNET_MODEL", "deepseek-flash[1m]"),
            ("ANTHROPIC_DEFAULT_HAIKU_MODEL", "deepseek-flash"),
            ("CLAUDE_CODE_SUBAGENT_MODEL", "deepseek-flash"),
            ("CLAUDE_CODE_EFFORT_LEVEL", "max"),
            ("CLAUDE_CODE_AUTO_COMPACT_WINDOW", "786432"),
        ],
        key_url: "https://platform.deepseek.com/api_keys",
        manage_url: "https://platform.deepseek.com/top_up",
    },
    Preset {
        id: "zai",
        name: "Z.ai GLM Coding Plan",
        billing: Billing::Plan,
        base_url: "https://api.z.ai/api/anthropic",
        auth_var: AUTH_TOKEN,
        env: &[
            ("ANTHROPIC_MODEL", "glm-5.4[1m]"),
            ("ANTHROPIC_DEFAULT_OPUS_MODEL", "glm-5.4[1m]"),
            ("ANTHROPIC_DEFAULT_SONNET_MODEL", "glm-5.4[1m]"),
            ("ANTHROPIC_DEFAULT_HAIKU_MODEL", "glm-5.3-flash[1m]"),
            ("CLAUDE_CODE_SUBAGENT_MODEL", "glm-5.3-flash[1m]"),
            ("CLAUDE_CODE_AUTO_COMPACT_WINDOW", "1000000"),
            ("CLAUDE_CODE_MAX_CONTEXT_TOKENS", "1000000"),
            ("API_TIMEOUT_MS", "3000000"),
        ],
        key_url: "https://z.ai/manage-apikey/apikey-list",
        manage_url: "https://z.ai/manage-apikey/subscription",
    },
    Preset {
        id: "kimi",
        name: "Kimi Code",
        billing: Billing::Plan,
        base_url: "https://api.kimi.com/coding/",
        auth_var: API_KEY,
        env: &[
            ("ANTHROPIC_MODEL", "k3.1-pro"),
            ("ANTHROPIC_DEFAULT_FABLE_MODEL", "k3.1-pro"),
            ("ANTHROPIC_DEFAULT_OPUS_MODEL", "k3.1-pro"),
            ("ANTHROPIC_DEFAULT_SONNET_MODEL", "k3.1-pro"),
            ("ANTHROPIC_DEFAULT_HAIKU_MODEL", "k3.1-pro"),
            ("CLAUDE_CODE_SUBAGENT_MODEL", "k3.1-pro"),
            ("CLAUDE_CODE_EFFORT_LEVEL", "high"),
            ("CLAUDE_CODE_AUTO_COMPACT_WINDOW", "262144"),
            ("CLAUDE_CODE_MAX_CONTEXT_TOKENS", "262144"),
        ],
        key_url: "https://www.kimi.com/code/console",
        manage_url: "https://www.kimi.com/membership/subscription",
    },
    Preset {
        id: "minimax",
        name: "MiniMax M Plan",
        billing: Billing::Plan,
        base_url: "https://api.minimax.io/anthropic",
        auth_var: AUTH_TOKEN,
        env: &[
            ("ANTHROPIC_MODEL", "MiniMax-M3.1-Flash[1m]"),
            ("ANTHROPIC_DEFAULT_OPUS_MODEL", "MiniMax-M3.1-Flash[1m]"),
            ("ANTHROPIC_DEFAULT_SONNET_MODEL", "MiniMax-M3.1-Flash[1m]"),
            ("ANTHROPIC_DEFAULT_HAIKU_MODEL", "MiniMax-M3.1-Flash[1m]"),
            ("CLAUDE_CODE_SUBAGENT_MODEL", "MiniMax-M3.1-Flash[1m]"),
            ("CLAUDE_CODE_AUTO_COMPACT_WINDOW", "524288"),
            ("CLAUDE_CODE_EFFORT_LEVEL", "max"),
        ],
        key_url: "https://platform.minimax.io/console/plan",
        manage_url: "https://platform.minimax.io/console/plan",
    },
];

fn preset(id: &str) -> Option<&'static Preset> {
    PRESETS.iter().find(|p| p.id == id)
}

/// Refuses anything that is not a provider id.
fn known(id: &str) -> Result<(), String> {
    if is_provider(id) {
        Ok(())
    } else {
        Err(format!("Unknown provider \"{id}\""))
    }
}

/// The custom Anthropic-compatible endpoint, as the user set it up. No secrets.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomProvider {
    #[serde(default)]
    pub name: String,
    pub base_url: String,
    pub models: Vec<String>,
    #[serde(default)]
    pub fast_model: String,
    #[serde(default)]
    pub api_key_header: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderInfo {
    pub id: String,
    pub name: String,
    pub billing: &'static str,
    pub base_url: String,
    pub key_set: bool,
    /// The user lets it run in remote environments (its key then goes there over SSH, for the run's process only).
    pub remote: bool,
    pub key_url: String,
    pub manage_url: String,
    pub custom: Option<CustomProvider>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BalanceLine {
    pub currency: String,
    pub total: String,
    pub granted: String,
    pub topped_up: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderBalance {
    pub available: bool,
    pub balances: Vec<BalanceLine>,
}

/// The provider's name as the user sees it (the custom one's own, when it has one).
fn display_name(id: &str, custom: Option<&CustomProvider>) -> String {
    match preset(id) {
        Some(p) => p.name.to_string(),
        None => custom.map(|c| c.name.trim()).filter(|n| !n.is_empty()).unwrap_or("Custom").to_string(),
    }
}

/* ---------- the run's environment ---------- */

/// Inherited variables a provider run must not see: an exported Anthropic setting could otherwise send the
/// run (and its key) somewhere else, or pick models the provider does not have. Removed before anything is set.
pub const CLEARED: &[&str] = &[
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_BASE_URL",
    "ANTHROPIC_MODEL",
    "ANTHROPIC_SMALL_FAST_MODEL",
    "ANTHROPIC_DEFAULT_FABLE_MODEL",
    "ANTHROPIC_DEFAULT_OPUS_MODEL",
    "ANTHROPIC_DEFAULT_SONNET_MODEL",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL",
    "ANTHROPIC_CUSTOM_HEADERS",
    "ANTHROPIC_BETAS",
    "CLAUDE_CODE_SUBAGENT_MODEL",
    "CLAUDE_CODE_USE_BEDROCK",
    "CLAUDE_CODE_USE_VERTEX",
    "CLAUDE_CODE_USE_FOUNDRY",
    "CLAUDE_CODE_EFFORT_LEVEL",
    "CLAUDE_CODE_AUTO_COMPACT_WINDOW",
    "CLAUDE_CODE_MAX_CONTEXT_TOKENS",
    "API_TIMEOUT_MS",
    "CLAUDE_CODE_SUBPROCESS_ENV_SCRUB",
];

/// What a provider run changes in Claude Code's environment: `remove` first, then `set`, last of all.
/// No `Debug`: `set` holds the key.
pub struct RunEnv {
    pub remove: &'static [&'static str],
    pub set: Vec<(String, String)>,
    /// The variable in `set` that holds the key (`ANTHROPIC_AUTH_TOKEN` or `ANTHROPIC_API_KEY`).
    pub key_var: &'static str,
    /// `--settings` for Claude Code: every variable of `set` but the key, as settings `env`. A settings file's
    /// `env` (the user's, or a project's `.claude/settings.json`) replaces the process environment, so without
    /// this one, which ranks above them, a base URL there would get the provider's key. No secret: it is argv.
    pub settings: String,
}

/// Whether the tools, hooks and MCP servers a run starts lose the key from their environment
/// (`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`), so `env` in a command can't put it into the chat. Every mode but
/// Full auto: there Claude Code would ask before each command (the scrub turns auto-approval off), so the run
/// keeps the vendors' own setup, the key in the environment. `args` are the run's, as the frontend built them.
pub fn scrubs(args: &[String]) -> bool {
    !args.windows(2).any(|w| w[0] == "--permission-mode" && w[1] == "bypassPermissions")
}

impl RunEnv {
    #[cfg(test)]
    fn get(&self, name: &str) -> Option<&str> {
        self.set.iter().find(|(k, _)| k == name).map(|(_, v)| v.as_str())
    }
}

/// The environment of a run of `id` with `key`. `custom` is the saved custom provider (needed for `custom` only).
pub fn run_env(id: &str, custom: Option<&CustomProvider>, key: &str) -> Result<RunEnv, String> {
    known(id)?;
    let mut set: Vec<(String, String)> = Vec::new();
    let mut put = |k: &str, v: &str| set.push((k.to_string(), v.to_string()));
    let key_var = match preset(id) {
        Some(p) => p.auth_var,
        None => {
            if custom.is_some_and(|c| c.api_key_header) {
                API_KEY
            } else {
                AUTH_TOKEN
            }
        }
    };
    match preset(id) {
        Some(p) => {
            put("ANTHROPIC_BASE_URL", p.base_url);
            put(p.auth_var, key);
            for (k, v) in p.env {
                put(k, v);
            }
        }
        None => {
            let c = custom.ok_or_else(not_set_up)?;
            let first = c.models.first().map(String::as_str).ok_or_else(not_set_up)?;
            let fast = if c.fast_model.is_empty() { first } else { c.fast_model.as_str() };
            put("ANTHROPIC_BASE_URL", &c.base_url);
            put(if c.api_key_header { API_KEY } else { AUTH_TOKEN }, key);
            put("ANTHROPIC_MODEL", first);
            put("ANTHROPIC_DEFAULT_OPUS_MODEL", first);
            put("ANTHROPIC_DEFAULT_SONNET_MODEL", first);
            put("ANTHROPIC_DEFAULT_HAIKU_MODEL", fast);
            put("CLAUDE_CODE_SUBAGENT_MODEL", fast);
        }
    }
    // No telemetry to Anthropic from a run that is not Anthropic's.
    put("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1");
    let env: serde_json::Map<String, serde_json::Value> = set
        .iter()
        .filter(|(k, _)| k != AUTH_TOKEN && k != API_KEY)
        .map(|(k, v)| (k.clone(), serde_json::Value::String(v.clone())))
        .collect();
    let settings = serde_json::json!({ "env": env }).to_string();
    Ok(RunEnv { remove: CLEARED, set, key_var, settings })
}

impl RunEnv {
    /// The key (the value of `key_var`).
    fn key(&self) -> &str {
        self.set.iter().find(|(k, _)| k == self.key_var).map(|(_, v)| v.as_str()).unwrap_or("")
    }

    /// Every variable of `set` but the key, in order.
    pub fn public(&self) -> Vec<(String, String)> {
        self.set.iter().filter(|(k, _)| k != AUTH_TOKEN && k != API_KEY).cloned().collect()
    }
}

/* ---------- in remote environments ---------- */

/// `sh -c` script that starts Claude Code for a provider in a remote environment. The key is the first line of
/// its standard input (Mango writes it there over the SSH connection); the rest of stdin is the CLI's own, untouched
/// (a POSIX shell's `read` takes one byte at a time from a pipe). Arguments: the names to unset (inherited Anthropic
/// settings, after the login shell's profile ran), `--set`, the non-secret `NAME=VALUE`s, `--key`, the key's
/// variable, `--`, the program and its arguments. The key reaches only `export`, a shell builtin: never an argv.
pub const REMOTE_WRAP: &str = r#"IFS= read -r key || { echo "Mango: the provider's key did not arrive." >&2; exit 1; }
while [ $# -gt 0 ] && [ "$1" != "--set" ]; do unset "$1"; shift; done; shift
while [ $# -gt 0 ] && [ "$1" != "--key" ]; do export "$1"; shift; done; shift
var=$1; shift; shift
export "$var=$key"; key=
exec "$@""#;

/// What a remote run of a provider starts (the program and its arguments, for the detached run script) and the
/// line to write first to its input (the key, then a newline). `args` are Claude Code's, as the frontend built
/// them; `--settings` (no key) is added here, as for a local run, and the scrub in every mode but Full auto.
/// No `Debug`: `key_line` is the key.
pub struct RemoteStart {
    pub argv: Vec<String>,
    pub key_line: String,
}

pub fn remote_wrap(run: &RunEnv, args: &[String]) -> RemoteStart {
    let mut argv: Vec<String> = vec!["sh".into(), "-c".into(), REMOTE_WRAP.into(), "mango-provider".into()];
    argv.extend(run.remove.iter().map(|s| s.to_string()));
    argv.push("--set".into());
    argv.extend(run.public().into_iter().map(|(k, v)| format!("{k}={v}")));
    if scrubs(args) {
        argv.push("CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1".into());
    }
    argv.extend(["--key".to_string(), run.key_var.to_string(), "--".into(), "claude".into()]);
    argv.extend(args.iter().cloned());
    argv.extend(["--settings".to_string(), run.settings.clone()]);
    RemoteStart { argv, key_line: format!("{}\n", run.key()) }
}

/// Whether the user lets provider `id` run in remote environments. Blocking (reads `providers.json`).
pub fn allowed_remotely(app: &AppHandle, id: &str) -> bool {
    read_file(app).map(|f| f.remote.iter().any(|k| k == id)).unwrap_or(false)
}

/// Everything a remote run of provider `id` needs, when the user allows it there; otherwise the refusal that names the switch.
pub fn prepare_remote_run(app: &AppHandle, id: &str) -> Result<RunEnv, String> {
    known(id)?;
    if !allowed_remotely(app, id) {
        return Err(remote_refusal(app, id));
    }
    prepare_run(app, id)
}

/// One provider in a coordinator's handoff (`coordinator.rs`): the shape is written at the top of `coordinator.rs`. Holds the key: never logged or shown.
pub fn handoff_entry(app: &AppHandle, id: &str) -> Result<serde_json::Value, String> {
    let run = prepare_remote_run(app, id)?;
    let custom = if id == "custom" { load(app).ok().flatten() } else { None };
    Ok(handoff_json(&display_name(id, custom.as_ref()), &run))
}

/// The handoff entry for a prepared run: its name, the non-secret environment, the variables to clear first, the
/// `--settings` content (no key), the key's variable and the key.
pub fn handoff_json(name: &str, run: &RunEnv) -> serde_json::Value {
    let env: serde_json::Map<String, serde_json::Value> =
        run.public().into_iter().map(|(k, v)| (k, serde_json::Value::String(v))).collect();
    serde_json::json!({
        "name": name,
        "env": env,
        "remove": run.remove,
        "settings": run.settings,
        "keyVar": run.key_var,
        "key": run.key(),
    })
}

fn not_set_up() -> String {
    "Set up the custom provider's endpoint and models in Settings > Agents first.".into()
}

/// Everything a local run of provider `id` needs, read now (blocking: the keychain and the custom config).
pub fn prepare_run(app: &AppHandle, id: &str) -> Result<RunEnv, String> {
    known(id)?;
    let custom = if id == "custom" {
        Some(load(app)?.ok_or_else(not_set_up)?)
    } else {
        None
    };
    let name = display_name(id, custom.as_ref());
    let key = key_get(&service(app), id, &name)?
        .ok_or_else(|| format!("Add your {name} API key in Settings > Agents first."))?;
    if clean_key(&key).is_err() {
        return Err(format!("The saved {name} API key can't be used. Save it again in Settings > Agents."));
    }
    run_env(id, custom.as_ref(), &key)
}

/// Why a provider can't run in a remote environment: the user has not allowed it there.
pub fn remote_refusal(app: &AppHandle, id: &str) -> String {
    let custom = if id == "custom" { load(app).ok().flatten() } else { None };
    let name = display_name(id, custom.as_ref());
    format!("{name} runs only on this computer. To use it in remote environments, turn on \"Use in remote environments\" for it in Settings > Agents.")
}

/// What `agent_auth_status` says for a provider: a saved key (and, for custom, its endpoint) counts as signed in.
pub fn auth_status(app: &AppHandle, id: &str) -> Result<crate::auth::AuthStatus, String> {
    known(id)?;
    let custom = if id == "custom" { load(app).ok().flatten() } else { None };
    let configured = id != "custom" || custom.is_some();
    let key_set = read_file(app)?.keys.iter().any(|k| k == id);
    let billing = preset(id).map(|p| p.billing).unwrap_or(Billing::Tokens);
    Ok(crate::auth::AuthStatus {
        agent: id.to_string(),
        installed: crate::bin::find("claude").is_some(),
        logged_in: configured && key_set,
        account: None,
        plan: Some(match billing {
            Billing::Tokens => "Pay as you go".into(),
            Billing::Plan => "Coding plan".into(),
        }),
        organization: None,
        method: Some("API key".into()),
        detail: None,
        opencode_go: false,
    })
}

/// Signing out of a provider: its key leaves the keychain.
pub fn forget_key(app: &AppHandle, id: &str) -> Result<(), String> {
    known(id)?;
    let custom = if id == "custom" { load(app).ok().flatten() } else { None };
    key_delete(&service(app), id, &display_name(id, custom.as_ref()))?;
    mark_key(app, id, false)
}

/* ---------- the keychain ---------- */

/// The keychain service: the app's identifier, so the dev build keeps its own keys.
fn service(app: &AppHandle) -> String {
    app.config().identifier.clone()
}

fn user(id: &str) -> String {
    format!("provider:{id}")
}

/// A keychain error a person can act on. Never the secret: variants that carry its bytes are not shown.
pub(crate) fn keychain_error(what: &str, e: keyring::Error) -> String {
    use keyring::Error as E;
    let why = match e {
        E::NoDefaultStore => {
            "this computer has no keychain Mango can use (on Linux, a Secret Service such as GNOME Keyring or KWallet must be running; start it, then restart Mango)".to_string()
        }
        E::NoStorageAccess(_) => "the keychain is locked or refused access".to_string(),
        E::PlatformFailure(err) => format!("the keychain failed ({err})"),
        E::TooLong(..) => "the key is too long for the keychain".to_string(),
        E::BadEncoding(_) | E::BadDataFormat(..) => "the saved key is not readable text".to_string(),
        E::Ambiguous(_) => "the keychain holds more than one entry for it".to_string(),
        _ => "the keychain refused it".to_string(),
    };
    format!("Could not {what}: {why}.")
}

fn entry(service: &str, id: &str, name: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(service, &user(id)).map_err(|e| keychain_error(&format!("open the keychain for the {name} key"), e))
}

/// The saved key, `None` when there is none. Blocking.
fn key_get(service: &str, id: &str, name: &str) -> Result<Option<String>, String> {
    match entry(service, id, name)?.get_password() {
        Ok(key) => Ok(Some(key)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(keychain_error(&format!("read the {name} key from the keychain"), e)),
    }
}

fn key_set(service: &str, id: &str, name: &str, key: &str) -> Result<(), String> {
    entry(service, id, name)?
        .set_password(key)
        .map_err(|e| keychain_error(&format!("save the {name} key in the keychain"), e))
}

/// Takes the key out; no key is fine too.
fn key_delete(service: &str, id: &str, name: &str) -> Result<(), String> {
    match entry(service, id, name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(keychain_error(&format!("remove the {name} key from the keychain"), e)),
    }
}

/// A key as it may be saved: trimmed, 1..=1024 printable ASCII characters without spaces.
/// The message never repeats the key.
fn clean_key(key: &str) -> Result<&str, String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("Paste the API key first.".into());
    }
    if key.len() > KEY_MAX {
        return Err(format!("That API key is longer than {KEY_MAX} characters; check what was pasted."));
    }
    if !key.chars().all(|c| ('!'..='~').contains(&c)) {
        return Err("An API key has no spaces, line breaks or non-ASCII characters; check what was pasted.".into());
    }
    Ok(key)
}

/* ---------- the custom provider's config ---------- */

/// `providers.json`. `keys` names the providers with a key in the keychain, so listing them never reads a
/// secret (a keychain may ask the user for each read: macOS after an update, a locked Secret Service).
/// Only a run and the balance read the key itself.
#[derive(Default, Serialize, Deserialize)]
struct ProvidersFile {
    #[serde(default)]
    custom: Option<CustomProvider>,
    #[serde(default)]
    keys: Vec<String>,
    /// The providers the user lets run in remote environments.
    #[serde(default)]
    remote: Vec<String>,
}

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|d| d.join(FILE))
        .map_err(|e| format!("Could not locate the app data folder: {e}"))
}

/// What `providers.json` holds; empty when there is none. A custom provider that no longer reads as one
/// (hand-edited, from a newer build) is simply not set up, and unknown ids are dropped.
fn read_file(app: &AppHandle) -> Result<ProvidersFile, String> {
    let file = file(app)?;
    match fs::read_to_string(&file) {
        Ok(text) => {
            let mut f = serde_json::from_str::<ProvidersFile>(&text).unwrap_or_default();
            f.custom = f.custom.and_then(|c| clean_custom(c).ok());
            f.keys.retain(|k| is_provider(k));
            f.keys.sort();
            f.keys.dedup();
            f.remote.retain(|k| is_provider(k));
            f.remote.sort();
            f.remote.dedup();
            Ok(f)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(ProvidersFile::default()),
        Err(e) => Err(format!("Could not read {}: {e}", file.display())),
    }
}

/// The saved custom provider; `None` when there is none.
fn load(app: &AppHandle) -> Result<Option<CustomProvider>, String> {
    Ok(read_file(app)?.custom)
}

fn write_file(app: &AppHandle, f: &ProvidersFile) -> Result<(), String> {
    let file = file(app)?;
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    }
    let json = serde_json::to_string_pretty(f).map_err(|e| e.to_string())?;
    let tmp = file.with_extension("json.tmp");
    crate::mcp::write_private(&tmp, json.as_bytes())
        .and_then(|_| fs::rename(&tmp, &file))
        .map_err(|e| format!("Could not save {}: {e}", file.display()))
}

/// Changes `providers.json` under the lock.
fn update_file(app: &AppHandle, change: impl FnOnce(&mut ProvidersFile)) -> Result<(), String> {
    let state = app.state::<ProvidersState>();
    let _guard = state.lock.lock().unwrap_or_else(|e| e.into_inner());
    let mut f = read_file(app)?;
    change(&mut f);
    write_file(app, &f)
}

fn mark_key(app: &AppHandle, id: &str, saved: bool) -> Result<(), String> {
    update_file(app, |f| {
        f.keys.retain(|k| k != id);
        if saved {
            f.keys.push(id.to_string());
        }
    })
}

fn model_chars(s: &str) -> bool {
    s.chars().all(|c| c.is_ascii_alphanumeric() || "._:/@+-[]".contains(c))
}

fn clean_model(field: &str, model: &str) -> Result<String, String> {
    let m = model.trim();
    if m.len() > MODEL_MAX {
        return Err(format!("{field}: keep each model id under {} characters.", MODEL_MAX + 1));
    }
    if !model_chars(m) {
        return Err(format!("{field}: \"{m}\" has characters a model id can't have (letters, digits and . _ : / @ + - [ ] only)."));
    }
    Ok(m.to_string())
}

/// The endpoint as Claude Code gets it: https (http only on this computer), no credentials, query or
/// fragment, no trailing slash, and not the /v1 path Claude Code adds itself.
fn clean_base_url(raw: &str) -> Result<String, String> {
    let raw = raw.trim();
    let bad = |why: &str| Err(format!("Base URL: {why}"));
    if raw.is_empty() {
        return bad("enter the provider's Anthropic-compatible endpoint, such as https://api.example.com/anthropic.");
    }
    if raw.len() > URL_MAX || raw.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return bad("it can't contain spaces or line breaks.");
    }
    let url = match reqwest::Url::parse(raw) {
        Ok(u) => u,
        Err(_) => return bad("that is not a web address, such as https://api.example.com/anthropic."),
    };
    // The parser lower-cases host names and writes addresses in their usual form ("127.1" is 127.0.0.1).
    let local = match url.host_str() {
        Some(host) if !host.is_empty() => matches!(host, "localhost" | "127.0.0.1" | "[::1]"),
        _ => return bad("it needs a host name."),
    };
    match url.scheme() {
        "https" => {}
        "http" if local => {}
        "http" => return bad("use https. Plain http is only for a server on this computer (localhost, 127.0.0.1 or [::1])."),
        _ => return bad("use an https:// address."),
    }
    if !url.username().is_empty() || url.password().is_some() {
        return bad("leave the user name and password out of it: the key is saved separately.");
    }
    if url.query().is_some() || url.fragment().is_some() {
        return bad("it can't have a ? query or # part.");
    }
    let path = url.path().trim_end_matches('/').to_ascii_lowercase();
    if path.ends_with("/v1") || path.ends_with("/v1/messages") {
        return bad("leave out /v1 and /v1/messages: Claude Code adds them itself.");
    }
    Ok(url.as_str().trim_end_matches('/').to_string())
}

/// The custom provider as it is saved, or why it can't be.
fn clean_custom(c: CustomProvider) -> Result<CustomProvider, String> {
    let name = c.name.trim().to_string();
    if name.chars().count() > NAME_MAX {
        return Err(format!("Name: keep it under {} characters.", NAME_MAX + 1));
    }
    if name.chars().any(char::is_control) {
        return Err("Name: it can't contain line breaks or control characters.".into());
    }
    let base_url = clean_base_url(&c.base_url)?;
    let mut models: Vec<String> = Vec::new();
    for m in &c.models {
        if m.trim().is_empty() {
            continue;
        }
        let m = clean_model("Models", m)?;
        if !models.contains(&m) {
            models.push(m);
        }
    }
    if models.is_empty() {
        return Err("Models: add at least one model id the provider offers.".into());
    }
    if models.len() > MODELS_MAX {
        return Err(format!("Models: {MODELS_MAX} at most."));
    }
    let fast_model = if c.fast_model.trim().is_empty() { String::new() } else { clean_model("Fast model", &c.fast_model)? };
    Ok(CustomProvider { name, base_url, models, fast_model, api_key_header: c.api_key_header })
}

/* ---------- the balance ---------- */

#[derive(Deserialize)]
struct RawBalance {
    #[serde(default)]
    is_available: bool,
    #[serde(default)]
    balance_infos: Vec<RawBalanceInfo>,
}

#[derive(Deserialize)]
struct RawBalanceInfo {
    #[serde(default)]
    currency: String,
    #[serde(default)]
    total_balance: String,
    #[serde(default)]
    granted_balance: String,
    #[serde(default)]
    topped_up_balance: String,
}

/// DeepSeek's `/user/balance` answer.
fn parse_balance(text: &str) -> Result<ProviderBalance, String> {
    let raw: RawBalance =
        serde_json::from_str(text).map_err(|_| "DeepSeek's balance answer was not what Mango expected.".to_string())?;
    Ok(ProviderBalance {
        available: raw.is_available,
        balances: raw
            .balance_infos
            .into_iter()
            .map(|b| BalanceLine {
                currency: b.currency,
                total: b.total_balance,
                granted: b.granted_balance,
                topped_up: b.topped_up_balance,
            })
            .collect(),
    })
}

async fn deepseek_balance(key: String) -> Result<ProviderBalance, String> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let client = reqwest::Client::builder()
        .user_agent(concat!("Mango/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Could not ask DeepSeek for the balance: {e}"))?;
    let res = client
        .get("https://api.deepseek.com/user/balance")
        .header("Authorization", format!("Bearer {key}"))
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "DeepSeek did not answer in time when asked for the balance.".to_string()
            } else {
                "Could not reach DeepSeek to read the balance. Check this computer's connection.".to_string()
            }
        })?;
    let status = res.status();
    if status == reqwest::StatusCode::UNAUTHORIZED {
        return Err("DeepSeek did not accept the key. Check it in Settings > Agents.".into());
    }
    if !status.is_success() {
        return Err(format!("DeepSeek answered {status} when asked for the balance."));
    }
    let text = res.text().await.map_err(|_| "DeepSeek's balance answer was cut off.".to_string())?;
    parse_balance(&text)
}

/* ---------- commands ---------- */

async fn blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("Background task failed: {e}"))?
}

/// Every provider, with whether a key is saved (never the key).
#[tauri::command]
pub async fn providers_list(app: AppHandle) -> Result<Vec<ProviderInfo>, String> {
    blocking(move || {
        let file = read_file(&app)?;
        let custom = file.custom;
        IDS.iter()
            .map(|&id| {
                let mine = if id == "custom" { custom.clone() } else { None };
                let name = display_name(id, mine.as_ref());
                let key_set = file.keys.iter().any(|k| k == id);
                let remote = file.remote.iter().any(|k| k == id);
                Ok(match preset(id) {
                    Some(p) => ProviderInfo {
                        id: id.into(),
                        name,
                        billing: p.billing.id(),
                        base_url: p.base_url.into(),
                        key_set,
                        remote,
                        key_url: p.key_url.into(),
                        manage_url: p.manage_url.into(),
                        custom: None,
                    },
                    None => ProviderInfo {
                        id: id.into(),
                        name,
                        billing: Billing::Tokens.id(),
                        base_url: String::new(),
                        key_set,
                        remote,
                        key_url: String::new(),
                        manage_url: String::new(),
                        custom: mine,
                    },
                })
            })
            .collect()
    })
    .await
}

/// Saves `provider`'s API key in the keychain.
#[tauri::command]
pub async fn provider_key_save(app: AppHandle, provider: String, key: String) -> Result<(), String> {
    known(&provider)?;
    blocking(move || {
        let key = clean_key(&key)?;
        let custom = if provider == "custom" { load(&app).ok().flatten() } else { None };
        key_set(&service(&app), &provider, &display_name(&provider, custom.as_ref()), key)?;
        mark_key(&app, &provider, true)
    })
    .await
}

/// Lets `provider` run in remote environments, or not (`allowed`). Its key goes there only with a run.
#[tauri::command]
pub async fn provider_remote_set(app: AppHandle, provider: String, allowed: bool) -> Result<(), String> {
    known(&provider)?;
    blocking(move || {
        update_file(&app, |f| {
            f.remote.retain(|k| k != &provider);
            if allowed {
                f.remote.push(provider);
            }
        })
    })
    .await
}

/// Takes `provider`'s key out of the keychain; no key is fine.
#[tauri::command]
pub async fn provider_key_clear(app: AppHandle, provider: String) -> Result<(), String> {
    known(&provider)?;
    blocking(move || forget_key(&app, &provider)).await
}

/// Checks and saves the custom provider, returning it as saved.
#[tauri::command]
pub async fn provider_custom_save(app: AppHandle, custom: CustomProvider) -> Result<CustomProvider, String> {
    blocking(move || {
        let custom = clean_custom(custom)?;
        let saved = custom.clone();
        update_file(&app, move |f| f.custom = Some(saved))?;
        Ok(custom)
    })
    .await
}

/// The provider's prepaid balance (DeepSeek only); `None` for the others or when no key is saved.
#[tauri::command]
pub async fn provider_balance(app: AppHandle, provider: String) -> Result<Option<ProviderBalance>, String> {
    known(&provider)?;
    if provider != "deepseek" {
        return Ok(None);
    }
    // No marker: no key, and the keychain is not asked.
    let key = blocking(move || {
        if !read_file(&app)?.keys.iter().any(|k| k == "deepseek") {
            return Ok(None);
        }
        key_get(&service(&app), "deepseek", "DeepSeek")
    })
    .await?;
    match key {
        Some(key) => deepseek_balance(key).await.map(Some),
        None => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn custom(fast: &str) -> CustomProvider {
        CustomProvider {
            name: "Mine".into(),
            base_url: "https://llm.example.com/anthropic".into(),
            models: vec!["big-1".into(), "small-1".into()],
            fast_model: fast.into(),
            api_key_header: false,
        }
    }

    #[test]
    fn deepseek_env() {
        let env = run_env("deepseek", None, "sk-abc").unwrap();
        assert_eq!(env.remove, CLEARED);
        assert_eq!(env.get("ANTHROPIC_BASE_URL"), Some("https://api.deepseek.com/anthropic"));
        assert_eq!(env.get("ANTHROPIC_AUTH_TOKEN"), Some("sk-abc"));
        assert_eq!(env.get("ANTHROPIC_API_KEY"), None);
        assert_eq!(env.get("ANTHROPIC_MODEL"), Some("deepseek-flash[1m]"));
        assert_eq!(env.get("ANTHROPIC_DEFAULT_OPUS_MODEL"), Some("deepseek-v4-pro[1m]"));
        assert_eq!(env.get("ANTHROPIC_DEFAULT_HAIKU_MODEL"), Some("deepseek-flash"));
        assert_eq!(env.get("CLAUDE_CODE_EFFORT_LEVEL"), Some("max"));
        assert_eq!(env.get("CLAUDE_CODE_AUTO_COMPACT_WINDOW"), Some("786432"));
        assert_eq!(env.get("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"), Some("1"));
        // Everything set was cleared first, apart from the traffic switch.
        for (k, _) in &env.set {
            assert!(CLEARED.contains(&k.as_str()) || k == "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "{k}");
        }
    }

    #[test]
    fn kimi_sends_the_key_as_api_key() {
        let env = run_env("kimi", None, "kimi-key").unwrap();
        assert_eq!(env.get("ANTHROPIC_API_KEY"), Some("kimi-key"));
        assert_eq!(env.get("ANTHROPIC_AUTH_TOKEN"), None);
        assert_eq!(env.get("ANTHROPIC_BASE_URL"), Some("https://api.kimi.com/coding/"));
        assert_eq!(env.get("ANTHROPIC_DEFAULT_FABLE_MODEL"), Some("k3.1-pro"));
        assert_eq!(env.get("CLAUDE_CODE_MAX_CONTEXT_TOKENS"), Some("262144"));
    }

    #[test]
    fn settings_carry_everything_but_the_key() {
        for (id, key) in [("deepseek", "sk-secret-1"), ("kimi", "sk-secret-2")] {
            let env = run_env(id, None, key).unwrap();
            assert!(!env.settings.contains(key), "{id}: the key must stay out of argv");
            let json: serde_json::Value = serde_json::from_str(&env.settings).unwrap();
            let vars = json["env"].as_object().unwrap();
            assert!(!vars.contains_key("ANTHROPIC_AUTH_TOKEN") && !vars.contains_key("ANTHROPIC_API_KEY"));
            for (k, v) in &env.set {
                if k != "ANTHROPIC_AUTH_TOKEN" && k != "ANTHROPIC_API_KEY" {
                    assert_eq!(vars[k].as_str(), Some(v.as_str()), "{id}: {k}");
                }
            }
        }
        let custom = custom("");
        let env = run_env("custom", Some(&custom), "sk-secret-3").unwrap();
        assert!(!env.settings.contains("sk-secret-3"));
        assert!(env.settings.contains(&custom.base_url));
    }

    #[test]
    fn scrubs_unless_full_auto() {
        let args = |mode: &str| ["-p", "--permission-mode", mode, "--model", "x"].map(String::from).to_vec();
        assert!(scrubs(&args("default")));
        assert!(scrubs(&args("acceptEdits")));
        assert!(scrubs(&args("plan")));
        assert!(!scrubs(&args("bypassPermissions")));
        assert!(scrubs(&[]));
        assert!(CLEARED.contains(&"CLAUDE_CODE_SUBPROCESS_ENV_SCRUB"));
    }

    #[test]
    fn key_markers_read_from_the_file() {
        let f: ProvidersFile = serde_json::from_str(r#"{"keys":["deepseek","nope"]}"#).unwrap();
        assert_eq!(f.keys, vec!["deepseek", "nope"]);
        // An older file has no markers: no key is taken as saved.
        let f: ProvidersFile = serde_json::from_str(r#"{"custom":null}"#).unwrap();
        assert!(f.keys.is_empty());
    }

    #[test]
    fn every_preset_is_complete() {
        for p in &PRESETS {
            let env = run_env(p.id, None, "k").unwrap();
            assert_eq!(env.get(p.auth_var), Some("k"));
            assert!(env.get("ANTHROPIC_MODEL").is_some(), "{}", p.id);
            assert!(p.base_url.starts_with("https://"));
        }
        assert_eq!(run_env("zai", None, "k").unwrap().get("API_TIMEOUT_MS"), Some("3000000"));
        assert_eq!(run_env("minimax", None, "k").unwrap().get("CLAUDE_CODE_AUTO_COMPACT_WINDOW"), Some("524288"));
    }

    #[test]
    fn custom_env() {
        let env = run_env("custom", Some(&custom("")), "c-key").unwrap();
        assert_eq!(env.get("ANTHROPIC_BASE_URL"), Some("https://llm.example.com/anthropic"));
        assert_eq!(env.get("ANTHROPIC_AUTH_TOKEN"), Some("c-key"));
        assert_eq!(env.get("ANTHROPIC_MODEL"), Some("big-1"));
        assert_eq!(env.get("ANTHROPIC_DEFAULT_OPUS_MODEL"), Some("big-1"));
        assert_eq!(env.get("ANTHROPIC_DEFAULT_SONNET_MODEL"), Some("big-1"));
        assert_eq!(env.get("ANTHROPIC_DEFAULT_HAIKU_MODEL"), Some("big-1"));
        assert_eq!(env.get("CLAUDE_CODE_SUBAGENT_MODEL"), Some("big-1"));
        assert_eq!(env.get("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"), Some("1"));

        let mut c = custom("small-1");
        c.api_key_header = true;
        let env = run_env("custom", Some(&c), "c-key").unwrap();
        assert_eq!(env.get("ANTHROPIC_API_KEY"), Some("c-key"));
        assert_eq!(env.get("ANTHROPIC_AUTH_TOKEN"), None);
        assert_eq!(env.get("ANTHROPIC_MODEL"), Some("big-1"));
        assert_eq!(env.get("ANTHROPIC_DEFAULT_HAIKU_MODEL"), Some("small-1"));
        assert_eq!(env.get("CLAUDE_CODE_SUBAGENT_MODEL"), Some("small-1"));

        assert!(run_env("custom", None, "k").is_err());
        assert!(run_env("claude", None, "k").is_err());
    }

    #[test]
    fn names() {
        assert_eq!(display_name("deepseek", None), "DeepSeek");
        assert_eq!(display_name("custom", None), "Custom");
        assert_eq!(display_name("custom", Some(&custom(""))), "Mine");
    }

    #[test]
    fn keys() {
        assert_eq!(clean_key("  sk-abc123\n").unwrap(), "sk-abc123");
        assert!(clean_key("   ").is_err());
        assert!(clean_key("sk abc").is_err());
        assert!(clean_key("sk-ключ").is_err());
        assert!(clean_key(&"a".repeat(1025)).is_err());
        assert!(clean_key(&"a".repeat(1024)).is_ok());
        // The message never repeats the key.
        let e = clean_key("secret value").unwrap_err();
        assert!(!e.contains("secret"));
    }

    #[test]
    fn base_urls() {
        let ok = |s: &str| clean_base_url(s).unwrap();
        assert_eq!(ok(" https://api.example.com/anthropic/ "), "https://api.example.com/anthropic");
        assert_eq!(ok("https://api.example.com"), "https://api.example.com");
        assert_eq!(ok("http://localhost:4000"), "http://localhost:4000");
        assert_eq!(ok("http://127.0.0.1:4000/x"), "http://127.0.0.1:4000/x");
        assert_eq!(ok("http://[::1]:4000"), "http://[::1]:4000");
        for bad in [
            "",
            "api.example.com",
            "http://api.example.com",
            "http://192.168.1.2:4000",
            "ftp://example.com",
            "https://user:pw@example.com",
            "https://example.com/?a=1",
            "https://example.com/#x",
            "https://example.com/v1",
            "https://example.com/anthropic/v1/",
            "https://example.com/V1/messages",
            "https://exa mple.com",
        ] {
            let e = clean_base_url(bad).unwrap_err();
            assert!(e.starts_with("Base URL:"), "{bad}: {e}");
        }
        assert!(clean_base_url("https://example.com/v1").unwrap_err().contains("Claude Code adds"));
    }

    #[test]
    fn custom_providers() {
        let c = clean_custom(CustomProvider {
            name: "  Local  ".into(),
            base_url: "http://localhost:4000/".into(),
            models: vec![" qwen3[1m] ".into(), "".into(), "qwen3[1m]".into(), "org/model:7b@v2+x".into()],
            fast_model: " tiny ".into(),
            api_key_header: true,
        })
        .unwrap();
        assert_eq!(c.name, "Local");
        assert_eq!(c.base_url, "http://localhost:4000");
        assert_eq!(c.models, vec!["qwen3[1m]".to_string(), "org/model:7b@v2+x".to_string()]);
        assert_eq!(c.fast_model, "tiny");
        assert!(c.api_key_header);

        let with = |f: &dyn Fn(&mut CustomProvider)| {
            let mut c = custom("");
            f(&mut c);
            clean_custom(c)
        };
        assert!(with(&|c| c.models = vec![]).unwrap_err().starts_with("Models:"));
        assert!(with(&|c| c.models = vec!["  ".into()]).unwrap_err().starts_with("Models:"));
        assert!(with(&|c| c.models = (0..13).map(|i| format!("m{i}")).collect()).unwrap_err().starts_with("Models:"));
        assert!(with(&|c| c.models = vec!["has space".into()]).unwrap_err().starts_with("Models:"));
        assert!(with(&|c| c.models = vec!["m".repeat(129)]).unwrap_err().starts_with("Models:"));
        assert!(with(&|c| c.fast_model = "bad;model".into()).unwrap_err().starts_with("Fast model:"));
        assert!(with(&|c| c.name = "n".repeat(41)).unwrap_err().starts_with("Name:"));
        assert!(with(&|c| c.name = "a\nb".into()).unwrap_err().starts_with("Name:"));
        assert!(with(&|c| c.name = String::new()).is_ok());
        assert!(with(&|c| c.models = (0..12).map(|i| format!("m{i}")).collect()).is_ok());
    }

    #[test]
    fn custom_provider_json_is_camel_case() {
        let c: CustomProvider =
            serde_json::from_str(r#"{"name":"","baseUrl":"https://x.io","models":["a"],"fastModel":"","apiKeyHeader":true}"#).unwrap();
        assert!(c.api_key_header);
        let v = serde_json::to_value(&c).unwrap();
        assert!(v.get("baseUrl").is_some() && v.get("fastModel").is_some());
    }

    #[test]
    fn parses_balance() {
        let b = parse_balance(
            r#"{"is_available": true, "balance_infos": [{"currency":"CNY","total_balance":"110.00","granted_balance":"10.00","topped_up_balance":"100.00"}]}"#,
        )
        .unwrap();
        assert_eq!(
            b,
            ProviderBalance {
                available: true,
                balances: vec![BalanceLine {
                    currency: "CNY".into(),
                    total: "110.00".into(),
                    granted: "10.00".into(),
                    topped_up: "100.00".into(),
                }],
            }
        );
        let v = serde_json::to_value(&b).unwrap();
        assert_eq!(v["balances"][0]["toppedUp"], "100.00");
        let empty = parse_balance(r#"{"is_available": false, "balance_infos": []}"#).unwrap();
        assert!(!empty.available && empty.balances.is_empty());
        assert!(parse_balance("<html>").is_err());
    }

    #[test]
    fn unknown_ids_are_refused() {
        assert!(known("deepseek").is_ok());
        assert!(known("claude").is_err());
        assert!(known("../x").is_err());
    }

    /// Saves, reads and deletes a throwaway entry in this computer's real keychain.
    /// `cargo test real_keychain -- --ignored`
    #[test]
    #[ignore]
    fn real_keychain() {
        let service = "dev.mango.app.keychain-test";
        let id = "deepseek";
        let _ = key_delete(service, id, "Test");
        assert_eq!(key_get(service, id, "Test").unwrap(), None);
        key_set(service, id, "Test", "sk-test-1234567890").unwrap();
        let read = key_get(service, id, "Test");
        // Clean up before asserting, so a failure leaves nothing behind.
        key_delete(service, id, "Test").unwrap();
        assert_eq!(read.unwrap().as_deref(), Some("sk-test-1234567890"));
        assert_eq!(key_get(service, id, "Test").unwrap(), None);
        // Deleting what is not there is fine.
        key_delete(service, id, "Test").unwrap();
    }

    #[test]
    fn a_remote_run_gets_its_key_on_stdin_only() {
        let key = "sk-remote-secret-9";
        let run = run_env("deepseek", None, key).unwrap();
        let args: Vec<String> = ["-p", "--output-format", "stream-json"].map(String::from).to_vec();
        let start = remote_wrap(&run, &args);
        assert_eq!(start.key_line, format!("{key}\n"));
        let joined = start.argv.join(" ");
        assert!(!joined.contains(key), "never on the command line");
        assert_eq!(&start.argv[..4], ["sh", "-c", REMOTE_WRAP, "mango-provider"]);
        // Inherited settings cleared, the endpoint set, the scrub (not Full auto), the key's variable named, --settings without it.
        assert!(start.argv.iter().any(|a| a == "ANTHROPIC_BASE_URL"));
        assert!(start.argv.iter().any(|a| a == "ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic"));
        assert!(start.argv.iter().any(|a| a == "CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1"));
        let key_at = start.argv.iter().position(|a| a == "--key").unwrap();
        assert_eq!(start.argv[key_at + 1], "ANTHROPIC_AUTH_TOKEN");
        assert_eq!(start.argv[key_at + 3], "claude");
        assert_eq!(start.argv[start.argv.len() - 2], "--settings");
        assert!(!start.argv.last().unwrap().contains(key));
        // Full auto keeps the key for its tools, as locally.
        let auto: Vec<String> = ["--permission-mode", "bypassPermissions"].map(String::from).to_vec();
        assert!(!remote_wrap(&run, &auto).argv.iter().any(|a| a == "CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1"));
        // The custom provider with the x-api-key header names that variable.
        let c = CustomProvider { name: "Mine".into(), base_url: "https://llm.example.com".into(), models: vec!["m1".into()], fast_model: String::new(), api_key_header: true };
        assert_eq!(remote_wrap(&run_env("custom", Some(&c), key).unwrap(), &args).argv.iter().position(|a| a == "ANTHROPIC_API_KEY").is_some(), true);
        // The ssh command line of such a run (as `agent_spawn` builds it) has no key either.
        let host = crate::envs::EnvHost {
            id: "h".into(), name: "Lab".into(), ssh: "me@lab".into(), port: None, identity_file: None, incus_remote: None,
            tailscale: None, public_address: None, known_hosts: None, direct: None, machine: None,
        };
        let (program, rest) = start.argv.split_first().unwrap();
        let line = crate::agent_proc::remote::start_line(&host, "dev", "/home/agent/shop", None, "run-1", program, rest).unwrap();
        assert!(!line.join(" ").contains(key) && !crate::envs::ssh::line(&line).contains(key));
        // The coordinator's entry: the key in `key` only.
        let h = handoff_json("DeepSeek", &run);
        assert_eq!(h["key"], key);
        assert!(!h["env"].to_string().contains(key) && !h["settings"].as_str().unwrap().contains(key));
    }

    /// The wrapper itself, with the local `sh`: the key from the first line, exported, the rest of stdin left to
    /// the program, inherited settings gone, and nothing of the key in any process's argv.
    #[cfg(unix)]
    #[test]
    fn the_remote_wrapper_takes_the_key_from_its_first_line() {
        use std::io::Write;
        use std::process::{Command, Stdio};
        let run = run_env("deepseek", None, "sk-wrap-7").unwrap();
        let mut start = remote_wrap(&run, &[]);
        // In place of claude: print what it got.
        let claude = start.argv.iter().position(|a| a == "claude").unwrap();
        start.argv.truncate(claude);
        start.argv.extend(["sh", "-c", "echo \"token=$ANTHROPIC_AUTH_TOKEN url=$ANTHROPIC_BASE_URL model=${ANTHROPIC_MODEL:-} cleared=${ANTHROPIC_CUSTOM_HEADERS:-none}\"; cat"].map(String::from));
        let mut child = Command::new(&start.argv[0])
            .args(&start.argv[1..])
            .env("ANTHROPIC_CUSTOM_HEADERS", "x: evil")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        child.stdin.take().unwrap().write_all(format!("{}{{\"type\":\"user\"}}\n", start.key_line).as_bytes()).unwrap();
        let out = String::from_utf8(child.wait_with_output().unwrap().stdout).unwrap();
        assert_eq!(out, "token=sk-wrap-7 url=https://api.deepseek.com/anthropic model=deepseek-flash[1m] cleared=none\n{\"type\":\"user\"}\n");
    }
}
