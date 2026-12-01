//! Run configurations: what a project says about how it runs (`run_manifests`), running a
//! configuration's command line in a terminal (`run_start`), and a remote project's ports
//! reachable on this computer (`run_forward`, `run_unforward`).
//!
//! The frontend decides what to offer from the manifests; nothing here interprets them. A
//! command line is the user's own, run by the shell like one typed into a terminal: here on
//! this computer (cmd.exe on Windows, the login shell elsewhere), or in a remote project as
//! the agent user inside its environment. Every value from the webview is checked first, and
//! reaches a remote shell only through `ssh::quote`.

use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::envs::ssh::{self, Mode};
use crate::envs::{blocking, hosts, parse_env_path, valid_env_key, EnvFolder, EnvHost};
use crate::git::EnvAt;

/* ---------- manifests ---------- */

/// A file that says how a project (or one of its sub-projects) runs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunManifest {
    /// Relative to the project folder, '/'-separated.
    pub path: String,
    /// Its text; `None` when only its presence counts, or it is too large or not text.
    pub content: Option<String>,
}

/// Files read along with their names.
const READ: &[&str] = &[
    "package.json",
    "pnpm-workspace.yaml",
    "deno.json",
    "deno.jsonc",
    "Cargo.toml",
    "go.mod",
    "pyproject.toml",
    "Pipfile",
    "Makefile",
    "makefile",
    "GNUmakefile",
    "justfile",
    "Justfile",
    "Procfile",
    "composer.json",
    "build.gradle",
    "build.gradle.kts",
    "docker-compose.yml",
    "docker-compose.yaml",
    "compose.yml",
    "compose.yaml",
];

/// Read too: any file ending so.
const READ_SUFFIX: &[&str] = &[".csproj"];

/// Files whose presence is all that counts.
const PRESENT: &[&str] = &[
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "bun.lockb",
    "bun.lock",
    "uv.lock",
    "poetry.lock",
    "gradlew",
    "mvnw",
    "pom.xml",
    "manage.py",
    "main.py",
    "app.py",
    "main.go",
    "Gemfile",
    "config.ru",
];

/// Folders never looked into (dependencies, build output, caches), besides any starting with '.'.
const SKIP_DIRS: &[&str] = &[
    "node_modules",
    "bower_components",
    "jspm_packages",
    "target",
    "dist",
    "build",
    "out",
    "vendor",
    "venv",
    "__pycache__",
    "site-packages",
    "coverage",
    "Pods",
    "DerivedData",
    "bin",
    "obj",
    // Unity's caches: Library/PackageCache alone holds hundreds of package.json files.
    "Library",
    "Temp",
];

/// How deep sub-projects are looked for: root files are depth 0, `packages/ui/lib/package.json` is 3.
const MAX_DEPTH: usize = 3;
/// At most this many manifests, the first by path.
const MAX_ENTRIES: usize = 300;
/// A file larger than this comes without its text.
const MAX_FILE: u64 = 256 * 1024;
/// All texts together; files past it come without theirs.
const MAX_TOTAL: u64 = 4 * 1024 * 1024;
/// A bound on the walk itself, for very wide trees.
const MAX_DIRS: usize = 20_000;

/// Is a file of this name a manifest, and if so, is its text read?
fn manifest_kind(name: &str) -> Option<bool> {
    if READ.contains(&name) || READ_SUFFIX.iter().any(|s| name.ends_with(s)) {
        Some(true)
    } else if PRESENT.contains(&name) {
        Some(false)
    } else {
        None
    }
}

fn skip_dir(name: &str) -> bool {
    name.starts_with('.') || SKIP_DIRS.contains(&name)
}

/// The file's text: UTF-8 (a byte order mark dropped), at most [`MAX_FILE`].
fn text_of(mut bytes: Vec<u8>) -> Option<String> {
    if bytes.len() as u64 > MAX_FILE {
        return None;
    }
    if bytes.starts_with(b"\xEF\xBB\xBF") {
        bytes.drain(..3);
    }
    String::from_utf8(bytes).ok()
}

/// Sort, keep the first [`MAX_ENTRIES`].
fn finish(mut found: Vec<RunManifest>) -> Vec<RunManifest> {
    found.sort_by(|a, b| a.path.cmp(&b.path));
    found.dedup_by(|a, b| a.path == b.path);
    found.truncate(MAX_ENTRIES);
    found
}

/* local */

fn plain_dir(p: &Path) -> bool {
    std::fs::symlink_metadata(p).is_ok_and(|m| m.file_type().is_dir())
}

fn plain_file(p: &Path) -> bool {
    std::fs::symlink_metadata(p).is_ok_and(|m| m.file_type().is_file())
}

fn join(rel: &str, name: &str) -> String {
    if rel.is_empty() {
        name.to_string()
    } else {
        format!("{rel}/{name}")
    }
}

/// The manifests of a folder on this computer. Links are never followed (on Windows that
/// includes junctions): nothing outside the folder is looked at or read.
fn scan_local(root: &Path) -> Vec<RunManifest> {
    let mut hits: Vec<(String, bool)> = Vec::new();
    let mut budget = MAX_DIRS;
    walk(root, "", 0, &mut hits, &mut budget);
    hits.sort();
    hits.dedup();
    hits.truncate(MAX_ENTRIES);
    let mut used = 0u64;
    let found = hits
        .into_iter()
        .map(|(path, read)| {
            let content = if read { read_local(root, &path, &mut used) } else { None };
            RunManifest { path, content }
        })
        .collect();
    finish(found)
}

fn walk(dir: &Path, rel: &str, depth: usize, hits: &mut Vec<(String, bool)>, budget: &mut usize) {
    if *budget == 0 {
        return;
    }
    *budget -= 1;
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let mut subdirs: Vec<(PathBuf, String)> = Vec::new();
    let (mut cargo, mut go) = (false, false);
    for e in entries.flatten() {
        // Not followed: a link (or junction) is neither a file nor a folder here.
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_symlink() {
            continue;
        }
        let name = e.file_name();
        let Some(name) = name.to_str().filter(|n| !n.chars().any(char::is_control)) else { continue };
        if ft.is_dir() {
            if depth < MAX_DEPTH && !skip_dir(name) {
                subdirs.push((e.path(), join(rel, name)));
            }
        } else if ft.is_file() {
            if let Some(read) = manifest_kind(name) {
                hits.push((join(rel, name), read));
                cargo |= name == "Cargo.toml";
                go |= name == "go.mod";
            }
        }
    }
    // A Rust binary crate, and Go's `cmd/<name>/main.go` commands: presence only.
    if cargo && plain_dir(&dir.join("src")) && plain_file(&dir.join("src").join("main.rs")) {
        hits.push((join(rel, "src/main.rs"), false));
    }
    if go && plain_dir(&dir.join("cmd")) {
        if let Ok(cmds) = std::fs::read_dir(dir.join("cmd")) {
            for c in cmds.flatten() {
                let Some(name) = c.file_name().to_str().map(str::to_string) else { continue };
                if name.chars().any(char::is_control) || !c.file_type().is_ok_and(|t| t.is_dir() && !t.is_symlink()) {
                    continue;
                }
                if plain_file(&c.path().join("main.go")) {
                    hits.push((join(rel, &format!("cmd/{name}/main.go")), false));
                }
            }
        }
    }
    subdirs.sort();
    for (path, sub) in subdirs {
        walk(&path, &sub, depth + 1, hits, budget);
    }
}

fn read_local(root: &Path, rel: &str, used: &mut u64) -> Option<String> {
    let path = root.join(rel);
    let meta = std::fs::symlink_metadata(&path).ok()?;
    if !meta.file_type().is_file() || meta.len() > MAX_FILE || *used + meta.len() > MAX_TOTAL {
        return None;
    }
    let text = text_of(std::fs::read(&path).ok()?)?;
    *used += text.len() as u64;
    Some(text)
}

/* remote */

/// Printed before anything else, so whatever a login profile prints is skipped.
const MARK: &[u8] = b"\0mango-run\0";

/// `-name 'a' -o -name 'b' …`. The names are constants of plain characters (a test checks).
fn find_names<'a>(names: impl IntoIterator<Item = &'a str>) -> String {
    names.into_iter().map(|n| format!("-name '{n}'")).collect::<Vec<_>>().join(" -o ")
}

/// The bash script that finds the manifests inside an environment, run in the project folder
/// (`as_agent_plain`'s cwd). Built only from this file's constants; it takes no arguments.
/// Prints [`MARK`], then per manifest `P\t<path>` (presence), or `C\t<path>` and a line of
/// base64 of its content. `find` does not follow links (`-type f` leaves them out), and the
/// `src/main.rs` and `cmd/*/main.go` checks refuse links on the way.
fn remote_script() -> String {
    let prune = find_names(std::iter::once(".*").chain(SKIP_DIRS.iter().copied()));
    let names = find_names(READ.iter().chain(PRESENT).copied());
    let suffixes = READ_SUFFIX.iter().map(|s| format!("-name '*{s}'")).collect::<Vec<_>>().join(" -o ");
    let read_case = READ.iter().map(|n| n.to_string()).chain(READ_SUFFIX.iter().map(|s| format!("*{s}"))).collect::<Vec<_>>().join("|");
    format!(
        r#"printf '\000mango-run\000'
nl='
'
n=0
used=0
emit() {{
  case $1 in *"$nl"*) return ;; esac
  [ "$n" -ge {max} ] && return
  n=$((n + 1))
  if [ "$2" = 1 ]; then
    size=$(wc -c < "$1" 2>/dev/null | tr -d ' ')
    case $size in ''|*[!0-9]*) size=-1 ;; esac
    if [ "$size" -ge 0 ] && [ "$size" -le {one} ] && [ $((used + size)) -le {total} ] && b=$(base64 -w0 < "$1" 2>/dev/null); then
      used=$((used + size))
      printf 'C\t%s\n%s\n' "$1" "$b"
      return
    fi
  fi
  printf 'P\t%s\n' "$1"
}}
LC_ALL=C find . -mindepth 1 -maxdepth {depth} \( -type d \( {prune} \) -prune \) -o \( -type f \( {names} -o {suffixes} \) -print0 \) 2>/dev/null | LC_ALL=C sort -z | {{
  while IFS= read -r -d '' p; do
    p=${{p#./}}
    name=${{p##*/}}
    case $p in */*) d=${{p%/*}}/ ;; *) d= ;; esac
    case $name in {read_case}) emit "$p" 1 ;; *) emit "$p" 0 ;; esac
    case $name in
      Cargo.toml)
        [ -L "./${{d}}src" ] || [ -L "./${{d}}src/main.rs" ] || {{ [ -f "./${{d}}src/main.rs" ] && emit "${{d}}src/main.rs" 0; }} ;;
      go.mod)
        if [ -d "./${{d}}cmd" ] && [ ! -L "./${{d}}cmd" ]; then
          for m in "./${{d}}cmd"/*/main.go; do
            [ -f "$m" ] && [ ! -L "$m" ] && [ ! -L "${{m%/main.go}}" ] && emit "${{m#./}}" 0
          done
        fi ;;
    esac
  done
}}
exit 0
"#,
        max = MAX_ENTRIES,
        one = MAX_FILE,
        total = MAX_TOTAL,
        depth = MAX_DEPTH + 1,
    )
}

/// A relative path as the script printed it, or `None` when it is not one.
fn clean_remote_path(p: &str) -> Option<String> {
    let p = p.strip_prefix("./").unwrap_or(p);
    let ok = !p.is_empty()
        && !p.starts_with('/')
        && !p.split('/').any(|c| c.is_empty() || c == "." || c == "..")
        && !p.chars().any(|c| c.is_control());
    ok.then(|| p.to_string())
}

/// Is this a path the script may print: a manifest's name, or a Rust crate's `src/main.rs`?
fn is_manifest_path(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    manifest_kind(name).is_some() || path == "src/main.rs" || path.ends_with("/src/main.rs")
}

/// Read [`remote_script`]'s output. `None` when the script never ran (no [`MARK`]). Output cut
/// short (it hit its cap) keeps what is whole: a record without its line break is dropped, and
/// a text without its line break is left out.
fn parse_remote(stdout: &[u8]) -> Option<Vec<RunManifest>> {
    let at = stdout.windows(MARK.len()).position(|w| w == MARK)?;
    let body = String::from_utf8_lossy(&stdout[at + MARK.len()..]);
    let pieces: Vec<&str> = body.split('\n').collect();
    // Every piece but the last ended with a line break.
    let whole = pieces.len() - 1;
    let mut found = Vec::new();
    let mut i = 0;
    while i < whole {
        let line = pieces[i];
        i += 1;
        let (read, path) = match line.split_once('\t') {
            Some(("C", p)) => (true, p),
            Some(("P", p)) => (false, p),
            _ => continue,
        };
        let content = if read {
            let text = if i < whole { STANDARD.decode(pieces[i]).ok().and_then(text_of) } else { None };
            i += 1;
            text
        } else {
            None
        };
        let Some(path) = clean_remote_path(path).filter(|p| is_manifest_path(p)) else { continue };
        // Only what this side would read comes with a text.
        let readable = path.rsplit('/').next().and_then(manifest_kind) == Some(true);
        found.push(RunManifest { path, content: if readable { content } else { None } });
    }
    Some(finish(found))
}

fn remote_manifests(at: &EnvAt) -> Result<Vec<RunManifest>, String> {
    let argv: Vec<String> = vec!["bash".into(), "-c".into(), remote_script(), "mango-run".into()];
    // Every text in base64, every path, and room for a login profile's chatter.
    let cap = (MAX_TOTAL as usize) * 4 / 3 + MAX_ENTRIES * 4200 + 64 * 1024;
    let out = at.run_plain(&[], &argv, None, cap, Duration::from_secs(60))?;
    parse_remote(&out.stdout).ok_or_else(|| out.error("Looking for the project's run files"))
}

#[tauri::command]
pub async fn run_manifests(app: AppHandle, path: String) -> Result<Vec<RunManifest>, String> {
    blocking(move || match crate::vcs::env_at(&app, &path) {
        Some(at) => remote_manifests(&at?),
        None => {
            let root = PathBuf::from(path.trim());
            if path.trim().is_empty() || !root.is_absolute() || !root.is_dir() {
                return Err(format!("{} is not a folder on this computer.", path.trim()));
            }
            Ok(scan_local(&root))
        }
    })
    .await
}

/* ---------- running a command line ---------- */

/// One of a run configuration's environment variables.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunEnvVar {
    pub name: String,
    pub value: String,
}

const MAX_COMMAND: usize = 16 * 1024;

fn valid_command(command: &str) -> Result<(), String> {
    if command.trim().is_empty() {
        return Err("This run configuration has no command. Type the command line to run.".into());
    }
    if command.contains('\0') {
        return Err("The command contains a NUL character, which no shell accepts. Remove it.".into());
    }
    if command.len() > MAX_COMMAND {
        return Err(format!(
            "The command is too long ({} KB; at most 16 KB). Put it in a script and run that instead.",
            command.len().div_ceil(1024)
        ));
    }
    Ok(())
}

fn valid_env(env: &[RunEnvVar]) -> Result<Vec<(String, String)>, String> {
    env.iter()
        .map(|v| {
            if !valid_env_key(&v.name) {
                return Err(format!(
                    "\"{}\" can't be an environment variable name: use letters, digits and _, not starting with a digit.",
                    v.name
                ));
            }
            if v.value.contains('\0') {
                return Err(format!("The value of {} contains a NUL character. Remove it.", v.name));
            }
            Ok((v.name.clone(), v.value.clone()))
        })
        .collect()
}

/// Where cmd.exe finds the command line on Windows (see [`cmd_argv`]).
const COMMAND_VAR: &str = "MANGO_RUN_COMMAND";

/// `^`-escape every character cmd.exe treats specially (and quotes, so it never enters a quoted
/// region where carets would stay): cmd turns the result back into exactly `s` and runs nothing.
fn cmd_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for c in s.chars() {
        if "^&|<>()\"%!".contains(c) {
            out.push('^');
        }
        out.push(c);
    }
    out
}

/// Windows: run `command` like a line typed at a cmd.exe prompt.
///
/// The obvious `cmd /d /s /c <command>` does not survive portable_pty: it quotes an argument with
/// spaces or quotes the way C programs parse them (`"` becomes `\"`), which cmd.exe does not undo,
/// so `echo "b c"` would print `\"b c\"` and a quoted program path breaks. It offers no raw command
/// line either. So the command line travels in an environment variable instead, and the argv holds
/// nothing portable_pty quotes: `cmd /d /v:off /s /c %MANGO_RUN_COMMAND%`. cmd expands that before
/// it parses the line, but does not expand variables inside the value again; so the value is a
/// second cmd.exe started the usual way (`"cmd" /d /s /c "<command>"`), every special character
/// `^`-escaped so the first one passes it on unchanged, after clearing the variable so nothing
/// below sees it. The second cmd treats the command exactly as typed: `&&`, pipes, quotes and
/// `%VAR%`. Proven by `tests::cmd_runs_command_lines_as_typed` (cmd.exe itself, Windows only).
fn cmd_argv(comspec: &str, command: &str) -> Result<(Vec<String>, (String, String)), String> {
    if command.contains(['\r', '\n']) {
        return Err("On Windows a command is one line: join the steps with && instead of line breaks.".into());
    }
    let inner = format!("\"{comspec}\" /d /s /c \"{command}\"");
    let value = format!("set \"{COMMAND_VAR}=\" & {}", cmd_escape(&inner));
    let argv = [comspec, "/d", "/v:off", "/s", "/c", &format!("%{COMMAND_VAR}%")].map(String::from).to_vec();
    Ok((argv, (COMMAND_VAR.to_string(), value)))
}

/// Elsewhere: the user's login shell when it takes `-l -c` the POSIX way (fish does too), else `/bin/sh`.
fn shell_argv(login_shell: Option<&str>, command: &str) -> Vec<String> {
    let name = login_shell.and_then(|s| Path::new(s).file_name()).and_then(|n| n.to_str()).unwrap_or("");
    let shell = match (name, login_shell) {
        ("bash" | "zsh" | "sh" | "dash" | "ksh" | "ksh93" | "mksh" | "yash" | "fish", Some(path)) => path,
        _ => "/bin/sh",
    };
    vec![shell.to_string(), "-l".into(), "-c".into(), command.to_string()]
}

fn comspec() -> String {
    std::env::var("ComSpec")
        .ok()
        .filter(|c| Path::new(c).is_absolute() && Path::new(c).is_file())
        .or_else(|| std::env::var("SystemRoot").ok().map(|r| format!(r"{r}\System32\cmd.exe")))
        .unwrap_or_else(|| "cmd.exe".into())
}

/// The argv (and any variable it needs) running `command` on this computer.
fn local_argv(command: &str) -> Result<(Vec<String>, Option<(String, String)>), String> {
    if cfg!(windows) {
        let (argv, var) = cmd_argv(&comspec(), command)?;
        Ok((argv, Some(var)))
    } else {
        let login = crate::shells::default_profile().map(|p| p.path);
        Ok((shell_argv(login.as_deref(), command), None))
    }
}

/// Master-side argv: `command` in a login bash as the agent user, in `dir` inside the instance,
/// with `env` added. Each argument (each `NAME=value` included) is quoted for the remote shell
/// by `ssh::argv`; `incus exec` hands them on without another shell.
fn remote_line(host: &EnvHost, f: &EnvFolder, command: &str, env: &[(String, String)]) -> Result<Vec<String>, String> {
    let inner = ssh::as_agent(Some(&f.dir), env, &["bash".into(), "-lc".into(), command.into()]);
    ssh::in_instance(host, &f.instance, Mode::Tty, &inner)
}

/* ---------- a port that is taken ---------- */

/// How far past a taken port a free one is looked for.
const PORT_SEARCH: u16 = 100;
/// A rerun's last process may hold its port a moment after it ended: looked at again this often here…
const SETTLE_STEP: Duration = Duration::from_millis(250);
const SETTLE_LOCAL: usize = 8;
/// …and inside an environment, where each look is a round trip.
const SETTLE_REMOTE_STEP: Duration = Duration::from_millis(700);
const SETTLE_REMOTE: usize = 2;

/// The first port from `want` on that `busy` does not report, within [`PORT_SEARCH`]; `want` when all are.
fn first_free(want: u16, busy: impl Fn(u16) -> bool) -> u16 {
    (want..=want.saturating_add(PORT_SEARCH)).find(|p| !busy(*p)).unwrap_or(want)
}

/// Does something hold `port` on this computer? Something answers on it at either loopback address, or it
/// cannot be bound on all addresses (another listener, or a port Windows keeps for itself).
pub(crate) fn local_port_busy(port: u16) -> bool {
    use std::io::ErrorKind;
    use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpListener, TcpStream};
    // A closed port on Windows answers only after retries: no answer this soon is no listener.
    let answers = |ip: IpAddr| TcpStream::connect_timeout(&SocketAddr::new(ip, port), Duration::from_millis(150)).is_ok();
    let held = |ip: IpAddr| {
        matches!(TcpListener::bind(SocketAddr::new(ip, port)), Err(e) if matches!(e.kind(), ErrorKind::AddrInUse | ErrorKind::PermissionDenied))
    };
    answers(Ipv4Addr::LOCALHOST.into())
        || answers(Ipv6Addr::LOCALHOST.into())
        || held(Ipv4Addr::UNSPECIFIED.into())
        || held(Ipv6Addr::UNSPECIFIED.into())
}

/// The port a run on this computer gets: `want` when it is free, else the next free one. A rerun
/// (`settle`) first gives the process it replaces a moment to let go of it. Blocking.
fn pick_local_port(want: u16, settle: bool) -> u16 {
    if settle && local_port_busy(want) {
        for _ in 0..SETTLE_LOCAL {
            std::thread::sleep(SETTLE_STEP);
            if !local_port_busy(want) {
                return want;
            }
        }
    }
    first_free(want, local_port_busy)
}

/// Instance-side script printing the TCP ports something listens on (IPv4 and IPv6), one per line,
/// then `end`. Read from /proc, so it needs nothing installed; a constant, it takes no arguments.
const LISTENING: &str = r#"for f in /proc/net/tcp /proc/net/tcp6; do
  [ -r "$f" ] || continue
  while read -r _ l _ s _; do [ "$s" = 0A ] && echo $((16#${l##*:})); done < "$f"
done
echo end"#;

/// [`LISTENING`]'s output: the ports, or `None` when it did not finish.
fn parse_listening(out: &str) -> Option<std::collections::HashSet<u16>> {
    let lines: Vec<&str> = out.lines().map(str::trim).collect();
    let end = lines.iter().rposition(|l| *l == "end")?;
    Some(lines[..end].iter().filter_map(|l| l.parse().ok()).collect())
}

fn remote_listening(host: &EnvHost, f: &EnvFolder) -> Option<std::collections::HashSet<u16>> {
    let inner = ssh::as_agent_plain(None, &[], &["bash".into(), "-c".into(), LISTENING.into()]);
    let argv = ssh::in_instance(host, &f.instance, Mode::Batch, &inner).ok()?;
    parse_listening(&ssh::run(host, &argv, Duration::from_secs(20)).ok()?)
}

/// [`pick_local_port`] inside a remote project's environment. A look that fails keeps `want`: the run
/// itself says what is wrong. Blocking.
fn pick_remote_port(host: &EnvHost, f: &EnvFolder, want: u16, settle: bool) -> u16 {
    let Some(mut held) = remote_listening(host, f) else { return want };
    if settle && held.contains(&want) {
        for _ in 0..SETTLE_REMOTE {
            std::thread::sleep(SETTLE_REMOTE_STEP);
            match remote_listening(host, f) {
                Some(now) => held = now,
                None => break,
            }
            if !held.contains(&want) {
                break;
            }
        }
    }
    first_free(want, |p| held.contains(&p))
}

/// A run that started.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunStarted {
    /// Its terminal's pty id.
    pub id: String,
    /// The port it was given (`None`: none was asked for).
    pub port: Option<u16>,
}

fn valid_port_ask(port: Option<i64>, vars: &[String]) -> Result<Option<u16>, String> {
    if let Some(v) = vars.iter().find(|v| !valid_env_key(v)) {
        return Err(format!("\"{v}\" can't be an environment variable name: use letters, digits and _, not starting with a digit."));
    }
    port.map(|p| u16::try_from(p).ok().filter(|p| *p > 0).ok_or_else(|| format!("{p} is not a port: use a number from 1 to 65535.")))
        .transpose()
}

/// The variables that give the process `given` in place of `want` (nothing when it got its own).
fn moved_env(env: &mut Vec<(String, String)>, want: Option<u16>, given: Option<u16>, vars: &[String]) {
    if let (Some(want), Some(given)) = (want, given) {
        if want != given {
            env.extend(vars.iter().map(|v| (v.clone(), given.to_string())));
        }
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn run_start(
    app: AppHandle,
    state: State<'_, crate::pty::PtyState>,
    cwd: String,
    command: String,
    env: Vec<RunEnvVar>,
    port: Option<i64>,
    port_vars: Vec<String>,
    settle: bool,
    cols: u16,
    rows: u16,
) -> Result<RunStarted, String> {
    valid_command(&command)?;
    let mut env = valid_env(&env)?;
    // A port is looked at only where it can be moved: without a variable to pass it, the run keeps its own.
    let want = valid_port_ask(port, &port_vars)?.filter(|_| !port_vars.is_empty());
    if let Some(folder) = parse_env_path(&cwd) {
        let f = folder?;
        let (host, given) = {
            let (app, f) = (app.clone(), f.clone());
            blocking(move || {
                let host = hosts::get(&app, &f.host_id)?;
                let given = want.map(|w| pick_remote_port(&host, &f, w, settle));
                Ok((host, given))
            })
            .await?
        };
        moved_env(&mut env, want, given, &port_vars);
        let argv = ssh::argv(&host, Mode::Tty, &remote_line(&host, &f, &command, &env)?)?;
        let id = crate::pty::start(app, &state, None, cols, rows, Some(argv), &[])?;
        return Ok(RunStarted { id, port: given });
    }
    let dir = PathBuf::from(cwd.trim());
    if cwd.trim().is_empty() || !dir.is_absolute() {
        return Err(format!("\"{cwd}\" is not a folder path. Choose the folder to run in."));
    }
    if !dir.is_dir() {
        return Err(format!("The folder {} does not exist (any more). Choose another one to run in.", dir.display()));
    }
    let given = match want {
        Some(w) => Some(blocking(move || Ok(pick_local_port(w, settle))).await?),
        None => None,
    };
    moved_env(&mut env, want, given, &port_vars);
    let (argv, var) = local_argv(&command)?;
    let mut pairs: Vec<(&str, &str)> = env.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
    if let Some((k, v)) = &var {
        pairs.push((k.as_str(), v.as_str()));
    }
    let id = crate::pty::start(app, &state, Some(dir.to_string_lossy().into_owned()), cols, rows, Some(argv), &pairs)?;
    Ok(RunStarted { id, port: given })
}

/* ---------- forwarded ports ---------- */

/// A port of a remote project's environment, reachable on this computer's loopback.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunForward {
    /// The env:// project it belongs to.
    pub project: String,
    /// The port inside the environment.
    pub port: u16,
    /// The port on 127.0.0.1 here.
    pub local: u16,
}

fn forward_target(project: &str, port: i64) -> Result<(EnvFolder, u16), String> {
    let port = u16::try_from(port)
        .ok()
        .filter(|p| *p > 0)
        .ok_or_else(|| format!("{port} is not a port: use a number from 1 to 65535."))?;
    let f = parse_env_path(project).ok_or("Only a port of a project in a remote environment can be forwarded.")??;
    Ok((f, port))
}

#[tauri::command]
pub async fn run_forward(app: AppHandle, project: String, port: i64) -> Result<RunForward, String> {
    let (f, port) = forward_target(&project, port)?;
    let local = blocking(move || crate::browser_remote::open_forward(&app, &f, port)).await?;
    Ok(RunForward { project, port, local })
}

#[tauri::command]
pub async fn run_unforward(app: AppHandle, project: String, port: i64) -> Result<(), String> {
    let (f, port) = forward_target(&project, port)?;
    // Ending its connections kills their ssh processes: off the UI thread.
    blocking(move || {
        crate::browser_remote::close_forward(&app, &f, port);
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn host() -> EnvHost {
        EnvHost {
            id: "h".into(),
            name: "forge".into(),
            ssh: "me@forge".into(),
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
    fn manifest_names() {
        assert_eq!(manifest_kind("package.json"), Some(true));
        assert_eq!(manifest_kind("Api.csproj"), Some(true));
        assert_eq!(manifest_kind("compose.yaml"), Some(true));
        assert_eq!(manifest_kind("yarn.lock"), Some(false));
        assert_eq!(manifest_kind("main.go"), Some(false));
        assert_eq!(manifest_kind("README.md"), None);
        assert_eq!(manifest_kind("package.json.bak"), None);
        for d in [".git", ".venv", ".next", "node_modules", "target", "venv", "Library", "bin", "obj"] {
            assert!(skip_dir(d), "{d}");
        }
        for d in ["apps", "web", "env", "src", "cmd", "packages"] {
            assert!(!skip_dir(d), "{d}");
        }
        // Every name goes into the remote script unescaped (inside '…' and a `case` pattern).
        for n in READ.iter().chain(PRESENT).chain(SKIP_DIRS).chain(READ_SUFFIX) {
            assert!(n.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c)), "{n}");
        }
        // No name is both read and present-only.
        assert!(READ.iter().all(|n| !PRESENT.contains(n)));
    }

    #[test]
    fn scans_a_local_tree() {
        let root = std::env::temp_dir().join(format!("mango-run-{}", uuid::Uuid::new_v4().simple()));
        let w = |rel: &str, text: &str| {
            let p = root.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, text).unwrap();
        };
        w("package.json", "{\"scripts\":{\"dev\":\"vite\"}}");
        w("pnpm-lock.yaml", "lock");
        w("apps/web/package.json", "\u{feff}{}");
        w("packages/ui/lib/package.json", "{}"); // depth 3: the deepest
        w("packages/ui/lib/deep/package.json", "{}"); // depth 4: too deep
        w("node_modules/x/package.json", "{}");
        w(".hidden/package.json", "{}");
        w("svc/Cargo.toml", "[package]");
        w("svc/src/main.rs", "fn main() {}");
        w("api/go.mod", "module api");
        w("api/cmd/server/main.go", "package main");
        w("api/cmd/README.md", "no");
        w("dotnet/Api.csproj", "<Project/>");
        w("big/Makefile", &"x".repeat(MAX_FILE as usize + 1));
        w("bin/Makefile", "skipped");
        std::fs::write(root.join("bad.json"), [0xff, 0xfe]).unwrap();
        w("tool/Procfile", "");
        std::fs::write(root.join("tool/Procfile"), [0xff, 0xfe, 0x00]).unwrap();

        let got = scan_local(&root);
        let paths: Vec<&str> = got.iter().map(|m| m.path.as_str()).collect();
        assert_eq!(
            paths,
            [
                "api/cmd/server/main.go",
                "api/go.mod",
                "apps/web/package.json",
                "big/Makefile",
                "dotnet/Api.csproj",
                "package.json",
                "packages/ui/lib/package.json",
                "pnpm-lock.yaml",
                "svc/Cargo.toml",
                "svc/src/main.rs",
                "tool/Procfile",
            ]
        );
        let get = |p: &str| got.iter().find(|m| m.path == p).unwrap().content.clone();
        assert_eq!(get("package.json").as_deref(), Some("{\"scripts\":{\"dev\":\"vite\"}}"));
        assert_eq!(get("apps/web/package.json").as_deref(), Some("{}"), "the BOM is dropped");
        assert_eq!(get("pnpm-lock.yaml"), None);
        assert_eq!(get("svc/src/main.rs"), None);
        assert_eq!(get("big/Makefile"), None, "too large");
        assert_eq!(get("tool/Procfile"), None, "not text");
        assert_eq!(get("dotnet/Api.csproj").as_deref(), Some("<Project/>"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn remote_script_is_built_from_the_tables() {
        let s = remote_script();
        assert!(s.starts_with("printf '\\000mango-run\\000'\n"));
        assert!(s.contains("-maxdepth 4 "));
        assert!(s.contains("-name '.*' -o -name 'node_modules'"));
        assert!(s.contains("-name 'package.json'"));
        assert!(s.contains("-name 'config.ru'"));
        assert!(s.contains("-name '*.csproj'"));
        assert!(s.contains("case $name in package.json|pnpm-workspace.yaml|"));
        assert!(s.contains("|compose.yaml|*.csproj) emit \"$p\" 1"));
        assert!(!s.contains("yarn.lock|"), "presence-only names are not read");
        assert!(s.contains("[ \"$n\" -ge 300 ]") && s.contains("-le 262144 ]") && s.contains("-le 4194304 ]"));
        // Fits a Windows command line with room to spare once quoted for ssh.
        let argv: Vec<String> = vec!["bash".into(), "-c".into(), s, "mango-run".into()];
        assert!(ssh::windows_length(&argv) < 8000);
    }

    #[test]
    fn reads_remote_output() {
        let mut out = b"Welcome to the profile\n".to_vec();
        out.extend_from_slice(MARK);
        let pkg = STANDARD.encode("{\"name\":\"x\"}");
        let bom = STANDARD.encode(b"\xEF\xBB\xBF[package]");
        let bin = STANDARD.encode([0xffu8, 0xfe]);
        let text = format!(
            "C\tpackage.json\n{pkg}\nP\tpnpm-lock.yaml\nC\tsvc/Cargo.toml\n{bom}\nP\tsvc/src/main.rs\nC\tweird\tname/Makefile\n{pkg}\n\
             C\tbin.json\n{bin}\nP\t../escape/package.json\nP\t/abs/package.json\nP\ta//b/go.mod\nnoise\nC\tyarn.lock\n{pkg}\nC\tcut/package.json\n"
        );
        out.extend_from_slice(text.as_bytes());
        let got = parse_remote(&out).unwrap();
        let shown: Vec<(&str, Option<&str>)> = got.iter().map(|m| (m.path.as_str(), m.content.as_deref())).collect();
        assert_eq!(
            shown,
            [
                ("cut/package.json", None),
                ("package.json", Some("{\"name\":\"x\"}")),
                ("pnpm-lock.yaml", None),
                ("svc/Cargo.toml", Some("[package]")),
                ("svc/src/main.rs", None),
                ("yarn.lock", None),
            ]
        );
        // Dropped: names the script never prints (`bin.json`), paths with control characters,
        // outside the folder or not normal, and a record cut off before its line break.
        let mut cut = MARK.to_vec();
        cut.extend_from_slice(format!("C\tpackage.json\n{pkg}\nP\tgo.m").as_bytes());
        assert_eq!(parse_remote(&cut).unwrap(), [RunManifest { path: "package.json".into(), content: Some("{\"name\":\"x\"}".into()) }]);
        assert!(parse_remote(b"no mark here").is_none());
        assert_eq!(parse_remote(MARK).unwrap(), Vec::new());
    }

    #[test]
    fn checks_commands_and_env() {
        assert!(valid_command("pnpm dev").is_ok());
        assert!(valid_command("  ").unwrap_err().contains("no command"));
        assert!(valid_command("a\0b").unwrap_err().contains("NUL"));
        assert!(valid_command(&"x".repeat(MAX_COMMAND + 1)).unwrap_err().contains("too long"));
        let var = |n: &str, v: &str| RunEnvVar { name: n.into(), value: v.into() };
        assert_eq!(valid_env(&[var("PORT", "3000")]).unwrap(), [("PORT".to_string(), "3000".to_string())]);
        assert!(valid_env(&[var("1X", "")]).is_err());
        assert!(valid_env(&[var("A-B", "")]).is_err());
        assert!(valid_env(&[var("A=B", "")]).is_err());
        assert!(valid_env(&[var("", "")]).is_err());
        assert!(valid_env(&[var("A", "x\0y")]).unwrap_err().contains("NUL"));
    }

    #[test]
    fn unix_shells() {
        let c = "pnpm dev && echo \"b c\"";
        assert_eq!(shell_argv(Some("/bin/zsh"), c), ["/bin/zsh", "-l", "-c", c]);
        assert_eq!(shell_argv(Some("/usr/local/bin/fish"), c), ["/usr/local/bin/fish", "-l", "-c", c]);
        assert_eq!(shell_argv(Some("/usr/bin/nu"), c), ["/bin/sh", "-l", "-c", c]);
        assert_eq!(shell_argv(Some("/bin/tcsh"), c), ["/bin/sh", "-l", "-c", c]);
        assert_eq!(shell_argv(None, c), ["/bin/sh", "-l", "-c", c]);
    }

    #[test]
    fn cmd_line_is_escaped() {
        let (argv, (name, value)) = cmd_argv(r"C:\WINDOWS\system32\cmd.exe", "echo a && echo \"b c\" %X%").unwrap();
        assert_eq!(argv, [r"C:\WINDOWS\system32\cmd.exe", "/d", "/v:off", "/s", "/c", "%MANGO_RUN_COMMAND%"]);
        // portable_pty quotes an argument only with whitespace or '"' in it: these pass as they are.
        assert!(argv[1..].iter().all(|a| !a.contains([' ', '\t', '\n', '\x0b', '"'])));
        assert_eq!(name, "MANGO_RUN_COMMAND");
        assert_eq!(
            value,
            r#"set "MANGO_RUN_COMMAND=" & ^"C:\WINDOWS\system32\cmd.exe^" /d /s /c ^"echo a ^&^& echo ^"b c^" ^%X^%^""#
        );
        assert!(cmd_argv("cmd.exe", "a\nb").unwrap_err().contains("one line"));
        assert_eq!(cmd_escape("a^b|c<d>e(f)g!h"), "a^^b^|c^<d^>e^(f^)g^!h");
    }

    /// The real cmd.exe, through the same argv and variable `run_start` gives the terminal.
    #[cfg(windows)]
    #[test]
    fn cmd_runs_command_lines_as_typed() {
        let run = |command: &str| {
            let (argv, (k, v)) = cmd_argv(&comspec(), command).unwrap();
            let mut cmd = std::process::Command::new(&argv[0]);
            cmd.args(&argv[1..]).env(k, v).env("MANGO_TEST_VAR", "from-env").env_remove("NOPE_NOT_SET");
            let out = cmd.output().unwrap();
            (String::from_utf8_lossy(&out.stdout).replace("\r\n", "\n"), out.status.code())
        };
        assert_eq!(run("echo a&& echo \"b c\""), ("a\n\"b c\"\n".into(), Some(0)));
        assert_eq!(run("echo \"a & b\"& echo x"), ("\"a & b\"\nx\n".into(), Some(0)));
        assert_eq!(run("echo %MANGO_TEST_VAR% 50% %NOPE_NOT_SET%"), ("from-env 50% %NOPE_NOT_SET%\n".into(), Some(0)));
        assert_eq!(run("echo [%MANGO_RUN_COMMAND%]"), ("[%MANGO_RUN_COMMAND%]\n".into(), Some(0)), "the variable is gone");
        assert_eq!(run("(echo p) && echo ^& c!x!"), ("p\n& c!x!\n".into(), Some(0)));
        assert_eq!(run("exit /b 7").1, Some(7));
        assert_eq!(run("\"%ComSpec%\" /d /c \"echo q r\"").0, "q r\n");
    }

    /// The same through a real ConPTY and portable_pty's own argument quoting (`cargo test -- --ignored`).
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn cmd_through_a_real_pty() {
        use portable_pty::{native_pty_system, CommandBuilder, PtySize};
        use std::io::{Read, Write};
        let (argv, (k, v)) = cmd_argv(&comspec(), "echo a&& echo \"b c\"&& exit /b 3").unwrap();
        let pair = native_pty_system().openpty(PtySize { rows: 24, cols: 120, pixel_width: 0, pixel_height: 0 }).unwrap();
        let mut cmd = CommandBuilder::new(&argv[0]);
        cmd.args(&argv[1..]);
        cmd.env(k, v);
        let mut child = pair.slave.spawn_command(cmd).unwrap();
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().unwrap();
        // portable_pty asks ConPTY to inherit the cursor, so conhost asks where it is (ESC[6n) and
        // waits for the answer, which xterm.js gives in the app: give it here.
        let mut writer = pair.master.take_writer().unwrap();
        writer.write_all(b"\x1b[1;1R").unwrap();
        let reading = std::thread::spawn(move || {
            let mut all = Vec::new();
            let mut buf = [0u8; 4096];
            while let Ok(n) = reader.read(&mut buf) {
                if n == 0 {
                    break;
                }
                all.extend_from_slice(&buf[..n]);
            }
            String::from_utf8_lossy(&all).into_owned()
        });
        let status = child.wait().unwrap();
        std::thread::sleep(Duration::from_millis(300));
        drop(writer);
        drop(pair.master);
        let text = reading.join().unwrap();
        assert_eq!(status.exit_code(), 3);
        assert!(text.contains("\"b c\""), "{text:?}");
        assert!(!text.contains("\\\""), "{text:?}");
    }

    #[test]
    fn remote_values_are_quoted() {
        let f = EnvFolder { host_id: "h".into(), instance: "dev".into(), dir: "/home/agent/my app".into() };
        let hostile = "a b'\"$(id);x`id`\\ $HOME\n& rm -rf ~";
        let env = vec![("TOKEN".to_string(), hostile.to_string())];
        let command = "pnpm dev --port $PORT; echo 'done'";
        let remote = remote_line(&host(), &f, command, &env).unwrap();
        let l = ssh::line(&remote);
        assert!(l.starts_with("incus exec dev -t -- runuser -u agent -- env "), "{l}");
        assert!(l.contains(&format!(" {} ", ssh::quote(&format!("TOKEN={hostile}")))), "{l}");
        assert!(l.contains("'TOKEN=a b'\\''\"$(id);x`id`\\ $HOME\n& rm -rf ~'"), "{l}");
        assert!(l.contains(" '/home/agent/my app' bash -lc 'pnpm dev --port $PORT; echo '\\''done'\\'''"), "{l}");
        // A POSIX shell splits it back into exactly these arguments (when one is around).
        if let Some(sh) = crate::bin::find("sh") {
            let script = format!("set -- {l}; for a; do printf '%s\\0' \"$a\"; done");
            let out = std::process::Command::new(sh).arg("-c").arg(script).output().unwrap();
            let words: Vec<String> =
                out.stdout.split(|b| *b == 0).filter(|w| !w.is_empty()).map(|w| String::from_utf8_lossy(w).into_owned()).collect();
            assert_eq!(words, remote);
        } else {
            eprintln!("remote_values_are_quoted: no sh here, the round trip through a shell was skipped");
        }
    }

    #[test]
    fn taken_ports() {
        let held = [3000u16, 3001, 3003];
        assert_eq!(first_free(3000, |p| held.contains(&p)), 3002);
        assert_eq!(first_free(5173, |p| held.contains(&p)), 5173);
        assert_eq!(first_free(65535, |_| true), 65535, "nothing free: it keeps its own");
        assert_eq!(first_free(65534, |p| p == 65534), 65535);

        // A real listener here: its port is busy, the next one is chosen.
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        assert!(local_port_busy(port));
        assert_ne!(pick_local_port(port, false), port);
        drop(l);

        let ask = |p: Option<i64>, vars: &[&str]| valid_port_ask(p, &vars.iter().map(|v| v.to_string()).collect::<Vec<_>>());
        assert_eq!(ask(Some(3000), &["PORT"]).unwrap(), Some(3000));
        assert_eq!(ask(None, &["PORT"]).unwrap(), None);
        assert!(ask(Some(0), &["PORT"]).is_err());
        assert!(ask(Some(70000), &["PORT"]).is_err());
        assert!(ask(Some(3000), &["NOT-A-NAME"]).is_err());

        let vars = vec!["PORT".to_string(), "SERVER_PORT".to_string()];
        let mut env = vec![("A".to_string(), "1".to_string())];
        moved_env(&mut env, Some(3000), Some(3000), &vars);
        assert_eq!(env.len(), 1, "its own port: nothing is added");
        moved_env(&mut env, Some(3000), Some(3002), &vars);
        assert_eq!(env[1..], [("PORT".to_string(), "3002".to_string()), ("SERVER_PORT".to_string(), "3002".to_string())]);
    }

    #[test]
    fn listening_ports_from_proc() {
        let out = "Welcome!\n3000\n22\n\n5432\nend\n";
        assert_eq!(parse_listening(out).unwrap(), [3000, 22, 5432].into_iter().collect());
        assert!(parse_listening("3000\n22\n").is_none(), "cut short");
        assert!(parse_listening("").is_none());
        // The script itself, against a /proc/net/tcp-shaped file (bash only; skipped where there is none).
        if let Some(bash) = crate::bin::find("bash").filter(|b| !b.to_string_lossy().to_lowercase().contains("system32")) {
            let dir = std::env::temp_dir().join(format!("mango-listen-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let tcp = dir.join("tcp");
            std::fs::write(
                &tcp,
                "  sl  local_address rem_address   st tx_queue rx_queue\n   0: 0100007F:0BB8 00000000:0000 0A 00000000:00000000\n   1: 0100007F:A1B2 0100007F:0BB8 01 00000000:00000000\n",
            )
            .unwrap();
            let script = LISTENING.replace("/proc/net/tcp /proc/net/tcp6", &format!("{} /nope", tcp.to_string_lossy().replace('\\', "/")));
            let out = std::process::Command::new(bash).arg("-c").arg(script).output().unwrap();
            let _ = std::fs::remove_dir_all(&dir);
            assert_eq!(parse_listening(&String::from_utf8_lossy(&out.stdout)), Some([3000].into_iter().collect()));
        }
    }

    #[test]
    fn forward_targets() {
        let (f, port) = forward_target("env://h/dev/home/agent/app", 3000).unwrap();
        assert_eq!((f.host_id.as_str(), f.instance.as_str(), f.dir.as_str(), port), ("h", "dev", "/home/agent/app", 3000));
        assert!(forward_target("env://h/dev/x", 0).unwrap_err().contains("1 to 65535"));
        assert!(forward_target("env://h/dev/x", 65536).is_err());
        assert!(forward_target("env://h/dev/x", -1).is_err());
        assert!(forward_target("/home/me/app", 3000).unwrap_err().contains("remote environment"));
        assert!(forward_target("env://h/bad instance/x", 3000).is_err());
    }
}
