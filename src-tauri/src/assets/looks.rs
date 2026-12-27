//! What was found out by opening the files of a collection: a few facts and a thumbnail each (`asset-looks.sqlite3` in the app's
//! cache folder). A row counts while its file has the size and time it had then, so a file that changed is looked at again.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::Engine as _;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

use super::{AssetFile, Look, Move};

pub(super) const FILE: &str = "asset-looks.sqlite3";
pub(super) const MAX_THUMBS: usize = 64;
const MAX_THUMB: usize = 256 * 1024;
const MAX_INFO: usize = 2 * 1024;

/// The open database, and where it is.
#[derive(Default)]
pub(super) struct Looks(Mutex<Option<(PathBuf, Connection)>>);

impl Looks {
    /// Runs `f` on the database at `file`, opened on first use.
    pub(super) fn with<T>(&self, file: &Path, f: impl FnOnce(&mut Connection) -> rusqlite::Result<T>) -> Result<T, String> {
        let mut held = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if held.as_ref().is_none_or(|(at, _)| at != file) {
            *held = Some((file.to_path_buf(), open(file)?));
        }
        let (_, conn) = held.as_mut().expect("opened above");
        f(conn).map_err(|e| {
            // Opened anew the next time, and made anew when it is damaged.
            *held = None;
            format!("Could not use the thumbnails' cache: {e}")
        })
    }
}

fn open(file: &Path) -> Result<Connection, String> {
    let fail = |e: String| format!("Could not open the thumbnails' cache ({}): {e}", file.display());
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| fail(e.to_string()))?;
    }
    let ready = || Connection::open(file).and_then(|c| init(&c).map(|_| c));
    ready().or_else(|e| {
        use rusqlite::ErrorCode::{DatabaseCorrupt, NotADatabase};
        if !matches!(e.sqlite_error_code(), Some(DatabaseCorrupt | NotADatabase)) {
            return Err(fail(e.to_string()));
        }
        // A cache: nothing in it is worth more than starting again.
        for end in ["", "-wal", "-shm"] {
            let mut name = file.as_os_str().to_owned();
            name.push(end);
            let _ = std::fs::remove_file(name);
        }
        ready().map_err(|e| fail(e.to_string()))
    })
}

fn init(conn: &Connection) -> rusqlite::Result<()> {
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    // `has_thumb` apart: listing a collection must not read past every picture.
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS looks (
             collection TEXT NOT NULL,
             path       TEXT NOT NULL,
             size       INTEGER NOT NULL,
             modified   INTEGER NOT NULL,
             info       TEXT NOT NULL,
             has_thumb  INTEGER NOT NULL,
             thumb      BLOB,
             PRIMARY KEY (collection, path)
         );
         PRAGMA user_version = 1;",
    )
}

/// A look as it is kept, checked.
#[derive(Debug)]
pub(super) struct Checked {
    info: String,
    thumb: Option<Vec<u8>>,
}

pub(super) fn check(info: &Value, thumb: Option<&str>) -> Result<Checked, String> {
    if !info.is_object() {
        return Err("What is known of a file is an object.".into());
    }
    let info = info.to_string();
    if info.len() > MAX_INFO {
        return Err("What is known of a file is at most 2 KiB.".into());
    }
    let Some(thumb) = thumb else { return Ok(Checked { info, thumb: None }) };
    // Before decoding it: base64 is a third longer.
    if thumb.len() > MAX_THUMB / 3 * 4 + 4 {
        return Err("A thumbnail is at most 256 KiB.".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(thumb).map_err(|_| "The thumbnail is not base64.")?;
    if bytes.len() > MAX_THUMB {
        return Err("A thumbnail is at most 256 KiB.".into());
    }
    picture(&bytes).ok_or("A thumbnail is a PNG, JPEG or WebP.")?;
    Ok(Checked { info, thumb: Some(bytes) })
}

/// What kind of picture it is, by its bytes.
fn picture(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, ..] => Some("image/png"),
        [0xff, 0xd8, 0xff, ..] => Some("image/jpeg"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        _ => None,
    }
}

pub(super) fn put(conn: &Connection, collection: &str, path: &str, (size, modified): (u64, u64), look: &Checked) -> rusqlite::Result<()> {
    conn.prepare_cached("INSERT OR REPLACE INTO looks (collection, path, size, modified, info, has_thumb, thumb) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")?
        .execute(params![collection, path, size as i64, modified as i64, look.info, look.thumb.is_some(), look.thumb])
        .map(|_| ())
}

/// Puts what is known at the files of a listing. Rows of files that changed go, and with `whole` those of files that are gone.
pub(super) fn fill(conn: &mut Connection, collection: &str, files: &mut [AssetFile], whole: bool) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    // One query for the collection, not one for each file.
    let mut rows: HashMap<String, (i64, i64, String, bool)> = tx
        .prepare_cached("SELECT path, size, modified, info, has_thumb FROM looks WHERE collection = ?1")?
        .query_map([collection], |r| Ok((r.get(0)?, (r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))))?
        .collect::<rusqlite::Result<_>>()?;
    let mut stale = Vec::new();
    for f in files.iter_mut().filter(|f| !f.dir) {
        let Some((path, (size, modified, info, thumb))) = rows.remove_entry(&f.path) else { continue };
        match serde_json::from_str(&info) {
            Ok(info) if (size, modified) == (f.size as i64, f.modified_ms as i64) => f.look = Some(Look { info, thumb }),
            _ => stale.push(path),
        }
    }
    if whole {
        stale.extend(rows.into_keys());
    }
    for path in stale {
        tx.prepare_cached("DELETE FROM looks WHERE collection = ?1 AND path = ?2")?.execute([collection, &path])?;
    }
    tx.commit()
}

/// The thumbnails of these files, for those that have one: 4 bytes (big endian) with the length of a JSON header, the header,
/// the picture. As Mango Cloud's `/thumbs` answers, so the page reads both with the same code.
pub(super) fn pack(conn: &Connection, collection: &str, files: &[(String, (u64, u64))]) -> rusqlite::Result<Vec<u8>> {
    let mut out = Vec::new();
    let mut find = conn.prepare_cached("SELECT thumb FROM looks WHERE collection = ?1 AND path = ?2 AND size = ?3 AND modified = ?4 AND has_thumb")?;
    for (path, (size, modified)) in files {
        let thumb: Option<Vec<u8>> = find.query_row(params![collection, path, *size as i64, *modified as i64], |r| r.get(0)).optional()?;
        let Some((bytes, kind)) = thumb.and_then(|t| picture(&t).map(|k| (t, k))) else { continue };
        // A version is text, as the server's are.
        let head = json!({ "id": path, "version": modified.to_string(), "type": kind, "size": bytes.len() }).to_string();
        out.extend_from_slice(&(head.len() as u32).to_be_bytes());
        out.extend_from_slice(head.as_bytes());
        out.extend_from_slice(&bytes);
    }
    Ok(out)
}

/// The rows go along with files and folders that moved.
pub(super) fn moved(conn: &mut Connection, collection: &str, moves: &[Move]) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for Move { from, to } in moves.iter().filter(|m| m.from != m.to) {
        // `0` comes right after `/`: everything below the folder, found through the key.
        tx.prepare_cached(
            "UPDATE OR REPLACE looks SET path = ?3 || substr(path, length(?2) + 1)
             WHERE collection = ?1 AND (path = ?2 OR (path > ?2 || '/' AND path < ?2 || '0'))",
        )?
        .execute([collection, from, to])?;
    }
    tx.commit()
}

/// Everything kept of a collection.
pub(super) fn forget(conn: &Connection, collection: &str) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM looks WHERE collection = ?1", [collection]).map(|_| ())
}
