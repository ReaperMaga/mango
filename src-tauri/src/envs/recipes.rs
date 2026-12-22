//! One-click components for an instance and their install/update scripts.
//!
//! Every script is a constant here; the webview only names component ids. The
//! only values interpolated into a script are validated ones (instance name,
//! Tailscale tags), and they go through `ssh::quote`. All scripts are
//! idempotent, so "install" doubles as "update". Debian/Ubuntu (apt) only.
//!
//! An install runs as one terminal session: `ssh -tt master sh -c MASTER …`,
//! where the master-side script (POSIX sh) prepares what only the master can
//! (the `/dev/net/tun` device, the Tailscale auth key) and then runs
//! `incus exec T -t -- bash -c SCRIPT` with the instance-side script below.
//!
//! A joined environment (`EnvHost::direct`) has no master: the instance-side
//! script runs through `sudo -n` there (`ssh::in_instance`), with no master-side
//! preparation (no `/dev/net/tun` device, no auth key file).
//!
//! The desktop is a contract with `remote.rs`: `mango-vnc.service` (Xvnc :1 on
//! 127.0.0.1:5901, no VNC password, XFCE session) and `mango-novnc.service`
//! (websockify serving /usr/share/novnc on 127.0.0.1:6080 -> 5901).
//!
//! Docker in an Incus container needs nesting: before installing it, the master turns on
//! `security.nesting` and the mknod/setxattr syscall interception for a container that lacks
//! them and restarts it once (`MASTER_INSTALL`; a new container gets them at launch, see
//! `incus::create_plan`). A VM needs nothing. A joined environment has no master to ask, so the
//! script says what the server's owner has to change when Docker does not start.
//!
//! Chromium is for the agents, not for people: Playwright's headless Chromium in
//! `/opt/mango/ms-playwright` (installed by the Playwright that `@playwright/mcp` brings, so the
//! two always match) and `/usr/local/bin/mango-chromium-mcp`, which starts that MCP server. It is
//! registered as `chromium` in the agent user's Claude Code, Codex and OpenCode configs, so every chat in
//! the environment can open pages, read them and take screenshots without anyone watching. The
//! Claude Code, Codex and OpenCode recipes register it too, for when they come after it.
//!
//! Node.js and Java take a version the user picks (`install_plan`'s `versions`, checked by
//! `valid_node_version` / `valid_java_version` and handed over quoted as `MANGO_NODE_VERSION` /
//! `MANGO_JAVA_VERSION`); without one they install the current LTS, or keep what is there on an
//! update. Node.js is the official build from nodejs.org (checked against its SHASUMS256.txt) in
//! /usr/local, replacing an earlier NodeSource package unless something still runs on it. Java is
//! SDKMAN for the agent user, with its current JDK on every login shell's PATH
//! (`/etc/profile.d/mango-java.sh`). `env_versions` lists what can be picked, read on this computer
//! from nodejs.org's index and SDKMAN's API (Linux x64 builds).
//!
//! The GitLab CLI (`glab`) has no apt repository: it is one pinned release's .deb (amd64 or
//! arm64), checked against the SHA-256 that release's checksums.txt lists, hard-coded in `GLAB`.
//! To move to a newer glab, change `glab_v` and both sums together.
//!
//! Lore (Epic Games' version control) is the same idea: one pinned release from GitHub, whose
//! tarballs come without published checksums, so the SHA-256 of each (x86_64 and aarch64, `lore`
//! and `loreserver`) is hard-coded in `LORE_COMMON` from the downloads themselves. To move to a
//! newer Lore, change `LORE_V` and all four sums together. `lore` is the CLI in /usr/local/bin.
//! `lore-server` runs `loreserver` as the `lore` system user under systemd (`lore.service`), with
//! its store in /var/lib/lore. Its settings are `/etc/lore/config/mango.toml` (`LORE_ENV=mango`),
//! which Mango rewrites on every update; `local.toml` next to it loads after that and is the
//! owner's, written once and never touched again (sign-in through an identity provider goes there).
//! The server has no sign-in of its own: whoever reaches port 41337 (QUIC over UDP for the CLI,
//! gRPC over TCP) can read and write. Out of the box only this server's instances reach it; the
//! `lore` module publishes it outside on request. Without a certificate it makes a self-signed one
//! at every start; clients do not pin it, so a restart does not lock them out.

use std::collections::BTreeMap;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use super::{
    hosts, ssh, valid_instance, valid_java_version, valid_master_path, valid_node_version, valid_tag, valid_unity_changeset,
    valid_unity_module, valid_unity_version, EnvHost, UNITY_MODULES,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvComponent {
    /// "base" | "claude" | "codex" | "opencode" | "gh" | "glab" | "lore" | "lore-server" | "node" | "java" | "chromium" | "desktop"
    /// | "gpu-desktop" | "unity" | "docker" | "tailscale"
    pub id: String,
    pub name: String,
    pub description: String,
    pub installed: bool,
    pub version: Option<String>,
    /// Components this one needs first (installed along with it).
    pub requires: Vec<String>,
    /// A version can be picked for it (`env_versions` lists them).
    pub versioned: bool,
    /// For a component that is a service (the Lore server): whether it runs. `None` for the others.
    pub running: Option<bool>,
    /// Unity's installed Editor versions (`6000.0.23f1`), newest first; empty for the others.
    pub editors: Vec<String>,
    /// The sign-ins of a tool that has its own (GitHub CLI, GitLab CLI, Tailscale): empty when it is signed in
    /// nowhere, `None` for the others and while it is not installed. The agents' come from `env_agent_auth`.
    pub sign_ins: Option<Vec<EnvSignIn>>,
}

/// One sign-in of a tool inside an environment, as its own files or daemon say (no network, never a token).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvSignIn {
    /// The GitHub or GitLab server; `None` for Tailscale.
    pub host: Option<String>,
    /// The user name there, or the tailnet address; `None` when it does not say.
    pub account: Option<String>,
}

pub(crate) struct Recipe {
    pub id: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    pub requires: &'static [&'static str],
    script: &'static str,
    /// The script variable that carries a picked version, for components that take one.
    version_var: Option<&'static str>,
}

/// In install order: a recipe only requires recipes listed before it.
pub(crate) const RECIPES: &[Recipe] = &[
    Recipe {
        id: "base",
        name: "Base system",
        description: "The agent user with passwordless sudo, git, curl, build tools and a work folder.",
        requires: &[],
        script: BASE,
        version_var: None,
    },
    Recipe {
        id: "node",
        name: "Node.js",
        description: "Node.js and npm, official builds from nodejs.org: the current LTS, or the version you pick.",
        requires: &["base"],
        script: NODE,
        version_var: Some("MANGO_NODE_VERSION"),
    },
    Recipe {
        id: "java",
        name: "Java",
        description: "A JDK through SDKMAN, for the agent user: the current Temurin LTS, or any vendor and version you pick.",
        requires: &["base"],
        script: JAVA,
        version_var: Some("MANGO_JAVA_VERSION"),
    },
    Recipe {
        id: "gh",
        name: "GitHub CLI",
        description: "gh, from GitHub's apt repository.",
        requires: &["base"],
        script: GH,
        version_var: None,
    },
    Recipe {
        id: "glab",
        name: "GitLab CLI",
        description: "glab, GitLab's own release package (checked against its SHA-256): merge requests, issues and git sign-in on gitlab.com and your own GitLab servers.",
        requires: &["base"],
        script: GLAB,
        version_var: None,
    },
    Recipe {
        id: "lore",
        name: "Lore CLI",
        description: "lore, Epic Games' version control (a pinned release, checked against its SHA-256): for Lore projects in this environment.",
        requires: &["base"],
        script: LORE,
        version_var: None,
    },
    Recipe {
        id: "lore-server",
        name: "Lore server",
        description: "A Lore server (loreserver) running as a service, its data in /var/lib/lore. Only this server's environments reach it unless you publish it; once published, its page can require sign-in.",
        requires: &["base"],
        script: LORE_SERVER,
        version_var: None,
    },
    Recipe {
        id: "claude",
        name: "Claude Code",
        description: "Anthropic's coding agent, installed for the agent user.",
        requires: &["base"],
        script: CLAUDE,
        version_var: None,
    },
    Recipe {
        id: "codex",
        name: "Codex",
        description: "OpenAI's coding agent, installed for the agent user.",
        requires: &["base"],
        script: CODEX,
        version_var: None,
    },
    Recipe {
        id: "opencode",
        name: "OpenCode",
        description: "OpenCode's coding agent, installed for the agent user.",
        requires: &["base"],
        script: OPENCODE,
        version_var: None,
    },
    Recipe {
        id: "chromium",
        name: "Chromium for agents",
        description: "A headless Chromium the agents drive through Playwright's MCP server: they open pages, read them and take screenshots.",
        requires: &["base", "node"],
        script: CHROMIUM,
        version_var: None,
    },
    Recipe {
        id: "desktop",
        name: "Desktop",
        description: "An XFCE desktop you can open from Mango (VNC and noVNC, reachable only through Mango). Claude Code gets a Screenshot tool that shows the picture in the chat.",
        requires: &["base"],
        script: DESKTOP,
        version_var: None,
    },
    Recipe {
        id: "gpu-desktop",
        name: "GPU desktop",
        description: "The machine's own screen, drawn by its NVIDIA GPU, to open from Mango (x11vnc and noVNC, reachable only through Mango). Single machines with Ubuntu Desktop 22.04 or 24.04 and a working NVIDIA driver: GDM logs the agent user in on X11. Without a monitor it needs an HDMI or DisplayPort dummy plug. Claude Code gets a Screenshot tool that shows the picture in the chat. Takes the Desktop's place.",
        requires: &["base"],
        script: GPU_DESKTOP,
        version_var: None,
    },
    Recipe {
        id: "unity",
        name: "Unity",
        description: "Unity Hub and Unity's command line from Unity's apt repository, and the Editor version and modules you pick, installed for the agent user. Single machines only. Sign in to Unity and pick a license in the Hub, over the desktop.",
        requires: &["base"],
        script: UNITY,
        version_var: None,
    },
    Recipe {
        id: "docker",
        name: "Docker",
        description: "Docker Engine with Compose and Buildx, from Docker's apt repository; the agent user can run it. A container gets nesting turned on first, which restarts it once.",
        requires: &["base"],
        script: DOCKER,
        version_var: None,
    },
    Recipe {
        id: "tailscale",
        name: "Tailscale",
        description: "Joins the environment to your tailnet, with Tailscale SSH.",
        requires: &["base"],
        script: TAILSCALE,
        version_var: None,
    },
];

/* ---------- instance-side scripts (bash, run as root) ---------- */

/// `say`, `fail`, `put` and `need_systemd`: what every root-side bash script here builds on, in an
/// instance (before `HEADER`) and on a machine over SSH (`lore_machines`).
pub(crate) const BASICS: &str = r##"say() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31mMango: %s\033[0m\n' "$*" >&2; exit 1; }
# put PATH MODE < content: write when different; succeeds only when the file changed.
# (Called as `put ... && changed=1`, where errexit is off: failures go through fail.)
put() {
  local tmp; tmp=$(mktemp) || fail "could not create a temporary file."
  cat > "$tmp" || fail "could not write a temporary file."
  if [ -f "$1" ] && cmp -s "$tmp" "$1"; then rm -f "$tmp"; return 1; fi
  install -m "$2" "$tmp" "$1" || { rm -f "$tmp"; fail "could not write $1."; }
  rm -f "$tmp"
}
need_systemd() { [ -d /run/systemd/system ] || fail "$1 needs systemd, which is not running here."; }
"##;

const HEADER: &str = r##"export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a LANG=C.UTF-8
trap 'rm -f /run/mango-tailscale-authkey' EXIT
trap 'printf "\n\033[1;31mMango: the step above failed. Running the install again is safe.\033[0m\n" >&2' ERR
[ "$(id -u)" = 0 ] || fail "the install script has to run as root."
command -v apt-get >/dev/null 2>&1 || fail "this environment has no apt-get. Mango's components install on Debian and Ubuntu images only."
apt_get() { apt-get -y -q -o DPkg::Lock::Timeout=300 "$@"; }
APT_FRESH=
apt_update() {
  [ -z "$APT_FRESH" ] || return 0
  local i
  for i in 1 2 3 4 5; do
    if apt_get update; then APT_FRESH=1; return 0; fi
    echo "apt-get update failed (another apt run may hold the lock). Retrying in 10 s..."
    sleep 10
  done
  fail "apt-get update kept failing. Check the network inside the environment."
}
apt_install() { apt_update; apt_get install --no-install-recommends "$@"; }
as_agent() {
  id -u agent >/dev/null 2>&1 || fail "the agent user is missing. Install the base component first."
  runuser -u agent -- env HOME=/home/agent USER=agent LOGNAME=agent SHELL=/bin/bash bash -lc "set -o pipefail; cd ~; $1"
}
# Tell the agent, in a CLI's global instructions file ($1), how to show a picture in Mango's chat. Once.
picture_note() {
  grep -qs 'mango-pictures' "$1" && return 0
  local dir; dir=$(dirname "$1")
  [ -d "$dir" ] || install -d -o agent -g "$(id -gn agent)" -m 0700 "$dir"
  cat >> "$1" <<'EOF'

<!-- mango-pictures: added by Mango -->
## Showing pictures
When the user asks to see a screenshot or picture, save it as a file outside the project (for example under /tmp) and put it in your reply as markdown with its absolute path: `![what it shows](/tmp/shot.png)`. Mango shows the picture in the chat.
EOF
  chown agent:"$(id -gn agent)" "$1"
}
# Register the Chromium MCP server (when it is installed) with the agent user's Claude Code, Codex and OpenCode.
register_chromium() {
  [ -x /usr/local/bin/mango-chromium-mcp ] || return 0
  if as_agent 'command -v claude' >/dev/null 2>&1; then
    as_agent 'claude mcp remove --scope user chromium >/dev/null 2>&1; claude mcp add --scope user chromium -- /usr/local/bin/mango-chromium-mcp' \
      || fail "could not add the Chromium MCP server to Claude Code."
    picture_note /home/agent/.claude/CLAUDE.md
    echo "Claude Code has the chromium MCP server."
  fi
  if as_agent 'command -v codex' >/dev/null 2>&1; then
    local cfg=/home/agent/.codex/config.toml
    if ! grep -qs '^\[mcp_servers\.chromium\]' "$cfg"; then
      [ -d /home/agent/.codex ] || install -d -o agent -g "$(id -gn agent)" -m 0700 /home/agent/.codex
      printf '\n# Added by Mango: a headless Chromium for the agent (pages, screenshots).\n[mcp_servers.chromium]\ncommand = "/usr/local/bin/mango-chromium-mcp"\nstartup_timeout_sec = 30\n' >> "$cfg"
      chown agent:"$(id -gn agent)" "$cfg"
    fi
    picture_note /home/agent/.codex/AGENTS.md
    echo "Codex has the chromium MCP server."
  fi
  if as_agent 'command -v opencode' >/dev/null 2>&1; then
    register_opencode_chromium
    picture_note /home/agent/.config/opencode/AGENTS.md
  fi
}
# OpenCode's global config: v1 lists servers under `mcp`, v2 under `mcp.servers`. A file that is not plain JSON
# (opencode.jsonc, with comments) is left to OpenCode v2's own `mcp add`; nothing else is rewritten or replaced.
register_opencode_chromium() {
  local dir=/home/agent/.config/opencode v jpath
  local cfg=$dir/opencode.json grp; grp=$(id -gn agent)
  v=$(as_agent 'opencode --version' 2>/dev/null | head -n 1 | tr -d '\r')
  case "$v" in 0.*|1.*) jpath='["mcp","chromium"]' ;; *) jpath='["mcp","servers","chromium"]' ;; esac
  if [ -f "$dir/opencode.jsonc" ] && [ ! -f "$cfg" ]; then
    case "$v" in
      0.*|1.*) echo "OpenCode: $dir/opencode.jsonc has comments Mango does not rewrite; add the chromium MCP server (/usr/local/bin/mango-chromium-mcp) to it yourself."; return 0 ;;
    esac
    as_agent 'opencode mcp add --global chromium -- /usr/local/bin/mango-chromium-mcp; opencode service stop >/dev/null 2>&1; true' \
      || fail "could not add the Chromium MCP server to OpenCode."
    echo "OpenCode has the chromium MCP server."
    return 0
  fi
  [ -d "$dir" ] || install -d -o agent -g "$grp" -m 0755 "$dir"
  [ -s "$cfg" ] || { echo '{}' > "$cfg"; chown agent:"$grp" "$cfg"; }
  if jq -e --argjson p "$jpath" 'getpath($p) != null' "$cfg" >/dev/null 2>&1; then
    echo "OpenCode has the chromium MCP server."
    return 0
  fi
  local tmp; tmp=$(mktemp) || fail "could not create a temporary file."
  if jq --argjson p "$jpath" 'setpath($p; {type: "local", command: ["/usr/local/bin/mango-chromium-mcp"]})' "$cfg" > "$tmp" 2>/dev/null && [ -s "$tmp" ]; then
    cat "$tmp" > "$cfg"
    echo "OpenCode has the chromium MCP server."
  else
    echo "OpenCode: $cfg is not plain JSON, so Mango left it alone. Add the chromium MCP server (/usr/local/bin/mango-chromium-mcp) to it yourself."
  fi
  rm -f "$tmp"
}
"##;

/// The screenshot plugin for Claude Code (`claude-plugins/screenshot` in this repository, also a
/// marketplace of its own there): a Screenshot tool that captures the machine's X display, and the
/// pictures drawn on their tool call's row. Installed with a desktop, as a marketplace folder
/// Claude Code reads in place, so an install that brings a newer Mango's files updates it. Its
/// capture script is on PATH too (`mango-screenshot`). Line endings are stripped of `\r`, as a
/// Windows checkout hands `include_str!` CRLF.
const SCREENSHOT: &str = concat!(
    r##"# The capture tools and the plugin's files. Only with a desktop: there is no screen without one.
SHOT_DIR=/usr/local/share/mango/claude-plugins
install_screenshot() {
  say "Screenshots for agents: xwd, Pillow and the screenshot plugin for Claude Code"
  local gnome=
  [ -x /usr/bin/gnome-shell ] && gnome=gnome-screenshot
  apt_install x11-apps x11-utils python3 python3-pil $gnome
  install -d -m 0755 /usr/local/share/mango "$SHOT_DIR" "$SHOT_DIR/.claude-plugin" "$SHOT_DIR/screenshot" \
    "$SHOT_DIR/screenshot/.claude-plugin" "$SHOT_DIR/screenshot/hooks" "$SHOT_DIR/screenshot/bin"
  tr -d '\r' <<'MANGO_PLUGIN_EOF' | put "$SHOT_DIR/.claude-plugin/marketplace.json" 0644 || true
{
  "name": "mango",
  "owner": { "name": "Mango" },
  "description": "Claude Code plugins Mango installs in remote environments.",
  "plugins": [{ "name": "screenshot", "source": "./screenshot" }]
}
MANGO_PLUGIN_EOF
  tr -d '\r' <<'MANGO_PLUGIN_EOF' | put "$SHOT_DIR/screenshot/.claude-plugin/plugin.json" 0644 || true
"##,
    include_str!("../../../claude-plugins/screenshot/.claude-plugin/plugin.json"),
    r##"MANGO_PLUGIN_EOF
  tr -d '\r' <<'MANGO_PLUGIN_EOF' | put "$SHOT_DIR/screenshot/hooks/hooks.json" 0644 || true
"##,
    include_str!("../../../claude-plugins/screenshot/hooks/hooks.json"),
    r##"MANGO_PLUGIN_EOF
  tr -d '\r' <<'MANGO_PLUGIN_EOF' | put "$SHOT_DIR/screenshot/hooks/register.tsx" 0644 || true
"##,
    include_str!("../../../claude-plugins/screenshot/hooks/register.tsx"),
    r##"MANGO_PLUGIN_EOF
  tr -d '\r' <<'MANGO_PLUGIN_EOF' | put "$SHOT_DIR/screenshot/bin/mango-screenshot" 0755 || true
"##,
    include_str!("../../../claude-plugins/screenshot/bin/mango-screenshot"),
    r##"MANGO_PLUGIN_EOF
  ln -sfn "$SHOT_DIR/screenshot/bin/mango-screenshot" /usr/local/bin/mango-screenshot
  register_screenshot
}
# Add the plugin (when its files are here) to the agent user's Claude Code, on for every session.
register_screenshot() {
  [ -f "$SHOT_DIR/.claude-plugin/marketplace.json" ] || return 0
  as_agent 'command -v claude' >/dev/null 2>&1 || return 0
  as_agent 'claude plugin marketplace add /usr/local/share/mango/claude-plugins && claude plugin install screenshot@mango --scope user' \
    || fail "could not add the screenshot plugin to Claude Code."
  echo "Claude Code has the screenshot plugin: ask it for a screenshot, and the picture shows in the chat."
}
"##
);

const BASE: &str = r##"say "Base system: the agent user, git, curl and build tools"
apt_install sudo git curl ca-certificates gnupg build-essential unzip xz-utils jq socat locales less procps openssh-client tar
if ! grep -qs '^en_US.UTF-8 UTF-8' /etc/locale.gen; then
  if grep -qs '^# *en_US.UTF-8 UTF-8' /etc/locale.gen; then
    sed -i 's/^# *en_US.UTF-8 UTF-8/en_US.UTF-8 UTF-8/' /etc/locale.gen
  else
    echo 'en_US.UTF-8 UTF-8' >> /etc/locale.gen
  fi
fi
locale -a 2>/dev/null | grep -qiE '^en_US\.utf-?8$' || locale-gen en_US.UTF-8
update-locale LANG=en_US.UTF-8 >/dev/null 2>&1 || true
if ! id -u agent >/dev/null 2>&1; then
  useradd --create-home --home-dir /home/agent --shell /bin/bash agent
  echo "Created the user agent."
fi
grp=$(id -gn agent)
[ -d /home/agent ] || install -d -o agent -g "$grp" -m 0750 /home/agent
install -d -o agent -g "$grp" -m 0755 /home/agent/.local /home/agent/.local/bin /home/agent/work
echo 'agent ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/90-mango-agent
chmod 0440 /etc/sudoers.d/90-mango-agent
cat > /etc/profile.d/mango-path.sh <<'EOF'
# Added by Mango: per-user tools (Claude Code, Codex, OpenCode) live in ~/.local/bin.
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) PATH="$HOME/.local/bin:$PATH" ;; esac
export PATH
EOF
echo "The agent user works in /home/agent/work."
"##;

const NODE: &str = r##"say "Node.js (official build from nodejs.org)"
case "$(uname -m)" in
  x86_64|amd64) node_arch=x64 ;;
  aarch64|arm64) node_arch=arm64 ;;
  *) fail "nodejs.org has no Linux build of Node.js for $(uname -m)." ;;
esac
node_want=${MANGO_NODE_VERSION:-}
node_had=
[ -x /usr/local/bin/node ] && node_had=$(/usr/local/bin/node --version 2>/dev/null || true)
# An update without a picked version keeps the release line that is installed (the newest of its major).
if [ -z "$node_want" ] && [ -n "$node_had" ]; then node_want=${node_had#v}; node_want=${node_want%%.*}; fi
node_tmp=$(mktemp -d)
curl -fsSL https://nodejs.org/dist/index.json -o "$node_tmp/index.json"
if [ -z "$node_want" ]; then
  node_v=$(jq -r --arg a "linux-$node_arch" '[.[] | select(.lts != false and (.version | test("-") | not) and (.files | any(. == $a)))][0].version // empty' "$node_tmp/index.json")
  [ -n "$node_v" ] || fail "could not find the current Node.js LTS in nodejs.org's index."
else
  node_v=$(jq -r --arg w "v$node_want" --arg a "linux-$node_arch" '[.[] | select((.version == $w or (.version | startswith($w + "."))) and (.version | test("-") | not) and (.files | any(. == $a)))][0].version // empty' "$node_tmp/index.json")
  [ -n "$node_v" ] || fail "nodejs.org has no Linux $node_arch build of Node.js $node_want."
fi
if [ "$node_had" = "$node_v" ]; then
  echo "Node.js $node_v is installed and up to date."
else
  node_file="node-$node_v-linux-$node_arch.tar.xz"
  echo "Downloading $node_file"
  curl -fsSL "https://nodejs.org/dist/$node_v/$node_file" -o "$node_tmp/$node_file"
  curl -fsSL "https://nodejs.org/dist/$node_v/SHASUMS256.txt" -o "$node_tmp/SHASUMS256.txt"
  grep "  $node_file\$" "$node_tmp/SHASUMS256.txt" > "$node_tmp/sum" || fail "nodejs.org lists no checksum for $node_file."
  (cd "$node_tmp" && sha256sum -c --quiet sum) || fail "$node_file does not match nodejs.org's checksum. Nothing was changed."
  # npm and corepack come with Node.js: replace them whole rather than unpack over an older copy.
  rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack
  tar -xJf "$node_tmp/$node_file" -C /usr/local --strip-components=1 --no-same-owner
  hash -r
fi
rm -rf "$node_tmp"
# Mango used NodeSource's package before: remove it, unless Chromium for agents still runs on it
# or another package needs it (dpkg refuses then).
if dpkg-query -W -f='${Version}' nodejs 2>/dev/null | grep -q nodesource; then
  if grep -qs '/usr/bin/node' /usr/local/bin/mango-chromium-mcp; then
    echo "Kept the earlier Node.js package from NodeSource: Chromium for agents runs on it. Updating Chromium for agents moves it to this Node.js."
  elif dpkg --purge nodejs; then
    rm -f /etc/apt/sources.list.d/nodesource.list /etc/apt/sources.list.d/nodesource.sources /etc/apt/keyrings/nodesource.gpg /usr/share/keyrings/nodesource.gpg
    echo "Removed the earlier Node.js package from NodeSource."
  else
    echo "Kept the earlier Node.js package from NodeSource: other packages need it. /usr/local/bin/node comes first on the PATH."
  fi
fi
echo "Node.js $(/usr/local/bin/node --version), npm $(/usr/local/bin/npm --version)"
"##;

const JAVA: &str = r##"say "Java (SDKMAN, for the agent user)"
apt_install zip unzip curl ca-certificates
sdk_init='source ~/.sdkman/bin/sdkman-init.sh'
if [ -s /home/agent/.sdkman/bin/sdkman-init.sh ]; then
  as_agent "$sdk_init && sdk selfupdate" || echo "SDKMAN could not update itself; carrying on with this copy."
else
  as_agent 'curl -fsSL "https://get.sdkman.io?ci=true&rcupdate=true" | bash'
  [ -s /home/agent/.sdkman/bin/sdkman-init.sh ] || fail "SDKMAN did not install into /home/agent/.sdkman."
fi
# Never stop to ask (yes to "make it the default?"), and let Mango's Update be what updates SDKMAN.
sdk_cfg=/home/agent/.sdkman/etc/config
touch "$sdk_cfg"
for kv in sdkman_auto_answer=true sdkman_selfupdate_feature=false; do
  if grep -q "^${kv%%=*}=" "$sdk_cfg"; then sed -i "s/^${kv%%=*}=.*/$kv/" "$sdk_cfg"; else echo "$kv" >> "$sdk_cfg"; fi
done
chown agent:"$(id -gn agent)" "$sdk_cfg"
java_dir=/home/agent/.sdkman/candidates/java
java_had=$(readlink "$java_dir/current" 2>/dev/null || true)
java_had=${java_had%/}
java_had=${java_had##*/}
java_want=${MANGO_JAVA_VERSION:-}
if [ -n "$java_want" ]; then
  java_q=$(printf %q "$java_want")
  if [ -d "$java_dir/$java_want" ]; then
    echo "Java $java_want is installed already."
  else
    as_agent "$sdk_init && sdk install java $java_q"
  fi
  [ -d "$java_dir/$java_want" ] || fail "SDKMAN did not install Java $java_want (see above). Pick another version, or try again."
  as_agent "$sdk_init && sdk default java $java_q"
elif [ -n "$java_had" ]; then
  echo "Keeping Java $java_had. Pick a version in Mango to install another one or switch to it."
else
  echo "Installing SDKMAN's default Java (the current Temurin LTS)."
  as_agent "$sdk_init && sdk install java"
fi
put /etc/profile.d/mango-java.sh 0644 <<'EOF' || true
# Added by Mango: SDKMAN's current Java for every login shell (the sdk command itself comes with ~/.bashrc).
if [ -d "$HOME/.sdkman/candidates/java/current" ]; then
  JAVA_HOME="$HOME/.sdkman/candidates/java/current"
  case ":$PATH:" in *":$JAVA_HOME/bin:"*) ;; *) PATH="$JAVA_HOME/bin:$PATH" ;; esac
  export JAVA_HOME PATH
fi
EOF
as_agent 'java -version 2>&1 | head -n 1'
"##;

const GH: &str = r##"say "GitHub CLI (from GitHub's apt repository)"
install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /tmp/mango-gh.gpg
install -m 0644 /tmp/mango-gh.gpg /etc/apt/keyrings/githubcli-archive-keyring.gpg
rm -f /tmp/mango-gh.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list
apt_get update
APT_FRESH=1
apt_get install gh
gh --version | head -n 1
"##;

/// glab has no apt repository: its release's .deb, pinned with the SHA-256 sums from that
/// release's checksums.txt. An update brings it to this version; newer ones need a new Mango.
const GLAB: &str = r##"say "GitLab CLI (glab, from GitLab's release packages)"
glab_v=1.131.0
case "$(dpkg --print-architecture)" in
  amd64) glab_sum=e9e841f4bc62dfb0d6c30ada0aa70e22d9bb4879eba7571ef54998912cebe9ed ;;
  arm64) glab_sum=ee85fd31636c25bdcea896c4383cf8ea54347666b89a4edcd1c477889be5abdf ;;
  *) fail "Mango installs glab on amd64 and arm64 only, not $(dpkg --print-architecture)." ;;
esac
if [ "$(dpkg-query -W -f='${Version}' glab 2>/dev/null || true)" = "$glab_v" ]; then
  echo "glab $glab_v is up to date."
else
  glab_file="glab_${glab_v}_linux_$(dpkg --print-architecture).deb"
  glab_tmp=$(mktemp -d)
  chmod 0755 "$glab_tmp"
  curl -fsSL "https://gitlab.com/gitlab-org/cli/-/releases/v$glab_v/downloads/$glab_file" -o "$glab_tmp/$glab_file"
  chmod 0644 "$glab_tmp/$glab_file"
  echo "$glab_sum  $glab_tmp/$glab_file" | sha256sum -c --quiet \
    || { rm -rf "$glab_tmp"; fail "$glab_file does not match its published checksum. Nothing was changed."; }
  apt_install "$glab_tmp/$glab_file"
  rm -rf "$glab_tmp"
fi
glab --version | head -n 1
"##;

/// Epic's server image for the same release as `LORE_COMMON` (x86_64 only: its arm64 tags are built
/// for Graviton3), pinned by digest, for a Lore server in Docker (`lore_machines`). Change it with
/// `LORE_V` and the four sums below.
pub(crate) const LORE_IMAGE: &str =
    "ghcr.io/epicgames/lore/loreserver@sha256:6add6c1bf96c959b63a5faf395bd00c7e890a57aeea828e3a3b9febab6ce893b";

/// What both Lore recipes share: the pinned release and `lore_get`, which downloads one of its
/// tarballs for this machine, checks it against the sum pinned here and unpacks it into `$lore_tmp`.
/// Added once, before the Lore scripts (`install_plan`).
pub(crate) const LORE_COMMON: &str = r##"LORE_V=0.14.0
lore_get() {
  local arch sum file
  case "$(uname -m)" in
    x86_64|amd64) arch=x86_64 ;;
    aarch64|arm64) arch=aarch64 ;;
    *) fail "Lore has Linux builds for x86_64 and aarch64 only, not $(uname -m)." ;;
  esac
  case "$1-$arch" in
    lore-x86_64) sum=c2fe93b416a99fd7375ff9e94426c380bf3239fd4f9af9c9673000002fad52c3 ;;
    lore-aarch64) sum=fd50f322fa5aec3678606736d4953529a9047ac8a6ea658c35cc14f99d25c78d ;;
    loreserver-x86_64) sum=900c0b508d2bb8856d9de1824c457b10bd3b33c1e0927fdecd9ed8511446cf81 ;;
    loreserver-aarch64) sum=1e05734bc99af913bf3643cce64dec97258adb6f892aae97b0f85df1ec15719a ;;
    *) fail "Mango has no checksum for $1 on $arch." ;;
  esac
  file="$1-v$LORE_V-$arch-unknown-linux-gnu.tar.gz"
  lore_tmp=$(mktemp -d)
  echo "Downloading $file"
  curl -fsSL "https://github.com/EpicGames/lore/releases/download/v$LORE_V/$file" -o "$lore_tmp/$file" \
    || { rm -rf "$lore_tmp"; fail "could not download $file from GitHub."; }
  echo "$sum  $lore_tmp/$file" | sha256sum -c --quiet \
    || { rm -rf "$lore_tmp"; fail "$file does not match the checksum Mango pins for it. Nothing was changed."; }
  tar -xzf "$lore_tmp/$file" -C "$lore_tmp" --no-same-owner \
    || { rm -rf "$lore_tmp"; fail "could not unpack $file."; }
  [ -f "$lore_tmp/$1" ] || { rm -rf "$lore_tmp"; fail "$file has no $1 in it."; }
}
# The version a Lore binary reports (lore 0.14.0+2389 -> 0.14.0), or nothing.
lore_version() { "$1" --version 2>/dev/null | head -n 1 | awk '{ print $2 }' | sed 's/+.*//' || true; }
# The service's mango.toml: Mango's settings, then the sign-in's when it is on (`lore_auth`).
lore_toml() {
  cat <<'EOF'
# Written by Mango, and rewritten when Mango updates the Lore server: put your own settings
# in local.toml next to this file, which loads after it and which Mango never changes.
# One server on its own: everything is stored on this machine, in /var/lib/lore/store.
# Without Mango's sign-in (its settings follow below when it is on) anyone who reaches the
# server's port can read and write.

[immutable_store]
mode = "local"

[mutable_store]
mode = "local"

[lock_store]
mode = "local"

[immutable_store.local]
path = "/var/lib/lore/store"
flush_delay_seconds = 10

[mutable_store.local]
path = "/var/lib/lore/store"
flush_delay_seconds = 10

[topology]
provider = "none"

[notification]
mode = "local"

[telemetry.logger]
format = "ansi"
EOF
  if [ -s /etc/lore-auth/lore.toml ]; then
    echo
    cat /etc/lore-auth/lore.toml
  fi
}
"##;

const LORE: &str = r##"say "Lore CLI (lore, a pinned release from GitHub)"
if [ -x /usr/local/bin/lore ] && [ "$(lore_version /usr/local/bin/lore)" = "$LORE_V" ]; then
  echo "lore $LORE_V is up to date."
else
  lore_get lore
  install -m 0755 "$lore_tmp/lore" /usr/local/bin/lore
  rm -rf "$lore_tmp"
fi
/usr/local/bin/lore --version | head -n 1
"##;

/// The Lore server as a service. Mango's settings (`mango.toml`) are rewritten on every update;
/// the owner's `local.toml` and the data in /var/lib/lore are kept. A machine over SSH
/// (`lore_machines`) runs it too, after setting `LORE_CHANGED` (1: restart even when nothing here
/// changed), `LORE_UP_HOST` / `LORE_UP_PORT` (where to wait for it) and `LORE_DONE` (the last line).
pub(crate) const LORE_SERVER: &str = r##"say "Lore server (loreserver, a pinned release from GitHub, as a service)"
need_systemd "The Lore server"
changed=${LORE_CHANGED:-0}
if [ -x /usr/local/bin/loreserver ] && [ "$(lore_version /usr/local/bin/loreserver)" = "$LORE_V" ]; then
  echo "loreserver $LORE_V is up to date."
else
  lore_get loreserver
  # install writes a new file, so a running server goes on with the old one until the restart below.
  install -m 0755 "$lore_tmp/loreserver" /usr/local/bin/loreserver
  rm -rf "$lore_tmp"
  changed=1
fi
if ! id -u lore >/dev/null 2>&1; then
  useradd --system --user-group --home-dir /var/lib/lore --no-create-home --shell /usr/sbin/nologin lore
  echo "Created the system user lore."
fi
install -d -o lore -g lore -m 0750 /var/lib/lore /var/lib/lore/store
install -d -m 0755 /etc/lore /etc/lore/config
lore_toml | put /etc/lore/config/mango.toml 0644 && changed=1
if [ ! -e /etc/lore/config/local.toml ]; then
  cat > /etc/lore/config/local.toml <<'EOF'
# Your own settings for this Lore server: they load after mango.toml and win over it.
# Mango writes this file once and never changes it. Restart after a change:
#   systemctl restart lore
EOF
  chmod 0644 /etc/lore/config/local.toml
fi
put /etc/systemd/system/lore.service 0644 <<'EOF' && changed=1
[Unit]
Description=Lore server (set up by Mango)
After=network-online.target lore-auth-dex.service
Wants=network-online.target

[Service]
User=lore
Group=lore
WorkingDirectory=/var/lib/lore
Environment=RUST_LOG=info
Environment=LORE_ENV=mango
Environment=LORE_CONFIG_PATH=/etc/lore/config
ExecStart=/usr/local/bin/loreserver
LimitNOFILE=1048576
NoNewPrivileges=true
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable lore.service >/dev/null 2>&1
if [ "$changed" = 1 ]; then
  systemctl restart lore.service
else
  systemctl start lore.service
fi
up=
for _ in $(seq 120); do
  if (exec 3<>"/dev/tcp/${LORE_UP_HOST:-127.0.0.1}/${LORE_UP_PORT:-41337}") 2>/dev/null; then up=1; break; fi
  sleep 0.5
done
if [ -z "$up" ]; then
  systemctl --no-pager status lore.service || true
  journalctl --no-pager -u lore.service -n 20 || true
  fail "the Lore server did not start (see above)."
fi
[ -n "${LORE_DONE:-}" ] || LORE_DONE="loreserver $LORE_V is running on port 41337 (UDP and TCP). It has no sign-in: only this server's environments reach it, unless you publish it from its page in Mango."
echo "$LORE_DONE"
"##;

const CLAUDE: &str = r##"say "Claude Code (install or update)"
as_agent 'curl -fsSL https://claude.ai/install.sh | bash'
as_agent 'claude --version'
register_chromium
register_screenshot
"##;

const CODEX: &str = r##"say "Codex (install or update)"
as_agent 'curl -fsSL https://chatgpt.com/codex/install.sh | CODEX_NON_INTERACTIVE=1 sh'
as_agent 'codex --version'
register_chromium
"##;

// The vendor's v2 installer puts the binary in ~/.opencode/bin and, left to itself, appends PATH lines to ~/.bashrc, which
// Ubuntu's skips for non-interactive shells: `bash -lc` (agent runs, the probe) would not find it. So no rc edits
// (--no-modify-path) and a link in ~/.local/bin, which the base component's /etc/profile.d/mango-path.sh puts on every login shell's PATH.
const OPENCODE: &str = r##"say "OpenCode (install or update)"
as_agent 'curl -fsSL https://opencode.ai/v2/install | bash -s -- --no-modify-path'
as_agent 'mkdir -p ~/.local/bin && { [ -L ~/.local/bin/opencode ] || [ ! -e ~/.local/bin/opencode ]; } && ln -sfn ~/.opencode/bin/opencode ~/.local/bin/opencode; true'
as_agent 'opencode --version'
register_chromium
"##;

const CHROMIUM: &str = r##"say "Chromium for agents: headless Chromium and Playwright's MCP server"
command -v npm >/dev/null 2>&1 || fail "npm is missing. Install the Node.js component first."
npm install -g --no-fund --no-audit --loglevel=error @playwright/mcp@latest
mcp=$(npm root -g)/@playwright/mcp
[ -f "$mcp/cli.js" ] || fail "the Playwright MCP server did not install into $mcp."
pw=$(node -p 'require("path").dirname(require.resolve("playwright/package.json", { paths: [process.argv[1]] }))' "$mcp")/cli.js
export PLAYWRIGHT_BROWSERS_PATH=/opt/mango/ms-playwright
install -d -m 0755 /opt/mango "$PLAYWRIGHT_BROWSERS_PATH"
say "Chromium and the libraries it needs (Playwright's own build)"
node "$pw" install --with-deps chromium
chmod -R a+rX "$PLAYWRIGHT_BROWSERS_PATH"
chrome=$(find "$PLAYWRIGHT_BROWSERS_PATH" -path '*/chromium-*/chrome-linux*/chrome' -type f 2>/dev/null | sort -V | tail -n 1 || true)
[ -n "$chrome" ] || fail "Playwright did not leave a Chromium in $PLAYWRIGHT_BROWSERS_PATH."
install -d -m 0755 /usr/local/lib/mango
ln -sfn "$chrome" /usr/local/lib/mango/chromium
# A plain `chromium` for scripts (`chromium --headless --screenshot`), unless one of someone else's is there.
if [ ! -e /usr/local/bin/chromium ] || [ "$(readlink /usr/local/bin/chromium)" = /usr/local/lib/mango/chromium ]; then
  ln -sfn /usr/local/lib/mango/chromium /usr/local/bin/chromium
fi
node_bin=$(command -v node)
put /usr/local/bin/mango-chromium-mcp 0755 <<EOF || true
#!/bin/sh
# Added by Mango: Playwright's MCP server with a headless Chromium, for the agents.
# Isolated profile, so several chats can use it at once; files it names itself go to /tmp.
export PLAYWRIGHT_BROWSERS_PATH=$PLAYWRIGHT_BROWSERS_PATH
exec $node_bin $mcp/cli.js --browser chromium --headless --isolated --no-sandbox \\
  --viewport-size 1440x900 --output-dir "\${TMPDIR:-/tmp}/mango-chromium-\$(id -u)" "\$@"
EOF
as_agent '/usr/local/lib/mango/chromium --version'
register_chromium
echo "Agents in this environment can use the chromium MCP tools (open a page, snapshot, screenshot)."
"##;

const DESKTOP: &str = r##"say "Desktop: XFCE, TigerVNC and noVNC (localhost only)"
need_systemd "The desktop"
apt_install xfce4 xfce4-terminal dbus-x11 x11-xserver-utils xfonts-base fonts-dejavu-core adwaita-icon-theme tigervnc-standalone-server novnc websockify
grp=$(id -gn agent)
# The GPU desktop shares the machine's screen on the same ports: this one takes its place.
if [ -f /etc/systemd/system/mango-x11vnc.service ]; then
  systemctl disable --now mango-x11vnc.service >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/mango-x11vnc.service
  echo "The GPU desktop's VNC server is off: this desktop uses its ports. GDM still logs the agent user in on the screen."
fi
# Skip XFCE's "which panel layout?" question on the first start.
cfg=/home/agent/.config/xfce4/xfconf/xfce-perchannel-xml
if [ ! -f "$cfg/xfce4-panel.xml" ] && [ -f /etc/xdg/xfce4/panel/default.xml ]; then
  install -d -o agent -g "$grp" -m 0755 /home/agent/.config /home/agent/.config/xfce4 /home/agent/.config/xfce4/xfconf "$cfg"
  install -o agent -g "$grp" -m 0644 /etc/xdg/xfce4/panel/default.xml "$cfg/xfce4-panel.xml"
fi
install -d -m 0755 /usr/local/lib/mango
changed=0
put /usr/local/lib/mango/desktop-session 0755 <<'EOF' && changed=1
#!/bin/bash
# Mango desktop: Xvnc on display :1 (127.0.0.1:5901 only, no VNC password) running XFCE.
set -u
rm -f /tmp/.X1-lock /tmp/.X11-unix/X1
Xvnc :1 -localhost -interface 127.0.0.1 -rfbport 5901 -SecurityTypes None -geometry 1600x900 -depth 24 -AlwaysShared -nolisten tcp -desktop "Mango ($(hostname))" &
xvnc=$!
trap 'kill "$xvnc" 2>/dev/null' EXIT
for _ in $(seq 100); do
  [ -S /tmp/.X11-unix/X1 ] && break
  kill -0 "$xvnc" 2>/dev/null || exit 1
  sleep 0.1
done
export DISPLAY=:1 XDG_SESSION_TYPE=x11 XDG_CURRENT_DESKTOP=XFCE
cd "$HOME"
dbus-launch --exit-with-session startxfce4 &
session=$!
wait -n "$xvnc" "$session"
EOF
put /etc/systemd/system/mango-vnc.service 0644 <<'EOF' && changed=1
[Unit]
Description=Mango desktop (Xvnc :1 with XFCE, localhost only)
After=network.target

[Service]
User=agent
WorkingDirectory=/home/agent
Environment=HOME=/home/agent USER=agent LOGNAME=agent SHELL=/bin/bash
ExecStart=/usr/local/lib/mango/desktop-session
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF
put /etc/systemd/system/mango-novnc.service 0644 <<'EOF' && changed=1
[Unit]
Description=Mango desktop in the browser (noVNC on 127.0.0.1:6080)
After=network.target mango-vnc.service
Wants=mango-vnc.service

[Service]
User=agent
ExecStart=/usr/bin/websockify --web /usr/share/novnc 127.0.0.1:6080 127.0.0.1:5901
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable mango-vnc.service mango-novnc.service
if [ "$changed" = 1 ]; then
  systemctl restart mango-vnc.service mango-novnc.service
else
  systemctl start mango-vnc.service mango-novnc.service
fi
up=
for _ in $(seq 40); do
  if (exec 3<>/dev/tcp/127.0.0.1/6080) 2>/dev/null; then up=1; break; fi
  sleep 0.5
done
if [ -z "$up" ]; then
  systemctl --no-pager status mango-vnc.service mango-novnc.service || true
  fail "the desktop did not start (see the service status above)."
fi
install_screenshot
echo "The desktop is running. Open it from Mango."
"##;

/// The machine's own screen instead of a desktop of Mango's: GDM on Xorg logs the agent user in
/// (so what runs there, Unity, runs as the user the agents run as), and x11vnc shares that session on
/// 127.0.0.1:5901 behind the same noVNC service as the desktop (`remote.rs` opens either). Drivers are
/// the owner's: it checks for a working NVIDIA driver and a GPU-drawn screen, and stops with what to
/// do when there is none. `mango-display` prints that session's DISPLAY and XAUTHORITY for others.
const GPU_DESKTOP: &str = r##"say "GPU desktop: the machine's own screen (GDM on X11, NVIDIA), shared through x11vnc and noVNC (localhost only)"
need_systemd "The GPU desktop"
os_id=$(. /etc/os-release && echo "${ID:-}")
os_v=$(. /etc/os-release && echo "${VERSION_ID:-}")
case "$os_id $os_v" in
  "ubuntu 22.04"|"ubuntu 24.04") ;;
  *) fail "the GPU desktop needs Ubuntu Desktop 22.04 or 24.04 (GNOME on Xorg, which Unity supports); this machine runs ${os_id:-an unknown system} ${os_v}." ;;
esac
[ -f /etc/gdm3/custom.conf ] && [ -x /usr/sbin/gdm3 ] \
  || fail "the GPU desktop shares the screen GDM shows, and GDM is not installed. Install Ubuntu's desktop (sudo apt install ubuntu-desktop-minimal), reboot, and install the GPU desktop again."
say "Checking the NVIDIA driver"
gpu=
if ! command -v nvidia-smi >/dev/null 2>&1 || ! gpu=$(nvidia-smi --query-gpu=name,driver_version --format=csv,noheader 2>&1); then
  [ -z "$gpu" ] || echo "$gpu"
  fail "this machine has no working NVIDIA driver. Install one, reboot, and install the GPU desktop again: sudo ubuntu-drivers install, or for a GTX 10-series (Pascal) card sudo apt install nvidia-driver-580, the last driver branch for Pascal. With Secure Boot on, enroll the driver's key when the reboot asks. Mango does not install drivers itself."
fi
echo "$gpu"
apt_install x11vnc novnc websockify mesa-utils x11-utils dbus-bin
install -d -m 0755 /usr/local/lib/mango
changed=0
put /usr/local/bin/mango-display 0755 <<'EOF' && changed=1
#!/bin/sh
# Added by Mango: the DISPLAY and XAUTHORITY of this user's own session on the machine's screen
# (GDM on X11), as shell assignments: eval "$(mango-display)". Fails when there is none.
uid=$(id -u)
ok() {
  case "$1" in :*[!0-9.]*|:) return 1 ;; :*) ;; *) return 1 ;; esac
  for a in "/run/user/$uid/gdm/Xauthority" "$HOME/.Xauthority"; do
    [ -r "$a" ] || continue
    printf 'export DISPLAY=%s XAUTHORITY=%s\n' "$1" "$a"
    exit 0
  done
  return 1
}
for s in $(loginctl list-sessions --no-legend 2>/dev/null | awk -v u="$uid" '$2 == u { print $1 }'); do
  [ "$(loginctl show-session "$s" -p Type --value 2>/dev/null)" = x11 ] || continue
  [ "$(loginctl show-session "$s" -p State --value 2>/dev/null)" != closing ] || continue
  ok "$(loginctl show-session "$s" -p Display --value 2>/dev/null)"
done
# The Xorg GDM starts for this user runs as the user and owns its socket.
for x in /tmp/.X11-unix/X*; do
  [ -S "$x" ] && [ -O "$x" ] && ok ":${x##*/X}"
done
echo "mango-display: $(id -un) has no session on this machine's screen. GDM logs the agent user in by itself; a machine without a monitor needs an HDMI or DisplayPort dummy plug." >&2
exit 1
EOF
put /usr/local/lib/mango/gpu-desktop-vnc 0755 <<'EOF' && changed=1
#!/bin/bash
# Mango GPU desktop: x11vnc on 127.0.0.1:5901 only (no VNC password: only Mango's SSH tunnel reaches
# it), sharing this user's own session on the machine's screen. Exits while there is none, and
# systemd tries again.
set -u
env=$(/usr/local/bin/mango-display) || exit 1
eval "$env"
exec x11vnc -display "$DISPLAY" -auth "$XAUTHORITY" -localhost -noipv6 -rfbport 5901 -nopw -forever -shared \
  -noxdamage -xkb -repeat -desktop "Mango GPU ($(hostname))"
EOF
put /etc/systemd/system/mango-x11vnc.service 0644 <<'EOF' && changed=1
[Unit]
Description=Mango GPU desktop (x11vnc sharing the agent user's session on the screen, localhost only)
After=display-manager.service

[Service]
User=agent
WorkingDirectory=/home/agent
Environment=HOME=/home/agent USER=agent LOGNAME=agent
ExecStart=/usr/local/lib/mango/gpu-desktop-vnc
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
put /etc/systemd/system/mango-novnc.service 0644 <<'EOF' && changed=1
[Unit]
Description=Mango desktop in the browser (noVNC on 127.0.0.1:6080)
After=network.target mango-x11vnc.service
Wants=mango-x11vnc.service

[Service]
User=agent
ExecStart=/usr/bin/websockify --web /usr/share/novnc 127.0.0.1:6080 127.0.0.1:5901
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF
if [ -f /etc/systemd/system/mango-vnc.service ]; then
  echo "The Desktop (Xvnc) is off: the GPU desktop uses its ports."
  systemctl disable --now mango-vnc.service >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/mango-vnc.service
  changed=1
fi
systemctl daemon-reload
say "GDM: X11, and the agent user logged in by itself"
gdm_conf=/etc/gdm3/custom.conf
[ -e "$gdm_conf.mango-orig" ] || cp -p "$gdm_conf" "$gdm_conf.mango-orig"
gdm_changed=0
awk -v want='WaylandEnable=false\nAutomaticLoginEnable=true\nAutomaticLogin=agent' '
  BEGIN { n = split(want, w, "\n") }
  /^[[:space:]]*(WaylandEnable|AutomaticLoginEnable|AutomaticLogin)[[:space:]]*=/ { next }
  { print }
  /^[[:space:]]*\[daemon\][[:space:]]*$/ && !done { for (i = 1; i <= n; i++) print w[i]; done = 1 }
  END { if (!done) { print "[daemon]"; for (i = 1; i <= n; i++) print w[i] } }
' "$gdm_conf" | put "$gdm_conf" 0644 && gdm_changed=1
# No first-login wizard, and nothing that locks the screen (the agent user has no password to unlock
# it with) or suspends the machine while nobody types on it.
grp=$(id -gn agent)
install -d -o agent -g "$grp" -m 0755 /home/agent/.config
if [ ! -e /home/agent/.config/gnome-initial-setup-done ]; then
  echo yes > /home/agent/.config/gnome-initial-setup-done
  chown agent:"$grp" /home/agent/.config/gnome-initial-setup-done
fi
as_agent 'dbus-run-session -- sh -c "gsettings set org.gnome.desktop.screensaver lock-enabled false && gsettings set org.gnome.desktop.lockdown disable-lock-screen true && gsettings set org.gnome.desktop.session idle-delay 0 && gsettings set org.gnome.settings-daemon.plugins.power sleep-inactive-ac-type nothing"' \
  || echo "Could not turn the screen lock and automatic suspend off for the agent user: do it in its Settings, over the desktop."
on_screen() { runuser -u agent -- /usr/local/bin/mango-display 2>/dev/null; }
if [ "$gdm_changed" = 1 ] || ! on_screen >/dev/null; then
  # Restarting GDM signs out whoever is on the screen: never someone else.
  for s in $(loginctl list-sessions --no-legend 2>/dev/null | awk -v u="$(id -u agent)" '$2 != u && $3 != "gdm" { print $1 }'); do
    case "$(loginctl show-session "$s" -p Type --value 2>/dev/null)" in
      x11|wayland) fail "$(loginctl show-session "$s" -p Name --value) is signed in on the machine's screen. Sign out there (or reboot), then install the GPU desktop again: GDM logs the agent user in instead." ;;
    esac
  done
  say "Restarting GDM, which logs the agent user in on the screen"
  systemctl restart display-manager.service
fi
shown=
for _ in $(seq 90); do
  if shown=$(on_screen); then break; fi
  shown=
  sleep 1
done
[ -n "$shown" ] || fail "GDM did not log the agent user in on the screen within 90 seconds. A machine without a monitor needs an HDMI or DisplayPort dummy plug; otherwise see journalctl -b -u gdm, reboot, and install the GPU desktop again."
echo "The agent user's session: ${shown#export }"
say "Checking that the screen is drawn by the GPU"
glx=$(runuser -u agent -- sh -c 'eval "$(/usr/local/bin/mango-display)" && glxinfo -B' 2>&1) \
  || { echo "$glx"; fail "glxinfo could not open the screen (see above)."; }
renderer=$(printf '%s\n' "$glx" | sed -n 's/^OpenGL renderer string: //p' | head -n 1)
echo "OpenGL renderer: ${renderer:-unknown}"
case "$renderer" in
  ""|*llvmpipe*|*softpipe*|*"Software Rasterizer"*)
    fail "the screen is drawn in software (${renderer:-no renderer}), not by the NVIDIA GPU. Check that the driver is loaded (nvidia-smi), that the screen or dummy plug is on the NVIDIA card, reboot, and install the GPU desktop again." ;;
esac
systemctl enable mango-x11vnc.service mango-novnc.service
if [ "$changed" = 1 ]; then
  systemctl restart mango-x11vnc.service mango-novnc.service
else
  systemctl start mango-x11vnc.service mango-novnc.service
fi
up=
for _ in $(seq 40); do
  if (exec 3<>/dev/tcp/127.0.0.1/5901) 2>/dev/null && (exec 3<>/dev/tcp/127.0.0.1/6080) 2>/dev/null; then up=1; break; fi
  sleep 0.5
done
if [ -z "$up" ]; then
  systemctl --no-pager status mango-x11vnc.service mango-novnc.service || true
  fail "the GPU desktop did not start (see the service status above)."
fi
install_screenshot
echo "The GPU desktop is running, drawn by the $renderer. Open it from Mango."
"##;

/// Unity Hub (the window, for signing in to Unity and picking a license) and Unity's command line
/// (`unity`, which replaced the Hub's `--headless` commands in Hub 4), both from Unity's signed apt
/// repository, and an Editor with modules when one was picked (`MANGO_UNITY_VERSION`, `_CHANGESET`,
/// `_MODULES`: checked by `check_unity`, empty for the Hub alone), installed as the agent user in the
/// terminal the user watches, where license questions are theirs to answer. Signing in is the user's
/// too (the Hub over the desktop, or `unity auth login`): Mango never takes credentials.
const UNITY: &str = r##"say "Unity Hub and Unity's command line (from Unity's apt repository)"
[ "$(dpkg --print-architecture)" = amd64 ] || fail "Unity Hub and the Unity Editor run on x86-64 Linux only, not $(dpkg --print-architecture)."
unity_os=$(. /etc/os-release && echo "${ID:-} ${VERSION_ID:-}")
case "$unity_os" in
  "ubuntu 22.04"|"ubuntu 24.04") ;;
  *) echo "Unity supports Ubuntu 22.04 and 24.04; this is ${unity_os}. Carrying on, but the Editor may not run here." ;;
esac
install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://hub.unity3d.com/linux/keys/public -o /tmp/mango-unityhub.asc
gpg --dearmor --yes -o /tmp/mango-unityhub.gpg /tmp/mango-unityhub.asc
install -m 0644 /tmp/mango-unityhub.gpg /etc/apt/keyrings/unityhub.gpg
rm -f /tmp/mango-unityhub.asc /tmp/mango-unityhub.gpg
echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/unityhub.gpg] https://hub.unity3d.com/linux/repos/deb stable main" > /etc/apt/sources.list.d/unityhub.list
apt_get update
APT_FRESH=1
apt_get install unityhub unity-cli
command -v unity >/dev/null 2>&1 || fail "the unity-cli package did not install Unity's command line (unity)."
echo "Unity Hub $(dpkg-query -W -f='${Version}' unityhub), Unity CLI $(dpkg-query -W -f='${Version}' unity-cli)"
unity_has() {
  as_agent "unity editors path $(printf %q "$1")" >/dev/null 2>&1 && return 0
  local d
  for d in /home/agent/Unity/Hub/Editor "$(sed -n 's/^ *"\(.*\)" *$/\1/p' /home/agent/.config/UnityHub/secondaryInstallPath.json 2>/dev/null)"; do
    [ -n "$d" ] && [ -x "$d/$1/Editor/Unity" ] && return 0
  done
  return 1
}
# unity's exit codes: 3 is "sign in first", 7 a network failure worth another try.
unity_run() {
  local rc=0
  as_agent "$1" || rc=$?
  case "$rc" in
    0) ;;
    3) fail "Unity's command line wants you signed in first: run unity auth login in a terminal in this environment, or sign in in Unity Hub over the desktop, then install again." ;;
    7) fail "Unity's command line lost the network (see above). Installing again resumes." ;;
    *) fail "Unity's command line stopped with exit code $rc (see above)." ;;
  esac
}
if [ -n "${MANGO_UNITY_VERSION:-}" ]; then
  uv=$(printf %q "$MANGO_UNITY_VERSION")
  mods=
  if [ -n "${MANGO_UNITY_MODULES:-}" ]; then
    mods=" -m"
    for m in $MANGO_UNITY_MODULES; do mods="$mods $(printf %q "$m")"; done
  fi
  if unity_has "$MANGO_UNITY_VERSION"; then
    if [ -n "$mods" ]; then
      say "Unity $MANGO_UNITY_VERSION: adding modules ($MANGO_UNITY_MODULES)"
      unity_run "unity install-modules --editor-version $uv$mods --cm"
    else
      echo "Unity $MANGO_UNITY_VERSION is installed already."
    fi
  else
    say "Unity $MANGO_UNITY_VERSION ($MANGO_UNITY_CHANGESET) for the agent user: a download of several GB. Answer its license questions below."
    unity_run "unity install $uv -c $(printf %q "$MANGO_UNITY_CHANGESET")$mods --cm"
    unity_has "$MANGO_UNITY_VERSION" || fail "Unity $MANGO_UNITY_VERSION is not installed (see above). Check the version and changeset, and the free disk space in /home/agent."
  fi
fi
say "Unity Editors installed for the agent user"
as_agent 'unity editors -i' || true
echo "Sign in to Unity and pick your license in Unity Hub, over the desktop (or unity auth login in a terminal): Mango never takes your Unity password."
"##;

const DOCKER: &str = r##"say "Docker Engine (from Docker's apt repository)"
need_systemd "Docker"
os=$(. /etc/os-release && echo "${ID:-}")
codename=$(. /etc/os-release && echo "${VERSION_CODENAME:-}")
case "$os" in debian|ubuntu) ;; *) fail "Docker's packages are for Debian and Ubuntu; this environment runs ${os:-an unknown system}." ;; esac
[ -n "$codename" ] || fail "could not tell which $os release this is (no VERSION_CODENAME in /etc/os-release)."
install -d -m 0755 /etc/apt/keyrings
curl -fsSL "https://download.docker.com/linux/$os/gpg" -o /tmp/mango-docker.asc
install -m 0644 /tmp/mango-docker.asc /etc/apt/keyrings/docker.asc
rm -f /tmp/mango-docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$os $codename stable" > /etc/apt/sources.list.d/docker.list
apt_get update
APT_FRESH=1
apt_get install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
usermod -aG docker agent
systemctl enable --now docker.service || true
for _ in $(seq 40); do docker info >/dev/null 2>&1 && break; sleep 0.5; done
if ! docker info >/dev/null 2>&1; then
  systemctl --no-pager status docker.service || true
  if systemd-detect-virt --container --quiet 2>/dev/null; then
    fail "Docker did not start. In an Incus container it needs nesting: on the server, run incus config set <this environment> security.nesting=true security.syscalls.intercept.mknod=true security.syscalls.intercept.setxattr=true, restart it, and install again."
  fi
  fail "Docker did not start (see the service status above)."
fi
docker --version
docker compose version
echo "The agent user can run docker (in new shells and chats)."
"##;

const TAILSCALE: &str = r##"say "Tailscale"
need_systemd "Tailscale"
curl -fsSL https://tailscale.com/install.sh | sh
systemctl enable --now tailscaled
[ -c /dev/net/tun ] || echo "Warning: /dev/net/tun is missing in this environment, so tailscaled may not start." >&2
for _ in $(seq 40); do tailscale status --json >/dev/null 2>&1 && break; sleep 0.5; done
state=$(tailscale status --json 2>/dev/null | jq -r '.BackendState // empty' || true)
if [ "$state" = Running ]; then
  echo "Already on the tailnet as $(tailscale ip -4 2>/dev/null | head -n 1). Tailscale is up to date."
else
  args=(up --reset --ssh "--hostname=$MANGO_TS_HOSTNAME")
  [ -z "$MANGO_TS_TAGS" ] || args+=("--advertise-tags=$MANGO_TS_TAGS")
  if [ -s /run/mango-tailscale-authkey ]; then
    args+=("--auth-key=file:/run/mango-tailscale-authkey")
  else
    echo "No auth key is set up for this server: sign in with the link Tailscale prints below."
  fi
  tailscale "${args[@]}"
  rm -f /run/mango-tailscale-authkey
  echo "On the tailnet as $(tailscale ip -4 2>/dev/null | head -n 1)."
fi
"##;

const FOOTER: &str = r##"say "Done: everything asked for is installed and up to date."
"##;

/* ---------- master-side script pieces (POSIX sh) ---------- */

/// `say`/`fail` for master-side scripts.
pub(crate) const MASTER_PRELUDE: &str = r##"set -eu
say() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31mMango: %s\033[0m\n' "$*" >&2; exit 1; }
"##;

/// Runs the instance script `$SCRIPT` (packed, `ssh::packed`: as it is, everything at once does not
/// fit a Windows command line) in `$T`. With `$NEST` = 1 (Docker) a container
/// gets nesting and syscall interception, and restarts once if it lacked them. With
/// `$TUN` = 1 (Tailscale) it makes sure the instance has `/dev/net/tun`; with `$KEY`
/// (a path on the master) it hands the Tailscale auth key to the instance as a
/// root-only file in /run.
pub(crate) const MASTER_INSTALL: &str = r##"SCRIPT=$(printf '%s' "$SCRIPT" | base64 -d | gzip -dc) \
  || fail "the install script did not arrive whole (this server needs base64 and gzip). Run it again."
if [ "$NEST" = 1 ] \
  && incus info "$T" 2>/dev/null | grep -q '^[[:space:]]*Type:[[:space:]]*container' \
  && [ "$(incus config get "$T" security.nesting 2>/dev/null)" != true ]; then
  say "Letting $T run Docker: turning on nesting, which restarts it once"
  incus config set "$T" security.nesting=true security.syscalls.intercept.mknod=true security.syscalls.intercept.setxattr=true \
    || fail "could not turn on nesting for $T (see above)."
  incus restart "$T" || fail "could not restart $T (see above)."
  start=$(date +%s)
  until incus exec "$T" -- sh -c 'getent hosts download.docker.com >/dev/null 2>&1'; do
    el=$(( $(date +%s) - start ))
    [ "$el" -lt 180 ] || fail "$T did not come back with a working network within 3 minutes of its restart."
    echo "    waiting for $T (${el} s)"
    sleep 3
  done
fi
if [ "$TUN" = 1 ] && ! incus exec "$T" -- test -c /dev/net/tun; then
  say "Adding /dev/net/tun to $T for Tailscale"
  incus config device add "$T" mango-tun unix-char source=/dev/net/tun path=/dev/net/tun \
    || echo "Could not add /dev/net/tun; Tailscale may not start in $T." >&2
fi
if [ -n "$KEY" ]; then
  case "$KEY" in "~/"*) KEY="$HOME/${KEY#??}" ;; esac
  [ -r "$KEY" ] || fail "the Tailscale auth key file $KEY is not readable on this server. Fix the path in the server's settings, or clear it to sign in with a link."
  incus file push --quiet --mode=0600 --uid=0 --gid=0 "$KEY" "$T/run/mango-tailscale-authkey" \
    || fail "could not hand the Tailscale auth key to $T."
fi
incus exec "$T" -t -- bash -c "$SCRIPT"
"##;

/* ---------- planning ---------- */

fn recipe(id: &str) -> Option<&'static Recipe> {
    RECIPES.iter().find(|r| r.id == id)
}

/// The recipes for `ids` plus everything they require, de-duplicated, in install order.
pub(crate) fn resolve(ids: &[String]) -> Result<Vec<&'static Recipe>, String> {
    let mut want: Vec<&'static str> = Vec::new();
    let mut stack: Vec<&str> = ids.iter().map(String::as_str).collect();
    while let Some(id) = stack.pop() {
        let r = recipe(id).ok_or_else(|| format!("Mango doesn't know a component called \"{id}\"."))?;
        if !want.contains(&r.id) {
            want.push(r.id);
            stack.extend(r.requires.iter().copied());
        }
    }
    Ok(RECIPES.iter().filter(|r| want.contains(&r.id)).collect())
}

/// What an install needs: the instance-side script and what the master must prepare.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct InstallPlan {
    /// The bash script to run as root inside the instance.
    pub script: String,
    /// Tailscale is part of it (the master checks `/dev/net/tun`).
    pub tailscale: bool,
    /// The auth key file on the master, when Tailscale is part of it and one is set up.
    pub key_file: Option<String>,
    /// Docker is part of it (a container needs nesting, which the master turns on).
    pub nesting: bool,
}

/// Versions picked for components that take one (`Recipe::version_var`), by component id.
pub(crate) type Versions = BTreeMap<String, String>;

/// The Unity Editor to install along with Unity Hub (`env_install`'s `unity`): checked by
/// [`check_unity`], handed to the script quoted as `MANGO_UNITY_*`.
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnityEditor {
    /// `6000.0.23f1`
    pub version: String,
    /// `1c4764c07fb4`
    pub changeset: String,
    /// Hub module ids from `UNITY_MODULES`.
    #[serde(default)]
    pub modules: Vec<String>,
}

fn check_unity(u: &UnityEditor) -> Result<(), String> {
    valid_unity_version(&u.version)?;
    valid_unity_changeset(&u.changeset)?;
    if u.modules.len() > UNITY_MODULES.len() {
        return Err("Pick each Unity module once.".into());
    }
    u.modules.iter().try_for_each(|m| valid_unity_module(m))
}

/// Components that can't be installed side by side: they serve on the same ports.
const EXCLUSIVE: &[(&str, &str)] = &[("desktop", "gpu-desktop")];

/// Components for a single machine only, never an Incus instance or a joined environment: the GPU
/// desktop shares the machine's own screen, which an instance does not have, and Unity is meant for
/// that screen.
pub(crate) const MACHINE_ONLY: &[&str] = &["gpu-desktop", "unity"];

/// Check a picked version for a component; only versioned components take one.
fn valid_version(id: &str, v: &str) -> Result<(), String> {
    match id {
        "node" => valid_node_version(v),
        "java" => valid_java_version(v),
        _ => match recipe(id) {
            Some(r) => Err(format!("{} has no versions to pick from.", r.name)),
            None => Err(format!("Mango doesn't know a component called \"{id}\".")),
        },
    }
}

/// Build the install script for `ids` (with their requirements) in `instance`, with the
/// `versions` picked for some of them (none: the default, or what is installed on an update).
pub(crate) fn install_plan(host: &EnvHost, instance: &str, ids: &[String], versions: &Versions) -> Result<InstallPlan, String> {
    install_plan_with(host, instance, ids, versions, None, "")
}

/// [`install_plan`], with the Unity Editor to install along with Unity Hub (none: the Hub alone, or
/// what is there on an update), and `after_base` (a constant bash snippet) run right after the base
/// system: setting a machine up authorizes Mango's key for the agent user there (`machine`).
pub(crate) fn install_plan_with(
    host: &EnvHost,
    instance: &str,
    ids: &[String],
    versions: &Versions,
    unity: Option<&UnityEditor>,
    after_base: &str,
) -> Result<InstallPlan, String> {
    valid_instance(instance)?;
    if host.machine.is_some() && ids.iter().any(|id| id == "lore-server") {
        // On a machine it listens on the machine's own addresses: set up with its address, port and sign-in.
        return Err("On a single machine, set the Lore server up from the machine's page: it asks where it listens and who may sign in.".into());
    }
    if host.machine.is_none() {
        if let Some(r) = ids.iter().filter_map(|id| recipe(id)).find(|r| MACHINE_ONLY.contains(&r.id)) {
            return Err(format!("{} installs on a single machine only (it uses the machine's own screen), not in an Incus or shared environment.", r.name));
        }
    }
    for (a, b) in EXCLUSIVE {
        if ids.iter().any(|id| id == a) && ids.iter().any(|id| id == b) {
            let name = |id: &str| recipe(id).map_or(String::new(), |r| r.name.to_string());
            return Err(format!("Pick either {} or {}: they use the same ports.", name(a), name(b)));
        }
    }
    for (id, v) in versions {
        valid_version(id, v)?;
    }
    if let Some(u) = unity {
        check_unity(u)?;
    }
    let recipes = resolve(ids)?;
    let tailscale = recipes.iter().any(|r| r.id == "tailscale");
    let nesting = recipes.iter().any(|r| r.id == "docker");
    let mut s = String::from("set -Eeuo pipefail\n");
    let mut key_file = None;
    if tailscale {
        let ts = host.tailscale.as_ref();
        let tags = ts.map(|t| t.tags.clone()).unwrap_or_default();
        for t in &tags {
            valid_tag(t)?;
        }
        // The key file lives on a master; a joined environment has none.
        key_file = ts
            .and_then(|t| t.auth_key_file.clone())
            .filter(|k| !k.trim().is_empty() && host.single().is_none());
        if let Some(k) = &key_file {
            valid_master_path(k)?;
        }
        s.push_str(&format!("MANGO_TS_HOSTNAME={}\n", ssh::quote(instance)));
        s.push_str(&format!("MANGO_TS_TAGS={}\n", ssh::quote(&tags.join(","))));
    }
    for r in &recipes {
        if let Some(var) = r.version_var {
            let v = versions.get(r.id).map(String::as_str).unwrap_or("");
            s.push_str(&format!("{var}={}\n", ssh::quote(v)));
        }
    }
    if recipes.iter().any(|r| r.id == "unity") {
        let u = unity.cloned().unwrap_or_default();
        s.push_str(&format!("MANGO_UNITY_VERSION={}\n", ssh::quote(&u.version)));
        s.push_str(&format!("MANGO_UNITY_CHANGESET={}\n", ssh::quote(&u.changeset)));
        s.push_str(&format!("MANGO_UNITY_MODULES={}\n", ssh::quote(&u.modules.join(" "))));
    }
    s.push_str(BASICS);
    s.push_str(HEADER);
    s.push_str(SCREENSHOT);
    if recipes.iter().any(|r| r.id == "lore" || r.id == "lore-server") {
        s.push_str(LORE_COMMON);
    }
    for r in &recipes {
        s.push_str(r.script);
        if r.id == "base" {
            s.push_str(after_base);
        }
    }
    s.push_str(FOOTER);
    Ok(InstallPlan { script: s, tailscale, key_file, nesting })
}

/// The values `MASTER_INSTALL` reads, as positional arguments: T SCRIPT (packed) KEY TUN NEST.
pub(crate) fn master_install_args(target: &str, plan: &InstallPlan) -> Vec<String> {
    vec![
        target.to_string(),
        ssh::packed(&plan.script),
        plan.key_file.clone().unwrap_or_default(),
        if plan.tailscale { "1".into() } else { String::new() },
        if plan.nesting { "1".into() } else { String::new() },
    ]
}

/// Runs the packed install script it is given (`$1`) in a host without a master (bash, as root).
const UNPACK_AND_RUN: &str = r##"S=$(printf '%s' "$1" | base64 -d | gzip -dc) \
  || { printf '\nMango: the install script did not arrive whole (this needs base64 and gzip). Run it again.\n' >&2; exit 1; }
exec bash -c "$S"
"##;

/// The remote argv (for `ssh::argv`) installing `plan` into `instance`.
pub(crate) fn install_remote(host: &EnvHost, instance: &str, plan: &InstallPlan) -> Result<Vec<String>, String> {
    if host.single().is_some() {
        // Packed, as on a master: everything at once does not fit a Windows command line as it is.
        let inner = ["bash".to_string(), "-c".into(), UNPACK_AND_RUN.into(), "mango-install".into(), ssh::packed(&plan.script)];
        return ssh::in_instance(host, instance, ssh::Mode::Tty, &inner);
    }
    let script = format!("{MASTER_PRELUDE}T=$1 SCRIPT=$2 KEY=$3 TUN=$4 NEST=$5\n{MASTER_INSTALL}");
    let mut a = vec!["sh".to_string(), "-c".into(), script, "mango-install".into()];
    a.extend(master_install_args(&ssh::target(host, instance), plan));
    Ok(a)
}

/* ---------- probing what is installed ---------- */

/// Prints `id<TAB>raw version` for each installed component (POSIX sh, as root).
///
/// `gh.auth` and `glab.auth` list who the tools are signed in as (`host user,host user`), read from their
/// config files: only host names, user names and whether a token is there, never the token. `none`: nowhere.
const PROBE: &str = r##"row() { [ -n "$2" ] && printf '%s\t%s\n' "$1" "$2"; return 0; }
first() { head -n 1 | tr -d '\r'; }
ag() { runuser -u agent -- env HOME=/home/agent USER=agent LOGNAME=agent bash -lc "cd ~ 2>/dev/null; $1" 2>/dev/null | first; }
# acc INDENT FILE: the servers a gh or glab config file has a sign-in for (INDENT: how deep it lists them).
acc() {
  a=
  [ -r "$2" ] && a=$(awk -v b="$1" '
    function done() { if (s != "" && (t || (!b && u != ""))) printf "%s%s %s", (n++ ? "," : ""), s, u }
    { match($0, /[^ ]/); d = RSTART - 1; gsub(/["\r]/, "") }
    /^ *#/ || !NF { next }
    b && !d { h = ($1 == "hosts:"); next }
    b && !h { next }
    d == b { done(); s = $1; sub(/:$/, "", s); t = 0; u = ""; next }
    d > b + 4 { next }
    ($1 == "token:" || $1 == "oauth_token:") && NF > 1 && $NF != "!!null" { t = 1 }
    $1 == "user:" { u = $2 }
    END { done() }' "$2" 2>/dev/null)
  printf '%s' "${a:-none}"
}
PRETTY_NAME=
[ -r /etc/os-release ] && . /etc/os-release
if id -u agent >/dev/null 2>&1 && [ -d /home/agent/work ] && command -v git >/dev/null 2>&1; then
  row base "${PRETTY_NAME:-installed}"
  row claude "$(ag 'command -v claude >/dev/null && claude --version')"
  row codex "$(ag 'command -v codex >/dev/null && codex --version')"
  row opencode "$(ag 'command -v opencode >/dev/null && opencode --version')"
fi
command -v node >/dev/null 2>&1 && row node "$(node --version 2>/dev/null | first)"
if [ -d /home/agent/.sdkman/candidates/java/current ]; then
  j=$(readlink /home/agent/.sdkman/candidates/java/current 2>/dev/null || true)
  j=${j%/}
  row java "${j##*/}"
  [ -n "$j" ] || row java installed
fi
if command -v gh >/dev/null 2>&1; then
  row gh "$(gh --version 2>/dev/null | first)"
  row gh.auth "$(acc 0 /home/agent/.config/gh/hosts.yml)"
fi
[ -x /usr/local/bin/lore ] && row lore "$(/usr/local/bin/lore --version 2>/dev/null | first)"
if [ -x /usr/local/bin/loreserver ] && [ -f /etc/systemd/system/lore.service ]; then
  row lore-server "$(/usr/local/bin/loreserver --version 2>/dev/null | first)"
  row lore-server.state "$(systemctl is-active lore.service 2>/dev/null | first)"
elif command -v docker >/dev/null 2>&1 && docker container inspect mango-lore >/dev/null 2>&1; then
  # A single machine's Lore server in Docker (lore_machines): Epic's image, pinned.
  row lore-server docker
  [ "$(docker container inspect -f '{{.State.Running}}' mango-lore 2>/dev/null)" = true ] && row lore-server.state active
fi
if command -v glab >/dev/null 2>&1; then
  row glab "$(GLAB_CHECK_UPDATE=false glab --version 2>/dev/null | first)"
  row glab.auth "$(acc 4 /home/agent/.config/glab-cli/config.yml)"
fi
if [ -x /usr/local/bin/mango-chromium-mcp ]; then
  v=$(/usr/local/lib/mango/chromium --version 2>/dev/null | first)
  row chromium "${v:-installed}"
fi
if [ -f /etc/systemd/system/mango-vnc.service ] && [ -f /etc/systemd/system/mango-novnc.service ] && command -v Xvnc >/dev/null 2>&1; then
  row desktop "$(dpkg-query -W -f='${Version}' xfce4-session 2>/dev/null || echo installed)"
fi
if [ -f /etc/systemd/system/mango-x11vnc.service ] && command -v x11vnc >/dev/null 2>&1; then
  v=$(nvidia-smi --query-gpu=driver_version --format=csv,noheader 2>/dev/null | first)
  row gpu-desktop "${v:-installed}"
fi
if dpkg-query -W -f='${Status}' unityhub 2>/dev/null | grep -q ' installed$'; then
  row unity "$(dpkg-query -W -f='${Version}' unityhub 2>/dev/null || echo installed)"
  # Editors in the Hub's own folder, and in the one set with install-path --set.
  eds=
  for d in /home/agent/Unity/Hub/Editor "$(sed -n 's/^ *"\(.*\)" *$/\1/p' /home/agent/.config/UnityHub/secondaryInstallPath.json 2>/dev/null)"; do
    [ -n "$d" ] && [ -d "$d" ] || continue
    for e in "$d"/*/Editor/Unity; do
      [ -x "$e" ] || continue
      v=${e%/Editor/Unity}
      case " $eds " in *" ${v##*/} "*) ;; *) eds="$eds ${v##*/}" ;; esac
    done
  done
  row unity.editors "$eds"
fi
command -v docker >/dev/null 2>&1 && row docker "$(docker --version 2>/dev/null | first)"
if command -v tailscale >/dev/null 2>&1; then
  row tailscale "$(tailscale version 2>/dev/null | first)"
  if tailscale status --json 2>/dev/null | grep -q '"BackendState": *"Running"'; then
    row tailscale.auth "- $(tailscale ip -4 2>/dev/null | first)"
  else
    row tailscale.auth none
  fi
fi
exit 0
"##;

/// The version number in a CLI's `--version` line (`v22.1.0`, `gh version 2.62.0 (…)`).
fn version_token(raw: &str) -> Option<String> {
    raw.split_whitespace()
        .map(|t| t.trim_start_matches('v').trim_end_matches(','))
        .find(|t| t.chars().next().is_some_and(|c| c.is_ascii_digit()))
        .map(String::from)
}

/// A Debian package version without epoch and revision: `1:4.18.3-1ubuntu1` -> `4.18.3`.
fn upstream_version(v: &str) -> String {
    let v = v.split_once(':').map_or(v, |(_, rest)| rest);
    v.rsplit_once('-').map_or(v, |(up, _)| up).to_string()
}

/// A Unity version's numbers, to sort by: `2022.3.9f1` before `2022.3.10f1`.
fn unity_order(v: &str) -> Vec<u32> {
    v.split(|c: char| !c.is_ascii_digit()).filter_map(|p| p.parse().ok()).collect()
}

/// A tool's `….auth` row: `none`, or `host user,host user` (`-` for no server, and the user may be missing).
fn parse_sign_ins(raw: &str) -> Vec<EnvSignIn> {
    let plain = |s: &str, extra: &str| s.len() <= 100 && s.chars().all(|c| c.is_ascii_alphanumeric() || extra.contains(c));
    if raw == "none" {
        return Vec::new();
    }
    raw.split(',')
        .filter_map(|one| {
            let mut words = one.split_whitespace();
            let host = words.next()?;
            Some(EnvSignIn {
                host: Some(host).filter(|h| *h != "-" && plain(h, ".-:")).map(String::from),
                account: words.next().filter(|u| plain(u, "._-@:")).map(String::from),
            })
        })
        .collect()
}

/// Turn the probe's output into the full component list.
pub(crate) fn parse_probe(out: &str) -> Vec<EnvComponent> {
    let found: Vec<(&str, &str)> =
        out.lines().filter_map(|l| l.split_once('\t')).map(|(k, v)| (k.trim(), v.trim())).collect();
    RECIPES
        .iter()
        .map(|r| {
            let raw = found.iter().find(|(k, _)| *k == r.id).map(|(_, v)| *v);
            let version = raw.and_then(|v| match r.id {
                "base" | "java" => Some(v.to_string()).filter(|v| v != "installed"),
                "desktop" | "unity" => Some(upstream_version(v)).filter(|v| v != "installed"),
                // `lore 0.14.0+2389`: the release, without its build number.
                "lore" | "lore-server" => version_token(v).map(|t| t.split('+').next().unwrap_or_default().to_string()),
                _ => version_token(v),
            });
            let state_key = format!("{}.state", r.id);
            let running = (r.id == "lore-server" && raw.is_some())
                .then(|| found.iter().any(|(k, v)| *k == state_key && *v == "active"));
            let mut editors: Vec<String> = match (r.id, raw) {
                ("unity", Some(_)) => found
                    .iter()
                    .filter(|(k, _)| *k == "unity.editors")
                    .flat_map(|(_, v)| v.split_whitespace())
                    .filter(|v| valid_unity_version(v).is_ok())
                    .map(String::from)
                    .collect(),
                _ => Vec::new(),
            };
            editors.sort_by_key(|v| std::cmp::Reverse(unity_order(v)));
            editors.dedup();
            let auth_key = format!("{}.auth", r.id);
            let sign_ins = raw.and_then(|_| found.iter().find(|(k, _)| *k == auth_key)).map(|(_, v)| parse_sign_ins(v));
            EnvComponent {
                id: r.id.into(),
                name: r.name.into(),
                description: r.description.into(),
                installed: raw.is_some(),
                version,
                requires: r.requires.iter().map(|s| s.to_string()).collect(),
                versioned: r.version_var.is_some(),
                running,
                editors,
                sign_ins,
            }
        })
        .collect()
}

/// A readable message for `incus exec` failing on an instance that is not up.
pub(crate) fn exec_error(instance: &str, e: String) -> String {
    let lower = e.to_lowercase();
    if lower.contains("vm agent") {
        format!("{instance} is still starting (its VM agent is not up yet). Try again in a moment.")
    } else if lower.contains("instance is not running") || lower.contains("isn't running") {
        format!("{instance} is not running. Start it first.")
    } else if lower.contains("not found") {
        format!("{instance} no longer exists on this server.")
    } else {
        e
    }
}

#[tauri::command]
pub async fn env_components(app: AppHandle, host_id: String, instance: String) -> Result<Vec<EnvComponent>, String> {
    super::blocking(move || {
        valid_instance(&instance)?;
        let host = hosts::get(&app, &host_id)?;
        let inner = ["sh".to_string(), "-c".into(), PROBE.into()];
        let remote = ssh::in_instance(&host, &instance, ssh::Mode::Batch, &inner)?;
        let out = ssh::run(&host, &remote, Duration::from_secs(60)).map_err(|e| exec_error(&instance, e))?;
        Ok(for_host(&host, parse_probe(&out)))
    })
    .await
}

/// The components `host` can have: a single machine's own screen is not an Incus instance's.
pub(crate) fn for_host(host: &EnvHost, list: Vec<EnvComponent>) -> Vec<EnvComponent> {
    list.into_iter().filter(|c| host.machine.is_some() || !MACHINE_ONLY.contains(&c.id.as_str())).collect()
}

#[tauri::command]
pub async fn env_install(
    app: AppHandle,
    state: State<'_, crate::pty::PtyState>,
    host_id: String,
    instance: String,
    components: Vec<String>,
    versions: Option<Versions>,
    unity: Option<UnityEditor>,
    cols: u16,
    rows: u16,
) -> Result<String, String> {
    if components.is_empty() {
        return Err("Pick at least one component to install.".into());
    }
    let host = hosts::get(&app, &host_id)?;
    let plan = install_plan_with(&host, &instance, &components, &versions.unwrap_or_default(), unity.as_ref(), "")?;
    let argv = ssh::argv(&host, ssh::Mode::Tty, &install_remote(&host, &instance, &plan)?)?;
    crate::pty::start(app, &state, None, cols, rows, Some(argv), &[])
}

/* ---------- the versions Node.js and Java offer ---------- */

/// One version a component can install.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvVersion {
    /// What the install takes (`versions` in `env_install`): `22.11.0`, or an SDKMAN identifier.
    pub id: String,
    /// The version as people read it: `22.11.0`, `21.0.5`.
    pub version: String,
    /// What it belongs to: the release line (`Node.js 22`) or Java's vendor (`Temurin`).
    pub group: String,
    /// A short note: Node.js's LTS name, or a Java build's flavour (`JavaFX`, `CRaC`).
    pub note: Option<String>,
    /// The day it came out (`2024-10-28`), when known.
    pub date: Option<String>,
    /// What the install takes when no version is picked.
    pub default: bool,
}

const NODE_INDEX: &str = "https://nodejs.org/dist/index.json";
const SDKMAN_JAVA_LIST: &str = "https://api.sdkman.io/2/candidates/java/linuxx64/versions/list?installed=";
const SDKMAN_JAVA_DEFAULT: &str = "https://api.sdkman.io/2/candidates/default/java";

#[derive(Deserialize)]
struct NodeRelease {
    version: String,
    #[serde(default)]
    date: Option<String>,
    #[serde(default)]
    files: Vec<String>,
    /// `false`, or the LTS line's name.
    #[serde(default)]
    lts: serde_json::Value,
}

/// nodejs.org's `index.json` (newest first) as versions: stable releases with a Linux x64 build.
/// The newest LTS is the default, as in the install script.
pub(crate) fn parse_node_index(json: &str) -> Result<Vec<EnvVersion>, String> {
    let releases: Vec<NodeRelease> =
        serde_json::from_str(json).map_err(|e| format!("nodejs.org sent a version list Mango can't read ({e})."))?;
    let mut out: Vec<EnvVersion> = releases
        .into_iter()
        .filter_map(|r| {
            let v = r.version.strip_prefix('v')?.to_string();
            if valid_node_version(&v).is_err() || v.split('.').count() != 3 || !r.files.iter().any(|f| f == "linux-x64") {
                return None;
            }
            let major = v.split('.').next().unwrap_or_default().to_string();
            let lts = r.lts.as_str().map(|n| format!("LTS {n}"));
            Some(EnvVersion { id: v.clone(), version: v, group: format!("Node.js {major}"), note: lts, date: r.date, default: false })
        })
        .collect();
    if let Some(first_lts) = out.iter_mut().find(|v| v.note.is_some()) {
        first_lts.default = true;
    }
    Ok(out)
}

/// SDKMAN's Java list (the table `sdk list java` prints) as versions, in its order (by vendor,
/// newest first). The vendor column is only filled on each vendor's first row.
pub(crate) fn parse_sdkman_java(text: &str, default: &str) -> Vec<EnvVersion> {
    let mut vendor = String::new();
    let mut out = Vec::new();
    for line in text.lines() {
        let cols: Vec<&str> = line.split('|').map(str::trim).collect();
        if cols.len() < 4 {
            continue;
        }
        let (first, version, id) = (cols[0], cols[2], cols[cols.len() - 1]);
        if first == "Vendor" {
            continue;
        }
        if !first.is_empty() {
            vendor = first.to_string();
        }
        if vendor.is_empty() || version.is_empty() || valid_java_version(id).is_err() {
            continue;
        }
        let lower = version.to_ascii_lowercase();
        let note = if lower.contains("-fx") || lower.contains(".fx") {
            Some("JavaFX")
        } else if lower.contains("crac") {
            Some("CRaC")
        } else if lower.contains("ea") {
            Some("Early access")
        } else {
            None
        };
        out.push(EnvVersion {
            id: id.to_string(),
            version: version.to_string(),
            group: vendor.clone(),
            note: note.map(String::from),
            date: None,
            default: id == default,
        });
    }
    out
}

async fn fetch_text(client: &reqwest::Client, url: &str, what: &str) -> Result<String, String> {
    let unreachable = |e: reqwest::Error| format!("Could not reach {what} to list its versions. Check this computer's connection. ({e})");
    let res = client.get(url).send().await.map_err(unreachable)?;
    if !res.status().is_success() {
        return Err(format!("{what} answered {} when asked for its versions. Try again later.", res.status()));
    }
    res.text().await.map_err(unreachable)
}

/// The versions `component` can install (Node.js or Java), newest first, read from the source
/// the install script uses. Nothing here touches an environment.
#[tauri::command]
pub async fn env_versions(component: String) -> Result<Vec<EnvVersion>, String> {
    if !matches!(component.as_str(), "node" | "java") {
        return Err(match recipe(&component) {
            Some(r) => format!("{} has no versions to pick from.", r.name),
            None => format!("Mango doesn't know a component called \"{component}\"."),
        });
    }
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let client = reqwest::Client::builder()
        .user_agent(concat!("Mango/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|e| format!("Could not list the versions: {e}"))?;
    if component == "node" {
        let json = fetch_text(&client, NODE_INDEX, "nodejs.org").await?;
        return parse_node_index(&json);
    }
    let list = fetch_text(&client, SDKMAN_JAVA_LIST, "SDKMAN").await?;
    // Only marks a row: without it the list is still whole.
    let default = fetch_text(&client, SDKMAN_JAVA_DEFAULT, "SDKMAN").await.unwrap_or_default();
    let out = parse_sdkman_java(&list, default.trim());
    if out.is_empty() {
        return Err("SDKMAN sent a Java list Mango can't read. Try again later.".into());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::envs::EnvTailscale;

    fn host(ts: Option<EnvTailscale>) -> EnvHost {
        EnvHost {
            id: "h".into(),
            name: "Lab".into(),
            ssh: "me@lab".into(),
            port: None,
            identity_file: None,
            incus_remote: Some("os1".into()),
            tailscale: ts,
            public_address: None,
            direct: None,
            machine: None,
        }
    }

    fn ids(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    fn order(v: &[&str]) -> Vec<&'static str> {
        resolve(&ids(v)).unwrap().iter().map(|r| r.id).collect()
    }

    #[test]
    fn table_is_in_dependency_order() {
        for (i, r) in RECIPES.iter().enumerate() {
            for req in r.requires {
                let at = RECIPES.iter().position(|x| x.id == *req).expect(req);
                assert!(at < i, "{} requires {req}, listed later", r.id);
            }
        }
    }

    #[test]
    fn resolves_requirements() {
        assert_eq!(order(&["claude"]), ["base", "claude"]);
        assert_eq!(order(&["tailscale", "claude", "base", "claude"]), ["base", "claude", "tailscale"]);
        assert_eq!(order(&["desktop", "gh", "node", "codex"]), ["base", "node", "gh", "codex", "desktop"]);
        assert_eq!(order(&["claude", "glab", "gh"]), ["base", "gh", "glab", "claude"]);
        assert!(order(&[]).is_empty());
        let e = resolve(&ids(&["claude", "rm -rf"])).err().unwrap();
        assert!(e.contains("rm -rf"), "{e}");
    }

    #[test]
    fn script_holds_what_was_asked() {
        let p = install_plan(&host(None), "dev", &ids(&["desktop"]), &Versions::new()).unwrap();
        assert!(p.script.starts_with("set -Eeuo pipefail\n"));
        assert!(p.script.contains("useradd --create-home --home-dir /home/agent"));
        assert!(p.script.contains("mango-vnc.service") && p.script.contains("mango-novnc.service"));
        assert!(p.script.contains("-rfbport 5901") && p.script.contains("127.0.0.1:6080 127.0.0.1:5901"));
        assert!(!p.script.contains("claude.ai/install.sh"));
        assert!(!p.tailscale && p.key_file.is_none());
        assert!(!p.script.contains("MANGO_TS_"));
        // The base script must come before the desktop's.
        assert!(p.script.find("useradd").unwrap() < p.script.find("mango-vnc.service").unwrap());
    }

    #[test]
    fn chromium_installs_with_node_and_registers_the_mcp_server() {
        assert_eq!(order(&["chromium"]), ["base", "node", "chromium"]);
        // Asked together, the agents come first, so the Chromium step registers with both.
        assert_eq!(order(&["chromium", "opencode", "codex", "claude"]), ["base", "node", "claude", "codex", "opencode", "chromium"]);
        let p = install_plan(&host(None), "dev", &ids(&["chromium"]), &Versions::new()).unwrap();
        assert!(p.script.contains("@playwright/mcp@latest"));
        assert!(p.script.contains("install --with-deps chromium"));
        assert!(p.script.contains("--browser chromium --headless --isolated"));
        assert!(p.script.contains("claude mcp add --scope user chromium -- /usr/local/bin/mango-chromium-mcp"));
        assert!(p.script.contains("[mcp_servers.chromium]"));
        assert!(p.script.contains("picture_note /home/agent/.claude/CLAUDE.md"));
        assert!(p.script.contains("picture_note /home/agent/.codex/AGENTS.md"));
        assert!(p.script.contains("picture_note /home/agent/.config/opencode/AGENTS.md"));
        assert!(p.script.contains(r#"jpath='["mcp","servers","chromium"]'"#));
        // Node's script runs before Chromium's, and the register helper is defined before both.
        assert!(p.script.find("nodejs.org/dist/index.json").unwrap() < p.script.find("@playwright/mcp").unwrap());
        assert!(p.script.find("register_chromium() {").unwrap() < p.script.find("nodejs.org/dist/index.json").unwrap());
        // Claude Code and Codex installed later still pick it up.
        let p = install_plan(&host(None), "dev", &ids(&["claude"]), &Versions::new()).unwrap();
        assert!(p.script.contains("claude --version'\nregister_chromium\n"));
        let o = install_plan(&host(None), "dev", &ids(&["opencode"]), &Versions::new()).unwrap();
        assert!(o.script.contains("opencode.ai/v2/install | bash -s -- --no-modify-path"));
        assert!(o.script.contains("ln -sfn ~/.opencode/bin/opencode ~/.local/bin/opencode"));
        assert!(o.script.contains("opencode --version'\nregister_chromium\n"));
        assert!(!p.script.contains("@playwright/mcp"));
    }

    #[test]
    fn desktops_bring_the_screenshot_plugin() {
        let files: [(&str, &str); 4] = [
            ("plugin.json", include_str!("../../../claude-plugins/screenshot/.claude-plugin/plugin.json")),
            ("hooks.json", include_str!("../../../claude-plugins/screenshot/hooks/hooks.json")),
            ("register.tsx", include_str!("../../../claude-plugins/screenshot/hooks/register.tsx")),
            ("mango-screenshot", include_str!("../../../claude-plugins/screenshot/bin/mango-screenshot")),
        ];
        for (name, text) in files {
            // Each lands whole in its heredoc: it ends a line, and never holds the end marker.
            assert!(text.ends_with('\n'), "{name} must end with a newline");
            assert!(!text.lines().any(|l| l.trim_end_matches('\r') == "MANGO_PLUGIN_EOF"), "{name}");
            assert!(SCREENSHOT.contains(text), "{name}");
        }
        for (target, ids_) in [(host(None), ids(&["desktop"])), (machine(), ids(&["gpu-desktop"]))] {
            let p = install_plan(&target, "dev", &ids_, &Versions::new()).unwrap();
            assert!(p.script.contains("apt_install x11-apps x11-utils python3 python3-pil $gnome"));
            assert!(p.script.contains("install_screenshot\necho \"The"), "installed once the desktop runs");
            assert!(p.script.find("install_screenshot() {").unwrap() < p.script.find("install_screenshot\necho").unwrap());
        }
        // Claude Code installed later still gets it, and adds it in place for every session.
        let p = install_plan(&host(None), "dev", &ids(&["claude"]), &Versions::new()).unwrap();
        assert!(p.script.contains("register_chromium\nregister_screenshot\n"));
        assert!(p.script.contains(
            "claude plugin marketplace add /usr/local/share/mango/claude-plugins && claude plugin install screenshot@mango --scope user"
        ));
        assert!(SCREENSHOT.contains("SHOT_DIR=/usr/local/share/mango/claude-plugins\n"));
        assert!(!p.script.contains("install_screenshot\necho"));
    }

    #[test]
    fn docker_installs_from_its_repository_and_asks_for_nesting() {
        assert_eq!(order(&["docker"]), ["base", "docker"]);
        let p = install_plan(&host(None), "dev", &ids(&["docker"]), &Versions::new()).unwrap();
        assert!(p.nesting && !p.tailscale);
        assert!(p.script.contains("https://download.docker.com/linux/$os $codename stable"));
        assert!(p.script.contains("docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin"));
        assert!(p.script.contains("usermod -aG docker agent"));
        assert!(p.script.find("useradd").unwrap() < p.script.find("download.docker.com").unwrap());
        let remote = install_remote(&host(None), "dev", &p).unwrap();
        assert_eq!(remote[8], "1");
        assert!(remote[2].contains("security.nesting=true security.syscalls.intercept.mknod=true"));
        assert!(!install_plan(&host(None), "dev", &ids(&["node"]), &Versions::new()).unwrap().nesting);
    }

    #[test]
    fn glab_installs_a_pinned_checked_package() {
        assert_eq!(order(&["glab"]), ["base", "glab"]);
        let p = install_plan(&host(None), "dev", &ids(&["glab"]), &Versions::new()).unwrap();
        assert!(p.script.contains("glab_v=1.131.0\n"));
        assert!(p.script.contains("https://gitlab.com/gitlab-org/cli/-/releases/v$glab_v/downloads/$glab_file"));
        // One sum per architecture, each a full SHA-256, checked before anything is installed.
        for arch in ["amd64", "arm64"] {
            let line = p.script.lines().find(|l| l.trim_start().starts_with(&format!("{arch}) glab_sum="))).expect(arch);
            let sum = line.split('=').nth(1).unwrap().trim_end_matches(" ;;");
            assert!(sum.len() == 64 && sum.bytes().all(|b| b.is_ascii_hexdigit()), "{line}");
        }
        assert!(p.script.find("sha256sum -c --quiet").unwrap() < p.script.find("apt_install \"$glab_tmp/$glab_file\"").unwrap());
        assert!(p.script.find("useradd").unwrap() < p.script.find("glab_v=").unwrap());
        assert!(!p.nesting && !p.tailscale);
    }

    #[test]
    fn lore_installs_pinned_checked_releases() {
        assert_eq!(order(&["lore-server"]), ["base", "lore-server"]);
        assert_eq!(order(&["lore-server", "lore", "claude"]), ["base", "lore", "lore-server", "claude"]);
        let p = install_plan(&host(None), "lore", &ids(&["lore", "lore-server"]), &Versions::new()).unwrap();
        // The shared part comes once, after the header and before both scripts.
        assert_eq!(p.script.matches("lore_get() {").count(), 1);
        assert!(p.script.find("need_systemd() {").unwrap() < p.script.find("lore_get() {").unwrap());
        assert!(p.script.find("lore_get() {").unwrap() < p.script.find("lore_get lore\n").unwrap());
        assert!(p.script.contains("LORE_V=0.14.0\n"));
        assert!(p.script.contains("https://github.com/EpicGames/lore/releases/download/v$LORE_V/$file"));
        assert!(p.script.contains("file=\"$1-v$LORE_V-$arch-unknown-linux-gnu.tar.gz\""));
        // A full SHA-256 per binary and architecture, checked before anything is unpacked.
        for name in ["lore", "loreserver"] {
            for arch in ["x86_64", "aarch64"] {
                let key = format!("{name}-{arch}) sum=");
                let line = p.script.lines().find(|l| l.trim_start().starts_with(&key)).expect(&key);
                let sum = line.split('=').nth(1).unwrap().trim_end_matches(" ;;");
                assert!(sum.len() == 64 && sum.bytes().all(|b| b.is_ascii_hexdigit()), "{line}");
            }
        }
        assert!(p.script.find("sha256sum -c --quiet").unwrap() < p.script.find("tar -xzf \"$lore_tmp").unwrap());
        // The server: its own user, data and settings Mango keeps apart from the owner's, a service that restarts.
        for want in [
            "useradd --system --user-group --home-dir /var/lib/lore",
            "put /etc/lore/config/mango.toml 0644",
            "path = \"/var/lib/lore/store\"",
            "if [ ! -e /etc/lore/config/local.toml ]; then",
            "Environment=LORE_ENV=mango",
            "Environment=LORE_CONFIG_PATH=/etc/lore/config",
            "Restart=always",
            "User=lore",
            "systemctl enable lore.service",
        ] {
            assert!(p.script.contains(want), "{want}");
        }
        assert!(!p.script.contains("/tmp/lore-server"), "the store must not be in /tmp");
        // Neither Lore script is in a plan without them.
        let p = install_plan(&host(None), "dev", &ids(&["claude"]), &Versions::new()).unwrap();
        assert!(!p.script.contains("lore_get") && !p.script.contains("LORE_V"));
    }

    #[test]
    fn lore_probe() {
        let c = parse_probe("lore\tlore 0.14.0+2389\nlore-server\tloreserver 0.14.0\nlore-server.state\tactive\n");
        let get = |id: &str| c.iter().find(|x| x.id == id).unwrap().clone();
        assert_eq!(get("lore").version.as_deref(), Some("0.14.0"));
        assert_eq!(get("lore").running, None);
        assert_eq!(get("lore-server").version.as_deref(), Some("0.14.0"));
        assert_eq!(get("lore-server").running, Some(true));
        assert_eq!(get("lore-server").requires, ["base"]);
        let c = parse_probe("lore-server\tloreserver 0.14.0\nlore-server.state\tfailed\n");
        assert_eq!(c.iter().find(|x| x.id == "lore-server").unwrap().running, Some(false));
        let c = parse_probe("");
        let s = c.iter().find(|x| x.id == "lore-server").unwrap();
        assert!(!s.installed && s.running.is_none());
        // The state row is not a component of its own.
        assert!(!c.iter().any(|x| x.id.ends_with(".state")));
    }

    /// Every component's script, and the probe, parse as the shell that runs them (`bash -n`,
    /// `sh -n`). Skipped where there is no such shell (Windows).
    #[test]
    fn scripts_parse() {
        let check = crate::bin::assert_parses;
        let all = incus_all();
        let ts = EnvTailscale { tags: vec!["tag:mango".into()], auth_key_file: None };
        let p = install_plan(&host(Some(ts)), "dev", &all, &Versions::new()).unwrap();
        check("bash", &p.script);
        // A machine's: the GPU desktop instead of the desktop, and Unity with an Editor.
        let p = install_plan_with(&machine(), "box", &machine_all(), &Versions::new(), Some(&editor()), "").unwrap();
        check("bash", &p.script);
        check("sh", PROBE);
        check("sh", &format!("{MASTER_PRELUDE}{MASTER_INSTALL}"));
        check("bash", UNPACK_AND_RUN);
        // The helpers the GPU desktop writes, as they land on the machine.
        for (name, start, shell) in [
            ("mango-display", "put /usr/local/bin/mango-display 0755 <<'EOF' && changed=1", "sh"),
            ("gpu-desktop-vnc", "put /usr/local/lib/mango/gpu-desktop-vnc 0755 <<'EOF' && changed=1", "bash"),
        ] {
            check(shell, &heredoc(&p.script, start).unwrap_or_else(|| panic!("{name}")));
        }
    }

    /// A packed install script comes back whole and runs, on a master and without one. Skipped where
    /// there is no such shell; the script goes through stdin (MSYS shells re-parse a command line).
    #[test]
    fn packed_scripts_unpack_and_run() {
        use std::io::Write;
        let script = "x=\"it's\"\necho \"$x $((6 * 7))\"\n";
        let packed = ssh::packed(script);
        let master_unpack: String = MASTER_INSTALL.lines().take(2).map(|l| format!("{l}\n")).collect();
        for (shell, body) in [
            ("bash", format!("set -- '{packed}'\n{UNPACK_AND_RUN}")),
            ("sh", format!("{MASTER_PRELUDE}SCRIPT='{packed}'\n{master_unpack}printf '%s' \"$SCRIPT\" | bash\n")),
        ] {
            let Some(sh) = crate::bin::test_shell(shell) else { continue };
            let mut child = std::process::Command::new(sh)
                .arg("-s")
                .stdin(std::process::Stdio::piped())
                .stdout(std::process::Stdio::piped())
                .spawn()
                .unwrap();
            child.stdin.take().unwrap().write_all(body.as_bytes()).unwrap();
            let out = child.wait_with_output().unwrap();
            assert_eq!(String::from_utf8_lossy(&out.stdout).replace('\r', ""), "it's 42\n", "{shell}");
        }
    }

    /// The GPU desktop's edit of GDM's custom.conf, run on Ubuntu's own file: Xorg and the agent user's
    /// automatic login in [daemon], someone else's automatic login replaced, comments and other
    /// sections kept, and the same file again on a second run. Skipped without bash.
    #[test]
    fn gdm_settings_edit() {
        use std::io::Write;
        let Some(bash) = crate::bin::test_shell("bash") else { return };
        let start = GPU_DESKTOP.find("awk -v want=").unwrap();
        let end = start + GPU_DESKTOP[start..].find("' \"$gdm_conf\" | put").unwrap() + 1;
        let awk = &GPU_DESKTOP[start..end];
        let edit = |conf: &str| {
            let mut child = std::process::Command::new(&bash)
                .arg("-s")
                .stdin(std::process::Stdio::piped())
                .stdout(std::process::Stdio::piped())
                .spawn()
                .unwrap();
            let body = format!("{awk} <<'CONF'\n{conf}CONF\n");
            child.stdin.take().unwrap().write_all(body.as_bytes()).unwrap();
            String::from_utf8(child.wait_with_output().unwrap().stdout).unwrap().replace('\r', "")
        };
        let ubuntu = "# GDM configuration storage\n\n[daemon]\nAutomaticLoginEnable=true\nAutomaticLogin=someone\n\n\
                      # Uncomment the line below to force the login screen to use Xorg\n#WaylandEnable=false\n\n\
                      # Enabling automatic login\n#  AutomaticLoginEnable = true\n#  AutomaticLogin = user1\n\n[security]\n\n[xdmcp]\n";
        let once = edit(ubuntu);
        assert!(once.starts_with("# GDM configuration storage\n\n[daemon]\nWaylandEnable=false\nAutomaticLoginEnable=true\nAutomaticLogin=agent\n\n"), "{once}");
        assert!(!once.contains("someone") && once.contains("#WaylandEnable=false\n") && once.contains("#  AutomaticLogin = user1\n"));
        assert!(once.ends_with("[security]\n\n[xdmcp]\n"), "{once}");
        assert_eq!(edit(&once), once, "a second run changes nothing");
        // No [daemon] section at all: one is added.
        assert_eq!(edit("[security]\n"), "[security]\n[daemon]\nWaylandEnable=false\nAutomaticLoginEnable=true\nAutomaticLogin=agent\n");
    }

    /// The body of the heredoc that starts on the line `start` (up to its `EOF`).
    fn heredoc(script: &str, start: &str) -> Option<String> {
        let at = script.find(&format!("{start}\n"))? + start.len() + 1;
        let end = script[at..].find("\nEOF\n")?;
        Some(script[at..at + end + 1].to_string())
    }

    /// Every component an Incus environment can have at once (the GPU desktop is a machine's).
    fn incus_all() -> Vec<String> {
        RECIPES.iter().map(|r| r.id.to_string()).filter(|id| !MACHINE_ONLY.contains(&id.as_str())).collect()
    }

    /// Every component a machine can have at once: its Lore server is set up apart, and the GPU
    /// desktop takes the desktop's place.
    fn machine_all() -> Vec<String> {
        RECIPES.iter().map(|r| r.id.to_string()).filter(|id| id != "lore-server" && id != "desktop").collect()
    }

    fn machine() -> EnvHost {
        EnvHost {
            id: "m".into(),
            name: "Box".into(),
            ssh: "me@box".into(),
            incus_remote: None,
            machine: Some(crate::envs::EnvMachine {
                instance: "box".into(),
                key_file: "/k/m".into(),
                public_key: "ssh-ed25519 AAAA mango-machine:m".into(),
                password: false,
                lore: None,
            }),
            ..host(None)
        }
    }

    /// An environment joined from a share link: no master, no screen of its own.
    fn joined() -> EnvHost {
        let mut h = host(None);
        h.direct = Some(crate::envs::EnvDirect {
            instance: "dev".into(),
            host_key: String::new(),
            shared_from: "forge/dev".into(),
            share_id: "s".into(),
            expires_at: None,
        });
        h
    }

    fn editor() -> UnityEditor {
        UnityEditor { version: "6000.0.23f1".into(), changeset: "1c4764c07fb4".into(), modules: vec!["linux-il2cpp".into(), "android".into()] }
    }

    #[test]
    fn gpu_desktop_is_a_machines_and_replaces_the_desktop() {
        assert_eq!(order(&["gpu-desktop"]), ["base", "gpu-desktop"]);
        // Not in an Incus environment, nor in a joined one: neither has a screen of its own.
        let e = install_plan(&host(None), "dev", &ids(&["gpu-desktop"]), &Versions::new()).unwrap_err();
        assert!(e.contains("single machine"), "{e}");
        assert!(install_plan(&joined(), "dev", &ids(&["gpu-desktop"]), &Versions::new()).is_err());
        // Never both desktops at once: they serve on the same ports.
        let e = install_plan(&machine(), "box", &ids(&["desktop", "claude", "gpu-desktop"]), &Versions::new()).unwrap_err();
        assert!(e.contains("Desktop") && e.contains("GPU desktop"), "{e}");
        assert!(install_plan(&machine(), "box", &ids(&["desktop"]), &Versions::new()).is_ok());

        let p = install_plan(&machine(), "box", &ids(&["gpu-desktop"]), &Versions::new()).unwrap();
        let s = &p.script;
        // It checks the driver before it changes anything, and never installs one.
        let driver = s.find("nvidia-smi --query-gpu=name,driver_version").unwrap();
        assert!(driver < s.find("apt_install x11vnc").unwrap());
        assert!(driver < s.find("gdm_conf=/etc/gdm3/custom.conf").unwrap());
        assert!(s.contains("sudo apt install nvidia-driver-580") && !s.contains("apt_install nvidia") && !s.contains("apt_get install nvidia"));
        assert!(s.contains("\"ubuntu 22.04\"|\"ubuntu 24.04\")"));
        // GDM: Xorg, the agent user logged in by itself; the owner's file is kept once.
        assert!(s.contains("WaylandEnable=false\\nAutomaticLoginEnable=true\\nAutomaticLogin=agent"));
        assert!(s.contains("cp -p \"$gdm_conf\" \"$gdm_conf.mango-orig\""));
        // The same contract as the desktop: VNC on 127.0.0.1:5901 only, noVNC on 127.0.0.1:6080.
        assert!(s.contains("-localhost -noipv6 -rfbport 5901 -nopw"));
        assert!(s.contains("ExecStart=/usr/bin/websockify --web /usr/share/novnc 127.0.0.1:6080 127.0.0.1:5901"));
        assert!(s.contains("User=agent\nWorkingDirectory=/home/agent\nEnvironment=HOME=/home/agent USER=agent LOGNAME=agent\nExecStart=/usr/local/lib/mango/gpu-desktop-vnc"));
        // A screen drawn in software is refused.
        assert!(s.contains("*llvmpipe*") && s.contains("glxinfo -B"));
        assert!(s.contains("dummy plug"));
        // It switches the desktop off, and the desktop switches it off.
        assert!(s.contains("systemctl disable --now mango-vnc.service"));
        let p = install_plan(&host(None), "dev", &ids(&["desktop"]), &Versions::new()).unwrap();
        assert!(p.script.contains("systemctl disable --now mango-x11vnc.service"));
        // The base system's script comes first.
        let p = install_plan(&machine(), "box", &ids(&["gpu-desktop"]), &Versions::new()).unwrap();
        assert!(p.script.find("useradd").unwrap() < p.script.find("Checking the NVIDIA driver").unwrap());
    }

    #[test]
    fn unity_installs_the_hub_and_the_editor_picked() {
        assert_eq!(order(&["unity"]), ["base", "unity"]);
        assert_eq!(order(&["unity", "claude", "codex", "opencode"]), ["base", "claude", "codex", "opencode", "unity"]);
        // A single machine's only: never in an Incus environment or a joined one.
        let e = install_plan(&host(None), "dev", &ids(&["unity"]), &Versions::new()).unwrap_err();
        assert!(e.starts_with("Unity installs on a single machine only"), "{e}");
        assert!(install_plan_with(&host(None), "dev", &ids(&["unity"]), &Versions::new(), Some(&editor()), "").is_err());
        assert!(install_plan(&joined(), "dev", &ids(&["claude", "unity"]), &Versions::new()).is_err());
        assert!(install_plan(&joined(), "dev", &ids(&["claude"]), &Versions::new()).is_ok());
        // The Hub alone: from Unity's signed repository, and the variables empty.
        let p = install_plan(&machine(), "box", &ids(&["unity"]), &Versions::new()).unwrap();
        let s = &p.script;
        assert!(s.contains("https://hub.unity3d.com/linux/keys/public"));
        assert!(s.contains("signed-by=/etc/apt/keyrings/unityhub.gpg] https://hub.unity3d.com/linux/repos/deb stable main"));
        assert!(s.contains("apt_get install unityhub unity-cli"));
        // Hub 4 has no --headless commands: Unity's own command line installs Editors.
        assert!(!s.contains("--headless"));
        assert!(s.contains("MANGO_UNITY_VERSION=''\nMANGO_UNITY_CHANGESET=''\nMANGO_UNITY_MODULES=''\n"));
        assert!(s.find("MANGO_UNITY_VERSION=").unwrap() < s.find("say() {").unwrap());
        // Credentials never: no sign-in flags anywhere.
        for flag in ["-username", "-password", "--password", "-serial"] {
            assert!(!s.contains(flag), "{flag}");
        }
        // With an Editor: the checked values, quoted, before the scripts.
        let p = install_plan_with(&machine(), "box", &ids(&["unity"]), &Versions::new(), Some(&editor()), "").unwrap();
        assert!(p.script.contains("MANGO_UNITY_VERSION=6000.0.23f1\nMANGO_UNITY_CHANGESET=1c4764c07fb4\nMANGO_UNITY_MODULES='linux-il2cpp android'\n"));
        assert!(p.script.contains("unity_run \"unity install $uv -c $(printf %q \"$MANGO_UNITY_CHANGESET\")$mods --cm\""));
        assert!(p.script.contains("unity_run \"unity install-modules --editor-version $uv$mods --cm\""));
        // License questions are the user's to answer: never accepted for them.
        assert!(!p.script.contains("--accept-eula") && !p.script.contains("terms accept"));
        // An Editor for a plan without Unity is checked, then left out.
        let p = install_plan_with(&host(None), "dev", &ids(&["claude"]), &Versions::new(), Some(&editor()), "").unwrap();
        assert!(!p.script.contains("MANGO_UNITY") && !p.script.contains("unityhub"));
        // Bad values are refused, never interpolated.
        let bad = |f: &dyn Fn(&mut UnityEditor)| {
            let mut u = editor();
            f(&mut u);
            install_plan_with(&machine(), "box", &ids(&["unity"]), &Versions::new(), Some(&u), "").is_err()
        };
        assert!(bad(&|u| u.version = "6000.0.23f1; reboot".into()));
        assert!(bad(&|u| u.version = String::new()));
        assert!(bad(&|u| u.changeset = "$(id)".into()));
        assert!(bad(&|u| u.changeset = "1C4764C07FB4".into()));
        assert!(bad(&|u| u.modules = vec!["android --cm".into()]));
        assert!(bad(&|u| u.modules = vec!["vision-os".into()]));
        assert!(bad(&|u| u.modules = vec!["android".into(); UNITY_MODULES.len() + 1]));
    }

    #[test]
    fn unity_and_gpu_probe() {
        let c = parse_probe("unity\t3.13.1\nunity.editors\t 2022.3.9f1 6000.0.23f1 2022.3.10f1 bogus;id\ngpu-desktop\t580.95.05\n");
        let get = |id: &str| c.iter().find(|x| x.id == id).unwrap().clone();
        assert_eq!(get("unity").version.as_deref(), Some("3.13.1"));
        assert_eq!(get("unity").editors, ["6000.0.23f1", "2022.3.10f1", "2022.3.9f1"]);
        assert_eq!(get("gpu-desktop").version.as_deref(), Some("580.95.05"));
        assert!(get("desktop").editors.is_empty() && !get("desktop").installed);
        let c = parse_probe("gpu-desktop\tinstalled\nunity.editors\t6000.0.23f1\n");
        assert!(c.iter().find(|x| x.id == "gpu-desktop").unwrap().version.is_none());
        // Editors without the Hub are not Unity installed.
        let u = c.iter().find(|x| x.id == "unity").unwrap();
        assert!(!u.installed && u.editors.is_empty());
        // An Incus or joined environment never lists the GPU desktop or Unity; a machine lists both.
        for id in ["gpu-desktop", "unity"] {
            assert!(!for_host(&host(None), parse_probe("")).iter().any(|x| x.id == id), "{id}");
            assert!(!for_host(&joined(), parse_probe("")).iter().any(|x| x.id == id), "{id}");
            assert!(for_host(&machine(), parse_probe("")).iter().any(|x| x.id == id), "{id}");
        }
    }

    /// The Lore scripts for real, outside an instance (network, Linux, ports 41437 and 41439 free):
    /// `cargo test real_lore_scripts -- --ignored --nocapture`. Downloads both releases for both
    /// architectures through `lore_get` (so the pinned sums are the published files'), then runs
    /// `LORE` and `LORE_SERVER` as they are with their system paths moved into a scratch folder,
    /// root-only commands stubbed and `systemctl` starting `loreserver` on the written config
    /// (moved to port 41437 by the owner's `local.toml`, written first, which must survive), runs
    /// both again (an update), and checks that a repository can be created and pushed to it over
    /// this computer's first non-loopback address (as a published port is reached).
    #[test]
    #[ignore]
    fn real_lore_scripts() {
        let free = |p: u16| std::net::TcpListener::bind(("0.0.0.0", p)).is_ok() && std::net::UdpSocket::bind(("0.0.0.0", p)).is_ok();
        assert!(free(41437) && free(41439), "ports 41437 and 41439 must be free for this test");
        let dir = std::env::temp_dir().join(format!("mango-lore-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("etc/lore/config")).unwrap();
        let d = dir.to_string_lossy().to_string();
        let mine = "# mine\n[server.quic]\nport = 41437\n[server.grpc]\nport = 41437\n[server.http]\nport = 41439\n";
        std::fs::write(dir.join("etc/lore/config/local.toml"), mine).unwrap();
        let header = format!("{BASICS}{HEADER}")
            .replace("[ \"$(id -u)\" = 0 ] ||", "true ||")
            .replace("command -v apt-get >/dev/null 2>&1 ||", "true ||")
            .replace("trap 'rm -f /run/mango-tailscale-authkey' EXIT\n", "");
        let sandbox = |s: &str| {
            s.replace("/usr/local/bin/", &format!("{d}/bin/"))
                .replace("/etc/lore", &format!("{d}/etc/lore"))
                .replace("/etc/systemd/system/", &format!("{d}/systemd/"))
                .replace("/var/lib/lore", &format!("{d}/var/lib/lore"))
                .replace("-o lore -g lore ", "")
        };
        let stubs = format!(
            r#"need_systemd() {{ :; }}
useradd() {{ echo "(stub) useradd $*"; }}
journalctl() {{ cat {d}/server.log; }}
systemctl() {{
  case "$1" in
    restart|start)
      [ ! -s {d}/pid ] || kill "$(cat {d}/pid)" 2>/dev/null || true
      sleep 1
      # Detached from this script's output, which the test reads to its end.
      (cd {d}/var/lib/lore && LORE_ENV=mango LORE_CONFIG_PATH={d}/etc/lore/config exec {d}/bin/loreserver) > {d}/server.log 2>&1 < /dev/null &
      echo $! > {d}/pid ;;
    *) echo "(stub) systemctl $*" ;;
  esac
}}
mkdir -p {d}/bin {d}/systemd {d}/var/lib
LORE_UP_PORT=41437
"#
        );
        let run = |body: &str| {
            let script = format!("set -Eeuo pipefail\n{header}{stubs}{}{}", sandbox(LORE_COMMON), sandbox(body));
            let out = std::process::Command::new("bash").args(["-c", &script]).output().unwrap();
            let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
            println!("{text}");
            assert!(out.status.success(), "{text}");
            text
        };
        // Every pinned sum matches what GitHub serves.
        run("for a in x86_64 aarch64; do uname() { echo \"$a\"; }; for n in lore loreserver; do lore_get $n; echo \"ok $n $a\"; rm -rf \"$lore_tmp\"; done; done; unset -f uname\n");
        let first = run(&format!("{LORE}{LORE_SERVER}"));
        assert!(first.contains("Created the system user lore") || first.contains("useradd"));
        assert!(first.contains("is running on port 41337"));
        let conf = std::fs::read_to_string(dir.join("etc/lore/config/mango.toml")).unwrap();
        assert!(conf.contains(&format!("{d}/var/lib/lore/store")));
        // The owner's file is kept, on the first install and on an update.
        let again = run(&format!("{LORE}{LORE_SERVER}"));
        assert!(again.contains("lore 0.14.0 is up to date.") && again.contains("loreserver 0.14.0 is up to date."), "{again}");
        assert_eq!(std::fs::read_to_string(dir.join("etc/lore/config/local.toml")).unwrap(), mine);
        // A client reaches the server the script started over a non-loopback address, and its data lands in the store.
        let client = format!(
            "export HOME={d}/home; ip=$(hostname -I | awk '{{ print $1 }}'); echo \"via $ip\"; \
             mkdir -p $HOME {d}/work/r && cd {d}/work/r && {d}/bin/lore -P repository create lore://$ip:41437/sandbox \
             && echo hi > a.txt && {d}/bin/lore -P stage a.txt && {d}/bin/lore -P commit one && {d}/bin/lore -P push \
             && {d}/bin/lore -P clone lore://$ip:41437/sandbox {d}/work/c && test -f {d}/work/c/a.txt"
        );
        let out = std::process::Command::new("bash").args(["-c", &client]).output().unwrap();
        let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
        println!("{text}");
        if let Ok(pid) = std::fs::read_to_string(dir.join("pid")) {
            let _ = std::process::Command::new("kill").arg(pid.trim()).status();
        }
        assert!(out.status.success() && text.contains("Pushed revision 1"), "{text}");
        assert!(std::fs::read_dir(dir.join("var/lib/lore/store")).unwrap().next().is_some());
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn picked(v: &[(&str, &str)]) -> Versions {
        v.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    #[test]
    fn node_and_java_take_a_picked_version() {
        assert_eq!(order(&["java"]), ["base", "java"]);
        let both = picked(&[("node", "22.11.0"), ("java", "25.0.5.0-fx+3.1-zulu")]);
        let p = install_plan(&host(None), "dev", &ids(&["node", "java"]), &both).unwrap();
        assert!(p.script.contains("MANGO_NODE_VERSION=22.11.0\n"), "{}", &p.script[..200]);
        assert!(p.script.contains(&format!("MANGO_JAVA_VERSION={}\n", ssh::quote("25.0.5.0-fx+3.1-zulu"))));
        // The values come before the scripts that read them; Node.js before Java (table order).
        assert!(p.script.find("MANGO_NODE_VERSION=").unwrap() < p.script.find("say() {").unwrap());
        assert!(p.script.find("nodejs.org/dist/index.json").unwrap() < p.script.find("get.sdkman.io").unwrap());
        assert!(p.script.contains("sha256sum -c --quiet sum"));
        assert!(p.script.contains("/etc/profile.d/mango-java.sh"));

        // No pick: the variables are there, empty (the scripts take the default or keep what is installed).
        let p = install_plan(&host(None), "dev", &ids(&["java"]), &Versions::new()).unwrap();
        assert!(p.script.contains("MANGO_JAVA_VERSION=''\n"));
        assert!(!p.script.contains("MANGO_NODE_VERSION"));
        // A pick for something not being installed is checked, then left out.
        let p = install_plan(&host(None), "dev", &ids(&["claude"]), &picked(&[("node", "22")])).unwrap();
        assert!(!p.script.contains("MANGO_NODE_VERSION"));

        // Bad values and components without versions are refused, not interpolated.
        for bad in [("node", "22; reboot"), ("node", "v22"), ("java", "21.0.5-tem$(id)"), ("java", "x"), ("docker", "29"), ("rm -rf", "1")] {
            assert!(install_plan(&host(None), "dev", &ids(&["node", "java"]), &picked(&[bad])).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn node_versions_from_the_index() {
        let json = r#"[
          {"version":"v27.0.0-alpha.0.1.1","date":"2026-11-16","files":["linux-x64"],"lts":false},
          {"version":"v26.3.0","date":"2026-11-10","files":["linux-arm64","linux-x64"],"lts":false},
          {"version":"v24.11.1","date":"2026-11-02","files":["linux-x64","win-x64-zip"],"lts":"Krypton"},
          {"version":"v22.11.0","date":"2024-10-29","files":["linux-x64"],"lts":"Jod"},
          {"version":"v0.1.14","date":"2011-08-26","files":["src"],"lts":false}
        ]"#;
        let v = parse_node_index(json).unwrap();
        assert_eq!(v.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), ["26.3.0", "24.11.1", "22.11.0"]);
        assert_eq!(v[1].group, "Node.js 24");
        assert_eq!(v[1].note.as_deref(), Some("LTS Krypton"));
        assert_eq!(v[1].date.as_deref(), Some("2026-11-02"));
        assert!(v[1].default && !v[0].default && !v[2].default);
        assert!(v[0].note.is_none());
        assert!(parse_node_index("<html>").is_err());
    }

    #[test]
    fn java_versions_from_sdkman() {
        let text = "================================================================================
Available Java Versions for Linux 64bit
================================================================================
 Vendor         | Use | Version            | Identifier
--------------------------------------------------------------------------------
 Corretto       |     | 27.0.1.1.4         | 27.0.1.1.4-amzn
                |     | 21.0.13.1.2        | 21.0.13.1.2-amzn
 Temurin        | >>> | 25.0.5.1+2         | 25.0.5.1+2-tem
                |  *  | 21.0.9             | 21.0.9-tem
 Zulu           |     | 25.0.5.0-fx+3.1    | 25.0.5.0-fx+3.1-zulu
                |     | 21.0.13.0-crac+3.1 | 21.0.13.0-crac+3.1-zulu
 Java.net       |     | 28.0.0.0+ea.24     | 28.0.0.0+ea.24-open
 Odd            |     | 1.0                | ; rm -rf ~
================================================================================
 > in use   * installed   + local only
--------------------------------------------------------------------------------
 $ sdk install java <Identifier>    install a specific version
================================================================================
";
        let v = parse_sdkman_java(text, "25.0.5.1+2-tem");
        let ids: Vec<&str> = v.iter().map(|x| x.id.as_str()).collect();
        assert_eq!(
            ids,
            ["27.0.1.1.4-amzn", "21.0.13.1.2-amzn", "25.0.5.1+2-tem", "21.0.9-tem", "25.0.5.0-fx+3.1-zulu", "21.0.13.0-crac+3.1-zulu", "28.0.0.0+ea.24-open"]
        );
        assert_eq!(v[1].group, "Corretto");
        assert_eq!(v[3].group, "Temurin");
        assert_eq!(v[3].version, "21.0.9");
        assert!(v[2].default && !v[3].default);
        assert_eq!(v[4].note.as_deref(), Some("JavaFX"));
        assert_eq!(v[5].note.as_deref(), Some("CRaC"));
        assert_eq!(v[6].note.as_deref(), Some("Early access"));
        // The older six-column layout reads the same.
        let old = " Temurin       |     | 21.0.5       | tem     |            | 21.0.5-tem\n";
        assert_eq!(parse_sdkman_java(old, "")[0].id, "21.0.5-tem");
    }

    /// Reads the real lists (network): `cargo test live_version_lists -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn live_version_lists() {
        let node = tauri::async_runtime::block_on(env_versions("node".into())).unwrap();
        let java = tauri::async_runtime::block_on(env_versions("java".into())).unwrap();
        let def = |v: &[EnvVersion]| v.iter().find(|x| x.default).map(|x| x.id.clone());
        println!("node: {} versions, default {:?}, newest {}", node.len(), def(&node), node[0].id);
        println!("java: {} versions, default {:?}, vendors {}", java.len(), def(&java), {
            let mut g: Vec<&str> = java.iter().map(|v| v.group.as_str()).collect();
            g.dedup();
            g.join(", ")
        });
        assert!(node.len() > 100 && def(&node).is_some());
        assert!(java.len() > 50 && def(&java).is_some());
        assert!(tauri::async_runtime::block_on(env_versions("docker".into())).is_err());
    }

    #[test]
    fn tailscale_tags_and_key() {
        let ts = EnvTailscale { tags: vec!["tag:mango".into(), "tag:dev".into()], auth_key_file: Some("~/.ts-key".into()) };
        let p = install_plan(&host(Some(ts)), "dev-1", &ids(&["tailscale"]), &Versions::new()).unwrap();
        assert!(p.tailscale);
        assert_eq!(p.key_file.as_deref(), Some("~/.ts-key"));
        assert!(p.script.contains("MANGO_TS_HOSTNAME=dev-1\n"));
        assert!(p.script.contains("MANGO_TS_TAGS=tag:mango,tag:dev\n"));
        assert!(p.script.contains("--auth-key=file:/run/mango-tailscale-authkey"));
        assert!(!p.script.contains(".ts-key"), "the key path stays on the master");

        // No Tailscale settings: interactive sign-in, no tags.
        let p = install_plan(&host(None), "dev", &ids(&["tailscale"]), &Versions::new()).unwrap();
        assert!(p.key_file.is_none());
        assert!(p.script.contains("MANGO_TS_TAGS=''\n"));

        // Bad saved values are refused, not interpolated.
        let bad = EnvTailscale { tags: vec!["tag:x;reboot".into()], auth_key_file: None };
        assert!(install_plan(&host(Some(bad)), "dev", &ids(&["tailscale"]), &Versions::new()).is_err());
        let bad = EnvTailscale { tags: vec![], auth_key_file: Some("$(id)".into()) };
        assert!(install_plan(&host(Some(bad)), "dev", &ids(&["tailscale"]), &Versions::new()).is_err());
        assert!(install_plan(&host(None), "dev;x", &ids(&["base"]), &Versions::new()).is_err());
    }

    #[test]
    fn master_line_quotes_everything() {
        let ts = EnvTailscale { tags: vec!["tag:mango".into()], auth_key_file: Some("~/keys/ts".into()) };
        let h = host(Some(ts));
        let p = install_plan(&h, "dev", &ids(&["tailscale"]), &Versions::new()).unwrap();
        let remote = install_remote(&h, "dev", &p).unwrap();
        assert_eq!(&remote[..2], ["sh", "-c"]);
        assert_eq!(&remote[3..5], ["mango-install", "os1:dev"]);
        assert_eq!(remote[6], "~/keys/ts");
        assert_eq!(remote[7], "1");
        let l = ssh::line(&remote);
        assert!(l.starts_with("sh -c 'set -eu\n"), "{l}");
        // The instance script travels packed, and is unpacked before anything else on the master.
        assert_eq!(ssh::unpacked(&remote[5]), p.script);
        assert!(l.contains(&format!(" mango-install os1:dev {} ", remote[5])), "{l}");
        assert!(remote[2].find("base64 -d | gzip -dc").unwrap() < remote[2].find("incus exec \"$T\" -t -- bash -c \"$SCRIPT\"").unwrap());
        assert_eq!(remote[8], "");
        assert!(l.ends_with(" '~/keys/ts' 1 ''"), "{}", &l[l.len() - 60..]);
        // Single quotes inside the scripts are closed and escaped.
        assert!(l.contains(r"'\''"));

        // Without Tailscale or Docker the key, tun and nest arguments are empty strings.
        let p = install_plan(&h, "dev", &ids(&["claude"]), &Versions::new()).unwrap();
        let l = ssh::line(&install_remote(&h, "dev", &p).unwrap());
        assert!(l.ends_with(" '' '' ''"), "{}", &l[l.len() - 40..]);
        assert!(l.contains("NEST=$5"), "{l}");
    }

    #[test]
    fn joined_environment_installs_through_sudo() {
        let mut h = host(Some(EnvTailscale { tags: vec![], auth_key_file: Some("~/k".into()) }));
        h.direct = Some(crate::envs::EnvDirect {
            instance: "dev".into(),
            host_key: String::new(),
            shared_from: "forge/dev".into(),
            share_id: "s".into(),
            expires_at: None,
        });
        let p = install_plan(&h, "dev", &ids(&["tailscale"]), &Versions::new()).unwrap();
        assert!(p.key_file.is_none(), "no master to hold a key file");
        let remote = install_remote(&h, "dev", &p).unwrap();
        assert_eq!(&remote[..5], ["sudo", "-n", "--", "bash", "-c"]);
        assert_eq!(remote[5], UNPACK_AND_RUN);
        assert_eq!(remote[6], "mango-install");
        assert_eq!(ssh::unpacked(&remote[7]), p.script);
        assert_eq!(remote.len(), 8);
        assert!(install_remote(&h, "other", &p).is_err());
    }

    #[test]
    fn everything_fits_a_windows_command_line() {
        let ts = EnvTailscale { tags: vec!["tag:mango".into()], auth_key_file: Some("~/k".into()) };
        let h = host(Some(ts));
        let p = install_plan(&h, "dev", &incus_all(), &Versions::new()).unwrap();
        let l = ssh::line(&install_remote(&h, "dev", &p).unwrap());
        assert!(l.is_ascii(), "keep scripts ASCII: they cross Windows argv conversion");
        // CreateProcess allows 32767 characters; Windows quoting escapes '"' and '\'.
        let windows = l.len() + l.matches(['"', '\\']).count() + 300;
        assert!(windows < 30_000, "{windows}");
        // A machine's install from its page goes through sudo on the command line as well.
        let m = machine();
        let p = install_plan_with(&m, "box", &machine_all(), &Versions::new(), Some(&editor()), "").unwrap();
        let n = ssh::windows_length(&install_remote(&m, "box", &p).unwrap());
        assert!(n < 30_000, "{n}");
    }

    #[test]
    fn probe_output() {
        let out = "base\tUbuntu 24.04.1 LTS\nclaude\t2.0.31 (Claude Code)\ncodex\tcodex-cli 0.46.0\nopencode\topencode v2.4.6\nnode\tv22.11.0\n\
                   gh\tgh version 2.62.0 (2024-11-14)\nchromium\tChromium 143.0.7499.4 \ndesktop\t4.18.3-1ubuntu1\nnoise line\n";
        let c = parse_probe(out);
        let get = |id: &str| c.iter().find(|x| x.id == id).unwrap();
        assert_eq!(c.len(), RECIPES.len());
        assert_eq!(get("base").version.as_deref(), Some("Ubuntu 24.04.1 LTS"));
        assert_eq!(get("claude").version.as_deref(), Some("2.0.31"));
        assert_eq!(get("codex").version.as_deref(), Some("0.46.0"));
        assert_eq!(get("opencode").version.as_deref(), Some("2.4.6"));
        assert_eq!(parse_probe("opencode\t1.19.6\n").iter().find(|x| x.id == "opencode").unwrap().version.as_deref(), Some("1.19.6"));
        assert_eq!(get("node").version.as_deref(), Some("22.11.0"));
        assert_eq!(get("gh").version.as_deref(), Some("2.62.0"));
        assert!(!get("glab").installed);
        let c = parse_probe("glab\tglab 1.131.0 (3f2a9c1e)\n");
        let glab = c.iter().find(|x| x.id == "glab").unwrap();
        assert_eq!(glab.version.as_deref(), Some("1.131.0"));
        assert!(glab.installed && !glab.versioned);
        assert_eq!(glab.requires, ["base"]);
        assert_eq!(get("desktop").version.as_deref(), Some("4.18.3"));
        assert_eq!(get("chromium").version.as_deref(), Some("143.0.7499.4"));
        assert_eq!(get("chromium").requires, ["base", "node"]);
        let c = parse_probe("chromium\tinstalled\n");
        let chromium = c.iter().find(|x| x.id == "chromium").unwrap();
        assert!(chromium.installed && chromium.version.is_none());
        assert!(!get("tailscale").installed && get("tailscale").version.is_none());
        assert_eq!(get("claude").requires, ["base"]);
        assert_eq!(upstream_version("1:2.3-4"), "2.3");
        let c = parse_probe("tailscale\t1.76.6\n");
        assert_eq!(c.iter().find(|x| x.id == "tailscale").unwrap().version.as_deref(), Some("1.76.6"));
        assert!(get("node").versioned && !get("claude").versioned);
        let c = parse_probe("java\t21.0.9-tem\n");
        let java = c.iter().find(|x| x.id == "java").unwrap();
        assert_eq!(java.version.as_deref(), Some("21.0.9-tem"));
        assert!(java.versioned);
        let c = parse_probe("java\tinstalled\n");
        assert!(c.iter().find(|x| x.id == "java").unwrap().version.is_none());
        let c = parse_probe("docker\tDocker version 29.0.2, build 8108357\n");
        assert_eq!(c.iter().find(|x| x.id == "docker").unwrap().version.as_deref(), Some("29.0.2"));
        assert!(!c.iter().find(|x| x.id == "base").unwrap().installed);
    }

    #[test]
    fn probe_reads_the_sign_ins() {
        let c = parse_probe(
            "gh\tgh version 2.62.0\ngh.auth\tgithub.com ada\nglab\tglab 1.131.0\nglab.auth\tgitlab.com ada,git.example.com:8443 \n\
             tailscale\t1.76.6\ntailscale.auth\t- 100.64.0.7\n",
        );
        let of = |id: &str| c.iter().find(|x| x.id == id).unwrap().sign_ins.clone();
        let at = |host: Option<&str>, account: Option<&str>| EnvSignIn { host: host.map(String::from), account: account.map(String::from) };
        assert_eq!(of("gh"), Some(vec![at(Some("github.com"), Some("ada"))]));
        assert_eq!(of("glab"), Some(vec![at(Some("gitlab.com"), Some("ada")), at(Some("git.example.com:8443"), None)]));
        assert_eq!(of("tailscale"), Some(vec![at(None, Some("100.64.0.7"))]));
        assert_eq!(of("claude"), None);
        // Signed in nowhere, not installed, and an older probe that does not say.
        let c = parse_probe("gh\tgh version 2.62.0\ngh.auth\tnone\nglab.auth\tgitlab.com ada\ntailscale\t1.76.6\n");
        let of = |id: &str| c.iter().find(|x| x.id == id).unwrap().sign_ins.clone();
        assert_eq!((of("gh"), of("glab"), of("tailscale")), (Some(vec![]), None, None));
    }

    /// The probe's reader of gh's and glab's config files, on files as those tools write them: who is signed in
    /// where, and never a token. Skipped where there is no such shell.
    #[test]
    fn probe_reads_config_files_without_tokens() {
        use std::io::Write;
        let gh = "github.com:\n    users:\n        ada:\n            oauth_token: gho_secret\n    git_protocol: https\n    oauth_token: gho_secret\n    user: ada\n";
        // The keyring holds the token: the file still names the user.
        let gh_keyring = "github.com:\n    users:\n        ada:\n    user: ada\n";
        let glab = "# What protocol to use\ngit_protocol: ssh\nhosts:\n    gitlab.com:\n        # Your token\n        token:\n        user: old\n    \
                    git.example.com:\n        token: !!null glpat-secret\n        api_host: git.example.com\n        user: ada\nlast: x\n";
        let Some(sh) = crate::bin::test_shell("sh") else { return };
        let reader = &PROBE[PROBE.find("acc() {").unwrap()..PROBE.find("PRETTY_NAME=").unwrap()];
        let dir = std::env::temp_dir().join(format!("mango-probe-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for (indent, text, want) in [(0, gh, "github.com ada"), (0, gh_keyring, "github.com ada"), (4, glab, "git.example.com ada"), (4, "hosts:\n", "none")] {
            let file = dir.join("config.yml");
            std::fs::write(&file, text).unwrap();
            let mut child = std::process::Command::new(&sh)
                .arg("-s")
                .stdin(std::process::Stdio::piped())
                .stdout(std::process::Stdio::piped())
                .spawn()
                .unwrap();
            let path = file.to_string_lossy().replace('\\', "/");
            child.stdin.take().unwrap().write_all(format!("{reader}acc {indent} '{path}'\n").as_bytes()).unwrap();
            let out = child.wait_with_output().unwrap();
            assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), want);
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The interface follows an install by the first section line each recipe prints (`app/utils/envProgress.ts`,
    /// whose test reads this file): every recipe starts with one.
    #[test]
    fn every_recipe_starts_with_its_section() {
        for r in RECIPES {
            assert!(r.script.starts_with("say \""), "{}", r.id);
        }
    }

    #[test]
    fn exec_errors() {
        assert!(exec_error("dev", "Error: Instance is not running".into()).contains("Start it"));
        assert!(exec_error("vm1", "Error: VM agent isn't currently running".into()).contains("still starting"));
        assert_eq!(exec_error("dev", "boom".into()), "boom");
    }

    /// Runs the real base + OpenCode install in a throwaway ubuntu:24.04 container (needs Docker and the network):
    /// `cargo test real_opencode_script -- --ignored --nocapture`. Checks that the agent's login shell finds
    /// `opencode`, the probe row, the chromium MCP entry and instructions file, and that a second run changes nothing.
    #[test]
    #[ignore]
    fn real_opencode_script() {
        use std::io::Write;
        use std::process::{Command, Stdio};
        let name = format!("mango-opencode-{}", std::process::id());
        let docker = |args: &[&str], stdin: Option<&str>| -> String {
            let mut c = Command::new("docker");
            c.args(args).stdout(Stdio::piped()).stderr(Stdio::piped());
            c.stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() });
            let mut child = c.spawn().unwrap();
            if let Some(i) = stdin {
                child.stdin.take().unwrap().write_all(i.as_bytes()).unwrap();
            }
            let out = child.wait_with_output().unwrap();
            let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
            println!("$ docker {}\n{text}", args.join(" "));
            assert!(out.status.success(), "{text}");
            text
        };
        struct Cleanup(String);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = Command::new("docker").args(["rm", "-f", &self.0]).output();
            }
        }
        let _cleanup = Cleanup(name.clone());
        docker(&["run", "-d", "--name", &name, "ubuntu:24.04", "sleep", "1800"], None);
        // A stand-in for the Chromium recipe's launcher (register_chromium only looks for it).
        docker(&["exec", &name, "sh", "-c", "printf '#!/bin/sh\\nexit 0\\n' > /usr/local/bin/mango-chromium-mcp; chmod 755 /usr/local/bin/mango-chromium-mcp"], None);
        let p = install_plan(&host(None), "dev", &ids(&["opencode"]), &Versions::new()).unwrap();
        let script = p.script.replace("trap 'rm -f /run/mango-tailscale-authkey' EXIT\n", "");
        docker(&["exec", "-i", &name, "bash", "-s"], Some(&script));
        let ver = docker(&["exec", &name, "runuser", "-u", "agent", "--", "bash", "-lc", "command -v opencode; opencode --version"], None);
        assert!(ver.contains("/home/agent/.local/bin/opencode") && ver.contains("v2."), "{ver}");
        let probe = docker(&["exec", "-i", &name, "sh", "-s"], Some(PROBE));
        assert!(probe.lines().any(|l| l.starts_with("opencode\topencode v2.")), "{probe}");
        let cfg = || docker(&["exec", &name, "cat", "/home/agent/.config/opencode/opencode.json", "/home/agent/.config/opencode/AGENTS.md"], None);
        let first = cfg();
        assert!(first.contains("\"servers\"") && first.contains("/usr/local/bin/mango-chromium-mcp") && first.contains("mango-pictures"), "{first}");
        // Again: nothing doubles up.
        docker(&["exec", "-i", &name, "bash", "-s"], Some(&script));
        assert_eq!(cfg(), first);
    }
}
