//! What is in a collection. A path is relative, with `/` on every system, and its folder must be inside the collection with
//! links resolved, as in `file_ops.rs`. Hidden entries (a leading dot, version control's folders among them) are not part of one.

use std::collections::VecDeque;
use std::fs;
use std::path::{Path, PathBuf};

use super::folders::absolute;
use super::{AssetFile, Move, Outside};
use crate::file_ops::{failed, move_no_replace, new_name};
use crate::files::modified_ms;
use crate::trash_bin::Trashed;

pub(super) const MAX_FILES: usize = 50_000;
pub(super) const MAX_OUTSIDE: usize = 20_000;

/// The collection's folder, links resolved.
pub(super) fn root(dir: &Path) -> Result<PathBuf, String> {
    match dir.canonicalize() {
        Ok(d) if d.is_dir() => Ok(d),
        _ => Err(format!("{} is not there now. It may be on a disk that is not connected.", dir.display())),
    }
}

/// `rel` split into its folder ("" is the collection's) and its name.
fn split(rel: &str) -> Result<(&str, &str), String> {
    let bad = |part: &str| part.is_empty() || part == "." || part == ".." || part.contains('\0') || (cfg!(windows) && part.contains(['\\', ':']));
    if rel.split('/').any(bad) {
        return Err(format!("\"{}\" is not a path in the collection.", rel.escape_debug()));
    }
    if rel.split('/').any(|p| p.starts_with('.')) {
        return Err(format!("{rel}: names that begin with a dot are hidden, and not part of a collection."));
    }
    Ok(rel.rsplit_once('/').unwrap_or(("", rel)))
}

/// `path` with its links resolved, still in the collection and not in something hidden there.
fn inside(root: &Path, path: &Path, shown: &str) -> Result<PathBuf, String> {
    let real = path.canonicalize().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => format!("{shown} no longer exists."),
        _ => failed(&format!("open {shown}"), &e),
    })?;
    let below = real.strip_prefix(root).map_err(|_| format!("{shown} leads to a place outside the collection."))?;
    // Windows also answers to short names (`GIT~1`), and a link may lead there.
    if below.components().any(|c| c.as_os_str().to_string_lossy().starts_with('.')) {
        return Err(format!("{shown} is hidden, and not part of a collection."));
    }
    Ok(real)
}

/// The entry `rel` itself: its folder resolved, its own name not followed. It need not exist.
fn locate(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let (dir, name) = split(rel)?;
    let parent = if dir.is_empty() { root.to_path_buf() } else { inside(root, &root.join(dir), dir)? };
    if !parent.is_dir() {
        return Err(format!("{dir} is not a folder."));
    }
    Ok(parent.join(name))
}

/// [`locate`], for an entry that is there.
pub(super) fn existing(root: &Path, rel: &str) -> Result<(PathBuf, fs::Metadata), String> {
    let at = locate(root, rel)?;
    let meta = fs::symlink_metadata(&at).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => format!("{rel} no longer exists."),
        _ => failed(&format!("read {rel}"), &e),
    })?;
    if !meta.file_type().is_symlink() {
        inside(root, &at, rel)?;
    }
    Ok((at, meta))
}

/// The file at `rel`, to read: a link counts by where it leads, which must be in the collection too.
pub(super) fn file(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let real = inside(root, &locate(root, rel)?, rel)?;
    if !real.is_file() {
        return Err(format!("{rel} is not a file."));
    }
    Ok(real)
}

/// Size and time of the file at `rel`: what a look of it is kept under.
pub(super) fn stamp(root: &Path, rel: &str) -> Option<(u64, u64)> {
    let (_, meta) = existing(root, rel).ok()?;
    meta.is_file().then(|| (meta.len(), modified_ms(&meta)))
}

/// Where a new entry `rel` goes: its folder is there and its name works on this computer.
pub(super) fn place(root: &Path, rel: &str) -> Result<PathBuf, String> {
    new_name(split(rel)?.1)?;
    locate(root, rel)
}

pub(super) fn taken(shown: &str) -> String {
    format!("exists: There is already something called {shown} there.")
}

fn hidden(name: &str, meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const HIDDEN: u32 = 0x2;
        if meta.file_attributes() & HIDDEN != 0 {
            return true;
        }
    }
    #[cfg(not(windows))]
    let _ = meta;
    name.starts_with('.')
}

/// Every folder and file below `top`, a folder before what is in it, until `each` says stop. Links, hidden entries and names
/// that are not Unicode are left out, and a folder that can't be read counts as empty. False: stopped.
fn walk(top: &Path, mut each: impl FnMut(&Path, String, &fs::Metadata) -> bool) -> std::io::Result<bool> {
    // Asked for first: a collection that can't be listed at all is not an empty one.
    let mut first = Some(fs::read_dir(top)?);
    let mut folders = VecDeque::from([(top.to_path_buf(), String::new())]);
    while let Some((dir, rel)) = folders.pop_front() {
        let Some(entries) = first.take().or_else(|| fs::read_dir(dir).ok()) else { continue };
        for entry in entries.flatten() {
            // Neither follows a link, and on Windows neither asks the disk again.
            let (Ok(kind), Ok(name)) = (entry.file_type(), entry.file_name().into_string()) else { continue };
            if kind.is_symlink() || !(kind.is_dir() || kind.is_file()) {
                continue;
            }
            let Ok(meta) = entry.metadata() else { continue };
            if hidden(&name, &meta) {
                continue;
            }
            let path = entry.path();
            let below = if rel.is_empty() { name } else { format!("{rel}/{name}") };
            if !each(&path, below.clone(), &meta) {
                return Ok(false);
            }
            if kind.is_dir() {
                folders.push_back((path, below));
            }
        }
    }
    Ok(true)
}

/// Everything in the collection, at most `max` entries; and whether there was more.
pub(super) fn list(root: &Path, max: usize) -> Result<(Vec<AssetFile>, bool), String> {
    let mut files = Vec::new();
    let whole = walk(root, |_, path, meta| {
        if files.len() == max {
            return false;
        }
        let dir = meta.is_dir();
        files.push(AssetFile { path, dir, size: if dir { 0 } else { meta.len() }, modified_ms: modified_ms(meta), look: None });
        true
    })
    .map_err(|e| failed(&format!("list {}", root.display()), &e))?;
    Ok((files, !whole))
}

/// Unity's `.meta` files in the collection, each with its size and time.
pub(super) fn metas(root: &Path) -> Result<Vec<(String, (u64, u64))>, String> {
    let mut found = Vec::new();
    let mut seen = 0;
    walk(root, |_, path, meta| {
        if meta.is_file() && path.len() > 5 && path.to_ascii_lowercase().ends_with(".meta") {
            found.push((path, (meta.len(), modified_ms(meta))));
        }
        seen += 1;
        seen < MAX_FILES
    })
    .map_err(|e| failed(&format!("list {}", root.display()), &e))?;
    Ok(found)
}

/// Files dropped or picked: each one, and everything in the folders among them, at most `max`.
pub(super) fn outside(paths: &[String], max: usize) -> Result<(Vec<Outside>, bool), String> {
    let mut files: Vec<Outside> = Vec::new();
    for given in paths {
        let top = absolute(given)?;
        let meta = fs::metadata(&top).map_err(|e| failed(&format!("read {given}"), &e))?;
        // A drive of Windows has no name of its own to come along.
        let name = top.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let mut add = |path: &Path, name: String, folder: String, size: u64| {
            if files.len() == max {
                return false;
            }
            // One whose path is not Unicode could not be asked for again.
            if let Some(path) = path.to_str() {
                files.push(Outside { path: path.into(), name, folder, size });
            }
            true
        };
        let whole = if meta.is_file() {
            add(&top, name, String::new(), meta.len())
        } else if meta.is_dir() {
            walk(&top, |path, rel, meta| {
                if meta.is_dir() {
                    return true;
                }
                let (dir, file) = rel.rsplit_once('/').unwrap_or(("", &rel));
                let folder = [name.as_str(), dir].into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join("/");
                add(path, file.into(), folder, meta.len())
            })
            .map_err(|e| failed(&format!("list {given}"), &e))?
        } else {
            true
        };
        if !whole {
            return Ok((files, true));
        }
    }
    Ok((files, false))
}

/// Makes what is missing of the folders `rel`. Answers the ones it made, the outermost first.
pub(super) fn make_folders(root: &Path, rel: &str) -> Result<Vec<PathBuf>, String> {
    split(rel)?;
    let mut made = Vec::new();
    let ends = rel.match_indices('/').map(|(i, _)| i).chain([rel.len()]);
    let result = ends.map(|end| &rel[..end]).try_for_each(|dir| {
        let at = locate(root, dir)?;
        if at.is_dir() {
            return Ok(());
        }
        place(root, dir)?;
        match fs::create_dir(&at) {
            Ok(()) => made.push(at),
            // Made by another copy just now, or a file by that name.
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => return if at.is_dir() { Ok(()) } else { Err(taken(dir)) },
            Err(e) => return Err(failed(&format!("create {dir}"), &e)),
        }
        Ok(())
    });
    if let Err(e) = result {
        unmake(&made);
        return Err(e);
    }
    Ok(made)
}

/// Takes folders [`make_folders`] made away again, unless something is in them by now.
pub(super) fn unmake(made: &[PathBuf]) {
    for dir in made.iter().rev() {
        let _ = fs::remove_dir(dir);
    }
}

/// All of the moves, or none: when one fails, those before it go back.
pub(super) fn move_all(root: &Path, moves: &[Move]) -> Result<(), String> {
    let mut done: Vec<(PathBuf, PathBuf)> = Vec::new();
    let result = moves.iter().try_for_each(|m| {
        let (from, meta) = existing(root, &m.from)?;
        let to = place(root, &m.to)?;
        if from == to {
            return Ok(());
        }
        if meta.is_dir() && to.parent().is_some_and(|p| p.starts_with(&from)) {
            return Err(format!("{} can't be moved into itself.", m.from));
        }
        move_no_replace(&from, &to).map_err(|e| match e.kind() {
            std::io::ErrorKind::AlreadyExists => taken(&m.to),
            _ => failed(&format!("move {}", m.from), &e),
        })?;
        done.push((from, to));
        Ok(())
    });
    if let Err(e) = result {
        let stuck = done.iter().rev().filter(|(from, to)| move_no_replace(to, from).is_err()).count();
        return Err(if stuck == 0 { e } else { format!("{e} {stuck} of the others could not be moved back.") });
    }
    Ok(())
}

/// To the trash, each entry itself. One that is gone already, or went with its folder, is done.
pub(super) fn delete(root: &Path, paths: &[String], trash: impl Fn(&Path) -> Result<Trashed, String>) -> Result<(), String> {
    // All of them are checked before the first one goes.
    let at = paths.iter().map(|p| split(p).map(|_| p)).collect::<Result<Vec<_>, _>>()?;
    for rel in at {
        if fs::symlink_metadata(root.join(rel)).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound) {
            continue;
        }
        let (path, _) = existing(root, rel)?;
        match trash(&path).map_err(|e| format!("Could not delete {rel}. {e}"))? {
            Trashed::Unavailable(why) => return Err(format!("{rel} was not deleted. {why}")),
            Trashed::Done if fs::symlink_metadata(&path).is_ok() => return Err(format!("{rel} is still there after moving it to the trash.")),
            Trashed::Done => {}
        }
    }
    Ok(())
}
