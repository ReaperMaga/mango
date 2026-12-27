//! Newer releases: finding them, and having one installed.
//!
//! Once a day, and when an admin says so, the server asks GitHub for the newest release and compares. It sends nothing about
//! this server or its people, and `--no-update-check` turns both off.
//!
//! This program can't replace itself: its service may write to its data folder and nowhere else, and that stays so. It leaves
//! a note there (`update-wanted`). A service of root's sees the note, and its content means nothing to it: it finds, checks
//! and installs the newest release itself, goes back when that one does not answer (`install.sh --update`), and says how it
//! went in a folder this program can only read. So whoever got hold of this program could ask for the newest release, no more.

use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::api::{ApiError, ApiResult};
use crate::auth::{now_ms, still, write, Admin, Caller, Input, Role};
use crate::state::AppState;

pub const SCHEMA: crate::db::Schema =
    crate::db::Schema { module: "updates", steps: &["CREATE TABLE updates (id INTEGER PRIMARY KEY CHECK (id = 1), auto INTEGER NOT NULL)"] };

const VERSION: &str = env!("CARGO_PKG_VERSION");
const LATEST: &str = "https://api.github.com/repos/ReaperMaga/mango/releases/latest";
const DAY: Duration = Duration::from_secs(24 * 60 * 60);
/// An answer this new is not asked for again: GitHub answers an address only so often in an hour.
const FRESH_MS: i64 = 60 * 1000;
/// The note root's service waits for (`install.sh` names it too).
const WANTED: &str = "update-wanted";
/// That service starts at once. When it has said nothing by then, it will not.
const STARTS_WITHIN_MS: i64 = 2 * 60 * 1000;
/// Its own time limit is 20 minutes: a run that still "goes on" after that was cut off.
const ENDS_WITHIN_MS: i64 = 25 * 60 * 1000;
/// The hours of the night, by this server's clock, an update may start by itself.
const NIGHT: std::ops::Range<i32> = 3..5;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Update {
    latest: String,
    /// The release's page.
    url: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum How {
    Running,
    Done,
    /// It did not work, and the version from before runs.
    Failed,
}

/// The last update, as root's service wrote it down.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Run {
    state: How,
    from: String,
    /// Empty as long as it is not known.
    to: String,
    /// `download`, `start` (the new version did not answer), `not_started` or `other`; empty when nothing went wrong.
    reason: String,
    at: i64,
}

#[derive(Default)]
struct Seen {
    found: Option<Update>,
    /// When GitHub last answered. Nothing is known about newer releases before.
    checked: Option<i64>,
    /// The version someone asked for since this program started, and when.
    asked: Option<(String, i64)>,
}

/// The newer release the last check found, and what was asked for.
#[derive(Clone, Default)]
pub struct Updates(Arc<Mutex<Seen>>, /** Held while GitHub is asked. */ Arc<tokio::sync::Mutex<()>>);

impl Updates {
    fn seen(&self) -> MutexGuard<'_, Seen> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn found(&self) -> Option<Update> {
        self.seen().found.clone()
    }
}

// --- finding one

/// `1.2.3`; a prerelease or anything else is not offered to anyone.
fn numbers(version: &str) -> Option<[u64; 3]> {
    let parts: Vec<u64> = version.split('.').map(|p| p.parse().ok().filter(|_| p.bytes().all(|b| b.is_ascii_digit()))).collect::<Option<_>>()?;
    parts.try_into().ok()
}

fn newer(tag: &str, than: &str) -> Option<Update> {
    let latest = tag.strip_prefix('v')?;
    // A prerelease is older than the release it leads to.
    let (own, pre) = than.split_once('-').map_or((than, false), |(v, _)| (v, true));
    let (new, own) = (numbers(latest)?, numbers(own)?);
    (new > own || pre && new == own).then(|| Update { latest: latest.into(), url: format!("https://github.com/ReaperMaga/mango/releases/tag/{tag}") })
}

async fn ask(http: &reqwest::Client, from: &str) -> Result<Option<Update>, reqwest::Error> {
    let answer = http.get(from).header("accept", "application/vnd.github+json").timeout(Duration::from_secs(20)).send().await?;
    let release: Value = answer.error_for_status()?.json().await?;
    Ok(release["tag_name"].as_str().and_then(|tag| newer(tag, VERSION)))
}

/// Ask, one at a time, and remember the answer. What was found before stays when there is none.
async fn check(state: &AppState, from: &str) -> Result<(), reqwest::Error> {
    let _one = state.updates.1.lock().await;
    if state.updates.seen().checked.is_some_and(|at| (0..FRESH_MS).contains(&(now_ms() - at))) {
        return Ok(());
    }
    let found = ask(&state.http, from).await.map_err(|e| e.without_url()).inspect_err(|e| eprintln!("Could not look for a newer release: {e}"))?;
    let mut seen = state.updates.seen();
    if let Some(u) = found.as_ref().filter(|_| seen.found != found) {
        println!("Mango Cloud {} is out: {}", u.latest, u.url);
    }
    (seen.found, seen.checked) = (found, Some(now_ms()));
    Ok(())
}

/// Look once a day, the first time a little after the start; and at night, install what was found when the owner wants that.
pub fn start(state: &AppState) {
    if !state.config.update_check {
        return;
    }
    if state.config.updater.is_some() {
        tokio::spawn(at_night(state.clone()));
    }
    let state = state.clone();
    tokio::spawn(async move {
        let mut wait = Duration::from_secs(30);
        loop {
            tokio::select! {
                () = state.shutdown.cancelled() => return,
                () = tokio::time::sleep(wait) => {}
            }
            wait = DAY;
            // No internet is not worth more than the line it wrote.
            let _ = check(&state, LATEST).await;
        }
    });
}

// --- having it installed

/// What root's service wrote last. Nothing when it never ran.
fn written(folder: &Path) -> Option<Run> {
    serde_json::from_slice(&std::fs::read(folder.join("status.json")).ok()?).ok()
}

/// How the last update goes or went, from what was asked for here and what root's service says.
fn run(written: Option<Run>, asked: Option<&(String, i64)>, now: i64) -> Option<Run> {
    // The service's clock counts whole seconds.
    let newer = |r: &Run, at: i64| r.at >= at - 1000;
    if let Some((to, at)) = asked.filter(|(_, at)| !written.as_ref().is_some_and(|r| newer(r, *at))) {
        let late = now - at > STARTS_WITHIN_MS;
        let (state, reason) = if late { (How::Failed, "not_started") } else { (How::Running, "") };
        return Some(Run { state, from: VERSION.into(), to: to.clone(), reason: reason.into(), at: *at });
    }
    written.map(|r| if r.state == How::Running && now - r.at > ENDS_WITHIN_MS { Run { state: How::Failed, reason: "other".into(), ..r } } else { r })
}

fn last_run(state: &AppState) -> Option<Run> {
    let folder = state.config.updater.as_deref()?;
    run(written(folder), state.updates.seen().asked.as_ref(), now_ms())
}

fn auto(c: &Connection) -> rusqlite::Result<bool> {
    Ok(c.query_row("SELECT auto FROM updates", [], |r| r.get(0)).optional()?.unwrap_or(false))
}

/// Leave the note for root's service. Answers the version it is about.
fn ask_for_it(state: &AppState) -> Result<String, ApiError> {
    let refused = |code, message: &str| ApiError::new(StatusCode::CONFLICT, code, message);
    if state.config.updater.is_none() {
        return Err(refused("no_updater", "This Mango Cloud was not set up by its installer, so it can't be updated from here."));
    }
    if last_run(state).is_some_and(|r| r.state == How::Running) {
        return Err(refused("updating", "An update is going on already."));
    }
    let mut seen = state.updates.seen();
    let Some(update) = seen.found.clone() else { return Err(refused("no_update", "There is no newer version.")) };
    crate::files::write_private(&state.config.data_dir.join(WANTED), update.latest.as_bytes())?;
    seen.asked = Some((update.latest.clone(), now_ms()));
    Ok(update.latest)
}

pub fn router() -> Router<AppState> {
    Router::new().route("/api/update", get(look).post(now).put(settings)).route("/api/update/check", post(check_now))
}

/// It replaces the program everyone here uses: the owner's to do, and in the dashboard only.
fn owner(caller: &Caller) -> Result<(), ApiError> {
    caller.in_dashboard()?;
    if caller.person.role == Role::Owner {
        Ok(())
    } else {
        Err(ApiError::new(StatusCode::FORBIDDEN, "owner_only", "Only the owner of this server may do this."))
    }
}

async fn shown(state: &AppState) -> ApiResult<Value> {
    let auto = state.db.run(|c| auto(c).map_err(|e| e.to_string())).await?;
    let checked = state.updates.seen().checked;
    Ok(Json(json!({
        "version": VERSION,
        "update": state.updates.found(),
        "possible": state.config.updater.is_some(),
        "checks": state.config.update_check,
        "checkedAt": checked,
        "auto": auto,
        "run": last_run(state),
    })))
}

async fn look(_: Admin, State(state): State<AppState>) -> ApiResult<Value> {
    shown(&state).await
}

async fn check_now(Admin(caller): Admin, State(state): State<AppState>) -> ApiResult<Value> {
    caller.in_dashboard()?;
    if !state.config.update_check {
        return Err(ApiError::new(StatusCode::CONFLICT, "no_checks", "This server was told not to look for newer versions."));
    }
    check(&state, LATEST).await.map_err(|_| ApiError::new(StatusCode::BAD_GATEWAY, "no_answer", "GitHub did not say which version is the newest. Try again in a while."))?;
    shown(&state).await
}

async fn now(Admin(caller): Admin, State(state): State<AppState>) -> ApiResult<Value> {
    owner(&caller)?;
    let version = ask_for_it(&state)?;
    println!("@{} asked for the update to {version}", caller.person.handle);
    shown(&state).await
}

#[derive(Deserialize)]
struct Settings {
    auto: bool,
}

async fn settings(State(state): State<AppState>, Admin(caller): Admin, Input(body): Input<Settings>) -> ApiResult<Value> {
    owner(&caller)?;
    write(&state.db, move |tx| {
        owner(&still(tx, &caller)?)?;
        tx.execute("INSERT OR REPLACE INTO updates (id, auto) VALUES (1, ?1)", [body.auto])?;
        Ok(())
    })
    .await?;
    shown(&state).await
}

// --- at night

/// Whether to start one now: never twice for the same release, so one that failed waits for the owner or the next release.
fn is_time(hour: i32, found: Option<&Update>, last: Option<&Run>) -> bool {
    NIGHT.contains(&hour) && found.is_some_and(|u| !last.is_some_and(|r| r.state == How::Running || r.to == u.latest))
}

/// The hour by this server's clock and time zone.
fn hour() -> i32 {
    // SAFETY: `now` and `parts` live on this stack; localtime_r writes nowhere else, and null leaves `parts` as it is.
    unsafe {
        let now = libc::time(std::ptr::null_mut());
        let mut parts: libc::tm = std::mem::zeroed();
        if libc::localtime_r(&now, &mut parts).is_null() {
            return -1;
        }
        parts.tm_hour
    }
}

async fn at_night(state: AppState) {
    loop {
        tokio::select! {
            () = state.shutdown.cancelled() => return,
            () = tokio::time::sleep(Duration::from_secs(10 * 60)) => {}
        }
        if !is_time(hour(), state.updates.found().as_ref(), last_run(&state).as_ref()) {
            continue;
        }
        match state.db.run(|c| auto(c).map_err(|e| e.to_string())).await {
            Ok(true) => match ask_for_it(&state) {
                Ok(version) => println!("Updating to {version} by itself"),
                Err(e) => eprintln!("Could not start the update: {}", e.message),
            },
            Ok(false) => {}
            Err(e) => eprintln!("Could not start the update: {e}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::Server;

    #[test]
    fn only_a_newer_release_is_offered() {
        let u = newer("v1.10.0", "1.9.3").unwrap();
        assert_eq!((u.latest.as_str(), u.url.as_str()), ("1.10.0", "https://github.com/ReaperMaga/mango/releases/tag/v1.10.0"));
        assert!(newer("v1.9.3", "1.9.3-beta.1").is_some());
        for tag in ["v1.9.3", "v1.9.2", "v0.99.0", "1.10.0", "v2.0.0-beta.1", "v2.0", "v2.0.0.0", "v+2.0.0", "v2.0.0/../x", "mobile-v3.0.0", ""] {
            assert_eq!(newer(tag, "1.9.3"), None, "{tag}");
        }
    }

    fn a_run(state: How, to: &str, at: i64) -> Run {
        Run { state, from: "1.0.0".into(), to: to.into(), reason: String::new(), at }
    }

    #[test]
    fn a_run_is_what_was_asked_for_until_the_service_speaks() {
        let asked = ("2.0.0".to_string(), 100_500);
        let old = a_run(How::Done, "1.0.0", 5_000);
        let state = |written: Option<&Run>, now| run(written.cloned(), Some(&asked), now).map(|r| (r.state, r.reason));
        assert_eq!(state(Some(&old), 101_000), Some((How::Running, String::new())));
        assert_eq!(state(Some(&old), 100_500 + STARTS_WITHIN_MS + 1), Some((How::Failed, "not_started".into())));
        // Written within the same second, which its clock cuts off.
        let new = a_run(How::Done, "2.0.0", 100_000);
        assert_eq!(state(Some(&new), 200_000).unwrap().0, How::Done);
        // Cut off half way, by a power cut say.
        let cut = a_run(How::Running, "2.0.0", 0);
        assert_eq!(run(Some(cut.clone()), None, ENDS_WITHIN_MS).unwrap().state, How::Running);
        assert_eq!(run(Some(cut), None, ENDS_WITHIN_MS + 1).unwrap().state, How::Failed);
        assert_eq!(run(None, None, 1), None);
    }

    #[test]
    fn at_night_and_once_for_each_release() {
        let two = newer("v2.0.0", "1.0.0");
        let time = |hour, last: Option<&Run>| is_time(hour, two.as_ref(), last);
        assert!(time(3, None) && time(4, Some(&a_run(How::Failed, "1.9.0", 1))));
        assert!(!time(2, None) && !time(5, None) && !time(-1, None) && !is_time(3, None, None));
        for state in [How::Running, How::Done, How::Failed] {
            assert!(!time(3, Some(&a_run(state, "2.0.0", 1))));
        }
        assert!(!time(3, Some(&a_run(How::Running, "", 1))));
        assert!((0..24).contains(&hour()));
    }

    #[tokio::test]
    async fn an_answer_is_kept_and_not_asked_for_again_at_once() {
        use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
        let s = Server::new();
        let asked = Arc::new(AtomicUsize::new(0));
        let count = asked.clone();
        // Refuses the third time.
        let app = Router::new().route("/", get(move || async move {
            let n = count.fetch_add(1, SeqCst);
            tokio::time::sleep(Duration::from_millis(50)).await;
            if n == 2 { Err(StatusCode::FORBIDDEN) } else { Ok(Json(json!({ "tag_name": if n == 0 { "v99.0.0" } else { "v0.0.1" } }))) }
        }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let from = format!("http://{}/", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let old = || s.state.updates.seen().checked = Some(now_ms() - FRESH_MS);

        let (a, b) = tokio::join!(check(&s.state, &from), check(&s.state, &from));
        assert!(a.is_ok() && b.is_ok());
        assert_eq!((asked.load(SeqCst), s.state.updates.found().unwrap().latest.as_str()), (1, "99.0.0"));
        old();
        check(&s.state, &from).await.unwrap();
        assert_eq!((asked.load(SeqCst), s.state.updates.found()), (2, None));
        // No answer changes nothing, and the next try asks again.
        s.state.updates.seen().found = newer("v99.0.0", VERSION);
        old();
        let before = s.state.updates.seen().checked;
        assert!(check(&s.state, &from).await.is_err());
        assert_eq!(s.state.updates.seen().checked, before);
        assert!(s.state.updates.found().is_some());
        check(&s.state, &from).await.unwrap();
        assert_eq!((asked.load(SeqCst), s.state.updates.found()), (4, None));
    }

    #[tokio::test]
    async fn admins_have_it_look_unless_that_is_off() {
        let mut s = Server::new();
        let (ada, bob, mia) = (s.person("ada", "Ada", "owner"), s.person("bob", "Bob", "admin"), s.person("mia", "Mia", "member"));
        let (phone, bob, mia) = (s.device(&ada, "d1", None), s.browser(&bob), s.browser(&mia));
        assert_eq!(s.ask(&mia, "POST", "/api/update/check", "").await.0, 403);
        assert_eq!(s.ask(&phone, "POST", "/api/update/check", "").await.1["error"]["code"], "dashboard_only");
        assert_eq!(s.ask(&bob, "POST", "/api/update/check", "").await.1["error"]["code"], "no_checks");
        assert_eq!(s.ask(&bob, "GET", "/api/update", "").await.1["checkedAt"], Value::Null);
        s.with_update_check();
        // Looked a moment ago, so GitHub is not asked.
        let at = now_ms();
        s.state.updates.seen().checked = Some(at);
        let (status, body) = s.ask(&bob, "POST", "/api/update/check", "").await;
        assert_eq!(status, 200);
        assert_eq!((&body["checkedAt"], &body["checks"], &body["update"]), (&json!(at), &json!(true), &Value::Null));
    }

    #[tokio::test]
    async fn only_the_owner_asks_and_only_for_a_newer_release() {
        let mut s = Server::new();
        let (ada, bob, mia) = (s.person("ada", "Ada", "owner"), s.person("bob", "Bob", "admin"), s.person("mia", "Mia", "member"));
        let (phone, ada, bob, mia) = (s.device(&ada, "d1", None), s.browser(&ada), s.browser(&bob), s.browser(&mia));
        assert_eq!(s.ask(&mia, "GET", "/api/update", "").await.0, 403);
        let (_, seen) = s.ask(&bob, "GET", "/api/update", "").await;
        assert_eq!((&seen["possible"], &seen["auto"], &seen["run"]), (&json!(false), &json!(false), &Value::Null));
        for (method, body) in [("POST", ""), ("PUT", r#"{"auto":true}"#)] {
            assert_eq!(s.ask(&bob, method, "/api/update", body).await.1["error"]["code"], "owner_only");
            assert_eq!(s.ask(&phone, method, "/api/update", body).await.1["error"]["code"], "dashboard_only");
        }
        assert_eq!(s.ask(&ada, "PUT", "/api/update", r#"{"auto":true}"#).await.1["auto"], true);
        assert_eq!(s.ask(&ada, "POST", "/api/update", "").await.1["error"]["code"], "no_updater");

        let folder = tempfile::tempdir().unwrap();
        s.with_updater(folder.path());
        assert_eq!(s.ask(&ada, "POST", "/api/update", "").await.1["error"]["code"], "no_update");
        s.state.updates.seen().found = newer("v99.0.0", VERSION);
        let note = s.state.config.data_dir.join(WANTED);
        assert!(!note.exists());
        let (_, body) = s.ask(&ada, "POST", "/api/update", "").await;
        assert_eq!((&body["run"]["state"], &body["run"]["to"]), (&json!("running"), &json!("99.0.0")));
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "99.0.0");
        assert_eq!(s.ask(&ada, "POST", "/api/update", "").await.1["error"]["code"], "updating");
        // As install.sh writes it.
        let at = now_ms() / 1000;
        std::fs::write(folder.path().join("status.json"), format!(r#"{{"state":"failed","from":"1.0.0","to":"99.0.0","reason":"start","at":{at}000}}"#)).unwrap();
        assert_eq!(s.ask(&bob, "GET", "/api/update", "").await.1["run"]["reason"], "start");
        assert_eq!(s.ask(&ada, "POST", "/api/update", "").await.0, 200);
    }
}
