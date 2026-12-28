//! Unity's `.meta` files: each has the id that prefabs and materials know another file by. A client that shows a prefab asks for
//! what has these ids. They are read from the contents the first time someone asks in a collection, and kept with their hash.

use std::collections::BTreeMap;
use std::fs::File;
use std::io::Read as _;
use std::path::Path;

use axum::extract::State;
use axum::Json;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use super::blobs::{self, Kind};
use super::store::Access;
use super::{act, blocking, Asker, Work};
use crate::api::{ApiError, ApiResult};
use crate::auth::{Input, Refused};
use crate::state::AppState;

const MAX_GUIDS: usize = 500;
/// The id is in the second line.
const HEAD: u64 = 1024;
/// Files read at the same time: each is tiny, and opening it is what takes long.
const THREADS: usize = 8;
/// As the index `asset_entries_metas` has it, word for word.
const META: &str = "deleted_at IS NULL AND kind = 'file' AND substr(lower, -5) = '.meta'";

#[derive(Deserialize)]
pub struct Guids {
    guids: Vec<String>,
}

#[derive(Serialize)]
pub struct Found {
    /// By guid, the entries of the `.meta` files that have it.
    found: BTreeMap<String, Vec<String>>,
}

fn is_guid(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// The id a `.meta` begins with; empty when it has none.
pub(super) fn guid_of(head: &[u8]) -> String {
    let guid = head.split(|b| *b == b'\n').find_map(|line| line.strip_prefix(b"guid:"));
    let guid = guid.map(|g| String::from_utf8_lossy(g).trim().to_ascii_lowercase());
    guid.filter(|g| is_guid(g)).unwrap_or_default()
}

fn read(file: &Path) -> Option<String> {
    let mut head = Vec::new();
    File::open(file).and_then(|f| f.take(HEAD).read_to_end(&mut head)).ok()?;
    Some(guid_of(&head))
}

/// Those of `hashes` that can be read, with their ids.
fn read_all(state: &AppState, hashes: &[String]) -> Vec<(String, String)> {
    let some = hashes.len().div_ceil(THREADS).max(1);
    let one = |hash: &String| Some((hash.clone(), read(&blobs::path(state, Kind::Blob, hash))?));
    std::thread::scope(|s| {
        let parts: Vec<_> = hashes.chunks(some).map(|part| s.spawn(move || part.iter().filter_map(one).collect::<Vec<_>>())).collect();
        parts.into_iter().flat_map(|p| p.join().unwrap_or_default()).collect()
    })
}

impl Work<'_> {
    /// The contents of `.meta` files nobody has read yet.
    fn unread(&self, collection: &str) -> rusqlite::Result<Vec<String>> {
        let sql = format!(
            "SELECT DISTINCT hash FROM asset_entries e WHERE collection_id = ?1 AND {META}
             AND NOT EXISTS (SELECT 1 FROM asset_guids g WHERE g.hash = e.hash)"
        );
        self.c.prepare_cached(&sql)?.query_map([collection], |r| r.get(0))?.collect()
    }

    fn with_guids(&self, collection: &str, guids: &[String]) -> rusqlite::Result<Found> {
        let sql = format!("SELECT id FROM asset_entries WHERE collection_id = ?1 AND hash IN (SELECT hash FROM asset_guids WHERE guid = ?2) AND {META} ORDER BY id");
        let mut find = self.c.prepare_cached(&sql)?;
        let mut found = BTreeMap::new();
        for guid in guids {
            let ids: Vec<String> = find.query_map([collection, guid], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
            if !ids.is_empty() {
                found.insert(guid.clone(), ids);
            }
        }
        Ok(Found { found })
    }
}

/// Those of contents that are gone.
pub fn prune(c: &Connection) -> rusqlite::Result<()> {
    c.execute("DELETE FROM asset_guids WHERE NOT EXISTS (SELECT 1 FROM asset_versions v WHERE v.hash = asset_guids.hash)", []).map(drop)
}

/// `POST …/guids`: what has these ids in a Unity project.
pub async fn guids(
    State(state): State<AppState>,
    who: Asker,
    axum::extract::Path(collection): axum::extract::Path<String>,
    Input(asked): Input<Guids>,
) -> ApiResult<Found> {
    if asked.guids.len() > MAX_GUIDS {
        return Err(ApiError::invalid(format!("At most {MAX_GUIDS} ids are looked up at once.")));
    }
    if !asked.guids.iter().all(|g| is_guid(g)) {
        return Err(ApiError::invalid("A guid is 32 digits and small letters from a to f."));
    }
    let (of, wanted) = (collection.clone(), asked.guids.clone());
    let answer = act(&state, &who, move |w| -> Result<_, Refused> {
        w.need(&of, Access::View)?;
        let unread = w.unread(&of)?;
        Ok(if unread.is_empty() { Ok(w.with_guids(&of, &wanted)?) } else { Err(unread) })
    });
    let unread = match answer.await? {
        Ok(found) => return Ok(Json(found)),
        Err(unread) => unread,
    };
    // Outside the transaction: nobody waits for the disk.
    let from = state.clone();
    let read = blocking(move || Ok(read_all(&from, &unread))).await?;
    act(&state, &who, move |w| {
        w.need(&collection, Access::View)?;
        let mut keep = w.c.prepare_cached("INSERT OR IGNORE INTO asset_guids (hash, guid) VALUES (?1, ?2)")?;
        for row in &read {
            keep.execute((&row.0, &row.1))?;
        }
        Ok(w.with_guids(&collection, &asked.guids)?)
    })
    .await
    .map(Json)
}
