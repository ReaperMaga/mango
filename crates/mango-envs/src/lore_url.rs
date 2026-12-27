//! Lore (Epic Games' version control) as text: server and repository addresses and names, checked before
//! they reach any command line, and what a failed `lore` run means. No process runs here.

use std::net::Ipv6Addr;

use serde::{Deserialize, Serialize};

use crate::text::strip_ansi;

pub const DEFAULT_PORT: u16 = 41337;
/// The CLI's port for a `lores://` address without one: 443, like `https://` (measured with lore
/// 0.14.0: `lores://host` sends gRPC to 443, `lores://host:41337` reaches the server).
pub const SECURE_DEFAULT_PORT: u16 = 443;

/// The port the CLI uses when the address names none.
pub fn default_port(secure: bool) -> u16 {
    if secure { SECURE_DEFAULT_PORT } else { DEFAULT_PORT }
}

// Exit codes of the CLI: its error codes (lore-base/src/error.rs).
pub const E_NOT_SUPPORTED: i32 = 9;
pub const E_NOT_AUTHENTICATED: i32 = 16;
pub const E_NOT_AUTHORIZED: i32 = 17;
pub const E_DISCONNECTED: i32 = 28;
pub const E_NOT_CONNECTED: i32 = 29;
pub const E_MAINTENANCE: i32 = 30;
pub const E_UNAVAILABLE: i32 = 32;
pub const E_NOT_FOUND: i32 = 79;
pub const E_REPO_NOT_FOUND: i32 = 89;

// ---------------------------------------------------------------------------
// URLs and names
// ---------------------------------------------------------------------------

/// A Lore server: `lore://host[:port]`, or `lores://host[:port]` for one the CLI authenticates (its
/// certificate checked, gRPC over TLS: what a server with sign-in needs, or tokens travel in the clear).
/// The host is a DNS name (lower case), an IPv4 address or a bracketed IPv6 address.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerUrl {
    pub host: String,
    pub port: Option<u16>,
    /// `lores://`.
    pub secure: bool,
}

impl ServerUrl {
    pub fn port_or_default(&self) -> u16 {
        self.port.unwrap_or(default_port(self.secure))
    }

    /// The host without IPv6 brackets, for name lookups.
    pub fn bare_host(&self) -> &str {
        self.host.trim_start_matches('[').trim_end_matches(']')
    }

    /// `lore://host[:port]/name` (the name already checked by [`valid_repo_name`]).
    pub fn repo(&self, name: &str) -> String {
        format!("{self}/{name}")
    }
}

impl std::fmt::Display for ServerUrl {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let scheme = if self.secure { "lores" } else { "lore" };
        match self.port {
            Some(p) => write!(f, "{scheme}://{}:{p}", self.host),
            None => write!(f, "{scheme}://{}", self.host),
        }
    }
}

/// What follows `lore://` or `lores://` (either in any case), and whether it was `lores://`.
pub fn strip_scheme(s: &str) -> Option<(&str, bool)> {
    for (scheme, secure) in [("lores://", true), ("lore://", false)] {
        if s.get(..scheme.len()).is_some_and(|p| p.eq_ignore_ascii_case(scheme)) {
            return Some((&s[scheme.len()..], secure));
        }
    }
    None
}

fn is_dns_name(s: &str) -> bool {
    s.len() <= 253
        && s.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        })
}

/// `host[:port]` after `lore://`, before any path.
fn parse_authority(authority: &str, whole: &str, secure: bool) -> Result<ServerUrl, String> {
    let bad = |why: &str| Err(format!("\"{whole}\" is not a Lore server address: {why}"));
    if authority.is_empty() {
        return bad("the server name is missing. Use lore://host or lore://host:port.");
    }
    if authority.contains('@') {
        return bad("leave the user name out; sign in in Settings > Version control > Lore instead.");
    }
    let (host, port) = if let Some(rest) = authority.strip_prefix('[') {
        let Some((ip, after)) = rest.split_once(']') else { return bad("the IPv6 address has no closing ].") };
        if ip.parse::<Ipv6Addr>().is_err() {
            return bad("the IPv6 address is not valid.");
        }
        let port = match after {
            "" => None,
            p => match p.strip_prefix(':') {
                Some(p) => Some(p),
                None => return bad("only a port may follow the address."),
            },
        };
        (format!("[{}]", ip.to_ascii_lowercase()), port)
    } else {
        let (host, port) = match authority.split_once(':') {
            Some((h, p)) => (h, Some(p)),
            None => (authority, None),
        };
        let host = host.to_ascii_lowercase();
        if !is_dns_name(&host) {
            return bad("use a server name (letters, digits, dots and dashes), an IPv4 address or [IPv6].");
        }
        (host, port)
    };
    let port = match port {
        None => None,
        Some(p) => {
            let n = (!p.is_empty() && p.len() <= 5 && p.bytes().all(|b| b.is_ascii_digit()))
                .then(|| p.parse::<u32>().ok())
                .flatten()
                .filter(|n| (1..=65535).contains(n));
            match n {
                Some(n) => Some(n as u16),
                None => return bad("the port must be a number from 1 to 65535."),
            }
        }
    };
    Ok(ServerUrl { host, port, secure })
}

/// Splits `lore[s]://authority[/path]`, refusing anything a URL could smuggle in (query, fragment,
/// userinfo, whitespace, control characters). The flag is `lores://`.
fn split_url(s: &str) -> Result<(&str, &str, bool), String> {
    if s.chars().any(|c| c.is_whitespace() || c.is_control()) || s.len() > 600 {
        return Err(format!("\"{}\" is not a Lore address: it has spaces or other characters a URL can't hold.", s.trim()));
    }
    // The scheme is case-insensitive; anything else is not a Lore address.
    let Some((rest, secure)) = strip_scheme(s) else {
        return Err(format!("\"{s}\" is not a Lore address. It starts with lore:// or lores://, like lore://lore.example.com."));
    };
    if rest.contains(['?', '#', '\\']) {
        return Err(format!("\"{s}\" is not a Lore address: leave out ?, # and \\."));
    }
    Ok(match rest.split_once('/') {
        Some((a, p)) => (a, p, secure),
        None => (rest, "", secure),
    })
}

/// A server address as typed (`lore://host[:port]`, one trailing `/` allowed). The scheme's default port
/// is kept out of the result, so `lore://h:41337` and `lore://h` are the same server (and
/// `lores://h:443` and `lores://h`; `lores://h:41337` keeps its port).
pub fn parse_server_url(s: &str) -> Result<ServerUrl, String> {
    let s = s.trim();
    let (authority, path, secure) = split_url(s)?;
    if !path.is_empty() {
        return Err(format!(
            "\"{s}\" names a repository. A server is only lore://host or lore://host:port; the repository is picked when you create or clone."
        ));
    }
    let mut url = parse_authority(authority, s, secure)?;
    if url.port == Some(default_port(secure)) {
        url.port = None;
    }
    Ok(url)
}

/// A repository name on a server: letters, digits, `/`, `-`, `_`, `.`; no empty, `.` or `..` part,
/// not starting with `-` or `.`.
pub fn valid_repo_name(s: &str) -> Result<(), String> {
    let ok = !s.is_empty()
        && s.len() <= 200
        && !s.starts_with(['-', '.', '/'])
        && !s.ends_with('/')
        && s.chars().all(|c| c.is_ascii_alphanumeric() || "/-_.".contains(c))
        && s.split('/').all(|part| !part.is_empty() && part != "." && part != "..");
    ok.then_some(()).ok_or_else(|| {
        format!("\"{s}\" can't be a Lore repository name. Use letters, digits, -, _ and . (and / between parts).")
    })
}

/// A repository address, `lore://host[:port]/name`: the server and the name. The URL comes back with
/// the scheme's default port dropped.
pub fn parse_repo_url(s: &str) -> Result<(ServerUrl, String), String> {
    let s = s.trim();
    let (authority, path, secure) = split_url(s)?;
    let mut server = parse_authority(authority, s, secure)?;
    if server.port == Some(default_port(secure)) {
        server.port = None;
    }
    let name = path.trim_end_matches('/');
    if name.is_empty() {
        return Err(format!("\"{s}\" names a server but no repository. Add its name: lore://host/repository."));
    }
    valid_repo_name(name)?;
    Ok((server, name.to_string()))
}


/// Where a server runs when Mango set it up: an Incus instance of a saved environment server.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LoreOrigin {
    pub host_id: String,
    pub instance: String,
}

/// A new project's Lore repository: on `server` (`lore://host[:port]`), or only on this computer
/// (`server` null, `lore repository create --offline`).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoreNew {
    #[serde(default)]
    pub server: Option<String>,
    pub repository: String,
}

/// `lore` (validated) as what to run: the server, if any, and the repository name.
pub fn lore_target(lore: &LoreNew) -> Result<(Option<ServerUrl>, String), String> {
    let server = match lore.server.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(s) => Some(parse_server_url(s)?),
        None => None,
    };
    let name = lore.repository.trim();
    valid_repo_name(name)?;
    Ok((server, name.to_string()))
}

/// A `lore://` or `lores://` address (any case), cloned with `lore` rather than git.
pub fn is_lore_url(url: &str) -> bool {
    strip_scheme(url.trim()).is_some()
}

// ---------------------------------------------------------------------------
// What went wrong
// ---------------------------------------------------------------------------

pub fn is_unavailable_text(text: &str) -> bool {
    let text = text.to_ascii_lowercase();
    text.contains("lore service unavailable")
        || text.contains("failed to send command to lore service")
        || text.contains("service is not running")
        || text.contains("no service is running")
        || text.contains("no service could be reached or started")
        || (text.contains("lore service") && (text.contains("not running") || text.contains("unavailable")))
}

/// The CLI's error, as one line: `[Error] Disconnected from server` → "Disconnected from server"
/// (the `at …` trace lines dropped), tokens hidden.
pub fn error_line(text: &str) -> Option<String> {
    let text = strip_ansi(text);
    let lines: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let line = lines
        .iter()
        .find_map(|l| l.strip_prefix("[Error]"))
        .or_else(|| lines.iter().copied().find(|l| l.to_ascii_lowercase().starts_with("error")))
        .or_else(|| lines.iter().copied().find(|l| !l.starts_with("at ") && !l.starts_with("[Warn]")))?;
    let line = line.trim().trim_start_matches(':').trim();
    (!line.is_empty()).then(|| crate::text::scrub(line))
}

/// A failed `lore` run on `url` as something a person can act on: what happened and what to do. `what`
/// is the action ("create the repository", "clone …").
pub fn explain(code: Option<i32>, said: &str, server: &str, what: &str) -> String {
    if is_unavailable_text(said) {
        return format!("Could not {what}: Lore's background service isn't running and couldn't be started. Run `lore service start` in a terminal, then try again.");
    }
    let line = error_line(said).unwrap_or_default();
    let lower = said.to_ascii_lowercase();
    match code {
        Some(E_NOT_AUTHENTICATED) => format!("Could not {what}: you're not signed in to {server}. Sign in in Settings > Version control > Lore, then try again."),
        Some(E_NOT_AUTHORIZED) => format!("Could not {what}: your account on {server} isn't allowed to. Ask the server's admin for access."),
        Some(E_DISCONNECTED | E_NOT_CONNECTED | E_UNAVAILABLE) => format!(
            "Could not {what}: {server} did not answer. Check that the server is running and that its port is open (Lore uses TCP and UDP on the same port). Settings > Version control > Lore can check it."
        ),
        Some(E_MAINTENANCE) => format!("Could not {what}: {server} is down for maintenance. Try again later."),
        Some(E_NOT_FOUND | E_REPO_NOT_FOUND) if what.starts_with("clone") => {
            format!("Could not {what}: there is no such repository on {server}. Check the name (Settings > Version control > Lore lists them).")
        }
        Some(124) => format!("Could not {what}: {server} took too long and Mango stopped waiting."),
        // The server's refusal ("creating repository on server: … already exist with id …"), not a folder
        // that already holds a repository.
        _ if lower.contains("on server") && lower.contains("already exist") => format!(
            "Could not {what}: {server} already has a repository with that name. Clone it instead, or pick another name."
        ),
        _ if line.is_empty() => format!("Could not {what} (lore exited with {}).", code.map(|c| c.to_string()).unwrap_or_else(|| "a signal".into())),
        _ => format!("Could not {what}: {line}"),
    }
}
