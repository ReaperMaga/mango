//! Where a file of a collection is saved: a folder the person chose, or one in a project, for its agent (`save_assets`).
//! In a project no path and no link leads out of it. A project in a remote environment gets the file through SSH.

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::time::Duration;

use tauri::AppHandle;

use super::copy::{pour, saved, Beside, Job};
use super::{folders::absolute, tree};
use crate::envs;
use crate::file_ops::{failed, is_repo_data, new_name};
use crate::git::{EnvAt, Output};

#[derive(Debug)]
pub(crate) enum Target {
    /// A whole path of this computer.
    Folder(String),
    /// `dir`: below `root`, with `/`; empty for the project's own folder.
    Project { root: String, dir: String },
    Env { at: Box<EnvAt>, dir: String },
}

impl From<&str> for Target {
    fn from(dir: &str) -> Self {
        Target::Folder(dir.into())
    }
}

impl Target {
    /// With `project` (its folder, also `env://…`), `to` is a folder in it.
    pub(crate) fn of(app: &AppHandle, to: String, project: Option<String>) -> Result<Self, String> {
        let Some(root) = project else { return Ok(Target::Folder(to)) };
        in_project(&to)?;
        Ok(match envs::parse_env_path(&root).transpose()? {
            None => Target::Project { root, dir: to },
            Some(f) => Target::Env { at: Box::new(EnvAt { host: envs::hosts::get(app, &f.host_id)?, instance: f.instance, dir: f.dir }), dir: to },
        })
    }

    /// The new file, for a target on this computer.
    pub(crate) fn beside(&self, name: &str, replace: bool) -> Result<Beside, String> {
        match self {
            Target::Folder(dir) => Beside::in_folder(dir, name, replace),
            Target::Project { root, dir } => {
                let (root, folder) = resolve(root, dir)?;
                Beside::in_folder_of(&root, &folder, name, replace)
            }
            Target::Env { .. } => Err("That folder is not on this computer.".into()),
        }
    }

    /// Copies `from` there. False: the name is taken, and nothing was written.
    pub(crate) fn take(&self, job: &Job, from: &Path, shown: &str, name: &str, replace: bool) -> Result<bool, String> {
        if let Target::Env { at, dir } = self {
            return upload(at, job, from, dir, name, replace);
        }
        saved(self.beside(name, replace).and_then(|mut new| {
            pour(job, from, shown, &mut new)?;
            new.keep()
        }))
    }
}

/// `dir` is a path of plain names, and none is a repository's own.
fn in_project(dir: &str) -> Result<(), String> {
    if dir.is_empty() {
        return Ok(());
    }
    for part in dir.split('/') {
        let odd = part.is_empty() || part == "." || part == ".." || part.contains(['\0', '\\', ':', '\n', '\r']);
        if odd || is_repo_data(part) {
            return Err(format!("\"{}\" is not a folder files can be saved to in this project.", dir.escape_debug()));
        }
    }
    Ok(())
}

/// The project and the folder in it, with links resolved as far as it is there.
fn resolve(root: &str, dir: &str) -> Result<(PathBuf, PathBuf), String> {
    let root = absolute(root)?.canonicalize().map_err(|e| failed(&format!("open {root}"), &e))?;
    let mut at = root.clone();
    for part in dir.split('/').filter(|p| !p.is_empty()) {
        at.push(new_name(part)?);
        if fs::symlink_metadata(&at).is_ok() {
            at = at.canonicalize().map_err(|e| failed(&format!("open {dir}"), &e))?;
            if !at.starts_with(&root) {
                return Err(format!("{dir} leads to a place outside the project."));
            }
        }
    }
    Ok((root, at))
}

/// Longest an upload may take; the agent's call ends it sooner (`assets_cancel`).
const UPLOAD: Duration = Duration::from_secs(3600);
const CUT_SHORT: i32 = 17;
const OUTSIDE: i32 = 11;
const REPOSITORY: i32 = 20;

/// Run in the project's folder: `$1` the folder in it, `$2` the file's name, `$3` how many bytes stdin brings, `$4` `1` to replace,
/// `$5` a name for the unfinished file. Prints `saved`, or `exists` when the name is taken. What it made goes again when it fails.
const SAVE: &str = r#"
root=$(pwd -P) || exit 1
d=$root rest=$1 made=0 tmp=
undo() {
  [ -z "$tmp" ] || rm -f -- "$tmp"
  while [ "$made" -gt 0 ]; do rmdir -- "$d" 2>/dev/null || break; d=${d%/*} made=$((made - 1)); done
}
trap undo EXIT
trap 'exit 1' HUP INT TERM
while [ -n "$rest" ]; do
  part=${rest%%/*}
  case $rest in */*) rest=${rest#*/} ;; *) rest= ;; esac
  d=${d%/}/$part
  if [ -e "$d" ] || [ -L "$d" ]; then
    d=$(readlink -f -- "$d") && [ -d "$d" ] || { echo "$1 is not a folder." >&2; exit 1; }
    case $d/ in "${root%/}"/*) ;; *) exit 11 ;; esac
  else
    # Another file on its way may have made it just now.
    if mkdir -- "$d" 2>/dev/null; then made=$((made + 1))
    elif [ ! -d "$d" ]; then d=${d%/*}; echo "Could not create $1." >&2; exit 1; fi
  fi
done
case $(printf '%s/' "$d" | tr '[:upper:]' '[:lower:]') in */.git/*|*/.plastic/*) exit 20 ;; esac
t=${d%/}/$2
taken() { if [ "$4" = 1 ]; then [ -d "$t" ] && [ ! -L "$t" ]; else [ -e "$t" ] || [ -L "$t" ]; fi; }
taken "$@" && { echo exists; exit 0; }
tmp=${d%/}/.mango-$5.part
(set -C; cat > "$tmp") || exit 1
[ "$(wc -c < "$tmp")" -eq "$3" ] || exit 17
taken "$@" && { echo exists; exit 0; }
if [ "$4" = 1 ]; then mv -f -- "$tmp" "$t" || exit 1
elif ! ln -- "$tmp" "$t" 2>/dev/null; then
  taken "$@" && { echo exists; exit 0; }
  mv -- "$tmp" "$t" || exit 1
fi
made=0
echo saved
"#;

fn upload(at: &EnvAt, job: &Job, from: &Path, dir: &str, name: &str, replace: bool) -> Result<bool, String> {
    new_name(name)?;
    if name.contains(['\n', '\r']) {
        return Err(format!("\"{}\" can't be a file's name there.", name.escape_debug()));
    }
    let unread = |e: std::io::Error| failed(&format!("read {name}"), &e);
    let file = File::open(from).map_err(unread)?;
    let size = file.metadata().map_err(unread)?.len();
    let args = [dir, name, &size.to_string(), if replace { "1" } else { "" }, &uuid::Uuid::new_v4().to_string()];
    let out = at.send(SAVE, &args, file, UPLOAD, |done| {
        job.at(done, size.max(done));
        job.go_on()
    })?;
    uploaded(&out, dir, name)
}

fn uploaded(out: &Output, dir: &str, name: &str) -> Result<bool, String> {
    match (out.code, out.text().trim_end().lines().last()) {
        (Some(0), Some("saved")) => Ok(true),
        (Some(0), Some("exists")) => Ok(false),
        (Some(CUT_SHORT), _) => Err(format!("The connection was lost before all of {name} arrived. Try again.")),
        (Some(OUTSIDE), _) => Err(format!("{dir} leads to a place outside the project.")),
        (Some(REPOSITORY), _) => Err(format!("{dir} belongs to a repository's own data; Mango saves nothing there.")),
        _ => Err(out.error(&format!("Saving {name}"))),
    }
}

/// A folder in the cache for a download on its way into an environment, gone with this.
pub(crate) struct Between(PathBuf);

impl Between {
    pub(crate) fn new(app: &AppHandle) -> Result<Self, String> {
        let dir = super::cache_dir(app)?.join("asset-uploads").join(uuid::Uuid::new_v4().to_string());
        fs::create_dir_all(&dir).map_err(|e| failed(&format!("create {}", dir.display()), &e))?;
        Ok(Between(dir))
    }

    pub(crate) fn file(&self) -> Result<Beside, String> {
        Beside::in_folder(&self.0.to_string_lossy(), "file", false)
    }
}

impl Drop for Between {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
        tree::unmake(&self.0.parent().map(Path::to_path_buf).into_iter().collect::<Vec<_>>());
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::assets::Jobs;
    use std::io::Write;
    use std::os::unix::fs::symlink;
    use std::process::{Command, Stdio};

    struct Temp(PathBuf);
    impl Temp {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("mango-target-{}", uuid::Uuid::new_v4()));
            for d in ["project/src", "project/.git", "outside"] {
                fs::create_dir_all(dir.join(d)).unwrap();
            }
            let dir = dir.canonicalize().unwrap();
            symlink(dir.join("outside"), dir.join("project/out")).unwrap();
            symlink(dir.join("project/.git"), dir.join("project/hooks")).unwrap();
            symlink(dir.join("project/src"), dir.join("project/code")).unwrap();
            fs::write(dir.join("a.png"), "new").unwrap();
            Temp(dir)
        }
        fn project(&self) -> PathBuf {
            self.0.join("project")
        }
        fn read(&self, rel: &str) -> String {
            fs::read_to_string(self.project().join(rel)).unwrap()
        }
        fn left(&self) -> Vec<String> {
            let mut all: Vec<_> = fs::read_dir(self.project()).unwrap().flatten().map(|e| e.file_name().into_string().unwrap()).collect();
            all.sort();
            all
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// The same for both ways into a project.
    fn stays_inside(t: &Temp, save: impl Fn(&str, &str, bool) -> Result<bool, String>) {
        let before = t.left();
        for bad in ["out", "out/deep", "hooks", "hooks/x"] {
            assert!(save(bad, "a.png", true).is_err(), "{bad}");
        }
        assert_eq!((t.left(), fs::read_dir(t.0.join("outside")).unwrap().count()), (before, 0));
        assert_eq!(fs::read_dir(t.project().join(".git")).unwrap().count(), 0);

        assert_eq!(save("assets/deep one", "it's.png", false), Ok(true));
        assert_eq!(t.read("assets/deep one/it's.png"), "new");
        fs::write(t.project().join("src/a.png"), "old").unwrap();
        assert_eq!(save("code", "a.png", false), Ok(false));
        assert_eq!(t.read("src/a.png"), "old");
        assert_eq!(save("code", "a.png", true), Ok(true));
        assert_eq!(t.read("src/a.png"), "new");
        assert_eq!(save("", "src", true), Ok(false), "a file never replaces a folder");
        // The link itself is replaced, not what it leads to.
        fs::write(t.0.join("outside/kept"), "kept").unwrap();
        symlink(t.0.join("outside/kept"), t.project().join("link.png")).unwrap();
        assert_eq!(save("", "link.png", false), Ok(false));
        assert_eq!(save("", "link.png", true), Ok(true));
        assert_eq!((t.read("link.png").as_str(), fs::read_to_string(t.0.join("outside/kept")).unwrap().as_str()), ("new", "kept"));
        assert_eq!(fs::read_dir(t.project().join("src")).unwrap().count(), 1, "nothing half done is left");
    }

    #[test]
    fn a_project_on_this_computer() {
        let t = Temp::new();
        let jobs = Jobs::default();
        stays_inside(&t, |dir, name, replace| {
            in_project(dir)?;
            let target = Target::Project { root: t.project().to_string_lossy().into(), dir: dir.into() };
            target.take(&jobs.begin("j", |_| {}), &t.0.join("a.png"), "a.png", name, replace)
        });
        for bad in ["..", "a/../..", "/etc", "a//b", ".git", "a/.GIT/hooks", ".plastic", "a\\b", "C:"] {
            assert!(in_project(bad).is_err(), "{bad}");
        }
    }

    fn script(t: &Temp, args: [&str; 4], bytes: &[u8]) -> Output {
        let mut sh = Command::new("sh");
        sh.current_dir(t.project()).args(["-c", SAVE, "sh"]).args(args).arg("id");
        let mut child = sh.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
        let _ = child.stdin.take().unwrap().write_all(bytes);
        let out = child.wait_with_output().unwrap();
        Output { code: out.status.code(), stdout: out.stdout, stderr: out.stderr, truncated: false }
    }

    #[test]
    fn a_project_in_an_environment() {
        let t = Temp::new();
        stays_inside(&t, |dir, name, replace| uploaded(&script(&t, [dir, name, "3", if replace { "1" } else { "" }], b"new"), dir, name));
        let before = t.left();
        let cut = uploaded(&script(&t, ["new/deep", "a.png", "9", ""], b"half"), "new/deep", "a.png");
        assert!(cut.unwrap_err().contains("connection was lost"));
        assert_eq!(t.left(), before, "nor the folders made for it");
    }
}
