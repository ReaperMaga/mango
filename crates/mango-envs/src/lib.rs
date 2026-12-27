//! Remote environments: Incus instances (containers and VMs) on a "master"
//! server Mango reaches over SSH.
//!
//! Mango runs nothing of its own on the master: every action is one `ssh`
//! invocation that runs the master's `incus` CLI (which may in turn talk to
//! IncusOS hosts through an Incus remote). Sign-in is the user's own SSH
//! setup (keys, agent, `~/.ssh/config`); Mango never sees a password.
//!
//! Shared by the desktop app (`src-tauri/src/envs/`, thin Tauri commands) and Mango Cloud (`server/`), so
//! there is no Tauri here: what a command needs from the program around it is its [`Ctx`].
//! [`dispatch()`] runs a command by name; docs/development/mango-cloud.md is the contract.
//!
//! - `ssh`:     building and running `ssh … incus …` command lines, quoting
//! - `hosts`:   the saved masters (`environments.json`), validation, probing
//! - `incus`:   listing, creating, starting/stopping/deleting instances
//! - `recipes`: one-click components (agents, gh, Node.js, Java, desktop, GPU desktop,
//!              Unity, Tailscale) and their install/update scripts, run in a PTY the user
//!              watches; the versions Node.js and Java offer, the Unity Editor picked
//! - `lore`:    a Lore server's state in an instance, and publishing it outside the
//!              server (Incus proxy devices on the master)
//! - `remote`:  a shell or sign-in terminal inside an instance, and the
//!              desktop (noVNC) tunnel
//! - `server`:  installing, updating and initialising Incus itself on the master
//! - `token`:   share links (`mango://join/…`)
//! - `shares`:  sharing an environment, or a single machine (the owner's side)
//! - `join`:    joining one from a link (a "direct" host: SSH straight into the
//!              environment as its agent user, no master, no Incus)
//! - `machine`: a single machine without Incus (`EnvHost::machine`): the machine is
//!              the one environment, set up with the same components, signed in to
//!              as its agent user with a key Mango makes for it; its Lore server
//! - `keys`:    adding and taking off one public key on a server or machine
//! - `pty`:     terminals, `bin` finding programs, `agent_auth` what the agent CLIs say of their
//!              sign-in, `lore_url` Lore addresses, `gitlab_hosts` the user's GitLab servers

pub mod agent_auth;
pub mod bin;
pub mod ctx;
pub mod dispatch;
pub mod gitlab_hosts;
pub mod hosts;
pub mod incus;
pub mod join;
pub mod keys;
pub mod lore;
pub mod lore_auth;
pub mod lore_machines;
pub mod lore_release;
pub mod lore_url;
pub mod machine;
pub mod pty;
pub mod recipes;
pub mod remote;
pub mod server;
pub mod shares;
pub mod ssh;
pub mod text;
pub mod token;

pub use ctx::{Ctx, Shell};
pub use dispatch::{dispatch, is_command, COMMANDS};

use serde::{Deserialize, Serialize};

/// The account the agents run as inside every instance (created by the `base` component).
pub const AGENT_USER: &str = "agent";
pub const AGENT_HOME: &str = "/home/agent";

/// A master server: where Mango SSHes to run `incus`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvHost {
    pub id: String,
    pub name: String,
    /// `user@host`, or an alias from `~/.ssh/config`.
    pub ssh: String,
    pub port: Option<u16>,
    /// A private key on this computer; `None` uses the user's SSH defaults.
    pub identity_file: Option<String>,
    /// The Incus remote (on the master) holding the instances; `None` is the master's default.
    pub incus_remote: Option<String>,
    /// Join new instances to a tailnet; `None` keeps Tailscale out of it.
    pub tailscale: Option<EnvTailscale>,
    /// The address other people reach this server (or machine) at, for share links over a public
    /// port (a machine's: its SSH server's port); `None` uses the host name of `ssh`.
    #[serde(default)]
    pub public_address: Option<String>,
    /// Set for one taken from Mango Cloud: a `known_hosts` file of Mango's own with the host keys the server
    /// knows it by (under the name `ssh::pin_name`). Nothing else is accepted, and ssh never asks.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub known_hosts: Option<String>,
    /// Set for an environment joined from a share link: SSH goes straight into that
    /// environment (as its agent user), there is no master and no Incus.
    #[serde(default)]
    pub direct: Option<EnvDirect>,
    /// Set for a single machine without Incus: it is its own one environment. `ssh`,
    /// `port` and `identity_file` are the user's own account there (setting it up);
    /// everything else signs in as the agent user with Mango's key for it.
    #[serde(default)]
    pub machine: Option<EnvMachine>,
}

impl EnvHost {
    /// The one environment of a host without Incus (joined from a link, or a machine).
    pub fn single(&self) -> Option<&str> {
        match (&self.direct, &self.machine) {
            (Some(d), _) => Some(&d.instance),
            (None, Some(m)) => Some(&m.instance),
            (None, None) => None,
        }
    }
}

/// A single machine (see `machine`): reached over SSH, no Incus, the machine itself the environment.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvMachine {
    /// Its name as an environment (in `env://` paths), fixed when it is added.
    pub instance: String,
    /// Mango's own private key for it (`env-keys/<host id>` in the app data folder): it signs in as the
    /// agent user, whose `authorized_keys` setting the machine up adds the public half to.
    pub key_file: String,
    /// That key's public half, one `authorized_keys` line (`ssh-ed25519 … mango-machine:<host id>`).
    pub public_key: String,
    /// The user's own account there signs in with a password, which ssh asks for in a terminal (setting
    /// up only; Mango never sees it). Keys are then never tried for it.
    #[serde(default)]
    pub password: bool,
    /// The Lore server Mango set up there (Docker or a service), as it was last set up.
    #[serde(default)]
    pub lore: Option<crate::lore_machines::LoreSetup>,
}

/// A joined environment (see `token`): reached directly, with the key from the link.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvDirect {
    /// The environment's name, shown as the host's only instance.
    pub instance: String,
    /// Its pinned SSH host key: the base64 blob of an `ssh-ed25519` key.
    pub host_key: String,
    /// Where it was shared from, as the link says (e.g. "forge/dev").
    pub shared_from: String,
    /// The share's id.
    pub share_id: String,
    /// When access ends (unix ms); `None` = no end.
    pub expires_at: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvTailscale {
    /// Tags to advertise, e.g. `tag:mango` (the tailnet's ACLs decide what they may reach).
    #[serde(default)]
    pub tags: Vec<String>,
    /// A file *on the master* holding a Tailscale auth key. `None`: interactive sign-in
    /// (the installer prints a login link). Mango never reads the key itself.
    pub auth_key_file: Option<String>,
}

/// Which instance of which master: what the frontend sends to address one.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvRemote {
    pub host_id: String,
    pub instance: String,
}

/// A folder inside an instance, from a remote project's path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EnvFolder {
    pub host_id: String,
    pub instance: String,
    /// Absolute, checked by [`valid_instance_dir`].
    pub dir: String,
}

/// Where remote projects live in the frontend: `env://<hostId>/<instance>/<absolute folder>`
/// (`app/utils/envPath.ts`). `None` for any other path (a folder on this computer);
/// an error when it is a remote path whose parts don't pass validation.
pub fn parse_env_path(path: &str) -> Option<Result<EnvFolder, String>> {
    let rest = path.trim().strip_prefix("env://")?;
    Some((|| {
        let bad = || format!("\"{path}\" is not a remote project path.");
        let (host_id, rest) = rest.split_once('/').ok_or_else(bad)?;
        let (instance, dir) = match rest.find('/') {
            Some(at) => (&rest[..at], &rest[at..]),
            None => (rest, "/"),
        };
        if host_id.is_empty() || host_id.len() > 64 || !all_chars(host_id, |c| c.is_ascii_alphanumeric() || c == '-') {
            return Err(bad());
        }
        valid_instance(instance)?;
        valid_instance_dir(dir)?;
        Ok(EnvFolder { host_id: host_id.into(), instance: instance.into(), dir: dir.into() })
    })())
}

/// Refuse an action on Incus itself where there is none of the user's: a joined environment
/// (its owner's) or a single machine (no Incus at all).
pub fn owner_only(host: &EnvHost, what: &str) -> Result<(), String> {
    if host.direct.is_some() {
        return Err(format!("Only the owner can {what}."));
    }
    if host.machine.is_some() {
        return Err(format!("{} is a single machine without Incus, so Mango can't {what}.", host.name));
    }
    Ok(())
}

/// Now, in unix ms.
pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// Unix ms as `2026-11-20 14:05 UTC`, for messages.
pub fn utc_text(ms: u64) -> String {
    let secs = ms / 1000;
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    // Howard Hinnant's civil_from_days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02} {:02}:{:02} UTC", rem / 3600, rem % 3600 / 60)
}

/// Run blocking work (ssh calls) off the async runtime.
pub async fn blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| format!("Background task failed: {e}"))?
}

/* ---------- validation: everything from the webview passes one of these ---------- */

fn all_chars(s: &str, ok: impl Fn(char) -> bool) -> bool {
    s.chars().all(ok)
}

/// An SSH destination: `host`, `user@host`, or a config alias. Never an option.
pub fn valid_ssh_dest(s: &str) -> Result<(), String> {
    let ok = !s.is_empty()
        && s.len() <= 255
        && !s.starts_with('-')
        && all_chars(s, |c| c.is_ascii_alphanumeric() || "._@%+-:".contains(c));
    ok.then_some(()).ok_or_else(|| format!("\"{s}\" is not an SSH destination. Use user@host or a name from ~/.ssh/config."))
}

/// An Incus remote name (as in `incus remote list`).
pub fn valid_remote(s: &str) -> Result<(), String> {
    let ok = !s.is_empty()
        && s.len() <= 63
        && s.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
        && all_chars(s, |c| c.is_ascii_alphanumeric() || "._-".contains(c));
    ok.then_some(()).ok_or_else(|| format!("\"{s}\" is not an Incus remote name."))
}

/// An Incus instance name: a letter, then letters, digits and dashes (max 63), no trailing dash.
pub fn valid_instance(s: &str) -> Result<(), String> {
    let ok = s.len() <= 63
        && s.chars().next().is_some_and(|c| c.is_ascii_alphabetic())
        && !s.ends_with('-')
        && all_chars(s, |c| c.is_ascii_alphanumeric() || c == '-');
    ok.then_some(()).ok_or_else(|| {
        format!("\"{s}\" can't be an instance name. Use a letter, then letters, digits and dashes (up to 63).")
    })
}

/// An image reference such as `images:ubuntu/24.04` or `images:debian/12/cloud`.
pub fn valid_image(s: &str) -> Result<(), String> {
    let ok = !s.is_empty()
        && s.len() <= 200
        && s.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
        && all_chars(s, |c| c.is_ascii_alphanumeric() || "._:/-".contains(c));
    ok.then_some(()).ok_or_else(|| format!("\"{s}\" is not an image name."))
}

/// A Tailscale ACL tag, `tag:name`.
pub fn valid_tag(s: &str) -> Result<(), String> {
    let name = s.strip_prefix("tag:").unwrap_or("");
    let ok = !name.is_empty()
        && name.len() <= 60
        && name.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
        && all_chars(name, |c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    ok.then_some(()).ok_or_else(|| format!("\"{s}\" is not a Tailscale tag. Tags look like tag:mango."))
}

/// A path on the master: absolute or `~/…`, plain characters only.
pub fn valid_master_path(s: &str) -> Result<(), String> {
    let ok = (s.starts_with('/') || s.starts_with("~/"))
        && s.len() <= 400
        && !s.split('/').any(|p| p == "..")
        && all_chars(s, |c| c.is_ascii_alphanumeric() || "._/~-".contains(c));
    ok.then_some(()).ok_or_else(|| format!("\"{s}\" is not a usable path on the server. Use /abs/path or ~/path."))
}

/// A folder inside an instance: absolute, no `..`, no control characters.
pub fn valid_instance_dir(s: &str) -> Result<(), String> {
    let ok = s.starts_with('/')
        && s.len() <= 1000
        && !s.split('/').any(|p| p == "..")
        && !s.chars().any(|c| c.is_control());
    ok.then_some(()).ok_or_else(|| format!("\"{s}\" is not an absolute folder path inside the environment."))
}

/// A Node.js version to install: `22`, `22.11` or `22.11.0` (no `v`, no pre-releases).
pub fn valid_node_version(s: &str) -> Result<(), String> {
    let parts: Vec<&str> = s.split('.').collect();
    let ok = (1..=3).contains(&parts.len())
        && parts.iter().all(|p| (1..=4).contains(&p.len()) && all_chars(p, |c| c.is_ascii_digit()));
    ok.then_some(()).ok_or_else(|| format!("\"{s}\" is not a Node.js version. Use one such as 22.11.0, or 22 for the newest 22.x."))
}

/// An SDKMAN Java identifier such as `21.0.5-tem` or `25.0.5.0-fx+3.1-zulu`.
pub fn valid_java_version(s: &str) -> Result<(), String> {
    let ok = s.len() <= 64
        && s.chars().next().is_some_and(|c| c.is_ascii_digit())
        && s.contains('-')
        && !s.ends_with('-')
        && all_chars(s, |c| c.is_ascii_alphanumeric() || "._+-".contains(c));
    ok.then_some(()).ok_or_else(|| format!("\"{s}\" is not an SDKMAN Java identifier. They look like 21.0.5-tem."))
}

/// A Unity Editor version as Unity Hub installs it: `6000.0.23f1`, `2022.3.50f1` (a year or major,
/// minor, patch, then an alpha, beta, final or patch release number).
pub fn valid_unity_version(s: &str) -> Result<(), String> {
    let digits = |p: &str, max: usize| (1..=max).contains(&p.len()) && all_chars(p, |c| c.is_ascii_digit());
    let ok = (|| {
        let mut parts = s.splitn(3, '.');
        let (major, minor, rest) = (parts.next()?, parts.next()?, parts.next()?);
        let at = rest.find(['a', 'b', 'f', 'p'])?;
        let (patch, release) = (&rest[..at], &rest[at + 1..]);
        Some(major.len() == 4 && digits(major, 4) && digits(minor, 3) && digits(patch, 3) && digits(release, 3))
    })()
    .unwrap_or(false);
    ok.then_some(()).ok_or_else(|| format!("\"{s}\" is not a Unity Editor version. They look like 6000.0.23f1."))
}

/// A Unity Editor build's changeset: the 12 hex digits after its version (`1c4764c07fb4`).
pub fn valid_unity_changeset(s: &str) -> Result<(), String> {
    let ok = s.len() == 12 && all_chars(s, |c| c.is_ascii_digit() || ('a'..='f').contains(&c));
    ok.then_some(()).ok_or_else(|| format!("\"{s}\" is not a Unity changeset. It is the 12 characters in brackets after the version, such as 1c4764c07fb4."))
}

/// The Unity Hub modules Mango offers for an Editor (Hub's own ids). Android comes with its SDK, NDK
/// and JDK (the Hub's child modules).
pub const UNITY_MODULES: &[&str] = &["linux-il2cpp", "linux-server", "windows-mono", "mac-mono", "android", "ios", "webgl", "documentation"];

/// A Unity Hub module from [`UNITY_MODULES`].
pub fn valid_unity_module(s: &str) -> Result<(), String> {
    UNITY_MODULES
        .contains(&s)
        .then_some(())
        .ok_or_else(|| format!("Mango doesn't offer a Unity module called \"{s}\"."))
}

/// The GitLab server a `glab` sign-in is for: gitlab.com when none is given, else a host name
/// (optionally with a port), normalised the way Settings > Version control > GitLab stores it.
pub fn valid_gitlab_host(s: Option<&str>) -> Result<String, String> {
    match s.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(crate::gitlab_hosts::GITLAB_COM.to_string()),
        Some(h) => crate::gitlab_hosts::normalize_host(h)
            .ok_or_else(|| format!("\"{h}\" is not a GitLab server name. Type it like gitlab.example.com.")),
    }
}

/// An address on the Incus host to publish a port at (an Incus proxy device's `listen`):
/// an IPv4 or IPv6 literal, or `0.0.0.0` / `::` for all of them. Never a name, loopback or
/// multicast. Returns it as Incus writes it in a listen address (IPv6 in brackets).
pub fn valid_listen_address(s: &str) -> Result<String, String> {
    let s = s.trim();
    let bad = || format!("\"{s}\" is not an address of the server. Pick one of its addresses, or 0.0.0.0 for all of them.");
    let ip: std::net::IpAddr = s.trim_start_matches('[').trim_end_matches(']').parse().map_err(|_| bad())?;
    if ip.is_loopback() || ip.is_multicast() {
        return Err(bad());
    }
    if let std::net::IpAddr::V6(v6) = ip {
        // Link-local addresses need a zone, which a listen address can't carry.
        if v6.segments()[0] & 0xffc0 == 0xfe80 {
            return Err(bad());
        }
        return Ok(format!("[{v6}]"));
    }
    Ok(ip.to_string())
}

/// A port to publish at on the Incus host: unprivileged (1024 and up).
pub fn valid_publish_port(port: u16) -> Result<(), String> {
    (port >= 1024).then_some(()).ok_or_else(|| format!("Pick a port from 1024 to 65535 (not {port})."))
}

/// An environment variable name for an agent run.
pub fn valid_env_key(s: &str) -> bool {
    !s.is_empty()
        && s.chars().next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && all_chars(s, |c| c.is_ascii_alphanumeric() || c == '_')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ssh_destinations() {
        for ok in ["master", "me@10.0.0.4", "ops@incus.example.com", "box_1"] {
            assert!(valid_ssh_dest(ok).is_ok(), "{ok}");
        }
        for bad in ["", "-oProxyCommand=x", "a b", "me@host;rm", "x$(id)", "a\nb"] {
            assert!(valid_ssh_dest(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn instance_names() {
        for ok in ["dev", "mango-1", "a"] {
            assert!(valid_instance(ok).is_ok(), "{ok}");
        }
        for bad in ["", "1abc", "dev-", "a_b", "a.b", "-x", &"a".repeat(64)] {
            assert!(valid_instance(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn other_values() {
        assert!(valid_image("images:ubuntu/24.04").is_ok());
        assert!(valid_image("images:ubuntu 24").is_err());
        assert!(valid_tag("tag:mango").is_ok());
        assert!(valid_tag("mango").is_err());
        assert!(valid_tag("tag:Mango").is_err());
        assert!(valid_master_path("~/.config/ts-key").is_ok());
        assert!(valid_master_path("/etc/../root/key").is_err());
        assert!(valid_master_path("key").is_err());
        assert!(valid_instance_dir("/home/agent/work/my app").is_ok());
        assert!(valid_instance_dir("work").is_err());
        assert!(valid_instance_dir("/home/../etc").is_err());
        assert!(valid_remote("incusos-1").is_ok());
        assert!(valid_remote("a:b").is_err());
        assert!(valid_env_key("CLAUDE_CODE_X"));
        assert!(!valid_env_key("A=B"));
        assert_eq!(valid_gitlab_host(None).unwrap(), "gitlab.com");
        assert_eq!(valid_gitlab_host(Some("  ")).unwrap(), "gitlab.com");
        assert_eq!(valid_gitlab_host(Some("https://GitLab.Corp.io/x")).unwrap(), "gitlab.corp.io");
        assert_eq!(valid_gitlab_host(Some("git.corp.io:8443")).unwrap(), "git.corp.io:8443");
        for bad in ["localhost", "a.io;id", "$(id).io", "-x.io", "a.io:0", "a b.io", "'a.io"] {
            assert!(valid_gitlab_host(Some(bad)).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn listen_addresses_and_ports() {
        assert_eq!(valid_listen_address("100.101.7.1").unwrap(), "100.101.7.1");
        assert_eq!(valid_listen_address(" 0.0.0.0 ").unwrap(), "0.0.0.0");
        assert_eq!(valid_listen_address("::").unwrap(), "[::]");
        assert_eq!(valid_listen_address("2a01:4f8::1").unwrap(), "[2a01:4f8::1]");
        assert_eq!(valid_listen_address("[fd7a:115c:a1e0::1]").unwrap(), "[fd7a:115c:a1e0::1]");
        for bad in ["", "localhost", "forge.lan", "127.0.0.1", "::1", "224.0.0.1", "fe80::1", "1.2.3.4:80", "1.2.3.4 -x", "1.2.3.4;id", "$(id)", "10.0.0.256"] {
            assert!(valid_listen_address(bad).is_err(), "{bad:?}");
        }
        assert!(valid_publish_port(41337).is_ok() && valid_publish_port(1024).is_ok() && valid_publish_port(65535).is_ok());
        assert!(valid_publish_port(0).is_err() && valid_publish_port(22).is_err() && valid_publish_port(1023).is_err());
    }

    #[test]
    fn component_versions() {
        for ok in ["22", "22.11", "22.11.0", "8.17.0"] {
            assert!(valid_node_version(ok).is_ok(), "{ok}");
        }
        for bad in ["", "v22", "22.", "22.11.0.1", "27.0.0-alpha.1", "22;id", "lts", "12345"] {
            assert!(valid_node_version(bad).is_err(), "{bad:?}");
        }
        for ok in ["21.0.5-tem", "25.0.5.0-fx+3.1-zulu", "26.0.2.0+11.1-amzn", "22.1.0.r21-grl"] {
            assert!(valid_java_version(ok).is_ok(), "{ok}");
        }
        for bad in ["", "tem", "21", "21-", "21.0.5-tem;id", "21.0.5-tem/../x", "21 -tem", "-21-tem", &format!("1-{}", "a".repeat(64))] {
            assert!(valid_java_version(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn unity_values() {
        for ok in ["6000.0.23f1", "2022.3.50f1", "6000.3.0b4", "2021.3.45p2", "6000.1.0a10", "2019.4.40f1"] {
            assert!(valid_unity_version(ok).is_ok(), "{ok}");
        }
        for bad in [
            "", "6000", "6000.0", "6000.0.23", "6000.0.23x1", "6000.0.23f", "v6000.0.23f1", "600.0.23f1", "6000.0.23f1;id",
            "6000.0.23f1 ", "6000.0.23f1\n", "6000..23f1", "6000.0.23f1.1", "6000.0.23ff1", "6000.0.f1", "-6000.0.23f1", "6000.0.23f1234",
        ] {
            assert!(valid_unity_version(bad).is_err(), "{bad:?}");
        }
        assert!(valid_unity_changeset("1c4764c07fb4").is_ok());
        for bad in ["", "1c4764c07fb", "1c4764c07fb4a", "1C4764C07FB4", "1c4764c07fbg", "1c4764c07f;b", "(1c4764c07fb)"] {
            assert!(valid_unity_changeset(bad).is_err(), "{bad:?}");
        }
        for m in UNITY_MODULES {
            assert!(valid_unity_module(m).is_ok(), "{m}");
        }
        for bad in ["", "android;id", "--cm", "Android", "android-sdk-ndk-tools ", "linux"] {
            assert!(valid_unity_module(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn env_paths() {
        assert_eq!(parse_env_path("/home/me/shop"), None);
        assert_eq!(parse_env_path(r"C:\Users\me\shop"), None);
        let f = parse_env_path("env://6f1c-22/dev/home/agent/work/my shop").unwrap().unwrap();
        assert_eq!(f, EnvFolder { host_id: "6f1c-22".into(), instance: "dev".into(), dir: "/home/agent/work/my shop".into() });
        assert_eq!(parse_env_path("env://h/dev").unwrap().unwrap().dir, "/");
        for bad in ["env://", "env://h", "env:///dev/x", "env://h/1dev/x", "env://h/dev/a/../b", "env://h;x/dev/a", "env://h/dev/a\nb"] {
            assert!(parse_env_path(bad).unwrap().is_err(), "{bad:?}");
        }
    }

    #[test]
    fn utc_dates() {
        assert_eq!(utc_text(0), "1970-01-01 00:00 UTC");
        assert_eq!(utc_text(951_868_800_500), "2000-03-01 00:00 UTC");
        assert_eq!(utc_text(1_793_518_930_123), "2026-11-01 07:42 UTC");
    }
}
