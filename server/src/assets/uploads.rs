//! Large files, in pieces. An upload belongs to whoever began it, and how much of it is there is the length of its file, so
//! a connection that broke goes on from what really arrived.

use std::sync::Arc;

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use rusqlite::OptionalExtension;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::OwnedMutexGuard;

use super::blobs::{self, Kind};
use super::files::whole;
use super::store::{Access, Clash, Entry, Place};
use super::{act, blocking, to_the_end, Asker, Work, MAX_FILE};
use crate::api::{ApiError, ApiResult};
use crate::auth::{id, Input, Refused};
use crate::state::AppState;

struct Upload {
    to: Place,
    size: u64,
    /// The hash of a whole one that is in its place on the disk, but could not be put into the collection yet.
    hash: Option<String>,
    /// The file it became.
    entry: Option<String>,
}

fn no_upload() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "no_upload", "This upload is no longer there. Uploads nobody goes on with are kept for a day.")
}

/// Their own upload, while they may still add to the collection. Asking for it keeps it.
fn mine(w: &Work<'_>, id: &str) -> Result<Upload, Refused> {
    let sql = "UPDATE asset_uploads SET touched_at = ?3 WHERE id = ?1 AND person_id = ?2 RETURNING collection_id, parent, name, clash, size, hash, entry_id";
    let read = |r: &rusqlite::Row<'_>| {
        let clash = Clash::read(&r.get::<_, String>(3)?).unwrap_or(Clash::Refuse);
        let to = Place { collection: r.get(0)?, parent: r.get(1)?, name: r.get(2)?, clash };
        Ok(Upload { to, size: r.get::<_, i64>(4)? as u64, hash: r.get(5)?, entry: r.get(6)? })
    };
    let found = w.c.prepare_cached(sql)?.query_row((id, &w.me.id, w.now), read).optional()?.ok_or_else(no_upload)?;
    w.need(&found.to.collection, Access::Edit)?;
    Ok(found)
}

/// Nobody else works on this upload meanwhile, not even the same request sent again.
async fn alone(state: &AppState, id: &str) -> OwnedMutexGuard<()> {
    let lock = state.assets.uploads.lock().unwrap_or_else(|e| e.into_inner()).entry(id.into()).or_default().clone();
    Arc::clone(&lock).lock_owned().await
}

/// How much of it the server has.
async fn there(state: &AppState, id: &str, upload: &Upload) -> Result<u64, ApiError> {
    if upload.hash.is_some() || upload.entry.is_some() {
        return Ok(upload.size);
    }
    let (state, id) = (state.clone(), id.to_string());
    blocking(move || blobs::received(&state, &id)).await
}

#[derive(Deserialize)]
pub struct Begin {
    parent: Option<String>,
    name: String,
    size: u64,
    exists: Clash,
}

pub async fn begin(State(state): State<AppState>, who: Asker, Path(collection): Path<String>, Input(new): Input<Begin>) -> ApiResult<Value> {
    if new.size > MAX_FILE {
        return Err(ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "too_large", format!("A file has at most {} GiB.", MAX_FILE >> 30)));
    }
    let to = Place { collection, parent: new.parent, name: new.name, clash: new.exists };
    let begun = act(&state, &who, move |w| {
        w.check_place(&to)?;
        let id = id("upl_");
        w.c.execute(
            "INSERT INTO asset_uploads (id, collection_id, person_id, parent, name, clash, size, touched_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            (&id, to.collection, &w.me.id, to.parent, to.name, to.clash.as_str(), new.size as i64, w.now),
        )?;
        Ok(id)
    });
    // Asked last, so that a stranger learns nothing about the disk. An upload refused here is forgotten like any nobody goes on with.
    let id = begun.await?;
    let of = state.clone();
    blocking(move || blobs::check_space(&of, new.size)).await?;
    Ok(Json(json!({ "id": id, "received": 0 })))
}

#[derive(Deserialize)]
pub struct At {
    at: Option<String>,
}

pub async fn piece(State(state): State<AppState>, who: Asker, Path(id): Path<String>, Query(at): Query<At>, body: Body) -> ApiResult<Value> {
    let at: u64 = at.at.and_then(|n| n.parse().ok()).ok_or_else(|| ApiError::invalid("at must say from which byte on this piece is."))?;
    // Held in memory until all of it is here: one that breaks off leaves nothing half written.
    let bytes = whole(body).await?;
    to_the_end(async move {
        let _alone = alone(&state, &id).await;
        let of = id.clone();
        let upload = act(&state, &who, move |w| mine(w, &of)).await?;
        let received = there(&state, &id, &upload).await?;
        if at != received {
            let message = format!("The server has {received} bytes of this file: go on from there.");
            return Err(ApiError::new(StatusCode::CONFLICT, "out_of_order", message).with("received", json!(received)));
        }
        let after = received + bytes.len() as u64;
        if after > upload.size {
            return Err(ApiError::invalid(format!("This file was said to have {} bytes, and this is more.", upload.size)));
        }
        if !bytes.is_empty() {
            blocking(move || {
                blobs::check_space(&state, bytes.len() as u64)?;
                blobs::append(&state, &id, at, &bytes)
            })
            .await?;
        }
        Ok(Json(json!({ "received": after })))
    })
    .await
}

pub async fn received(State(state): State<AppState>, who: Asker, Path(id): Path<String>) -> ApiResult<Value> {
    // A piece that is being written counts whole or not at all.
    let _alone = alone(&state, &id).await;
    let of = id.clone();
    let upload = act(&state, &who, move |w| mine(w, &of)).await?;
    let received = there(&state, &id, &upload).await?;
    Ok(Json(json!({ "id": id, "received": received })))
}

pub async fn give_up(State(state): State<AppState>, who: Asker, Path(id): Path<String>) -> ApiResult<Value> {
    to_the_end(async move {
        let _alone = alone(&state, &id).await;
        let of = id.clone();
        act(&state, &who, move |w| match w.c.execute("DELETE FROM asset_uploads WHERE id = ?1 AND person_id = ?2", (of, &w.me.id))? {
            0 => Err(no_upload().into()),
            _ => Ok(()),
        })
        .await?;
        blocking(move || {
            // Gone already when nothing of it arrived, or all of it.
            let _ = std::fs::remove_file(blobs::upload(&state, &id));
            Ok(Json(json!({})))
        })
        .await
    })
    .await
}

/// Put the file into its collection. Asked again, for a day, it answers the same file.
pub async fn finish(State(state): State<AppState>, who: Asker, Path(id): Path<String>) -> ApiResult<Entry> {
    to_the_end(async move {
        let _alone = alone(&state, &id).await;
        let of = id.clone();
        let upload = act(&state, &who, move |w| mine(w, &of)).await?;
        if let Some(entry) = upload.entry {
            return Ok(Json(act(&state, &who, move |w| Ok(w.live(&entry)?.0)).await?));
        }
        let received = there(&state, &id, &upload).await?;
        if received != upload.size {
            let message = format!("The server has {received} of {} bytes of this file.", upload.size);
            return Err(ApiError::new(StatusCode::CONFLICT, "out_of_order", message).with("received", json!(received)));
        }
        let hash = match upload.hash {
            Some(hash) => hash,
            None => {
                let (of, from) = (state.clone(), id.clone());
                let hash = blocking(move || blobs::digest(&of, &from)).await?;
                let _held = state.assets.disk.clone().read_owned().await;
                let (of, from, to) = (state.clone(), id.clone(), hash.clone());
                blocking(move || blobs::adopt(&of, &from, Kind::Blob, &to)).await?;
                // Noted before anything can refuse it: whoever brings it to an end later need not send it again.
                let (of, to) = (id.clone(), hash.clone());
                super::db(&state, move |c| Ok(c.execute("UPDATE asset_uploads SET hash = ?1 WHERE id = ?2", (to, of))?)).await?;
                hash
            }
        };
        let entry = act(&state, &who, move |w| {
            let entry = w.add_file(&upload.to, hash, upload.size)?;
            w.c.execute("UPDATE asset_uploads SET hash = NULL, entry_id = ?1 WHERE id = ?2", (&entry.id, id))?;
            Ok(entry)
        });
        Ok(Json(entry.await?))
    })
    .await
}
