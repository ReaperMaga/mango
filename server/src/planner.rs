//! The Planner's shared boards, as plugins/planner/server/PROTOCOL.md says, under `/planner`.
//!
//! One space for the whole server, and its people are the server's own. A token belongs to one device, and is good only
//! while that device and its person are.

mod patch;
mod presence;
mod store;
#[cfg(test)]
mod tests;

use std::time::Duration;

use axum::body::{Body, Bytes};
use axum::extract::rejection::{BytesRejection, PathRejection};
use axum::extract::{DefaultBodyLimit, FromRequestParts, Path, Query, Request, State};
use axum::http::request::Parts;
use axum::http::{header, HeaderName, HeaderValue, Method, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use axum::{Json, Router};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::{broadcast, mpsc};
use tokio::time::Instant;
use tokio_util::sync::CancellationToken;

use crate::api::{ApiError, ApiResult};
use crate::auth::{hash, now_ms, token, Caller, Refused};
use crate::state::AppState;

use presence::{At, Here, Presence};

pub use store::SCHEMA;

const MAX_BODY: usize = 64 << 20;
/// For the bodies that only name something.
const MAX_SMALL_BODY: usize = 4096;
/// Often enough that no proxy closes a quiet stream.
const PING: Duration = Duration::from_secs(25);
/// Streams are sent in pieces of this size, so that their time limit is about readers that stopped, not about slow lines with
/// much to read.
const PIECE: usize = 64 << 10;

/// Word for the streams that follow the boards.
#[derive(Debug, Clone)]
enum Event {
    /// A write as it was committed: its seq, and the `docs` event's JSON.
    Docs(i64, Bytes),
    /// Someone came, went or has another name.
    People,
}

/// The streams that follow the boards. One more than 256 writes behind is told to read everything again.
#[derive(Clone)]
pub struct Live {
    events: broadcast::Sender<Event>,
    presence: Presence,
    times: Times,
}

/// Apart, so that tests need not wait.
#[derive(Clone, Copy)]
struct Times {
    /// How long a window stays listed without a sign of life. Its client gives one every 25 s.
    quiet: Duration,
    /// Between two `presence` events of one stream, at least.
    rest: Duration,
    /// How long a reader may take nothing of its stream before that ends.
    write: Duration,
}

impl Default for Live {
    fn default() -> Self {
        let times = Times { quiet: Duration::from_secs(75), rest: Duration::from_millis(250), write: Duration::from_secs(60) };
        Self { events: broadcast::channel(256).0, presence: Presence::default(), times }
    }
}

/// Prune what is old, every hour until the server stops.
pub fn start(state: &AppState) {
    let state = state.clone();
    tokio::spawn(async move {
        loop {
            if let Err(e) = db(&state, |c| Ok(store::prune(c, now_ms())?)).await {
                eprintln!("planner: could not prune: {}", e.message);
            }
            tokio::select! {
                () = state.shutdown.cancelled() => return,
                () = tokio::time::sleep(Duration::from_secs(60 * 60)) => {}
            }
        }
    });
}

/// A signed-in device was revoked: its Planner token goes too, and its streams end.
pub async fn revoke_device(state: &AppState, device_id: &str) -> Result<(), String> {
    revoke(state, "DELETE FROM planner_tokens WHERE device_id = ?1", device_id).await
}

/// Someone was removed: all their Planner tokens go.
pub async fn revoke_person(state: &AppState, person_id: &str) -> Result<(), String> {
    revoke(state, "DELETE FROM planner_tokens WHERE person_id = ?1", person_id).await
}

async fn revoke(state: &AppState, sql: &'static str, id: &str) -> Result<(), String> {
    let id = id.to_string();
    state.db.run(move |c| c.execute(sql, [id]).map_err(|e| e.to_string())).await?;
    state.ended.send_modify(|n| *n += 1);
    people_changed(state);
    Ok(())
}

/// Someone was added, removed or renamed: planners read the people again.
pub fn people_changed(state: &AppState) {
    let _ = state.planner.events.send(Event::People);
}

pub fn router() -> Router<AppState> {
    let v1 = Router::new()
        .route("/planner/v1/hello", get(hello))
        .route("/planner/v1/people", get(people))
        .route("/planner/v1/me", post(rename).layer(DefaultBodyLimit::max(MAX_SMALL_BODY)))
        .route("/planner/v1/collections", get(collections))
        .route("/planner/v1/collections/{collection}/items", get(items))
        .route("/planner/v1/write", post(write).layer(DefaultBodyLimit::max(MAX_BODY)))
        .route("/planner/v1/changes", get(changes))
        .route("/planner/v1/events", get(events))
        .route("/planner/v1/presence", post(put_presence).layer(DefaultBodyLimit::max(MAX_SMALL_BODY)))
        // `/planner` itself is the dashboard's page about it.
        .route("/planner/{*rest}", any(crate::http::not_found_async))
        .method_not_allowed_fallback(crate::http::not_found_async)
        .layer(axum::middleware::from_fn(cors));
    v1.route("/api/planner/token", post(give_token))
}

/// Any page may ask: nothing here rides on a cookie, only on the token the asker has.
async fn cors(request: Request, next: Next) -> Response {
    let origin = request.headers().get(header::ORIGIN).cloned();
    let mut response = if request.method() == Method::OPTIONS { StatusCode::NO_CONTENT.into_response() } else { next.run(request).await };
    let headers = response.headers_mut();
    headers.append(header::VARY, HeaderValue::from_static("Origin"));
    if let Some(origin) = origin {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        for (name, value) in [
            (header::ACCESS_CONTROL_ALLOW_HEADERS, "Authorization, Content-Type"),
            (header::ACCESS_CONTROL_ALLOW_METHODS, "GET, POST, OPTIONS"),
            (header::ACCESS_CONTROL_MAX_AGE, "600"),
        ] {
            headers.insert(name, HeaderValue::from_static(value));
        }
    }
    response
}

/// Work on the database, off the async runtime; its own trouble goes to the log.
async fn db<T, F>(state: &AppState, f: F) -> Result<T, ApiError>
where
    T: Send + 'static,
    F: FnOnce(&mut Connection) -> Result<T, Refused> + Send + 'static,
{
    let broken = |e: String| {
        eprintln!("planner: {e}");
        ApiError::internal()
    };
    match state.db.run(move |c| Ok(f(c))).await.map_err(broken)? {
        Ok(value) => Ok(value),
        Err(Refused::Api(e)) => Err(e),
        Err(Refused::Db(e)) => Err(broken(e.to_string())),
    }
}

/* ---------- who ---------- */

/// `POST /api/planner/token`: this device's token, in place of the one it had.
async fn give_token(State(state): State<AppState>, caller: Caller) -> ApiResult<Value> {
    let Some(device) = caller.device else {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "device_only", "Sign in from Mango: a Planner token belongs to one computer."));
    };
    let secret = token("pls_");
    let kept = hash(&secret);
    db(&state, move |c| {
        c.execute(
            "INSERT OR REPLACE INTO planner_tokens (hash, person_id, device_id, created_at) VALUES (?1, ?2, ?3, ?4)",
            (kept, caller.person.id, device, now_ms()),
        )?;
        Ok(())
    })
    .await?;
    Ok(Json(json!({ "url": format!("{}/planner", state.config.public_url), "token": secret })))
}

#[derive(Debug, Clone, Serialize)]
struct Me {
    id: String,
    name: String,
}

/// Who a Planner token is for.
struct Member {
    me: Me,
    hash: String,
}

fn unauthorized(message: &str) -> ApiError {
    ApiError::new(StatusCode::UNAUTHORIZED, "unauthorized", message)
}

/// The person a token is for, while its device and they are still here.
async fn authenticate(state: &AppState, hash: &str) -> Result<Me, ApiError> {
    let of = hash.to_string();
    let me = db(state, move |c| {
        let sql = "SELECT p.id, p.name FROM planner_tokens t JOIN devices d ON d.id = t.device_id AND d.person_id = t.person_id
                   JOIN people p ON p.id = t.person_id WHERE t.hash = ?1 AND p.deleted_at IS NULL";
        Ok(c.query_row(sql, [of], |r| Ok(Me { id: r.get(0)?, name: r.get(1)? })).optional()?)
    })
    .await?;
    match me {
        Some(me) if crate::github::still_in(state, &me.id).await? => Ok(me),
        _ => Err(unauthorized("This access token is unknown or was revoked.")),
    }
}

impl FromRequestParts<AppState> for Member {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        let sent = parts.headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.split_once(' '));
        let secret = sent.filter(|(scheme, _)| scheme.eq_ignore_ascii_case("bearer")).map_or("", |(_, t)| t.trim());
        if secret.is_empty() {
            return Err(unauthorized("Send an access token: Authorization: Bearer <token>."));
        }
        let hash = hash(secret);
        Ok(Self { me: authenticate(state, &hash).await?, hash })
    }
}

/* ---------- requests ---------- */

fn hello_of(me: &Me, seq: i64) -> Value {
    json!({
        "protocol": 1,
        "server": concat!("mango-cloud ", env!("CARGO_PKG_VERSION")),
        "space": { "id": "mango", "name": "Mango" },
        "role": "write",
        "me": me,
        "seq": seq,
        "features": ["presence"],
    })
}

async fn hello(State(state): State<AppState>, who: Member) -> ApiResult<Value> {
    let seq = db(&state, |c| Ok(store::seq(c)?)).await?;
    Ok(Json(hello_of(&who.me, seq)))
}

#[derive(Debug, Clone, PartialEq, Serialize)]
struct PlannerPerson {
    id: String,
    name: String,
    active: bool,
}

/// Everyone, sorted by name. Those who left stay listed, so what they were assigned keeps their name.
fn everyone(c: &Connection) -> rusqlite::Result<Vec<PlannerPerson>> {
    let read = |r: &rusqlite::Row<'_>| Ok(PlannerPerson { id: r.get(0)?, name: r.get(1)?, active: r.get(2)? });
    let mut all: Vec<PlannerPerson> =
        c.prepare_cached("SELECT id, name, deleted_at IS NULL FROM people")?.query_map([], read)?.collect::<Result<_, _>>()?;
    all.sort_by_cached_key(|p| (p.name.to_lowercase(), p.id.clone()));
    Ok(all)
}

async fn people_of(state: &AppState, id: &str) -> ApiResult<Value> {
    let all = db(state, |c| Ok(everyone(c)?)).await?;
    let me = all.iter().find(|p| p.id == id).map(|p| Me { id: p.id.clone(), name: p.name.clone() });
    Ok(Json(json!({ "me": me, "people": all })))
}

async fn people(State(state): State<AppState>, who: Member) -> ApiResult<Value> {
    people_of(&state, &who.me.id).await
}

#[derive(Deserialize)]
struct NewName {
    name: String,
}

/// `POST /v1/me`: a new name, for the whole server.
async fn rename(State(state): State<AppState>, who: Member, body: Result<Bytes, BytesRejection>) -> ApiResult<Value> {
    let wrong = || ApiError::invalid("Send your new name: {\"name\": \"…\"}.");
    let new: NewName = serde_json::from_slice(&body.map_err(|_| wrong())?).map_err(|_| wrong())?;
    match crate::auth::rename(&state, &who.me.id, &new.name).await {
        Ok(_) => {}
        // The protocol's own word for it.
        Err(e) if e.status == StatusCode::CONFLICT => return Err(ApiError { code: "conflict", ..e }),
        Err(e) => return Err(e),
    }
    people_changed(&state);
    people_of(&state, &who.me.id).await
}

#[derive(Serialize)]
struct Docs<'a> {
    seq: i64,
    docs: &'a [store::Doc],
}

/// Documents as JSON, written out where blocking is fine: there may be many.
fn docs_json(seq: i64, docs: &[store::Doc]) -> Result<Bytes, Refused> {
    to_json(&Docs { seq, docs })
}

fn to_json(value: &impl Serialize) -> Result<Bytes, Refused> {
    serde_json::to_vec(value).map(Bytes::from).map_err(|e| Refused::Db(rusqlite::Error::ToSqlConversionFailure(Box::new(e))))
}

fn json_response(body: Bytes) -> Response {
    ([(header::CONTENT_TYPE, "application/json")], body).into_response()
}

async fn collections(State(state): State<AppState>, _who: Member) -> Result<Response, ApiError> {
    let body = db(&state, |c| store::list(c, None).map_err(Refused::Db).and_then(|(seq, docs)| docs_json(seq, &docs))).await?;
    Ok(json_response(body))
}

async fn items(State(state): State<AppState>, _who: Member, id: Result<Path<String>, PathRejection>) -> Result<Response, ApiError> {
    let id = id.map(|Path(id)| id).ok().filter(|id| store::valid_name(id));
    let id = id.ok_or_else(|| ApiError::invalid("A collection id is 1 to 128 characters of A-Z a-z 0-9 _ -."))?;
    let body = db(&state, move |c| store::list(c, Some(&id)).map_err(Refused::Db).and_then(|(seq, docs)| docs_json(seq, &docs))).await?;
    Ok(json_response(body))
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Write {
    mutation_id: String,
    ops: Vec<store::Op>,
}

fn not_whole(e: &BytesRejection, most: usize) -> ApiError {
    match e.status() {
        StatusCode::PAYLOAD_TOO_LARGE => ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "too_large", format!("A request body is at most {most} bytes.")),
        _ => ApiError::invalid("The request did not arrive whole."),
    }
}

async fn write(State(state): State<AppState>, who: Member, body: Result<Bytes, BytesRejection>) -> Result<Response, ApiError> {
    let body = body.map_err(|e| not_whole(&e, MAX_BODY))?;
    // The body may have taken its time: the token has to be good still.
    authenticate(&state, &who.hash).await?;
    // Read before the database is taken: up to 64 MiB of JSON.
    let parsed = tokio::task::spawn_blocking(move || serde_json::from_slice::<Write>(&body)).await.map_err(|_| ApiError::internal())?;
    let write = parsed.map_err(|e| ApiError::invalid(format!("This write is not valid: {e}.")))?;
    let live = state.planner.clone();
    let body = db(&state, move |c| {
        let written = store::write(c, now_ms(), &write.mutation_id, write.ops)?;
        if !written.changed.is_empty() && live.events.receiver_count() > 0 {
            // Still holding the database, so streams hear of writes in the order they were made.
            let _ = live.events.send(Event::Docs(written.seq, docs_json(written.seq, &written.changed)?));
        }
        docs_json(written.seq, &written.docs)
    })
    .await?;
    Ok(json_response(body))
}

#[derive(Deserialize)]
struct Since {
    since: Option<String>,
}

impl Since {
    fn read(self) -> Result<Option<i64>, ApiError> {
        let Some(text) = self.since.filter(|s| !s.is_empty()) else { return Ok(None) };
        let n = text.parse().ok().filter(|n| *n >= 0);
        n.map(Some).ok_or_else(|| ApiError::invalid("since must be a seq: a whole number, 0 or more."))
    }
}

async fn changes(State(state): State<AppState>, _who: Member, Query(since): Query<Since>) -> Result<Response, ApiError> {
    let since = since.read()?.unwrap_or(0);
    Ok(json_response(db(&state, move |c| to_json(&store::changes(c, since, store::PAGE)?)).await?))
}

/* ---------- who is here ---------- */

/// The random id a client gives each of its windows.
fn client_id(client: String) -> Result<String, ApiError> {
    if client.len() > 64 || !store::valid_name(&client) {
        return Err(ApiError::invalid("client must be 1 to 64 characters of A-Z a-z 0-9 _ -."));
    }
    Ok(client)
}

#[derive(Deserialize)]
struct NewPlace {
    client: String,
    /// Has to be there, `null` for nowhere: serde takes an `Option` left out for `None` otherwise.
    #[serde(deserialize_with = "Option::deserialize")]
    at: Option<At>,
}

/// `POST /v1/presence`: where one window of this person is, and that it is alive.
async fn put_presence(State(state): State<AppState>, who: Member, body: Result<Bytes, BytesRejection>) -> ApiResult<Value> {
    let body = body.map_err(|e| not_whole(&e, MAX_SMALL_BODY))?;
    let new: NewPlace = serde_json::from_slice(&body).map_err(|_| {
        ApiError::invalid("Send where you are: {\"client\": \"…\", \"at\": {\"collectionId\": \"…\", \"itemId\": \"…\"}}, or null for at.")
    })?;
    let client = client_id(new.client)?;
    if new.at.iter().flat_map(|at| [Some(&at.collection_id), at.item_id.as_ref()]).flatten().any(|id| !store::valid_name(id)) {
        return Err(ApiError::invalid("collectionId and itemId must be 1 to 128 characters of A-Z a-z 0-9 _ -."));
    }
    state.planner.presence.put(&who.me.id, client, new.at);
    Ok(Json(json!({})))
}

/* ---------- the event stream ---------- */

#[derive(Deserialize)]
struct Named {
    client: Option<String>,
}

async fn events(State(state): State<AppState>, who: Member, Query(since): Query<Since>, Query(named): Query<Named>) -> Result<Response, ApiError> {
    let since = since.read()?;
    let client = named.client.map(client_id).transpose()?;
    // Before anything is read, so nothing is missed between the backlog and the live writes.
    let live = state.planner.events.subscribe();
    let device_of = client.is_some().then(|| who.hash.clone());
    let (seq, device) = db(&state, move |c| {
        let sql = "SELECT d.name FROM planner_tokens t JOIN devices d ON d.id = t.device_id WHERE t.hash = ?1";
        let device: Option<String> = match device_of {
            Some(hash) => c.query_row(sql, [hash], |r| r.get(0)).optional()?,
            None => None,
        };
        Ok((store::seq(c)?, device))
    })
    .await?;
    let here = client.map(|client| state.planner.presence.join(&who.me.id, client, device));
    let (out, mut body) = mpsc::channel::<Bytes>(4);
    let stop = state.shutdown.clone();
    tokio::spawn(Stream { state, who, out, last: seq }.run(live, since, here, stop));
    let body = Body::from_stream(futures_util::stream::poll_fn(move |cx| body.poll_recv(cx).map(|b| b.map(Ok::<_, std::convert::Infallible>))));
    let headers = [(header::CONTENT_TYPE, "text/event-stream"), (HeaderName::from_static("x-accel-buffering"), "no")];
    Ok((headers, body).into_response())
}

/// The other end is gone, or this one can't go on: the stream ends.
struct Ended;
impl<T> From<mpsc::error::SendTimeoutError<T>> for Ended {
    fn from(_: mpsc::error::SendTimeoutError<T>) -> Self {
        Self
    }
}
impl From<ApiError> for Ended {
    fn from(_: ApiError) -> Self {
        Self
    }
}

struct Stream {
    state: AppState,
    who: Member,
    out: mpsc::Sender<Bytes>,
    /// The seq the reader knows of.
    last: i64,
}

impl Stream {
    async fn run(mut self, live: broadcast::Receiver<Event>, since: Option<i64>, here: Option<Here>, stop: CancellationToken) {
        let out = self.out.clone();
        let quiet = self.state.planner.times.quiet;
        tokio::select! {
            () = stop.cancelled() => {}
            // Even when nothing is being sent.
            () = out.closed() => {}
            () = async { here.as_ref().expect("asked").hush(quiet).await }, if here.is_some() => {}
            _ = self.follow(live, since, here.as_ref()) => {}
        }
    }

    async fn send(&self, event: &str, data: &[u8]) -> Result<(), Ended> {
        self.push([b"event: ", event.as_bytes(), b"\ndata: ", data, b"\n\n"].concat().into()).await
    }

    async fn push(&self, mut text: Bytes) -> Result<(), Ended> {
        while !text.is_empty() {
            let piece = text.split_to(text.len().min(PIECE));
            self.out.send_timeout(piece, self.state.planner.times.write).await?;
        }
        Ok(())
    }

    async fn everyone(&self) -> Result<Vec<PlannerPerson>, ApiError> {
        db(&self.state, |c| Ok(everyone(c)?)).await
    }

    async fn resync(&mut self, seq: i64) -> Result<(), Ended> {
        self.last = seq;
        self.send("resync", json!({ "seq": seq }).to_string().as_bytes()).await
    }

    async fn follow(&mut self, mut live: broadcast::Receiver<Event>, since: Option<i64>, here: Option<&Here>) -> Result<(), Ended> {
        let mut ended = self.state.ended.subscribe();
        self.send("hello", hello_of(&self.who.me, self.last).to_string().as_bytes()).await?;
        // Who is here, for a stream that named its client: the list as last told, and when it may be told again.
        let mut moved = here.map(Here::changes);
        let mut told = Bytes::new();
        let rest = self.state.planner.times.rest;
        let mut rested = Instant::now() + rest;
        if let Some(here) = here {
            told = here.list();
            self.send("presence", &told).await?;
        }
        let mut from = since;
        while let Some(since) = from {
            let page = db(&self.state, move |c| {
                let page = store::changes(c, since, store::PAGE)?;
                Ok((docs_json(page.seq, &page.docs)?, page.docs.is_empty(), page))
            });
            let (docs, empty, page) = page.await?;
            if page.resync {
                self.resync(page.seq).await?;
                break;
            }
            if !empty {
                self.send("docs", &docs).await?;
            }
            self.last = page.seq;
            from = page.more.then_some(page.seq);
        }

        let mut people = self.everyone().await?;
        let mut ping = tokio::time::interval(PING);
        ping.tick().await;
        loop {
            let look = tokio::select! {
                event = live.recv() => match event {
                    Ok(Event::Docs(seq, docs)) => {
                        if seq > self.last {
                            self.last = seq;
                            self.send("docs", &docs).await?;
                        }
                        continue;
                    }
                    Ok(Event::People) => false,
                    Err(broadcast::error::RecvError::Lagged(_)) => {
                        // Too far behind to be told write by write: from now on again.
                        live = live.resubscribe();
                        let seq = db(&self.state, |c| Ok(store::seq(c)?)).await?;
                        self.resync(seq).await?;
                        continue;
                    }
                    Err(broadcast::error::RecvError::Closed) => return Err(Ended),
                },
                // What changes while it rests is there afterwards, as one change.
                Some(here) = async {
                    tokio::time::sleep_until(rested).await;
                    moved.as_mut()?.changed().await.ok()?;
                    here
                }, if here.is_some() => {
                    let list = here.list();
                    // Or it changed and changed back.
                    if list != told {
                        told = list;
                        self.send("presence", &told).await?;
                        rested = Instant::now() + rest;
                    }
                    continue;
                }
                _ = ended.changed() => false,
                _ = ping.tick() => true,
            };
            authenticate(&self.state, &self.who.hash).await?;
            let now = self.everyone().await?;
            if now != people {
                people = now;
                self.send("people", b"{}").await?;
            }
            if look {
                self.push(Bytes::from_static(b": ping\n\n")).await?;
            }
        }
    }
}
