//! The OpenID Connect issuer at `<publicUrl>/oidc` that Lore signs in with: the CLI through the device flow (RFC 8628), the
//! server by checking tokens against the published keys. It offers what Lore uses and nothing else: one public client, no ID
//! tokens, no authorization code.
//!
//! Every `lore login` is a device of its own (`auth::devices`) with refresh tokens of its own, so no login ends another. A
//! refresh token works once. A spent one that comes back later than [`GRACE_MS`] was copied, and ends that one login.

mod keys;
#[cfg(test)]
mod tests;

use axum::extract::rejection::FormRejection;
use axum::extract::{DefaultBodyLimit, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Form, Json};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{json, Value};

use crate::auth::{self, hash, now_ms, token, write, ClientIp, Kind, Near, Person, Redeemed, Refused, PERSON};
use crate::state::AppState;

pub use keys::rotate;

pub const SCHEMA: crate::db::Schema = crate::db::Schema { module: "oidc", steps: &["
CREATE TABLE refresh_tokens (
  hash TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES devices (id) ON DELETE CASCADE, created_at INTEGER NOT NULL, spent_at INTEGER);
CREATE INDEX refresh_tokens_device ON refresh_tokens (device_id);
"] };

pub const CLIENT_ID: &str = "lore-cli";
const DEVICE_GRANT: &str = "urn:ietf:params:oauth:grant-type:device_code";
/// A login that is not used for this long ends.
const IDLE_MS: i64 = 90 * 24 * 60 * 60 * 1000;
/// How long a spent refresh token still gets a new one, for an answer that was lost on the way.
const GRACE_MS: i64 = 60 * 1000;

pub fn issuer(state: &AppState) -> String {
    format!("{}/oidc", state.config.public_url)
}

/// The CLI sends a token only to the host its audience names.
pub fn audience(state: &AppState) -> String {
    format!("https://{}", state.config.host())
}

/// Seconds. Shorter only where a debug build is told so, to watch logins renew themselves.
fn access_lives() -> i64 {
    let short = cfg!(debug_assertions).then(|| std::env::var("MANGO_TEST_ACCESS_SECONDS").ok()).flatten();
    short.and_then(|s| s.parse().ok()).unwrap_or(60 * 60)
}

// --- what is published

async fn discovery(State(state): State<AppState>) -> Response {
    let iss = issuer(&state);
    Json(json!({
        "issuer": iss,
        "jwks_uri": format!("{iss}/jwks"),
        "device_authorization_endpoint": format!("{iss}/device_authorization"),
        "token_endpoint": format!("{iss}/token"),
        "revocation_endpoint": format!("{iss}/revoke"),
        "grant_types_supported": [DEVICE_GRANT, "refresh_token"],
        "token_endpoint_auth_methods_supported": ["none"],
        "revocation_endpoint_auth_methods_supported": ["none"],
        "response_types_supported": [],
        "subject_types_supported": ["public"],
        "id_token_signing_alg_values_supported": ["ES256"],
    }))
    .into_response()
}

async fn jwks(State(state): State<AppState>) -> Response {
    match keys::published(&state.config.data_dir) {
        Ok(set) => Json(set).into_response(),
        Err(e) => broken(e),
    }
}

// --- errors, as RFC 6749 has them

fn refuse(status: StatusCode, error: &str, description: &str) -> Response {
    (status, no_store(), Json(json!({ "error": error, "error_description": description }))).into_response()
}

fn bad(error: &str, description: &str) -> Response {
    refuse(StatusCode::BAD_REQUEST, error, description)
}

fn broken(e: impl std::fmt::Display) -> Response {
    eprintln!("oidc: {e}");
    refuse(StatusCode::INTERNAL_SERVER_ERROR, "server_error", "Something went wrong on Mango Cloud. Its log says more.")
}

fn no_store() -> [(header::HeaderName, &'static str); 2] {
    [(header::CACHE_CONTROL, "no-store"), (header::PRAGMA, "no-cache")]
}

type Fields = Result<Form<Vec<(String, String)>>, FormRejection>;

/// A request's fields. A repeated one is refused (RFC 6749, 3.2), as is any client but ours.
struct Request(Vec<(String, String)>);

impl Request {
    #[allow(clippy::result_large_err)]
    fn read(fields: Fields) -> Result<Self, Response> {
        let Ok(Form(fields)) = fields else { return Err(bad("invalid_request", "Send the fields as a form.")) };
        let mut names: Vec<&str> = fields.iter().map(|f| f.0.as_str()).collect();
        names.sort_unstable();
        if names.windows(2).any(|w| w[0] == w[1]) {
            return Err(bad("invalid_request", "A field is there twice."));
        }
        let this = Self(fields);
        if this.get("client_id") != CLIENT_ID {
            return Err(refuse(StatusCode::UNAUTHORIZED, "invalid_client", "This server signs in the Lore CLI only."));
        }
        Ok(this)
    }

    /// A missing field reads as an empty one, which is never right.
    fn get(&self, name: &str) -> &str {
        self.0.iter().find(|f| f.0 == name).map_or("", |f| f.1.as_str())
    }
}

// --- signing in

async fn device_authorization(State(state): State<AppState>, Near(near): Near, ip: ClientIp, fields: Fields) -> Response {
    if let Err(refused) = Request::read(fields) {
        return refused;
    }
    if let Err(e) = state.auth.take_from("device", near, auth::DEVICE_START) {
        return refuse(e.status, "temporarily_unavailable", &e.message);
    }
    // All that is known of it. Whoever allows it sees where it asks from.
    let name = format!("Lore CLI at {}", ip.0.to_canonical());
    match auth::new_request(&state, Kind::Lore, name, None, ip.0).await {
        Ok(started) => {
            let body = json!({
                "device_code": started.device_code,
                "user_code": started.user_code,
                "verification_uri": format!("{}/device", state.config.public_url),
                "verification_uri_complete": started.verification_url,
                "expires_in": started.expires_in,
                "interval": started.interval,
            });
            (no_store(), Json(body)).into_response()
        }
        Err(e) if e.status.is_client_error() => refuse(e.status, "temporarily_unavailable", &e.message),
        Err(e) => broken(e.message),
    }
}

async fn token_endpoint(State(state): State<AppState>, fields: Fields) -> Response {
    let request = match Request::read(fields) {
        Ok(r) => r,
        Err(refused) => return refused,
    };
    match request.get("grant_type") {
        DEVICE_GRANT => device_grant(&state, request.get("device_code")).await,
        "refresh_token" => refresh_grant(&state, request.get("refresh_token")).await,
        "" => bad("invalid_request", "grant_type is missing."),
        _ => bad("unsupported_grant_type", "This server knows the device code and refresh token grants."),
    }
}

async fn device_grant(state: &AppState, device_code: &str) -> Response {
    // Looked at first: a login must not be used up and then have nothing to sign with.
    let signer = match keys::signer(&state.config.data_dir) {
        Ok(s) => s,
        Err(e) => return broken(e),
    };
    let code = device_code.to_string();
    let (refresh, kept) = {
        let refresh = token("mgr_");
        (refresh.clone(), refresh)
    };
    let answer = write(&state.db, move |tx| {
        let answer = auth::redeem(tx, &code, true)?;
        if let Redeemed::Granted { device, .. } = &answer {
            add_refresh(tx, device, &kept)?;
        }
        Ok(answer)
    })
    .await;
    match answer {
        Ok(Redeemed::Granted { person, .. }) => grant(state, &signer, &person, &refresh),
        Ok(Redeemed::Pending) => bad("authorization_pending", "Nobody has allowed this yet."),
        Ok(Redeemed::SlowDown) => bad("slow_down", "Ask less often."),
        Ok(Redeemed::Denied) => bad("access_denied", "This sign-in was refused."),
        Ok(Redeemed::Expired) => bad("expired_token", "This sign-in has run out. Start again."),
        Err(e) => broken(e.message),
    }
}

fn add_refresh(c: &Connection, device: &str, token: &str) -> rusqlite::Result<()> {
    c.execute("INSERT INTO refresh_tokens (hash, device_id, created_at) VALUES (?1, ?2, ?3)", (hash(token), device, now_ms()))?;
    Ok(())
}

/// The login a refresh token belongs to.
struct Login {
    person: Person,
    device: String,
    created_at: i64,
    spent_at: Option<i64>,
}

fn find(c: &Connection, token: &str) -> rusqlite::Result<Option<Login>> {
    let sql = format!(
        "SELECT {PERSON}, d.id, t.created_at, t.spent_at FROM refresh_tokens t
         JOIN devices d ON d.id = t.device_id JOIN people p ON p.id = d.person_id WHERE t.hash = ?1 AND p.deleted_at IS NULL"
    );
    c.query_row(&sql, [hash(token)], |r| Ok(Login { person: Person::read(r)?, device: r.get(4)?, created_at: r.get(5)?, spent_at: r.get(6)? }))
        .optional()
}

/// Use a refresh token up for `new`. `None`: it opens nothing (any more).
fn rotate_refresh(c: &Connection, old: &str, new: &str) -> Result<Option<Person>, Refused> {
    let now = now_ms();
    let Some(login) = find(c, old)? else { return Ok(None) };
    let copied = login.spent_at.is_some_and(|t| now - t > GRACE_MS);
    if copied || now - login.created_at > IDLE_MS {
        if copied {
            eprintln!("oidc: a refresh token of {}'s login {} was used twice; that login has ended", login.person.handle, login.device);
        }
        auth::end_device(c, &login.device)?;
        return Ok(None);
    }
    if login.spent_at.is_none() {
        // Its siblings too, which a lost answer may have left: from now on only the new one counts.
        c.execute("UPDATE refresh_tokens SET spent_at = ?1 WHERE device_id = ?2 AND spent_at IS NULL", (now, &login.device))?;
    }
    c.execute("DELETE FROM refresh_tokens WHERE device_id = ?1 AND spent_at < ?2", (&login.device, now - IDLE_MS))?;
    add_refresh(c, &login.device, new)?;
    c.execute("UPDATE devices SET last_seen_at = ?1 WHERE id = ?2", (now, &login.device))?;
    c.execute("UPDATE people SET last_seen_at = ?1 WHERE id = ?2", (now, &login.person.id))?;
    Ok(Some(login.person))
}

async fn refresh_grant(state: &AppState, old: &str) -> Response {
    let signer = match keys::signer(&state.config.data_dir) {
        Ok(s) => s,
        Err(e) => return broken(e),
    };
    let ended = || bad("invalid_grant", "This login has ended. Sign in again with lore login.");
    let secret = old.to_string();
    let who = match state.db.run(move |c| find(c, &secret).map_err(|e| e.to_string())).await {
        Ok(Some(login)) => login.person.id,
        Ok(None) => return ended(),
        Err(e) => return broken(e),
    };
    // Someone a GitHub organisation let in may have left it.
    match crate::github::still_in(state, &who).await {
        Ok(true) => {}
        Ok(false) => return ended(),
        Err(e) => return broken(e.message),
    }
    let (old, new) = (old.to_string(), token("mgr_"));
    let next = new.clone();
    match write(&state.db, move |tx| rotate_refresh(tx, &old, &next)).await {
        Ok(Some(person)) => grant(state, &signer, &person, &new),
        Ok(None) => ended(),
        Err(e) => broken(e.message),
    }
}

/// What an access token says: who it is, for `lives` seconds, and what they may do in Lore beyond reading and writing, which
/// everyone here may.
fn claims(state: &AppState, person: &Person, lives: i64, more: &[&str]) -> Value {
    let now = now_ms() / 1000;
    json!({
        "iss": issuer(state), "aud": [audience(state)], "sub": person.id, "client_id": CLIENT_ID, "jti": token(""),
        "iat": now, "exp": now + lives,
        "identity": person.handle, "name": person.name, "lore": more,
    })
}

/// A token for this server itself to read Lore's repositories with, as `person` (`lore::browse`): a minute, and none of Lore's
/// further rights even for an admin. It is never answered or logged.
pub fn reading_token(state: &AppState, person: &Person) -> Result<String, String> {
    keys::signer(&state.config.data_dir)?.sign(&claims(state, person, 60, &[]))
}

fn grant(state: &AppState, signer: &keys::Signer, person: &Person, refresh: &str) -> Response {
    let lives = access_lives();
    let more: &[&str] = if person.role.is_admin() { &["admin", "push-protected", "obliterate"] } else { &[] };
    let claims = claims(state, person, lives, more);
    match signer.sign(&claims) {
        Ok(access) => {
            let body = json!({
                "access_token": access, "token_type": "Bearer", "expires_in": lives,
                "refresh_token": refresh, "refresh_token_expires_in": IDLE_MS / 1000,
            });
            (no_store(), Json(body)).into_response()
        }
        Err(e) => broken(e),
    }
}

/// `lore logout`. Whatever the token, the answer is the same (RFC 7009).
async fn revoke(State(state): State<AppState>, fields: Fields) -> Response {
    let request = match Request::read(fields) {
        Ok(r) => r,
        Err(refused) => return refused,
    };
    let secret = request.get("token").to_string();
    let done = write(&state.db, move |tx| {
        if let Some(login) = find(tx, &secret)? {
            auth::end_device(tx, &login.device)?;
        }
        Ok(())
    })
    .await;
    match done {
        Ok(()) => (no_store(), Json(json!({}))).into_response(),
        Err(e) => broken(e.message),
    }
}

pub fn router() -> axum::Router<AppState> {
    axum::Router::new()
        .route("/oidc/.well-known/openid-configuration", get(discovery))
        .route("/oidc/jwks", get(jwks))
        .route("/oidc/device_authorization", post(device_authorization))
        .route("/oidc/token", post(token_endpoint))
        .route("/oidc/revoke", post(revoke))
        .layer(DefaultBodyLimit::max(16 * 1024))
}
