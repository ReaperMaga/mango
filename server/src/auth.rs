//! Who is asking. Handlers take a [`Caller`] (anyone signed in) or an [`Admin`] as an argument; there is no other way
//! to reach a person, so a handler without one is public.
//!
//! A browser signs in with a cookie, a device with a bearer token. Of both the database holds only the SHA-256.
//! What decides who gets in later (people, invites, other devices, passwords) is for the dashboard's cookie alone: a stolen
//! device's token must not be able to make a sign-in that outlives it. Who is in an environment is its owner's to say (`envs`).

mod devices;
mod limits;
mod people;
mod secrets;
#[cfg(test)]
pub(crate) mod tests;

use std::net::{IpAddr, Ipv6Addr};
use std::time::Duration;

use axum::extract::{FromRequest, FromRequestParts, OptionalFromRequestParts, Request};
use axum::http::request::Parts;
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::routing::{delete, get, patch, post};
use axum::Json;
use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};

use crate::api::ApiError;
use crate::db::Db;
pub(crate) use crate::http::ClientIp;
use crate::state::AppState;

pub use devices::device_key;
pub(crate) use devices::{end_device, new_request, redeem, Kind, Redeemed};
pub(crate) use limits::{DEVICE_START, INVITE};
pub use limits::Auth;
pub use people::{rename, reset_password, setup_code};
pub(crate) use people::{accept_invite, add_person, add_session, after_end, end_sign_ins, find_invite, is_free, profile, signed_in, valid_handle, valid_name, NewPerson};
pub(crate) use secrets::{hash, id, now_ms, token};

pub const SCHEMA: crate::db::Schema = crate::db::Schema { module: "auth", steps: &["
-- A deleted person's row stays: their handle is never given out again, and old boards still name them.
CREATE TABLE people (
  id TEXT PRIMARY KEY, handle TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL, password TEXT,
  via TEXT NOT NULL, github_id INTEGER UNIQUE, github_login TEXT,
  created_at INTEGER NOT NULL, last_seen_at INTEGER, deleted_at INTEGER);
CREATE UNIQUE INDEX people_one_owner ON people (role) WHERE role = 'owner';
CREATE TABLE sessions (
  hash TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES people (id), created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL);
-- token_hash is empty for a `lore login`: it holds refresh tokens (oidc) and never calls the API.
CREATE TABLE devices (
  id TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES people (id), name TEXT NOT NULL, kind TEXT NOT NULL,
  token_hash TEXT UNIQUE, public_key TEXT, created_at INTEGER NOT NULL, last_seen_at INTEGER);
CREATE TABLE device_requests (
  device_code TEXT PRIMARY KEY, user_code TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, name TEXT NOT NULL, public_key TEXT,
  address TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, interval_ms INTEGER NOT NULL, polled_at INTEGER,
  status TEXT NOT NULL DEFAULT 'pending', person_id TEXT REFERENCES people (id));
CREATE TABLE invites (
  id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, label TEXT NOT NULL, role TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES people (id), created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE setup (id INTEGER PRIMARY KEY CHECK (id = 1), code TEXT NOT NULL);
"] };

/// A session ends after this long without use.
const IDLE: Duration = Duration::from_secs(30 * 24 * 60 * 60);
/// How exact `lastSeenAt` is: not every request writes to the disk.
const SEEN_EVERY_MS: i64 = 60_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    /// Made at first setup. Everything an admin may, and can't be removed.
    Owner,
    /// Brings environments to this server; Lore, the Planner, people.
    Admin,
    /// Lore, the Planner, and the environments someone let them in to.
    Member,
}

impl Role {
    pub fn is_admin(self) -> bool {
        self != Role::Member
    }
    fn as_str(self) -> &'static str {
        match self {
            Role::Owner => "owner",
            Role::Admin => "admin",
            Role::Member => "member",
        }
    }
    /// Anything unknown gets the least.
    fn read(s: &str) -> Self {
        match s {
            "owner" => Role::Owner,
            "admin" => Role::Admin,
            _ => Role::Member,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Person {
    /// `per_` and 12 hex characters. Permanent: Planner documents hold it.
    pub id: String,
    /// `a-z 0-9 . _ -`, permanent once made: Lore writes it on every revision.
    pub handle: String,
    /// What people see; may change.
    pub name: String,
    pub role: Role,
}

/// The columns [`Person::read`] expects, in its order, from `people p`.
pub(crate) const PERSON: &str = "p.id, p.handle, p.name, p.role";

impl Person {
    pub(crate) fn read(row: &rusqlite::Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self { id: row.get(0)?, handle: row.get(1)?, name: row.get(2)?, role: Role::read(&row.get::<_, String>(3)?) })
    }
}

#[derive(Debug, Clone)]
pub struct Caller {
    pub person: Person,
    /// The signed-in device a bearer token belongs to; none for the dashboard's cookie session.
    pub device: Option<String>,
    /// Names this very sign-in (a cookie session or a device's token), never the secret itself. Terminals belong to it.
    pub session: String,
}

impl Caller {
    /// For what must not be done with a device's token (see the module's note).
    pub(crate) fn in_dashboard(&self) -> Result<(), ApiError> {
        match self.device {
            None => Ok(()),
            Some(_) => Err(ApiError::new(StatusCode::FORBIDDEN, "dashboard_only", "Do this in the dashboard, signed in with your password.")),
        }
    }
}

pub struct Admin(pub Caller);

/// Whether the sign-in still stands: not signed out, expired or revoked, and still an admin when it was one. Long-lived
/// connections (`/api/events`) ask every few seconds, and at once when [`AppState::ended`] says so.
pub async fn is_alive(state: &AppState, caller: &Caller) -> bool {
    let (session, device) = (caller.session.clone(), caller.device.is_some());
    match find(state, session, device).await {
        Ok(Some(now)) => now.person.id == caller.person.id && (now.person.role.is_admin() || !caller.person.role.is_admin()),
        _ => false,
    }
}

/// The caller as they are now, asked again inside the transaction that acts for them: a sign-in may have ended, or an admin
/// become a member, since the request was let in. Without it an admin on their way out could leave something behind.
pub(crate) fn still(c: &Connection, caller: &Caller) -> Result<Caller, Refused> {
    let now = lookup(c, &caller.session, caller.device.is_some())?;
    now.filter(|n| n.person.id == caller.person.id).ok_or_else(|| ApiError::unauthorized().into())
}

/// [`still`], and still an admin.
pub(crate) fn still_admin(c: &Connection, caller: &Caller) -> Result<Caller, Refused> {
    let now = still(c, caller)?;
    if now.person.role.is_admin() {
        Ok(now)
    } else {
        Err(ApiError::forbidden().into())
    }
}

/// The caller a secret's hash belongs to. For someone an organisation let in, GitHub is asked once a day whether it still would.
async fn find(state: &AppState, hash: String, device: bool) -> Result<Option<Caller>, ApiError> {
    let found = state.db.run(move |c| lookup(c, &hash, device).map_err(|e| e.to_string())).await.map_err(broken)?;
    match found {
        Some(caller) if !crate::github::still_in(state, &caller.person.id).await? => Ok(None),
        found => Ok(found),
    }
}

/// The caller a secret's hash belongs to, and a note that they were here.
fn lookup(c: &Connection, hash: &str, device: bool) -> rusqlite::Result<Option<Caller>> {
    let now = now_ms();
    let sql = if device {
        format!("SELECT {PERSON}, d.id, d.last_seen_at FROM devices d JOIN people p ON p.id = d.person_id WHERE d.token_hash = ?1 AND p.deleted_at IS NULL")
    } else {
        format!(
            "SELECT {PERSON}, NULL, s.last_seen_at FROM sessions s JOIN people p ON p.id = s.person_id
             WHERE s.hash = ?1 AND p.deleted_at IS NULL AND s.last_seen_at > {}",
            now - IDLE.as_millis() as i64
        )
    };
    let found = c
        .query_row(&sql, [hash], |r| {
            Ok((Caller { person: Person::read(r)?, device: r.get(4)?, session: hash.to_string() }, r.get::<_, Option<i64>>(5)?))
        })
        .optional()?;
    let Some((caller, seen)) = found else { return Ok(None) };
    if seen.is_none_or(|t| now - t >= SEEN_EVERY_MS) {
        let table = if device { "UPDATE devices SET last_seen_at = ?1 WHERE token_hash = ?2" } else { "UPDATE sessions SET last_seen_at = ?1 WHERE hash = ?2" };
        c.execute(table, (now, hash))?;
        c.execute("UPDATE people SET last_seen_at = ?1 WHERE id = ?2", (now, &caller.person.id))?;
    }
    Ok(Some(caller))
}

impl FromRequestParts<AppState> for Caller {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        // A request that brings a token is that token's, and never falls back to a cookie beside it.
        let (secret, device) = match parts.headers.get(header::AUTHORIZATION) {
            Some(value) => {
                let value = value.to_str().unwrap_or_default();
                let (scheme, rest) = value.split_once(' ').unwrap_or_default();
                if !scheme.eq_ignore_ascii_case("bearer") {
                    return Err(ApiError::unauthorized());
                }
                (rest.trim().to_string(), true)
            }
            None => {
                let secret = cookie(&parts.headers, state).ok_or_else(ApiError::unauthorized)?;
                let reads = matches!(parts.method, Method::GET | Method::HEAD) && !parts.headers.contains_key(header::UPGRADE);
                if !reads {
                    same_origin(&parts.headers, state)?;
                }
                (secret, false)
            }
        };
        let hash = hash(&secret);
        find(state, hash, device).await?.ok_or_else(ApiError::unauthorized)
    }
}

/// `Option<Caller>`: nobody signed in is an answer too. A refused origin stays a refusal.
impl OptionalFromRequestParts<AppState> for Caller {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Option<Self>, ApiError> {
        match <Self as FromRequestParts<AppState>>::from_request_parts(parts, state).await {
            Ok(caller) => Ok(Some(caller)),
            Err(e) if e.status == StatusCode::UNAUTHORIZED => Ok(None),
            Err(e) => Err(e),
        }
    }
}

impl FromRequestParts<AppState> for Admin {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        let caller = <Caller as FromRequestParts<AppState>>::from_request_parts(parts, state).await?;
        if caller.person.role.is_admin() {
            Ok(Self(caller))
        } else {
            Err(ApiError::forbidden())
        }
    }
}

/// `__Host-` makes browsers refuse the cookie from a subdomain or without HTTPS.
fn cookie_name(state: &AppState) -> &'static str {
    if state.config.is_https() {
        "__Host-mango_session"
    } else {
        "mango_session"
    }
}

fn cookie(headers: &HeaderMap, state: &AppState) -> Option<String> {
    named_cookie(headers, cookie_name(state))
}

pub(crate) fn named_cookie(headers: &HeaderMap, name: &str) -> Option<String> {
    headers.get_all(header::COOKIE).iter().filter_map(|v| v.to_str().ok()).flat_map(|v| v.split(';')).find_map(|pair| {
        let (key, value) = pair.trim().split_once('=')?;
        (key == name && !value.is_empty()).then(|| value.to_string())
    })
}

/// The `Set-Cookie` that signs a browser in, or out with an empty secret. The server decides when a session ends, so the
/// cookie itself may live as long as browsers let it.
pub(crate) fn session_cookie(state: &AppState, secret: &str) -> String {
    let secure = if state.config.is_https() { "; Secure" } else { "" };
    let age = if secret.is_empty() { 0 } else { 400 * 24 * 60 * 60 };
    format!("{}={secret}; Path=/; Max-Age={age}; HttpOnly; SameSite=Strict{secure}", cookie_name(state))
}

fn set_cookie(state: &AppState, secret: &str) -> HeaderMap {
    let mut headers = HeaderMap::new();
    if let Ok(value) = HeaderValue::from_str(&session_cookie(state, secret)) {
        headers.insert(header::SET_COOKIE, value);
    }
    headers
}

/// Refuse a request another site's page made with this browser's cookie.
fn same_origin(headers: &HeaderMap, state: &AppState) -> Result<(), ApiError> {
    if crate::http::same_origin(headers, &state.config.public_url) {
        return Ok(());
    }
    Err(ApiError::new(
        StatusCode::FORBIDDEN,
        "origin",
        format!("Open the dashboard at {}: other addresses can't sign in or change anything.", state.config.public_url),
    ))
}

/// For the public endpoints that sign a browser in: only from the dashboard's own page.
pub(crate) struct OwnPage;

impl FromRequestParts<AppState> for OwnPage {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        same_origin(&parts.headers, state).map(|()| Self)
    }
}

/// Where a request came from, as rate limits count it: an IPv4 address, or an IPv6 network (/64), of which one computer
/// has as many addresses as it likes.
pub(crate) struct Near(pub IpAddr);

impl FromRequestParts<AppState> for Near {
    type Rejection = std::convert::Infallible;
    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        ClientIp::from_request_parts(parts, state).await.map(|ip| Self(network(ip.0)))
    }
}

fn network(ip: IpAddr) -> IpAddr {
    match ip.to_canonical() {
        IpAddr::V6(v6) => {
            let s = v6.segments();
            IpAddr::V6(Ipv6Addr::new(s[0], s[1], s[2], s[3], 0, 0, 0, 0))
        }
        v4 => v4,
    }
}

/// A JSON body, refused in the API's own words.
pub(crate) struct Input<T>(pub T);

impl<T: serde::de::DeserializeOwned> FromRequest<AppState> for Input<T> {
    type Rejection = ApiError;
    async fn from_request(req: Request, state: &AppState) -> Result<Self, ApiError> {
        match Json::<T>::from_request(req, state).await {
            Ok(Json(value)) => Ok(Self(value)),
            Err(e) => Err(ApiError::new(e.status(), "invalid", e.body_text())),
        }
    }
}

/// Something that is the server's own trouble: its log has it, the caller doesn't.
fn broken(e: impl std::fmt::Display) -> ApiError {
    eprintln!("auth: {e}");
    ApiError::internal()
}

/// Why a [`write`] was given up; nothing of it is kept then.
pub(crate) enum Refused {
    Api(ApiError),
    Db(rusqlite::Error),
}
impl From<ApiError> for Refused {
    fn from(e: ApiError) -> Self {
        Self::Api(e)
    }
}
impl From<rusqlite::Error> for Refused {
    fn from(e: rusqlite::Error) -> Self {
        Self::Db(e)
    }
}

/// Run `f` as one transaction: all of it, or nothing.
pub(crate) async fn write<T, F>(db: &Db, f: F) -> Result<T, ApiError>
where
    T: Send + 'static,
    F: FnOnce(&Transaction<'_>) -> Result<T, Refused> + Send + 'static,
{
    db.run(move |c| Ok(write_on(c, f))).await.map_err(broken)?
}

fn write_on<T>(c: &mut Connection, f: impl FnOnce(&Transaction<'_>) -> Result<T, Refused>) -> Result<T, ApiError> {
    let run = |c: &mut Connection| {
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let value = f(&tx)?;
        tx.commit()?;
        Ok(value)
    };
    run(c).map_err(|e| match e {
        Refused::Api(e) => e,
        Refused::Db(e) => broken(e),
    })
}

/// Tell long-lived connections to look whether their sign-in still stands.
fn ended(state: &AppState) {
    state.ended.send_modify(|n| *n += 1);
}

pub fn router() -> axum::Router<AppState> {
    axum::Router::new()
        .route("/api/state", get(people::state))
        .route("/api/setup", post(people::setup))
        .route("/api/login", post(people::login))
        .route("/api/logout", post(people::logout))
        .route("/api/me", patch(people::patch_me))
        .route("/api/people", get(people::list))
        .route("/api/people/{id}", patch(people::set_role).delete(people::remove))
        .route("/api/invites", get(people::invites).post(people::invite))
        .route("/api/invites/{id}", delete(people::uninvite))
        .route("/api/invites/look", post(people::look))
        .route("/api/invites/accept", post(people::accept))
        .route("/api/devices", get(devices::list))
        .route("/api/devices/{id}", delete(devices::remove))
        .route("/api/device/start", post(devices::start))
        .route("/api/device/poll", post(devices::poll))
        .route("/api/device/requests/{code}", get(devices::look).post(devices::answer))
}
