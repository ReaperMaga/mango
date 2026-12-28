//! What is in a collection: reading it, and everything that changes it without new bytes.

use std::collections::HashSet;

use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};

use super::store::{Access, Collection, Entry, Listed, Written, MAX_IDS};
use super::{act, long_json, Asker, Work};
use crate::api::{ApiError, ApiResult};
use crate::auth::{Input, Refused};
use crate::state::AppState;

pub async fn list(State(state): State<AppState>, who: Asker, Path(id): Path<String>, asked: HeaderMap) -> Result<Response, ApiError> {
    let all = act(&state, &who, move |w| Ok(w.list(&w.need(&id, Access::View)?)?)).await?;
    long_json(&asked, all).await
}

#[derive(Deserialize)]
pub struct Since {
    since: Option<String>,
}

pub async fn changes(State(state): State<AppState>, who: Asker, Path(id): Path<String>, Query(q): Query<Since>, asked: HeaderMap) -> Result<Response, ApiError> {
    let since = q.since.and_then(|s| s.parse::<i64>().ok()).filter(|n| *n >= 0);
    let since = since.ok_or_else(|| ApiError::invalid("since must be a seq: a whole number, 0 or more."))?;
    let changes = act(&state, &who, move |w| Ok(w.changes(&w.need(&id, Access::View)?, since)?)).await?;
    long_json(&asked, changes).await
}

pub async fn deleted(State(state): State<AppState>, who: Asker, Path(id): Path<String>, asked: HeaderMap) -> Result<Response, ApiError> {
    let all: Listed = act(&state, &who, move |w| Ok(w.deleted(&w.need(&id, Access::Edit)?)?)).await?;
    long_json(&asked, all).await
}

#[derive(Deserialize)]
#[serde(untagged)]
pub enum Folders {
    One { parent: Option<String>, path: String },
    Many { parent: Option<String>, paths: Vec<String> },
}

/// One path answers its folders. Many, all of them or none, answer every folder once and, for each path, the ids of its own.
pub async fn folders(State(state): State<AppState>, who: Asker, Path(id): Path<String>, asked: HeaderMap, Input(new): Input<Folders>) -> Result<Response, ApiError> {
    let (parent, all) = match new {
        Folders::One { parent, path } => {
            let written = act(&state, &who, move |w| w.folders(&w.need(&id, Access::Edit)?, parent, &path)).await?;
            return Ok(Json(written).into_response());
        }
        Folders::Many { parent, paths } => (parent, paths),
    };
    if all.len() > MAX_IDS {
        return Err(ApiError::invalid(format!("That is {} folders at once. The most is {MAX_IDS}.", all.len())));
    }
    let made = act(&state, &who, move |w| {
        let (mut seq, mut entries, mut seen, mut paths) = (w.need(&id, Access::Edit)?.seq, Vec::new(), HashSet::new(), Vec::with_capacity(all.len()));
        for path in all {
            let written = w.folders(&w.need(&id, Access::Edit)?, parent.clone(), &path)?;
            seq = written.seq;
            paths.push(written.entries.iter().map(|e| e.id.clone()).collect::<Vec<_>>());
            entries.extend(written.entries.into_iter().filter(|e| seen.insert(e.id.clone())));
        }
        Ok(json!({ "seq": seq, "entries": entries, "paths": paths }))
    });
    long_json(&asked, made.await?).await
}

#[derive(Deserialize)]
pub struct Ids {
    ids: Vec<String>,
    /// Only for a move.
    parent: Option<String>,
}

/// A write of many entries: every one of them, or none.
async fn many<F>(state: AppState, who: Asker, id: String, asked: HeaderMap, sent: Ids, f: F) -> Result<Response, ApiError>
where
    F: FnOnce(&mut Work<'_>, &Collection, Ids) -> Result<Written, Refused> + Send + 'static,
{
    if sent.ids.len() > MAX_IDS {
        return Err(ApiError::invalid(format!("That is {} files and folders at once. The most is {MAX_IDS}.", sent.ids.len())));
    }
    let written = act(&state, &who, move |w| {
        let of = w.need(&id, Access::Edit)?;
        f(w, &of, sent)
    });
    long_json(&asked, written.await?).await
}

pub async fn relocate(State(state): State<AppState>, who: Asker, Path(id): Path<String>, asked: HeaderMap, Input(sent): Input<Ids>) -> Result<Response, ApiError> {
    many(state, who, id, asked, sent, |w, of, sent| w.relocate(of, &sent.ids, sent.parent.as_deref())).await
}

pub async fn delete(State(state): State<AppState>, who: Asker, Path(id): Path<String>, asked: HeaderMap, Input(sent): Input<Ids>) -> Result<Response, ApiError> {
    many(state, who, id, asked, sent, |w, of, sent| w.delete(of, &sent.ids)).await
}

pub async fn restore(State(state): State<AppState>, who: Asker, Path(id): Path<String>, asked: HeaderMap, Input(sent): Input<Ids>) -> Result<Response, ApiError> {
    many(state, who, id, asked, sent, |w, of, sent| w.restore(of, &sent.ids)).await
}

#[derive(Deserialize)]
pub struct Name {
    name: String,
}

pub async fn rename(State(state): State<AppState>, who: Asker, Path(id): Path<String>, Input(new): Input<Name>) -> ApiResult<Entry> {
    Ok(Json(act(&state, &who, move |w| w.rename(&id, &new.name)).await?))
}

pub async fn versions(State(state): State<AppState>, who: Asker, Path(id): Path<String>) -> ApiResult<Value> {
    let answer = act(&state, &who, move |w| {
        let (entry, _) = w.entry(&id, Access::View)?;
        let versions = w.versions(&entry)?;
        let people = w.names(versions.iter().map(|v| v.by.as_str()))?;
        Ok(json!({ "versions": versions, "people": people }))
    });
    Ok(Json(answer.await?))
}

pub async fn restore_version(State(state): State<AppState>, who: Asker, Path((id, version)): Path<(String, String)>) -> ApiResult<Entry> {
    Ok(Json(act(&state, &who, move |w| w.restore_version(&id, &version)).await?))
}
