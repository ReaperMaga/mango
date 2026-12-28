//! Contents on the disk, in `assets/` in the data folder: `blobs/ab/<sha256>` and `thumbs/ab/<sha256>`, and beside them `uploads/`,
//! where everything is written first. Paths are made of hashes and ids this server made itself, never of what a request says.
//!
//! The database says which contents are in use. Between putting one in its place and naming it there, whoever does so holds
//! `Assets::disk` to read; [`clear`] takes it to write, so nothing goes that is about to be named.

use std::collections::{BTreeSet, HashSet};
use std::fs::File;
use std::io::{self, Read, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use axum::body::Bytes;
use axum::http::StatusCode;
use ring::digest::{Context, SHA256};
use rusqlite::TransactionBehavior;

use super::store::{self, KEEP_UPLOADS};
use super::{blocking, broken, db};
use crate::api::ApiError;
use crate::auth::id;
use crate::files::private_dir;
use crate::state::AppState;

/// What is left for the database and everything else on the disk.
const KEEP_FREE: u64 = 1 << 30;
/// How many files are written at a time.
const WRITERS: usize = 16;
/// How many contents are looked at while nobody can add one.
const AT_ONCE: usize = 500;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Kind {
    Blob,
    Thumb,
}

impl Kind {
    fn folder(self) -> &'static str {
        match self {
            Kind::Blob => "blobs",
            Kind::Thumb => "thumbs",
        }
    }
}

fn root(state: &AppState) -> PathBuf {
    state.config.data_dir.join("assets")
}

pub fn path(state: &AppState, kind: Kind, hash: &str) -> PathBuf {
    root(state).join(kind.folder()).join(hash.get(..2).unwrap_or("")).join(hash)
}

/// Where the pieces of an upload are put together.
pub fn upload(state: &AppState, id: &str) -> PathBuf {
    root(state).join("uploads").join(id)
}

fn disk_full() -> ApiError {
    ApiError::new(StatusCode::INSUFFICIENT_STORAGE, "disk_full", "The server's disk is almost full, so nothing was added. Ask an admin of this server.")
}

fn failed(e: io::Error) -> ApiError {
    match e.kind() {
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => disk_full(),
        _ => broken(e),
    }
}

/// Refuse what would leave too little space.
pub fn check_space(state: &AppState, size: u64) -> Result<(), ApiError> {
    let disk = rustix::fs::statvfs(&state.config.data_dir).map_err(broken)?;
    fits(disk.f_bavail.saturating_mul(disk.f_frsize), size).then_some(()).ok_or_else(disk_full)
}

fn fits(free: u64, size: u64) -> bool {
    free.checked_sub(size).is_some_and(|left| left >= KEEP_FREE)
}

fn open_new(state: &AppState, name: &str) -> Result<(File, PathBuf), ApiError> {
    private_dir(&root(state)).and_then(|()| private_dir(&root(state).join("uploads"))).map_err(broken)?;
    let file = upload(state, name);
    let out = std::fs::OpenOptions::new().append(true).create(true).mode(0o600).open(&file).map_err(failed)?;
    Ok((out, file))
}

/// How much of an upload is there.
pub fn received(state: &AppState, id: &str) -> Result<u64, ApiError> {
    match std::fs::metadata(upload(state, id)) {
        Ok(meta) => Ok(meta.len()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(0),
        Err(e) => Err(broken(e)),
    }
}

/// Add a piece at the end of an upload, whole or not at all.
pub fn append(state: &AppState, id: &str, at: u64, piece: &[u8]) -> Result<(), ApiError> {
    let (mut out, _) = open_new(state, id)?;
    out.write_all(piece).and_then(|()| out.sync_data()).map_err(|e| {
        let _ = out.set_len(at);
        failed(e)
    })
}

/// The SHA-256 of an upload, all of which is on the disk then.
pub fn digest(state: &AppState, id: &str) -> Result<String, ApiError> {
    // There is no file yet when it is an empty one.
    let (out, file) = open_new(state, id)?;
    out.sync_all().map_err(failed)?;
    let mut from = File::open(file).map_err(broken)?;
    let (mut sum, mut buffer) = (Context::new(&SHA256), vec![0; 1 << 20]);
    loop {
        match from.read(&mut buffer).map_err(broken)? {
            0 => return Ok(hex(sum.finish().as_ref())),
            n => sum.update(&buffer[..n]),
        }
    }
}

fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write;
    bytes.iter().fold(String::with_capacity(64), |mut s, b| {
        let _ = write!(s, "{b:02x}");
        s
    })
}

/// Move a finished file to where its content belongs. One that is there already is the same.
pub fn adopt(state: &AppState, name: &str, kind: Kind, hash: &str) -> Result<(), ApiError> {
    let to = path(state, kind, hash);
    let folder = to.parent().ok_or_else(ApiError::internal)?;
    private_dir(&root(state).join(kind.folder())).and_then(|()| private_dir(folder)).map_err(broken)?;
    std::fs::rename(upload(state, name), &to).map_err(failed)?;
    // The new name has to survive a power cut as well as the content.
    File::open(folder).and_then(|d| d.sync_all()).map_err(broken)
}

/// Keep a content that is in memory; its hash.
pub fn keep(state: &AppState, kind: Kind, bytes: &[u8]) -> Result<String, ApiError> {
    let hash = hex(ring::digest::digest(&SHA256, bytes).as_ref());
    let name = id("tmp_");
    let (mut out, file) = open_new(state, &name)?;
    let kept = out.write_all(bytes).and_then(|()| out.sync_all()).map_err(failed).and_then(|()| adopt(state, &name, kind, &hash));
    if kept.is_err() {
        let _ = std::fs::remove_file(file);
    }
    kept.map(|()| hash)
}

/// Do something with each of them, several at a time: a disk takes many small writes together far faster than in turn.
fn side_by_side<T: Sync, R: Send>(all: &[T], f: impl Fn(&T) -> Result<R, ApiError> + Sync) -> Result<Vec<R>, ApiError> {
    let share = all.len().div_ceil(WRITERS).max(1);
    std::thread::scope(|s| {
        let parts: Vec<_> = all.chunks(share).map(|part| s.spawn(|| part.iter().map(&f).collect::<Result<Vec<_>, _>>())).collect();
        // All of them end before anything is said: whoever clears up after a failure is alone then.
        let done: Vec<_> = parts.into_iter().map(|t| t.join().unwrap_or_else(|_| Err(ApiError::internal()))).collect();
        done.into_iter().collect::<Result<Vec<_>, _>>().map(|parts| parts.into_iter().flatten().collect())
    })
}

/// [`keep`] for many contents; their hashes, in the same order.
pub fn keep_all(state: &AppState, contents: &[Bytes]) -> Result<Vec<String>, ApiError> {
    let hashes = side_by_side(contents, |c| Ok(hex(ring::digest::digest(&SHA256, c).as_ref())))?;
    let mut new: Vec<(String, &str, &Bytes)> = Vec::new();
    let mut seen = HashSet::new();
    let mut folders = BTreeSet::new();
    for (hash, bytes) in hashes.iter().zip(contents).filter(|(hash, _)| seen.insert(hash.as_str())) {
        let to = path(state, Kind::Blob, hash);
        folders.extend(to.parent().map(Path::to_path_buf));
        // One in its place was whole on the disk before it got there. Its name may still be on the way.
        if std::fs::metadata(&to).map_or(true, |m| m.len() != bytes.len() as u64) {
            new.push((id("tmp_"), hash, bytes));
        }
    }
    let kept = side_by_side(&new, |(name, _, bytes)| {
        let (mut out, _) = open_new(state, name)?;
        out.write_all(bytes).and_then(|()| out.sync_all()).map_err(failed)
    })
    .and_then(|_| {
        private_dir(&root(state).join(Kind::Blob.folder())).map_err(broken)?;
        folders.iter().try_for_each(|f| private_dir(f)).map_err(broken)?;
        new.iter().try_for_each(|(name, hash, _)| std::fs::rename(upload(state, name), path(state, Kind::Blob, hash))).map_err(failed)?;
        let folders: Vec<_> = folders.iter().chain([&root(state).join(Kind::Blob.folder())]).cloned().collect();
        side_by_side(&folders, |f| File::open(f).and_then(|d| d.sync_all()).map_err(broken))
    });
    if kept.is_err() {
        for (name, ..) in &new {
            let _ = std::fs::remove_file(upload(state, name));
        }
    }
    kept.map(|_| hashes)
}

/* ---------- clearing away ---------- */

fn names(folder: &Path) -> Vec<(String, PathBuf)> {
    let entries = std::fs::read_dir(folder).into_iter().flatten().flatten();
    entries.filter_map(|e| Some((e.file_name().into_string().ok()?, e.path()))).collect()
}

fn remove(files: Vec<PathBuf>) -> Result<(), ApiError> {
    for file in files {
        match std::fs::remove_file(&file) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => eprintln!("assets: could not remove {}: {e}", file.display()),
            _ => {}
        }
    }
    Ok(())
}

/// Which of these names `sql` does not know.
async fn unknown(state: &AppState, sql: &'static str, some: Vec<(String, PathBuf)>) -> Result<Vec<PathBuf>, ApiError> {
    db(state, move |c| {
        let mut known = c.prepare_cached(sql)?;
        let mut gone = Vec::new();
        for (name, path) in some {
            if !known.exists([name])? {
                gone.push(path);
            }
        }
        Ok(gone)
    })
    .await
}

/// Remove what is old: entries deleted long ago, uploads nobody goes on with, and every content nothing names any more.
pub async fn clear(state: &AppState, now: i64) -> Result<(), ApiError> {
    db(state, move |c| {
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        store::prune(&tx, now)?;
        super::guids::prune(&tx)?;
        Ok(tx.commit()?)
    })
    .await?;
    state.assets.uploads.lock().unwrap_or_else(|e| e.into_inner()).retain(|_, lock| std::sync::Arc::strong_count(lock) > 1);

    // A file that was just begun may not be in the database yet, or be on its way to its place.
    let before = SystemTime::UNIX_EPOCH + Duration::from_millis((now - KEEP_UPLOADS).max(0) as u64);
    let folder = root(state).join("uploads");
    let old = blocking(move || {
        let old = |path: &Path| std::fs::metadata(path).and_then(|m| m.modified()).is_ok_and(|t| t <= before);
        Ok(names(&folder).into_iter().filter(|(_, path)| old(path)).collect())
    });
    let gone = unknown(state, "SELECT 1 FROM asset_uploads WHERE id = ?1", old.await?).await?;
    blocking(move || remove(gone)).await?;

    let blob = "SELECT 1 FROM asset_versions WHERE hash = ?1 UNION ALL SELECT 1 FROM asset_uploads WHERE hash = ?1";
    for (kind, sql) in [(Kind::Blob, blob), (Kind::Thumb, "SELECT 1 FROM asset_versions WHERE thumb = ?1")] {
        let folder = root(state).join(kind.folder());
        let all = blocking(move || Ok(names(&folder).iter().flat_map(|(_, sub)| names(sub)).collect::<Vec<_>>())).await?;
        for some in all.chunks(AT_ONCE) {
            let _nobody_adds = state.assets.disk.write().await;
            let gone = unknown(state, sql, some.to_vec()).await?;
            blocking(move || remove(gone)).await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_gigabyte_stays_free() {
        assert!(fits(KEEP_FREE + 5, 5) && fits(KEEP_FREE, 0));
        assert!(!fits(KEEP_FREE + 5, 6) && !fits(5, 6) && !fits(0, 0));
    }
}
