//! The self-managed GitLab servers the user listed (`gitlab-hosts.json` in the data folder, no secrets).

use std::fs;
use std::path::PathBuf;

use crate::Ctx;

pub const GITLAB_COM: &str = "gitlab.com";
const HOSTS_FILE: &str = "gitlab-hosts.json";
/// At most this many self-managed servers in the list.
pub const MAX_HOSTS: usize = 50;

/// A host name, optionally with a port: what a person types for a self-managed server.
pub fn is_host(s: &str) -> bool {
    let (name, port) = match s.rsplit_once(':') {
        Some((n, p)) => (n, Some(p)),
        None => (s, None),
    };
    if let Some(p) = port {
        if p.is_empty() || p.len() > 5 || !p.bytes().all(|b| b.is_ascii_digit()) || p.parse::<u32>().map_or(true, |n| n == 0 || n > 65535) {
            return false;
        }
    }
    !name.is_empty()
        && name.len() <= 253
        && name.contains('.')
        && name.split('.').all(|l| {
            !l.is_empty() && l.len() <= 63 && !l.starts_with('-') && !l.ends_with('-')
                && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        })
}

/// A host the user typed, as stored and compared: trimmed, lower case, without a scheme, a path
/// or `www.`. None when it is no host name.
pub fn normalize_host(input: &str) -> Option<String> {
    let s = input.trim().to_ascii_lowercase();
    let s = s.strip_prefix("https://").or_else(|| s.strip_prefix("http://")).unwrap_or(&s);
    let s = s.split('/').next().unwrap_or("");
    let s = s.strip_prefix("www.").unwrap_or(s);
    is_host(s).then(|| s.to_string())
}

fn hosts_file(ctx: &Ctx) -> Result<PathBuf, String> {
    Ok(ctx.data_dir()?.join(HOSTS_FILE))
}

/// The self-managed GitLab servers the user listed (gitlab.com is never in it: it is always known).
pub fn custom_hosts(ctx: &Ctx) -> Vec<String> {
    let Ok(file) = hosts_file(ctx) else { return Vec::new() };
    let Ok(text) = fs::read_to_string(file) else { return Vec::new() };
    let list: Vec<String> = serde_json::from_str(&text).unwrap_or_default();
    clean_hosts(list.iter().map(String::as_str))
}

/// Valid, normalised, without duplicates or gitlab.com, at most `MAX_HOSTS`.
pub fn clean_hosts<'a>(list: impl IntoIterator<Item = &'a str>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for h in list {
        if let Some(h) = normalize_host(h) {
            if h != GITLAB_COM && !out.contains(&h) && out.len() < MAX_HOSTS {
                out.push(h);
            }
        }
    }
    out
}

pub fn save_hosts(ctx: &Ctx, list: &[String]) -> Result<(), String> {
    let file = hosts_file(ctx)?;
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    }
    let json = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    let tmp = file.with_extension("json.tmp");
    fs::write(&tmp, json)
        .and_then(|_| fs::rename(&tmp, &file))
        .map_err(|e| format!("Could not save {}: {e}", file.display()))
}

/// Add one server to the list (signing in to it from Mango does); a no-op for known ones.
pub fn remember_host(ctx: &Ctx, host: &str) -> Result<(), String> {
    let Some(host) = normalize_host(host) else { return Err(format!("\"{host}\" is not a server name.")) };
    if host == GITLAB_COM {
        return Ok(());
    }
    let mut list = custom_hosts(ctx);
    if list.contains(&host) {
        return Ok(());
    }
    list.push(host);
    save_hosts(ctx, &clean_hosts(list.iter().map(String::as_str)))
}
