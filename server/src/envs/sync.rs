//! The list of environments computers share (`/api/sync`), and who was let in to which machine.
//!
//! The list itself is the shared crate's (`environments.json`); this keeps a revision for each entry and remembers removed
//! ones. No private key is ever in it: every computer signs in with its own, and the server puts a device's public key on a
//! machine when it asks.

use std::time::Duration;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use mango_envs::{hosts, keys, ssh, valid_instance, EnvHost, EnvMachine, EnvTailscale};
use rusqlite::{Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::api::{ApiError, ApiResult};
use crate::auth::{device_key, now_ms, Admin};
use crate::state::AppState;

pub const SCHEMA: crate::db::Schema = crate::db::Schema { module: "envs", steps: &["
CREATE TABLE env_sync (
  id TEXT PRIMARY KEY, rev INTEGER NOT NULL UNIQUE, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL, data TEXT);
-- Which device's key this server put on which machine. `revoked_at`: it has to come off, and has not yet.
CREATE TABLE env_access (
  env_id TEXT NOT NULL, env_name TEXT NOT NULL, public_key TEXT NOT NULL, created_at INTEGER NOT NULL, revoked_at INTEGER,
  PRIMARY KEY (env_id, public_key));
"] };

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Incus,
    Machine,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EnvData {
    kind: Kind,
    name: String,
    ssh: String,
    port: Option<u16>,
    public_address: Option<String>,
    incus_remote: Option<String>,
    tailscale_tags: Option<Vec<String>>,
    /// A machine's name as an environment.
    instance: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncedEnv {
    id: String,
    rev: i64,
    updated_at: i64,
    updated_by: String,
    /// None: it was removed.
    data: Option<EnvData>,
}

impl EnvData {
    /// None for what is never shared: an environment joined from a link is someone else's.
    fn of(h: &EnvHost) -> Option<Self> {
        if h.direct.is_some() {
            return None;
        }
        Some(Self {
            kind: if h.machine.is_some() { Kind::Machine } else { Kind::Incus },
            name: h.name.clone(),
            ssh: h.ssh.clone(),
            port: h.port,
            public_address: h.public_address.clone(),
            incus_remote: h.incus_remote.clone(),
            tailscale_tags: h.tailscale.as_ref().map(|t| t.tags.clone()),
            instance: h.machine.as_ref().map(|m| m.instance.clone()),
        })
    }

    /// The entry as this server keeps it, checked as one typed in would be. What the list does not say stays as it was.
    fn into_host(self, id: &str, before: Option<&EnvHost>, state: &AppState) -> Result<EnvHost, String> {
        let machine = match self.kind {
            Kind::Incus => None,
            Kind::Machine => {
                let instance = self.instance.ok_or("A machine needs its name as an environment.")?;
                valid_instance(&instance)?;
                Some(match before.and_then(|h| h.machine.clone()) {
                    Some(m) => EnvMachine { instance, ..m },
                    None => EnvMachine {
                        instance,
                        key_file: state.envs.0.key.file.to_string_lossy().into_owned(),
                        public_key: format!("{} mango-machine:{id}", state.envs.0.key.public),
                        password: false,
                        lore: None,
                    },
                })
            }
        };
        if before.is_some_and(|h| h.machine.is_some() != machine.is_some()) {
            return Err("An Incus server can't become a single machine, or the other way round. Add it anew.".into());
        }
        let auth_key_file = before.and_then(|h| h.tailscale.as_ref()).and_then(|t| t.auth_key_file.clone());
        let mut host = hosts::clean(EnvHost {
            id: id.into(),
            name: self.name,
            ssh: self.ssh,
            port: self.port,
            identity_file: None,
            incus_remote: self.incus_remote.filter(|_| machine.is_none()),
            tailscale: self.tailscale_tags.map(|tags| EnvTailscale { tags, auth_key_file }),
            public_address: self.public_address,
            known_hosts: None,
            direct: None,
            machine,
        })?;
        host.name.retain(|c| !c.is_control());
        Ok(host)
    }
}

/* ---------- revisions ---------- */

const COLUMNS: &str = "id, rev, updated_at, updated_by, data";

fn read(r: &Row<'_>) -> rusqlite::Result<SyncedEnv> {
    let data: Option<String> = r.get(4)?;
    let data = data.map(|d| serde_json::from_str(&d)).transpose();
    Ok(SyncedEnv {
        id: r.get(0)?,
        rev: r.get(1)?,
        updated_at: r.get(2)?,
        updated_by: r.get(3)?,
        data: data.map_err(|e| rusqlite::Error::FromSqlConversionFailure(4, rusqlite::types::Type::Text, Box::new(e)))?,
    })
}

fn entry(c: &Connection, id: &str) -> rusqlite::Result<Option<SyncedEnv>> {
    c.query_row(&format!("SELECT {COLUMNS} FROM env_sync WHERE id = ?1"), [id], read).optional()
}

fn since(c: &Connection, rev: i64) -> rusqlite::Result<Vec<SyncedEnv>> {
    c.prepare(&format!("SELECT {COLUMNS} FROM env_sync WHERE rev > ?1 ORDER BY rev"))?.query_map([rev], read)?.collect()
}

/// Give everything in `now` that differs from what is recorded a new revision, and what is gone a tombstone.
fn record_on(c: &mut Connection, now: &[EnvHost], by: &str) -> rusqlite::Result<()> {
    let tx = c.transaction()?;
    let before = since(&tx, 0)?;
    let mut rev = before.last().map_or(0, |e| e.rev);
    let mut write = |id: &str, data: Option<&EnvData>| {
        rev += 1;
        let data = data.map(|d| serde_json::to_string(d).expect("plain data"));
        tx.execute(
            "INSERT INTO env_sync (id, rev, updated_at, updated_by, data) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT (id) DO UPDATE SET rev = excluded.rev, updated_at = excluded.updated_at, updated_by = excluded.updated_by, data = excluded.data",
            (id, rev, now_ms(), by, data),
        )
    };
    let current: Vec<(&str, EnvData)> = now.iter().filter_map(|h| Some((h.id.as_str(), EnvData::of(h)?))).collect();
    for (id, data) in &current {
        if before.iter().find(|e| e.id == *id).and_then(|e| e.data.as_ref()) != Some(data) {
            write(id, Some(data))?;
        }
    }
    for gone in before.iter().filter(|e| e.data.is_some() && !current.iter().any(|(id, _)| *id == e.id)) {
        write(&gone.id, None)?;
    }
    tx.commit()
}

/// Bring the revisions in step with the list. Call it with the list's lock held.
pub(super) async fn record(state: &AppState, by: &str) -> Result<(), String> {
    let (ctx, by) = (state.envs.0.ctx.clone(), by.to_string());
    state.db.run(move |c| record_on(c, &hosts::load(&ctx)?, &by).map_err(|e| e.to_string())).await
}

/* ---------- requests ---------- */

pub(super) fn router() -> Router<AppState> {
    Router::new()
        .route("/api/sync/envs", get(list))
        .route("/api/sync/envs/{id}", put(save))
        .route("/api/sync/envs/{id}/access", post(access))
}

/// The server's own trouble: its log has it.
fn broken(e: impl std::fmt::Display) -> ApiError {
    eprintln!("environments: {e}");
    ApiError::internal()
}

fn valid_id(id: &str) -> Result<(), ApiError> {
    let ok = (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') && !id.starts_with('-');
    ok.then_some(()).ok_or_else(|| ApiError::invalid("That is not an environment's id."))
}

#[derive(Deserialize)]
struct Since {
    since: Option<i64>,
}

async fn list(_: Admin, State(state): State<AppState>, axum::extract::Query(q): axum::extract::Query<Since>) -> ApiResult<Value> {
    let _list = state.envs.0.list.lock().await;
    // Someone may have changed the file by hand, or restored it from a backup.
    record(&state, "mango-server").await.map_err(broken)?;
    let from = q.since.unwrap_or(0);
    let read = move |c: &mut Connection| {
        let rev: i64 = c.query_row("SELECT COALESCE(MAX(rev), 0) FROM env_sync", [], |r| r.get(0))?;
        // From another server, or from before this one was set back: everything again.
        Ok((rev, since(c, if from > rev { 0 } else { from })?))
    };
    let (rev, envs) = state.db.run(move |c| read(c).map_err(|e: rusqlite::Error| e.to_string())).await.map_err(broken)?;
    Ok(Json(json!({ "rev": rev, "envs": envs })))
}

#[derive(Deserialize)]
struct Put {
    /// The revision the change was made on; 0 for a new entry.
    base: i64,
    data: Option<EnvData>,
}

async fn current(state: &AppState, id: &str) -> Result<Option<SyncedEnv>, ApiError> {
    let id = id.to_string();
    state.db.run(move |c| entry(c, &id).map_err(|e| e.to_string())).await.map_err(broken)
}

async fn save(Admin(caller): Admin, State(state): State<AppState>, Path(id): Path<String>, body: axum::body::Bytes) -> Result<Response, ApiError> {
    valid_id(&id)?;
    let put: Put = serde_json::from_slice(&body).map_err(|e| ApiError::invalid(format!("This entry is not valid: {e}.")))?;
    // On its own task: whoever goes away in the middle leaves a whole change, not half of one.
    tokio::spawn(async move {
        let by = caller.person.handle;
        let _list = state.envs.0.list.lock().await;
        record(&state, "mango-server").await.map_err(broken)?;
        let now = current(&state, &id).await?;
        if put.base != now.as_ref().map_or(0, |e| e.rev) {
            let message = "Another computer changed this environment meanwhile.";
            let body = json!({ "error": { "code": "conflict", "message": message }, "current": now });
            return Ok((StatusCode::CONFLICT, Json(body)).into_response());
        }
        match put.data {
            None => take_out(&state, &id).await?,
            Some(data) => {
                let (ctx, app, id) = (state.envs.0.ctx.clone(), state.clone(), id.clone());
                let change = move || {
                    hosts::update(&ctx, |list| {
                        let slot = list.iter_mut().find(|h| h.id == id);
                        if slot.as_ref().is_some_and(|h| h.direct.is_some()) {
                            return Err("That environment was shared with this server by someone else.".into());
                        }
                        let host = data.into_host(&id, slot.as_deref(), &app)?;
                        match slot {
                            Some(slot) => *slot = host,
                            None => list.push(host),
                        }
                        Ok(())
                    })
                };
                tokio::task::spawn_blocking(change).await.map_err(broken)?.map_err(ApiError::invalid)?;
            }
        }
        record(&state, &by).await.map_err(broken)?;
        match current(&state, &id).await? {
            Some(now) => Ok(Json(now).into_response()),
            None => Err(ApiError::new(StatusCode::NOT_FOUND, "not_found", "There is no such environment.")),
        }
    })
    .await
    .map_err(broken)?
}

/// `env_host_remove`, as the dashboard calls it.
pub(super) async fn remove(state: &AppState, id: &str, by: &str) -> Result<(), String> {
    let _list = state.envs.0.list.lock().await;
    take_out(state, id).await?;
    record(state, by).await
}

/// Take an entry off this server's list, and this server's own key off the machine when it answers. Nothing else changes there:
/// the crate's own removal would end a machine's shares and other computers' keys, which are not this server's to end.
async fn take_out(state: &AppState, id: &str) -> Result<(), String> {
    let envs = &state.envs.0;
    let Some(host) = hosts::load(&envs.ctx)?.into_iter().find(|h| h.id == id) else { return Ok(()) };
    if host.direct.is_some() {
        return hosts::env_host_remove(envs.ctx.clone(), id.into()).await;
    }
    // A machine added here has a key of its own; one that came from another computer has the server's.
    let key = host.machine.as_ref().map_or(envs.key.public.as_str(), |m| m.public_key.as_str());
    let off = keys::untrust(&envs.ctx, id, key);
    match tokio::time::timeout(Duration::from_secs(20), off).await {
        Ok(Ok(())) => {}
        Ok(Err(e)) => eprintln!("environments: this server's key is still on {}: {e}", host.name),
        Err(_) => eprintln!("environments: this server's key is still on {}: it did not answer", host.name),
    }
    hosts::update(&envs.ctx, |list| {
        list.retain(|h| h.id != id);
        Ok(())
    })?;
    if let Some(m) = &host.machine {
        let own = envs.ctx.data_dir()?.join("env-keys").join(id);
        if std::path::Path::new(&m.key_file) == own {
            let _ = std::fs::remove_file(own);
        }
    }
    Ok(())
}

/* ---------- letting devices in ---------- */

/// `POST /api/sync/envs/{id}/access`: the asking device's public key goes onto the machine.
async fn access(Admin(caller): Admin, State(state): State<AppState>, Path(id): Path<String>) -> ApiResult<Value> {
    valid_id(&id)?;
    let no_key = || ApiError::new(StatusCode::FORBIDDEN, "device_only", "Only a signed-in computer or phone with an SSH key can be let in to a machine.");
    let device = caller.device.clone().ok_or_else(no_key)?;
    let key = device_key(&state, &device).await.map_err(broken)?.ok_or_else(no_key)?;
    let ctx = state.envs.0.ctx.clone();
    let host = hosts::load(&ctx).map_err(broken)?.into_iter().find(|h| h.id == id && h.direct.is_none());
    let host = host.ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, "not_found", "There is no such environment on this server."))?;
    if bare(&key) == bare(&state.envs.0.key.public) || host.machine.as_ref().is_some_and(|m| bare(&key) == bare(&m.public_key)) {
        // Revoking that device would take this server's own way in off the machine.
        return Err(ApiError::invalid("This is Mango Server's own key. Sign the device in with a key of its own."));
    }

    tokio::spawn(async move {
        // Written down first: a revoke in the meantime finds it, and one after a failure finds a key that may be there.
        note(&state, &host, &key).await?;
        keys::trust(&ctx, &host.id, &key, &format!("{}-{device}", caller.person.handle)).await?;
        let still = crate::auth::is_alive(&state, &caller).await;
        if !still {
            forget_device(&state, &key).await;
            return Err(ApiError::unauthorized());
        }
        let host_keys = ssh::host_keys(&ctx, &host.id).await?;
        let user = tokio::task::spawn_blocking(move || ssh::login_user(&host)).await.map_err(broken)??;
        Ok(Json(json!({ "user": user, "hostKeys": host_keys })))
    })
    .await
    .map_err(broken)?
}

/// A key without its comment, as it is compared.
fn bare(public_key: &str) -> String {
    public_key.split_whitespace().take(2).collect::<Vec<_>>().join(" ")
}

async fn note(state: &AppState, host: &EnvHost, key: &str) -> Result<(), ApiError> {
    let (id, name, key) = (host.id.clone(), host.name.clone(), bare(key));
    let sql = "INSERT INTO env_access (env_id, env_name, public_key, created_at) VALUES (?1, ?2, ?3, ?4)
               ON CONFLICT (env_id, public_key) DO UPDATE SET env_name = excluded.env_name, revoked_at = NULL";
    state.db.run(move |c| c.execute(sql, (id, name, key, now_ms())).map_err(|e| e.to_string())).await.map_err(broken)?;
    Ok(())
}

/// A device was revoked: take its key off every machine this server put it on. Answers the names of those it could not reach;
/// they are tried again until they answer.
pub async fn forget_device(state: &AppState, public_key: &str) -> Vec<String> {
    let key = bare(public_key);
    let mark = move |c: &mut Connection| {
        c.execute("UPDATE env_access SET revoked_at = ?1 WHERE public_key = ?2", (now_ms(), &key)).map_err(|e| e.to_string())?;
        Ok(key)
    };
    match state.db.run(mark).await {
        Ok(key) => take_off(state, Some(key)).await,
        Err(e) => {
            eprintln!("environments: {e}");
            vec!["every machine".into()]
        }
    }
}

/// What could not be taken off before.
pub(super) async fn try_again(state: &AppState) {
    take_off(state, None).await;
}

/// Take off the revoked keys (or just this one). The names of the machines where one is left.
async fn take_off(state: &AppState, only: Option<String>) -> Vec<String> {
    let due = move |c: &mut Connection| {
        let sql = "SELECT env_id, env_name, public_key FROM env_access WHERE revoked_at IS NOT NULL AND (?1 IS NULL OR public_key = ?1)";
        let rows = c.prepare(sql)?.query_map([only], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<Vec<(String, String, String)>, _>>();
        rows
    };
    let due = match state.db.run(move |c| due(c).map_err(|e| e.to_string())).await {
        Ok(due) => due,
        Err(e) => {
            eprintln!("environments: {e}");
            return Vec::new();
        }
    };
    let each = due.into_iter().map(|(id, name, key)| async move {
        let off = tokio::time::timeout(Duration::from_secs(20), keys::untrust(&state.envs.0.ctx, &id, &key)).await;
        if !matches!(off, Ok(Ok(()))) {
            return Some(name);
        }
        // Unless it was let in again meanwhile.
        let sql = "DELETE FROM env_access WHERE env_id = ?1 AND public_key = ?2 AND revoked_at IS NOT NULL";
        let _ = state.db.run(move |c| c.execute(sql, (id, key)).map_err(|e| e.to_string())).await;
        None
    });
    futures_util::future::join_all(each).await.into_iter().flatten().collect()
}
