//! Devices, and how one signs in: it asks for a code, a person allows it in the browser, and it collects a login of its own.
//! `lore login` does the same through [`crate::oidc`].

use std::net::IpAddr;

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::limits::{DEVICE_START, USER_CODE};
use super::people::{printable, profile};
use super::secrets::{code, hash, id, now_ms, read_code, token};
use super::{broken, ended, still, write, Caller, ClientIp, Input, Near, Person, Refused, PERSON};
use crate::api::{ApiError, ApiResult};
use crate::state::AppState;

const CODE_LIVES_MS: i64 = 10 * 60 * 1000;
/// How long to wait between two polls, and how much a device in a hurry gets on top (RFC 8628).
const INTERVAL_MS: i64 = 5_000;
/// A poll that a slow clock or network brings a little early is fine.
const EARLY_MS: i64 = 500;
/// Requests nobody answered yet. More than any real server sees, and nothing to fill a disk with.
const MAX_WAITING: i64 = 2_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Desktop,
    Phone,
    Lore,
}

impl Kind {
    fn as_str(self) -> &'static str {
        match self {
            Kind::Desktop => "desktop",
            Kind::Phone => "phone",
            Kind::Lore => "lore",
        }
    }
}

fn no_request() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "no_request", "No device is waiting with that code. Codes run out after 10 minutes: start again on the device.")
}

/// An `ssh-ed25519` public key line, without its comment.
fn valid_key(line: &str) -> Result<String, ApiError> {
    let bad = || ApiError::invalid("The device's key is not an ssh-ed25519 public key.");
    let mut words = line.split_ascii_whitespace();
    let (Some("ssh-ed25519"), Some(body)) = (words.next(), words.next()) else { return Err(bad()) };
    let bytes = STANDARD.decode(body).map_err(|_| bad())?;
    let start = b"\0\0\0\x0bssh-ed25519\0\0\0\x20";
    if bytes.len() != start.len() + 32 || !bytes.starts_with(start) || line.contains(['\n', '\r']) {
        return Err(bad());
    }
    Ok(format!("ssh-ed25519 {body}"))
}

/// A device waiting to be let in.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Started {
    pub device_code: String,
    pub user_code: String,
    pub verification_url: String,
    /// Seconds, both.
    pub expires_in: i64,
    pub interval: i64,
}

/// `from` is shown to whoever is asked to allow it: a stranger can send anyone a link to a request of their own.
pub(crate) async fn new_request(state: &AppState, kind: Kind, name: String, key: Option<String>, from: IpAddr) -> Result<Started, ApiError> {
    let (device_code, now) = (token(""), now_ms());
    let (hashed, address) = (hash(&device_code), from.to_canonical().to_string());
    let user_code = write(&state.db, move |tx| {
        tx.execute("DELETE FROM device_requests WHERE expires_at <= ?1", [now])?;
        let waiting: i64 = tx.query_row("SELECT count(*) FROM device_requests", [], |r| r.get(0))?;
        if waiting >= MAX_WAITING {
            return Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, "too_many", "Too many devices are waiting to be let in. Try again in a few minutes.").into());
        }
        // 20^8 codes: a clash is a curiosity, but UNIQUE would refuse it.
        let user_code = loop {
            let user_code = code(2);
            let clash = tx.query_row("SELECT 1 FROM device_requests WHERE user_code = ?1", [&user_code], |_| Ok(())).optional()?;
            if clash.is_none() {
                break user_code;
            }
        };
        tx.execute(
            "INSERT INTO device_requests (device_code, user_code, kind, name, public_key, address, created_at, expires_at, interval_ms) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
            (hashed, &user_code, kind.as_str(), name, key, address, now, now + CODE_LIVES_MS, INTERVAL_MS),
        )?;
        Ok(user_code)
    })
    .await?;
    Ok(Started {
        verification_url: format!("{}/device?code={user_code}", state.config.public_url),
        device_code,
        user_code,
        expires_in: CODE_LIVES_MS / 1000,
        interval: INTERVAL_MS / 1000,
    })
}

/// What a device hears when it asks whether it was let in.
#[derive(Debug)]
pub(crate) enum Redeemed {
    Pending,
    /// It asks too often; it has to wait 5 seconds more between polls from now on.
    SlowDown,
    Denied,
    /// Too late, or never asked, or collected already.
    Expired,
    /// Let in: a device was made for it, once. `token` is what it signs in with, except for Lore.
    Granted { person: Person, device: String, token: String },
}

/// Ask about, and once allowed collect, the login `device_code` waits for. In the caller's transaction, so that what the login
/// also needs is made with it or not at all.
pub(crate) fn redeem(c: &Connection, device_code: &str, lore: bool) -> Result<Redeemed, Refused> {
    let (code, now) = (hash(device_code), now_ms());
    let sql = "SELECT status, interval_ms, polled_at, person_id, name, kind, public_key FROM device_requests
               WHERE device_code = ?1 AND expires_at > ?2 AND (kind = 'lore') = ?3";
    type Row = (String, i64, Option<i64>, Option<String>, String, String, Option<String>);
    let row: Option<Row> = c
        .query_row(sql, (&code, now, lore), |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)))
        .optional()?;
    let Some((status, interval, polled, person, name, kind, key)) = row else { return Ok(Redeemed::Expired) };
    if status == "pending" {
        let hurry = polled.is_some_and(|t| now - t < interval - EARLY_MS);
        let interval = if hurry { (interval + 5_000).min(60_000) } else { interval };
        c.execute("UPDATE device_requests SET polled_at = ?1, interval_ms = ?2 WHERE device_code = ?3", (now, interval, &code))?;
        return Ok(if hurry { Redeemed::SlowDown } else { Redeemed::Pending });
    }
    c.execute("DELETE FROM device_requests WHERE device_code = ?1", [&code])?;
    if status != "allowed" {
        return Ok(Redeemed::Denied);
    }
    let person = c
        .query_row(&format!("SELECT {PERSON} FROM people p WHERE p.id = ?1 AND p.deleted_at IS NULL"), [person], Person::read)
        .optional()?;
    let Some(person) = person else { return Ok(Redeemed::Denied) };
    // The same device signing in again keeps its place: the old token ends, and what hangs on the device goes on.
    let known: Option<String> = match &key {
        Some(key) => c.query_row("SELECT id FROM devices WHERE person_id = ?1 AND public_key = ?2", (&person.id, key), |r| r.get(0)).optional()?,
        None => None,
    };
    let (device, token) = (known.unwrap_or_else(|| id("dev_")), token("mgs_"));
    c.execute(
        "INSERT INTO devices (id, person_id, name, kind, token_hash, public_key, created_at, last_seen_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?7)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, kind = excluded.kind, token_hash = excluded.token_hash, last_seen_at = excluded.last_seen_at",
        (&device, &person.id, name, kind, (!lore).then(|| hash(&token)), key, now),
    )?;
    Ok(Redeemed::Granted { person, device, token })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Start {
    name: String,
    kind: Kind,
    public_key: Option<String>,
}

pub async fn start(State(state): State<AppState>, Near(near): Near, from: ClientIp, Input(body): Input<Start>) -> ApiResult<Started> {
    state.auth.take_from("device", near, DEVICE_START)?;
    if body.kind == Kind::Lore {
        return Err(ApiError::invalid("Lore signs in with lore login."));
    }
    let name = body.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 64 || !printable(&name) {
        return Err(ApiError::invalid("A device's name has 1 to 64 characters."));
    }
    let key = valid_key(body.public_key.as_deref().unwrap_or_default())?;
    Ok(Json(new_request(&state, body.kind, name, Some(key), from.0).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Poll {
    device_code: String,
}

pub async fn poll(State(state): State<AppState>, Input(body): Input<Poll>) -> ApiResult<Value> {
    let answer = write(&state.db, move |tx| {
        Ok(match redeem(tx, &body.device_code, false)? {
            Redeemed::Pending | Redeemed::SlowDown => json!({ "status": "pending" }),
            Redeemed::Denied => json!({ "status": "denied" }),
            Redeemed::Expired => json!({ "status": "expired" }),
            Redeemed::Granted { person, device, token } => {
                json!({ "status": "ok", "token": token, "me": profile(tx, &person.id)?, "deviceId": device })
            }
        })
    })
    .await?;
    Ok(Json(answer))
}

/// What waits with the code someone typed. Wrong ones count, for the person and for where they are.
async fn waiting(state: &AppState, caller: &Caller, from: IpAddr, typed: &str) -> Result<Value, ApiError> {
    caller.in_dashboard()?;
    state.auth.take("code", &caller.person.id, USER_CODE)?;
    state.auth.take_from("code", from, USER_CODE)?;
    let code = read_code(typed);
    let found = state
        .db
        .run(move |c| {
            c.query_row(
                "SELECT kind, name, created_at, address FROM device_requests WHERE user_code = ?1 AND status = 'pending' AND expires_at > ?2",
                (&code, now_ms()),
                |r| Ok(json!({ "userCode": code, "kind": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "createdAt": r.get::<_, i64>(2)?, "address": r.get::<_, String>(3)? })),
            )
            .optional()
            .map_err(|e| e.to_string())
        })
        .await
        .map_err(broken)?
        .ok_or_else(no_request)?;
    state.auth.give_back("code", &caller.person.id);
    state.auth.give_back_from("code", from);
    Ok(found)
}

pub async fn look(State(state): State<AppState>, caller: Caller, Near(from): Near, Path(typed): Path<String>) -> ApiResult<Value> {
    waiting(&state, &caller, from, &typed).await.map(Json)
}

#[derive(Deserialize)]
pub struct Answer {
    allow: bool,
}

pub async fn answer(
    State(state): State<AppState>,
    caller: Caller,
    Near(from): Near,
    Path(typed): Path<String>,
    Input(body): Input<Answer>,
) -> ApiResult<Value> {
    waiting(&state, &caller, from, &typed).await?;
    let code = read_code(&typed);
    write(&state.db, move |tx| {
        // A device let in by a sign-in that has just ended would outlive it.
        still(tx, &caller)?;
        let (status, person) = if body.allow { ("allowed", Some(caller.person.id)) } else { ("denied", None) };
        let changed = tx.execute(
            "UPDATE device_requests SET status = ?1, person_id = ?2 WHERE user_code = ?3 AND status = 'pending' AND expires_at > ?4",
            (status, person, code, now_ms()),
        )?;
        if changed == 0 {
            return Err(no_request().into());
        }
        Ok(())
    })
    .await?;
    Ok(Json(json!({ "ok": true })))
}

// --- the list

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    id: String,
    name: String,
    kind: String,
    person: Person,
    created_at: i64,
    last_seen_at: Option<i64>,
}

#[derive(Deserialize)]
pub struct Which {
    all: Option<String>,
}

pub async fn list(State(state): State<AppState>, caller: Caller, Query(which): Query<Which>) -> ApiResult<Vec<Device>> {
    let all = which.all.as_deref() == Some("1");
    if all && !caller.person.role.is_admin() {
        return Err(ApiError::forbidden());
    }
    let read = move |c: &mut Connection| {
        let sql = format!(
            "SELECT {PERSON}, d.id, d.name, d.kind, d.created_at, d.last_seen_at FROM devices d JOIN people p ON p.id = d.person_id
             WHERE ?1 OR p.id = ?2 ORDER BY d.last_seen_at DESC, d.id"
        );
        let mut rows = c.prepare(&sql)?;
        let rows = rows.query_map((all, caller.person.id), |r| {
            Ok(Device { person: Person::read(r)?, id: r.get(4)?, name: r.get(5)?, kind: r.get(6)?, created_at: r.get(7)?, last_seen_at: r.get(8)? })
        })?;
        rows.collect::<rusqlite::Result<Vec<_>>>()
    };
    Ok(Json(state.db.run(move |c| read(c).map_err(|e| e.to_string())).await.map_err(broken)?))
}

/// Sign a device out. A device may do so with itself; everything else is the dashboard's.
pub async fn remove(State(state): State<AppState>, caller: Caller, Path(device): Path<String>) -> ApiResult<Value> {
    if caller.device.as_deref() != Some(&device) {
        caller.in_dashboard()?;
    }
    let who = device.clone();
    let key = write(&state.db, move |tx| {
        let caller = still(tx, &caller)?;
        let owner: Option<String> = tx.query_row("SELECT person_id FROM devices WHERE id = ?1", [&who], |r| r.get(0)).optional()?;
        // Someone else's looks to a member like one that isn't there.
        if !owner.is_some_and(|o| o == caller.person.id || caller.person.role.is_admin()) {
            return Err(ApiError::new(StatusCode::NOT_FOUND, "not_found", "There is no such device any more.").into());
        }
        end_device(tx, &who)
    })
    .await?;
    ended(&state);
    let planner = crate::planner::revoke_device(&state, &device).await;
    let unreachable = forget_keys(&state, key.into_iter().collect()).await;
    planner.map_err(broken)?;
    Ok(Json(json!({ "ok": true, "unreachable": unreachable })))
}

/// Take a device's row away, and with it its token and Lore refresh tokens. Answers its SSH key if that has to go too.
pub(crate) fn end_device(c: &Connection, device: &str) -> Result<Option<String>, Refused> {
    let key: Option<String> = c.query_row("SELECT public_key FROM devices WHERE id = ?1", [device], |r| r.get(0)).optional()?.flatten();
    c.execute("DELETE FROM devices WHERE id = ?1", [device])?;
    Ok(match key {
        Some(key) if !admin_has_key(c, &key, "")? => Some(key),
        _ => None,
    })
}

/// Whether some admin's device, other than those of `except`, signs in to machines with this key. A member's never does, so
/// a member can't keep someone's key alive by claiming it.
fn admin_has_key(c: &Connection, key: &str, except: &str) -> rusqlite::Result<bool> {
    let sql = "SELECT EXISTS (SELECT 1 FROM devices d JOIN people p ON p.id = d.person_id
               WHERE d.public_key = ?1 AND p.id <> ?2 AND p.role <> 'member' AND p.deleted_at IS NULL)";
    c.query_row(sql, (key, except), |r| r.get(0))
}

/// The SSH keys of a person's devices that no other admin's device uses.
pub(super) fn keys_nobody_else_has(c: &Connection, person: &str) -> Result<Vec<String>, Refused> {
    let mut all = c.prepare("SELECT DISTINCT public_key FROM devices WHERE person_id = ?1 AND public_key IS NOT NULL")?;
    let keys = all.query_map([person], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?;
    let mut only = Vec::new();
    for key in keys {
        if !admin_has_key(c, &key, person)? {
            only.push(key);
        }
    }
    Ok(only)
}

/// Take keys off every machine; answers the names of those it could not reach.
pub(super) async fn forget_keys(state: &AppState, keys: Vec<String>) -> Vec<String> {
    let mut missed: Vec<String> = Vec::new();
    for key in keys {
        missed.extend(crate::envs::forget_device(state, &key).await);
    }
    missed.sort();
    missed.dedup();
    missed
}

/// A device's public key, for putting it on a machine.
pub async fn device_key(state: &AppState, device: &str) -> Result<Option<String>, String> {
    let device = device.to_string();
    state
        .db
        .run(move |c| {
            let key = c.query_row("SELECT public_key FROM devices WHERE id = ?1", [device], |r| r.get(0)).optional();
            key.map(Option::flatten).map_err(|e| e.to_string())
        })
        .await
}
