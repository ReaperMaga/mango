//! Copying files into a collection and out of one. A file is written beside its place and renamed, so nobody sees half of it,
//! and stopping leaves nothing behind.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::folders::absolute;
use super::{tree, AssetFile, AssetsState, Target};
use crate::file_ops::{failed, is_repo_data, move_no_replace, new_name};
use crate::files::modified_ms;

/// How much is copied between two looks at whether to stop.
pub(crate) const PIECE: usize = 1 << 20;
const MAX_READ: u64 = 32 << 20;
const TELL_EVERY: Duration = Duration::from_millis(100);

/// The copies under way, by the id the page gave them.
#[derive(Default)]
pub(crate) struct Jobs(Mutex<HashMap<String, Arc<AtomicBool>>>);

impl Jobs {
    pub(crate) fn start(&self, app: &AppHandle, id: &str) -> Job {
        let (events, ended, key) = (app.clone(), app.clone(), id.to_string());
        let mut job = self.begin(id, move |p| {
            let _ = events.emit("assets://progress", p);
        });
        job.end = Some(Box::new(move || ended.state::<AssetsState>().jobs.forget(&key)));
        job
    }

    pub(crate) fn begin(&self, id: &str, tell: impl Fn(Progress) + Send + Sync + 'static) -> Job {
        let stop = Arc::new(AtomicBool::new(false));
        self.0.lock().unwrap_or_else(|e| e.into_inner()).insert(id.into(), stop.clone());
        Job { id: id.into(), stop, tell: Box::new(tell), told: Mutex::new(None), end: None }
    }

    pub(crate) fn cancel(&self, id: &str) {
        if let Some(stop) = self.0.lock().unwrap_or_else(|e| e.into_inner()).get(id) {
            stop.store(true, Ordering::Relaxed);
        }
    }

    fn forget(&self, id: &str) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Progress {
    job_id: String,
    pub done: u64,
    /// 0: nobody knows.
    pub total: u64,
}

/// One copy: whether to go on, and how far it is.
pub(crate) struct Job {
    id: String,
    stop: Arc<AtomicBool>,
    tell: Box<dyn Fn(Progress) + Send + Sync>,
    told: Mutex<Option<Instant>>,
    end: Option<Box<dyn Fn() + Send + Sync>>,
}

impl Job {
    /// An error once it was cancelled.
    pub(crate) fn go_on(&self) -> Result<(), String> {
        if self.stop.load(Ordering::Relaxed) { Err("Cancelled.".into()) } else { Ok(()) }
    }

    /// Tells the page, about 10 times a second and at the end.
    pub(crate) fn at(&self, done: u64, total: u64) {
        let mut told = self.told.lock().unwrap_or_else(|e| e.into_inner());
        if done == total || told.is_none_or(|t| t.elapsed() >= TELL_EVERY) {
            *told = Some(Instant::now());
            (self.tell)(Progress { job_id: self.id.clone(), done, total });
        }
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        if let Some(end) = &self.end {
            end();
        }
    }
}

/// A file being written beside its place. Dropped before [`Beside::keep`], it goes away again, with the folders made for it.
pub(crate) struct Beside {
    file: Option<File>,
    temp: PathBuf,
    to: PathBuf,
    /// What to call it in a message.
    shown: String,
    replace: bool,
    made: Vec<PathBuf>,
    kept: bool,
}

impl Beside {
    /// In a collection: `rel`'s folders are made. An `exists: ` error when the name is taken.
    pub(super) fn in_collection(root: &Path, rel: &str, replace: bool) -> Result<Self, String> {
        // Before any folder is made for a name that won't do.
        new_name(rel.rsplit('/').next().unwrap_or_default())?;
        let made = match rel.rsplit_once('/') {
            Some((dir, _)) => tree::make_folders(root, dir)?,
            None => Vec::new(),
        };
        match tree::place(root, rel) {
            Ok(to) => Self::begin(to, rel, replace, made),
            Err(e) => {
                tree::unmake(&made);
                Err(e)
            }
        }
    }

    /// In a folder of this computer, made when it is missing.
    pub(crate) fn in_folder(dir: &str, name: &str, replace: bool) -> Result<Self, String> {
        Self::made_for(&absolute(dir)?, None, name, replace)
    }

    /// In `folder`, made when it is missing, which has to be in `root` (links resolved).
    pub(super) fn in_folder_of(root: &Path, folder: &Path, name: &str, replace: bool) -> Result<Self, String> {
        Self::made_for(folder, Some(root), name, replace)
    }

    fn made_for(folder: &Path, root: Option<&Path>, name: &str, replace: bool) -> Result<Self, String> {
        new_name(name)?;
        let made = make_all(folder)?;
        let dir = folder.display();
        // Folders and names of a shared collection are other people's: none may reach a repository's hooks or settings.
        let real = folder.canonicalize().map_err(|e| failed(&format!("open {dir}"), &e));
        let real = real.and_then(|real| match real.components().any(|c| is_repo_data(&c.as_os_str().to_string_lossy())) {
            true => Err(format!("{dir} belongs to a repository's own data; Mango saves nothing there.")),
            false if root.is_some_and(|root| !real.starts_with(root)) => Err(format!("{dir} leads to a place outside the project.")),
            false => Ok(real),
        });
        match real {
            Ok(real) => Self::begin(real.join(name), name, replace, made),
            Err(e) => {
                tree::unmake(&made);
                Err(e)
            }
        }
    }

    fn begin(to: PathBuf, shown: &str, replace: bool, made: Vec<PathBuf>) -> Result<Self, String> {
        // Hidden, so a listing meanwhile does not show it.
        let temp = to.with_file_name(format!(".mango-{}.part", uuid::Uuid::new_v4()));
        let mut new = Beside { file: None, temp, to, shown: shown.into(), replace, made, kept: false };
        new.free()?;
        new.file = Some(File::options().write(true).create_new(true).open(&new.temp).map_err(|e| failed(&format!("write {shown}"), &e))?);
        Ok(new)
    }

    /// Whether the name can be had. A folder is never replaced by a file.
    fn free(&self) -> Result<(), String> {
        match fs::symlink_metadata(&self.to) {
            Ok(there) if !self.replace || there.is_dir() => Err(tree::taken(&self.shown)),
            _ => Ok(()),
        }
    }

    pub(crate) fn write(&mut self, bytes: &[u8]) -> Result<(), String> {
        let file = self.file.as_mut().expect("open until it is kept");
        file.write_all(bytes).map_err(|e| failed(&format!("write {}", self.shown), &e))
    }

    /// Puts it in its place.
    pub(crate) fn keep(mut self) -> Result<PathBuf, String> {
        // Closed first: Windows renames no open file.
        self.file = None;
        self.free()?;
        let moved = if self.replace { fs::rename(&self.temp, &self.to) } else { move_no_replace(&self.temp, &self.to) };
        moved.map_err(|e| match e.kind() {
            std::io::ErrorKind::AlreadyExists => tree::taken(&self.shown),
            _ => failed(&format!("write {}", self.shown), &e),
        })?;
        self.kept = true;
        Ok(self.to.clone())
    }
}

impl Drop for Beside {
    fn drop(&mut self) {
        if !self.kept {
            self.file = None;
            let _ = fs::remove_file(&self.temp);
            tree::unmake(&self.made);
        }
    }
}

/// `create_dir_all` that says which it made, the outermost first.
fn make_all(dir: &Path) -> Result<Vec<PathBuf>, String> {
    let missing: Vec<&Path> = dir.ancestors().take_while(|d| !d.is_dir()).collect();
    let mut made = Vec::new();
    for d in missing.into_iter().rev() {
        match fs::create_dir(d) {
            Ok(()) => made.push(d.to_path_buf()),
            Err(_) if d.is_dir() => {}
            Err(e) => {
                tree::unmake(&made);
                return Err(failed(&format!("create {}", d.display()), &e));
            }
        }
    }
    Ok(made)
}

/// Copies all of `from` into `to`.
pub(super) fn pour(job: &Job, from: &Path, shown: &str, to: &mut Beside) -> Result<(), String> {
    let unread = |e: std::io::Error| failed(&format!("read {shown}"), &e);
    let mut input = File::open(from).map_err(unread)?;
    let total = input.metadata().map_err(unread)?.len();
    let mut piece = vec![0; PIECE.min(total as usize + 1)];
    let mut done = 0;
    loop {
        job.go_on()?;
        let n = input.read(&mut piece).map_err(unread)?;
        if n == 0 {
            break;
        }
        to.write(&piece[..n])?;
        done += n as u64;
        job.at(done, total.max(done));
    }
    job.go_on()
}

pub(super) fn copy_in(job: &Job, root: &Path, source: &str, rel: &str, replace: bool) -> Result<AssetFile, String> {
    let from = absolute(source)?;
    let meta = fs::metadata(&from).map_err(|e| failed(&format!("read {source}"), &e))?;
    if !meta.is_file() {
        return Err(format!("{source} is not a file."));
    }
    let mut new = Beside::in_collection(root, rel, replace)?;
    pour(job, &from, source, &mut new)?;
    let at = new.keep()?;
    let meta = fs::symlink_metadata(&at).map_err(|e| failed(&format!("read {rel}"), &e))?;
    Ok(AssetFile { path: rel.into(), dir: false, size: meta.len(), modified_ms: modified_ms(&meta), look: None })
}

/// False: the name is taken, and nothing was written.
pub(super) fn save(job: &Job, root: &Path, rel: &str, to: impl Into<Target>, name: &str, replace: bool) -> Result<bool, String> {
    to.into().take(job, &tree::file(root, rel)?, rel, name, replace)
}

/// A taken name is an answer here, not an error.
pub(crate) fn saved(result: Result<PathBuf, String>) -> Result<bool, String> {
    match result {
        Ok(_) => Ok(true),
        Err(e) if e.starts_with("exists: ") => Ok(false),
        Err(e) => Err(e),
    }
}

/// What the page is told.
pub(crate) fn said(saved: bool) -> &'static str {
    if saved { "saved" } else { "exists" }
}

/// `length` bytes from `at` on; fewer at the end.
pub(super) fn read(file: &Path, shown: &str, at: u64, length: u64) -> Result<Vec<u8>, String> {
    if length > MAX_READ {
        return Err("At most 32 MiB can be read at once.".into());
    }
    let unread = |e: std::io::Error| failed(&format!("read {shown}"), &e);
    let mut file = File::open(file).map_err(unread)?;
    let size = file.metadata().map_err(unread)?.len();
    file.seek(SeekFrom::Start(at)).map_err(unread)?;
    let mut bytes = Vec::with_capacity(length.min(size.saturating_sub(at)) as usize);
    file.take(length).read_to_end(&mut bytes).map_err(unread)?;
    Ok(bytes)
}
