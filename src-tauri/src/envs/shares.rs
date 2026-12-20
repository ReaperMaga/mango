//! Sharing an environment with a one-line link (see `token`), on the owner's side.
//!
//! A share is one line in the environment's `/home/agent/.ssh/authorized_keys`:
//!
//! ```text
//! expiry-time="202612011200Z" ssh-ed25519 AAAA… mango-share id=k3j9x2m4pq via=public created=<ms> expires=<ms|0> endpoint=203.0.113.24:22107 label=<base64url>
//! ```
//!
//! Mango keeps no list of its own: listing reads those comments back, revoking
//! deletes the line. The key pair is made here per share; only the public half
//! reaches the environment and the private seed exists only in the returned link.
//!
//! The environment's own OpenSSH server (installed and set up on the first share:
//! keys only, no root login) is what people connect to, as the `agent` user:
//! - `public`: an Incus proxy device `mango-ssh` on the instance forwards a port in
//!   22100–22999 on the Incus host to the instance's port 22.
//! - `tailscale`: the instance's tailnet address, port [`TAILNET_PORT`]. Not 22:
//!   Mango's Tailscale component turns on Tailscale SSH, which answers port 22 on the
//!   tailnet address itself (tailnet ACLs, not these keys), so OpenSSH also listens
//!   on 22022.
//!
//! Each command is one `ssh master sh -c SCRIPT …` run; the scripts are constants
//! and every value reaches them as a positional argument.
//!
//! A single machine (`EnvHost::machine`) is shared the same way, without Incus: people connect
//! to the machine's own SSH server as its agent user, at the address Mango reaches it at (or its
//! public address), or at its tailnet address. Nothing about that server changes. Mango signs in
//! as the agent user with its key for the machine, appends the share's line to that user's own
//! `authorized_keys` and reads the host key to pin:
//!
//! ```text
//! expiry-time="…",command="MANGO_SHARE=k3j9x2m4pq; …" ssh-ed25519 AAAA… mango-share id=k3j9x2m4pq via=public … endpoint=192.168.1.20:22 label=…
//! ```
//!
//! The forced command ([`share_command`]) marks the session's processes with `MANGO_SHARE=<id>`
//! and runs what was asked as sshd would, so a revoke finds that share's sessions as the agent
//! user, without root or sshd's `ExposeAuthInfo` (which would mean changing the user's sshd
//! settings). Removing the machine from Mango revokes every share on it (`machine::forget`).

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use tauri::AppHandle;

use super::token::{self, ShareToken};
use super::{blocking, hosts, recipes, ssh, valid_instance, EnvHost, AGENT_USER};

/// The port OpenSSH also listens on inside a shared environment, for tailnet shares.
pub const TAILNET_PORT: u16 = 22022;
/// The ports a public share may take on the Incus host.
const PORT_LO: u16 = 22100;
const PORT_HI: u16 = 22999;
const MAX_LABEL: usize = 60;
const MAX_DAYS: u32 = 365;

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvShare {
    pub id: String,
    pub label: String,
    /// "public" | "tailscale"
    pub via: String,
    pub endpoint: String,
    pub created_at: u64,
    pub expires_at: Option<u64>,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvShareLink {
    pub share: EnvShare,
    pub url: String,
    /// What the owner may still have to do (open a firewall port, tailnet access).
    /// Not in `ipc.ts` yet: extra, optional.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/* ---------- validation ---------- */

/// Only an owner shares: an environment on the user's Incus server, or the user's own machine,
/// never one joined from a link.
fn refuse_direct(host: &EnvHost) -> Result<(), String> {
    if host.direct.is_some() {
        return Err("Only the environment's owner can share it.".into());
    }
    Ok(())
}

/// A machine shares its one environment, and nothing else.
fn machine_instance(host: &EnvHost, instance: &str) -> Result<(), String> {
    match &host.machine {
        Some(m) if m.instance != instance => Err(format!("{} is the environment {}, not {instance}.", host.name, m.instance)),
        _ => Ok(()),
    }
}

fn clean_label(label: &str) -> Result<String, String> {
    let l = label.trim();
    if l.is_empty() {
        return Err("Say who the link is for (a name or a few words).".into());
    }
    if l.chars().count() > MAX_LABEL {
        return Err(format!("Keep the name under {MAX_LABEL} characters."));
    }
    if l.chars().any(char::is_control) {
        return Err("The name can't contain line breaks or control characters.".into());
    }
    Ok(l.to_string())
}

fn clean_via(via: &str) -> Result<&'static str, String> {
    match via {
        "public" => Ok("public"),
        "tailscale" => Ok("tailscale"),
        _ => Err(format!("\"{via}\" is not a way to share. Use public or tailscale.")),
    }
}

fn valid_share_id(id: &str) -> Result<(), String> {
    let ok = !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    ok.then_some(()).ok_or_else(|| format!("\"{id}\" is not a share id."))
}

fn clean_days(days: Option<u32>) -> Result<Option<u32>, String> {
    match days {
        Some(d) if !(1..=MAX_DAYS).contains(&d) => Err(format!("Access can last 1 to {MAX_DAYS} days, or have no end.")),
        d => Ok(d),
    }
}

/// A fresh share id: 10 characters of [0-9a-v].
fn new_id() -> Result<String, String> {
    use ring::rand::SecureRandom;
    let mut b = [0u8; 10];
    ring::rand::SystemRandom::new()
        .fill(&mut b)
        .map_err(|_| "Could not get random bytes for a share id.".to_string())?;
    const ALPHABET: &[u8; 32] = b"0123456789abcdefghijklmnopqrstuv";
    Ok(b.iter().map(|x| ALPHABET[(x & 31) as usize] as char).collect())
}

/* ---------- time ---------- */

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// When access ends (unix seconds, on a whole minute), `days` from `now_s`.
fn expiry_secs(now_s: u64, days: u32) -> u64 {
    (now_s + u64::from(days) * 86_400) / 60 * 60
}

/// (year, month, day) for days since 1970-01-01 (Howard Hinnant's civil_from_days).
fn civil(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m as u32, d as u32)
}

/// OpenSSH's `expiry-time` timespec in UTC: `YYYYMMDDHHMMZ` (sshd 9.1+ reads the `Z`;
/// the instance script rewrites it to local time for older servers).
fn expiry_timespec(secs: u64) -> String {
    let (y, m, d) = civil((secs / 86_400) as i64);
    let rem = secs % 86_400;
    format!("{y:04}{m:02}{d:02}{:02}{:02}Z", rem / 3600, rem % 3600 / 60)
}

/* ---------- authorized_keys lines ---------- */

/// The comment fields before and after the endpoint (which the script fills in, as only
/// the server knows the port or tailnet address): `mango-share id=… via=… created=… expires=…`
/// and `label=…`.
fn comment_parts(id: &str, via: &str, created_ms: u64, expires_ms: Option<u64>, label: &str) -> (String, String) {
    (
        format!("mango-share id={id} via={via} created={created_ms} expires={}", expires_ms.unwrap_or(0)),
        format!("label={}", URL_SAFE_NO_PAD.encode(label.as_bytes())),
    )
}

/// Read a share back from an `authorized_keys` line; `None` for other keys.
fn parse_share(line: &str) -> Option<EnvShare> {
    let mut words = line.split_whitespace().skip_while(|w| *w != "mango-share");
    words.next()?;
    let (mut id, mut via, mut endpoint, mut label) = (None, None, String::new(), String::new());
    let (mut created, mut expires) = (0u64, 0u64);
    for w in words {
        let Some((k, v)) = w.split_once('=') else { continue };
        match k {
            "id" => id = Some(v.to_string()),
            "via" => via = clean_via(v).ok(),
            "created" => created = v.parse().unwrap_or(0),
            "expires" => expires = v.parse().unwrap_or(0),
            "endpoint" => endpoint = v.to_string(),
            "label" => {
                label = URL_SAFE_NO_PAD.decode(v).ok().and_then(|b| String::from_utf8(b).ok()).unwrap_or_default()
            }
            _ => {}
        }
    }
    let id = id.filter(|i| valid_share_id(i).is_ok())?;
    Some(EnvShare {
        id,
        label,
        via: via?.to_string(),
        endpoint,
        created_at: created,
        expires_at: (expires > 0).then_some(expires),
    })
}

fn parse_shares(out: &str) -> Vec<EnvShare> {
    let mut v: Vec<EnvShare> = out.lines().filter_map(parse_share).collect();
    v.sort_by_key(|s| s.created_at);
    v
}

/* ---------- where people connect ---------- */

/// The `hostname` line of `ssh -G` output.
fn ssh_g_hostname(out: &str) -> Option<String> {
    out.lines()
        .find_map(|l| l.strip_prefix("hostname "))
        .map(|h| h.trim().to_string())
        .filter(|h| !h.is_empty())
}

/// `host` from `user@host`.
pub(super) fn host_part(dest: &str) -> &str {
    dest.rsplit_once('@').map_or(dest, |(_, h)| h)
}

pub(super) fn plain_address(a: &str) -> bool {
    !a.is_empty() && a.len() <= 253 && !a.starts_with('-') && a.chars().all(|c| c.is_ascii_alphanumeric() || ".-:".contains(c))
}

pub(super) fn is_loopback(a: &str) -> bool {
    let a = a.to_ascii_lowercase();
    a == "localhost" || a.ends_with(".localhost") || a.starts_with("127.") || a == "::1" || a == "0.0.0.0" || a == "::"
}

/// The address a public share's link points at. `ssh_g` is the HostName `ssh -G` resolves
/// the server's destination to (aliases in ~/.ssh/config), when it could be read.
fn share_address(host: &EnvHost, ssh_g: Option<String>) -> Result<String, String> {
    let set_it = "Set the server's public address in its settings (Settings > Environments) and share again.";
    if let Some(a) = host.public_address.as_deref().map(str::trim).filter(|a| !a.is_empty()) {
        return Ok(a.to_string());
    }
    if let Some(r) = host.incus_remote.as_deref().filter(|r| !r.is_empty()) {
        return Err(format!(
            "The environments of {} run on the Incus remote {r}, so a shared port opens there, not on {}. {set_it}",
            host.name, host.name
        ));
    }
    let a = ssh_g.unwrap_or_else(|| host_part(&host.ssh).to_string());
    if !plain_address(&a) || is_loopback(&a) {
        return Err(format!("{} is reached as \"{a}\", which other people can't use. {set_it}", host.name));
    }
    Ok(a)
}

/// Run `ssh -G <dest>` here (no connection) for the HostName it resolves to.
pub(super) fn resolve_with_ssh_g(host: &EnvHost) -> Option<String> {
    ssh_g_hostname(&ssh_g(host, false)?)
}

/// `ssh -G [-p port] <dest>`'s output (it makes no connection), when it ran.
fn ssh_g(host: &EnvHost, with_port: bool) -> Option<String> {
    let bin = ssh::ssh_bin().ok()?;
    let mut argv = vec![bin.to_string_lossy().into_owned(), "-G".into()];
    if let Some(p) = host.port.filter(|_| with_port) {
        argv.extend(["-p".into(), p.to_string()]);
    }
    argv.push(host.ssh.clone());
    let out = ssh::command(&argv).stdin(std::process::Stdio::null()).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Where `ssh -G` says a destination connects: its host, its port, and whether through a jump
/// host or a proxy command (which other people's devices don't have).
#[derive(Debug, Default, PartialEq)]
struct SshTarget {
    hostname: Option<String>,
    port: Option<u16>,
    proxied: bool,
}

fn parse_ssh_g(out: &str) -> SshTarget {
    let mut t = SshTarget { hostname: ssh_g_hostname(out), ..Default::default() };
    for l in out.lines() {
        let (k, v) = l.split_once(' ').unwrap_or((l, ""));
        let v = v.trim();
        match k {
            "port" => t.port = v.parse().ok().filter(|p| *p != 0),
            "proxyjump" | "proxycommand" if !v.is_empty() && v != "none" => t.proxied = true,
            _ => {}
        }
    }
    t
}

/// The address and port a machine's network share points at: its public address when it has one
/// (on the port Mango connects to), else where `ssh -G` says Mango's own connection goes.
fn machine_endpoint(host: &EnvHost, g: Option<SshTarget>) -> Result<(String, u16), String> {
    let set_it = format!("Set the public address other people reach {} at in its settings (Edit…) and share again.", host.name);
    let g = g.unwrap_or_default();
    let port = g.port.or(host.port).unwrap_or(22);
    if let Some(a) = host.public_address.as_deref().map(str::trim).filter(|a| !a.is_empty()) {
        return Ok((a.to_string(), port));
    }
    if g.proxied {
        return Err(format!("Mango reaches {} through a jump host or a proxy, which other people can't use. {set_it}", host.name));
    }
    let a = g.hostname.unwrap_or_else(|| host_part(&host.ssh).to_string());
    if !plain_address(&a) || is_loopback(&a) {
        return Err(format!("{} is reached as \"{a}\", which other people can't use. {set_it}", host.name));
    }
    Ok((a, port))
}

/// An address only devices on the same network reach: a private, shared (CGNAT, tailnet) or
/// link-local IP, or a name that only a local network resolves.
fn private_address(a: &str) -> bool {
    match a.parse::<std::net::IpAddr>() {
        Ok(std::net::IpAddr::V4(ip)) => {
            let o = ip.octets();
            ip.is_private() || ip.is_link_local() || (o[0] == 100 && (64..128).contains(&o[1]))
        }
        Ok(std::net::IpAddr::V6(ip)) => {
            let s = ip.segments()[0];
            s & 0xfe00 == 0xfc00 || s & 0xffc0 == 0xfe80
        }
        Err(_) => {
            let a = a.to_ascii_lowercase();
            !a.contains('.') || [".local", ".lan", ".home", ".home.arpa", ".internal"].iter().any(|s| a.ends_with(s))
        }
    }
}

/// `host` for an endpoint: IPv6 addresses go in brackets.
fn endpoint_host(a: &str) -> String {
    if a.contains(':') { format!("[{a}]") } else { a.to_string() }
}

/// `host:port` / `[v6]:port` back into its parts.
fn split_endpoint(ep: &str) -> Option<(String, u16)> {
    let (h, p) = ep.rsplit_once(':')?;
    let h = h.strip_prefix('[').and_then(|h| h.strip_suffix(']')).unwrap_or(h);
    let p: u16 = p.parse().ok().filter(|p| *p != 0)?;
    plain_address(h).then(|| (h.to_string(), p))
}

/// Where the free-port search starts for `instance`: the same instance tends to get the same port.
fn preferred_port(instance: &str) -> u16 {
    let mut h: u32 = 0x811c_9dc5;
    for b in instance.bytes() {
        h ^= u32::from(b);
        h = h.wrapping_mul(0x0100_0193);
    }
    PORT_LO + (h % u32::from(PORT_HI - PORT_LO + 1)) as u16
}

/* ---------- scripts ---------- */

/// Instance side of a new share (bash, as root). Args: N VIA EP PRE POST E EXPZ.
/// Chatter goes to stderr; results are `mango-endpoint …` and `mango-hostkey …` on stdout.
const INSTANCE_CREATE: &str = r##"set -euo pipefail
exec 3>&1 1>&2
N=$1 VIA=$2 EP=$3 PRE=$4 POST=$5 E=$6 EXPZ=$7
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a LANG=C.UTF-8
fail() { printf 'mango-error: %s\n' "$*" >&2; exit 1; }
LOG=/tmp/mango-share.log
quiet() { "$@" >"$LOG" 2>&1 || { tail -n 15 "$LOG" >&2; return 1; }; }
id -u agent >/dev/null 2>&1 || fail "$N has no agent user yet. Install the Base system component first."
[ -d /run/systemd/system ] || fail "Sharing needs systemd running in $N."
if [ ! -x /usr/sbin/sshd ]; then
  command -v apt-get >/dev/null 2>&1 || fail "$N has no SSH server, and no apt-get to install one."
  ok=
  for _ in 1 2 3 4 5; do
    if quiet apt-get -y -q -o DPkg::Lock::Timeout=300 update; then ok=1; break; fi
    sleep 10
  done
  [ -n "$ok" ] || fail "apt-get update kept failing in $N. Check the network inside it."
  quiet apt-get -y -q -o DPkg::Lock::Timeout=300 install --no-install-recommends openssh-server \
    || fail "Could not install the SSH server (openssh-server) in $N."
fi
[ -s /etc/ssh/ssh_host_ed25519_key.pub ] || quiet ssh-keygen -A || fail "Could not create SSH host keys in $N."
kt= hk=
read -r kt hk _ < /etc/ssh/ssh_host_ed25519_key.pub || true
[ "$kt" = ssh-ed25519 ] && [ -n "$hk" ] || fail "$N has no Ed25519 SSH host key."

# Keys only, no root; ExposeAuthInfo lets a revoke find the sessions of a key.
install -d -m 0755 /etc/ssh/sshd_config.d
conf=/etc/ssh/sshd_config.d/10-mango.conf
want='# Written by Mango for shared access: keys only, no root login.
Port 22
Port 22022
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
ExposeAuthInfo yes'
changed=
if [ "$(cat "$conf" 2>/dev/null || true)" != "$want" ]; then
  printf '%s\n' "$want" > "$conf"
  chmod 0644 "$conf"
  changed=1
fi
install -d -m 0755 /run/sshd
if ! t=$(/usr/sbin/sshd -T 2>&1); then
  printf '%s\n' "$t" | tail -n 5 >&2
  fail "The SSH server's settings in $N do not check out (sshd -T)."
fi
if ! grep -qx 'passwordauthentication no' <<< "$t" || ! grep -qx 'port 22022' <<< "$t"; then
  fail "The SSH server in $N ignores /etc/ssh/sshd_config.d/10-mango.conf: put 'Include /etc/ssh/sshd_config.d/*.conf' at the top of /etc/ssh/sshd_config (and nothing that allows passwords before it)."
fi
if systemctl is-enabled --quiet ssh.socket 2>/dev/null || systemctl is-active --quiet ssh.socket 2>/dev/null; then
  # Socket activation (Ubuntu 24.04+): the ports live in ssh.socket, made from the config at daemon-reload.
  if [ -n "$changed" ]; then
    systemctl daemon-reload
    systemctl stop ssh.service >/dev/null 2>&1 || true
    systemctl restart ssh.socket
  fi
  systemctl start ssh.socket
else
  systemctl enable ssh.service >/dev/null 2>&1 || true
  if [ -n "$changed" ]; then systemctl restart ssh.service; else systemctl start ssh.service; fi
fi
up=
for _ in $(seq 40); do
  if (exec 5<>/dev/tcp/127.0.0.1/22) 2>/dev/null && (exec 5<>/dev/tcp/127.0.0.1/22022) 2>/dev/null; then up=1; break; fi
  sleep 0.5
done
if [ -z "$up" ]; then
  systemctl --no-pager status ssh.service 2>&1 | tail -n 8 >&2 || true
  fail "The SSH server in $N did not start."
fi

if [ "$VIA" = tailscale ]; then
  command -v tailscale >/dev/null 2>&1 || fail "Install Tailscale on $N and sign it in first."
  ip=$(tailscale ip -4 2>/dev/null | head -n 1 || true)
  [ -n "$ip" ] || fail "Install Tailscale on $N and sign it in first (it is installed but not on a tailnet)."
  EP="$ip:22022"
fi
[ -n "$EP" ] || fail "No address to share $N at."

opts=
if [ "$E" != 0 ]; then
  v=$(dpkg-query -W -f='${Version}' openssh-server 2>/dev/null || true)
  [ -n "$v" ] || v=$(ssh -V 2>&1 | sed -n 's/^OpenSSH_\([0-9.]*\).*/\1/p')
  v=${v#*:}
  maj=0 min=0
  if [[ $v =~ ^([0-9]+)\.([0-9]+) ]]; then maj=${BASH_REMATCH[1]} min=${BASH_REMATCH[2]}; fi
  if [ "$maj" -gt 9 ] || { [ "$maj" -eq 9 ] && [ "$min" -ge 1 ]; }; then
    opts="expiry-time=\"$EXPZ\" "
  elif [ "$maj" -gt 7 ] || { [ "$maj" -eq 7 ] && [ "$min" -ge 7 ]; }; then
    # Before OpenSSH 9.1 the time is read in the system time zone, with no Z.
    opts="expiry-time=\"$(unset TZ; date -d "@$E" +%Y%m%d%H%M)\" "
  else
    fail "The SSH server in $N (OpenSSH ${v:-of unknown version}) is too old for access that ends. Share without an end date, or update the environment."
  fi
fi

grp=$(id -gn agent)
install -d -o agent -g "$grp" -m 0700 /home/agent/.ssh
f=/home/agent/.ssh/authorized_keys
touch "$f"
if [ -s "$f" ] && [ -n "$(tail -c 1 "$f")" ]; then printf '\n' >> "$f"; fi
printf '%s%s endpoint=%s %s\n' "$opts" "$PRE" "$EP" "$POST" >> "$f"
chown agent:"$grp" "$f"
chmod 0600 "$f"
echo "mango-endpoint $EP" >&3
echo "mango-hostkey $hk" >&3
"##;

/// Master side of a new share (POSIX sh). Args: T N VIA EPH START R PRE POST E EXPZ SCRIPT.
/// For `public` it makes (or reuses) the `mango-ssh` proxy device first, so the instance
/// script knows the endpoint; a device it made is removed again if the instance part fails.
const MASTER_CREATE: &str = r##"set -eu
fail() { printf 'mango-error: %s\n' "$*" >&2; exit 1; }
T=$1 N=$2 VIA=$3 EPH=$4 START=$5 R=$6 PRE=$7 POST=$8 E=$9 EXPZ=${10} SCRIPT=${11}
incus exec "$T" -T -- true
EP= ADDED= PORT=
if [ "$VIA" = public ]; then
  if incus config device list "$T" | grep -qx mango-ssh; then
    PORT=$(incus config device get "$T" mango-ssh listen)
    PORT=${PORT##*:}
  else
    set --
    [ -z "$R" ] || set -- "$R"
    used=$( {
      [ -n "$R" ] || ss -ltnH 2>/dev/null | awk '{ print $4 }' || true
      { incus list "$@" --all-projects -f json 2>/dev/null || incus list "$@" -f json; } | grep -o '"listen":"[^"]*"' || true
    } | sed -n 's/.*:\([0-9][0-9]*\)"*$/\1/p')
    p=$START i=0
    while [ "$i" -lt 900 ]; do
      if ! printf '%s\n' "$used" | grep -qx "$p"; then PORT=$p; break; fi
      p=$((p + 1))
      [ "$p" -le 22999 ] || p=22100
      i=$((i + 1))
    done
    [ -n "$PORT" ] || fail "No port between 22100 and 22999 is free on the server. Revoke an old public share first."
    # Containers: forkproxy into the container's own 127.0.0.1:22. VMs only support NAT mode.
    case $(incus info "$T" | sed -n 's/^Type: *//p') in
      virtual-machine*) set -- nat=true connect=tcp:0.0.0.0:22 ;;
      *) set -- connect=tcp:127.0.0.1:22 ;;
    esac
    if ! err=$(incus config device add "$T" mango-ssh proxy "listen=tcp:0.0.0.0:$PORT" "$@" 2>&1); then
      fail "Could not open port $PORT for $N (Incus proxy device): $err"
    fi
    ADDED=1
  fi
  case $PORT in
    ''|*[!0-9]*) fail "The mango-ssh device on $N has no port Mango can use. Remove it (incus config device remove $T mango-ssh) and share again." ;;
  esac
  EP="$EPH:$PORT"
fi
if ! incus exec "$T" -T -- bash -c "$SCRIPT" mango-share "$N" "$VIA" "$EP" "$PRE" "$POST" "$E" "$EXPZ"; then
  [ -z "$ADDED" ] || incus config device remove "$T" mango-ssh >/dev/null 2>&1 || true
  exit 1
fi
if [ "$VIA" = public ] && [ -z "$R" ] && command -v ufw >/dev/null 2>&1; then
  st=$(ufw status 2>/dev/null || sudo -n ufw status 2>/dev/null || true)
  case $st in "Status: active"*) echo "mango-ufw active" ;; esac
fi
"##;

/// Lists the share lines (master side, POSIX sh). Args: T.
const MASTER_LIST: &str = r##"set -eu
incus exec "$1" -T -- sh -c 'grep -sF " mango-share " /home/agent/.ssh/authorized_keys || true'
"##;

/// Instance side of a revoke (bash, as root). Args: ID. Removes the share's line(s) with an
/// atomic rewrite, ends the sessions that signed in with that key (found through the
/// `SSH_USER_AUTH` file sshd writes with `ExposeAuthInfo`), and prints `mango-removed N`,
/// `mango-ended N` and `mango-public N` (public shares left).
const INSTANCE_REVOKE: &str = r##"set -euo pipefail
exec 3>&1 1>&2
ID=$1
f=/home/agent/.ssh/authorized_keys
if [ ! -f "$f" ]; then
  printf 'mango-removed 0\nmango-ended 0\nmango-public 0\n' >&3
  exit 0
fi
mine='{ s = 0; m = 0; for (i = 1; i <= NF; i++) { if ($i == "mango-share") s = 1; else if (s && $i == id) m = 1 } }'
blobs=$(awk -v id="id=$ID" "$mine"' m { for (i = 1; i < NF; i++) if ($i == "ssh-ed25519") { print $(i + 1); break } }' "$f")
removed=0
if [ -n "$blobs" ]; then
  removed=$(printf '%s\n' "$blobs" | wc -l)
  tmp=$(mktemp "$f.mango.XXXXXX")
  trap 'rm -f "$tmp"' EXIT
  awk -v id="id=$ID" "$mine"' !m' "$f" > "$tmp"
  chown --reference="$f" "$tmp"
  chmod 0600 "$tmp"
  mv -f "$tmp" "$f"
fi
ended=0 seen=' '
if [ -n "$blobs" ]; then
  for env in /proc/[0-9]*/environ; do
    pid=${env#/proc/}
    pid=${pid%/environ}
    a=$(tr '\0' '\n' < "$env" 2>/dev/null | sed -n 's/^SSH_USER_AUTH=//p' | head -n 1 || true)
    [ -n "$a" ] && [ -f "$a" ] || continue
    hit=
    while IFS= read -r b; do
      if [ -n "$b" ] && grep -qF "ssh-ed25519 $b" "$a"; then hit=1; fi
    done <<< "$blobs"
    [ -n "$hit" ] || continue
    pp=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ' || true)
    [ -n "$pp" ] || continue
    case $seen in *" $pp "*) continue ;; esac
    # The session's own sshd process (running as the agent user): ending it closes that connection only.
    case $(ps -o comm= -p "$pp" 2>/dev/null || true) in
      sshd|sshd-session)
        if kill -TERM "$pp" 2>/dev/null; then ended=$((ended + 1)); seen="$seen$pp "; fi ;;
    esac
  done
fi
public=$(awk '{ s = 0; for (i = 1; i <= NF; i++) { if ($i == "mango-share") s = 1; else if (s && $i == "via=public") { c++; break } } } END { print c + 0 }' "$f")
printf 'mango-removed %s\nmango-ended %s\nmango-public %s\n' "$removed" "$ended" "$public" >&3
"##;

/// Master side of a revoke (POSIX sh). Args: T ID SCRIPT. Drops the `mango-ssh` proxy
/// device once no public share is left.
const MASTER_REVOKE: &str = r##"set -eu
T=$1 ID=$2 SCRIPT=$3
out=$(incus exec "$T" -T -- bash -c "$SCRIPT" mango-share-revoke "$ID")
printf '%s\n' "$out"
case "$out" in
  *"mango-public 0"*)
    if incus config device list "$T" | grep -qx mango-ssh; then
      incus config device remove "$T" mango-ssh >/dev/null
      echo "mango-port-closed"
    fi ;;
esac
"##;

/* ---------- single machines: scripts, as the agent user ---------- */

/// What a machine share's line makes sshd run instead of the command asked for: it marks the
/// session (`MANGO_SHARE=<id>`, inherited by everything started in it) and runs that command with
/// the user's shell, as sshd itself would (a session without one gets a login shell). Run by the
/// user's shell (`$SHELL -c`); no double quotes or backslashes, so the option needs no escapes
/// beyond `\"` ([`share_command`]).
fn share_command_text(id: &str) -> String {
    format!(
        "MANGO_SHARE={id}; export MANGO_SHARE; c=${{SSH_ORIGINAL_COMMAND-}}; unset SSH_ORIGINAL_COMMAND; \
         if [ -n \"$c\" ]; then exec \"${{SHELL:-/bin/sh}}\" -c \"$c\"; fi; exec \"${{SHELL:-/bin/sh}}\" -l"
    )
}

/// The `command="…"` option of a machine share's `authorized_keys` line (`id` checked by
/// [`valid_share_id`]: letters, digits and dashes only).
fn share_command(id: &str) -> String {
    format!("command=\"{}\"", share_command_text(id).replace('"', "\\\""))
}

/// A new share on a machine (bash, as the agent user). Args: N VIA EP OPTS PRE POST E EXPZ ADD.
/// `EP` is `host:port` for `public`; for `tailscale` the script finds the tailnet address and the
/// SSH server's port: one Tailscale SSH does not take, which is any but 22 while Tailscale SSH is on.
/// With only 22 there it refuses (`EnvShareDialog.vue` offers the port on seeing that refusal), unless `ADD` holds
/// [`MACHINE_TAILNET_PORT`], which it runs as root to add [`TAILNET_PORT`] (the person's click).
/// Otherwise it changes nothing but the agent user's own `authorized_keys`. Chatter goes to stderr;
/// results are `mango-endpoint …`, `mango-hostkey …` (and `mango-ufw active`, `mango-port-added`) on stdout.
pub(super) const MACHINE_CREATE: &str = r##"set -euo pipefail
exec 3>&1 1>&2
N=$1 VIA=$2 EP=$3 OPTS=$4 PRE=$5 POST=$6 E=$7 EXPZ=$8 ADD=${9:-}
fail() { printf 'mango-error: %s\n' "$*" >&2; exit 1; }
[ "$(id -un)" = agent ] || fail "Mango did not reach $N as the agent user. Set the machine up again."
kt= hk=
read -r kt hk _ < /etc/ssh/ssh_host_ed25519_key.pub 2>/dev/null || true
[ "$kt" = ssh-ed25519 ] && [ -n "$hk" ] || fail "$N has no Ed25519 SSH host key (/etc/ssh/ssh_host_ed25519_key.pub), which a link pins. Create one there with sudo ssh-keygen -A."

if [ "$VIA" = tailscale ]; then
  command -v tailscale >/dev/null 2>&1 || fail "Install Tailscale on $N and sign it in first."
  ip=$(tailscale ip -4 2>/dev/null | head -n 1 || true)
  [ -n "$ip" ] || fail "Install Tailscale on $N and sign it in first (it is installed but not on a tailnet)."
  ports=$(sudo -n /usr/sbin/sshd -T 2>/dev/null | awk '$1 == "port" { print $2 }' || true)
  port=$(printf '%s\n' "$ports" | grep -x '[0-9][0-9]*' | head -n 1 || true)
  prefs=$(tailscale debug prefs 2>/dev/null || sudo -n tailscale debug prefs 2>/dev/null || true)
  if printf '%s\n' "$prefs" | grep -q '"RunSSH": *true'; then
    # Tailscale SSH answers port 22 on the tailnet address: any other port of the SSH server reaches it.
    port=$(printf '%s\n' "$ports" | grep -x '[0-9][0-9]*' | grep -vx 22 | head -n 1 || true)
    if [ -z "$port" ]; then
      [ -n "$ADD" ] || fail "Tailscale SSH answers port 22 on the tailnet address of $N, so a link there would not reach its SSH server. Mango can have that SSH server also listen on port 22022 (Tailscale SSH stays on), or share it over the network instead."
      sudo -n true 2>/dev/null || fail "Mango's agent user on $N cannot use sudo, so it could not add the port. Set the machine up again."
      sudo -n bash -c "$ADD" mango-tailnet-port
      echo "mango-port-added" >&3
      port=22022
    fi
  fi
  case $port in ''|*[!0-9]*) port=22 ;; esac
  EP="$ip:$port"
fi
[ -n "$EP" ] || fail "No address to share $N at."

opts=$OPTS
if [ "$E" != 0 ]; then
  v=$(dpkg-query -W -f='${Version}' openssh-server 2>/dev/null || true)
  [ -n "$v" ] || v=$(ssh -V 2>&1 | sed -n 's/^OpenSSH_\([0-9.]*\).*/\1/p')
  v=${v#*:}
  maj=0 min=0
  if [[ $v =~ ^([0-9]+)\.([0-9]+) ]]; then maj=${BASH_REMATCH[1]} min=${BASH_REMATCH[2]}; fi
  if [ "$maj" -gt 9 ] || { [ "$maj" -eq 9 ] && [ "$min" -ge 1 ]; }; then
    opts="expiry-time=\"$EXPZ\",$OPTS"
  elif [ "$maj" -gt 7 ] || { [ "$maj" -eq 7 ] && [ "$min" -ge 7 ]; }; then
    # Before OpenSSH 9.1 the time is read in the system time zone, with no Z.
    opts="expiry-time=\"$(unset TZ; date -d "@$E" +%Y%m%d%H%M)\",$OPTS"
  else
    fail "The SSH server on $N (OpenSSH ${v:-of unknown version}) is too old for access that ends. Share without an end date, or update it."
  fi
fi

install -d -m 0700 "$HOME/.ssh"
f=$HOME/.ssh/authorized_keys
touch "$f"
chmod 0600 "$f"
if [ -s "$f" ] && [ -n "$(tail -c 1 "$f")" ]; then printf '\n' >> "$f"; fi
printf '%s %s endpoint=%s %s\n' "$opts" "$PRE" "$EP" "$POST" >> "$f"
if command -v ufw >/dev/null 2>&1; then
  st=$(sudo -n ufw status 2>/dev/null || true)
  case $st in "Status: active"*) echo "mango-ufw active" >&3 ;; esac
fi
echo "mango-endpoint $EP" >&3
echo "mango-hostkey $hk" >&3
"##;

/// Root, on a machine whose SSH server listens on 22 only while Tailscale SSH takes 22 on the tailnet
/// address: the server also listens on [`TAILNET_PORT`] (every address, the same settings), through a
/// drop-in of its own that is all it writes. A `Port` line replaces the default 22, so the drop-in
/// names 22 too unless the main config already does. The server is reloaded the way it runs (Ubuntu's
/// ssh.socket, or the service), sessions stay up, and unless both ports answer afterwards the drop-in
/// goes and the server is put back.
pub(super) const MACHINE_TAILNET_PORT: &str = r##"set -u
conf=/etc/ssh/sshd_config.d/10-mango-tailnet.conf
fail() { printf 'mango-error: %s\n' "$*" >&2; exit 1; }
ports() { /usr/sbin/sshd -T 2>/dev/null | awk '$1 == "port" { print $2 }' | sort -un | tr '\n' ' '; }
has() { case " $(ports)" in *" $1 "*) return 0 ;; esac; return 1; }
socket=
if systemctl is-enabled --quiet ssh.socket 2>/dev/null || systemctl is-active --quiet ssh.socket 2>/dev/null; then
  socket=1
elif systemctl is-active --quiet ssh.service 2>/dev/null; then unit=ssh.service
elif systemctl is-active --quiet sshd.service 2>/dev/null; then unit=sshd.service
else fail "Mango could not tell how the SSH server runs on this machine (no ssh.socket, ssh or sshd service), so it added no port."
fi
apply() {
  if [ -n "$socket" ]; then
    # Socket activation (Ubuntu 24.04+): the ports live in ssh.socket, made from the config at daemon-reload.
    systemctl daemon-reload && { systemctl stop ssh.service >/dev/null 2>&1 || true; } && systemctl restart ssh.socket
  else
    systemctl reload "$unit"
  fi
}
answers() { (exec 5<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
undo() { rm -f "$conf"; apply >/dev/null 2>&1 || true; fail "$@"; }
[ -d /etc/ssh/sshd_config.d ] || install -d -m 0755 /etc/ssh/sshd_config.d || fail "Could not make /etc/ssh/sshd_config.d."
# sshd -t and -T want it, and with socket activation it is there only while the service runs.
install -d -m 0755 /run/sshd
printf '%s\n' "# Written by Mango: the SSH server also listens on port 22022, for share links over Tailscale" \
  "# (Tailscale SSH answers port 22 on the tailnet address). Delete this file and reload ssh to undo." \
  "Port 22022" > "$conf" || fail "Could not write $conf."
chmod 0644 "$conf"
has 22 || printf 'Port 22\n' >> "$conf"
/usr/sbin/sshd -t >/dev/null 2>&1 || undo "The SSH server's settings do not check out with port 22022 added (sshd -t), so Mango left them as they were."
has 22 && has 22022 || undo "The SSH server ignores /etc/ssh/sshd_config.d (put 'Include /etc/ssh/sshd_config.d/*.conf' at the top of /etc/ssh/sshd_config), so Mango left it as it was."
apply >/dev/null 2>&1 || undo "Reloading the SSH server with port 22022 failed, so Mango put it back as it was."
up=
for _ in $(seq 40); do
  if answers 22 && answers 22022; then up=1; break; fi
  sleep 0.5
done
[ -n "$up" ] || undo "The SSH server did not answer on ports 22 and 22022 after the change, so Mango put it back as it was."
echo "The SSH server now also listens on port 22022 ($conf)." >&2
"##;

/// Lists a machine's share lines (POSIX sh, as the agent user).
const MACHINE_LIST: &str = r##"grep -sF " mango-share " "$HOME/.ssh/authorized_keys" || true
"##;

/// Revokes shares on a machine (POSIX sh, as the agent user). Args: ID [KEY]. `ID` is a share's id,
/// or `*` for every share; `KEY` (optional) also takes the line with that comment off (Mango's own
/// key for the machine, when it leaves Mango). The file is rewritten in place (its owner, mode and
/// any link stay), then the sessions marked with a revoked share (`MANGO_SHARE`, see
/// [`share_command`]) end: the session's own sshd process, which runs as the agent user, is
/// stopped, closing that connection only. Prints `mango-removed N` and `mango-ended N`.
pub(super) const MACHINE_REVOKE: &str = r##"set -u
ID=$1 KEY=${2:-}
f="$HOME/.ssh/authorized_keys"
removed=0
if [ -f "$f" ]; then
  pick='{ s = 0; m = 0; for (i = 1; i <= NF; i++) { if ($i == "mango-share") s = 1; else if (s && $i == "id=" id) m = 1 }; if (s && id == "*") m = 1; if (key != "" && index($0, " " key) > 0) m = 1 }'
  removed=$(awk -v id="$ID" -v key="$KEY" "$pick"' m { n++ } END { print n + 0 }' "$f") || exit 1
  if [ "$removed" -gt 0 ]; then
    t=$(mktemp "$f.mango.XXXXXX") || exit 1
    if ! awk -v id="$ID" -v key="$KEY" "$pick"' !m' "$f" > "$t"; then rm -f "$t"; exit 1; fi
    cat "$t" > "$f" || { rm -f "$t"; exit 1; }
    rm -f "$t"
  fi
fi
ended=0 seen=' '
for e in /proc/[0-9]*/environ; do
  v=$(tr '\0' '\n' < "$e" 2>/dev/null | sed -n 's/^MANGO_SHARE=//p' | head -n 1)
  [ -n "$v" ] || continue
  [ "$ID" = '*' ] || [ "$v" = "$ID" ] || continue
  pid=${e#/proc/}
  pid=${pid%/environ}
  pp=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
  [ -n "$pp" ] || continue
  case $seen in *" $pp "*) continue ;; esac
  case $(ps -o comm= -p "$pp" 2>/dev/null) in
    sshd|sshd-session)
      if kill -TERM "$pp" 2>/dev/null; then ended=$((ended + 1)); seen="$seen$pp "; fi ;;
  esac
done
printf 'mango-removed %s\nmango-ended %s\n' "$removed" "$ended"
"##;

/// The remote argv of a new share on a machine; `add_port` lets a tailnet share add [`TAILNET_PORT`].
fn machine_create_remote(p: &CreatePlan, endpoint: &str, id: &str, add_port: bool) -> Vec<String> {
    vec![
        "bash".into(),
        "-c".into(),
        MACHINE_CREATE.into(),
        "mango-share".into(),
        p.instance.to_string(),
        p.via.to_string(),
        endpoint.to_string(),
        share_command(id),
        p.pre.clone(),
        p.post.clone(),
        p.expires_s.to_string(),
        if p.expires_s > 0 { expiry_timespec(p.expires_s) } else { String::new() },
        if add_port && p.via == "tailscale" { MACHINE_TAILNET_PORT.into() } else { String::new() },
    ]
}

/// The remote argv revoking `id` (or `*`, every share) on a machine, and with `key` Mango's own key too.
pub(super) fn machine_revoke_remote(id: &str, key: Option<&str>) -> Vec<String> {
    let mut a: Vec<String> = ["sh", "-c", MACHINE_REVOKE, "mango-share-revoke", id].map(String::from).to_vec();
    a.extend(key.map(String::from));
    a
}

/// The note shown with a new link to a machine.
fn machine_note(host: &EnvHost, via: &str, c: &Created) -> String {
    if via == "tailscale" {
        let mut n = format!(
            "The link works for people on your tailnet (or with {} shared to them in Tailscale) whose ACLs let them reach {} on port {}.",
            host.name, c.host, c.port
        );
        if c.port_added {
            n.push_str(&format!(
                " Its SSH server now also listens on port {TAILNET_PORT} (/etc/ssh/sshd_config.d/10-mango-tailnet.conf)."
            ));
        }
        if c.ufw {
            n.push_str(&format!(" ufw is active on {}; if it limits who may connect, allow the port: sudo ufw allow {}/tcp", host.name, c.port));
        }
        return n;
    }
    let mut n = format!("People connect to {} port {}, the SSH server of {}.", c.host, c.port, host.name);
    if private_address(&c.host) {
        n.push_str(&format!(
            " That address is on a private network: only devices on it (or on a VPN into it) reach it. For anyone else, set the address they reach {} at in its settings, or share it over Tailscale.",
            host.name
        ));
    }
    if c.ufw {
        n.push_str(&format!(" ufw is active on {}; if it limits who may connect, allow the port: sudo ufw allow {}/tcp", host.name, c.port));
    }
    n
}

fn master(script: &str, name: &str, args: Vec<String>) -> Vec<String> {
    let mut a = vec!["sh".to_string(), "-c".into(), script.to_string(), name.to_string()];
    a.extend(args);
    a
}

/// Everything a new share's script needs.
struct CreatePlan<'a> {
    instance: &'a str,
    via: &'a str,
    /// The endpoint host for `public` (bracketed IPv6), empty for `tailscale`.
    endpoint_host: String,
    /// `ssh-ed25519 AAAA… mango-share id=… … expires=…`
    pre: String,
    /// `label=…`
    post: String,
    expires_s: u64,
}

fn create_remote(host: &EnvHost, p: &CreatePlan) -> Vec<String> {
    let remote = ssh::remote_prefix(host).unwrap_or_default();
    master(
        MASTER_CREATE,
        "mango-share",
        vec![
            ssh::target(host, p.instance),
            p.instance.to_string(),
            p.via.to_string(),
            p.endpoint_host.clone(),
            preferred_port(p.instance).to_string(),
            remote,
            p.pre.clone(),
            p.post.clone(),
            p.expires_s.to_string(),
            if p.expires_s > 0 { expiry_timespec(p.expires_s) } else { String::new() },
            INSTANCE_CREATE.to_string(),
        ],
    )
}

/// What the create script printed.
#[derive(Debug, PartialEq)]
struct Created {
    host: String,
    port: u16,
    endpoint: String,
    host_key: String,
    ufw: bool,
    /// A machine's SSH server was given [`TAILNET_PORT`] for this share.
    port_added: bool,
}

fn parse_created(out: &str) -> Result<Created, String> {
    let field = |k: &str| out.lines().find_map(|l| l.trim().strip_prefix(k)).map(str::trim);
    let bad = || "The environment did not report where it can be reached. Try sharing again.".to_string();
    let endpoint = field("mango-endpoint ").ok_or_else(bad)?;
    let (host, port) = split_endpoint(endpoint).ok_or_else(bad)?;
    let host_key = field("mango-hostkey ").ok_or_else(bad)?.to_string();
    let flag = |k: &str| out.lines().any(|l| l.trim() == k || l.trim().starts_with(&format!("{k} ")));
    Ok(Created { host, port, endpoint: endpoint.to_string(), host_key, ufw: flag("mango-ufw"), port_added: flag("mango-port-added") })
}

/// A readable message from a failed share script: its own `mango-error:` line when it
/// printed one, else what `incus exec` said.
fn script_error(instance: &str, e: String) -> String {
    match e.lines().rev().find_map(|l| l.trim().strip_prefix("mango-error: ")) {
        Some(m) => m.trim().to_string(),
        None => recipes::exec_error(instance, e),
    }
}

/// The note shown with a new link.
fn create_note(host: &EnvHost, instance: &str, via: &str, c: &Created) -> String {
    if via == "tailscale" {
        return format!(
            "The link works for people on your tailnet (or with {instance} shared to them in Tailscale) whose ACLs let them reach {} on port {TAILNET_PORT}.",
            c.host
        );
    }
    let mut n = format!(
        "People connect to {} port {}. If {} has a firewall (ufw, or a cloud provider's security group), allow TCP port {} there.",
        c.host, c.port, host.name, c.port
    );
    if c.ufw {
        n.push_str(&format!(" ufw is active on {}: run `sudo ufw allow {}/tcp` there.", host.name, c.port));
    }
    n
}

fn owner_host(app: &AppHandle, host_id: &str, instance: &str) -> Result<EnvHost, String> {
    let host = hosts::get(app, host_id)?;
    refuse_direct(&host)?;
    machine_instance(&host, instance)?;
    Ok(host)
}

/// A readable message from a failed script on a machine: its own `mango-error:` line when it
/// printed one, else what SSH said (already explained by `ssh::run`).
fn machine_error(e: String) -> String {
    match e.lines().rev().find_map(|l| l.trim().strip_prefix("mango-error: ")) {
        Some(m) => m.trim().to_string(),
        None => e,
    }
}

/// Run a share script: on a machine as its agent user, else on the master.
fn run_share(host: &EnvHost, instance: &str, remote: &[String], timeout: Duration) -> Result<String, String> {
    let r = ssh::run(host, remote, timeout);
    if host.machine.is_some() {
        r.map_err(machine_error)
    } else {
        r.map_err(|e| script_error(instance, e))
    }
}

/* ---------- commands ---------- */

#[tauri::command]
pub async fn env_shares(app: AppHandle, host_id: String, instance: String) -> Result<Vec<EnvShare>, String> {
    blocking(move || {
        valid_instance(&instance)?;
        let host = owner_host(&app, &host_id, &instance)?;
        let remote = if host.machine.is_some() {
            vec!["sh".to_string(), "-c".into(), MACHINE_LIST.into()]
        } else {
            master(MASTER_LIST, "mango-shares", vec![ssh::target(&host, &instance)])
        };
        let out = run_share(&host, &instance, &remote, Duration::from_secs(60))?;
        Ok(parse_shares(&out))
    })
    .await
}

#[tauri::command]
pub async fn env_share_create(
    app: AppHandle,
    host_id: String,
    instance: String,
    label: String,
    via: String,
    expires_in_days: Option<u32>,
    tailnet_port: Option<bool>,
) -> Result<EnvShareLink, String> {
    blocking(move || {
        valid_instance(&instance)?;
        let label = clean_label(&label)?;
        let via = clean_via(&via)?;
        let days = clean_days(expires_in_days)?;
        let host = owner_host(&app, &host_id, &instance)?;
        // A machine's network share: its own SSH server, at `host:port`.
        let mut machine_ep = String::new();
        let endpoint_host = match via {
            "public" if host.machine.is_some() => {
                let (a, port) = machine_endpoint(&host, ssh_g(&host, true).map(|o| parse_ssh_g(&o)))?;
                machine_ep = format!("{}:{port}", endpoint_host(&a));
                String::new()
            }
            "public" => {
                let ssh_g = if host.public_address.is_none() && host.incus_remote.is_none() {
                    resolve_with_ssh_g(&host)
                } else {
                    None
                };
                endpoint_host(&share_address(&host, ssh_g)?)
            }
            _ => String::new(),
        };

        let id = new_id()?;
        let created_ms = now_ms();
        let expires_s = days.map_or(0, |d| expiry_secs(created_ms / 1000, d));
        let expires_ms = (expires_s > 0).then_some(expires_s * 1000);
        let (comment, post) = comment_parts(&id, via, created_ms, expires_ms, &label);
        // The seed lives only in this function and the returned link.
        let seed = token::new_seed()?;
        let pre = token::public_line(&seed, &comment)?;
        let plan = CreatePlan { instance: &instance, via, endpoint_host, pre, post, expires_s };

        let (remote, timeout) = if host.machine.is_some() {
            (machine_create_remote(&plan, &machine_ep, &id, tailnet_port.unwrap_or(false)), Duration::from_secs(90))
        } else {
            (create_remote(&host, &plan), Duration::from_secs(600))
        };
        let out = run_share(&host, &instance, &remote, timeout)?;
        let c = parse_created(&out)?;
        let t = ShareToken {
            v: 1,
            id: id.clone(),
            n: instance.clone(),
            // A machine is its one environment: its own name says where it comes from.
            f: if host.machine.is_some() { host.name.clone() } else { format!("{}/{}", host.name, instance) },
            h: c.host.clone(),
            p: c.port,
            u: AGENT_USER.into(),
            k: token::encode_seed(&seed),
            hk: c.host_key.clone(),
            e: expires_s,
        };
        let url = token::encode(&t)?;
        // The person joining checks every field the same way: make sure they can.
        token::decode(&url).map_err(|_| {
            "The environment's reply could not be turned into a working link (its address or host key looks wrong). Revoke the new share and try again."
                .to_string()
        })?;
        Ok(EnvShareLink {
            share: EnvShare {
                id,
                label,
                via: via.into(),
                endpoint: c.endpoint.clone(),
                created_at: created_ms,
                expires_at: expires_ms,
            },
            url,
            note: Some(if host.machine.is_some() { machine_note(&host, via, &c) } else { create_note(&host, &instance, via, &c) }),
        })
    })
    .await
}

#[tauri::command]
pub async fn env_share_revoke(app: AppHandle, host_id: String, instance: String, share_id: String) -> Result<(), String> {
    blocking(move || {
        valid_instance(&instance)?;
        valid_share_id(&share_id)?;
        let host = owner_host(&app, &host_id, &instance)?;
        let remote = if host.machine.is_some() {
            machine_revoke_remote(&share_id, None)
        } else {
            master(MASTER_REVOKE, "mango-share-revoke", vec![ssh::target(&host, &instance), share_id, INSTANCE_REVOKE.to_string()])
        };
        run_share(&host, &instance, &remote, Duration::from_secs(120))?;
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::envs::EnvDirect;

    fn host() -> EnvHost {
        EnvHost {
            id: "h".into(),
            name: "forge".into(),
            ssh: "me@forge.example.com".into(),
            port: None,
            identity_file: None,
            incus_remote: None,
            tailscale: None,
            public_address: None,
            direct: None,
            machine: None,
        }
    }

    #[test]
    fn refuses_joined_environments() {
        assert!(refuse_direct(&host()).is_ok());
        let mut h = host();
        h.direct = Some(EnvDirect {
            instance: "dev".into(),
            host_key: "AAAA".into(),
            shared_from: "forge/dev".into(),
            share_id: "x".into(),
            expires_at: None,
        });
        assert_eq!(refuse_direct(&h).unwrap_err(), "Only the environment's owner can share it.");
        // A machine is the user's own: shared, but only its one environment.
        let m = machine();
        assert!(refuse_direct(&m).is_ok());
        assert!(machine_instance(&m, "build-box").is_ok());
        assert!(machine_instance(&m, "dev").unwrap_err().contains("build-box"));
        assert!(machine_instance(&host(), "dev").is_ok());
    }

    fn machine() -> EnvHost {
        EnvHost {
            id: "6f1c-22".into(),
            name: "Build box".into(),
            ssh: "me@build.example.com".into(),
            port: None,
            machine: Some(crate::envs::EnvMachine {
                instance: "build-box".into(),
                key_file: "/data/env-keys/6f1c-22".into(),
                public_key: "ssh-ed25519 AAAA mango-machine:6f1c-22".into(),
                password: false,
                lore: None,
            }),
            ..host()
        }
    }

    #[test]
    fn where_people_connect_to_a_machine() {
        let g = parse_ssh_g("user me\nhostname 192.168.1.20\nport 2222\nproxycommand none\n");
        assert_eq!(g, SshTarget { hostname: Some("192.168.1.20".into()), port: Some(2222), proxied: false });
        assert!(parse_ssh_g("hostname x\nproxyjump bastion\n").proxied);
        assert!(parse_ssh_g("hostname x\nproxycommand nc %h %p\n").proxied);

        let m = machine();
        assert_eq!(machine_endpoint(&m, Some(g)).unwrap(), ("192.168.1.20".into(), 2222));
        // Without ssh -G: the destination's host, the saved port, else 22.
        assert_eq!(machine_endpoint(&m, None).unwrap(), ("build.example.com".into(), 22));
        assert_eq!(machine_endpoint(&EnvHost { port: Some(2200), ..machine() }, None).unwrap().1, 2200);
        let jumped = parse_ssh_g("hostname 10.0.0.4\nport 22\nproxyjump me@bastion\n");
        assert!(machine_endpoint(&m, Some(jumped)).unwrap_err().contains("jump host"));
        assert!(machine_endpoint(&m, Some(parse_ssh_g("hostname 127.0.0.1\n"))).unwrap_err().contains("Edit"));
        // The public address wins, on the port Mango connects to.
        let p = EnvHost { public_address: Some("box.example.com".into()), ..machine() };
        let jumped = parse_ssh_g("hostname 10.0.0.4\nport 2222\nproxyjump me@bastion\n");
        assert_eq!(machine_endpoint(&p, Some(jumped)).unwrap(), ("box.example.com".into(), 2222));

        for a in ["192.168.1.191", "10.1.2.3", "172.20.0.4", "100.101.7.8", "169.254.1.1", "fd7a:115c::1", "fe80::1", "laptop", "laptop.local", "box.lan"] {
            assert!(private_address(a), "{a}");
        }
        for a in ["203.0.113.24", "8.8.8.8", "2001:db8::7", "box.example.com", "172.32.0.1", "100.128.0.1"] {
            assert!(!private_address(a), "{a}");
        }
    }

    /// What sshd does with a share line's forced command: it runs `$SHELL -c <command>` with the
    /// command asked for in `SSH_ORIGINAL_COMMAND`.
    #[test]
    fn machine_share_sessions_are_marked() {
        let opt = share_command("k3j9x2m4pq");
        let inner = opt.strip_prefix("command=\"").and_then(|s| s.strip_suffix('"')).unwrap();
        // OpenSSH reads `\"` as `"` inside an option, and nothing else specially.
        let text = inner.replace("\\\"", "\"");
        assert_eq!(text, share_command_text("k3j9x2m4pq"));
        assert!(!text.contains('\\') && !text.contains("mango-share") && !text.contains("ssh-ed25519"));
        assert!(opt.is_ascii() && opt.contains("MANGO_SHARE=k3j9x2m4pq;"));

        let Some(bash) = crate::bin::test_shell("bash") else { return eprintln!("no bash found; skipping") };
        let shell = bash.to_string_lossy().replace('\\', "/");
        let asked = r#"printf '%s|%s|%s' "$MANGO_SHARE" "${SSH_ORIGINAL_COMMAND-unset}" "it's"; exit 3"#;
        let out = std::process::Command::new(&bash)
            .args(["-c", &text])
            .env("SHELL", &shell)
            .env("SSH_ORIGINAL_COMMAND", asked)
            .output()
            .unwrap();
        assert_eq!(String::from_utf8_lossy(&out.stdout), "k3j9x2m4pq|unset|it's");
        assert_eq!(out.status.code(), Some(3), "the command's own exit status");
    }

    #[test]
    fn machine_share_lines() {
        let (pre, post) = comment_parts("k3j9x2m4pq", "public", 1, Some(2_000), "it's $(reboot)");
        let plan = CreatePlan {
            instance: "build-box",
            via: "public",
            endpoint_host: String::new(),
            pre: token::public_line(&[1u8; 32], &pre).unwrap(),
            post: post.clone(),
            expires_s: 1_700_086_380,
        };
        let r = machine_create_remote(&plan, "192.168.1.20:22", "k3j9x2m4pq", true);
        assert_eq!(&r[..2], ["bash", "-c"]);
        assert_eq!(r.len(), 4 + 9, "MACHINE_CREATE reads 9 arguments");
        assert_eq!(r[12], "", "only a tailnet share adds a port");
        assert_eq!(&r[3..7], ["mango-share", "build-box", "public", "192.168.1.20:22"]);
        assert_eq!(r[7], share_command("k3j9x2m4pq"));
        assert_eq!(r[11], "202311152213Z");
        let l = ssh::line(&r);
        assert!(l.is_ascii() && !l.contains("$(reboot)"));
        assert!(ssh::line(&machine_revoke_remote("k3j9x2m4pq", None)).is_ascii());

        // The line as the script writes it reads back as the share (the option's spaces don't matter).
        let line = format!("expiry-time=\"202311152213Z\",{} {} endpoint=192.168.1.20:22 {post}", r[7], plan.pre);
        let s = parse_share(&line).unwrap();
        assert_eq!((s.id.as_str(), s.via.as_str(), s.endpoint.as_str(), s.label.as_str()), ("k3j9x2m4pq", "public", "192.168.1.20:22", "it's $(reboot)"));
        assert_eq!(parse_shares(&format!("ssh-ed25519 AAAA mango-machine:6f1c-22\n{line}\n")).len(), 1);

        let c = Created { host: "192.168.1.20".into(), port: 22, endpoint: "192.168.1.20:22".into(), host_key: "X".into(), ufw: true, port_added: false };
        let n = machine_note(&machine(), "public", &c);
        assert!(n.contains("private network") && n.ends_with("sudo ufw allow 22/tcp"), "{n}");
        let c = Created { host: "box.example.com".into(), ufw: false, ..c };
        assert!(!machine_note(&machine(), "public", &c).contains("private"));

        // Over Tailscale with the port added: the root script goes along, and the note says what changed.
        let plan = CreatePlan { via: "tailscale", ..plan };
        let r = machine_create_remote(&plan, "", "k3j9x2m4pq", true);
        assert_eq!(r[12], MACHINE_TAILNET_PORT);
        assert!(ssh::line(&r).is_ascii());
        assert_eq!(machine_create_remote(&plan, "", "k3j9x2m4pq", false)[12], "");
        // EnvShareDialog.vue offers to add the port when it sees this refusal: keep the two in step.
        assert!(MACHINE_CREATE.contains("Tailscale SSH answers port 22 on the tailnet address of $N, so"));
        assert!(MACHINE_TAILNET_PORT.contains(&format!("Port {TAILNET_PORT}")));
        let c = Created { host: "100.116.31.25".into(), port: TAILNET_PORT, endpoint: "100.116.31.25:22022".into(), host_key: "X".into(), ufw: true, port_added: true };
        let n = machine_note(&machine(), "tailscale", &c);
        assert!(n.contains("10-mango-tailnet.conf") && n.ends_with("sudo ufw allow 22022/tcp"), "{n}");
        let c = parse_created("mango-endpoint 100.116.31.25:22022\nmango-hostkey X\nmango-port-added\n").unwrap();
        assert!(c.port_added && !c.ufw && c.port == TAILNET_PORT);
    }

    /// The revoke script takes only that share's line off, and the file keeps its other lines as they were.
    #[test]
    fn machine_revoke_keeps_other_keys() {
        use std::io::Write;
        let Some(sh) = crate::bin::test_shell("sh") else { return eprintln!("no sh found; skipping") };
        let home = std::env::temp_dir().join(format!("mango-share-revoke-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(home.join(".ssh")).unwrap();
        let f = home.join(".ssh/authorized_keys");
        let share = |id: &str| {
            let (pre, post) = comment_parts(id, "public", 1, None, "Sam");
            format!("{} {} endpoint=10.0.0.4:22 {post}", share_command(id), token::public_line(&[2u8; 32], &pre).unwrap())
        };
        let before = format!("ssh-ed25519 AAAA me@laptop\nssh-ed25519 BBBB mango-machine:6f1c-22\n{}\n{}", share("aaa"), share("bbb"));
        std::fs::write(&f, &before).unwrap();
        let run = |args: &[&str]| {
            let mut child = std::process::Command::new(&sh)
                .env("HOME", &home)
                .args(["-s", "--"])
                .args(args)
                .stdin(std::process::Stdio::piped())
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped())
                .spawn()
                .unwrap();
            child.stdin.take().unwrap().write_all(MACHINE_REVOKE.as_bytes()).unwrap();
            let out = child.wait_with_output().unwrap();
            assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
            String::from_utf8_lossy(&out.stdout).into_owned()
        };
        assert!(run(&["aaa"]).contains("mango-removed 1"));
        assert_eq!(std::fs::read_to_string(&f).unwrap(), format!("ssh-ed25519 AAAA me@laptop\nssh-ed25519 BBBB mango-machine:6f1c-22\n{}\n", share("bbb")));
        // Not there (any more): nothing changes.
        assert!(run(&["aaa"]).contains("mango-removed 0"));
        assert!(run(&["bb"]).contains("mango-removed 0"));
        assert!(run(&["bbb"]).contains("mango-removed 1"));
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "ssh-ed25519 AAAA me@laptop\nssh-ed25519 BBBB mango-machine:6f1c-22\n");
        std::fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn input_checks() {
        assert_eq!(clean_label("  Sam  ").unwrap(), "Sam");
        assert!(clean_label("   ").is_err());
        assert!(clean_label("a\nb").is_err());
        assert!(clean_label(&"é".repeat(60)).is_ok());
        assert!(clean_label(&"é".repeat(61)).is_err());
        assert_eq!(clean_via("public").unwrap(), "public");
        assert!(clean_via("ssh").is_err());
        assert!(clean_days(Some(0)).is_err());
        assert!(clean_days(Some(366)).is_err());
        assert_eq!(clean_days(Some(365)).unwrap(), Some(365));
        assert_eq!(clean_days(None).unwrap(), None);
        assert!(valid_share_id("k3j9-x2").is_ok());
        assert!(valid_share_id("a b").is_err() && valid_share_id("").is_err() && valid_share_id("x;y").is_err());
        let id = new_id().unwrap();
        assert_eq!(id.len(), 10);
        assert!(valid_share_id(&id).is_ok());
        assert_ne!(id, new_id().unwrap());
    }

    #[test]
    fn expiry_in_utc() {
        assert_eq!(expiry_timespec(0), "197001010000Z");
        assert_eq!(expiry_timespec(1_700_000_000), "202311142213Z");
        assert_eq!(expiry_timespec(951_782_400), "200002290000Z");
        assert_eq!(expiry_timespec(951_868_799), "200002292359Z");
        assert_eq!(expiry_timespec(4_102_444_800), "210001010000Z");
        // On a whole minute, `days` later.
        assert_eq!(expiry_secs(1_700_000_000, 1), 1_700_086_380);
        assert_eq!(expiry_secs(1_700_000_000, 1) % 60, 0);
    }

    #[test]
    fn key_line_round_trip() {
        let label = "Sam's laptop / Сэм 🍋";
        let (pre, post) = comment_parts("k3j9x2m4pq", "public", 1_700_000_000_123, Some(1_700_086_380_000), label);
        let key = token::public_line(&[5u8; 32], &pre).unwrap();
        assert!(!post.contains(' ') && post.is_ascii());
        // What the script writes: options, key and first fields, endpoint, label.
        let line = format!("expiry-time=\"202311152213Z\" {key} endpoint=203.0.113.24:22107 {post}");
        let s = parse_share(&line).unwrap();
        assert_eq!(
            s,
            EnvShare {
                id: "k3j9x2m4pq".into(),
                label: label.into(),
                via: "public".into(),
                endpoint: "203.0.113.24:22107".into(),
                created_at: 1_700_000_000_123,
                expires_at: Some(1_700_086_380_000),
            }
        );
        // No end, tailnet, no options.
        let (pre, post) = comment_parts("abc", "tailscale", 5, None, "x");
        let line = format!("{} endpoint=100.101.7.8:22022 {post}", token::public_line(&[6u8; 32], &pre).unwrap());
        let s = parse_share(&line).unwrap();
        assert_eq!((s.expires_at, s.via.as_str(), s.label.as_str()), (None, "tailscale", "x"));

        let out = format!(
            "ssh-ed25519 AAAAother me@laptop\n\n{line}\nssh-rsa AAAA mango-share id=bad;id via=public\nssh-ed25519 AAAA mango-share id=q via=carrier\n"
        );
        let all = parse_shares(&out);
        assert_eq!(all.len(), 1, "{all:?}");
        assert_eq!(all[0].id, "abc");
    }

    #[test]
    fn where_people_connect() {
        let g = "user me\nhostname 203.0.113.24\nport 22\n";
        assert_eq!(ssh_g_hostname(g).as_deref(), Some("203.0.113.24"));
        assert_eq!(ssh_g_hostname("port 22\n"), None);

        let h = host();
        assert_eq!(share_address(&h, Some("203.0.113.24".into())).unwrap(), "203.0.113.24");
        assert_eq!(share_address(&h, None).unwrap(), "forge.example.com");
        assert!(share_address(&h, Some("127.0.0.1".into())).unwrap_err().contains("public address"));
        assert!(share_address(&h, Some("localhost".into())).is_err());
        assert!(share_address(&h, Some("-oProxyCommand=x".into())).is_err());
        let mut p = h.clone();
        p.public_address = Some("shared.example.com".into());
        assert_eq!(share_address(&p, Some("10.0.0.2".into())).unwrap(), "shared.example.com");
        let mut r = h.clone();
        r.incus_remote = Some("os1".into());
        assert!(share_address(&r, None).unwrap_err().contains("os1"));
        r.public_address = Some("198.51.100.7".into());
        assert_eq!(share_address(&r, None).unwrap(), "198.51.100.7");

        assert_eq!(endpoint_host("2001:db8::7"), "[2001:db8::7]");
        assert_eq!(split_endpoint("[2001:db8::7]:22100"), Some(("2001:db8::7".into(), 22100)));
        assert_eq!(split_endpoint("100.101.7.8:22022"), Some(("100.101.7.8".into(), 22022)));
        assert_eq!(split_endpoint("host:0"), None);
        assert_eq!(split_endpoint("a b:22"), None);
        assert_eq!(split_endpoint("host"), None);
    }

    #[test]
    fn port_picking() {
        for name in ["dev", "a", "mango-1", &"z".repeat(63)] {
            let p = preferred_port(name);
            assert!((PORT_LO..=PORT_HI).contains(&p), "{name}: {p}");
            assert_eq!(p, preferred_port(name));
        }
        assert_ne!(preferred_port("dev"), preferred_port("dev2"));
    }

    #[test]
    fn create_reply() {
        let out = "noise\nmango-endpoint 203.0.113.24:22107\nmango-hostkey AAAAC3Nza\nmango-ufw active\n";
        let c = parse_created(out).unwrap();
        assert_eq!((c.host.as_str(), c.port, c.host_key.as_str(), c.ufw), ("203.0.113.24", 22107, "AAAAC3Nza", true));
        assert!(parse_created("mango-hostkey X\n").is_err());
        assert!(parse_created("mango-endpoint x:y\nmango-hostkey X\n").is_err());

        let e = "Get:1 http://archive...\nmango-error: Install Tailscale on dev and sign it in first.".to_string();
        assert_eq!(script_error("dev", e), "Install Tailscale on dev and sign it in first.");
        assert!(script_error("dev", "Error: Instance is not running".into()).contains("Start it"));
    }

    #[test]
    fn lines_are_quoted_and_fit_windows() {
        let mut h = host();
        h.incus_remote = Some("os1".into());
        let (pre, post) = comment_parts("k3j9x2m4pq", "public", 1, Some(2_000), "it's $(reboot)");
        let plan = CreatePlan {
            instance: "dev",
            via: "public",
            endpoint_host: "[2001:db8::7]".into(),
            pre: token::public_line(&[1u8; 32], &pre).unwrap(),
            post,
            expires_s: 1_700_086_380,
        };
        let remote = create_remote(&h, &plan);
        assert_eq!(&remote[..2], ["sh", "-c"]);
        assert_eq!(remote.len(), 4 + 11, "MASTER_CREATE reads 11 arguments");
        assert_eq!(&remote[3..7], ["mango-share", "os1:dev", "dev", "public"]);
        assert_eq!(remote[9], "os1:");
        assert_eq!(remote[13], "202311152213Z");
        let l = ssh::line(&remote);
        assert!(l.is_ascii(), "keep scripts ASCII: they cross Windows argv conversion");
        assert!(!l.contains("$(reboot)"), "the label only travels base64url-encoded");
        let windows = l.len() + l.matches(['"', '\\']).count() + 300;
        assert!(windows < 30_000, "{windows}");

        let r = master(MASTER_REVOKE, "mango-share-revoke", vec!["os1:dev".into(), "abc".into(), INSTANCE_REVOKE.into()]);
        assert!(ssh::line(&r).is_ascii());
    }

    fn check_syntax(shell: &std::path::Path, name: &str, script: &str) {
        use std::io::Write;
        // Through stdin: MSYS/Cygwin shells re-parse a Windows command line with their own quoting rules.
        let mut child = std::process::Command::new(shell)
            .arg("-n")
            .stdin(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .expect("run shell");
        child.stdin.take().unwrap().write_all(script.as_bytes()).unwrap();
        let out = child.wait_with_output().unwrap();
        assert!(out.status.success(), "{name}: {}", String::from_utf8_lossy(&out.stderr));
    }

    /// `sh -n` / `bash -n` the scripts when the shells are around (not WSL's bash.exe launcher).
    #[test]
    fn scripts_parse() {
        let real = |p: &std::path::PathBuf| {
            let s = p.to_string_lossy().to_lowercase();
            !s.contains("system32") && !s.contains("windowsapps")
        };
        if let Some(sh) = ["dash", "sh"].iter().find_map(|s| crate::bin::find(s)).filter(real) {
            for (name, s) in [
                ("master create", MASTER_CREATE),
                ("master list", MASTER_LIST),
                ("master revoke", MASTER_REVOKE),
                ("machine list", MACHINE_LIST),
                ("machine revoke", MACHINE_REVOKE),
            ] {
                check_syntax(&sh, name, s);
            }
        } else {
            eprintln!("no sh found; skipping");
        }
        if let Some(bash) = crate::bin::find("bash").filter(real) {
            for (name, s) in [
                ("instance create", INSTANCE_CREATE),
                ("instance revoke", INSTANCE_REVOKE),
                ("machine create", MACHINE_CREATE),
                ("machine tailnet port", MACHINE_TAILNET_PORT),
            ] {
                check_syntax(&bash, name, s);
            }
        } else {
            eprintln!("no bash found; skipping");
        }
    }

    /// Shares a real, set-up single machine for a moment as Mango does, joins the link, then revokes
    /// it. `MANGO_SHARE_MACHINE` is the machine entry's SSH destination (`me@host`, the agent user
    /// signs in at the same host), `MANGO_SHARE_MACHINE_KEY` Mango's key for it (`env-keys/<id>`),
    /// `MANGO_SHARE_MACHINE_PORT` optional. Proves: the link signs in as the agent user with the
    /// machine's pinned host key, its sessions carry the mark, listing reads it back, a revoke ends a
    /// live session and nothing can sign in with it again; the agent user's `authorized_keys` ends
    /// byte for byte as it started.
    #[test]
    #[ignore]
    fn real_machine_share() {
        let dest = std::env::var("MANGO_SHARE_MACHINE").expect("MANGO_SHARE_MACHINE=me@host");
        let key = std::env::var("MANGO_SHARE_MACHINE_KEY").expect("MANGO_SHARE_MACHINE_KEY=<env-keys/id>");
        let port = std::env::var("MANGO_SHARE_MACHINE_PORT").ok().and_then(|p| p.parse().ok());
        let host = EnvHost {
            ssh: dest,
            port,
            machine: Some(crate::envs::EnvMachine { key_file: key, ..machine().machine.unwrap() }),
            ..machine()
        };
        let read = ["sh".to_string(), "-c".into(), "cat \"$HOME/.ssh/authorized_keys\"; whoami".into()];
        let before = ssh::run(&host, &read, Duration::from_secs(30)).expect("sign in as the agent user");
        assert!(before.trim_end().ends_with("agent"), "{before}");

        // As `env_share_create` does it, with an end date (the line gets expiry-time).
        let id = new_id().unwrap();
        let created_ms = now_ms();
        let expires_s = expiry_secs(created_ms / 1000, 1);
        let (comment, post) = comment_parts(&id, "public", created_ms, Some(expires_s * 1000), "Mango test");
        let seed = token::new_seed().unwrap();
        let pre = token::public_line(&seed, &comment).unwrap();
        let (a, p) = machine_endpoint(&host, ssh_g(&host, true).map(|o| parse_ssh_g(&o))).unwrap();
        let ep = format!("{}:{p}", endpoint_host(&a));
        let plan = CreatePlan { instance: "build-box", via: "public", endpoint_host: String::new(), pre, post, expires_s };
        let out = ssh::run(&host, &machine_create_remote(&plan, &ep, &id, false), Duration::from_secs(60)).map_err(machine_error);
        let revoke = || ssh::run(&host, &machine_revoke_remote(&id, None), Duration::from_secs(60)).map_err(machine_error);

        let checked = (|| -> Result<(String, bool), String> {
            let c = parse_created(&out?)?;
            let t = ShareToken {
                v: 1,
                id: id.clone(),
                n: "build-box".into(),
                f: "Build box".into(),
                h: c.host.clone(),
                p: c.port,
                u: AGENT_USER.into(),
                k: token::encode_seed(&seed),
                hk: c.host_key.clone(),
                e: expires_s,
            };
            let t = token::decode(&token::encode(&t)?)?;
            let listed = ssh::run(&host, &["sh".to_string(), "-c".into(), MACHINE_LIST.into()], Duration::from_secs(30))?;
            let s = parse_shares(&listed).into_iter().find(|s| s.id == id).ok_or("the new share is not listed")?;
            assert_eq!((s.endpoint.as_str(), s.label.as_str(), s.expires_at), (ep.as_str(), "Mango test", Some(expires_s * 1000)));
            assert!(listed.contains("expiry-time=\""), "{listed}");

            // Joined, with the link's key and the host key it pins.
            let dir = std::env::temp_dir().join(format!("mango-real-share-{}", uuid::Uuid::new_v4().simple()));
            let key = super::super::join::write_key_files(&dir, "joined", &t)?;
            let joined = super::super::join::host_from_token(&t, "joined", "Build box", &key.to_string_lossy());
            let who = ssh::run(&joined, &["sh".to_string(), "-c".into(), "printf '%s %s' \"$MANGO_SHARE\" \"$(id -un)\"".into()], Duration::from_secs(30))?;
            assert_eq!(who, format!("{id} agent"));
            let root = ssh::in_instance(&joined, "build-box", ssh::Mode::Batch, &["id".into(), "-u".into()])?;
            assert_eq!(ssh::run(&joined, &root, Duration::from_secs(30))?.trim(), "0", "root through sudo -n, as on the machine");

            // A live session, ended by the revoke.
            let mut live = ssh::command(&ssh::argv(&joined, ssh::Mode::Batch, &["sleep".into(), "120".into()])?)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .spawn()
                .map_err(|e| e.to_string())?;
            std::thread::sleep(Duration::from_secs(4));
            let r = revoke()?;
            assert!(r.contains("mango-removed 1"), "{r}");
            let mut ended = false;
            for _ in 0..20 {
                if live.try_wait().map_err(|e| e.to_string())?.is_some() {
                    ended = true;
                    break;
                }
                std::thread::sleep(Duration::from_millis(500));
            }
            let _ = live.kill();
            let again = ssh::run(&joined, &["true".to_string()], Duration::from_secs(30));
            let _ = std::fs::remove_dir_all(&dir);
            assert!(again.is_err(), "the link still signs in after the revoke");
            Ok((r, ended))
        })();
        // Whatever happened above, the share goes.
        let _ = revoke();
        let after = ssh::run(&host, &read, Duration::from_secs(30)).unwrap();
        assert_eq!(after, before, "authorized_keys is back as it was");
        let (r, ended) = checked.unwrap();
        assert!(ended && r.contains("mango-ended 1"), "the live session ended: {r}");
    }
}
