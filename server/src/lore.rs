//! The Lore server: Epic's `loreserver`, a pinned release (the same one every part of Mango installs) run as a child of this
//! program. It signs people in through [`crate::oidc`], uses this server's certificate, and keeps everything under `lore/` in
//! the data folder:
//!
//! ```text
//! bin/loreserver-<version>   store/   tmp/   lock
//! config/mango.toml          written before every start
//! config/local.toml          the owner's own settings: loaded after it, made once and never touched again
//! ```
//!
//! [`supervisor`] is the only one that starts and stops it; the endpoints here ask it to. [`browse`] reads what is in it.

mod browse;
mod child;
mod install;
mod supervisor;
#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::{get, post, put};
use axum::Json;
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::{mpsc, oneshot};

use crate::api::{ApiError, ApiResult};
use crate::auth::{self, Admin, Caller, Input};
use crate::state::AppState;
pub(crate) use browse::{disposition, picture};
use supervisor::Order;

pub const SCHEMA: crate::db::Schema = crate::db::Schema { module: "lore", steps: &["
CREATE TABLE lore (id INTEGER PRIMARY KEY CHECK (id = 1), version TEXT, port INTEGER NOT NULL, wanted INTEGER NOT NULL);
INSERT INTO lore (id, port, wanted) VALUES (1, 41337, 0);
"] };

const STORE_SIZE_EVERY: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LoreState {
    Absent,
    Installing,
    Stopped,
    Starting,
    Running,
    Failed,
}

#[derive(Debug, Clone, Serialize)]
pub struct Progress {
    /// What is being done, for people.
    pub step: &'static str,
    /// Bytes.
    pub done: u64,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoreStatus {
    pub state: LoreState,
    pub version: Option<String>,
    pub latest: &'static str,
    pub port: u16,
    /// What people clone from.
    pub url: Option<String>,
    pub problem: Option<String>,
    pub started_at: Option<i64>,
    pub store_bytes: Option<u64>,
    pub progress: Option<Progress>,
}

/// What survives a restart of Mango Cloud.
#[derive(Debug, Clone, PartialEq)]
struct Saved {
    /// The installed release; none when there is no Lore server.
    version: Option<String>,
    port: u16,
    /// It should be running.
    wanted: bool,
}

fn saved(c: &Connection) -> rusqlite::Result<Saved> {
    c.query_row("SELECT version, port, wanted FROM lore", [], |r| Ok(Saved { version: r.get(0)?, port: r.get(1)?, wanted: r.get(2)? }))
        .optional()
        .map(|s| s.unwrap_or(Saved { version: None, port: 41337, wanted: false }))
}

async fn save(state: &AppState, s: &Saved) -> Result<(), String> {
    let s = s.clone();
    state
        .db
        .run(move |c| {
            c.execute("UPDATE lore SET version = ?1, port = ?2, wanted = ?3 WHERE id = 1", (s.version, s.port, s.wanted))
                .map(|_| ())
                .map_err(|e| e.to_string())
        })
        .await
}

/// What the endpoints see of the supervisor.
#[derive(Clone)]
pub struct Lore(Arc<Shared>);

struct Shared {
    status: Mutex<LoreStatus>,
    log: child::Log,
    orders: mpsc::Sender<(Caller, Order)>,
    /// Taken once, by [`start`].
    inbox: Mutex<Option<mpsc::Receiver<(Caller, Order)>>>,
    size: Mutex<Option<(Instant, u64)>>,
    browse: browse::Browse,
}

impl Default for Lore {
    fn default() -> Self {
        let (orders, inbox) = mpsc::channel(16);
        let status = LoreStatus {
            state: LoreState::Absent,
            version: None,
            latest: mango_envs::lore_release::version(),
            port: 41337,
            url: None,
            problem: None,
            started_at: None,
            store_bytes: None,
            progress: None,
        };
        Self(Arc::new(Shared { status: Mutex::new(status), log: child::Log::default(), orders, inbox: Mutex::new(Some(inbox)), size: Mutex::default(), browse: Default::default() }))
    }
}

impl Lore {
    pub fn status(&self) -> LoreStatus {
        self.0.status.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    fn change(&self, f: impl FnOnce(&mut LoreStatus)) {
        f(&mut self.0.status.lock().unwrap_or_else(|e| e.into_inner()));
    }
}

fn dir(state: &AppState) -> PathBuf {
    state.config.data_dir.join("lore")
}

/// `lores://host:port`, or `lore://` where this server itself is plain HTTP on loopback. The port is always written out: the
/// CLI takes 443 without one.
fn url(state: &AppState, port: u16) -> String {
    let scheme = if state.config.is_https() { "lores" } else { "lore" };
    format!("{scheme}://{}:{port}", state.config.host())
}

/// Called once when the server starts: bring Lore's server back up when it was running. Its child ends on `state.shutdown`.
pub fn start(state: &AppState) {
    let inbox = state.lore.0.inbox.lock().unwrap_or_else(|e| e.into_inner()).take();
    if let Some(inbox) = inbox {
        state.tasks.spawn(supervisor::run(state.clone(), inbox));
    }
}

fn folder_size(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else { return 0 };
    entries
        .flatten()
        .map(|e| match e.metadata() {
            Ok(m) if m.is_dir() => folder_size(&e.path()),
            Ok(m) => m.len(),
            Err(_) => 0,
        })
        .sum()
}

async fn full_status(state: &AppState) -> LoreStatus {
    let mut status = state.lore.status();
    if status.state == LoreState::Absent && !dir(state).join("store").is_dir() {
        return status;
    }
    let known = *state.lore.0.size.lock().unwrap_or_else(|e| e.into_inner());
    let size = match known {
        Some((at, size)) if at.elapsed() < STORE_SIZE_EVERY => Some(size),
        _ => {
            let store = dir(state).join("store");
            let size = tokio::task::spawn_blocking(move || folder_size(&store)).await.ok();
            *state.lore.0.size.lock().unwrap_or_else(|e| e.into_inner()) = size.map(|s| (Instant::now(), s));
            size
        }
    };
    status.store_bytes = size;
    status
}

async fn get_status(State(state): State<AppState>, _caller: Caller) -> Json<LoreStatus> {
    Json(full_status(&state).await)
}

/// Whether this admin still is one, now that their order's turn has come.
async fn may_order(state: &AppState, admin: Caller) -> Result<(), ApiError> {
    auth::write(&state.db, move |tx| auth::still_admin(tx, &admin).map(|_| ())).await
}

/// Ask the supervisor for something and wait until it has begun (or, for a stop, ended).
async fn order(state: &AppState, admin: Caller, make: impl FnOnce(oneshot::Sender<Result<(), String>>) -> Order) -> ApiResult<LoreStatus> {
    if state.lore.status().state == LoreState::Installing {
        return Err(ApiError::new(StatusCode::CONFLICT, "installing", "The Lore server is being installed. Wait until that is done."));
    }
    let (done, answer) = oneshot::channel();
    let gone = || ApiError::new(StatusCode::SERVICE_UNAVAILABLE, "stopping", "Mango Cloud is stopping.");
    state.lore.0.orders.send((admin.clone(), make(done))).await.map_err(|_| gone())?;
    match answer.await {
        Ok(answer) => answer?,
        Err(_) => {
            may_order(state, admin).await?;
            return Err(gone());
        }
    }
    Ok(Json(full_status(state).await))
}

async fn install(State(state): State<AppState>, Admin(admin): Admin) -> ApiResult<LoreStatus> {
    order(&state, admin, Order::Install).await
}
async fn start_it(State(state): State<AppState>, Admin(admin): Admin) -> ApiResult<LoreStatus> {
    order(&state, admin, Order::Start).await
}
async fn stop(State(state): State<AppState>, Admin(admin): Admin) -> ApiResult<LoreStatus> {
    order(&state, admin, Order::Stop).await
}
async fn restart(State(state): State<AppState>, Admin(admin): Admin) -> ApiResult<LoreStatus> {
    order(&state, admin, Order::Restart).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Remove {
    #[serde(default)]
    delete_data: bool,
}

async fn remove(State(state): State<AppState>, Admin(admin): Admin, Input(body): Input<Remove>) -> ApiResult<LoreStatus> {
    let answer = order(&state, admin, |done| Order::Remove { delete_data: body.delete_data, done }).await;
    *state.lore.0.size.lock().unwrap_or_else(|e| e.into_inner()) = None;
    if body.delete_data {
        state.lore.0.browse.forget();
    }
    let _ = answer?;
    Ok(Json(full_status(&state).await))
}

#[derive(Deserialize)]
struct Settings {
    port: u16,
}

async fn settings(State(state): State<AppState>, Admin(admin): Admin, Input(body): Input<Settings>) -> ApiResult<LoreStatus> {
    if body.port < 1024 {
        return Err(ApiError::invalid("Pick a port from 1024 to 65535."));
    }
    order(&state, admin, |done| Order::Port { port: body.port, done }).await
}

async fn log(State(state): State<AppState>, _admin: Admin) -> Json<Value> {
    Json(json!({ "lines": state.lore.0.log.lines() }))
}

pub fn router() -> axum::Router<AppState> {
    axum::Router::new()
        .route("/api/lore", get(get_status))
        .route("/api/lore/install", post(install))
        .route("/api/lore/update", post(install))
        .route("/api/lore/start", post(start_it))
        .route("/api/lore/stop", post(stop))
        .route("/api/lore/restart", post(restart))
        .route("/api/lore/remove", post(remove))
        .route("/api/lore/settings", put(settings))
        .route("/api/lore/log", get(log))
        .merge(browse::router())
}
