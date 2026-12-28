//! The Asset Browser's collections: files a team shares, in folders, under `/api/assets`. docs/development/mango-cloud.md has the contract.
//!
//! The database holds everything but the contents, which are on the disk (`blobs`). What someone may do is asked inside the
//! transaction that does it, and for a file once its bytes are there: a request held back does not outlive its sender's rights.

mod batch;
mod blobs;
mod collections;
mod entries;
mod files;
mod guids;
mod look;
mod store;
mod stream;
#[cfg(test)]
mod tests;
mod uploads;

use std::collections::HashMap;
use std::io::Write as _;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{DefaultBodyLimit, FromRequestParts, Request, State};
use axum::http::request::Parts;
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, patch, post, put};
use axum::{Json, Router};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior};
use serde::Serialize;
use serde_json::{json, Value};
use tokio::sync::{broadcast, RwLock};

use crate::api::{ApiError, ApiResult};
use crate::auth::{hash, now_ms, still, token, Caller, Person, Refused, PERSON};
use crate::state::AppState;

pub use store::{forget_person, SCHEMA};

/// The largest file.
const MAX_FILE: u64 = 4 << 30;
/// The most sent in one request: a small file whole, or a piece of an upload.
const MAX_BODY: usize = 8 << 20;
/// Requests of JSON that may be long: many ids, or a picture in base64.
const MAX_JSON: usize = 512 << 10;
/// Answers larger than this are packed for whoever takes gzip.
const PACKED_FROM: usize = 32 << 10;

/// Word for the event streams.
#[derive(Debug, Clone)]
enum Event {
    /// Someone's list of collections, or what they may do in one, may be another now. Each stream looks for its own person.
    Collections,
    Entries { collection: String, seq: i64 },
}

/// What the collections keep in memory.
#[derive(Clone)]
pub struct Assets {
    events: broadcast::Sender<Event>,
    /// Read by whoever puts a content in its place, until the database names it; written by whoever removes what nothing names.
    disk: Arc<RwLock<()>>,
    /// One request at a time works on an upload.
    uploads: Arc<Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>>,
}

impl Default for Assets {
    fn default() -> Self {
        Self { events: broadcast::channel(256).0, disk: Arc::default(), uploads: Arc::default() }
    }
}

/// Clear away what is old, every hour until the server stops.
pub fn start(state: &AppState) {
    let state = state.clone();
    tokio::spawn(async move {
        loop {
            if let Err(e) = blobs::clear(&state, now_ms()).await {
                eprintln!("assets: could not clear away what is old: {}", e.message);
            }
            tokio::select! {
                () = state.shutdown.cancelled() => return,
                () = tokio::time::sleep(Duration::from_secs(60 * 60)) => {}
            }
        }
    });
}

pub fn router() -> Router<AppState> {
    let long = || DefaultBodyLimit::max(MAX_JSON);
    Router::new()
        .route("/api/assets/hello", get(hello))
        .route("/api/assets/events", get(stream::events))
        .route("/api/assets/collections", get(collections::list).post(collections::create))
        .route("/api/assets/collections/{collection}", patch(collections::change).delete(collections::remove))
        .route("/api/assets/collections/{collection}/people", get(collections::people))
        .route("/api/assets/collections/{collection}/people/{person}", put(collections::let_in).delete(collections::take_out))
        .route("/api/assets/collections/{collection}/entries", get(entries::list))
        .route("/api/assets/collections/{collection}/changes", get(entries::changes))
        .route("/api/assets/collections/{collection}/deleted", get(entries::deleted))
        .route("/api/assets/collections/{collection}/folders", post(entries::folders).layer(long()))
        .route("/api/assets/collections/{collection}/move", post(entries::relocate).layer(long()))
        .route("/api/assets/collections/{collection}/delete", post(entries::delete).layer(long()))
        .route("/api/assets/collections/{collection}/restore", post(entries::restore).layer(long()))
        .route("/api/assets/collections/{collection}/thumbs", post(look::thumbs))
        .route("/api/assets/collections/{collection}/guids", post(guids::guids))
        .route("/api/assets/collections/{collection}/files", put(files::add))
        .route("/api/assets/collections/{collection}/batch", put(batch::add))
        .route("/api/assets/collections/{collection}/uploads", post(uploads::begin))
        .route("/api/assets/uploads/{upload}", put(uploads::piece).get(uploads::received).delete(uploads::give_up))
        .route("/api/assets/uploads/{upload}/finish", post(uploads::finish))
        .route("/api/assets/files/{entry}/{version}", get(files::download))
        .route("/api/assets/entries/{entry}", patch(entries::rename))
        .route("/api/assets/entries/{entry}/versions", get(entries::versions))
        .route("/api/assets/entries/{entry}/versions/{version}/restore", post(entries::restore_version))
        .route("/api/assets/entries/{entry}/look", put(look::look).layer(long()))
        .route("/api/assets/{*rest}", any(crate::http::not_found_async))
        .layer(axum::middleware::from_fn(cors))
        .route("/api/assets/token", post(give_token))
}

/// Any page may ask with a token it has. The dashboard's cookie is no use to another site's page: browsers don't send it from
/// there, and without `Allow-Credentials` would not hand over the answer.
async fn cors(request: Request, next: Next) -> Response {
    let origin = request.headers().get(header::ORIGIN).cloned();
    let mut response = if request.method() == Method::OPTIONS { StatusCode::NO_CONTENT.into_response() } else { next.run(request).await };
    let headers = response.headers_mut();
    headers.append(header::VARY, HeaderValue::from_static("Origin"));
    if let Some(origin) = origin {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        for (name, value) in [
            (header::ACCESS_CONTROL_ALLOW_HEADERS, "Authorization, Content-Type, Range"),
            (header::ACCESS_CONTROL_ALLOW_METHODS, "GET, POST, PUT, PATCH, DELETE, OPTIONS"),
            (header::ACCESS_CONTROL_EXPOSE_HEADERS, "Content-Range, Content-Length, ETag"),
            // The longest any browser keeps: every download would ask first otherwise.
            (header::ACCESS_CONTROL_MAX_AGE, "86400"),
        ] {
            headers.insert(name, HeaderValue::from_static(value));
        }
    }
    response
}

/* ---------- who ---------- */

/// `POST /api/assets/token`: this device's token, in place of the one it had.
async fn give_token(State(state): State<AppState>, caller: Caller) -> ApiResult<Value> {
    let Some(device) = caller.device.clone() else {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "device_only", "Sign in from Mango: an asset token belongs to one computer."));
    };
    let secret = token("mga_");
    let kept = hash(&secret);
    db(&state, move |c| {
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let me = still(&tx, &caller)?.person;
        tx.execute("INSERT OR REPLACE INTO asset_tokens (hash, person_id, device_id, created_at) VALUES (?1, ?2, ?3, ?4)", (kept, me.id, device, now_ms()))?;
        Ok(tx.commit()?)
    })
    .await?;
    Ok(Json(json!({ "url": format!("{}/api/assets", state.config.public_url), "token": secret })))
}

/// Someone asking about collections: signed in as everywhere, or with an asset token, which is good for nothing else.
#[derive(Debug, Clone)]
struct Asker {
    person: Person,
    by: SignIn,
}

#[derive(Debug, Clone)]
enum SignIn {
    Caller(Caller),
    /// An asset token's hash.
    Token(String),
}

fn revoked() -> ApiError {
    ApiError::new(StatusCode::UNAUTHORIZED, "unauthorized", "This access token is unknown or was revoked.")
}

/// The person a token is for, while its device and they are still here.
fn holder(c: &Connection, hash: &str) -> rusqlite::Result<Option<Person>> {
    let sql = format!(
        "SELECT {PERSON} FROM asset_tokens t JOIN devices d ON d.id = t.device_id AND d.person_id = t.person_id
         JOIN people p ON p.id = t.person_id WHERE t.hash = ?1 AND p.deleted_at IS NULL"
    );
    c.prepare_cached(&sql)?.query_row([hash], Person::read).optional()
}

impl Asker {
    /// Who they are now, inside the transaction that acts for them.
    fn still(&self, c: &Connection) -> Result<Person, Refused> {
        match &self.by {
            SignIn::Caller(caller) => Ok(still(c, caller)?.person),
            SignIn::Token(hash) => holder(c, hash)?.ok_or_else(|| revoked().into()),
        }
    }

    /// The same for a long-lived connection. For someone an organisation let in, GitHub is asked once a day too.
    async fn check(&self, state: &AppState) -> Result<(), ApiError> {
        let me = act(state, self, |w| Ok(w.me.id.clone())).await?;
        if crate::github::still_in(state, &me).await? {
            Ok(())
        } else {
            Err(revoked())
        }
    }
}

impl FromRequestParts<AppState> for Asker {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        let sent = parts.headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.split_once(' '));
        let secret = sent.filter(|(scheme, _)| scheme.eq_ignore_ascii_case("bearer")).map_or("", |(_, t)| t.trim());
        if !secret.starts_with("mga_") {
            let caller = <Caller as FromRequestParts<AppState>>::from_request_parts(parts, state).await?;
            return Ok(Self { person: caller.person.clone(), by: SignIn::Caller(caller) });
        }
        let hash = hash(secret);
        let of = hash.clone();
        match db(state, move |c| Ok(holder(c, &of)?)).await? {
            Some(person) if crate::github::still_in(state, &person.id).await? => Ok(Self { person, by: SignIn::Token(hash) }),
            _ => Err(revoked()),
        }
    }
}

/* ---------- working on the database ---------- */

/// The server's own trouble: its log has it, the asker doesn't.
fn broken(e: impl std::fmt::Display) -> ApiError {
    eprintln!("assets: {e}");
    ApiError::internal()
}

/// Work on the database, off the async runtime.
async fn db<T, F>(state: &AppState, f: F) -> Result<T, ApiError>
where
    T: Send + 'static,
    F: FnOnce(&mut Connection) -> Result<T, Refused> + Send + 'static,
{
    match state.db.run(move |c| Ok(f(c))).await.map_err(broken)? {
        Ok(value) => Ok(value),
        Err(Refused::Api(e)) => Err(e),
        Err(Refused::Db(e)) => Err(broken(e)),
    }
}

/// One request's transaction: for whom, when, and what the streams hear once it is committed.
struct Work<'a> {
    c: &'a Connection,
    me: Person,
    now: i64,
    news: Vec<Event>,
    /// How many more fit into a collection, once that was asked: counting them takes a while in a large one.
    room: Option<(String, i64)>,
}

/// Do something for whoever asks, all of it or nothing.
async fn act<T, F>(state: &AppState, who: &Asker, f: F) -> Result<T, ApiError>
where
    T: Send + 'static,
    F: FnOnce(&mut Work<'_>) -> Result<T, Refused> + Send + 'static,
{
    let (who, events) = (who.clone(), state.assets.events.clone());
    db(state, move |c| {
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut work = Work { me: who.still(&tx)?, c: &tx, now: now_ms(), news: Vec::new(), room: None };
        let value = f(&mut work)?;
        let mut news = work.news;
        // Of many writes in a row only the last says something.
        news.dedup_by(|next, last| match (&*next, &*last) {
            (Event::Entries { collection: a, .. }, Event::Entries { collection: b, .. }) if a == b => {
                std::mem::swap(next, last);
                true
            }
            _ => false,
        });
        tx.commit()?;
        // Still holding the database, so streams hear of writes in the order they were made.
        for event in news {
            let _ = events.send(event);
        }
        Ok(value)
    })
    .await
}

/// Work on files, off the async runtime.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, ApiError> + Send + 'static) -> Result<T, ApiError> {
    tokio::task::spawn_blocking(f).await.map_err(broken)?
}

/// Go on to the end even when whoever asked hangs up: what is on the disk and what the database says belong together.
async fn to_the_end<T: Send + 'static>(f: impl std::future::Future<Output = Result<T, ApiError>> + Send + 'static) -> Result<T, ApiError> {
    tokio::spawn(f).await.map_err(broken)?
}

/// An answer that may be long: written out where blocking is fine, and packed when that is worth it.
async fn long_json(asked: &HeaderMap, value: impl Serialize + Send + 'static) -> Result<Response, ApiError> {
    let gzip = crate::web::takes_gzip(asked);
    let (body, packed) = blocking(move || {
        let plain = serde_json::to_vec(&value).map_err(broken)?;
        if !gzip || plain.len() <= PACKED_FROM {
            return Ok((plain, false));
        }
        let mut out = flate2::write::GzEncoder::new(Vec::with_capacity(plain.len() / 6), flate2::Compression::fast());
        out.write_all(&plain).and_then(|()| out.finish()).map(|b| (b, true)).map_err(broken)
    })
    .await?;
    let mut response = ([(header::CONTENT_TYPE, "application/json"), (header::VARY, "Accept-Encoding")], body).into_response();
    if packed {
        response.headers_mut().insert(header::CONTENT_ENCODING, HeaderValue::from_static("gzip"));
    }
    Ok(response)
}

fn hello_of(me: &Person) -> Value {
    json!({
        "protocol": 1,
        "server": concat!("mango-cloud ", env!("CARGO_PKG_VERSION")),
        "me": me,
        "limits": { "file": MAX_FILE, "small": MAX_BODY, "chunk": MAX_BODY, "batch": { "files": batch::MAX_FILES, "bytes": batch::MAX_BYTES } },
    })
}

async fn hello(who: Asker) -> Json<Value> {
    Json(hello_of(&who.person))
}
