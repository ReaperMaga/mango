//! The list of collections, and who is in each.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Deserializer};
use serde_json::{json, Value};

use super::store::{Access, Collection};
use super::{act, Asker, Event, Work};
use crate::api::{ApiError, ApiResult};
use crate::auth::{id, Input, Refused};
use crate::state::AppState;

const MAX_NAME: usize = 100;
const MAX_DESCRIPTION: usize = 1000;

pub async fn list(State(state): State<AppState>, who: Asker) -> ApiResult<Value> {
    let all = act(&state, &who, |w| {
        let mut all = w.collections(None)?;
        w.count(&mut all)?;
        Ok(all)
    });
    Ok(Json(json!({ "collections": all.await? })))
}

fn read_name(typed: &str) -> Result<String, ApiError> {
    let name = typed.trim();
    if (1..=MAX_NAME).contains(&name.chars().count()) && !name.contains(char::is_control) {
        return Ok(name.into());
    }
    Err(ApiError::invalid(format!("A collection's name has 1 to {MAX_NAME} characters.")))
}

fn read_description(typed: &str) -> Result<String, ApiError> {
    let text = typed.trim();
    if text.chars().count() <= MAX_DESCRIPTION && !text.contains(|c: char| c.is_control() && c != '\n') {
        return Ok(text.into());
    }
    Err(ApiError::invalid(format!("A description has up to {MAX_DESCRIPTION} characters.")))
}

fn read_everyone(access: Option<Access>) -> Result<Option<Access>, ApiError> {
    if access == Some(Access::Manage) {
        return Err(ApiError::invalid("Everyone can view or edit a collection. Who manages it is chosen by name."));
    }
    Ok(access)
}

/// The collection as the asking person sees it now.
fn seen(w: &Work<'_>, id: &str) -> Result<Collection, Refused> {
    let mut one = [w.need(id, Access::View)?];
    w.count(&mut one)?;
    let [one] = one;
    Ok(one)
}

#[derive(Deserialize)]
pub struct New {
    name: String,
    #[serde(default)]
    description: String,
    everyone: Option<Access>,
}

pub async fn create(State(state): State<AppState>, who: Asker, Input(new): Input<New>) -> ApiResult<Collection> {
    let (name, description, everyone) = (read_name(&new.name)?, read_description(&new.description)?, read_everyone(new.everyone)?);
    let made = act(&state, &who, move |w| {
        let id = id("col_");
        w.c.execute(
            "INSERT INTO asset_collections (id, name, description, everyone, created_at, created_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?5)",
            (&id, name, description, everyone.map(Access::as_str), w.now, &w.me.id),
        )?;
        // By name, for an admin too: it stays theirs when they are none any more.
        set(w, &id, &w.me.id, Access::Manage)?;
        w.news.push(Event::Collections);
        seen(w, &id)
    });
    Ok(Json(made.await?))
}

/// What is sent as null, apart from what is not sent.
fn sent<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Option<Access>>, D::Error> {
    Option::deserialize(d).map(Some)
}

#[derive(Deserialize)]
pub struct Change {
    name: Option<String>,
    description: Option<String>,
    #[serde(default, deserialize_with = "sent")]
    everyone: Option<Option<Access>>,
}

pub async fn change(State(state): State<AppState>, who: Asker, Path(id): Path<String>, Input(new): Input<Change>) -> ApiResult<Collection> {
    let name = new.name.as_deref().map(read_name).transpose()?;
    let description = new.description.as_deref().map(read_description).transpose()?;
    let everyone = new.everyone.map(read_everyone).transpose()?;
    let changed = act(&state, &who, move |w| {
        let everyone = everyone.unwrap_or(w.need(&id, Access::Manage)?.everyone);
        w.c.execute(
            "UPDATE asset_collections SET name = COALESCE(?1, name), description = COALESCE(?2, description), everyone = ?3, updated_at = ?4 WHERE id = ?5",
            (name, description, everyone.map(Access::as_str), w.now, &id),
        )?;
        w.news.push(Event::Collections);
        seen(w, &id)
    });
    Ok(Json(changed.await?))
}

/// For good, with everything in it. The contents go from the disk within the hour.
pub async fn remove(State(state): State<AppState>, who: Asker, Path(id): Path<String>) -> ApiResult<Value> {
    act(&state, &who, move |w| {
        w.need(&id, Access::Manage)?;
        w.c.execute("DELETE FROM asset_collections WHERE id = ?1", [id])?;
        w.news.push(Event::Collections);
        Ok(())
    })
    .await?;
    Ok(Json(json!({})))
}

/* ---------- people ---------- */

fn set(w: &Work<'_>, collection: &str, person: &str, access: Access) -> rusqlite::Result<()> {
    w.c.execute(
        "INSERT INTO asset_people (collection_id, person_id, access, since) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (collection_id, person_id) DO UPDATE SET access = excluded.access",
        (collection, person, access.as_str(), w.now),
    )?;
    Ok(())
}

/// `{ people, others }`: who was let in by name, and for who manages it, who else could be.
fn answer(w: &Work<'_>, of: &Collection) -> rusqlite::Result<Value> {
    let sql = "SELECT p.id, p.handle, p.name, m.access, m.since FROM people p LEFT JOIN asset_people m ON m.collection_id = ?1 AND m.person_id = p.id
               WHERE p.deleted_at IS NULL ORDER BY p.name COLLATE NOCASE, p.id";
    let mut rows = w.c.prepare_cached(sql)?;
    let mut rows = rows.query([&of.id])?;
    let (mut people, mut others) = (Vec::new(), Vec::new());
    while let Some(r) = rows.next()? {
        let (id, handle, name): (String, String, String) = (r.get(0)?, r.get(1)?, r.get(2)?);
        match r.get::<_, Option<String>>(3)? {
            Some(access) => people.push(json!({ "id": id, "handle": handle, "name": name, "access": access, "since": r.get::<_, i64>(4)? })),
            None if of.access == Access::Manage => others.push(json!({ "id": id, "handle": handle, "name": name })),
            None => {}
        }
    }
    Ok(json!({ "people": people, "others": others }))
}

pub async fn people(State(state): State<AppState>, who: Asker, Path(id): Path<String>) -> ApiResult<Value> {
    let answer = act(&state, &who, move |w| Ok(answer(w, &w.need(&id, Access::View)?)?));
    Ok(Json(answer.await?))
}

#[derive(Deserialize)]
pub struct Given {
    access: Access,
}

pub async fn let_in(State(state): State<AppState>, who: Asker, Path((id, person)): Path<(String, String)>, Input(given): Input<Given>) -> ApiResult<Value> {
    let answer = act(&state, &who, move |w| {
        w.need(&id, Access::Manage)?;
        let there: bool = w.c.query_row("SELECT EXISTS (SELECT 1 FROM people WHERE id = ?1 AND deleted_at IS NULL)", [&person], |r| r.get(0))?;
        if !there {
            return Err(ApiError::new(StatusCode::NOT_FOUND, "no_person", "There is no such person on this server any more.").into());
        }
        set(w, &id, &person, given.access)?;
        w.news.push(Event::Collections);
        after(w, &id)
    });
    Ok(Json(answer.await?))
}

pub async fn take_out(State(state): State<AppState>, who: Asker, Path((id, person)): Path<(String, String)>) -> ApiResult<Value> {
    let answer = act(&state, &who, move |w| {
        w.need(&id, if person == w.me.id { Access::View } else { Access::Manage })?;
        w.c.execute("DELETE FROM asset_people WHERE collection_id = ?1 AND person_id = ?2", (&id, &person))?;
        w.news.push(Event::Collections);
        after(w, &id)
    });
    Ok(Json(answer.await?))
}

/// The people as the asking person may see them now: they may have changed what they themselves may do.
fn after(w: &Work<'_>, id: &str) -> Result<Value, Refused> {
    match w.collections(Some(id))?.pop() {
        Some(of) => Ok(answer(w, &of)?),
        None => Ok(json!({ "people": [], "others": [] })),
    }
}
