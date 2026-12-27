//! The list of environments a person's computers share (`/api/sync`), and whose key is on which machine.
//!
//! The list itself is the shared crate's (`environments.json`); this keeps a revision for each entry and remembers removed
//! ones. Everyone gets their own part of it: what is theirs and what they were let in to ([`super::people`]). No private key is
//! ever in it: every computer signs in with its own, and the server puts a device's public key on a machine when it asks.
//!
//! One rule says which keys stay there ([`DUE`]): a key is on a machine while a device with it belongs to someone who is in that
//! environment. Whatever changes that (a device revoked, someone taken out, an entry removed) only has to call [`settle`].

use std::collections::BTreeMap;
use std::time::Duration;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use mango_envs::{hosts, keys, ssh, valid_instance, Ctx, EnvHost, EnvMachine, EnvTailscale};
use rusqlite::{Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::people::{self, Access, ACCESS};
use crate::api::{ApiError, ApiResult};
use crate::auth::{device_key, is_alive, now_ms, Caller, Person};
use crate::state::AppState;

pub const SCHEMA: crate::db::Schema = crate::db::Schema { module: "envs", steps: &["
CREATE TABLE env_sync (
  id TEXT PRIMARY KEY, rev INTEGER NOT NULL UNIQUE, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL, data TEXT);
-- Which device's key this server put on which machine. `revoked_at`: it has to come off, and has not yet.
CREATE TABLE env_access (
  env_id TEXT NOT NULL, env_name TEXT NOT NULL, public_key TEXT NOT NULL, created_at INTEGER NOT NULL, revoked_at INTEGER,
  PRIMARY KEY (env_id, public_key));
", people::SCHEMA_2] };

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
pub(super) struct SyncedEnv {
    id: String,
    rev: i64,
    updated_at: i64,
    updated_by: String,
    /// None: it was removed, or whoever asks is no longer in.
    data: Option<EnvData>,
    /// None: they are no longer in.
    access: Option<Access>,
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

/// An entry as `person` (?1) sees it: theirs, or one they are in.
fn seen(and: &str) -> String {
    format!(
        "SELECT e.id, e.rev, e.updated_at, e.updated_by, e.data, {ACCESS}
         FROM env_sync e JOIN env_owners o ON o.env_id = e.id JOIN people p ON p.id = o.person_id
         LEFT JOIN env_people g ON g.env_id = e.id AND g.person_id = ?1 AND g.allowed
         WHERE (o.person_id = ?1 OR g.env_id IS NOT NULL) AND {and}"
    )
}

fn read_data(r: &Row<'_>, column: usize) -> rusqlite::Result<Option<EnvData>> {
    let data: Option<String> = r.get(column)?;
    let data = data.map(|d| serde_json::from_str(&d)).transpose();
    data.map_err(|e| rusqlite::Error::FromSqlConversionFailure(column, rusqlite::types::Type::Text, Box::new(e)))
}

fn read(r: &Row<'_>) -> rusqlite::Result<SyncedEnv> {
    Ok(SyncedEnv {
        id: r.get(0)?,
        rev: r.get(1)?,
        updated_at: r.get(2)?,
        updated_by: r.get(3)?,
        data: read_data(r, 4)?,
        access: Some(Access::read(r, 5)?),
    })
}

fn entry(c: &Connection, id: &str, person: &str) -> rusqlite::Result<Option<SyncedEnv>> {
    c.query_row(&seen("e.id = ?2"), (person, id), read).optional()
}

/// What changed for `person` after `rev`: entries that did, their own whose people did, those they were let in to since, and those
/// they no longer are in.
pub(super) fn since(c: &Connection, person: &str, rev: i64) -> rusqlite::Result<Vec<SyncedEnv>> {
    let changed = "(e.rev > ?2 OR g.rev > ?2 OR (o.person_id = ?1 AND EXISTS (SELECT 1 FROM env_people h WHERE h.env_id = e.id AND h.rev > ?2)))";
    let mut all = c
        .prepare(&seen(&format!("{changed} ORDER BY e.rev")))?
        .query_map((person, rev), read)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut over = c.prepare("SELECT env_id, rev, at FROM env_people WHERE person_id = ?1 AND NOT allowed AND rev > ?2 ORDER BY rev, env_id")?;
    let over = over.query_map((person, rev), |r| {
        Ok(SyncedEnv { id: r.get(0)?, rev: r.get(1)?, updated_at: r.get(2)?, updated_by: String::new(), data: None, access: None })
    })?;
    for gone in over {
        all.push(gone?);
    }
    Ok(all)
}

/// Give everything in `now` that differs from what is recorded a new revision, and what is gone a tombstone. What nobody has
/// yet becomes `by`'s, or the server owner's when nobody asked for it (someone changed the file by hand).
fn record_on(c: &mut Connection, now: &[EnvHost], by: Option<&Person>) -> rusqlite::Result<()> {
    let tx = c.transaction()?;
    let handle = by.map_or("mango-cloud", |p| p.handle.as_str());
    for h in now {
        let sql = "INSERT OR IGNORE INTO env_owners (env_id, person_id)
                   SELECT ?1, person FROM (SELECT COALESCE(?2, (SELECT id FROM people WHERE role = 'owner')) AS person) WHERE person IS NOT NULL";
        tx.execute(sql, (&h.id, by.map(|p| &p.id)))?;
    }
    let before = tx
        .prepare("SELECT id, data FROM env_sync")?
        .query_map([], |r| Ok((r.get(0)?, read_data(r, 1)?)))?
        .collect::<rusqlite::Result<Vec<(String, Option<EnvData>)>>>()?;
    let mut rev = people::counter(&tx)?;
    let mut write = |id: &str, data: Option<&EnvData>| {
        rev += 1;
        let data = data.map(|d| serde_json::to_string(d).expect("plain data"));
        tx.execute(
            "INSERT INTO env_sync (id, rev, updated_at, updated_by, data) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT (id) DO UPDATE SET rev = excluded.rev, updated_at = excluded.updated_at, updated_by = excluded.updated_by, data = excluded.data",
            (id, rev, now_ms(), handle, &data),
        )?;
        if data.is_none() {
            // Shared again some day, it is private again.
            tx.execute("UPDATE env_people SET allowed = 0, rev = ?2, at = ?3 WHERE env_id = ?1 AND allowed", (id, rev, now_ms()))?;
        }
        Ok::<_, rusqlite::Error>(())
    };
    let current: Vec<(&str, EnvData)> = now.iter().filter_map(|h| Some((h.id.as_str(), EnvData::of(h)?))).collect();
    for (id, data) in &current {
        if before.iter().find(|(b, _)| b == id).and_then(|(_, d)| d.as_ref()) != Some(data) {
            write(id, Some(data))?;
        }
    }
    for (gone, _) in before.iter().filter(|(b, data)| data.is_some() && !current.iter().any(|(id, _)| id == b)) {
        write(gone, None)?;
    }
    tx.commit()
}

/// Bring the revisions in step with the list. Call it with the list's lock held. `by`: who changed it.
pub(super) async fn record(state: &AppState, by: Option<&Person>) -> Result<(), String> {
    let (ctx, by) = (state.envs.0.ctx.clone(), by.cloned());
    state.db.run(move |c| record_on(c, &hosts::load(&ctx)?, by.as_ref()).map_err(|e| e.to_string())).await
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

async fn list(caller: Caller, State(state): State<AppState>, axum::extract::Query(q): axum::extract::Query<Since>) -> ApiResult<Value> {
    let _list = state.envs.0.list.lock().await;
    // Someone may have changed the file by hand, or restored it from a backup.
    record(&state, None).await.map_err(broken)?;
    let from = q.since.unwrap_or(0);
    let read = move |c: &mut Connection| {
        let rev = people::counter(c)?;
        // From another server, or from before this one was set back: everything again.
        Ok((rev, since(c, &caller.person.id, if from > rev { 0 } else { from })?))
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

async fn save(caller: Caller, State(state): State<AppState>, Path(id): Path<String>, body: axum::body::Bytes) -> Result<Response, ApiError> {
    valid_id(&id)?;
    let put: Put = serde_json::from_slice(&body).map_err(|e| ApiError::invalid(format!("This entry is not valid: {e}.")))?;
    // The body may have taken its time: who sent it is asked again.
    if !is_alive(&state, &caller).await {
        return Err(ApiError::unauthorized());
    }
    let me = caller.person;
    // A member can be let in to an environment, but brings none: this server would connect to whatever they name.
    if put.data.is_some() && !me.role.is_admin() {
        return Err(ApiError::forbidden());
    }
    // On its own task: whoever goes away in the middle leaves a whole change, not half of one.
    tokio::spawn(async move {
        {
            let _list = state.envs.0.list.lock().await;
            record(&state, None).await.map_err(broken)?;
            let (who, env) = (me.id.clone(), id.clone());
            let look = move |c: &mut Connection| {
                let taken = c.query_row("SELECT EXISTS (SELECT 1 FROM env_owners WHERE env_id = ?1)", [&env], |r| r.get::<_, bool>(0))?;
                Ok((taken, entry(c, &env, &who)?))
            };
            let (taken, now) = state.db.run(move |c| look(c).map_err(|e: rusqlite::Error| e.to_string())).await.map_err(broken)?;
            // Someone else's, whether they let this person in or not. One that is nobody's yet is new.
            if taken {
                people::may(&state, &me.id, &id, true).await?;
            }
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
                        })?;
                        // Back before this server had left the machine: it stays.
                        drop_from(&app.envs.0.leaving, &id)
                    };
                    tokio::task::spawn_blocking(change).await.map_err(broken)?.map_err(ApiError::invalid)?;
                }
            }
            record(&state, Some(&me)).await.map_err(broken)?;
        }
        let who = me.id.clone();
        match state.db.run(move |c| entry(c, &id, &who).map_err(|e| e.to_string())).await.map_err(broken)? {
            Some(now) => {
                if now.data.is_none() {
                    state.ended.send_modify(|n| *n += 1);
                    settle(&state, &me.id).await;
                }
                Ok(Json(now).into_response())
            }
            None => Err(people::not_there()),
        }
    })
    .await
    .map_err(broken)?
}

/// `env_host_remove`, as the dashboard calls it.
pub(super) async fn remove(state: &AppState, id: &str, by: &Person) -> Result<(), String> {
    {
        let _list = state.envs.0.list.lock().await;
        take_out(state, id).await?;
        record(state, Some(by)).await?;
    }
    state.ended.send_modify(|n| *n += 1);
    settle(state, &by.id).await;
    Ok(())
}

/// Take an entry off this server's list. How to reach it is kept until the keys this server put there are off ([`settle`]);
/// nothing else changes on the machine: the crate's own removal would end its shares too, which are not this server's to end.
async fn take_out(state: &AppState, id: &str) -> Result<(), String> {
    let envs = &state.envs.0;
    let Some(host) = hosts::load(&envs.ctx)?.into_iter().find(|h| h.id == id) else { return Ok(()) };
    if host.direct.is_some() {
        return hosts::env_host_remove(envs.ctx.clone(), id.into()).await;
    }
    hosts::update(&envs.leaving, |list| {
        list.retain(|h| h.id != id);
        list.push(host);
        Ok(())
    })?;
    drop_from(&envs.ctx, id)
}

fn drop_from(ctx: &Ctx, id: &str) -> Result<(), String> {
    hosts::update(ctx, |list| {
        list.retain(|h| h.id != id);
        Ok(())
    })
}

/* ---------- letting devices in ---------- */

/// `POST /api/sync/envs/{id}/access`: the asking device's public key goes onto the machine.
async fn access(caller: Caller, State(state): State<AppState>, Path(id): Path<String>) -> ApiResult<Value> {
    valid_id(&id)?;
    people::may(&state, &caller.person.id, &id, false).await?;
    let no_key = || ApiError::new(StatusCode::FORBIDDEN, "device_only", "Only a signed-in computer or phone with an SSH key can be let in to a machine.");
    let device = caller.device.clone().ok_or_else(no_key)?;
    let key = device_key(&state, &device).await.map_err(broken)?.ok_or_else(no_key)?;
    let ctx = state.envs.0.ctx.clone();
    let host = hosts::load(&ctx).map_err(broken)?.into_iter().find(|h| h.id == id && h.direct.is_none());
    let host = host.ok_or_else(people::not_there)?;
    if bare(&key) == bare(&state.envs.0.key.public) || host.machine.as_ref().is_some_and(|m| bare(&key) == bare(&m.public_key)) {
        // Revoking that device would take this server's own way in off the machine.
        return Err(ApiError::invalid("This is Mango Cloud's own key. Sign the device in with a key of its own."));
    }

    tokio::spawn(async move {
        // Written down first: a revoke in the meantime finds it, and one after a failure finds a key that may be there.
        note(&state, &host, &key).await?;
        keys::trust(&ctx, &host.id, &key, &format!("{}-{device}", caller.person.handle)).await?;
        let still = if is_alive(&state, &caller).await { people::may(&state, &caller.person.id, &host.id, false).await } else { Err(ApiError::unauthorized()) };
        if let Err(e) = still {
            // Whoever ended it may have looked before the key arrived.
            note(&state, &host, &key).await?;
            settle(&state, &caller.person.id).await;
            return Err(e);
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

/// Keys with no business on their machine any more: no device with the key belongs to someone who is in that environment, or
/// the environment is gone.
const DUE: &str = "NOT EXISTS (
  SELECT 1 FROM env_sync e JOIN env_owners o ON o.env_id = e.id JOIN devices d ON d.public_key = env_access.public_key JOIN people p ON p.id = d.person_id
  WHERE e.id = env_access.env_id AND e.data IS NOT NULL AND p.deleted_at IS NULL
    AND (p.id = o.person_id OR EXISTS (SELECT 1 FROM env_people g WHERE g.env_id = e.id AND g.person_id = p.id AND g.allowed)))";

/// How long a removed machine that never answers is still tried.
const GIVE_UP: Duration = Duration::from_secs(30 * 24 * 60 * 60);

/// One key to take off: environment, its name, the key.
type Key = (String, String, String);

fn read_key(r: &Row<'_>) -> rusqlite::Result<Key> {
    Ok((r.get(0)?, r.get(1)?, r.get(2)?))
}

/// Take the keys off that have no business on their machine any more. Answers the names of the machines it could not reach, as
/// `asked` may know them; they are tried again until they answer.
pub(crate) async fn settle(state: &AppState, asked: &str) -> Vec<String> {
    let mark = move |c: &mut Connection| {
        let sql = format!("UPDATE env_access SET revoked_at = ?1 WHERE revoked_at IS NULL AND {DUE} RETURNING env_id, env_name, public_key");
        let due = c.prepare(&sql)?.query_map([now_ms()], read_key)?.collect::<rusqlite::Result<Vec<_>>>();
        due
    };
    let missed = match state.db.run(move |c| mark(c).map_err(|e| e.to_string())).await {
        Ok(due) => take_off(state, due).await,
        Err(e) => {
            eprintln!("environments: {e}");
            return vec!["every machine".into()];
        }
    };
    leave(state).await;
    let asked = asked.to_string();
    let known = state.db.run(move |c| people::visible(c, &asked).map_err(|e| e.to_string())).await.unwrap_or_default();
    let mut names: Vec<String> =
        missed.into_iter().map(|(id, name)| if known.contains_key(&id) { name } else { "an environment of someone else".into() }).collect();
    names.sort();
    names.dedup();
    names
}

/// Someone was deleted: what was theirs leaves this server with them. Answers as [`settle`] does.
pub(crate) async fn forget_person(state: &AppState, asked: &str) -> Vec<String> {
    if let Err(e) = orphans(state).await {
        eprintln!("environments: {e}");
    }
    settle(state, asked).await
}

/// Take environments off the list whose owner is gone: nobody could ever see or remove them.
async fn orphans(state: &AppState) -> Result<(), String> {
    let _list = state.envs.0.list.lock().await;
    let sql = "SELECT o.env_id FROM env_owners o JOIN people p ON p.id = o.person_id WHERE p.deleted_at IS NOT NULL";
    let find = move |c: &mut Connection| c.prepare(sql)?.query_map([], |r| r.get(0))?.collect::<rusqlite::Result<Vec<String>>>();
    for id in state.db.run(move |c| find(c).map_err(|e| e.to_string())).await? {
        take_out(state, &id).await?;
    }
    record(state, None).await
}

/// What could not be done before, and whatever a crash left behind.
pub(super) async fn try_again(state: &AppState) {
    forget_person(state, "").await;
    let all = |c: &mut Connection| c.prepare("SELECT env_id, env_name, public_key FROM env_access WHERE revoked_at IS NOT NULL")?.query_map([], read_key)?.collect::<rusqlite::Result<Vec<_>>>();
    match state.db.run(move |c| all(c).map_err(|e| e.to_string())).await {
        Ok(due) => drop(take_off(state, due).await),
        Err(e) => eprintln!("environments: {e}"),
    }
    leave(state).await;
}

/// Where an environment is reached: on the list, or on the way out.
fn reach(state: &AppState, id: &str) -> Option<(Ctx, EnvHost)> {
    let envs = &state.envs.0;
    [&envs.ctx, &envs.leaving].into_iter().find_map(|ctx| Some((ctx.clone(), hosts::load(ctx).ok()?.into_iter().find(|h| h.id == id)?)))
}

/// Two entries that lead to the same account: two people may each have brought the same machine.
fn same_place(a: &EnvHost, b: &EnvHost) -> bool {
    let at = |h: &EnvHost| {
        let (user, host) = h.ssh.rsplit_once('@').unwrap_or(("", &h.ssh));
        (h.machine.is_none().then(|| user.to_string()), host.trim_end_matches('.').to_ascii_lowercase(), h.port.unwrap_or(22))
    };
    at(a) == at(b)
}

/// The other listed entries that lead where `host` does.
fn beside(state: &AppState, host: &EnvHost) -> Vec<EnvHost> {
    let all = hosts::load(&state.envs.0.ctx).unwrap_or_default();
    all.into_iter().filter(|h| h.id != host.id && h.direct.is_none() && same_place(h, host)).collect()
}

async fn untrust(ctx: &Ctx, id: &str, key: &str) -> Result<(), String> {
    tokio::time::timeout(Duration::from_secs(20), keys::untrust(ctx, id, key)).await.unwrap_or_else(|_| Err("it did not answer".into()))
}

/// Take these keys off. The environments where one is left, with their names.
async fn take_off(state: &AppState, due: Vec<Key>) -> Vec<(String, String)> {
    let mut machines: BTreeMap<String, (String, Vec<String>)> = BTreeMap::new();
    for (id, name, key) in due {
        machines.entry(id).or_insert_with(|| (name, Vec::new())).1.push(key);
    }
    let each = machines.into_iter().map(|(id, (name, keys))| async move {
        let to = reach(state, &id);
        for key in keys {
            // Nobody knows where it was: nothing to be done there.
            if let Some((ctx, host)) = &to {
                if !wanted(state, host, &key).await {
                    // One that does not answer has no need to be asked for every key.
                    if untrust(ctx, &id, &key).await.is_err() {
                        return Some((id, name));
                    }
                }
            }
            // Unless it was let in again meanwhile.
            let sql = "DELETE FROM env_access WHERE env_id = ?1 AND public_key = ?2 AND revoked_at IS NOT NULL";
            let id = id.clone();
            let _ = state.db.run(move |c| c.execute(sql, (id, key)).map_err(|e| e.to_string())).await;
        }
        None
    });
    futures_util::future::join_all(each).await.into_iter().flatten().collect()
}

/// Whether the key is on the same machine for another environment as well.
async fn wanted(state: &AppState, host: &EnvHost, key: &str) -> bool {
    let (others, key) = (beside(state, host), key.to_string());
    if others.is_empty() {
        return false;
    }
    let find = move |c: &mut Connection| {
        let mut row = c.prepare("SELECT 1 FROM env_access WHERE env_id = ?1 AND public_key = ?2 AND revoked_at IS NULL")?;
        for h in &others {
            if row.exists((&h.id, &key))? {
                return Ok(true);
            }
        }
        Ok(false)
    };
    // Not knowing, it stays: the next try may tell.
    state.db.run(move |c| find(c).map_err(|e: rusqlite::Error| e.to_string())).await.unwrap_or(true)
}

/// Leave the machines of removed entries: once everyone's keys are off, this server's own goes.
async fn leave(state: &AppState) {
    let envs = &state.envs.0;
    let going = hosts::load(&envs.leaving).unwrap_or_default();
    if going.is_empty() {
        return;
    }
    let each = going.into_iter().map(|host| async move {
        let id = host.id.clone();
        let look = move |c: &mut Connection| {
            let keys: bool = c.query_row("SELECT EXISTS (SELECT 1 FROM env_access WHERE env_id = ?1)", [&id], |r| r.get(0))?;
            let removed: Option<i64> = c.query_row("SELECT updated_at FROM env_sync WHERE id = ?1 AND data IS NULL", [&id], |r| r.get(0)).optional()?;
            Ok((keys, removed))
        };
        let Ok((keys, removed)) = state.db.run(move |c| look(c).map_err(|e: rusqlite::Error| e.to_string())).await else { return };
        let given_up = removed.is_some_and(|at| now_ms() - at > GIVE_UP.as_millis() as i64);
        // A machine added here has a key of its own; one that came from another computer has the server's.
        let own = |h: &EnvHost| h.machine.as_ref().map_or(envs.key.public.clone(), |m| bare(&m.public_key));
        let shared = beside(state, &host).iter().any(|h| own(h) == own(&host));
        if !given_up {
            if keys {
                return;
            }
            if !shared {
                if let Err(e) = untrust(&envs.leaving, &host.id, &own(&host)).await {
                    eprintln!("environments: this server's key is still on {}: {e}", host.name);
                    return;
                }
            }
        }
        let gone = host.id.clone();
        let _ = state.db.run(move |c| c.execute("DELETE FROM env_access WHERE env_id = ?1 AND revoked_at IS NOT NULL", [gone]).map_err(|e| e.to_string())).await;
        if let Err(e) = drop_from(&envs.leaving, &host.id) {
            eprintln!("environments: {e}");
        }
        // Back on the list meanwhile, it still needs its key.
        let back = hosts::load(&envs.ctx).is_ok_and(|l| l.iter().any(|h| h.id == host.id));
        if let (false, Some(m), Ok(dir)) = (back, &host.machine, envs.ctx.data_dir()) {
            let file = dir.join("env-keys").join(&host.id);
            if std::path::Path::new(&m.key_file) == file {
                let _ = std::fs::remove_file(file);
            }
        }
    });
    futures_util::future::join_all(each).await;
}
