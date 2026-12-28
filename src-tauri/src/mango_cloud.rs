//! This computer as a client of a Mango Cloud someone runs (`server/`, docs/development/mango-cloud.md): signing it
//! in, what the server has, and the calls the page and the environments' sync make. Mango works fully without one.
//!
//! The token lives in the OS keychain under the app's identifier, like a provider's key (`providers.rs`), and goes
//! nowhere but to the server: not to a file, a log, a message or the webview, except the Planner's own token, which the
//! server makes for the plugin (`mango_cloud_planner`), and the Asset Browser's likewise. Every request is made here, over https (plain http only to this
//! computer), and never follows a redirect, which could carry the token elsewhere.
//!
//! What is not secret is in `mango-cloud.json`: the address, who signed in, this computer's public key and the sync's
//! notes, which belong to the page (`app/utils/serverEnvs.ts`) and are only kept here.

mod assets;
mod envs;
#[cfg(test)]
mod tests;

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use reqwest::{Method, StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};

pub use assets::*;
pub use envs::*;

const FILE: &str = "mango-cloud.json";
/// This computer's own key for the machines a server lets it in to, in Mango's key folder. One server at a time, one key.
const KEY_FILE: &str = "mango-cloud";
const SECRET: &str = "mango-cloud";
/// The answer is JSON about at most a few hundred environments.
const ANSWER_MAX: usize = 4 << 20;
const SYNC_MAX: usize = 4 << 20;

#[derive(Default)]
pub struct MangoCloudState {
    /// Held while `mango-cloud.json` changes.
    file: Mutex<()>,
    pending: Mutex<Option<Pending>>,
    assets: assets::AssetAccess,
}

/// A sign-in waiting to be allowed in the browser. The device code is a secret too: whoever has it gets the token.
#[derive(Clone)]
struct Pending {
    /// Tells this try from a later one: cancelling and starting again ends the wait of the first.
    id: String,
    url: String,
    device_code: String,
    seed: [u8; 32],
    interval: Duration,
    until: Instant,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Me {
    pub id: String,
    pub handle: String,
    pub name: String,
    pub role: String,
}

/// `mango-cloud.json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Saved {
    url: String,
    me: Me,
    device_id: String,
    /// `ssh-ed25519 AAAA…`, this computer's own.
    public_key: String,
    #[serde(default)]
    sync: Value,
}

/// What the page may know of it (`ServerAccount` in ipc.ts).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub url: String,
    pub me: Me,
    pub sync: Value,
}

impl From<Saved> for Account {
    fn from(s: Saved) -> Self {
        Account { url: s.url, me: s.me, sync: s.sync }
    }
}

/* ---------- what is saved ---------- */

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|d| d.join(FILE)).map_err(|e| format!("Could not locate the app data folder: {e}"))
}

fn load(app: &AppHandle) -> Result<Option<Saved>, String> {
    let file = file(app)?;
    match fs::read_to_string(&file) {
        // Damaged is not connected: signing in again puts it right.
        Ok(text) => Ok(serde_json::from_str(&text).ok()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not read {}: {e}", file.display())),
    }
}

fn save(app: &AppHandle, saved: &Saved) -> Result<(), String> {
    let file = file(app)?;
    let json = serde_json::to_string_pretty(saved).map_err(|e| e.to_string())?;
    mango_envs::join::write_private(&file, &json)
}

/// Change what is saved, under the lock; nothing when this computer is not connected.
fn update(app: &AppHandle, change: impl FnOnce(&mut Saved)) -> Result<(), String> {
    let state = app.state::<MangoCloudState>();
    let _guard = state.file.lock().unwrap_or_else(|e| e.into_inner());
    let Some(mut saved) = load(app)? else { return Ok(()) };
    change(&mut saved);
    save(app, &saved)
}

fn connected(app: &AppHandle) -> Result<Saved, String> {
    load(app)?.ok_or_else(|| "This computer is not connected to a Mango Cloud. Connect it in Settings > Mango Cloud.".into())
}

fn secret(app: &AppHandle) -> Result<keyring::Entry, String> {
    keyring::Entry::new(&app.config().identifier, SECRET).map_err(|e| crate::providers::keychain_error("open the keychain for the Mango Cloud sign-in", e))
}

fn token(app: &AppHandle) -> Result<Option<String>, String> {
    match secret(app)?.get_password() {
        Ok(t) => Ok(Some(t)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(crate::providers::keychain_error("read the Mango Cloud sign-in from the keychain", e)),
    }
}

/// Every window hears that the connection or the shared list changed.
fn changed(app: &AppHandle) {
    let _ = app.emit("mango-cloud://changed", ());
}

/* ---------- talking to it ---------- */

/// The server's origin from what was typed: `https://` when no scheme was, no path, and http only on this computer.
fn clean_url(typed: &str) -> Result<String, String> {
    let bad = "That is not an address. It looks like https://mango.example.com.".to_string();
    let typed = typed.trim();
    if typed.is_empty() || typed.len() > 300 || typed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(bad);
    }
    let whole = if typed.contains("://") { typed.to_string() } else { format!("https://{typed}") };
    let url = Url::parse(&whole).map_err(|_| bad.clone())?;
    if url.host_str().is_none_or(str::is_empty) {
        return Err(bad);
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Leave the user name and password out of the address: you sign in in the browser.".into());
    }
    if !safe(&url) {
        return Err("Use the server's https:// address. Plain http is only for one on this computer.".into());
    }
    Ok(url.origin().ascii_serialization())
}

/// https, or http to this very computer.
fn safe(url: &Url) -> bool {
    match url.scheme() {
        "https" => true,
        "http" => matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")),
        _ => false,
    }
}

#[derive(Debug)]
enum Fail {
    /// No answer, or one that is not Mango Cloud's.
    Offline(String),
    /// The token is not good any more: revoked, or the person is gone.
    SignedOut,
    Refused { status: StatusCode, message: String, body: Value },
}

impl From<Fail> for String {
    fn from(f: Fail) -> String {
        match f {
            Fail::Offline(m) => m,
            Fail::SignedOut => "Mango Cloud no longer knows this computer. Connect it again in Settings > Mango Cloud.".into(),
            Fail::Refused { message, .. } => message,
        }
    }
}

/// One server, with this computer's token once it has one.
#[derive(Clone)]
struct Http {
    client: reqwest::Client,
    url: String,
    token: Option<String>,
}

impl Http {
    fn new(url: &str, token: Option<String>) -> Result<Self, String> {
        if rustls::crypto::CryptoProvider::get_default().is_none() {
            #[allow(deprecated)] // its name changes in newer rustls
            let _ = rustls::crypto::ring::default_provider().install_default();
        }
        let client = reqwest::Client::builder()
            .user_agent(concat!("Mango/", env!("CARGO_PKG_VERSION")))
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            // Letting a computer in to a machine is an SSH connection from the server.
            .timeout(Duration::from_secs(60))
            .build()
            .map_err(|e| format!("Could not reach Mango Cloud: {e}"))?;
        Ok(Http { client, url: url.into(), token })
    }

    /// The connected server, with the token.
    async fn of(app: &AppHandle) -> Result<(Self, Saved), Fail> {
        let app = app.clone();
        let (saved, token) = blocking(move || Ok((connected(&app)?, token(&app)?))).await.map_err(Fail::Offline)?;
        let token = token.ok_or(Fail::SignedOut)?;
        Ok((Self::new(&saved.url, Some(token)).map_err(Fail::Offline)?, saved))
    }

    fn host(&self) -> &str {
        self.url.split_once("://").map_or(&self.url, |(_, h)| h)
    }

    /// A request to the server, with the token.
    fn request(&self, method: Method, path: &str) -> reqwest::RequestBuilder {
        let req = self.client.request(method, format!("{}{path}", self.url));
        match &self.token {
            Some(t) => req.header("Authorization", format!("Bearer {t}")),
            None => req,
        }
    }

    async fn ask(&self, method: Method, path: &str, body: Option<Value>) -> Result<Value, Fail> {
        let mut req = self.request(method, path).header("Accept", "application/json");
        if let Some(b) = &body {
            req = req.header("Content-Type", "application/json").body(b.to_string());
        }
        let mut res = req.send().await.map_err(|e| Fail::Offline(self.unreachable(&e)))?;
        let status = res.status();
        let bytes = self.short(&mut res).await?;
        if status.is_success() {
            return serde_json::from_slice(&bytes).map_err(|_| self.stranger());
        }
        Err(self.refused(status, &bytes))
    }

    /// The whole of an answer that is not a file.
    async fn short(&self, res: &mut reqwest::Response) -> Result<Vec<u8>, Fail> {
        let mut bytes = Vec::new();
        while let Some(chunk) = res.chunk().await.map_err(|_| Fail::Offline(format!("{}'s answer was cut off.", self.host())))? {
            if bytes.len() + chunk.len() > ANSWER_MAX {
                return Err(self.stranger());
            }
            bytes.extend_from_slice(&chunk);
        }
        Ok(bytes)
    }

    /// What an answer other than a success means.
    fn refused(&self, status: StatusCode, bytes: &[u8]) -> Fail {
        if status == StatusCode::UNAUTHORIZED && self.token.is_some() {
            return Fail::SignedOut;
        }
        // A proxy's error page, a redirect: not the server's own words.
        let answer: Option<Value> = serde_json::from_slice(bytes).ok();
        let error = answer.as_ref().and_then(|a| a.get("error"));
        match error.and_then(|e| e.get("message")).and_then(Value::as_str).map(str::to_string) {
            Some(message) => Fail::Refused { status, message, body: answer.unwrap_or_default() },
            None if status.is_server_error() => Fail::Offline(format!("{} answered {status}. Mango Cloud may be starting, or stopped.", self.host())),
            None => self.stranger(),
        }
    }

    /// An address and a token of a plugin's own, from the route that makes them.
    async fn access(&self, path: &str) -> Result<Value, Fail> {
        let a = self.ask(Method::POST, path, None).await?;
        match (field::<String>(&a, "url"), field::<String>(&a, "token")) {
            (Some(url), Some(token)) if Url::parse(&url).is_ok_and(|u| safe(&u)) => Ok(json!({ "url": url, "token": token })),
            _ => Err(self.stranger()),
        }
    }

    fn stranger(&self) -> Fail {
        Fail::Offline(format!("{} answers, but not like a Mango Cloud.", self.host()))
    }

    fn unreachable(&self, e: &reqwest::Error) -> String {
        let mut why = String::new();
        let mut at: Option<&dyn std::error::Error> = Some(e);
        while let Some(x) = at {
            why = x.to_string();
            at = x.source();
        }
        let lower = why.to_lowercase();
        let host = self.host();
        if e.is_timeout() {
            format!("{host} did not answer in time.")
        } else if lower.contains("certificate") {
            format!("{host}'s certificate is not one this computer trusts: {why}.")
        } else if lower.contains("dns") || lower.contains("lookup") || lower.contains("name or service") {
            format!("There is no {host} to be found from here. Check the address and this computer's connection.")
        } else {
            format!("Can't reach {host}: {why}.")
        }
    }
}

async fn blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    mango_envs::blocking(f).await
}

fn field<T: serde::de::DeserializeOwned>(v: &Value, key: &str) -> Option<T> {
    v.get(key).and_then(|x| T::deserialize(x).ok())
}

/* ---------- signing in ---------- */

/// What this computer is called in the server's list of devices.
fn device_name() -> String {
    #[cfg(unix)]
    let name = {
        let mut buf = [0u8; 256];
        // SAFETY: the buffer is ours, and gethostname writes at most its length.
        let ok = unsafe { libc::gethostname(buf.as_mut_ptr().cast(), buf.len() - 1) } == 0;
        let end = buf.iter().position(|b| *b == 0).unwrap_or(0);
        if ok { String::from_utf8_lossy(&buf[..end]).into_owned() } else { String::new() }
    };
    #[cfg(not(unix))]
    let name = std::env::var("COMPUTERNAME").unwrap_or_default();
    // "ada-laptop.local", "ada-laptop.lan": the first part is what people call it.
    let short: String = name.split('.').next().unwrap_or_default().chars().filter(|c| c.is_ascii_graphic()).take(60).collect();
    if short.is_empty() { "Computer".into() } else { short }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Asked {
    /// What the page in the browser shows too, to compare.
    user_code: String,
    verification_url: String,
    /// What the computer is called there.
    device: String,
}

/// The server must be the one whose address was typed. Otherwise a stranger could pass on another server's sign-in page and
/// code, and get the sign-in the person allows there.
fn same_server(typed: &str, public_url: &str) -> Result<(), String> {
    let says = Url::parse(public_url).ok().filter(safe).map(|u| u.origin().ascii_serialization());
    match says {
        Some(s) if s == typed => Ok(()),
        Some(s) => Err(format!("This server says its address is {s}. Connect to that address if it is the one you know.")),
        None => Err("This server does not say its own address, so Mango can't sign in to it.".into()),
    }
}

/// The page to allow this computer on: only the server's own, by its public address.
fn valid_page(page: &str, public_url: &str) -> bool {
    match (Url::parse(page), Url::parse(public_url)) {
        (Ok(p), Ok(own)) => safe(&p) && p.origin() == own.origin(),
        _ => false,
    }
}

/// Start signing this computer in to the server at `url`. The page opens `verificationUrl` and waits with
/// `mango_cloud_wait`; no password comes near Mango.
#[tauri::command]
pub async fn mango_cloud_connect(app: AppHandle, state: State<'_, MangoCloudState>, url: String) -> Result<Asked, String> {
    let url = clean_url(&url)?;
    {
        // Before anyone is sent to the browser: without a keychain the sign-in could not be kept.
        let app = app.clone();
        blocking(move || token(&app).map(|_| ())).await?;
    }
    let http = Http::new(&url, None)?;
    let about = http.ask(Method::GET, "/api/state", None).await?;
    let public: String = field(&about, "publicUrl").ok_or_else(|| http.stranger())?;
    same_server(&url, &public)?;
    if field::<bool>(&about, "needsSetup").ok_or_else(|| http.stranger())? {
        return Err(format!("{} is not set up yet. Open {public} in a browser first.", http.host()));
    }
    let seed = mango_envs::token::new_seed()?;
    let device = device_name();
    let body = json!({ "name": device, "kind": "desktop", "publicKey": mango_envs::token::public_line(&seed, "")? });
    let started = http.ask(Method::POST, "/api/device/start", Some(body)).await?;
    let (Some(device_code), Some(user_code), Some(page)) =
        (field::<String>(&started, "deviceCode"), field::<String>(&started, "userCode"), field::<String>(&started, "verificationUrl"))
    else {
        return Err(http.stranger().into());
    };
    if !valid_page(&page, &public) {
        return Err(http.stranger().into());
    }
    let seconds = |k: &str, or: u64, max: u64| Duration::from_secs(field::<u64>(&started, k).unwrap_or(or).clamp(1, max));
    *state.pending.lock().unwrap_or_else(|e| e.into_inner()) = Some(Pending {
        id: uuid::Uuid::new_v4().to_string(),
        url,
        device_code,
        seed,
        interval: seconds("interval", 3, 30),
        until: Instant::now() + seconds("expiresIn", 600, 3600),
    });
    Ok(Asked { user_code, verification_url: page, device })
}

/// Wait for the sign-in to be allowed: `connected`, `denied`, `expired`, or `cancelled`.
#[tauri::command]
pub async fn mango_cloud_wait(app: AppHandle, state: State<'_, MangoCloudState>) -> Result<&'static str, String> {
    let now = || state.pending.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let Some(asked) = now() else { return Ok("cancelled") };
    let http = Http::new(&asked.url, None)?;
    let end = || {
        let mut p = state.pending.lock().unwrap_or_else(|e| e.into_inner());
        if p.as_ref().is_some_and(|p| p.id == asked.id) {
            *p = None;
        }
    };
    loop {
        tokio::time::sleep(asked.interval).await;
        if now().is_none_or(|p| p.id != asked.id) {
            return Ok("cancelled");
        }
        if Instant::now() > asked.until {
            end();
            return Ok("expired");
        }
        let answer = match http.ask(Method::POST, "/api/device/poll", Some(json!({ "deviceCode": asked.device_code }))).await {
            Ok(a) => a,
            // The network may come back before the code runs out.
            Err(Fail::Offline(_)) => continue,
            Err(Fail::Refused { status, .. }) if status == StatusCode::TOO_MANY_REQUESTS => continue,
            Err(e) => {
                end();
                return Err(e.into());
            }
        };
        match field::<String>(&answer, "status").as_deref() {
            Some("pending") => {}
            Some("denied") => {
                end();
                return Ok("denied");
            }
            Some("ok") => {
                let cancelled = now().is_none_or(|p| p.id != asked.id);
                end();
                let (Some(token), Some(me), Some(device)) =
                    (field::<String>(&answer, "token"), field::<Me>(&answer, "me"), field::<String>(&answer, "deviceId"))
                else {
                    return Err(http.stranger().into());
                };
                let kept = if cancelled { Err(String::new()) } else { keep(&app, &asked, token.clone(), me, device.clone()).await };
                if let Err(e) = kept {
                    // Nobody keeps a sign-in there that this computer does not have.
                    let signed = Http::new(&asked.url, Some(token))?;
                    if let Some(path) = device_path(&device) {
                        let _ = signed.ask(Method::DELETE, &path, None).await;
                    }
                    return if cancelled { Ok("cancelled") } else { Err(e) };
                }
                state.assets.forget().await;
                changed(&app);
                return Ok("connected");
            }
            _ => {
                end();
                return Ok("expired");
            }
        }
    }
}

/// The key, the token and the account, in this order: a failure leaves the connection there was.
async fn keep(app: &AppHandle, asked: &Pending, token: String, me: Me, device_id: String) -> Result<(), String> {
    let (app, asked) = (app.clone(), asked.clone());
    blocking(move || {
        let state = app.state::<MangoCloudState>();
        let _guard = state.file.lock().unwrap_or_else(|e| e.into_inner());
        let before = load(&app)?;
        secret(&app)?.set_password(&token).map_err(|e| crate::providers::keychain_error("save the Mango Cloud sign-in in the keychain", e))?;
        let public_key = envs::write_key(&crate::envs::ctx(&app), &asked.seed)?;
        // The same person on the same server signs in again: what was in step still is.
        let sync = before.filter(|b| b.url == asked.url && b.me.id == me.id).map_or(Value::Null, |b| b.sync);
        save(&app, &Saved { url: asked.url, me, device_id, public_key, sync })
    })
    .await
}

/// An id of the server's, safe as a part of a path.
fn plain_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c))
}

fn device_path(id: &str) -> Option<String> {
    plain_id(id).then(|| format!("/api/devices/{id}"))
}

#[tauri::command]
pub async fn mango_cloud_cancel(state: State<'_, MangoCloudState>) -> Result<(), String> {
    *state.pending.lock().unwrap_or_else(|e| e.into_inner()) = None;
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Left {
    /// The server knows, and took this computer's keys off. Otherwise it still lists this computer.
    told: bool,
    /// The machines that still hold this computer's key.
    unreachable: Vec<String>,
}

/// Sign this computer out. The environments it took from the server go from its list: their key goes with the sign-in.
/// The user's own stay as they are. Works without the server too.
#[tauri::command]
pub async fn mango_cloud_disconnect(app: AppHandle, state: State<'_, MangoCloudState>) -> Result<Left, String> {
    let left = match Http::of(&app).await {
        Ok((http, saved)) => match device_path(&saved.device_id) {
            Some(path) => match http.ask(Method::DELETE, &path, None).await {
                Ok(a) => Left { told: true, unreachable: field(&a, "unreachable").unwrap_or_default() },
                Err(Fail::SignedOut) => Left { told: true, unreachable: Vec::new() },
                Err(_) => Left { told: false, unreachable: Vec::new() },
            },
            None => Left { told: false, unreachable: Vec::new() },
        },
        Err(Fail::SignedOut) => Left { told: true, unreachable: Vec::new() },
        Err(e) => return Err(e.into()),
    };
    let at = app.clone();
    blocking(move || {
        let state = at.state::<MangoCloudState>();
        let _guard = state.file.lock().unwrap_or_else(|e| e.into_inner());
        match secret(&at)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => {}
            Err(e) => return Err(crate::providers::keychain_error("remove the Mango Cloud sign-in from the keychain", e)),
        }
        envs::forget_all(&crate::envs::ctx(&at))?;
        match fs::remove_file(file(&at)?) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("Could not forget the server: {e}")),
            _ => Ok(()),
        }
    })
    .await?;
    state.assets.forget().await;
    changed(&app);
    Ok(left)
}

/// The server this computer is connected to, or null. Never the token.
#[tauri::command]
pub async fn mango_cloud_account(app: AppHandle) -> Result<Option<Account>, String> {
    blocking(move || Ok(load(&app)?.map(Account::from))).await
}

/// Keep the sync's notes (`ServerSync` in the page's `serverEnvs.ts`); every window reads them again.
#[tauri::command]
pub async fn mango_cloud_sync_save(app: AppHandle, sync: Value) -> Result<(), String> {
    if sync.to_string().len() > SYNC_MAX {
        return Err("The list of shared environments is too long to keep.".into());
    }
    let at = app.clone();
    blocking(move || update(&at, |s| s.sync = sync)).await?;
    changed(&app);
    Ok(())
}

/* ---------- what it has ---------- */

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Look {
    /// `ok`, `offline` or `signedOut`.
    state: &'static str,
    problem: Option<String>,
    me: Option<Me>,
    version: Option<String>,
    lore: Option<Value>,
    /// The shared environments since the revision asked for; null for someone who is not an admin.
    envs: Option<Value>,
}

/// Look at the server: who this computer is there, its services, and the environments that changed after `since`.
#[tauri::command]
pub async fn mango_cloud_look(app: AppHandle, since: i64) -> Result<Look, String> {
    match look(&app, since).await {
        Ok(l) => Ok(l),
        Err(Fail::SignedOut) => Ok(Look { state: "signedOut", ..Look::default() }),
        Err(e) => Ok(Look { state: "offline", problem: Some(e.into()), ..Look::default() }),
    }
}

async fn look(app: &AppHandle, since: i64) -> Result<Look, Fail> {
    let (http, saved) = Http::of(app).await?;
    let about = http.ask(Method::GET, "/api/state", None).await?;
    let me = about.get("me").and_then(|m| Me::deserialize(m).ok()).ok_or(Fail::SignedOut)?;
    let since = format!("/api/sync/envs?since={}", since.max(0));
    let (server, envs) = tokio::join!(http.ask(Method::GET, "/api/server", None), http.ask(Method::GET, &since, None));
    let envs = match envs {
        // Before entries had owners, a server had none for its members.
        Err(Fail::Refused { status: StatusCode::FORBIDDEN, .. }) => None,
        all => Some(all?),
    };
    let server = server?;
    if me != saved.me {
        let (app, me) = (app.clone(), me.clone());
        blocking(move || update(&app, |s| s.me = me)).await.map_err(Fail::Offline)?;
    }
    Ok(Look { state: "ok", problem: None, me: Some(me), version: field(&server, "version"), lore: server.get("lore").cloned(), envs })
}

/// An address and a token for the Planner plugin: the server's own for this person and computer, revoked with it.
#[tauri::command]
pub async fn mango_cloud_planner(app: AppHandle) -> Result<Value, String> {
    let (http, _) = Http::of(&app).await?;
    Ok(http.access("/api/planner/token").await?)
}
