//! The list of collections on this computer: `asset-folders.json` in the app data folder.

use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use super::AssetFolder;
use crate::file_ops::failed;
use crate::trash_bin::Trashed;

const FILE: &str = "asset-folders.json";
/// Where the ones Mango makes are, in the app data folder.
const MANAGED: &str = "assets";
const NAME_MAX: usize = 200;

/// One collection, as saved.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Saved {
    pub id: String,
    pub name: String,
    pub dir: String,
    #[serde(default)]
    pub managed: bool,
}

impl Saved {
    pub(super) fn shown(self) -> AssetFolder {
        AssetFolder { missing: !Path::new(&self.dir).is_dir(), id: self.id, name: self.name, dir: self.dir, managed: self.managed }
    }
}

/// Held while the file is read and written: several windows may change it.
#[derive(Default)]
pub(super) struct Folders(Mutex<()>);

impl Folders {
    pub(super) fn all(&self, data: &Path) -> Result<Vec<Saved>, String> {
        let _guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        load(data)
    }

    pub(super) fn find(&self, data: &Path, id: &str) -> Result<Saved, String> {
        self.all(data)?.into_iter().find(|f| f.id == id).ok_or_else(|| GONE.into())
    }

    /// A folder that is a collection already answers that one, under the name it has.
    pub(super) fn add(&self, data: &Path, name: &str, dir: Option<&str>) -> Result<Saved, String> {
        let name = clean_name(name)?;
        let _guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let mut list = load(data)?;
        let (dir, managed) = match dir {
            Some(dir) => {
                let path = absolute(dir)?;
                if !path.is_dir() {
                    return Err(format!("{dir} is not a folder."));
                }
                let real = path.canonicalize().map_err(|e| failed(&format!("open {dir}"), &e))?;
                // `/` is every disk, and what is not on one (/proc, /sys). A drive of Windows is a disk like another.
                if cfg!(unix) && real.parent().is_none() {
                    return Err("Choose a folder in it: the whole computer can't be a collection.".into());
                }
                if let Some(same) = list.iter().find(|f| Path::new(&f.dir).canonicalize().is_ok_and(|d| d == real)) {
                    return Ok(same.clone());
                }
                (path, false)
            }
            None => (make_managed(&data.join(MANAGED), &name)?, true),
        };
        let shown = dir.to_str().ok_or("Mango can't use a folder whose path is not valid Unicode.")?;
        let new = Saved { id: uuid::Uuid::new_v4().to_string(), name, dir: shown.into(), managed };
        list.push(new.clone());
        if let Err(e) = save(data, &list) {
            if managed {
                let _ = fs::remove_dir(&dir);
            }
            return Err(e);
        }
        Ok(new)
    }

    /// The name on the list alone: the folder keeps its own.
    pub(super) fn rename(&self, data: &Path, id: &str, name: &str) -> Result<Saved, String> {
        let name = clean_name(name)?;
        let _guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let mut list = load(data)?;
        let one = list.iter_mut().find(|f| f.id == id).ok_or(GONE)?;
        one.name = name;
        let one = one.clone();
        save(data, &list)?;
        Ok(one)
    }

    /// Off the list; with `files` its folder goes to the trash first. It stays on the list when the trash does not take it.
    pub(super) fn remove(&self, data: &Path, id: &str, files: bool, trash: impl Fn(&Path) -> Result<Trashed, String>) -> Result<(), String> {
        let _guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let mut list = load(data)?;
        let Some(at) = list.iter().position(|f| f.id == id) else { return Ok(()) };
        let one = list.remove(at);
        let dir = Path::new(&one.dir);
        if files && dir.is_dir() {
            let real = dir.canonicalize().map_err(|e| failed(&format!("open {}", one.dir), &e))?;
            let holds = |d: &Path| d.canonicalize().is_ok_and(|d| d.starts_with(&real));
            if let Some(inner) = list.iter().find(|f| holds(Path::new(&f.dir))) {
                return Err(format!("The collection \"{}\" is in this folder too. Remove that one first, or keep the files.", inner.name));
            }
            if real.parent().is_none() || holds(data) {
                return Err("This folder holds more than the collection. Delete its files in the file manager instead.".into());
            }
            if let Trashed::Unavailable(why) = trash(&real).map_err(|e| format!("Could not delete {}. {e}", one.dir))? {
                return Err(format!("{} was not deleted. {why}", one.dir));
            }
        }
        save(data, &list)
    }
}

const GONE: &str = "This collection is no longer on the list.";

/// A path given by the page: a whole one, of this computer.
pub(crate) fn absolute(path: &str) -> Result<PathBuf, String> {
    if path.starts_with("env://") {
        return Err("Only folders and files of this computer can be used here, not an environment's.".into());
    }
    let p = Path::new(path);
    if path.contains('\0') || !p.is_absolute() || p.components().any(|c| c == Component::ParentDir) {
        return Err(format!("\"{}\" is not a full path.", path.escape_debug()));
    }
    Ok(p.to_path_buf())
}

fn load(data: &Path) -> Result<Vec<Saved>, String> {
    let file = data.join(FILE);
    let unread = |e: String| format!("Could not read {}: {e}", file.display());
    match fs::read_to_string(&file) {
        // Damaged: said, and never written over. The folders are listed nowhere else.
        Ok(text) => serde_json::from_str(&text).map_err(|e| unread(e.to_string())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(unread(e.to_string())),
    }
}

fn save(data: &Path, list: &[Saved]) -> Result<(), String> {
    fs::create_dir_all(data).map_err(|e| format!("Could not create {}: {e}", data.display()))?;
    let json = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    mango_envs::join::write_private(&data.join(FILE), &json)
}

fn clean_name(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Give the collection a name.".into());
    }
    if name.chars().count() > NAME_MAX || name.chars().any(char::is_control) {
        return Err(format!("A collection's name is one line of at most {NAME_MAX} characters."));
    }
    Ok(name.into())
}

/// A folder for a collection of this name, one no other has.
fn make_managed(base: &Path, name: &str) -> Result<PathBuf, String> {
    fs::create_dir_all(base).map_err(|e| failed(&format!("create {}", base.display()), &e))?;
    let safe = folder_name(name);
    for n in 1..1000 {
        let dir = base.join(if n == 1 { safe.clone() } else { format!("{safe} ({n})") });
        match fs::create_dir(&dir) {
            Ok(()) => return Ok(dir),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(failed(&format!("create {}", dir.display()), &e)),
        }
    }
    Err(format!("There are too many folders called {safe} already."))
}

/// `name` as a folder's name that works on every system, so the data folder can move to another.
fn folder_name(name: &str) -> String {
    let plain: String = name.chars().take(60).map(|c| if c.is_control() || r#"/\:*?"<>|"#.contains(c) { '-' } else { c }).collect();
    let plain = plain.trim_matches([' ', '.']);
    let stem = plain.split('.').next().unwrap_or_default().trim_end().to_ascii_uppercase();
    let device = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") || ((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.chars().count() == 4);
    match plain {
        "" => "Collection".into(),
        _ if device => format!("{plain}-"),
        _ => plain.into(),
    }
}
