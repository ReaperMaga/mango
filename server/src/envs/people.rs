//! Whose an environment is, and whom its owner let in (`/api/envs/{id}/people`).
//!
//! An environment is private: only its owner sees that it is there, whatever anyone's role on this server. The owner lets
//! people in one by one, members too, and takes it back. A shell on a machine has no smaller parts, so whoever is in can do
//! there what the owner can; what stays the owner's is the entry itself and who else gets in.
//!
//! A device may let people in too, unlike what `auth` keeps for the dashboard: whoever holds a device of the owner is on
//! the machine with its key already, and only people who have an account here can be named.

use std::collections::HashMap;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{get, put};
use axum::{Json, Router};
use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};

use super::sync;
use crate::api::{ApiError, ApiResult};
use crate::auth::{now_ms, still, write, Caller, Refused};
use crate::state::AppState;

/// The step after the first release: until then every admin had every environment.
pub(super) const SCHEMA_2: &str = "
-- Whose each environment is, joined ones too. The row outlives the entry: its owner's other computers still have to hear that it went.
CREATE TABLE env_owners (env_id TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES people (id));
-- Whom an owner let in. `rev`: the list's counter at that change (`at`). A row that is no longer `allowed` stays, to tell their devices.
CREATE TABLE env_people (
  env_id TEXT NOT NULL, person_id TEXT NOT NULL REFERENCES people (id), allowed INTEGER NOT NULL, rev INTEGER NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (env_id, person_id));
-- What someone gets with their invite.
CREATE TABLE env_invites (
  invite_id TEXT NOT NULL REFERENCES invites (id) ON DELETE CASCADE, env_id TEXT NOT NULL, PRIMARY KEY (invite_id, env_id));
-- What was shared before is now whoever's changed it last, or the server owner's.
INSERT INTO env_owners SELECT id, person FROM (
  SELECT e.id, COALESCE((SELECT p.id FROM people p WHERE p.handle = e.updated_by AND p.deleted_at IS NULL), (SELECT p.id FROM people p WHERE p.role = 'owner')) AS person
  FROM env_sync e) WHERE person IS NOT NULL;
-- Whoever's device is on the machine already stays in, where the owner sees them. The other admins hear that it is gone.
INSERT INTO env_people
  SELECT e.id, p.id,
    EXISTS (SELECT 1 FROM env_access a JOIN devices d ON d.public_key = a.public_key WHERE a.env_id = e.id AND a.revoked_at IS NULL AND d.person_id = p.id),
    (SELECT MAX(rev) + 1 FROM env_sync), CAST(strftime('%s', 'now') AS INTEGER) * 1000
  FROM env_sync e JOIN env_owners o ON o.env_id = e.id JOIN people p ON p.id <> o.person_id
  WHERE e.data IS NOT NULL AND p.role <> 'member' AND p.deleted_at IS NULL;
";

/// What someone is to an environment.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) enum Place {
    Owner,
    /// Let in by its owner.
    Guest,
}

pub(super) fn place(c: &Connection, env: &str, person: &str) -> rusqlite::Result<Option<Place>> {
    let sql = "SELECT EXISTS (SELECT 1 FROM env_owners WHERE env_id = ?1 AND person_id = ?2),
                      EXISTS (SELECT 1 FROM env_people WHERE env_id = ?1 AND person_id = ?2 AND allowed)";
    c.query_row(sql, (env, person), |r| {
        Ok(match (r.get(0)?, r.get(1)?) {
            (true, _) => Some(Place::Owner),
            (_, true) => Some(Place::Guest),
            _ => None,
        })
    })
}

/// Someone else's looks like one that isn't there.
pub(super) fn not_there() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "not_found", "There is no such environment on this server.")
}

/// Refuse who is not in the environment, or not its owner.
fn check(c: &Connection, env: &str, person: &str, own: bool) -> Result<(), Refused> {
    match place(c, env, person)? {
        None => Err(not_there().into()),
        Some(Place::Guest) if own => {
            let sql = "SELECT p.name FROM env_owners o JOIN people p ON p.id = o.person_id WHERE o.env_id = ?1";
            let owner: String = c.query_row(sql, [env], |r| r.get(0))?;
            Err(ApiError::new(StatusCode::FORBIDDEN, "not_yours", format!("This environment is {owner}'s: only they can do that.")).into())
        }
        Some(_) => Ok(()),
    }
}

/// [`check`] for a request, outside any transaction of its own.
pub(super) async fn may(state: &AppState, person: &str, env: &str, own: bool) -> Result<(), ApiError> {
    let (person, env) = (person.to_string(), env.to_string());
    write(&state.db, move |tx| check(tx, &env, &person, own)).await
}

/// Someone as others see them here.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub(super) struct Who {
    pub handle: String,
    pub name: String,
}

/// Who is in an environment, as far as the asking person may know.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub(super) struct Access {
    /// Whose it is, when it isn't their own.
    pub owner: Option<Who>,
    /// The names of those they let in, when it is.
    pub people: Vec<String>,
}

/// The columns [`Access::read`] expects, for `person` (?1), from `env_owners o` and their row `p` in `people`.
pub(super) const ACCESS: &str = "o.person_id = ?1, p.handle, p.name, (SELECT json_group_array(name) FROM (
  SELECT q.name FROM env_people h JOIN people q ON q.id = h.person_id
  WHERE h.env_id = o.env_id AND h.allowed AND q.deleted_at IS NULL ORDER BY q.name COLLATE NOCASE))";

impl Access {
    /// `at`: where [`ACCESS`] begins in the row.
    pub(super) fn read(r: &rusqlite::Row<'_>, at: usize) -> rusqlite::Result<Self> {
        if !r.get::<_, bool>(at)? {
            return Ok(Self { owner: Some(Who { handle: r.get(at + 1)?, name: r.get(at + 2)? }), people: Vec::new() });
        }
        let names: String = r.get(at + 3)?;
        Ok(Self { owner: None, people: serde_json::from_str(&names).unwrap_or_default() })
    }
}

/// Every environment `person` is in.
pub(super) fn visible(c: &Connection, person: &str) -> rusqlite::Result<HashMap<String, Access>> {
    let sql = format!(
        "SELECT o.env_id, {ACCESS} FROM env_owners o JOIN people p ON p.id = o.person_id
         WHERE o.person_id = ?1 OR EXISTS (SELECT 1 FROM env_people g WHERE g.env_id = o.env_id AND g.person_id = ?1 AND g.allowed)"
    );
    c.prepare(&sql)?.query_map([person], |r| Ok((r.get(0)?, Access::read(r, 1)?)))?.collect()
}

/// The list's counter: entries and who is in count together, so one number says what a device has heard.
pub(super) fn counter(c: &Connection) -> rusqlite::Result<i64> {
    c.query_row("SELECT MAX(COALESCE((SELECT MAX(rev) FROM env_sync), 0), COALESCE((SELECT MAX(rev) FROM env_people), 0))", [], |r| r.get(0))
}

/// Let `person` in, or no longer. Whether that changed anything.
fn set(c: &Connection, env: &str, person: &str, allowed: bool) -> rusqlite::Result<bool> {
    let now: Option<bool> = c.query_row("SELECT allowed FROM env_people WHERE env_id = ?1 AND person_id = ?2", (env, person), |r| r.get(0)).optional()?;
    if now.unwrap_or(false) == allowed {
        return Ok(false);
    }
    let sql = "INSERT INTO env_people (env_id, person_id, allowed, rev, at) VALUES (?1, ?2, ?3, ?4, ?5)
               ON CONFLICT (env_id, person_id) DO UPDATE SET allowed = excluded.allowed, rev = excluded.rev, at = excluded.at";
    c.execute(sql, (env, person, allowed, counter(c)? + 1, now_ms()))?;
    Ok(true)
}

/// Whether `env` is on the list and `owner`'s to give away. One joined from a link never is: it is on no list.
fn is_live(c: &Connection, env: &str, owner: &str) -> rusqlite::Result<bool> {
    let sql = "SELECT EXISTS (SELECT 1 FROM env_sync e JOIN env_owners o ON o.env_id = e.id WHERE e.id = ?1 AND o.person_id = ?2 AND e.data IS NOT NULL)";
    c.query_row(sql, (env, owner), |r| r.get(0))
}

fn joined() -> ApiError {
    ApiError::new(StatusCode::FORBIDDEN, "joined", "This environment was shared with you through a link. Whoever made the link decides who gets in.")
}

/* ---------- with an invite ---------- */

/// Give `envs` to whoever takes this invite.
pub(crate) fn add_to_invite(c: &Connection, invite: &str, inviter: &str, envs: &[String]) -> Result<(), Refused> {
    for env in envs {
        check(c, env, inviter, true)?;
        if !is_live(c, env, inviter)? {
            return Err(joined().into());
        }
        c.execute("INSERT OR IGNORE INTO env_invites (invite_id, env_id) VALUES (?1, ?2)", (invite, env))?;
    }
    Ok(())
}

/// The invite is being used: `person` is in what it came with, as far as that still is the inviter's to give.
pub(crate) fn from_invite(c: &Connection, invite: &str, person: &str) -> Result<(), Refused> {
    let sql = "SELECT g.env_id, i.created_by FROM env_invites g JOIN invites i ON i.id = g.invite_id WHERE g.invite_id = ?1";
    let given = c.prepare(sql)?.query_map([invite], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<Vec<(String, String)>, _>>()?;
    for (env, inviter) in given {
        if is_live(c, &env, &inviter)? {
            set(c, &env, person, true)?;
        }
    }
    Ok(())
}

/// The names of what an invite gives, of `person`'s own environments only: another admin's are none of theirs.
pub(crate) fn of_invite(c: &Connection, invite: &str, person: &str) -> rusqlite::Result<Vec<String>> {
    let sql = "SELECT json_extract(e.data, '$.name') AS name FROM env_invites g JOIN env_sync e ON e.id = g.env_id JOIN env_owners o ON o.env_id = e.id
               WHERE g.invite_id = ?1 AND o.person_id = ?2 AND e.data IS NOT NULL ORDER BY name";
    c.prepare(sql)?.query_map((invite, person), |r| r.get(0))?.collect()
}

/* ---------- requests ---------- */

pub(super) fn router() -> Router<AppState> {
    Router::new().route("/api/envs/{id}/people", get(list)).route("/api/envs/{id}/people/{person}", put(let_in).delete(take_back))
}

/// `{ people, others }`: who is in besides the owner, and who else could be.
fn answer(c: &Connection, env: &str) -> rusqlite::Result<Value> {
    let sql = "SELECT p.id, p.handle, p.name, g.at FROM people p LEFT JOIN env_people g ON g.env_id = ?1 AND g.person_id = p.id AND g.allowed
               WHERE p.deleted_at IS NULL AND p.id <> (SELECT person_id FROM env_owners WHERE env_id = ?1) ORDER BY p.name COLLATE NOCASE, p.id";
    let mut rows = c.prepare(sql)?;
    let rows = rows.query_map([env], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
    let (mut people, mut others) = (Vec::new(), Vec::new());
    for row in rows {
        let (id, handle, name, at): (String, String, String, Option<i64>) = row?;
        match at {
            Some(at) => people.push(json!({ "id": id, "handle": handle, "name": name, "since": at })),
            None => others.push(json!({ "id": id, "handle": handle, "name": name })),
        }
    }
    Ok(json!({ "people": people, "others": others }))
}

async fn list(caller: Caller, State(state): State<AppState>, Path(env): Path<String>) -> ApiResult<Value> {
    let answer = write(&state.db, move |tx| {
        check(tx, &env, &caller.person.id, true)?;
        if !is_live(tx, &env, &caller.person.id)? {
            return Err(joined().into());
        }
        Ok(answer(tx, &env)?)
    });
    Ok(Json(answer.await?))
}

async fn let_in(caller: Caller, State(state): State<AppState>, Path((env, person)): Path<(String, String)>) -> ApiResult<Value> {
    let answer = write(&state.db, move |tx| {
        let me = still(tx, &caller)?.person.id;
        check(tx, &env, &me, true)?;
        if !is_live(tx, &env, &me)? {
            return Err(joined().into());
        }
        let there: bool = tx.query_row("SELECT EXISTS (SELECT 1 FROM people WHERE id = ?1 AND deleted_at IS NULL)", [&person], |r| r.get(0))?;
        if !there || person == me {
            return Err(ApiError::new(StatusCode::NOT_FOUND, "no_person", "There is no such person on this server any more.").into());
        }
        set(tx, &env, &person, true)?;
        Ok(answer(tx, &env)?)
    });
    Ok(Json(answer.await?))
}

/// Their terminals there end and their devices' keys come off. `unreachable`: the machine did not answer, and is tried again until it does.
async fn take_back(caller: Caller, State(state): State<AppState>, Path((env, person)): Path<(String, String)>) -> ApiResult<Value> {
    let asked = caller.person.id.clone();
    let mut answer = write(&state.db, move |tx| {
        let me = still(tx, &caller)?.person.id;
        check(tx, &env, &me, true)?;
        set(tx, &env, &person, false)?;
        Ok(answer(tx, &env)?)
    })
    .await?;
    state.ended.send_modify(|n| *n += 1);
    // On its own task: whoever goes away meanwhile must not leave the key where it was.
    let missed = tokio::spawn(async move { sync::settle(&state, &asked).await }).await.map_err(|_| ApiError::internal())?;
    answer["unreachable"] = json!(missed);
    Ok(Json(answer))
}
