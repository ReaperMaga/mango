//! Environments for the dashboard and signed-in devices, admins only: `/api/call` runs the shared crate's commands,
//! `/api/events` carries their terminals, [`sync`] is the list computers share.
//!
//! This is where a request becomes a shell on someone's machine. A terminal belongs to the sign-in that opened it: nobody
//! else hears it, writes to it, or learns that it is there, and it ends with that sign-in.

mod sync;
#[cfg(test)]
mod tests;

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path as UrlPath, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::{get, post};
use axum::{Json, Router};
use mango_envs::{ssh, token, Ctx};
use serde_json::{json, Value};
use tokio::sync::mpsc;

use crate::api::{ApiError, ApiResult};
use crate::auth::{is_alive, Admin, Caller};
use crate::files::{private_dir, write_private};
use crate::state::{AppState, Config};

pub use sync::{forget_device, SCHEMA};

/// Messages a slow browser may be behind before it is waited for.
const BEHIND: usize = 512;
/// How long a terminal waits for such a browser before letting go of it. It connects again.
const PATIENCE: Duration = Duration::from_secs(10);
/// What is kept of a terminal nobody listens to at the moment (a page being reloaded), in bytes.
const KEPT: usize = 1 << 20;
/// A terminal nobody has listened to for this long is ended: long installs go on when the page is closed.
const ABANDONED: Duration = Duration::from_secs(4 * 60 * 60);
const PING: Duration = Duration::from_secs(20);

/// The environments of this server. Cheap to clone; every clone is the same one.
#[derive(Clone)]
pub struct Envs(Arc<Inner>);

struct Inner {
    ctx: Ctx,
    hub: Hub,
    key: ServerKey,
    /// Held while the list is changed, so revisions follow it one by one.
    list: tokio::sync::Mutex<()>,
}

/// This server's own SSH key.
struct ServerKey {
    file: PathBuf,
    /// `ssh-ed25519 AAAA…`, without a comment.
    public: String,
}

/// What the shared crate knows of the program around it.
struct ServerShell {
    dir: PathBuf,
    hub: Hub,
}

impl mango_envs::Shell for ServerShell {
    fn data_dir(&self) -> Result<PathBuf, String> {
        Ok(self.dir.clone())
    }
    fn emit(&self, event: &str, payload: Value) {
        self.hub.emit(event, payload);
    }
    fn version(&self) -> &str {
        env!("CARGO_PKG_VERSION")
    }
}

impl Envs {
    pub fn new(config: &Config) -> Result<Self, String> {
        let dir = config.data_dir.join("environments");
        private_dir(&dir)?;
        let key = prepare_ssh(&config.data_dir.join("ssh"), &config.host())?;
        let hub = Hub::default();
        let ctx = Ctx::new(ServerShell { dir, hub: hub.clone() });
        Ok(Self(Arc::new(Inner { ctx, hub, key, list: Default::default() })))
    }

    /// The line that lets this server in, for a machine's `authorized_keys`.
    pub fn public_key(&self) -> String {
        format!("{} mango-server", self.0.key.public)
    }

    /// End every terminal.
    pub fn shutdown(&self) {
        self.0.ctx.shutdown();
    }
}

/// This server's SSH settings, in a folder of their own: a key made on the first start, and the machines' host keys. ssh reads
/// these and no other settings on this computer.
fn prepare_ssh(dir: &Path, host: &str) -> Result<ServerKey, String> {
    private_dir(dir)?;
    let (key, public, known, config) = (dir.join("id_ed25519"), dir.join("id_ed25519.pub"), dir.join("known_hosts"), dir.join("config"));
    if !key.exists() {
        let seed = token::new_seed()?;
        let comment = format!("mango-server@{host}");
        // The public half first: with the private one there, both are.
        write_private(&public, format!("{}\n", token::public_line(&seed, &comment)?).as_bytes())?;
        write_private(&key, token::openssh_private_key(&seed, &comment)?.as_bytes())?;
    }
    let line = std::fs::read_to_string(&public).map_err(|e| format!("Could not read {}: {e}", public.display()))?;
    let blob = line.split(' ').nth(1).map(str::trim).filter(|b| line.starts_with("ssh-ed25519 ") && token::valid_host_key(b));
    let blob = blob.ok_or_else(|| format!("{} does not hold this server's public key.", public.display()))?;
    if [&key, &known].iter().any(|p| p.to_string_lossy().contains(['"', '\n', '%', '$'])) {
        return Err(format!("ssh can't work with a folder named {}.", dir.display()));
    }
    // No escape character: `~C` in a dashboard terminal would open port forwards from this server's own network.
    // accept-new: a machine's key is taken on the first connection and must stay the same from then on.
    let text = format!(
        "# Written by Mango Server on every start.\nHost *\n  IdentityFile \"{}\"\n  IdentitiesOnly yes\n  UserKnownHostsFile \"{}\"\n  \
         GlobalKnownHostsFile /dev/null\n  StrictHostKeyChecking accept-new\n  HashKnownHosts no\n  ForwardAgent no\n  EscapeChar none\n",
        key.display(),
        known.display()
    );
    write_private(&config, text.as_bytes())?;
    ssh::use_config(config);
    Ok(ServerKey { file: key, public: format!("ssh-ed25519 {blob}") })
}

/* ---------- terminals and who hears them ---------- */

struct Terminal {
    /// Who opened it. None for the moment between its start and its command's answer.
    owner: Option<Caller>,
    /// What nobody has heard yet.
    kept: VecDeque<String>,
    size: usize,
    ended: bool,
    /// Since when nobody listens.
    alone: Instant,
}

struct Socket {
    session: String,
    out: mpsc::Sender<String>,
}

#[derive(Default)]
struct Room {
    terminals: HashMap<String, Terminal>,
    sockets: HashMap<u64, Socket>,
}

#[derive(Clone, Default)]
struct Hub(Arc<Mutex<Room>>);

impl Room {
    fn listeners(&self, session: &str) -> Vec<(u64, mpsc::Sender<String>)> {
        self.sockets.iter().filter(|(_, s)| s.session == session).map(|(id, s)| (*id, s.out.clone())).collect()
    }
}

impl Hub {
    fn room(&self) -> MutexGuard<'_, Room> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// An event of the shared crate. It comes on the terminal's own thread, which may wait: that slows down the terminal, as a
    /// slow screen would.
    fn emit(&self, event: &str, payload: Value) {
        let Some(id) = payload.get("id").and_then(Value::as_str).filter(|_| event.starts_with("pty://")).map(str::to_string) else {
            eprintln!("environments: nobody can be told of {event}");
            return;
        };
        let text = json!({ "event": event, "payload": payload }).to_string();
        let listeners = {
            let mut room = self.room();
            let now = Instant::now();
            let terminal =
                room.terminals.entry(id.clone()).or_insert_with(|| Terminal { owner: None, kept: VecDeque::new(), size: 0, ended: false, alone: now });
            terminal.ended |= event == "pty://exit";
            let ended = terminal.ended;
            let session = terminal.owner.as_ref().map(|o| o.session.clone());
            let listeners = session.map(|s| room.listeners(&s)).unwrap_or_default();
            if listeners.is_empty() {
                let terminal = room.terminals.get_mut(&id).expect("just there");
                terminal.size += text.len();
                terminal.kept.push_back(text);
                // The end is worth more than the beginning.
                while terminal.size > KEPT && terminal.kept.len() > 1 {
                    terminal.size -= terminal.kept.pop_front().map_or(0, |t| t.len());
                }
                return;
            }
            if ended {
                room.terminals.remove(&id);
            }
            listeners
        };
        for (socket, out) in listeners {
            self.deliver(socket, &out, text.clone());
        }
    }

    /// Hand one message to a browser, waiting for a slow one for a while; then it is let go.
    fn deliver(&self, socket: u64, out: &mpsc::Sender<String>, mut text: String) {
        let started = Instant::now();
        loop {
            match out.try_send(text) {
                Ok(()) => return,
                Err(mpsc::error::TrySendError::Full(back)) if started.elapsed() < PATIENCE => {
                    text = back;
                    std::thread::sleep(Duration::from_millis(10));
                }
                // Dropping its sender ends the connection.
                Err(_) => {
                    self.room().sockets.remove(&socket);
                    return;
                }
            }
        }
    }

    /// A terminal's command answered: from here on it is this sign-in's.
    fn claim(&self, id: &str, owner: &Caller) {
        let mut room = self.room();
        let now = Instant::now();
        let terminal =
            room.terminals.entry(id.to_string()).or_insert_with(|| Terminal { owner: None, kept: VecDeque::new(), size: 0, ended: false, alone: now });
        terminal.owner = Some(owner.clone());
        Self::catch_up(&mut room, &owner.session);
    }

    /// Give a sign-in's listeners what they missed.
    fn catch_up(room: &mut Room, session: &str) {
        let listeners = room.listeners(session);
        if listeners.is_empty() {
            return;
        }
        room.terminals.retain(|_, t| {
            if t.owner.as_ref().is_none_or(|o| o.session != session) {
                return true;
            }
            while let Some(text) = t.kept.front() {
                // What does not fit now stays for the next time.
                if !listeners.iter().any(|(_, out)| out.try_send(text.clone()).is_ok()) {
                    return true;
                }
                t.size -= text.len();
                t.kept.pop_front();
            }
            !t.ended
        });
    }

    /// Whether the terminal is this sign-in's.
    fn owns(&self, id: &str, session: &str) -> bool {
        self.room().terminals.get(id).and_then(|t| t.owner.as_ref()).is_some_and(|o| o.session == session)
    }

    fn connect(&self, session: &str) -> (u64, mpsc::Receiver<String>) {
        static NEXT: AtomicU64 = AtomicU64::new(1);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let (out, heard) = mpsc::channel(BEHIND);
        let mut room = self.room();
        room.sockets.insert(id, Socket { session: session.to_string(), out });
        Self::catch_up(&mut room, session);
        (id, heard)
    }

    fn disconnect(&self, id: u64) {
        let mut room = self.room();
        let Some(gone) = room.sockets.remove(&id) else { return };
        if room.listeners(&gone.session).is_empty() {
            let now = Instant::now();
            for t in room.terminals.values_mut().filter(|t| t.owner.as_ref().is_some_and(|o| o.session == gone.session)) {
                t.alone = now;
            }
        }
    }

    /// Everyone who has a terminal, once each.
    fn owners(&self) -> Vec<Caller> {
        let room = self.room();
        let owners: HashMap<&str, &Caller> = room.terminals.values().filter_map(|t| t.owner.as_ref()).map(|o| (o.session.as_str(), o)).collect();
        owners.into_values().cloned().collect()
    }

    /// Take out the terminals `f` picks; their ids.
    fn take(&self, f: impl Fn(&Room, &Terminal) -> bool) -> Vec<String> {
        let mut room = self.room();
        let picked: Vec<String> = room.terminals.iter().filter(|(_, t)| f(&room, t)).map(|(id, _)| id.clone()).collect();
        for id in &picked {
            room.terminals.remove(id);
        }
        picked
    }
}

/// End the terminals of a sign-in that ended.
async fn end_terminals(state: &AppState, session: &str) {
    let ids = state.envs.0.hub.take(|_, t| t.owner.as_ref().is_some_and(|o| o.session == session));
    kill(state, ids).await;
}

async fn kill(state: &AppState, ids: Vec<String>) {
    for id in ids {
        let _ = mango_envs::pty::pty_kill(state.envs.0.ctx.clone(), id).await;
    }
}

/// Look after the terminals and what still has to be taken off machines, until the server stops.
pub fn start(state: &AppState) {
    let watched = state.clone();
    tokio::spawn(async move {
        let mut ended = watched.ended.subscribe();
        let mut tick = tokio::time::interval(Duration::from_secs(60));
        loop {
            tokio::select! {
                () = watched.shutdown.cancelled() => return,
                _ = ended.changed() => {}
                _ = tick.tick() => {}
            }
            let hub = &watched.envs.0.hub;
            for owner in hub.owners() {
                if !is_alive(&watched, &owner).await {
                    end_terminals(&watched, &owner.session).await;
                }
            }
            let abandoned = hub.take(|room, t| {
                let heard = t.owner.as_ref().is_some_and(|o| room.sockets.values().any(|s| s.session == o.session));
                // One whose command never answered is nobody's.
                !heard && t.alone.elapsed() > if t.owner.is_some() { ABANDONED } else { Duration::from_secs(5 * 60) }
            });
            kill(&watched, abandoned).await;
        }
    });
    let state = state.clone();
    tokio::spawn(async move {
        loop {
            tokio::select! {
                () = state.shutdown.cancelled() => return,
                () = tokio::time::sleep(Duration::from_secs(15 * 60)) => sync::try_again(&state).await,
            }
        }
    });
}

/* ---------- requests ---------- */

pub fn router() -> Router<AppState> {
    Router::new().route("/api/call/{command}", post(call)).route("/api/events", get(events)).merge(sync::router())
}

/// This server signs in with its own key only: a request can't make it use, or look for, another file here.
fn without_files(command: &str, args: &mut Value) {
    let within = match command {
        "env_host_save" => "host",
        "env_machine_add" => "input",
        "env_machine_look" => "access",
        _ => return,
    };
    if let Some(o) = args.get_mut(within).and_then(Value::as_object_mut) {
        o.insert("identityFile".into(), Value::Null);
    }
}

/// `POST /api/call/{command}`: what `call()` does in the app.
async fn call(Admin(caller): Admin, State(state): State<AppState>, UrlPath(command): UrlPath<String>, body: axum::body::Bytes) -> ApiResult<Value> {
    if !mango_envs::is_command(&command) {
        return Err(ApiError::new(StatusCode::NOT_FOUND, "not_found", "Mango Server has no such command."));
    }
    let mut args: Value = match body.is_empty() {
        true => json!({}),
        false => serde_json::from_slice(&body).map_err(|e| ApiError::invalid(format!("The arguments are not JSON: {e}.")))?,
    };
    // The arguments may have taken their time: who sent them is asked again.
    if !is_alive(&state, &caller).await {
        return Err(ApiError::unauthorized());
    }
    if command.starts_with("pty_") {
        let id = args.get("id").and_then(Value::as_str).unwrap_or_default();
        if !state.envs.0.hub.owns(id, &caller.session) {
            return Err(ApiError::new(StatusCode::NOT_FOUND, "not_found", "That terminal is not running."));
        }
    }
    without_files(&command, &mut args);
    // On its own task: a browser that goes away in the middle must not leave a terminal without an owner, or a changed
    // list without its revision.
    let work = async move {
        let envs = state.envs.0.clone();
        if command == "env_host_remove" {
            let id = args.get("id").and_then(Value::as_str).unwrap_or_default().to_string();
            return sync::remove(&state, &id, &caller.person.handle).await.map(|()| Value::Null);
        }
        let changes = matches!(command.as_str(), "env_host_save" | "env_machine_add");
        let _list = if changes { Some(envs.list.lock().await) } else { None };
        // Whatever opens a terminal takes its size, and answers its id.
        let opens = args.get("cols").is_some() && !command.starts_with("pty_");
        let answer = mango_envs::dispatch(&envs.ctx, &command, args).await?;
        if let Some(id) = answer.as_str().filter(|_| opens) {
            envs.hub.claim(id, &caller);
            // Signed out while it was starting.
            if !is_alive(&state, &caller).await {
                end_terminals(&state, &caller.session).await;
                return Err("You were signed out.".to_string());
            }
        }
        if changes {
            sync::record(&state, &caller.person.handle).await?;
        }
        Ok(answer)
    };
    let answer = tokio::spawn(work).await.map_err(|_| ApiError::internal())?;
    Ok(Json(answer?))
}

/// `GET /api/events`: this sign-in's terminals. [`Admin`] has refused other sites' pages already: an upgrade needs this server's
/// own `Origin` when it comes with a cookie.
async fn events(Admin(caller): Admin, State(state): State<AppState>, upgrade: WebSocketUpgrade) -> Response {
    // Nothing is read from it but its end.
    upgrade.max_message_size(4096).on_upgrade(move |socket| listen(state, caller, socket))
}

/// Why a connection ends, as the browser is told.
enum Over {
    Gone,
    SignedOut,
    Stopping,
    TooSlow,
}

async fn listen(state: AppState, caller: Caller, mut socket: WebSocket) {
    let hub = &state.envs.0.hub;
    let mut ended = state.ended.subscribe();
    let (id, mut heard) = hub.connect(&caller.session);
    let mut ping = tokio::time::interval(PING);
    let mut last_word = Instant::now();
    let over = loop {
        tokio::select! {
            text = heard.recv() => match text {
                None => break Over::TooSlow,
                Some(text) => match tokio::time::timeout(PATIENCE, socket.send(Message::text(text))).await {
                    Ok(Ok(())) => {}
                    Ok(Err(_)) => break Over::Gone,
                    Err(_) => break Over::TooSlow,
                },
            },
            word = socket.recv() => match word {
                None | Some(Err(_) | Ok(Message::Close(_))) => break Over::Gone,
                Some(Ok(_)) => last_word = Instant::now(),
            },
            _ = ended.changed() => if !is_alive(&state, &caller).await { break Over::SignedOut },
            _ = ping.tick() => {
                if last_word.elapsed() > PING * 3 {
                    break Over::Gone;
                }
                if !is_alive(&state, &caller).await {
                    break Over::SignedOut;
                }
                if !matches!(tokio::time::timeout(PATIENCE, socket.send(Message::Ping(Default::default()))).await, Ok(Ok(()))) {
                    break Over::Gone;
                }
            }
            () = state.shutdown.cancelled() => break Over::Stopping,
        }
    };
    hub.disconnect(id);
    let (code, reason) = match over {
        Over::Gone => return,
        Over::SignedOut => {
            end_terminals(&state, &caller.session).await;
            (4401, "signed out")
        }
        Over::Stopping => (1001, "stopping"),
        Over::TooSlow => (1013, "too slow"),
    };
    let close = Message::Close(Some(CloseFrame { code, reason: reason.into() }));
    let _ = tokio::time::timeout(Duration::from_secs(2), socket.send(close)).await;
}
