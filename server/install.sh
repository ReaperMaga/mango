#!/bin/sh
# Installs or updates Mango Cloud on a Linux server with systemd (Debian, Ubuntu, Fedora and their like; x86_64 or arm64).
#
#   curl -fsSL https://github.com/ReaperMaga/mango/releases/latest/download/mango-cloud-install.sh -o install.sh
#   sudo sh install.sh
#
# Run it again to update: data and settings stay. `sudo sh install.sh --help` lists the options.
set -eu

REPO=https://github.com/ReaperMaga/mango
BINARY=/usr/local/bin/mango-cloud
UNIT=/etc/systemd/system/mango-cloud.service
SETTINGS=/etc/mango-cloud
ENV_FILE=$SETTINGS/env
DATA=/var/lib/mango-cloud
SERVICE_USER=mango-cloud
# Updates asked for in the dashboard: this script, run by a service of root's that waits for the server's note.
INSTALLER=/usr/local/lib/mango-cloud/install.sh
UPDATE_SERVICE=/etc/systemd/system/mango-cloud-update.service
UPDATE_PATH=/etc/systemd/system/mango-cloud-update.path
REPORTS=/var/lib/mango-cloud-update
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
Installs or updates Mango Cloud. Run it as root.

  --domain NAME       the address people use, e.g. mango.example.com. Left out, the setup asks for it and helps with its
                      DNS record: at Cloudflare it can add it for you
  --email ADDRESS     where Let's Encrypt may write to about the certificate
  --behind-proxy      a proxy on this server does HTTPS: listen on 127.0.0.1:8480 only
  --local             no domain and no HTTPS, for this computer only (http://localhost:8480)
  --version X.Y.Z     this release instead of the newest
  --from FOLDER       take the release's files from a folder instead of downloading them
  --update            only when there is a newer release, and back to this one if that does not answer. What the dashboard's
                      "Update now" runs
  --uninstall         take the program and its service away; data and settings stay
  --help

An update keeps the settings in /etc/mango-cloud/env. Giving --domain, --behind-proxy or --local again replaces them.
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

# With the program's own setup, which also gets the name to lead here (sudo mango-cloud domain does it again).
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
setting() { sed -n "s/^MANGO_CLOUD_$1=//p" "$ENV_FILE" | tail -n 1; }

# --- What this computer has ---------------------------------------------------------------------------------------------

check_system() {
  [ "$(uname -s)" = Linux ] || die 'Mango Cloud runs on Linux.'
  [ -d /run/systemd/system ] || die 'This installer needs systemd. Without it, run the program by hand or in a container (see server/README.md).'
  case $(uname -m) in
    x86_64 | amd64) arch=x86_64 ;;
    aarch64 | arm64) arch=aarch64 ;;
    *) die "There is no Mango Cloud for $(uname -m), only for x86_64 and arm64." ;;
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

# Leaves the checked program at $work/mango-cloud.
get_program() {
  if [ -z "$version" ]; then
    [ -z "$from" ] || die '--from needs --version.'
    newest_version
  fi
  file="mango-cloud_${version}_linux_${arch}.tar.gz"
  if [ -n "$from" ]; then
    if [ ! -f "$from/$file" ] || [ ! -f "$from/$file.sha256" ]; then
      die "$from has no $file with its .sha256."
    fi
    cp "$from/$file" "$work/$file"
    cp "$from/$file.sha256" "$work/$file.sha256"
  else
    say "Downloading Mango Cloud $version for $arch"
    fetch "$REPO/releases/download/v$version/$file" "$work/$file" || die "Release $version has no Mango Cloud for $arch, or GitHub can't be reached."
    fetch "$REPO/releases/download/v$version/$file.sha256" "$work/$file.sha256" || die 'Could not download the checksum.'
  fi
  want=$(cut -d ' ' -f 1 <"$work/$file.sha256")
  got=$(sha256sum "$work/$file" | cut -d ' ' -f 1)
  if [ "${#want}" -ne 64 ] || [ "$want" != "$got" ]; then
    die 'The download does not match its checksum. Nothing was changed.'
  fi
  tar -xzf "$work/$file" -C "$work" --no-same-owner mango-cloud install.sh
  chmod 755 "$work/mango-cloud"
  # /tmp may not allow running programs: it is tried where it will live.
}

place_program() {
  install -d -m 755 /usr/local/bin
  install -m 755 "$work/mango-cloud" "$BINARY.new"
  if have restorecon; then restorecon "$BINARY.new" || true; fi
  if [ "$("$BINARY.new" --version 2>&1)" != "mango-cloud $version" ]; then
    "$BINARY.new" --version >&2 || true
    rm -f "$BINARY.new"
    die 'The program does not run here: it needs glibc 2.35 or newer (Debian 12, Ubuntu 22.04, Fedora 36). Nothing was changed.'
  fi
  if [ -f "$BINARY" ] && [ -f "$DATA/mango-cloud.sqlite3" ]; then
    say 'Copying the database first'
    "$BINARY" backup --before-update --data-dir "$DATA" || { rm -f "$BINARY.new"; die 'Could not copy the database. Nothing was changed.'; }
  fi
  # In place in one step: a running server keeps the old file until it is restarted.
  mv -f "$BINARY.new" "$BINARY"
  # The one that came with this release. In one step too: an update may be running the old one.
  install -d -m 755 "${INSTALLER%/*}" "$REPORTS"
  install -m 755 "$work/install.sh" "$INSTALLER.new"
  mv -f "$INSTALLER.new" "$INSTALLER"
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
      say '# Mango Cloud. After a change: systemctl restart mango-cloud'
      say '# Every setting: mango-cloud serve --help'
      say "MANGO_CLOUD_PUBLIC_URL=$url"
      case $mode in
        https)
          say "# Where Let's Encrypt may write to about the certificate."
          say "MANGO_CLOUD_ACME_EMAIL=$email"
          say "# A certificate of your own instead (PEM; the mango-cloud user must be able to read both)."
          say '#MANGO_CLOUD_TLS_CERT='
          say '#MANGO_CLOUD_TLS_KEY='
          ;;
        proxy)
          say 'MANGO_CLOUD_BEHIND_PROXY=true'
          say 'MANGO_CLOUD_LISTEN=127.0.0.1:8480'
          ;;
      esac
    } >"$ENV_FILE.new"
  )
  chgrp "$SERVICE_USER" "$ENV_FILE.new"
  mv -f "$ENV_FILE.new" "$ENV_FILE"
}

write_units() {
  # Someone turned updates from the dashboard off here: they stay off.
  if [ -f "$UPDATE_PATH" ] && ! systemctl is-enabled --quiet mango-cloud-update.path; then updates=no; fi
  reports=
  [ "$updates" = no ] || reports="Environment=MANGO_CLOUD_UPDATER=$REPORTS"
  cat >"$UNIT.new" <<EOF
# Written by Mango Cloud's installer, again at every update. Changes of your own: systemctl edit mango-cloud
[Unit]
Description=Mango Cloud
Documentation=$REPO/tree/main/server
Wants=network-online.target
After=network-online.target

[Service]
User=$SERVICE_USER
Group=$SERVICE_USER
EnvironmentFile=$ENV_FILE
$reports
ExecStart=$BINARY serve --data-dir $DATA
Restart=on-failure
RestartSec=5
# It ends its Lore server and running work by itself; whatever is left after that is killed.
KillMode=mixed
TimeoutStopSec=40
StateDirectory=mango-cloud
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
  cat >"$UPDATE_SERVICE.new" <<EOF
# Written by Mango Cloud's installer, again at every update.
[Unit]
Description=Update of Mango Cloud
Documentation=$REPO/tree/main/server
Wants=network-online.target
After=network-online.target

[Service]
# As root, unlike Mango Cloud itself. It takes nothing from the server but the wish: which release, from where and how is
# decided in this script.
Type=oneshot
ExecStart=/bin/sh $INSTALLER --update
TimeoutStartSec=20min
TimeoutStopSec=5min
PrivateTmp=yes
ProtectHome=yes
EOF
  cat >"$UPDATE_PATH.new" <<EOF
# Written by Mango Cloud's installer, again at every update.
[Unit]
Description=Updates of Mango Cloud asked for in its dashboard

[Path]
PathChanged=$DATA/update-wanted

[Install]
WantedBy=multi-user.target
EOF
  for unit in "$UNIT" "$UPDATE_SERVICE" "$UPDATE_PATH"; do
    chmod 644 "$unit.new"
    mv -f "$unit.new" "$unit"
  done
}

# --- Looking before and after -------------------------------------------------------------------------------------------

port_is_free() {
  have ss || return 0
  systemctl is-active --quiet mango-cloud && return 0
  [ -z "$(ss -Hltn "sport = :$1" 2>/dev/null)" ]
}

look_ahead() {
  case $mode in
    https)
      port_is_free "$port" || die 'Something else on this server uses port 443 already. Let that web server pass the domain on to Mango Cloud and install with --behind-proxy.'
      # Not asked while it is still to be set up: a "no such name" would be remembered.
      [ -z "$domain" ] || getent ahosts "$domain" >/dev/null 2>&1 ||
        warn "$domain has no address in DNS yet. The certificate comes once it points to this server. This helps: sudo mango-cloud domain $domain"
      ;;
    *) port_is_free "$port" || die "Something else on this server uses port $port already." ;;
  esac
}

# What the server says about itself on the address people use, asked from here.
state_page() {
  case $mode in
    # With its real certificate: that it came is part of what is checked (not for one of the owner's own, maybe from an authority of theirs).
    https)
      trusted=
      [ "$own_cert" = no ] || trusted=--insecure
      curl -fsS $trusted --max-time 5 --noproxy '*' --connect-to "::127.0.0.1:$port" "$url/api/state" 2>/dev/null
      ;;
    *) curl -fsS --max-time 5 --noproxy '*' "http://127.0.0.1:$port/api/state" 2>/dev/null ;;
  esac
}

answers() { state_page >/dev/null; }

start() {
  systemctl daemon-reload
  systemctl enable --quiet mango-cloud
  if [ "$updates" = yes ]; then
    systemctl enable --quiet mango-cloud-update.path
    systemctl restart mango-cloud-update.path || warn 'Updates from the dashboard do not work: journalctl -u mango-cloud-update.path'
  fi
  systemctl restart mango-cloud || true
  [ "$mode" != https ] || [ "$own_cert" = yes ] || say 'Starting, and getting the HTTPS certificate'
  tries=0
  limit=30
  [ "$mode" != https ] || limit=90
  # By the clock: a server that takes a question and says nothing costs 5 seconds each time.
  limit=$(($(date +%s) + limit))
  while [ "$(date +%s)" -lt "$limit" ]; do
    sleep 1
    tries=$((tries + 1))
    if ! systemctl is-active --quiet mango-cloud; then
      # Between two tries of systemd's own it is not active for a moment.
      [ "$tries" -ge 8 ] || continue
      journalctl -u mango-cloud -n 15 --no-pager -o cat >&2 || true
      die 'Mango Cloud does not start. The lines above say why; journalctl -u mango-cloud has the rest.'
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
    say "Mango Cloud $version runs at $url"
  elif [ "$mode" = https ]; then
    warn "Mango Cloud $version runs, but $url has no certificate yet. The domain must point to this server and port 443 must be open to the internet. It keeps trying; journalctl -u mango-cloud says how it goes."
    why=$(journalctl -u mango-cloud -n 200 --no-pager -o cat 2>/dev/null | grep "^certificate for .* tried again" | tail -n 1) || true
    [ -z "$why" ] || say "Last answer: $why"
  else
    warn "Mango Cloud $version was started but does not answer yet: journalctl -u mango-cloud"
  fi
  firewall_hint
  if code=$("$BINARY" setup-code --data-dir "$DATA" 2>/dev/null); then
    say "Open $url and make your account with this setup code: $code"
    say '(To see it again: sudo mango-cloud setup-code)'
  fi
  [ "$mode" != proxy ] || say "Let your proxy pass $url on to http://127.0.0.1:$port, WebSockets included."
  say "Data: $DATA   Settings: $ENV_FILE   Log: journalctl -u mango-cloud"
}

# --- Updating by itself ---------------------------------------------------------------------------------------------------

# For the dashboard. Everything in it is this script's own or a checked version.
report() {
  install -d -m 755 "$REPORTS"
  printf '{"state":"%s","from":"%s","to":"%s","reason":"%s","at":%s000}\n' "$1" "$old" "$new" "${2:-}" "$(date +%s)" >"$REPORTS/status.json.new"
  chmod 644 "$REPORTS/status.json.new"
  mv -f "$REPORTS/status.json.new" "$REPORTS/status.json"
}

# Whether $1 is a newer version than $2.
is_newer() {
  # A prerelease is older than the release it leads to, which sort sees the other way round.
  case $2 in "$1"-*) return 0 ;; esac
  [ "$1" != "$2" ] && [ "$(printf '%s\n' "$1" "$2" | sort -V | tail -n 1)" = "$1" ]
}

# Whether version $1 runs now. One that people could not reach before either (no certificate yet, say) only has to stay up.
works() {
  steady=0
  limit=$(($(date +%s) + 30))
  while [ "$(date +%s)" -lt "$limit" ]; do
    sleep 1
    if [ "$was_up" = yes ]; then
      case $(state_page) in *"\"version\":\"$1\""*) return 0 ;; esac
    elif systemctl is-active --quiet mango-cloud; then
      steady=$((steady + 1))
      [ "$steady" -lt 10 ] || return 0
    else
      steady=0
    fi
  done
  return 1
}

put_back() {
  say "Going back to Mango Cloud $old"
  systemctl stop mango-cloud || true
  for file in "$BINARY" "$INSTALLER" "$UNIT" "$UPDATE_SERVICE" "$UPDATE_PATH"; do
    cp -p "$work/before/${file##*/}" "$file.new"
    mv -f "$file.new" "$file"
  done
  systemctl daemon-reload
  # The newer version may have changed the database.
  "$BINARY" go-back --data-dir "$DATA" || warn 'The database could not be put back.'
  systemctl reset-failed mango-cloud 2>/dev/null || true
  systemctl start mango-cloud || true
  if works "$old"; then
    say "Mango Cloud $old runs again"
  else
    warn "Mango Cloud $old does not answer: journalctl -u mango-cloud"
  fi
}

# However the update ends, a stop half way too: the new version runs, or the one from before.
update_ended() {
  code=$?
  trap - EXIT
  trap '' HUP INT TERM
  set +e
  if [ "$settled" = no ]; then
    if [ "$placing" = yes ]; then
      if cmp -s "$work/before/mango-cloud" "$BINARY"; then why=other; else put_back; fi
    fi
    report failed "$why"
  fi
  rm -rf "$work"
  exit "$code"
}

update() {
  if [ "$keep" = no ] || [ ! -x "$BINARY" ]; then die 'There is no Mango Cloud here to update.'; fi
  old=$("$BINARY" --version) && old=${old#mango-cloud }
  valid_version "$old" || die 'The version that runs now is not known.'
  new='' why=download settled=no placing=no was_up=no
  trap update_ended EXIT
  report running
  newest_version
  if ! is_newer "$version" "$old"; then
    settled=yes
    new=$old
    report 'done'
    say "Mango Cloud $old is the newest already."
    return
  fi
  new=$version
  report running
  get_program
  mkdir "$work/before"
  cp -p "$BINARY" "$INSTALLER" "$UNIT" "$UPDATE_SERVICE" "$UPDATE_PATH" "$work/before/"
  if answers; then was_up=yes; fi
  why=start
  placing=yes
  # The new release's own installer: it knows what that version needs.
  sh "$work/install.sh" --version "$new" --from "$work" || die "Mango Cloud $new could not be installed."
  works "$new" || die "Mango Cloud $new does not answer."
  settled=yes
  report 'done'
  say "Updated Mango Cloud from $old to $new"
}

uninstall() {
  if [ -f "$UPDATE_PATH" ]; then
    systemctl disable --now --quiet mango-cloud-update.path || true
    rm -f "$UPDATE_PATH" "$UPDATE_SERVICE"
  fi
  rm -rf "${INSTALLER%/*}" "$REPORTS"
  if [ -f "$UNIT" ]; then
    systemctl disable --now --quiet mango-cloud || true
    rm -f "$UNIT"
    systemctl daemon-reload
    systemctl reset-failed mango-cloud 2>/dev/null || true
  fi
  rm -f "$BINARY"
  say 'Mango Cloud is gone from this computer. These stay, and installing it again goes on with them:'
  say "  $DATA      accounts, environments, boards, Lore's store, backups"
  say "  $SETTINGS      settings"
  say "To delete them for good: rm -r $DATA $SETTINGS && userdel $SERVICE_USER"
}

# In a function, so a download that broke off half way runs nothing.
main() {
  domain='' email='' mode='' version='' from='' listen='' up=no own_cert=no updates=yes action=install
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
      --update) action=update ;;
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
  [ "$action" != update ] || [ -z "$domain$email$mode$version$from" ] || die '--update goes alone: it keeps the settings and takes the newest release.'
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
    ! grep -Eq '^MANGO_CLOUD_BEHIND_PROXY=(true|1|yes|on)' "$ENV_FILE" || mode=proxy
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
  if [ "$action" = update ]; then
    update
    return
  fi
  get_program
  make_user
  place_program
  [ "$keep" = yes ] || [ -n "$domain" ] || [ "$mode" = local ] || set_up_domain
  [ "$keep" = yes ] || write_settings
  write_units
  start
  finish
}

main "$@"
