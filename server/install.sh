#!/bin/sh
# Installs or updates Mango Server on a Linux server with systemd (Debian, Ubuntu, Fedora and their like; x86_64 or arm64).
#
#   curl -fsSL https://github.com/ReaperMaga/mango/releases/latest/download/mango-server-install.sh -o install.sh
#   sudo sh install.sh
#
# Run it again to update: data and settings stay. `sudo sh install.sh --help` lists the options.
set -eu

REPO=https://github.com/ReaperMaga/mango
BINARY=/usr/local/bin/mango-server
UNIT=/etc/systemd/system/mango-server.service
SETTINGS=/etc/mango-server
ENV_FILE=$SETTINGS/env
DATA=/var/lib/mango-server
SERVICE_USER=mango-server
LOCAL_URL=http://localhost:8480

say() { printf '%s\n' "$*"; }
warn() { printf 'Note: %s\n' "$*" >&2; }
die() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}
have() { command -v "$1" >/dev/null 2>&1; }

usage() {
  cat <<'EOF'
Installs or updates Mango Server. Run it as root.

  --domain NAME       the address people use, e.g. mango.example.com. Left out, the setup asks for it and helps with its
                      DNS record: at Cloudflare it can add it for you
  --email ADDRESS     where Let's Encrypt may write to about the certificate
  --behind-proxy      a proxy on this server does HTTPS: listen on 127.0.0.1:8480 only
  --local             no domain and no HTTPS, for this computer only (http://localhost:8480)
  --version X.Y.Z     this release instead of the newest
  --from FOLDER       take the release's files from a folder instead of downloading them
  --uninstall         take the program and its service away; data and settings stay
  --help

An update keeps the settings in /etc/mango-server/env. Giving --domain, --behind-proxy or --local again replaces them.
EOF
}

# --- What was asked for -------------------------------------------------------------------------------------------------

valid_domain() {
  [ "${#1}" -le 253 ] || return 1
  printf '%s\n' "$1" | grep -Eqx '([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]'
}

valid_email() { printf '%s\n' "$1" | grep -Eqx '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}'; }

valid_version() { printf '%s\n' "$1" | grep -Eqx '[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?'; }

# Asks at the terminal even when the script itself comes through a pipe.
ask() {
  printf '%s' "$1" >/dev/tty
  IFS= read -r answer </dev/tty || answer=
}

can_ask() { (: </dev/tty >/dev/tty) 2>/dev/null; }

ask_domain() {
  while :; do
    ask 'Domain people reach this server at (its DNS must point here), e.g. mango.example.com: '
    domain=$(printf '%s' "$answer" | tr '[:upper:]' '[:lower:]')
    valid_domain "$domain" && return
    say 'That is not a domain name.' >/dev/tty
  done
}

# With the program's own setup, which also gets the name to lead here (sudo mango-server domain does it again).
set_up_domain() {
  if "$BINARY" domain --help >/dev/null 2>&1; then
    "$BINARY" domain --write "$work/domain" </dev/tty 2>/dev/tty || die 'The setup was not finished, and nothing runs yet. Run this installer again to go on.'
    domain=$(cat "$work/domain")
    valid_domain "$domain" || die "$domain is not a domain name."
  else
    ask_domain # an older release
  fi
  url=https://$domain
}

# One of the settings there already.
setting() { sed -n "s/^MANGO_SERVER_$1=//p" "$ENV_FILE" | tail -n 1; }

# --- What this computer has ---------------------------------------------------------------------------------------------

check_system() {
  [ "$(uname -s)" = Linux ] || die 'Mango Server runs on Linux.'
  [ -d /run/systemd/system ] || die 'This installer needs systemd. Without it, run the program by hand or in a container (see server/README.md).'
  case $(uname -m) in
    x86_64 | amd64) arch=x86_64 ;;
    aarch64 | arm64) arch=aarch64 ;;
    *) die "There is no Mango Server for $(uname -m), only for x86_64 and arm64." ;;
  esac
}

install_tools() {
  missing=
  have curl || missing="$missing curl"
  have tar || missing="$missing tar"
  have gzip || missing="$missing gzip"
  if ! have ssh || ! have ssh-keygen; then missing="$missing ssh"; fi
  [ -e /etc/ssl/certs/ca-certificates.crt ] || [ -e /etc/pki/tls/certs/ca-bundle.crt ] || missing="$missing ca-certificates"
  [ -n "$missing" ] || return 0
  say "Installing:$missing"
  if have apt-get; then
    # shellcheck disable=SC2046,SC2086 # a list of names
    set -- $(printf '%s\n' $missing | sed 's/^ssh$/openssh-client/')
    apt-get update -q >/dev/null || warn 'apt-get update failed.'
    DEBIAN_FRONTEND=noninteractive apt-get install -yq --no-install-recommends "$@" >/dev/null || die "Could not install: $*"
  elif have dnf; then
    # shellcheck disable=SC2046,SC2086
    set -- $(printf '%s\n' $missing | sed 's/^ssh$/openssh-clients/')
    dnf install -yq "$@" >/dev/null || die "Could not install: $*"
  else
    die "Install these first:$missing"
  fi
}

# --- The program --------------------------------------------------------------------------------------------------------

fetch() { curl -fsSL --proto '=https' --tlsv1.2 --retry 3 --connect-timeout 20 -o "$2" "$1"; }

newest_version() {
  # The page of the newest release is at …/releases/tag/vX.Y.Z.
  page=$(curl -fsSLI --proto '=https' --retry 3 --connect-timeout 20 -o /dev/null -w '%{url_effective}' "$REPO/releases/latest") ||
    die 'Could not reach GitHub to find the newest release.'
  version=${page##*/v}
  valid_version "$version" || die 'Could not find the newest release. Name one with --version.'
}

# Leaves the checked program at $work/mango-server.
get_program() {
  if [ -z "$version" ]; then
    [ -z "$from" ] || die '--from needs --version.'
    newest_version
  fi
  file="mango-server_${version}_linux_${arch}.tar.gz"
  if [ -n "$from" ]; then
    if [ ! -f "$from/$file" ] || [ ! -f "$from/$file.sha256" ]; then
      die "$from has no $file with its .sha256."
    fi
    cp "$from/$file" "$work/$file"
    cp "$from/$file.sha256" "$work/$file.sha256"
  else
    say "Downloading Mango Server $version for $arch"
    fetch "$REPO/releases/download/v$version/$file" "$work/$file" || die "Release $version has no Mango Server for $arch, or GitHub can't be reached."
    fetch "$REPO/releases/download/v$version/$file.sha256" "$work/$file.sha256" || die 'Could not download the checksum.'
  fi
  want=$(cut -d ' ' -f 1 <"$work/$file.sha256")
  got=$(sha256sum "$work/$file" | cut -d ' ' -f 1)
  if [ "${#want}" -ne 64 ] || [ "$want" != "$got" ]; then
    die 'The download does not match its checksum. Nothing was changed.'
  fi
  tar -xzf "$work/$file" -C "$work" --no-same-owner mango-server
  chmod 755 "$work/mango-server"
  # /tmp may not allow running programs: it is tried where it will live.
}

place_program() {
  install -d -m 755 /usr/local/bin
  install -m 755 "$work/mango-server" "$BINARY.new"
  if have restorecon; then restorecon "$BINARY.new" || true; fi
  if [ "$("$BINARY.new" --version 2>&1)" != "mango-server $version" ]; then
    "$BINARY.new" --version >&2 || true
    rm -f "$BINARY.new"
    die 'The program does not run here: it needs glibc 2.35 or newer (Debian 12, Ubuntu 22.04, Fedora 36). Nothing was changed.'
  fi
  if [ -f "$BINARY" ] && [ -f "$DATA/mango-server.sqlite3" ]; then
    say 'Copying the database first'
    "$BINARY" backup --data-dir "$DATA" || { rm -f "$BINARY.new"; die 'Could not copy the database. Nothing was changed.'; }
  fi
  # In place in one step: a running server keeps the old file until it is restarted.
  mv -f "$BINARY.new" "$BINARY"
}

# --- The service --------------------------------------------------------------------------------------------------------

make_user() {
  getent group "$SERVICE_USER" >/dev/null || groupadd --system "$SERVICE_USER"
  if ! getent passwd "$SERVICE_USER" >/dev/null; then
    nologin=/usr/sbin/nologin
    [ -x "$nologin" ] || nologin=/sbin/nologin
    useradd --system --gid "$SERVICE_USER" --home-dir "$DATA" --no-create-home --shell "$nologin" "$SERVICE_USER"
  fi
  [ -d "$DATA" ] || install -d -m 700 -o "$SERVICE_USER" -g "$SERVICE_USER" "$DATA"
}

write_settings() {
  install -d -m 755 "$SETTINGS"
  if [ -f "$ENV_FILE" ]; then cp -p "$ENV_FILE" "$ENV_FILE.old"; fi
  (
    umask 027
    {
      say '# Mango Server. After a change: systemctl restart mango-server'
      say '# Every setting: mango-server serve --help'
      say "MANGO_SERVER_PUBLIC_URL=$url"
      case $mode in
        https)
          say "# Where Let's Encrypt may write to about the certificate."
          say "MANGO_SERVER_ACME_EMAIL=$email"
          say "# A certificate of your own instead (PEM; the mango-server user must be able to read both)."
          say '#MANGO_SERVER_TLS_CERT='
          say '#MANGO_SERVER_TLS_KEY='
          ;;
        proxy)
          say 'MANGO_SERVER_BEHIND_PROXY=true'
          say 'MANGO_SERVER_LISTEN=127.0.0.1:8480'
          ;;
      esac
    } >"$ENV_FILE.new"
  )
  chgrp "$SERVICE_USER" "$ENV_FILE.new"
  mv -f "$ENV_FILE.new" "$ENV_FILE"
}

write_unit() {
  cat >"$UNIT.new" <<EOF
# Written by Mango Server's installer, again at every update. Changes of your own: systemctl edit mango-server
[Unit]
Description=Mango Server
Documentation=$REPO/tree/main/server
Wants=network-online.target
After=network-online.target

[Service]
User=$SERVICE_USER
Group=$SERVICE_USER
EnvironmentFile=$ENV_FILE
ExecStart=$BINARY serve --data-dir $DATA
Restart=on-failure
RestartSec=5
# It ends its Lore server and running work by itself; whatever is left after that is killed.
KillMode=mixed
TimeoutStopSec=40
StateDirectory=mango-server
StateDirectoryMode=0700
WorkingDirectory=$DATA
UMask=0077
LimitNOFILE=65536

# No root, and nothing of the system can be changed. Ports below 1024 are all it may do beyond an ordinary user.
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
# Not PrivateDevices: in some containers (Incus with mknod intercepted) its /dev/null is closed to everyone but root,
# and then neither ssh nor Lore starts.
DevicePolicy=closed
ProtectClock=yes
ProtectControlGroups=yes
ProtectHostname=yes
ProtectKernelLogs=yes
ProtectKernelModules=yes
ProtectKernelTunables=yes
ProtectProc=invisible
LockPersonality=yes
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallErrorNumber=EPERM

[Install]
WantedBy=multi-user.target
EOF
  chmod 644 "$UNIT.new"
  mv -f "$UNIT.new" "$UNIT"
}

# --- Looking before and after -------------------------------------------------------------------------------------------

port_is_free() {
  have ss || return 0
  systemctl is-active --quiet mango-server && return 0
  [ -z "$(ss -Hltn "sport = :$1" 2>/dev/null)" ]
}

look_ahead() {
  case $mode in
    https)
      port_is_free "$port" || die 'Something else on this server uses port 443 already. Let that web server pass the domain on to Mango Server and install with --behind-proxy.'
      # Not asked while it is still to be set up: a "no such name" would be remembered.
      [ -z "$domain" ] || getent ahosts "$domain" >/dev/null 2>&1 ||
        warn "$domain has no address in DNS yet. The certificate comes once it points to this server. This helps: sudo mango-server domain $domain"
      ;;
    *) port_is_free "$port" || die "Something else on this server uses port $port already." ;;
  esac
}

# Answers on the address people use, asked from here.
answers() {
  case $mode in
    # With its real certificate: that it came is part of what is checked (not for one of the owner's own, maybe from an authority of theirs).
    https)
      trusted=
      [ "$own_cert" = no ] || trusted=--insecure
      curl -fsS $trusted --max-time 5 --noproxy '*' --connect-to "::127.0.0.1:$port" -o /dev/null "$url/api/state" 2>/dev/null
      ;;
    *) curl -fsS --max-time 5 --noproxy '*' -o /dev/null "http://127.0.0.1:$port/api/state" 2>/dev/null ;;
  esac
}

start() {
  systemctl daemon-reload
  systemctl enable --quiet mango-server
  systemctl restart mango-server || true
  [ "$mode" != https ] || [ "$own_cert" = yes ] || say 'Starting, and getting the HTTPS certificate'
  tries=0
  limit=30
  [ "$mode" != https ] || limit=90
  while [ "$tries" -lt "$limit" ]; do
    sleep 1
    tries=$((tries + 1))
    if ! systemctl is-active --quiet mango-server; then
      # Between two tries of systemd's own it is not active for a moment.
      [ "$tries" -ge 8 ] || continue
      journalctl -u mango-server -n 15 --no-pager -o cat >&2 || true
      die 'Mango Server does not start. The lines above say why; journalctl -u mango-server has the rest.'
    fi
    if answers; then
      up=yes
      return
    fi
  done
}

firewall_hint() {
  [ "$mode" = https ] || return 0
  if have ufw && ufw status 2>/dev/null | grep -q '^Status: active'; then
    warn 'The firewall (ufw) is on. If it does not let port 443 in yet: ufw allow 443/tcp. For Lore also: ufw allow 41337'
  elif have firewall-cmd && firewall-cmd --state >/dev/null 2>&1; then
    warn 'The firewall (firewalld) is on. If it does not let port 443 in yet: firewall-cmd --permanent --add-port=443/tcp && firewall-cmd --reload. For Lore also --add-port=41337/tcp --add-port=41337/udp'
  fi
}

finish() {
  say ''
  if [ "$up" = yes ]; then
    say "Mango Server $version runs at $url"
  elif [ "$mode" = https ]; then
    warn "Mango Server $version runs, but $url has no certificate yet. The domain must point to this server and port 443 must be open to the internet. It keeps trying; journalctl -u mango-server says how it goes."
    why=$(journalctl -u mango-server -n 200 --no-pager -o cat 2>/dev/null | grep "^certificate for .* tried again" | tail -n 1) || true
    [ -z "$why" ] || say "Last answer: $why"
  else
    warn "Mango Server $version was started but does not answer yet: journalctl -u mango-server"
  fi
  firewall_hint
  if code=$("$BINARY" setup-code --data-dir "$DATA" 2>/dev/null); then
    say "Open $url and make your account with this setup code: $code"
    say '(To see it again: sudo mango-server setup-code)'
  fi
  [ "$mode" != proxy ] || say "Let your proxy pass $url on to http://127.0.0.1:$port, WebSockets included."
  say "Data: $DATA   Settings: $ENV_FILE   Log: journalctl -u mango-server"
}

uninstall() {
  if [ -f "$UNIT" ]; then
    systemctl disable --now --quiet mango-server || true
    rm -f "$UNIT"
    systemctl daemon-reload
    systemctl reset-failed mango-server 2>/dev/null || true
  fi
  rm -f "$BINARY"
  say 'Mango Server is gone from this computer. These stay, and installing it again goes on with them:'
  say "  $DATA      accounts, environments, boards, Lore's store, backups"
  say "  $SETTINGS      settings"
  say "To delete them for good: rm -r $DATA $SETTINGS && userdel $SERVICE_USER"
}

# In a function, so a download that broke off half way runs nothing.
main() {
  domain='' email='' mode='' version='' from='' listen='' up=no own_cert=no action=install
  while [ "$#" -gt 0 ]; do
    case $1 in
      --domain | --email | --version | --from)
        [ "$#" -ge 2 ] || die "$1 needs a value."
        case $1 in
          --domain) domain=$(printf '%s' "$2" | tr '[:upper:]' '[:lower:]') ;;
          --email) email=$2 ;;
          --version) version=${2#v} ;;
          --from) from=$2 ;;
        esac
        shift
        ;;
      --behind-proxy) mode=proxy ;;
      --local) mode=local ;;
      --uninstall) action=uninstall ;;
      --help | -h) usage && exit 0 ;;
      *) die "Unknown option $1. --help lists them." ;;
    esac
    shift
  done
  [ -z "$domain" ] || valid_domain "$domain" || die "$domain is not a domain name."
  [ -z "$email" ] || valid_email "$email" || die "$email is not an email address."
  [ -z "$version" ] || valid_version "$version" || die "$version is not a version."
  [ "$mode" != local ] || [ -z "$domain$email" ] || die '--local goes without a domain.'
  [ "$(id -u)" = 0 ] || die 'Run it as root: sudo sh install.sh'
  check_system
  if [ "$action" = uninstall ]; then
    uninstall
    return
  fi

  # Settings there already stay, unless new ones are given.
  keep=no
  if [ -f "$ENV_FILE" ] && [ -z "$domain$email$mode" ]; then
    keep=yes
    url=$(setting PUBLIC_URL)
    url=${url:-$LOCAL_URL}
    case $url in
      https://*) mode=https && domain=${url#https://} ;;
      *) mode=local ;;
    esac
    domain=${domain%%:*}
    listen=$(setting LISTEN)
    if [ -n "$(setting TLS_CERT)" ]; then own_cert=yes; fi
    ! grep -Eq '^MANGO_SERVER_BEHIND_PROXY=(true|1|yes|on)' "$ENV_FILE" || mode=proxy
  elif [ "$mode" = local ]; then
    url=$LOCAL_URL
  else
    [ -n "$domain" ] || can_ask || die 'Name the address people use with --domain mango.example.com (or --local to try it on this computer).'
    mode=${mode:-https}
    url=https://$domain
  fi

  port=${listen##*:}
  if [ -z "$port" ]; then
    [ "$mode" = https ] && port=443 || port=8480
  fi

  install_tools
  look_ahead
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  trap 'exit 1' HUP INT TERM
  get_program
  make_user
  place_program
  [ "$keep" = yes ] || [ -n "$domain" ] || [ "$mode" = local ] || set_up_domain
  [ "$keep" = yes ] || write_settings
  write_unit
  start
  finish
}

main "$@"
