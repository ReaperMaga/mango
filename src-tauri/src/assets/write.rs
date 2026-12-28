//! Files whose bytes come from the page, as they have no path on this computer: what is unpacked from a Unity package, a pasted
//! picture. They come in pieces, each packed as `[length of a JSON header, 4 bytes big endian][header][bytes]`, so that none of it is
//! turned into text on the way.

use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Deserialize;
use tauri::ipc::InvokeBody;

use super::copy::Beside;
use super::AssetFile;
use crate::file_ops::failed;
use crate::files::modified_ms;

/// A page that was reloaded says nothing more: what it began goes away with the next file that is written.
const FORGOTTEN: Duration = Duration::from_secs(30 * 60);
const MAX_PIECE: usize = 32 << 20;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Head {
    job_id: String,
    pub(super) id: String,
    path: String,
    replace: bool,
    at: u64,
    last: bool,
}

struct Open {
    file: Beside,
    id: String,
    path: String,
    written: u64,
    touched: Instant,
}

/// The files under way, by the id the page gave them.
#[derive(Default)]
pub(super) struct Writes(Mutex<HashMap<String, Open>>);

/// The body of a call. Where the webview can't send bytes they come as a list of numbers.
pub(super) fn bytes(body: &InvokeBody) -> Result<Vec<u8>, String> {
    match body {
        InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        InvokeBody::Json(json) => serde_json::from_value(json.clone()).map_err(|_| "The file did not arrive as bytes.".into()),
    }
}

pub(super) fn unpack(packed: &[u8]) -> Result<(Head, &[u8]), String> {
    let bad = || "The file did not arrive whole.".to_string();
    let (length, rest) = packed.split_first_chunk::<4>().ok_or_else(bad)?;
    let (head, piece) = rest.split_at_checked(u32::from_be_bytes(*length) as usize).ok_or_else(bad)?;
    if piece.len() > MAX_PIECE {
        return Err("At most 32 MiB can be written at once.".into());
    }
    Ok((serde_json::from_slice(head).map_err(|_| bad())?, piece))
}

impl Writes {
    fn list(&self) -> std::sync::MutexGuard<'_, HashMap<String, Open>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Writes one piece; the file once it was the last. A piece that fails ends it, and nothing of it stays.
    pub(super) fn piece(&self, root: &Path, head: Head, piece: &[u8]) -> Result<Option<AssetFile>, String> {
        self.list().retain(|_, o| o.touched.elapsed() < FORGOTTEN);
        // Taken out while it is written, so that others are not held up.
        let mut open = if head.at == 0 {
            let file = Beside::in_collection(root, &head.path, head.replace)?;
            Open { file, id: head.id.clone(), path: head.path.clone(), written: 0, touched: Instant::now() }
        } else {
            self.list().remove(&head.job_id).ok_or_else(|| format!("{} is no longer being written.", head.path))?
        };
        if open.written != head.at || open.id != head.id || open.path != head.path {
            return Err(format!("The parts of {} came in the wrong order.", head.path));
        }
        open.file.write(piece)?;
        open.written += piece.len() as u64;
        open.touched = Instant::now();
        if !head.last {
            self.list().insert(head.job_id, open);
            return Ok(None);
        }
        let at = open.file.keep()?;
        let meta = fs::symlink_metadata(&at).map_err(|e| failed(&format!("read {}", head.path), &e))?;
        Ok(Some(AssetFile { path: head.path, dir: false, size: meta.len(), modified_ms: modified_ms(&meta), look: None }))
    }

    pub(super) fn cancel(&self, job_id: &str) {
        let gone = self.list().remove(job_id);
        drop(gone);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn head(job: &str, path: &str, at: u64, last: bool, replace: bool) -> Head {
        Head { job_id: job.into(), id: "c".into(), path: path.into(), replace, at, last }
    }

    #[test]
    fn a_file_comes_in_pieces() {
        let root = std::env::temp_dir().join(format!("mango-write-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let root = root.canonicalize().unwrap();
        let w = Writes::default();
        assert!(w.piece(&root, head("1", "Props/a.bin", 0, false, false), b"one ").unwrap().is_none());
        assert!(!root.join("Props/a.bin").exists(), "nobody sees half of it");
        let done = w.piece(&root, head("1", "Props/a.bin", 4, true, false), b"two").unwrap().unwrap();
        assert_eq!((done.path.as_str(), done.size), ("Props/a.bin", 7));
        assert_eq!(fs::read(root.join("Props/a.bin")).unwrap(), b"one two");

        assert!(w.piece(&root, head("2", "Props/a.bin", 0, true, false), b"x").unwrap_err().starts_with("exists: "));
        assert_eq!(w.piece(&root, head("2", "Props/a.bin", 0, true, true), b"").unwrap().unwrap().size, 0, "empty, in place of the other");
        for bad in ["../out", "/etc/x", "a/../../b", ".git/config", ""] {
            assert!(w.piece(&root, head("3", bad, 0, true, true), b"x").is_err(), "{bad:?}");
        }

        // Cancelled, or out of order: nothing stays, not even the folder made for it.
        w.piece(&root, head("4", "New/b.bin", 0, false, false), b"b").unwrap();
        w.cancel("4");
        assert!(!root.join("New").exists());
        assert!(w.piece(&root, head("4", "New/b.bin", 1, true, false), b"b").is_err());
        w.piece(&root, head("5", "New/b.bin", 0, false, false), b"b").unwrap();
        assert!(w.piece(&root, head("5", "New/b.bin", 9, true, false), b"b").is_err());
        assert!(!root.join("New").exists() && w.list().is_empty());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_call_is_unpacked() {
        let json = br#"{"jobId":"1","id":"c","path":"a","replace":false,"at":0,"last":true}"#;
        let packed = [&(json.len() as u32).to_be_bytes()[..], json, b"\0\xffbytes"].concat();
        let (head, piece) = unpack(&packed).unwrap();
        assert_eq!((head.path.as_str(), head.last, piece), ("a", true, &b"\0\xffbytes"[..]));
        let numbers = InvokeBody::Json(serde_json::json!(packed));
        assert_eq!(bytes(&numbers).unwrap(), bytes(&InvokeBody::Raw(packed.clone())).unwrap());
        for bad in [&packed[..3], &packed[..20], &b"\xff\xff\xff\xffx"[..], &b"\0\0\0\x02{}"[..]] {
            assert!(unpack(bad).is_err());
        }
        assert!(bytes(&InvokeBody::Json(serde_json::json!({}))).is_err());
    }
}
