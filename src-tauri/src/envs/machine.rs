//! A single machine without Incus (`EnvHost::machine`): the machine itself is the one environment.
//!
//! It is set up like an instance, with the same components (`recipes`), and works like a joined
//! environment from then on: SSH lands on it as the agent user (`ssh::login`), with a key Mango
//! made for this machine alone (app data `env-keys/<host id>`, private to this user, like a joined
//! environment's), and the agent user's passwordless sudo runs what needs root (`ssh::in_instance`).
//! Unlike a joined environment it is the user's own: their SSH configuration applies.
//!
//! Setting it up (`env_machine_setup`) is the only thing that signs in to the user's own account
//! there: in a terminal the user watches, where ssh asks for a password when the machine wants one
//! (keys are then never tried) and sudo for its own. It installs the base system (the agent user)
//! and authorizes Mango's key for that user, then the components picked. Mango never sees a password.
//! Running it again repairs a machine whose key went missing.
//!
//! Its Lore server (`lore_machines`) is set up with where it listens and who may sign in, which an
//! instance's (`lore-server` recipe, behind Incus) does not need: `env_machine_lore` runs that, as the
//! agent user once the machine is set up. Saved Lore servers point at the machine with their `origin`.
//!
//! Builds before this kept a Lore server's machine in its `lore-servers.json` entry; [`migrate`]
//! turns each into a machine here (with a key of its own, set up on its next setup).

use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use super::lore::{parse_host_addresses, EnvHostAddress};
use super::{blocking, hosts, join, recipes, shares, ssh, token, valid_instance, EnvHost, EnvMachine};
use crate::lore_machines::{self, LoreSetup};
use crate::lore_servers::LoreOrigin;

/// How to reach the user's own account on a machine (setting it up, or a look before adding it).
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EnvMachineAccess {
    /// `user@host`, or an alias from `~/.ssh/config`.
    pub ssh: String,
    #[serde(default)]
    pub port: Option<u16>,
    /// A private key on this computer; none uses the user's SSH defaults.
    #[serde(default)]
    pub identity_file: Option<String>,
    /// Sign in with a password, which ssh asks for in a terminal (never for a look).
    #[serde(default)]
    pub password: bool,
}

/// A machine to add: what to call it, and how to reach the user's own account there.
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EnvMachineInput {
    #[serde(default)]
    pub name: String,
    pub ssh: String,
    #[serde(default)]
    pub port: Option<u16>,
    #[serde(default)]
    pub identity_file: Option<String>,
    #[serde(default)]
    pub password: bool,
}

/// What a machine has, from a look as the user's own account (`env_machine_look`).
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvMachineLook {
    /// e.g. "Ubuntu 24.04.1 LTS".
    pub os: Option<String>,
    /// `uname -m`.
    pub arch: String,
    /// "root" (signed in as root) | "nopass" | "password" (sudo will ask) | "none" (no sudo).
    pub sudo: String,
    pub systemd: bool,
    /// It has apt-get: Mango's components install here (Debian and Ubuntu).
    pub apt: bool,
    /// An `incus` command is there: the machine could be an Incus server instead.
    pub incus: bool,
    pub docker: bool,
    /// Mango could ask Docker without a password (as this user, or through sudo without one).
    pub docker_ready: bool,
    /// Epic's Lore server image runs here (x86_64).
    pub docker_image: bool,
    /// How Mango's Lore server already runs here: "docker" | "service".
    pub lore: Option<String>,
    /// The agent user is there already (set up before, by Mango or as an instance).
    pub agent: bool,
    /// The machine's addresses, for its Lore server to listen at.
    pub addresses: Vec<EnvHostAddress>,
}

/* ---------- names and keys ---------- */

/// The environment name for a machine called `name`: letters, digits and dashes, starting with a
/// letter (`valid_instance`), e.g. "Build box" -> "build-box", "10.0.0.4" -> "machine-10-0-0-4".
pub(crate) fn instance_name(name: &str) -> String {
    let mut s = String::new();
    for c in name.trim().chars().flat_map(char::to_lowercase) {
        if c.is_ascii_alphanumeric() {
            s.push(c);
        } else if !s.ends_with('-') {
            s.push('-');
        }
    }
    let mut s = s.trim_matches('-').to_string();
    if !s.chars().next().is_some_and(|c| c.is_ascii_alphabetic()) {
        s = if s.is_empty() { "machine".into() } else { format!("machine-{s}") };
    }
    s.truncate(63);
    let s = s.trim_end_matches('-').to_string();
    if valid_instance(&s).is_ok() { s } else { "machine".into() }
}

/// The comment on a machine's key: which Mango entry it belongs to (a removal finds its line by it).
fn key_comment(host_id: &str) -> String {
    format!("mango-machine:{host_id}")
}

/// A public key line as Mango makes them for a machine (checked before it reaches a script).
fn valid_public_line(line: &str) -> Result<(), String> {
    let mut parts = line.split(' ');
    let ok = parts.next() == Some("ssh-ed25519")
        && parts.next().is_some_and(|b| !b.is_empty() && b.chars().all(|c| c.is_ascii_alphanumeric() || "+/=".contains(c)))
        && parts.next().is_some_and(|c| {
            c.strip_prefix("mango-machine:")
                .is_some_and(|id| !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'))
        })
        && parts.next().is_none();
    ok.then_some(()).ok_or_else(|| "Mango's key for this machine is damaged. Remove the machine and add it again.".to_string())
}

/// A new key pair for machine `host_id`: the private key in Mango's key folder (only this user can
/// read it), and the public line for `authorized_keys`. Answers (key file, public line).
fn make_key(app: &AppHandle, host_id: &str) -> Result<(String, String), String> {
    make_key_in(&join::keys_dir(app)?, host_id)
}

fn make_key_in(dir: &Path, host_id: &str) -> Result<(String, String), String> {
    let seed = token::new_seed()?;
    let comment = key_comment(host_id);
    let pem = token::openssh_private_key(&seed, &comment)?;
    join::private_dir(dir)?;
    let file = dir.join(host_id);
    join::write_private(&file, &pem)?;
    Ok((file.to_string_lossy().into_owned(), token::public_line(&seed, &comment)?))
}

/// Delete a machine's key. Only a file inside Mango's own key folder, named for this host, is touched.
fn remove_key(dir: &Path, host: &EnvHost) {
    let Some(m) = &host.machine else { return };
    let key = Path::new(&m.key_file);
    let name = key.file_name().and_then(|n| n.to_str()).unwrap_or_default();
    if key.parent() == Some(dir) && !name.is_empty() && name == host.id {
        let _ = std::fs::remove_file(key);
    }
}

/* ---------- signing in to the user's own account ---------- */

/// The host for the user's own account on machine `host`: what they typed, with their SSH settings.
fn admin_of(host: &EnvHost) -> EnvHost {
    EnvHost { machine: None, direct: None, ..host.clone() }
}

/// `ssh …` as the user's own account, running `remote`. With a password, keys are never tried, so ssh
/// goes straight to asking for it (in a terminal: `Mode::Batch` would only fail).
fn admin_argv(admin: &EnvHost, password: bool, mode: ssh::Mode, remote: &[String]) -> Result<Vec<String>, String> {
    let mut args = ssh::ssh_args(admin, mode);
    if password {
        let dest = args.pop().unwrap_or_default();
        for o in ["PreferredAuthentications=keyboard-interactive,password", "PubkeyAuthentication=no"] {
            args.extend(["-o".into(), o.into()]);
        }
        args.push(dest);
    }
    let mut a = vec![ssh::ssh_bin()?.to_string_lossy().into_owned()];
    a.extend(args);
    a.push(ssh::line(remote));
    Ok(a)
}

/// The access as an `EnvHost` for the SSH helpers (checked like a saved server: `hosts::clean`).
fn access_host(a: &EnvMachineAccess) -> Result<EnvHost, String> {
    let h = hosts::clean(EnvHost {
        id: String::new(),
        name: String::new(),
        ssh: a.ssh.clone(),
        port: a.port,
        identity_file: a.identity_file.clone(),
        incus_remote: None,
        tailscale: None,
        public_address: None,
        direct: None,
        machine: None,
    })?;
    if a.password && h.identity_file.is_some() {
        return Err("Pick a key file or a password, not both.".into());
    }
    Ok(h)
}

/* ---------- scripts ---------- */

/// A look at the machine as the user's own account, never asking for anything (POSIX sh).
const LOOK: &str = r##"set +e
os=$(. /etc/os-release 2>/dev/null && printf '%s' "${PRETTY_NAME:-}")
printf 'os %s\n' "$os"
printf 'arch %s\n' "$(uname -m)"
if [ "$(id -u)" = 0 ]; then s=root
elif command -v sudo >/dev/null 2>&1; then
  if sudo -n true 2>/dev/null; then s=nopass; else s=password; fi
else s=none
fi
printf 'sudo %s\n' "$s"
[ -d /run/systemd/system ] && echo 'systemd yes'
command -v apt-get >/dev/null 2>&1 && echo 'apt yes'
command -v incus >/dev/null 2>&1 && echo 'incus yes'
id -u agent >/dev/null 2>&1 && echo 'agent yes'
if command -v docker >/dev/null 2>&1; then
  echo 'docker yes'
  d=
  if docker info >/dev/null 2>&1; then d=docker
  elif [ "$s" = nopass ] && sudo -n docker info >/dev/null 2>&1; then d='sudo -n docker'
  fi
  if [ -n "$d" ]; then
    echo 'dockerReady yes'
    $d container inspect mango-lore >/dev/null 2>&1 && echo 'lore docker'
  fi
fi
grep -qs 'set up by Mango' /etc/systemd/system/lore.service && echo 'lore service'
echo '@@host'
ip -o addr show scope global 2>/dev/null
exit 0
"##;

pub(crate) fn parse_look(out: &str) -> EnvMachineLook {
    let (head, host) = out.split_once("@@host").unwrap_or((out, ""));
    let mut p = EnvMachineLook { sudo: "none".into(), ..Default::default() };
    for line in head.lines() {
        let (k, v) = line.split_once(' ').unwrap_or((line, ""));
        let v = v.trim();
        match k {
            "os" => p.os = Some(v.to_string()).filter(|s| !s.is_empty()),
            "arch" => p.arch = v.to_string(),
            "sudo" if ["root", "nopass", "password", "none"].contains(&v) => p.sudo = v.to_string(),
            "systemd" => p.systemd = v == "yes",
            "apt" => p.apt = v == "yes",
            "incus" => p.incus = v == "yes",
            "agent" => p.agent = v == "yes",
            "docker" => p.docker = v == "yes",
            "dockerReady" => p.docker_ready = v == "yes",
            // Docker first: it is what the Lore setup script finds first too.
            "lore" if matches!(v, "docker" | "service") && p.lore.is_none() => p.lore = Some(v.to_string()),
            _ => {}
        }
    }
    p.docker_image = matches!(p.arch.as_str(), "x86_64" | "amd64");
    p.addresses = parse_host_addresses(host.trim_start_matches('\n'), None);
    p
}

/// Run right after the base system when setting a machine up (bash, as root, `$1` the key line):
/// Mango's key for the agent user, and an account sshd lets in with it.
const AUTHORIZE: &str = r##"say "Mango's key for this machine (it signs in as the agent user)"
MANGO_KEY=${1:-}
case $MANGO_KEY in
  "ssh-ed25519 "*" mango-machine:"*) ;;
  *) fail "the key Mango sent did not arrive whole. Run the setup again." ;;
esac
grp=$(id -gn agent)
install -d -o agent -g "$grp" -m 0700 /home/agent/.ssh
f=/home/agent/.ssh/authorized_keys
touch "$f"
if grep -qxF "$MANGO_KEY" "$f"; then
  echo "The agent user has Mango's key for this machine already."
else
  if [ -s "$f" ] && [ -n "$(tail -c 1 "$f")" ]; then printf '\n' >> "$f"; fi
  printf '%s\n' "$MANGO_KEY" >> "$f"
  echo "Added Mango's key for this machine to the agent user."
fi
chown agent:"$grp" "$f"
chmod 0600 "$f"
# A new account's password is locked, and sshd without PAM turns a locked account away even with a key.
# A star has no password either, but is not locked.
case $(getent shadow agent | cut -d: -f2) in
  '!'|'!!'|'!*') usermod -p '*' agent ;;
esac
sshd_bin=$(command -v sshd 2>/dev/null || echo /usr/sbin/sshd)
if [ -x "$sshd_bin" ]; then
  limits=$("$sshd_bin" -T 2>/dev/null | grep -iE '^(allowusers|allowgroups|denyusers|denygroups) ' || true)
  if [ -n "$limits" ]; then
    printf '\n\033[1mNote: the SSH server here only lets some users in:\033[0m\n%s\nLet the user agent in too, or Mango cannot reach this machine.\n' "$limits"
  fi
fi
"##;

/// The remote argv (for the user's own account) setting machine `host` up with `ids` (the base system
/// always first, then Mango's key for the agent user) and the `versions` picked.
fn setup_remote(host: &EnvHost, ids: &[String], versions: &recipes::Versions) -> Result<Vec<String>, String> {
    let m = host.machine.as_ref().ok_or_else(|| format!("{} is not a single machine.", host.name))?;
    valid_public_line(&m.public_key)?;
    let mut ids = ids.to_vec();
    if !ids.iter().any(|i| i == "base") {
        ids.insert(0, "base".into());
    }
    let plan = recipes::install_plan_with(host, &m.instance, &ids, versions, None, AUTHORIZE)?;
    Ok(vec![
        "sh".into(),
        "-c".into(),
        lore_machines::RUN_AS_ROOT.into(),
        "mango-root".into(),
        // Packed: the whole install script does not fit a Windows command line as it is.
        ssh::packed(&plan.script),
        m.public_key.clone(),
    ])
}

fn machine_of(host: &EnvHost) -> Result<&EnvMachine, String> {
    host.machine.as_ref().ok_or_else(|| format!("{} is not a single machine.", host.name))
}

/* ---------- commands ---------- */

/// What the machine has (Debian or Ubuntu, sudo, Docker, Incus, its addresses), without prompting:
/// as the user's own account (`access`, keys only: a password machine is looked at by its setup
/// itself), or, for a saved machine (`host_id`) that is set up, as its agent user.
#[tauri::command]
pub async fn env_machine_look(app: AppHandle, access: Option<EnvMachineAccess>, host_id: Option<String>) -> Result<EnvMachineLook, String> {
    blocking(move || {
        let remote = ["sh".to_string(), "-c".into(), LOOK.into()];
        if let Some(id) = host_id {
            let host = hosts::get(&app, &id)?;
            machine_of(&host)?;
            return Ok(parse_look(&ssh::run(&host, &remote, Duration::from_secs(30))?));
        }
        let access = access.ok_or("Say which machine to look at.")?;
        if access.password {
            return Err("Mango can't look at a machine that wants a password without a terminal: its setup shows what it finds.".into());
        }
        let mut admin = access_host(&access)?;
        admin.name = admin.ssh.rsplit('@').next().unwrap_or(&admin.ssh).to_string();
        let argv = admin_argv(&admin, false, ssh::Mode::Batch, &remote)?;
        Ok(parse_look(&ssh::run_argv(&admin, argv, Duration::from_secs(30))?))
    })
    .await
}

/// Add a machine: saved with a key Mango makes for it now. Nothing changes on the machine until it
/// is set up (`env_machine_setup`).
#[tauri::command]
pub async fn env_machine_add(app: AppHandle, input: EnvMachineInput) -> Result<EnvHost, String> {
    blocking(move || {
        let access = EnvMachineAccess {
            ssh: input.ssh,
            port: input.port,
            identity_file: input.identity_file,
            password: input.password,
        };
        let mut h = access_host(&access)?;
        let name = input.name.trim();
        h.name = if name.is_empty() { h.ssh.rsplit('@').next().unwrap_or(&h.ssh).to_string() } else { name.to_string() };
        let h = hosts::clean(h)?;
        let id = uuid::Uuid::new_v4().to_string();
        let mut made: Option<String> = None;
        let saved = hosts::update(&app, |list| {
            if let Some(o) = list.iter().find(|x| x.machine.is_some() && x.ssh == h.ssh && x.port == h.port) {
                return Err(format!("{} is in the list already, as \"{}\".", h.ssh, o.name));
            }
            let (key_file, public_key) = make_key(&app, &id)?;
            made = Some(key_file.clone());
            let host = EnvHost {
                id: id.clone(),
                machine: Some(EnvMachine {
                    instance: instance_name(&h.name),
                    key_file,
                    public_key,
                    password: access.password,
                    lore: None,
                }),
                ..h.clone()
            };
            list.push(host.clone());
            Ok(host)
        });
        if saved.is_err() {
            if let Some(k) = made {
                // Nothing was saved: don't leave a key behind for an entry that doesn't exist.
                let _ = std::fs::remove_file(k);
            }
        }
        saved
    })
    .await
}

/// Set the machine up, in a terminal: as the user's own account (ssh and sudo ask for passwords
/// there), the base system with Mango's key for the agent user, then `components` with the
/// `versions` picked. Running it again updates them and repairs the key. Answers the pty id.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn env_machine_setup(
    app: AppHandle,
    state: State<'_, crate::pty::PtyState>,
    host_id: String,
    components: Vec<String>,
    versions: Option<recipes::Versions>,
    cols: u16,
    rows: u16,
) -> Result<String, String> {
    let host = hosts::get(&app, &host_id)?;
    let m = machine_of(&host)?;
    let remote = setup_remote(&host, &components, &versions.unwrap_or_default())?;
    let argv = admin_argv(&admin_of(&host), m.password, ssh::Mode::Tty, &remote)?;
    crate::pty::start(app, &state, None, cols, rows, Some(argv), &[])
}

/// The machine's Lore server, in a terminal: set it up as `lore` says (also an update or a move, with
/// its sign-in), restart it, remove it (its data stays), add or remove a sign-in user (`email`), or
/// type the GitHub secret again. As the agent user (whose sudo asks nothing), or with `admin` as the
/// user's own account, for a machine not set up yet. Answers the pty id.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn env_machine_lore(
    app: AppHandle,
    state: State<'_, crate::pty::PtyState>,
    host_id: String,
    lore: LoreSetup,
    action: String,
    email: Option<String>,
    admin: Option<bool>,
    cols: u16,
    rows: u16,
) -> Result<String, String> {
    let host = hosts::get(&app, &host_id)?;
    let m = machine_of(&host)?;
    let setup = lore_machines::clean_setup(lore)?;
    let email = lore_machines::check_action(&setup, &action, email.as_deref())?;
    let remote = lore_machines::run_remote(&setup, &action, &email);
    let argv = if admin.unwrap_or(false) {
        admin_argv(&admin_of(&host), m.password, ssh::Mode::Tty, &remote)?
    } else {
        ssh::argv(&host, ssh::Mode::Tty, &remote)?
    };
    crate::pty::start(app, &state, None, cols, rows, Some(argv), &[])
}

/// Remember how the machine's Lore server is set up (after a setup), or that it is gone (`None`).
#[tauri::command]
pub async fn env_machine_lore_save(app: AppHandle, host_id: String, lore: Option<LoreSetup>) -> Result<EnvHost, String> {
    blocking(move || {
        let lore = lore.map(lore_machines::clean_setup).transpose()?;
        hosts::update(&app, |list| {
            let h = list
                .iter_mut()
                .find(|h| h.id == host_id)
                .ok_or("That machine is no longer in Mango's list.")?;
            let name = h.name.clone();
            let m = h.machine.as_mut().ok_or_else(|| format!("{name} is not a single machine."))?;
            m.lore = lore;
            Ok(h.clone())
        })
    })
    .await
}

/* ---------- removing, and moving old entries ---------- */

/// A machine leaves Mango's list: take Mango's key and every share link's key off it when it answers
/// (best effort, quickly; the shares' sessions end too, as a revoke ends them), then delete the key
/// here. Nobody keeps access Mango could no longer show or revoke. The agent user and what is
/// installed stay on the machine.
pub(crate) fn forget(app: &AppHandle, host: &EnvHost) {
    if host.machine.is_none() {
        return;
    }
    let remote = forget_remote(&host.id);
    if let Err(e) = ssh::run_alone(host, &remote, Duration::from_secs(15)) {
        eprintln!("mango: could not take Mango's key off {}: {e}", host.name);
    }
    if let Ok(dir) = join::keys_dir(app) {
        remove_key(&dir, host);
    }
}

/// The remote argv taking machine `host_id`'s key and every share off it (as the agent user).
fn forget_remote(host_id: &str) -> Vec<String> {
    shares::machine_revoke_remote("*", Some(&key_comment(host_id)))
}

/// The machine for an entry a build before machines were in Environments saved with a Lore server:
/// the one already in the list for the same SSH destination and port, or a new one (with a key of
/// its own, set up on its next setup). Its Lore server setup goes with it.
fn machine_for_in(keys: &Path, list: &mut Vec<EnvHost>, old: &lore_machines::LoreMachine) -> Result<LoreOrigin, String> {
    if let Some(h) = list.iter_mut().find(|h| h.machine.is_some() && h.ssh == old.ssh && h.port == old.port) {
        let id = h.id.clone();
        let m = h.machine.as_mut().expect("checked above");
        if m.lore.is_none() {
            m.lore = Some(old.setup.clone());
        }
        return Ok(LoreOrigin { host_id: id, instance: m.instance.clone() });
    }
    let id = uuid::Uuid::new_v4().to_string();
    let name = old.ssh.rsplit('@').next().unwrap_or(&old.ssh).to_string();
    let instance = instance_name(&name);
    let (key_file, public_key) = make_key_in(keys, &id)?;
    list.push(EnvHost {
        id: id.clone(),
        name,
        ssh: old.ssh.clone(),
        port: old.port,
        identity_file: old.identity_file.clone(),
        incus_remote: None,
        tailscale: None,
        public_address: None,
        direct: None,
        machine: Some(EnvMachine { instance: instance.clone(), key_file, public_key, password: old.password, lore: Some(old.setup.clone()) }),
    });
    Ok(LoreOrigin { host_id: id, instance })
}

/// Move the Lore servers older builds set up on machines (Settings > Version control > Lore) to Environments machines.
/// Runs once at start-up; an entry it can't move stays as it was and is tried again next time.
pub fn migrate(app: &AppHandle) {
    let keys = match join::keys_dir(app) {
        Ok(k) => k,
        Err(e) => return eprintln!("mango: could not move Lore server machines to Environments: {e}"),
    };
    let moved = crate::lore_servers::migrate_machines(app, |_, old| hosts::update(app, |list| machine_for_in(&keys, list, old)));
    match moved {
        Ok(0) => {}
        Ok(n) => eprintln!("mango: moved {n} Lore server machine(s) to Environments"),
        Err(e) => eprintln!("mango: could not move Lore server machines to Environments: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn machine_host() -> EnvHost {
        EnvHost {
            id: "6f1c-22".into(),
            name: "Build box".into(),
            ssh: "me@build.example.com".into(),
            port: Some(2222),
            identity_file: Some("/k/id_me".into()),
            incus_remote: None,
            tailscale: None,
            public_address: None,
            direct: None,
            machine: Some(EnvMachine {
                instance: "build-box".into(),
                key_file: "/data/env-keys/6f1c-22".into(),
                public_key: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOv mango-machine:6f1c-22".into(),
                password: false,
                lore: None,
            }),
        }
    }

    #[test]
    fn instance_names() {
        assert_eq!(instance_name("Build box"), "build-box");
        assert_eq!(instance_name("  build.example.com "), "build-example-com");
        assert_eq!(instance_name("10.0.0.4"), "machine-10-0-0-4");
        assert_eq!(instance_name("Über--Box!"), "ber-box");
        assert_eq!(instance_name(""), "machine");
        assert_eq!(instance_name("---"), "machine");
        let long = instance_name(&format!("a{}", "-b".repeat(60)));
        assert!(valid_instance(&long).is_ok() && long.len() <= 63, "{long}");
    }

    #[test]
    fn public_lines() {
        assert!(valid_public_line("ssh-ed25519 AAAAC3Nza+/= mango-machine:6f1c-22").is_ok());
        for bad in [
            "ssh-ed25519 AAAA mango-machine:6f1c-22 extra",
            "ssh-rsa AAAA mango-machine:x",
            "ssh-ed25519 AA;AA mango-machine:x",
            "ssh-ed25519 AAAA mango-share:x",
            "ssh-ed25519 AAAA mango-machine:$(id)",
            "ssh-ed25519 AAAA",
        ] {
            assert!(valid_public_line(bad).is_err(), "{bad}");
        }
    }

    /// Everyday commands sign in as the agent user with Mango's key alone; the user's own settings for
    /// the host still apply (no `-F none`), and nothing asks for a password.
    #[test]
    fn signs_in_as_the_agent_user() {
        let h = machine_host();
        let a = ssh::ssh_args(&h, ssh::Mode::Batch);
        assert_eq!(a.last().unwrap(), "agent@build.example.com");
        assert!(!a.contains(&"-F".to_string()));
        assert!(a.windows(2).any(|w| w == ["-i", "/data/env-keys/6f1c-22"]));
        assert!(!a.contains(&"/k/id_me".to_string()), "the user's own key is for setting up only");
        for o in ["IdentitiesOnly=yes", "PreferredAuthentications=publickey", "BatchMode=yes"] {
            assert!(a.contains(&o.to_string()), "{o}");
        }
        assert!(a.windows(2).any(|w| w == ["-p", "2222"]));
        // An alias keeps its settings; the user comes from the destination.
        let alias = EnvHost { ssh: "buildbox".into(), ..machine_host() };
        assert_eq!(ssh::login(&alias), "agent@buildbox");

        // Inside: as the agent user it is already, through sudo for root, and only this machine.
        let agent = ssh::as_agent(None, &[], &["claude".into()]);
        let r = ssh::in_instance(&h, "build-box", ssh::Mode::Batch, &agent).unwrap();
        assert_eq!(r[0], "env", "{r:?}");
        let root = ssh::in_instance(&h, "build-box", ssh::Mode::Batch, &["true".into()]).unwrap();
        assert_eq!(root, ["sudo", "-n", "--", "true"]);
        assert!(ssh::in_instance(&h, "other", ssh::Mode::Batch, &agent).is_err());
    }

    /// Setting up signs in to the user's own account: their key, or with a password never trying keys.
    #[test]
    fn sets_up_as_the_user() {
        let h = machine_host();
        let remote = vec!["true".to_string()];
        let a = admin_argv(&admin_of(&h), false, ssh::Mode::Tty, &remote).unwrap();
        assert_eq!(a[a.len() - 2], "me@build.example.com");
        assert!(a.windows(2).any(|w| w == ["-i", "/k/id_me"]) && a.contains(&"-tt".to_string()));
        assert!(!a.contains(&"PubkeyAuthentication=no".to_string()));
        let p = admin_argv(&admin_of(&EnvHost { identity_file: None, ..h }), true, ssh::Mode::Tty, &remote).unwrap();
        let dest = p.iter().position(|x| x == "me@build.example.com").unwrap();
        let opt = p.iter().position(|x| x == "PubkeyAuthentication=no").unwrap();
        assert!(opt < dest && dest == p.len() - 2);
    }

    #[test]
    fn setup_script() {
        let h = machine_host();
        let r = setup_remote(&h, &["claude".into(), "gh".into()], &recipes::Versions::new()).unwrap();
        assert_eq!(&r[..4], ["sh", "-c", lore_machines::RUN_AS_ROOT, "mango-root"]);
        assert_eq!(r[5], h.machine.as_ref().unwrap().public_key, "the key goes as an argument");
        let script = ssh::unpacked(&r[4]);
        let base = script.find("Base system: the agent user").unwrap();
        let key = script.find("Mango's key for this machine").unwrap();
        let claude = script.find("Claude Code (install or update)").unwrap();
        assert!(base < key && key < claude, "the key right after the base system");
        assert!(!script.contains("mango-machine:6f1c-22"), "no value from the entry is in the script");
        // A Lore server on a machine is set up with its own options, not as a plain component.
        assert!(setup_remote(&h, &["lore-server".into()], &recipes::Versions::new()).is_err());
        // A damaged key line never reaches the machine.
        let mut bad = machine_host();
        bad.machine.as_mut().unwrap().public_key = "ssh-ed25519 AAAA mango-machine:x; rm -rf /".into();
        assert!(setup_remote(&bad, &[], &recipes::Versions::new()).is_err());
    }

    /// Everything at once still fits a Windows command line (CreateProcess takes 32767 characters).
    #[test]
    fn setup_fits_a_windows_command_line() {
        // The GPU desktop takes the desktop's place (never both).
        let all: Vec<String> =
            recipes::RECIPES.iter().map(|r| r.id.to_string()).filter(|id| id != "lore-server" && id != "desktop").collect();
        let r = setup_remote(&machine_host(), &all, &recipes::Versions::new()).unwrap();
        let n = ssh::windows_length(&r);
        assert!(n < 30_000, "{n}");
    }

    #[test]
    fn reads_the_look() {
        let out = "os Ubuntu 24.04.1 LTS\narch x86_64\nsudo password\nsystemd yes\napt yes\nagent yes\ndocker yes\ndockerReady yes\nlore docker\n\
                   @@host\n2: eth0    inet 192.168.1.20/24 brd 192.168.1.255 scope global eth0\\       valid_lft forever preferred_lft forever\n\
                   3: docker0    inet 172.17.0.1/16 scope global docker0\\       valid_lft forever preferred_lft forever\n";
        let p = parse_look(out);
        assert_eq!(p.os.as_deref(), Some("Ubuntu 24.04.1 LTS"));
        assert_eq!(p.sudo, "password");
        assert!(p.systemd && p.apt && p.agent && p.docker && p.docker_ready && p.docker_image && !p.incus);
        assert_eq!(p.lore.as_deref(), Some("docker"));
        assert_eq!(p.addresses.iter().map(|a| a.address.as_str()).collect::<Vec<_>>(), ["192.168.1.20"]);

        let p = parse_look("os \narch aarch64\nsudo root\nincus yes\nlore service\n@@host\n");
        assert!(p.os.is_none() && !p.docker_image && p.incus && !p.docker && !p.apt);
        assert_eq!((p.sudo.as_str(), p.lore.as_deref()), ("root", Some("service")));
        assert_eq!(parse_look("garbage").sudo, "none");
    }

    #[test]
    fn old_machine_entries_become_machines() {
        let dir = std::env::temp_dir().join(format!("mango-machine-test-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut list = vec![machine_host()];
        let old = lore_machines::LoreMachine {
            ssh: "me@build.example.com".into(),
            port: Some(2222),
            identity_file: None,
            password: false,
            setup: LoreSetup { runtime: "docker".into(), address: "0.0.0.0".into(), listen_port: 41400, auth: None },
        };
        // The same machine: found, and it takes the Lore server's setup.
        let found = machine_for_in(&dir, &mut list, &old).unwrap();
        assert_eq!((found.host_id.as_str(), found.instance.as_str()), ("6f1c-22", "build-box"));
        assert_eq!(list[0].machine.as_ref().unwrap().lore.as_ref().map(|l| l.listen_port), Some(41400));
        // Another one: added, with a key of its own in the key folder.
        let other = lore_machines::LoreMachine { ssh: "root@10.0.0.4".into(), port: None, password: true, ..old };
        let made = machine_for_in(&dir, &mut list, &other).unwrap();
        assert_eq!(list.len(), 2);
        let h = &list[1];
        let m = h.machine.as_ref().unwrap();
        assert_eq!((h.name.as_str(), m.instance.as_str(), made.instance.as_str()), ("10.0.0.4", "machine-10-0-0-4", "machine-10-0-0-4"));
        assert!(m.password && valid_public_line(&m.public_key).is_ok());
        assert!(m.public_key.ends_with(&key_comment(&h.id)));
        assert!(std::fs::read_to_string(&m.key_file).unwrap().starts_with("-----BEGIN OPENSSH PRIVATE KEY-----"));
        // Removing it deletes that key, and nothing outside the key folder.
        remove_key(&dir, h);
        assert!(!Path::new(&m.key_file).exists());
        let elsewhere = EnvHost { machine: Some(EnvMachine { key_file: "/etc/passwd".into(), ..m.clone() }), ..h.clone() };
        remove_key(&dir, &elsewhere);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// The scripts parse: a broken quote would only show on a real machine.
    #[test]
    fn scripts_parse() {
        let check = crate::bin::assert_parses;
        check("sh", LOOK);
        check("bash", &format!("say() {{ :; }}\nfail() {{ :; }}\n{AUTHORIZE}"));
    }

    /// Forgetting takes the machine's own line and every share's line off, and nothing else.
    #[test]
    fn forgetting_keeps_other_keys() {
        use std::io::Write;
        let r = forget_remote("6f1c-22");
        assert_eq!(&r[..2], ["sh", "-c"]);
        assert_eq!(&r[4..], ["*", "mango-machine:6f1c-22"]);
        let Some(sh) = crate::bin::test_shell("sh") else { return eprintln!("no sh found; skipping") };
        let home = std::env::temp_dir().join(format!("mango-forget-test-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(home.join(".ssh")).unwrap();
        let f = home.join(".ssh/authorized_keys");
        let share = "expiry-time=\"202612011200Z\",command=\"MANGO_SHARE=k3j9\" ssh-ed25519 DDDD mango-share id=k3j9 via=public created=1 expires=0 endpoint=10.0.0.4:22 label=U2Ft";
        std::fs::write(
            &f,
            format!("ssh-ed25519 AAAA me@laptop\nssh-ed25519 BBBB mango-machine:6f1c-22\nssh-ed25519 CCCC mango-share:x\n{share}\n"),
        )
        .unwrap();
        // Through stdin: MSYS shells re-parse a Windows command line with their own quoting rules.
        let mut child = std::process::Command::new(sh)
            .env("HOME", &home)
            // MSYS and Cygwin expand a `*` from a Windows command line themselves (ssh sends it quoted).
            .env("MSYS", "noglob")
            .env("CYGWIN", "noglob")
            .args(["-s", "--", "*", "mango-machine:6f1c-22"])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        child.stdin.take().unwrap().write_all(r[2].as_bytes()).unwrap();
        let out = child.wait_with_output().unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        assert!(String::from_utf8_lossy(&out.stdout).contains("mango-removed 2"));
        // `mango-share:x` is a joined computer's key name, not a share line here.
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "ssh-ed25519 AAAA me@laptop\nssh-ed25519 CCCC mango-share:x\n");
        std::fs::remove_dir_all(&home).unwrap();
    }
}
