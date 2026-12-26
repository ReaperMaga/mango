//! Keeps `loreserver` as it should be. One task owns the process, so there is never a second one by accident; a lock on the
//! folder keeps another Mango Server away from it.

use std::path::Path;
use std::process::{Command, ExitStatus};
use std::time::{Duration, Instant};

use serde_json::Value;
use tokio::sync::{mpsc, oneshot, watch};

use super::child::{self, Child};
use super::{dir, install, may_order, save, saved, url, LoreState, Saved};
use crate::auth::{now_ms, Caller};
use crate::files::{private_dir, write_private};
use crate::state::AppState;
use crate::tls::CertFiles;

type Done = oneshot::Sender<Result<(), String>>;

pub enum Order {
    /// Installs the pinned release, or updates to it, and starts it.
    Install(Done),
    Start(Done),
    Stop(Done),
    Restart(Done),
    Port { port: u16, done: Done },
    Remove { delete_data: bool, done: Done },
}

/// For a stop someone asked for. The program's own end has less: main waits 20 seconds.
const STOP_PATIENCE: Duration = Duration::from_secs(30);
const END_PATIENCE: Duration = Duration::from_secs(15);
/// A start that has not answered by then has failed.
const START_PATIENCE: Duration = Duration::from_secs(90);
const LOOK_EVERY: Duration = Duration::from_millis(300);
/// This many starts in a row that did not last are enough.
const MAX_FAILURES: u32 = 8;
/// Running this long makes a start a good one.
const LASTED: Duration = Duration::from_secs(120);

pub async fn run(state: AppState, inbox: mpsc::Receiver<(Caller, Order)>) {
    let saved = state.db.run(|c| saved(c).map_err(|e| e.to_string())).await.unwrap_or_else(|e| {
        eprintln!("lore: {e}");
        Saved { version: None, port: 41337, wanted: false }
    });
    let certs = state.certs.subscribe();
    let mut this = Supervisor { saved, certs, state, child: None, started: Instant::now(), answers: false, failures: 0, look_at: None, lock: None, cert: None };
    this.resting();
    if this.saved.wanted && this.saved.version.is_some() {
        this.begin();
    }
    this.follow(inbox).await;
}

struct Supervisor {
    state: AppState,
    saved: Saved,
    child: Option<Child>,
    /// When the child was started, and whether it has answered since.
    started: Instant,
    answers: bool,
    failures: u32,
    /// When to look again: whether the child answers, or whether it can be started now.
    look_at: Option<tokio::time::Instant>,
    certs: watch::Receiver<Option<CertFiles>>,
    /// The certificate the child was started with.
    cert: Option<u64>,
    lock: Option<std::fs::File>,
}

impl Supervisor {
    async fn follow(&mut self, mut inbox: mpsc::Receiver<(Caller, Order)>) {
        let shutdown = self.state.shutdown.clone();
        loop {
            let exited = async {
                match &mut self.child {
                    Some(child) => child.exited().await,
                    None => std::future::pending().await,
                }
            };
            let look = async {
                match self.look_at {
                    Some(at) => tokio::time::sleep_until(at).await,
                    None => std::future::pending().await,
                }
            };
            // `Certs::none()` keeps its sender inside the state, so this never spins on a closed channel; if it did close, wait.
            let certificate = async {
                if self.certs.changed().await.is_err() {
                    std::future::pending::<()>().await;
                }
            };
            tokio::select! {
                biased;
                () = shutdown.cancelled() => {
                    if let Some(child) = self.child.take() {
                        child.stop(END_PATIENCE).await;
                    }
                    return;
                }
                status = exited => self.has_exited(status),
                order = inbox.recv() => match order {
                    Some((admin, order)) => {
                        // It may have waited behind another. Dropped unanswered, `order` in lore.rs finds out why.
                        if may_order(&self.state, admin).await.is_ok() {
                            self.obey(order).await;
                        }
                    }
                    None => return,
                },
                () = certificate => {
                    let now = self.certs.borrow_and_update().as_ref().map(|c| c.generation);
                    if self.child.is_some() && now.is_some() && now != self.cert {
                        self.note("There is a new certificate: restarting the Lore server with it");
                        self.halt().await;
                        self.begin();
                    } else if self.child.is_none() && self.look_at.is_some() {
                        self.look_in(Duration::ZERO);
                    }
                }
                () = look => {
                    self.look_at = None;
                    if self.child.is_some() { self.look().await } else { self.launch().await }
                }
            }
        }
    }

    fn note(&self, line: &str) {
        self.state.lore.0.log.add(format!("Mango Server: {line}"));
    }

    fn look_in(&mut self, wait: Duration) {
        self.look_at = Some(tokio::time::Instant::now() + wait);
    }

    /// Show what is there when nothing goes on.
    fn resting(&mut self) {
        let state = if self.saved.version.is_some() { LoreState::Stopped } else { LoreState::Absent };
        self.show(state, None);
    }

    fn show(&self, state: LoreState, problem: Option<String>) {
        let url = self.saved.version.is_some().then(|| url(&self.state, self.saved.port));
        self.state.lore.change(|s| {
            s.state = state;
            s.problem = problem;
            s.version = self.saved.version.clone();
            s.port = self.saved.port;
            s.url = url;
            s.progress = None;
            if state != LoreState::Running {
                s.started_at = None;
            }
        });
    }

    /// Start as soon as possible; the loop does it.
    fn begin(&mut self) {
        self.failures = 0;
        self.show(LoreState::Starting, None);
        self.look_in(Duration::ZERO);
    }

    async fn halt(&mut self) {
        self.look_at = None;
        if let Some(child) = self.child.take() {
            child.stop(STOP_PATIENCE).await;
        }
    }

    async fn obey(&mut self, order: Order) {
        let not_there = || Err("There is no Lore server here yet. Install it first.".to_string());
        match order {
            Order::Install(done) => {
                let old = self.state.lore.status();
                self.state.lore.change(|s| {
                    s.state = LoreState::Installing;
                    s.problem = None;
                });
                let _ = done.send(Ok(()));
                self.install(old).await;
            }
            Order::Start(done) => {
                let answer = if self.saved.version.is_none() { not_there() } else { self.want(true).await };
                if answer.is_ok() && self.child.is_none() {
                    self.begin();
                }
                let _ = done.send(answer);
            }
            Order::Stop(done) => {
                let answer = self.want(false).await;
                self.halt().await;
                self.resting();
                let _ = done.send(answer);
            }
            Order::Restart(done) => {
                let answer = if self.saved.version.is_none() { not_there() } else { self.want(true).await };
                if answer.is_ok() {
                    self.show(LoreState::Starting, None);
                    self.halt().await;
                    self.begin();
                }
                let _ = done.send(answer);
            }
            Order::Port { port, done } => {
                let changed = port != self.saved.port;
                self.saved.port = port;
                let answer = save(&self.state, &self.saved).await;
                let live = self.child.is_some() || self.look_at.is_some();
                if changed && live {
                    self.halt().await;
                    self.begin();
                } else if changed {
                    self.resting();
                }
                let _ = done.send(answer);
            }
            Order::Remove { delete_data, done } => {
                self.halt().await;
                let answer = self.remove(delete_data).await;
                self.resting();
                let _ = done.send(answer);
            }
        }
    }

    async fn want(&mut self, wanted: bool) -> Result<(), String> {
        self.saved.wanted = wanted;
        save(&self.state, &self.saved).await
    }

    async fn install(&mut self, old: super::LoreStatus) {
        let lore = dir(&self.state);
        let shutdown = self.state.shutdown.clone();
        let result = tokio::select! {
            result = async { private_dir(&lore)?; install::install(&self.state, &lore).await } => result,
            () = shutdown.cancelled() => return,
        };
        let version = match result {
            Ok(version) => version,
            Err(problem) => {
                self.note(&problem);
                // What ran before runs on.
                let state = if old.state == LoreState::Absent { LoreState::Failed } else { old.state };
                self.show(state, Some(problem));
                return;
            }
        };
        self.halt().await;
        self.saved.version = Some(version.clone());
        if let Err(e) = self.want(true).await {
            self.show(LoreState::Failed, Some(e));
            return;
        }
        install::tidy(&lore, Some(&version));
        self.begin();
    }

    async fn remove(&mut self, delete_data: bool) -> Result<(), String> {
        let lore = dir(&self.state);
        self.locked(&lore)?;
        child::end_leftovers(&lore.join("bin"), &self.state.lore.0.log).await?;
        self.saved.version = None;
        self.want(false).await?;
        install::tidy(&lore, None);
        let mut gone = vec!["config/mango.toml", "tmp"];
        if delete_data {
            gone.push("store");
        }
        for name in gone {
            let path = lore.join(name);
            let result = if path.is_dir() { std::fs::remove_dir_all(&path) } else { std::fs::remove_file(&path) };
            match result {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(format!("Could not delete {}: {e}", path.display())),
                _ => {}
            }
        }
        Ok(())
    }

    /// Only one Mango Server may have this folder's Lore server. Held until the program ends.
    fn locked(&mut self, lore: &Path) -> Result<(), String> {
        if self.lock.is_none() {
            private_dir(lore)?;
            let file = std::fs::File::create(lore.join("lock")).map_err(|e| format!("Could not lock {}: {e}", lore.display()))?;
            file.try_lock().map_err(|_| "Another Mango Server is using this data folder.".to_string())?;
            self.lock = Some(file);
        }
        Ok(())
    }

    /// Something outside is missing: keep looking for it, however long it takes.
    fn wait_for(&mut self, problem: String) {
        if self.state.lore.status().problem.as_ref() != Some(&problem) {
            self.note(&problem);
        }
        self.show(LoreState::Starting, Some(problem));
        self.look_in(Duration::from_secs(10));
    }

    fn give_up(&mut self, problem: String) {
        self.note(&problem);
        self.look_at = None;
        self.show(LoreState::Failed, Some(problem));
    }

    /// A start or a run that did not last. Try again after a while that doubles, but not for ever.
    fn failed(&mut self, problem: String) {
        self.failures += 1;
        if self.failures >= MAX_FAILURES {
            return self.give_up(format!("The Lore server did not start {MAX_FAILURES} times in a row. {problem}"));
        }
        let wait = Duration::from_secs(1 << (self.failures - 1).min(6));
        self.note(&format!("{problem} Starting it again in {} seconds.", wait.as_secs()));
        self.show(LoreState::Starting, Some(problem));
        self.look_in(wait);
    }

    fn has_exited(&mut self, status: ExitStatus) {
        self.child = None;
        if self.answers && self.started.elapsed() > LASTED {
            self.failures = 0;
        }
        let why = self.state.lore.0.log.last_error().map(|l| format!(" Its last word: {l}")).unwrap_or_default();
        self.failed(format!("The Lore server ended by itself ({status}).{why}"));
    }

    async fn launch(&mut self) {
        let Some(version) = self.saved.version.clone() else { return };
        let lore = dir(&self.state);
        let own = std::fs::read_to_string(lore.join("config/local.toml")).unwrap_or_default();
        let own_certificate = has_certificate(&own);
        let cert = self.certs.borrow_and_update().clone();
        if self.state.config.is_https() && cert.is_none() && !own_certificate {
            let problem = if self.state.config.behind_proxy {
                "Lore needs a certificate of its own here, because a proxy does HTTPS for Mango Server. Name one in lore/config/local.toml under [server.quic.certificate] and [server.grpc.certificate]."
            } else {
                "Waiting for this server's HTTPS certificate, which Lore uses too."
            };
            return self.wait_for(problem.into());
        }
        if let Err(problem) = issuer_answers(&self.state).await {
            return self.wait_for(problem);
        }
        if let Err(problem) = self.prepare(&lore, cert.as_ref().filter(|_| !own_certificate)).await {
            return self.failed(problem);
        }
        // After `prepare`, which ends a server of ours that was left over. With an address of the owner's own, Lore has to find out.
        if !names_host(&own) && port_is_taken(host(&self.state), self.saved.port) {
            return self.wait_for(format!(
                "Port {} is already used by another program on this server. Stop that program or pick another port.",
                self.saved.port
            ));
        }
        let mut command = Command::new(install::binary(&lore, &version));
        // Nothing of ours reaches it: `LORE__…` variables would change its settings.
        command.env_clear().env("HOME", &lore).env("TMPDIR", lore.join("tmp")).env("RUST_LOG", "info").current_dir(&lore);
        for name in ["SSL_CERT_FILE", "SSL_CERT_DIR"] {
            if let Some(value) = std::env::var_os(name) {
                command.env(name, value);
            }
        }
        command.arg("--config").arg(lore.join("config")).args(["--env", "mango"]);
        self.cert = cert.map(|c| c.generation);
        match child::spawn(command, &self.state.lore.0.log).await {
            Ok(child) => {
                self.child = Some(child);
                self.started = Instant::now();
                self.answers = false;
                self.look_in(LOOK_EVERY);
            }
            Err(problem) => self.failed(problem),
        }
    }

    async fn prepare(&mut self, lore: &Path, cert: Option<&CertFiles>) -> Result<(), String> {
        self.locked(lore)?;
        child::end_leftovers(&lore.join("bin"), &self.state.lore.0.log).await?;
        for name in ["config", "store", "tmp"] {
            private_dir(&lore.join(name))?;
        }
        write_private(&lore.join("config/mango.toml"), settings(&self.state, self.saved.port, lore, cert).as_bytes())?;
        let local = lore.join("config/local.toml");
        if !local.exists() {
            write_private(&local, LOCAL.as_bytes())?;
        }
        Ok(())
    }

    /// Whether the child answers yet.
    async fn look(&mut self) {
        let answers = tokio::time::timeout(Duration::from_secs(2), tokio::net::TcpStream::connect(("127.0.0.1", self.saved.port))).await;
        if matches!(answers, Ok(Ok(_))) {
            self.answers = true;
            self.show(LoreState::Running, None);
            self.state.lore.change(|s| s.started_at = Some(now_ms()));
        } else if self.started.elapsed() > START_PATIENCE {
            self.halt().await;
            self.failed("The Lore server started but did not answer.".into());
        } else {
            self.look_in(LOOK_EVERY);
        }
    }
}

/// Lore's server reads our discovery document from the public address before it starts, and gives up without it. So does every
/// CLI. Look first, and say so in words.
async fn issuer_answers(state: &AppState) -> Result<(), String> {
    let issuer = crate::oidc::issuer(state);
    let look = async {
        let client = reqwest::Client::builder().timeout(Duration::from_secs(10)).build()?;
        client.get(format!("{issuer}/.well-known/openid-configuration")).send().await?.error_for_status()?.json::<Value>().await
    };
    match look.await {
        Ok(document) if document["issuer"] == issuer.as_str() => Ok(()),
        Ok(_) => Err(format!("{} is answered by another server, not by this one. Check where its name points.", state.config.public_url)),
        Err(e) => {
            let e = e.without_url();
            // reqwest's own text says only that it failed; the reasons are behind it.
            let mut why = e.to_string();
            let mut source = std::error::Error::source(&e);
            while let Some(s) = source {
                why = format!("{why}: {s}");
                source = s.source();
            }
            Err(format!("This server can't reach itself at {} yet, which Lore needs to check sign-ins: {why}", state.config.public_url))
        }
    }
}

/// Whether the owner's own settings name a certificate.
fn has_certificate(local: &str) -> bool {
    local.lines().map(str::trim).any(|l| l.starts_with("[server.quic.certificate]"))
}

/// Whether the owner's own settings make Lore listen on another address.
fn names_host(local: &str) -> bool {
    local.lines().filter_map(|l| l.split_once('=')).any(|(key, _)| key.trim().trim_matches('"').rsplit('.').next() == Some("host"))
}

/// Whether something else has the port. Lore needs it twice: UDP for content, TCP for the rest. Its own words for it are
/// "transport error". Any other trouble with the port is left for Lore to report.
fn port_is_taken(host: &str, port: u16) -> bool {
    let tcp = std::net::TcpListener::bind((host, port)).map(drop);
    let udp = std::net::UdpSocket::bind((host, port)).map(drop);
    [tcp, udp].into_iter().any(|r| r.is_err_and(|e| e.kind() == std::io::ErrorKind::AddrInUse))
}

/// Where Lore listens. Plain HTTP means loopback: then Lore has no certificate either, and stays there too.
fn host(state: &AppState) -> &'static str {
    if state.config.is_https() {
        "0.0.0.0"
    } else {
        "127.0.0.1"
    }
}

/// A string as TOML has it: JSON's escapes are a part of TOML's.
fn quoted(s: impl AsRef<str>) -> String {
    Value::from(s.as_ref()).to_string()
}

pub(super) const LOCAL: &str = "\
# Your own settings for this Lore server: they load after mango.toml and win over it.
# Mango Server wrote this file once and never changes it. Restart Lore in the dashboard after a change.
# The port is set in the dashboard, not here.
";

pub(super) fn settings(state: &AppState, port: u16, lore: &Path, cert: Option<&CertFiles>) -> String {
    let host = host(state);
    let store = quoted(lore.join("store").to_string_lossy());
    let certificate = match cert.filter(|_| state.config.is_https()) {
        Some(c) => {
            let files = format!("cert_file = {}\npkey_file = {}\n", quoted(c.cert.to_string_lossy()), quoted(c.key.to_string_lossy()));
            format!("\n[server.quic.certificate]\n{files}\n[server.grpc.certificate]\n{files}")
        }
        None => String::new(),
    };
    format!(
        r#"# Written by Mango Server before every start. Put your own settings in local.toml next to this file:
# it loads after it, and Mango Server never changes it.

[server.quic]
host = "{host}"
port = {port}

[server.grpc]
host = "{host}"
port = {port}

[server.http]
enabled = false
{certificate}
# People sign in through Mango Server. Everyone there may read and write; its admins may also protect branches,
# push to protected ones, delete any repository and obliterate content.
[server.auth]
jwt_issuer = {issuer}
jwt_audience = [{audience}]
jwt_typ = "at+jwt"
permission_claim = "lore"
baseline_access = "reachable"

[server.auth.oidc]
client_id = "{client}"

[immutable_store]
mode = "local"

[mutable_store]
mode = "local"

[lock_store]
mode = "local"

# Lore answers a push before it is on the disk, and writes after this many seconds (10 unless told). Killed in between,
# it forgets the push. Content goes first, so a branch never points at something that was not written.
[immutable_store.local]
path = {store}
flush_delay_seconds = 1

[mutable_store.local]
path = {store}
flush_delay_seconds = 2

[topology]
provider = "none"

[notification]
mode = "local"

[telemetry.logger]
format = "text"
"#,
        issuer = quoted(crate::oidc::issuer(state)),
        audience = quoted(crate::oidc::audience(state)),
        client = crate::oidc::CLIENT_ID,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_of_the_owners_own_is_noticed() {
        assert!(!names_host(LOCAL));
        assert!(!names_host("[server.quic]\n# host = \"10.0.0.1\"\nhostname = \"a\""));
        assert!(names_host("[server.quic]\nhost = \"10.0.0.1\""));
        assert!(names_host("server.grpc.host=\"10.0.0.1\""));
    }
}
