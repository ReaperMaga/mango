//! First-run setup: which of the tools Mango relies on are installed, and how
//! to install the missing ones on this computer.
//!
//! The install recipes live here, not in the frontend: the UI asks for a tool
//! by id and the backend picks the command, so nothing from the webview ever
//! becomes a shell line. Installers run in a PTY (see `pty::start`) so the
//! user sees their output and can answer their prompts (sudo, UAC, winget).

use std::path::Path;

use serde::Serialize;
use tauri::AppHandle;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Os {
    Windows,
    Mac,
    Linux,
}

pub(crate) fn this_os() -> Os {
    if cfg!(windows) {
        Os::Windows
    } else if cfg!(target_os = "macos") {
        Os::Mac
    } else {
        Os::Linux
    }
}

/// One way to install a tool: the program to run and what to show for it.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Plan {
    pub(crate) argv: Vec<String>,
    /// The command as the user would type it, or for a script of Mango's own what it fetches and where that goes.
    pub(crate) display: String,
    /// Who does the installing, e.g. "WinGet", "Anthropic's installer".
    via: &'static str,
    pub(crate) env: &'static [(&'static str, &'static str)],
}

impl Plan {
    /// Run a program directly; the display is its argv.
    pub(crate) fn direct(argv: &[&str], via: &'static str) -> Plan {
        Plan {
            argv: argv.iter().map(|s| s.to_string()).collect(),
            display: argv.join(" "),
            via,
            env: &[],
        }
    }

    /// Run a script line in a shell (`bash -c`, `powershell -Command`, …).
    fn script(shell: &[&str], line: &str, via: &'static str, env: &'static [(&'static str, &'static str)]) -> Plan {
        let mut argv: Vec<String> = shell.iter().map(|s| s.to_string()).collect();
        argv.push(line.to_string());
        Plan { argv, display: line.to_string(), via, env }
    }
}

const POWERSHELL: [&str; 5] = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command"];
/// The Codex installers ask whether to start Codex when they finish; in the
/// setup terminal that would start an agent nobody asked for.
const CODEX_ENV: &[(&str, &str)] = &[("CODEX_NON_INTERACTIVE", "1")];

/// How to install `tool` on `os`, given which programs exist (`has`).
/// `None` when there is no installer Mango can run here.
fn plan_for(tool: &str, os: Os, has: &dyn Fn(&str) -> bool) -> Option<Plan> {
    match (tool, os) {
        ("git", Os::Windows) => has("winget")
            .then(|| Plan::direct(&["winget", "install", "--id", "Git.Git", "-e", "--source", "winget"], "WinGet")),
        ("git", Os::Mac) => Some(if has("brew") {
            Plan::direct(&["brew", "install", "git"], "Homebrew")
        } else {
            Plan::direct(&["xcode-select", "--install"], "Apple's Command Line Tools")
        }),
        ("git", Os::Linux) => {
            if !has("sudo") {
                return None;
            }
            const MANAGERS: [(&str, &[&str], &str); 4] = [
                ("apt-get", &["sudo", "apt-get", "install", "-y", "git"], "apt"),
                ("dnf", &["sudo", "dnf", "install", "-y", "git"], "dnf"),
                ("pacman", &["sudo", "pacman", "-S", "--needed", "--noconfirm", "git"], "pacman"),
                ("zypper", &["sudo", "zypper", "install", "-y", "git"], "zypper"),
            ];
            MANAGERS
                .iter()
                .find(|(bin, _, _)| has(bin))
                .map(|(_, argv, via)| Plan::direct(argv, via))
        }

        ("claude", Os::Windows) => has("powershell")
            .then(|| Plan::script(&POWERSHELL, "irm https://claude.ai/install.ps1 | iex", "Anthropic's installer", &[])),
        ("claude", _) => (has("curl") && has("bash")).then(|| {
            Plan::script(&["bash", "-c"], "curl -fsSL https://claude.ai/install.sh | bash", "Anthropic's installer", &[])
        }),

        ("codex", Os::Windows) => has("powershell").then(|| {
            Plan::script(&POWERSHELL, "irm https://chatgpt.com/codex/install.ps1 | iex", "OpenAI's installer", CODEX_ENV)
        }),
        ("codex", _) => (has("curl") && has("sh")).then(|| {
            Plan::script(&["sh", "-c"], "curl -fsSL https://chatgpt.com/codex/install.sh | sh", "OpenAI's installer", CODEX_ENV)
        }),

        // OpenCode. macOS and Linux: the vendor's script for the 2.x line (https://opencode.ai/v2/install, checked
        // 2026-12-08; plain /install still serves the 1.x line from its v1 branch). It downloads the binary for this
        // platform into ~/.opencode/bin and, unless told not to, appends that folder to the PATH in the shell's rc
        // files (.zshrc/.bashrc/..., creating .zshrc on a Mac without one). Mango finds ~/.opencode/bin itself.
        // Windows: the vendor has no PowerShell installer (its docs offer package managers and zips Mango cannot
        // pick for the user), so the 2.x npm package, when npm exists.
        ("opencode", Os::Windows) => {
            // Through PowerShell: `npm` is npm.cmd, which a pty cannot start by name.
            (has("npm") && has("powershell"))
                .then(|| Plan::script(&POWERSHELL, "npm install -g @opencode/cli", "npm", &[]))
        }
        ("opencode", _) => (has("curl") && has("bash")).then(|| {
            Plan::script(&["bash", "-c"], "curl -fsSL https://opencode.ai/v2/install | bash", "OpenCode's installer", &[])
        }),

        // The forge CLIs (Settings > Version control). Without Homebrew, `gh` comes from its own release (`GH_SH`):
        // distributions have it late or not at all, and GitHub's package repositories would need root.
        // `glab` is Homebrew or the vendor's page there.
        ("gh", Os::Windows) => has("winget")
            .then(|| Plan::direct(&["winget", "install", "--id", "GitHub.cli", "-e", "--source", "winget"], "WinGet")),
        ("glab", Os::Windows) => has("winget")
            .then(|| Plan::direct(&["winget", "install", "--id", "GLab.GLab", "-e", "--source", "winget"], "WinGet")),
        ("gh", _) if has("brew") => Some(Plan::direct(&["brew", "install", "gh"], "Homebrew")),
        ("gh", _) => {
            let unpack = if os == Os::Mac { "unzip" } else { "tar" };
            (has("curl") && has("bash") && has(unpack)).then(|| Plan {
                display: GH_SH_SHOWN.to_string(),
                ..Plan::script(&["bash", "-c"], GH_SH, "GitHub's official release", &[])
            })
        }
        ("glab", _) => has("brew").then(|| Plan::direct(&["brew", "install", "glab"], "Homebrew")),

        // Lore (Settings > Version control > Lore): Epic's own installers, which fetch the release for this platform into
        // ~/.local/bin (macOS, Linux) or %USERPROFILE%\bin (Windows) and put it on PATH. Releases exist for
        // Windows x64, macOS arm64 and Linux x64/arm64 only.
        ("lore", Os::Windows) if cfg!(target_arch = "x86_64") => {
            has("powershell").then(|| Plan::script(&POWERSHELL, LORE_PS1, "Epic Games' installer", &[]))
        }
        ("lore", Os::Mac) if cfg!(target_arch = "aarch64") => {
            (has("curl") && has("bash")).then(|| Plan::script(&["bash", "-c"], LORE_SH, "Epic Games' installer", &[]))
        }
        ("lore", Os::Linux) if cfg!(any(target_arch = "x86_64", target_arch = "aarch64")) => {
            (has("curl") && has("bash")).then(|| Plan::script(&["bash", "-c"], LORE_SH, "Epic Games' installer", &[]))
        }

        _ => None,
    }
}

const LORE_SH: &str = "curl -fsSL https://raw.githubusercontent.com/EpicGames/lore/main/scripts/install.sh | bash";
const LORE_PS1: &str = "irm https://raw.githubusercontent.com/EpicGames/lore/main/scripts/install.ps1 | iex";

/// GitHub publishes no install script for `gh`, so this is Mango's: the newest release for this computer, checked
/// against that release's own SHA-256 list, into ~/.local/bin (which `bin::find` searches). The old file, if any,
/// is replaced only by a new one that runs. macOS comes with bash 3.2 and `shasum`.
const GH_SH: &str = r##"set -euo pipefail
fail() { echo "$*" >&2; exit 1; }
get() { curl -fL --proto '=https' --retry 2 --connect-timeout 20 "$@"; }

case "$(uname -s)" in
  Linux) os=linux ext=tar.gz ;;
  Darwin) os=macOS ext=zip ;;
  *) fail "Mango installs the GitHub CLI this way on Linux and macOS only, not $(uname -s)." ;;
esac
case "$(uname -m)" in
  x86_64|amd64) arch=amd64 ;;
  aarch64|arm64) arch=arm64 ;;
  *) fail "Mango installs the GitHub CLI on x86_64 and arm64 only, not $(uname -m)." ;;
esac

releases=https://github.com/cli/cli/releases
echo "Looking for the newest GitHub CLI"
latest=$(get -sS -o /dev/null -w '%{url_effective}' "$releases/latest")
version=${latest##*/tag/v}
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "GitHub did not say which release is the newest ($latest)."

bin="$HOME/.local/bin"
name="gh_${version}_${os}_${arch}"
new=
tmp=$(mktemp -d)
trap 'rm -rf "$tmp" ${new:+"$new"}' EXIT

echo "Downloading $name.$ext"
get --progress-bar -o "$tmp/$name.$ext" "$releases/download/v$version/$name.$ext"
get -sS -o "$tmp/sums" "$releases/download/v$version/gh_${version}_checksums.txt"

want=$(awk -v file="$name.$ext" '$2 == file { print $1 }' "$tmp/sums")
if command -v sha256sum >/dev/null; then
  got=$(sha256sum < "$tmp/$name.$ext")
else
  got=$(shasum -a 256 < "$tmp/$name.$ext")
fi
[ -n "$want" ] && [ "${got%% *}" = "$want" ] || fail "The download does not match its checksum. Nothing was installed; try again."
echo "Checksum ok"

if [ "$ext" = zip ]; then
  unzip -q "$tmp/$name.zip" -d "$tmp"
else
  tar -xzf "$tmp/$name.tar.gz" -C "$tmp"
fi
mkdir -p "$bin"
new=$(mktemp "$bin/.gh.XXXXXX")
cat "$tmp/$name/bin/gh" > "$new"
chmod 755 "$new"
"$new" --version >/dev/null || fail "The downloaded GitHub CLI does not run on this computer. Nothing was installed."
mv -f "$new" "$bin/gh"
new=
echo "Installed the GitHub CLI $version to ~/.local/bin/gh"
echo "Mango finds it there. If your own terminal does not, add ~/.local/bin to its PATH."
"##;
const GH_SH_SHOWN: &str = "github.com/cli/cli → ~/.local/bin/gh";

/// The tools the setup dialog offers: (id, name, binary, page to install by hand). Lore is optional
/// there (only for Lore repositories); Settings > Version control > Lore installs it through this same entry, and
/// `lore_cli` reports it with the same `install_plan`.
const TOOLS: [(&str, &str, &str, &str); 5] = [
    ("git", "Git", "git", "https://git-scm.com/downloads"),
    ("claude", "Claude Code", "claude", "https://code.claude.com/docs/en/setup"),
    ("codex", "Codex", "codex", "https://github.com/openai/codex"),
    ("opencode", "OpenCode", "opencode", "https://opencode.ai/docs/"),
    ("lore", "Lore", "lore", crate::lore_servers::HELP_URL),
];

/// The forge CLIs Settings > Version control offers (not the setup dialog): same shape as `TOOLS`.
pub(crate) const HOSTING_TOOLS: [(&str, &str, &str, &str); 2] = [
    ("gh", "GitHub CLI", "gh", "https://cli.github.com"),
    ("glab", "GitLab CLI", "glab", "https://gitlab.com/gitlab-org/cli#installation"),
];

/// How Mango would install `tool` on this computer, as the UI shows it.
pub(crate) fn install_plan(tool: &str) -> Option<InstallPlan> {
    let has = |b: &str| crate::bin::find(b).is_some();
    plan_for(tool, this_os(), &has).map(|p| InstallPlan { command: p.display, via: p.via.to_string() })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallPlan {
    /// The command that runs, as the user would type it (`Plan::display`).
    pub command: String,
    pub via: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupTool {
    pub id: String,
    pub name: String,
    pub installed: bool,
    pub version: Option<String>,
    pub path: Option<String>,
    /// How Mango would install it here; `None` when it can't (see `help_url`).
    pub install: Option<InstallPlan>,
    /// The vendor's own install page.
    pub help_url: String,
}

/// On macOS `/usr/bin/git` exists even without the Command Line Tools, and
/// running it pops up Apple's install dialog. Only count it once they are there.
fn is_stub(id: &str, path: &Path) -> bool {
    if this_os() != Os::Mac || id != "git" || path != Path::new("/usr/bin/git") {
        return false;
    }
    let mut cmd = std::process::Command::new("xcode-select");
    crate::bin::hide_console(&mut cmd);
    !cmd.arg("-p")
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

fn check(id: &str, name: &str, binary: &str, help_url: &str) -> SetupTool {
    let path = crate::bin::find(binary).filter(|p| !is_stub(id, p));
    let has = |b: &str| crate::bin::find(b).is_some();
    SetupTool {
        id: id.to_string(),
        name: name.to_string(),
        installed: path.is_some(),
        version: path.as_deref().and_then(crate::agents::version_of),
        path: path.map(|p| p.to_string_lossy().into_owned()),
        install: plan_for(id, this_os(), &has).map(|p| InstallPlan { command: p.display, via: p.via.to_string() }),
        help_url: help_url.to_string(),
    }
}

#[tauri::command]
pub async fn setup_check() -> Result<Vec<SetupTool>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        // In parallel, so the worst case is one `--version` timeout, not one per tool.
        std::thread::scope(|s| {
            let handles: Vec<_> = TOOLS
                .iter()
                .map(|&(id, name, bin, url)| s.spawn(move || check(id, name, bin, url)))
                .collect();
            handles
                .into_iter()
                .zip(TOOLS)
                .map(|(h, (id, name, _, url))| {
                    h.join().unwrap_or_else(|_| SetupTool {
                        id: id.to_string(),
                        name: name.to_string(),
                        installed: false,
                        version: None,
                        path: None,
                        install: None,
                        help_url: url.to_string(),
                    })
                })
                .collect()
        })
    })
    .await
    .map_err(|e| format!("Couldn't check what is installed: {e}"))
}

/// Start the installer of `tool` in a terminal. Returns the pty id; output and
/// the exit code arrive as `pty://data` / `pty://exit`.
#[tauri::command]
pub async fn setup_install(
    app: AppHandle,
    tool: String,
    cols: u16,
    rows: u16,
) -> Result<String, String> {
    let name = TOOLS
        .iter()
        .chain(HOSTING_TOOLS.iter())
        .find(|t| t.0 == tool)
        .map(|t| t.1)
        .ok_or_else(|| format!("Mango doesn't know how to install \"{tool}\""))?;
    let has = |b: &str| crate::bin::find(b).is_some();
    let plan = plan_for(&tool, this_os(), &has)
        .ok_or_else(|| format!("Mango can't install {name} on this computer. Use the download page instead."))?;
    crate::pty::start(&crate::envs::ctx(&app), None, cols, rows, plan.argv, plan.env)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with(bins: &'static [&'static str]) -> impl Fn(&str) -> bool {
        move |b| bins.contains(&b)
    }

    #[test]
    fn git_on_each_os() {
        let p = plan_for("git", Os::Windows, &with(&["winget"])).unwrap();
        assert_eq!(p.argv[..2], ["winget", "install"]);
        assert!(plan_for("git", Os::Windows, &with(&[])).is_none());

        assert_eq!(plan_for("git", Os::Mac, &with(&["brew"])).unwrap().display, "brew install git");
        assert_eq!(plan_for("git", Os::Mac, &with(&[])).unwrap().display, "xcode-select --install");

        let p = plan_for("git", Os::Linux, &with(&["sudo", "dnf"])).unwrap();
        assert_eq!(p.display, "sudo dnf install -y git");
        assert_eq!(p.via, "dnf");
        // apt wins when several are present.
        assert_eq!(plan_for("git", Os::Linux, &with(&["sudo", "dnf", "apt-get"])).unwrap().via, "apt");
        assert!(plan_for("git", Os::Linux, &with(&["apt-get"])).is_none(), "no sudo, no plan");
    }

    #[test]
    fn agents_use_vendor_installers() {
        let p = plan_for("claude", Os::Windows, &with(&["powershell"])).unwrap();
        assert_eq!(p.argv[0], "powershell");
        assert_eq!(p.argv.last().unwrap(), "irm https://claude.ai/install.ps1 | iex");
        assert_eq!(p.display, "irm https://claude.ai/install.ps1 | iex");

        let p = plan_for("claude", Os::Linux, &with(&["curl", "bash"])).unwrap();
        assert_eq!(p.argv, ["bash", "-c", "curl -fsSL https://claude.ai/install.sh | bash"]);
        assert!(plan_for("claude", Os::Linux, &with(&["bash"])).is_none(), "needs curl");

        let p = plan_for("codex", Os::Mac, &with(&["curl", "sh"])).unwrap();
        assert_eq!(p.argv, ["sh", "-c", "curl -fsSL https://chatgpt.com/codex/install.sh | sh"]);
        assert_eq!(p.env, CODEX_ENV);
        assert!(plan_for("codex", Os::Windows, &with(&["powershell"])).is_some());
    }

    #[test]
    fn opencode_installers() {
        let p = plan_for("opencode", Os::Linux, &with(&["curl", "bash"])).unwrap();
        assert_eq!(p.argv, ["bash", "-c", "curl -fsSL https://opencode.ai/v2/install | bash"]);
        assert_eq!(p.via, "OpenCode's installer");
        assert!(plan_for("opencode", Os::Mac, &with(&["curl", "bash"])).is_some());
        assert!(plan_for("opencode", Os::Linux, &with(&["bash"])).is_none(), "needs curl");
        let p = plan_for("opencode", Os::Windows, &with(&["npm", "powershell"])).unwrap();
        assert_eq!(p.argv.last().unwrap(), "npm install -g @opencode/cli");
        assert!(plan_for("opencode", Os::Windows, &with(&["powershell"])).is_none(), "no npm: the docs page");
    }

    #[test]
    fn forge_clis() {
        let p = plan_for("gh", Os::Windows, &with(&["winget"])).unwrap();
        assert_eq!(p.argv, ["winget", "install", "--id", "GitHub.cli", "-e", "--source", "winget"]);
        let p = plan_for("glab", Os::Windows, &with(&["winget"])).unwrap();
        assert_eq!(p.argv[3], "GLab.GLab");
        assert!(plan_for("glab", Os::Windows, &with(&[])).is_none());
        assert_eq!(plan_for("gh", Os::Mac, &with(&["brew"])).unwrap().display, "brew install gh");
        assert_eq!(plan_for("glab", Os::Linux, &with(&["brew", "sudo", "apt-get"])).unwrap().display, "brew install glab");
        assert!(plan_for("glab", Os::Linux, &with(&["curl", "bash", "tar"])).is_none(), "no Homebrew: the vendor's page");
        // The setup dialog keeps to what Mango itself needs.
        assert!(TOOLS.iter().all(|t| !matches!(t.0, "gh" | "glab")));
    }

    #[test]
    fn gh_without_homebrew_comes_from_its_release() {
        for (os, bins) in [(Os::Linux, &["curl", "bash", "tar"]), (Os::Mac, &["curl", "bash", "unzip"])] {
            let p = plan_for("gh", os, &with(bins)).unwrap();
            assert_eq!(p.argv, ["bash", "-c", GH_SH]);
            assert_eq!((p.display.as_str(), p.via), (GH_SH_SHOWN, "GitHub's official release"));
        }
        assert!(plan_for("gh", Os::Linux, &with(&["bash", "tar"])).is_none(), "needs curl");
        assert!(plan_for("gh", Os::Mac, &with(&["curl", "bash", "tar"])).is_none(), "a Mac's release is a zip");
        assert!(plan_for("gh", Os::Windows, &with(&["curl", "bash", "tar"])).is_none());
        crate::bin::assert_parses("bash", GH_SH);
    }

    /// Runs `GH_SH` with `home` as HOME and `path` ahead of PATH.
    #[cfg(target_os = "linux")]
    fn run_gh_sh(home: &Path, path: &Path) -> std::process::Output {
        std::process::Command::new("bash")
            .args(["-c", GH_SH])
            .env("HOME", home)
            .env("PATH", format!("{}:{}", path.display(), std::env::var("PATH").unwrap_or_default()))
            .output()
            .unwrap()
    }

    /// The script against a release served by a stand-in for curl: installs what matches its checksum, and leaves
    /// what was there alone when the download was changed or does not run.
    #[test]
    #[cfg(target_os = "linux")]
    fn gh_script_installs_only_what_checks_out() {
        use std::os::unix::fs::PermissionsExt;
        let root = std::env::temp_dir().join(format!("mango-gh-sh-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let (home, fake) = (root.join("home"), root.join("fake"));
        std::fs::create_dir_all(&home).unwrap();
        std::fs::create_dir_all(&fake).unwrap();
        // Writes what the script asks for: the newest version's address, the archive, or the sums.
        let curl = r##"#!/bin/bash
set -e
while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift ;; https:*) url=$1 ;; esac; shift; done
file=${url##*/}
case "$file" in
  latest) printf %s https://github.com/cli/cli/releases/tag/v9.8.7 ;;
  *.tar.gz)
    name=${file%.tar.gz}
    d=$(mktemp -d); mkdir -p "$d/$name/bin"
    printf '#!/bin/sh\necho gh version 9.8.7\nexit %s\n' "$(cat "$0.exit")" > "$d/$name/bin/gh"
    chmod 755 "$d/$name/bin/gh"
    tar -czf "$out" -C "$d" "$name"; rm -rf "$d"
    echo "$(sha256sum < "$out" | cut -d' ' -f1)  $file" > "$0.sums"
    if [ -e "$0.changed" ]; then echo more >> "$out"; fi ;;
  *_checksums.txt) cp "$0.sums" "$out" ;;
  *) exit 22 ;;
esac
"##;
        std::fs::write(fake.join("curl"), curl).unwrap();
        std::fs::set_permissions(fake.join("curl"), std::fs::Permissions::from_mode(0o755)).unwrap();
        let exit = |code: &str| std::fs::write(fake.join("curl.exit"), code).unwrap();
        let bin = home.join(".local/bin");
        let only_gh = || {
            let names: Vec<_> = std::fs::read_dir(&bin).unwrap().map(|e| e.unwrap().file_name()).collect();
            assert_eq!(names, ["gh"], "nothing half-made stays");
        };

        exit("0");
        std::fs::write(fake.join("curl.changed"), "").unwrap();
        let out = run_gh_sh(&home, &fake);
        assert!(!out.status.success());
        assert!(String::from_utf8_lossy(&out.stderr).contains("does not match its checksum"));
        assert!(!bin.join("gh").exists());

        std::fs::remove_file(fake.join("curl.changed")).unwrap();
        let out = run_gh_sh(&home, &fake);
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        assert!(crate::bin::is_executable(&bin.join("gh")));
        only_gh();

        let before = std::fs::read(bin.join("gh")).unwrap();
        exit("1");
        assert!(!run_gh_sh(&home, &fake).status.success());
        assert_eq!(std::fs::read(bin.join("gh")).unwrap(), before);
        only_gh();
        let _ = std::fs::remove_dir_all(&root);
    }

    /// The real download, into a scratch HOME: `cargo test real_gh_script -- --ignored --nocapture`.
    #[test]
    #[ignore]
    #[cfg(target_os = "linux")]
    fn real_gh_script() {
        let home = std::env::temp_dir().join(format!("mango-gh-real-{}", std::process::id()));
        std::fs::create_dir_all(&home).unwrap();
        let out = run_gh_sh(&home, &home);
        println!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
        assert!(out.status.success());
        println!("{:?}", crate::agents::version_of(&home.join(".local/bin/gh")));
        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn lore_uses_epics_installer() {
        let p = plan_for("lore", Os::Linux, &with(&["curl", "bash"])).unwrap();
        assert_eq!(p.argv, ["bash", "-c", LORE_SH]);
        assert_eq!(p.via, "Epic Games' installer");
        assert!(plan_for("lore", Os::Linux, &with(&["bash"])).is_none(), "needs curl");
        // Built for x86_64 here: Windows x64 has a release, an Intel Mac has none.
        if cfg!(target_arch = "x86_64") {
            let p = plan_for("lore", Os::Windows, &with(&["powershell"])).unwrap();
            assert_eq!(p.argv.last().unwrap(), LORE_PS1);
            assert!(plan_for("lore", Os::Mac, &with(&["curl", "bash"])).is_none());
        }
    }

    #[test]
    fn lore_is_offered_once() {
        // Get started and Settings > Version control > Lore install it through the one entry, with Epic's installer.
        assert_eq!(TOOLS.iter().filter(|t| t.0 == "lore").count(), 1);
        assert!(HOSTING_TOOLS.iter().all(|t| t.0 != "lore"));
        let lore = TOOLS.iter().find(|t| t.0 == "lore").unwrap();
        assert_eq!((lore.2, lore.3), ("lore", crate::lore_servers::HELP_URL));
        // Where Epic has no release (an Intel Mac, Windows on Arm) there is no plan: the dialog shows the download page.
        if cfg!(target_arch = "x86_64") {
            assert!(plan_for("lore", Os::Mac, &with(&["curl", "bash", "brew"])).is_none());
        }
        if cfg!(target_arch = "aarch64") {
            assert!(plan_for("lore", Os::Windows, &with(&["powershell"])).is_none());
        }
    }

    #[test]
    fn unknown_tools_have_no_plan() {
        assert!(plan_for("rm -rf /", Os::Linux, &with(&["sudo", "apt-get", "curl", "bash", "sh"])).is_none());
    }
}
