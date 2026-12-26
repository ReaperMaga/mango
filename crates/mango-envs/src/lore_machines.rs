//! A Lore server on a single machine (an Environments machine, `envs::machine`), without Incus.
//!
//! It runs in Docker (Epic's own image, pinned by digest: `recipes::LORE_IMAGE`) when the machine
//! has Docker on x86_64, otherwise as a systemd service (the `lore-server` recipe's own script,
//! `recipes::LORE_SERVER`, the same pinned and checksummed release). Either way it listens on the
//! address and port the user picks, and keeps its data across updates and a removal.
//!
//! Mango never handles credentials here either. Every action runs in a terminal the user watches
//! (`envs::machine::env_machine_lore`): as the machine's agent user once the machine is set up (its
//! sudo asks nothing), or as the user's own account, where ssh and sudo ask for their passwords. How
//! the server is doing is checked from this computer over Lore's own port
//! (`lore_servers::lore_server_check`), which needs no SSH at all.
//!
//! Values reach the scripts as positional arguments only (`ssh::line` quotes them), after
//! [`clean_setup`]; the scripts are constants here and in `recipes`.
//!
//! Builds before machines were part of Environments kept the machine with its Lore server entry
//! (`LoreMachine` in `lore-servers.json`); `envs::machine::migrate` turns those into machines.

use serde::{Deserialize, Serialize};

use crate::{hosts, recipes, ssh, valid_listen_address, valid_publish_port, EnvHost};
use crate::lore_auth::{self, LoreSignIn};

/// How and where Mango's Lore server runs on a machine (saved with the machine; no secrets).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LoreSetup {
    /// "auto" (Docker when it can, else a service) | "docker" | "service".
    pub runtime: String,
    /// The address on the machine it listens at: an IP, or `0.0.0.0` / `[::]` for all of them.
    pub address: String,
    /// The TCP and UDP port it listens on there.
    pub listen_port: u16,
    /// Sign-in (Dex and Caddy beside it, `lore_auth`); none: anyone who reaches it can read and write.
    #[serde(default)]
    pub auth: Option<LoreSignIn>,
}

/// A Lore server on a machine as builds before machines were part of Environments saved it, inside
/// its `lore-servers.json` entry: the machine's SSH access and the setup. Only read, to move it to
/// Environments (`envs::machine::migrate`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LoreMachine {
    /// `user@host`, or an alias from `~/.ssh/config`.
    pub ssh: String,
    #[serde(default)]
    pub port: Option<u16>,
    /// A private key on this computer; none uses the user's SSH defaults (or a password).
    #[serde(default)]
    pub identity_file: Option<String>,
    /// Sign in with a password, which ssh asks for in the terminal.
    #[serde(default)]
    pub password: bool,
    #[serde(flatten)]
    pub setup: LoreSetup,
}

const RUNTIMES: [&str; 3] = ["auto", "docker", "service"];
const ACTIONS: [&str; 6] = ["setup", "restart", "remove", "user-add", "user-remove", "github-secret"];

/* ---------- checking input ---------- */

/// A setup checked and normalised: the address as `valid_listen_address` writes it.
pub(crate) fn clean_setup(s: LoreSetup) -> Result<LoreSetup, String> {
    if !RUNTIMES.contains(&s.runtime.as_str()) {
        return Err(format!("\"{}\" is not a way to run a Lore server. Pick Docker or a service.", s.runtime));
    }
    let address = valid_listen_address(&s.address)?;
    valid_publish_port(s.listen_port)?;
    let auth = s.auth.map(lore_auth::clean).transpose()?;
    Ok(LoreSetup { runtime: s.runtime, address, listen_port: s.listen_port, auth })
}

/// A saved machine entry checked the way a machine is (`hosts::clean`), without asking the disk for
/// its key file (one that went missing still loads; ssh says so when it is used).
pub fn clean(m: LoreMachine) -> Result<LoreMachine, String> {
    let key = m.identity_file.map(|k| k.trim().to_string()).filter(|k| !k.is_empty());
    if let Some(k) = &key {
        if k.starts_with('-') || k.chars().any(char::is_control) {
            return Err(format!("\"{k}\" is not a key file path."));
        }
    }
    if m.password && key.is_some() {
        return Err("Pick a key file or a password, not both.".into());
    }
    let h = hosts::clean(EnvHost {
        id: String::new(),
        name: String::new(),
        ssh: m.ssh,
        port: m.port,
        identity_file: None,
        incus_remote: None,
        tailscale: None,
        public_address: None,
        known_hosts: None,
        direct: None,
        machine: None,
    })?;
    Ok(LoreMachine { ssh: h.ssh, port: h.port, identity_file: key, password: m.password, setup: clean_setup(m.setup)? })
}

/// Check an action and its email for `setup` (already [`clean_setup`]ed); answers the email to pass.
pub(crate) fn check_action(setup: &LoreSetup, action: &str, email: Option<&str>) -> Result<String, String> {
    if !ACTIONS.contains(&action) {
        return Err(format!("\"{action}\" is not something Mango does to a Lore server."));
    }
    let email = match email.map(str::trim).filter(|e| !e.is_empty()) {
        Some(e) => lore_auth::valid_email(e)?,
        None if action.starts_with("user-") => return Err("Type the email address of the user.".into()),
        None => String::new(),
    };
    if (action.starts_with("user-") && !setup.auth.as_ref().is_some_and(|a| a.passwords))
        || (action == "github-secret" && !setup.auth.as_ref().is_some_and(|a| a.github.is_some()))
    {
        return Err("This Lore server's sign-in doesn't use that. Change its sign-in first.".into());
    }
    Ok(email)
}

/* ---------- command lines ---------- */

/// As the SSH user (POSIX sh): hands the root script (`$1`, `ssh::packed`) to bash, as root, with
/// the rest of the arguments. sudo asks for its password in the terminal when it needs one. It gets the script
/// as a private file, not as an argument: sudo logs its whole command line. Setting a machine up uses it too.
pub(crate) const RUN_AS_ROOT: &str = r##"set -eu
command -v bash >/dev/null 2>&1 || { printf '\nMango: this machine has no bash, which Mango needs here.\n' >&2; exit 1; }
command -v base64 >/dev/null 2>&1 && command -v gzip >/dev/null 2>&1 \
  || { printf '\nMango: this machine has no base64 or gzip, which Mango sends the setup script with.\n' >&2; exit 1; }
S=$(printf '%s' "$1" | base64 -d | gzip -dc) \
  || { printf '\nMango: the setup script did not arrive whole. Run it again.\n' >&2; exit 1; }
shift
if [ "$(id -u)" = 0 ]; then exec bash -c "$S" mango-lore "$@"; fi
if ! command -v sudo >/dev/null 2>&1; then
  printf '\nMango: this needs root on %s, and this account has no sudo. Sign in as root, or install sudo.\n' "$(hostname)" >&2
  exit 1
fi
f=$(mktemp "${TMPDIR:-/tmp}/mango-root.XXXXXX")
trap 'rm -f "$f"' EXIT
printf '%s' "$S" > "$f"
sudo -n true 2>/dev/null || printf '\nThis needs root on %s: sudo asks for your password below.\n' "$(hostname)"
sudo -- bash "$f" "$@"
"##;

/// As root (bash), after `recipes::BASICS`, `recipes::LORE_COMMON` and `lore_auth::functions`.
/// Arguments: ACTION RUNTIME LA LP, then the sign-in (`lore_auth::setup_args`: DOMAIN PASSWORDS
/// GH_ID GH_ORGS, all empty for none) and EMAIL (a user to add or remove, or the first user).
const MACHINE: &str = r##"ACTION=$1 RUNTIME=$2 LA=$3 LP=$4 DOMAIN=${5:-} PW=${6:-} GH_ID=${7:-} GH_ORGS=${8:-} EMAIL=${9:-}
trap 'printf "\n\033[1;31mMango: the step above failed. Running it again is safe.\033[0m\n" >&2' ERR
C=mango-lore
VOL=mango-lore-data
UNIT=/etc/systemd/system/lore.service
DROPIN=/etc/systemd/system/lore.service.d/10-mango-listen.conf
BARE=${LA#[}
BARE=${BARE%]}
case $BARE in
  0.0.0.0) UP=127.0.0.1 WEB_LA= ;;
  ::) UP=::1 WEB_LA= ;;
  *) UP=$BARE WEB_LA=$BARE ;;
esac
# The sign-in is on here (its settings for the server are written).
signin_on() { [ -s /etc/lore-auth/lore.toml ]; }

docker_ok() { command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; }
image_ok() { case "$(uname -m)" in x86_64|amd64) return 0 ;; esac; return 1; }
# How Mango's Lore server runs here already: docker, service, or nothing.
have() {
  if command -v docker >/dev/null 2>&1 && docker container inspect "$C" >/dev/null 2>&1; then echo docker; return 0; fi
  if [ -f "$UNIT" ]; then
    grep -q 'set up by Mango' "$UNIT" || fail "$UNIT is not one Mango set up. Mango leaves it alone: stop it and move it away first, or use another machine."
    echo service
  fi
  return 0
}
said() { [ "$1" = docker ] && echo "a Docker container ($C)" || echo "a systemd service (lore.service)"; }
# The port the server here listens on now (to tell it from another program's).
own_port() {
  case $1 in
    docker) docker container inspect -f '{{index .Config.Labels "dev.mango.lore.spec"}}' "$C" 2>/dev/null | awk '{ print $3 }' ;;
    service)
      if [ -f "$DROPIN" ]; then sed -n 's/.*(mango-listen [^ ]* \([0-9]*\)).*/\1/p' "$DROPIN"
      elif [ -f "$UNIT" ]; then echo 41337
      fi ;;
  esac
}
port_check() {
  [ "$(own_port "$1")" != "$LP" ] || return 0
  command -v ss >/dev/null 2>&1 || { echo "(ss is missing: Mango can't check that port $LP is free.)"; return 0; }
  if { ss -lunH; ss -ltnH; } 2>/dev/null | awk '{ print $4 }' | sed -n 's/.*:\([0-9][0-9]*\)$/\1/p' | grep -qx "$LP"; then
    fail "port $LP is already in use on this machine (UDP or TCP). Pick another port."
  fi
}
# The server answers on its port. Accepting is not enough: Docker's proxy accepts on the host port
# before the server inside is up. Any byte back to an HTTP/2 preface (gRPC's SETTINGS, or a TLS
# alert) is the server itself; the proxy with nothing behind it closes without one.
answers() {
  ( exec 3<>"/dev/tcp/$UP/$LP"; printf 'PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n' >&3; IFS= read -r -t 3 -n 1 _ <&3 ) 2>/dev/null
}
wait_up() {
  for _ in $(seq 120); do
    if answers; then return 0; fi
    sleep 1
  done
  return 1
}
done_say() {
  if signin_on; then
    echo "The Lore server listens on $LA port $LP (UDP and TCP), and only signed-in people get in: $(auth_url)"
  else
    echo "The Lore server listens on $LA port $LP (UDP and TCP). It has no sign-in: anyone who reaches that port can read and write."
  fi
}

setup_docker() {
  say "Lore server in Docker (Epic's image for $LORE_V, pinned)"
  docker_ok || fail "Docker isn't running on this machine (docker info failed). Start it, or set the server up as a service."
  image_ok || fail "Epic's Lore server image is built for x86_64, and this machine is $(uname -m). Set it up as a service instead."
  if ! docker image inspect "$LORE_IMAGE" >/dev/null 2>&1; then
    docker pull "$LORE_IMAGE" || fail "could not download Epic's Lore server image."
  fi
  install -d -m 0755 /etc/mango-lore
  if [ ! -e /etc/mango-lore/local.toml ]; then
    cat > /etc/mango-lore/local.toml <<'EOF'
# Your own settings for this Lore server: they load after the image's and win over them.
# Mango writes this file once and never changes it. Restart after a change:
#   docker restart mango-lore
EOF
    chmod 0644 /etc/mango-lore/local.toml
  fi
  docker volume create "$VOL" >/dev/null
  spec="$LORE_IMAGE $LA $LP"
  # With sign-in, the server reads Dex's keys on this machine's 127.0.0.1, so the container shares
  # the host's network and listens where a service would. Its mango.toml is what the image's
  # docker.toml says (the store in /data) and the sign-in's settings; the certificate is mounted.
  local restart=${AUTH_CERT_CHANGED:-0}
  if signin_on; then
    spec="$spec signin"
    { printf '# Written by Mango: the store in /data (as the image has it), then the sign-in.\n'
      printf '[immutable_store.local]\npath = "/data"\n\n[mutable_store.local]\npath = "/data"\n\n'
      cat /etc/lore-auth/lore.toml; } | put /etc/mango-lore/mango.toml 0644 && restart=1
  fi
  cur=$(docker container inspect -f '{{index .Config.Labels "dev.mango.lore.spec"}}' "$C" 2>/dev/null || true)
  if [ -n "$cur" ] && [ "$cur" = "$spec" ]; then
    echo "The container is up to date."
    if [ "$restart" = 1 ]; then docker restart "$C" >/dev/null; else docker start "$C" >/dev/null; fi
  else
    if docker container inspect "$C" >/dev/null 2>&1; then
      echo "Replacing the container (its data stays in the $VOL volume)."
      docker rm -f "$C" >/dev/null
    fi
    if signin_on; then
      set -- --network host -e LORE_ENV=mango \
        -e "LORE__SERVER__QUIC__HOST=$BARE" -e "LORE__SERVER__QUIC__PORT=$LP" \
        -e "LORE__SERVER__GRPC__HOST=$BARE" -e "LORE__SERVER__GRPC__PORT=$LP" \
        -v /etc/mango-lore/mango.toml:/etc/lore/config/mango.toml:ro -v /etc/lore/tls:/etc/lore/tls:ro
    else
      set -- -p "$LA:$LP:41337/udp" -p "$LA:$LP:41337/tcp"
    fi
    # No capabilities, no HTTP endpoint (it serves more than the health check), data in a volume.
    docker run -d --name "$C" --restart unless-stopped \
      --cap-drop ALL --security-opt no-new-privileges \
      --label "dev.mango.lore.spec=$spec" \
      -e LORE__SERVER__HTTP__ENABLED=false \
      -v "$VOL:/data" -v /etc/mango-lore/local.toml:/etc/lore/config/local.toml:ro \
      "$@" \
      "$LORE_IMAGE" >/dev/null || fail "Docker could not start the Lore server (see above)."
  fi
  if ! wait_up; then
    docker logs --tail 30 "$C" 2>&1 || true
    fail "the Lore server did not start (see above)."
  fi
  done_say
  if signin_on; then
    echo "A firewall here or at a cloud provider has to allow UDP and TCP port $LP, and TCP ports 80 and 443."
  else
    echo "Docker publishes the port itself, past ufw's rules. A cloud provider's firewall has to allow UDP and TCP port $LP too."
  fi
}

setup_service() {
  for c in curl sha256sum tar useradd systemctl; do
    command -v "$c" >/dev/null 2>&1 || fail "$c is missing on this machine, and the Lore server service needs it."
  done
  install -d -m 0755 /etc/systemd/system/lore.service.d
  LORE_CHANGED=0
  # Where it listens; no HTTP endpoint (it serves more than the health check).
  put "$DROPIN" 0644 <<EOF && LORE_CHANGED=1
# Written by Mango: where this Lore server listens (mango-listen $LA $LP).
[Service]
Environment=LORE__SERVER__QUIC__HOST=$BARE
Environment=LORE__SERVER__QUIC__PORT=$LP
Environment=LORE__SERVER__GRPC__HOST=$BARE
Environment=LORE__SERVER__GRPC__PORT=$LP
Environment=LORE__SERVER__HTTP__ENABLED=false
EOF
  # A renewed or first certificate needs a restart even when nothing else changed.
  [ "${AUTH_CERT_CHANGED:-0}" = 0 ] || LORE_CHANGED=1
  LORE_UP_HOST=$UP
  LORE_UP_PORT=$LP
  LORE_DONE=$(done_say)
  service_script
}

# The sign-in as asked: set up (or updated) before the server, which then starts with it; or off.
signin_setup() {
  if [ -n "$DOMAIN" ]; then
    AUTH_APPLY=0 auth_main setup "$DOMAIN" "$PW" "$GH_ID" "$GH_ORGS" "$LP" "$WEB_LA" "$EMAIL"
  elif [ -f /etc/lore-auth/lore.toml ]; then
    AUTH_APPLY=0 auth_off
  fi
}

case $ACTION in
  setup)
    now=$(have)
    want=$RUNTIME
    if [ "$want" = auto ]; then
      if [ -n "$now" ]; then want=$now
      elif docker_ok && image_ok; then want=docker
      elif [ -d /run/systemd/system ]; then want=service
      else fail "this machine has neither Docker (running, on x86_64) nor systemd, so Mango can't run a Lore server here."
      fi
    fi
    if [ -n "$now" ] && [ "$now" != "$want" ]; then
      fail "Mango's Lore server already runs here as $(said "$now"). Remove it from Mango first (its data stays), then set it up again."
    fi
    port_check "$want"
    signin_setup
    "setup_$want"
    ;;
  restart)
    now=$(have)
    [ -n "$now" ] || fail "Mango's Lore server isn't on this machine. Set it up again."
    say "Restarting the Lore server"
    if [ "$now" = docker ]; then docker restart "$C" >/dev/null; else systemctl restart lore.service; fi
    wait_up || fail "the Lore server did not come back on port $LP."
    done_say
    ;;
  remove)
    now=$(have)
    say "Removing the Lore server"
    case $now in
      docker)
        docker rm -f "$C" >/dev/null
        echo "Removed the container. Its data stays in the Docker volume $VOL and your settings in /etc/mango-lore."
        echo "To delete them for good:  docker volume rm $VOL && rm -r /etc/mango-lore"
        ;;
      service)
        systemctl disable --now lore.service >/dev/null 2>&1 || true
        rm -f "$UNIT" "$DROPIN" /usr/local/bin/loreserver
        rmdir /etc/systemd/system/lore.service.d 2>/dev/null || true
        systemctl daemon-reload
        echo "Removed the service. Its data stays in /var/lib/lore, your settings in /etc/lore, and the system user lore."
        echo "To delete them for good:  rm -r /var/lib/lore /etc/lore && userdel lore"
        ;;
      *) echo "Mango's Lore server isn't on this machine: nothing to remove." ;;
    esac
    if [ -f /etc/lore-auth/settings ]; then
      systemctl disable --now lore-auth-caddy.service lore-auth-dex.service lore-auth-cert.timer lore-auth-dex-check.timer >/dev/null 2>&1 || true
      rm -f /etc/lore-auth/lore.toml
      echo "Stopped its sign-in (Dex and Caddy). Users, certificates and settings stay in /etc/lore-auth and /var/lib/lore-auth."
    fi
    ;;
  user-add|user-remove)
    auth_main "$ACTION" "$EMAIL"
    ;;
  github-secret)
    auth_main github-secret
    ;;
  *) fail "unknown action $ACTION." ;;
esac
say "Done."
"##;

/// The root script: the basics, the pinned release, the service as a function, then [`MACHINE`].
fn root_script() -> String {
    format!(
        "set -Eeuo pipefail\nLORE_IMAGE={}\n{}{}{}service_script() {{\n{}}}\n{MACHINE}",
        ssh::quote(recipes::LORE_IMAGE),
        recipes::BASICS,
        recipes::LORE_COMMON,
        lore_auth::functions(),
        recipes::LORE_SERVER,
    )
}

/// The remote argv for `action` with `m` (already [`clean_setup`]ed); `email` from [`check_action`].
pub(crate) fn run_remote(m: &LoreSetup, action: &str, email: &str) -> Vec<String> {
    let mut v: Vec<String> = vec![
        "sh".into(),
        "-c".into(),
        RUN_AS_ROOT.into(),
        "mango-root".into(),
        // Packed: as it is, it does not fit a Windows command line.
        ssh::packed(&root_script()),
        action.into(),
        m.runtime.clone(),
        m.address.clone(),
        m.listen_port.to_string(),
    ];
    match &m.auth {
        Some(a) => v.extend(lore_auth::setup_args(a)),
        None => v.extend(std::iter::repeat_n(String::new(), 4)),
    }
    v.push(email.to_string());
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> LoreSetup {
        LoreSetup { runtime: "auto".into(), address: "0.0.0.0".into(), listen_port: 41337, auth: None }
    }

    fn legacy() -> LoreMachine {
        LoreMachine { ssh: "me@build.example.com".into(), port: Some(2222), identity_file: None, password: false, setup: setup() }
    }

    #[test]
    fn setups_are_checked() {
        assert_eq!(clean_setup(setup()).unwrap().address, "0.0.0.0");
        assert_eq!(clean_setup(LoreSetup { address: "::".into(), ..setup() }).unwrap().address, "[::]");
        for bad in [
            LoreSetup { runtime: "podman".into(), ..setup() },
            LoreSetup { address: "1.2.3.4;id".into(), ..setup() },
            LoreSetup { listen_port: 80, ..setup() },
        ] {
            assert!(clean_setup(bad.clone()).is_err(), "{bad:?}");
        }
    }

    /// Entries the builds before machines were in Environments wrote: flat, and still read.
    #[test]
    fn legacy_entries_read() {
        let json = r#"{"ssh":"me@build.example.com","port":2222,"identityFile":null,"password":true,
            "runtime":"docker","address":"100.64.0.7","listenPort":41400,"auth":null}"#;
        let m: LoreMachine = serde_json::from_str(json).unwrap();
        assert!(m.password);
        assert_eq!((m.setup.runtime.as_str(), m.setup.address.as_str(), m.setup.listen_port), ("docker", "100.64.0.7", 41400));
        let m = clean(m).unwrap();
        assert_eq!(m.ssh, "me@build.example.com");
        for bad in [
            LoreMachine { ssh: "-oProxyCommand=x".into(), ..legacy() },
            LoreMachine { ssh: "me@host;id".into(), ..legacy() },
            LoreMachine { identity_file: Some("-x".into()), ..legacy() },
            LoreMachine { identity_file: Some("C:\\keys\\id".into()), password: true, ..legacy() },
        ] {
            assert!(clean(bad.clone()).is_err(), "{bad:?}");
        }
        // A key file that isn't there still loads.
        let gone = LoreMachine { identity_file: Some("/nowhere/id_mango".into()), ..legacy() };
        assert_eq!(clean(gone).unwrap().identity_file.as_deref(), Some("/nowhere/id_mango"));
    }

    #[test]
    fn actions_are_checked() {
        let plain = clean_setup(setup()).unwrap();
        assert_eq!(check_action(&plain, "setup", None).unwrap(), "");
        assert!(check_action(&plain, "rm -rf", None).is_err());
        assert!(check_action(&plain, "user-add", Some("ann@example.com")).is_err(), "no password sign-in");
        let signed = LoreSetup {
            auth: Some(LoreSignIn { domain: "lore.example.com".into(), passwords: true, github: None }),
            ..plain
        };
        assert!(check_action(&signed, "user-add", None).is_err(), "an email is needed");
        assert_eq!(check_action(&signed, "user-add", Some(" Ann@Example.com ")).unwrap(), "ann@example.com");
        assert!(check_action(&signed, "github-secret", None).is_err());
    }

    #[test]
    fn command_lines() {
        let m = clean_setup(LoreSetup { address: "100.64.0.7".into(), listen_port: 41400, ..setup() }).unwrap();
        let r = run_remote(&m, "setup", "");
        assert_eq!(&r[..2], ["sh", "-c"]);
        assert_eq!(r[2], RUN_AS_ROOT);
        assert_eq!(&r[5..], ["setup", "auto", "100.64.0.7", "41400", "", "", "", "", ""]);
        // The scripts never name a value from the user.
        let root = ssh::unpacked(&r[4]);
        assert_eq!(root, root_script());
        assert!(!root.contains("100.64.0.7") && !root.contains("41400"));
        assert!(root.contains(recipes::LORE_IMAGE) && root.contains("service_script() {"));

        // With sign-in: its settings and the first user follow, still as arguments only.
        let signed = LoreSetup {
            auth: Some(LoreSignIn {
                domain: "lore.example.com".into(),
                passwords: true,
                github: Some(lore_auth::LoreSignInGithub { client_id: "Ov23li".into(), orgs: vec!["fruit".into()] }),
            }),
            ..m
        };
        let r = run_remote(&signed, "setup", "ann@example.com");
        assert_eq!(&r[5..], ["setup", "auto", "100.64.0.7", "41400", "lore.example.com", "yes", "Ov23li", "fruit", "ann@example.com"]);
        let root = ssh::unpacked(&r[4]);
        assert!(!root.contains("lore.example.com") && !root.contains("ann@"));
    }

    /// Every action fits a Windows command line (CreateProcess takes 32767 characters): the root
    /// script as it is is longer than that on its own.
    #[test]
    fn fits_a_windows_command_line() {
        let long = "a".repeat(60);
        let m = LoreSetup {
            auth: Some(LoreSignIn {
                domain: format!("{long}.example.com"),
                passwords: true,
                github: Some(lore_auth::LoreSignInGithub {
                    client_id: long.clone(),
                    orgs: (0..lore_auth::MAX_ORGS).map(|i| format!("{}{i}", "o".repeat(38))).collect(),
                }),
            }),
            ..setup()
        };
        let email = format!("{long}@{long}.example.com");
        for action in ["setup", "remove", "user-add", "user-remove", "github-secret"] {
            let n = ssh::windows_length(&run_remote(&m, action, &email));
            assert!(n < 30_000, "{action}: {n}");
        }
    }

    /// Every script parses: a broken quote would only show on a real machine.
    #[test]
    fn scripts_parse() {
        let check = crate::bin::assert_parses;
        check("sh", RUN_AS_ROOT);
        check("bash", &root_script());
    }
}
