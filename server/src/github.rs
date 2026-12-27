//! "Sign in with GitHub": the web flow of a GitHub OAuth app the owner registered. It proves who someone is; what they get
//! here (a session, devices, Lore, the Planner) is the same as with a password.
//!
//! Accounts are linked by GitHub's numeric id alone. A login name or an email can pass to someone else.
//!
//! The app's client secret, and the GitHub tokens of people an organisation let in, are kept in the database (0600). They
//! are never answered, logged or put in an error. Everyone else's GitHub token is dropped once it has said who they are.

mod api;
#[cfg(test)]
mod tests;

use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::Json;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::api::{ApiError, ApiResult};
use crate::auth::{
    self, accept_invite, add_person, add_session, after_end, end_sign_ins, find_invite, hash, now_ms, profile, signed_in, still, still_admin, token,
    valid_handle, valid_name, write, Admin, Caller, Input, Near, NewPerson, OwnPage, Role,
};
use crate::state::AppState;
pub use api::Github;
use api::{Membership, Tokens};

pub const SCHEMA: crate::db::Schema = crate::db::Schema { module: "github", steps: &["
CREATE TABLE github (id INTEGER PRIMARY KEY CHECK (id = 1), client_id TEXT NOT NULL, client_secret TEXT NOT NULL, orgs TEXT NOT NULL);
-- People an organisation let in, with what it takes to ask GitHub again.
CREATE TABLE github_members (
  person_id TEXT PRIMARY KEY REFERENCES people (id), access_token TEXT NOT NULL, expires_at INTEGER, refresh_token TEXT, check_at INTEGER NOT NULL);
-- Someone who is at GitHub right now.
CREATE TABLE github_flows (
  state TEXT PRIMARY KEY, verifier TEXT NOT NULL, purpose TEXT NOT NULL, next TEXT NOT NULL, expires_at INTEGER NOT NULL);
-- An organisation's member who has yet to pick a handle.
CREATE TABLE github_joins (
  hash TEXT PRIMARY KEY, github_id INTEGER NOT NULL, login TEXT NOT NULL, name TEXT NOT NULL, tokens TEXT NOT NULL, next TEXT NOT NULL, expires_at INTEGER NOT NULL);
"] };

const FLOW_LIVES_MS: i64 = 10 * 60 * 1000;
/// A little under the day the contract promises.
const CHECK_EVERY_MS: i64 = 23 * 60 * 60 * 1000;
/// When GitHub could not be asked.
const CHECK_AGAIN_MS: i64 = 15 * 60 * 1000;
/// While one request asks GitHub, the others go on; if that one dies, the next asks after this.
const CHECKING_MS: i64 = 60 * 1000;

// --- settings

struct Settings {
    client_id: String,
    client_secret: String,
    orgs: Vec<String>,
}

fn settings(c: &Connection) -> rusqlite::Result<Option<Settings>> {
    c.query_row("SELECT client_id, client_secret, orgs FROM github", [], |r| {
        Ok(Settings { client_id: r.get(0)?, client_secret: r.get(1)?, orgs: serde_json::from_str(&r.get::<_, String>(2)?).unwrap_or_default() })
    })
    .optional()
}

/// "Sign in with GitHub" is set up.
pub(crate) fn is_on(c: &Connection) -> rusqlite::Result<bool> {
    settings(c).map(|s| s.is_some())
}

async fn read<T: Send + 'static>(state: &AppState, f: impl FnOnce(&Connection) -> rusqlite::Result<T> + Send + 'static) -> Result<T, ApiError> {
    state.db.run(move |c| f(c).map_err(|e| e.to_string())).await.map_err(broken)
}

fn broken(e: impl std::fmt::Display) -> ApiError {
    eprintln!("github: {e}");
    ApiError::internal()
}

fn callback_url(state: &AppState) -> String {
    format!("{}/api/auth/github/callback", state.config.public_url)
}

fn shown(state: &AppState, s: Option<Settings>) -> Json<Value> {
    let (client_id, orgs, has) = s.map(|s| (s.client_id, s.orgs, true)).unwrap_or_default();
    Json(json!({ "clientId": client_id, "orgs": orgs, "hasSecret": has, "callbackUrl": callback_url(state) }))
}

async fn get_settings(State(state): State<AppState>, _admin: Admin) -> ApiResult<Value> {
    let s = read(&state, settings).await?;
    Ok(shown(&state, s))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PutSettings {
    client_id: String,
    client_secret: Option<String>,
    #[serde(default)]
    orgs: Vec<String>,
}

fn plain(s: &str, max: usize) -> bool {
    (1..=max).contains(&s.len()) && s.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
}

/// An organisation's login, as GitHub has them.
fn valid_org(s: &str) -> bool {
    (1..=39).contains(&s.len()) && !s.starts_with('-') && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

async fn put_settings(State(state): State<AppState>, Admin(admin): Admin, Input(body): Input<PutSettings>) -> ApiResult<Value> {
    admin.in_dashboard()?;
    let client_id = body.client_id.trim().to_string();
    let secret = body.client_secret.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    if !plain(&client_id, 100) {
        return Err(ApiError::invalid("That is not a client ID. Copy it from the OAuth app's page on GitHub."));
    }
    if secret.as_ref().is_some_and(|s| !plain(s, 200)) {
        return Err(ApiError::invalid("That is not a client secret. Generate one on the OAuth app's page on GitHub."));
    }
    let mut orgs: Vec<String> = Vec::new();
    for org in body.orgs.iter().map(|o| o.trim()).filter(|o| !o.is_empty()) {
        if !valid_org(org) {
            return Err(ApiError::invalid(format!("\"{org}\" is not the name of a GitHub organisation, as in github.com/<name>.")));
        }
        if !orgs.iter().any(|o| o.eq_ignore_ascii_case(org)) {
            orgs.push(org.to_string());
        }
    }
    if orgs.len() > 10 {
        return Err(ApiError::invalid("Name up to 10 organisations."));
    }
    let saved = write(&state.db, move |tx| {
        still_admin(tx, &admin)?;
        let old = settings(tx)?;
        let kept = old.as_ref().filter(|o| o.client_id == client_id).map(|o| o.client_secret.clone());
        let client_secret = secret.or(kept).ok_or_else(|| ApiError::invalid("Enter the client secret of this OAuth app too."))?;
        tx.execute(
            "INSERT OR REPLACE INTO github (id, client_id, client_secret, orgs) VALUES (1, ?1, ?2, ?3)",
            (&client_id, &client_secret, json!(orgs).to_string()),
        )?;
        if old.is_none_or(|o| o.orgs != orgs) {
            // Whoever an organisation let in is looked at again with the new list, at their next request.
            tx.execute("UPDATE github_members SET check_at = 0", [])?;
            tx.execute("DELETE FROM github_joins", [])?;
        }
        Ok(Settings { client_id, client_secret, orgs })
    })
    .await?;
    Ok(shown(&state, Some(saved)))
}

async fn delete_settings(State(state): State<AppState>, Admin(admin): Admin) -> ApiResult<Value> {
    admin.in_dashboard()?;
    write(&state.db, move |tx| {
        still_admin(tx, &admin)?;
        for table in ["github", "github_flows", "github_joins"] {
            tx.execute(&format!("DELETE FROM {table}"), [])?;
        }
        tx.execute("UPDATE github_members SET check_at = 0", [])?;
        Ok(())
    })
    .await?;
    Ok(shown(&state, None))
}

// --- going to GitHub

/// What someone went to GitHub for.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "lowercase", tag = "is")]
enum Purpose {
    Login,
    Invite { hash: String, handle: String, name: String },
    /// `session`: the browser session that asked. It must still stand when they come back.
    Link { person: String, session: String },
}

/// `next` as an address on this server, or its start page. Always absolute: a path such as `/.//evil.example` would otherwise
/// become another server's once the browser has tidied it up.
fn local(state: &AppState, next: &str) -> String {
    let home = format!("{}/", state.config.public_url);
    let fine = next.starts_with('/')
        && !next.starts_with("//")
        && next.len() <= 512
        && !next.contains('\\')
        && !next.chars().any(char::is_control)
        && next != "/api"
        && !next.starts_with("/api/");
    let Ok(base) = url::Url::parse(&home) else { return home };
    match base.join(next) {
        Ok(url) if fine && url.origin() == base.origin() => url.to_string(),
        _ => home,
    }
}

fn error_page(state: &AppState, page: &str, code: &str) -> String {
    format!("{}{page}?error={code}", state.config.public_url)
}

fn see_other(to: &str, cookies: &[String]) -> Response {
    let mut response = StatusCode::SEE_OTHER.into_response();
    let headers = response.headers_mut();
    headers.insert(header::LOCATION, HeaderValue::from_str(to).unwrap_or(HeaderValue::from_static("/")));
    add_cookies(headers, cookies);
    response
}

fn add_cookies(headers: &mut HeaderMap, cookies: &[String]) {
    for cookie in cookies {
        if let Ok(value) = HeaderValue::from_str(cookie) {
            headers.append(header::SET_COOKIE, value);
        }
    }
}

/// Lax, because it has to come back from github.com with the browser. It holds this one flow's `state` and opens nothing else.
const FLOW: (&str, &str) = ("mango_github", "Lax");
/// Between the callback and the page that asks for a handle.
const JOIN: (&str, &str) = ("mango_join", "Strict");

fn cookie_name(state: &AppState, name: &str) -> String {
    format!("{}{name}", if state.config.is_https() { "__Host-" } else { "" })
}

fn cookie(state: &AppState, (name, same_site): (&str, &str), value: &str) -> String {
    let secure = if state.config.is_https() { "; Secure" } else { "" };
    let age = if value.is_empty() { 0 } else { FLOW_LIVES_MS / 1000 };
    format!("{}={value}; Path=/; Max-Age={age}; HttpOnly; SameSite={same_site}{secure}", cookie_name(state, name))
}

fn read_cookie(state: &AppState, headers: &HeaderMap, (name, _): (&str, &str)) -> Option<String> {
    auth::named_cookie(headers, &cookie_name(state, name))
}

/// Remember the flow; answers GitHub's address and the cookie that binds it to this browser.
async fn go(state: &AppState, purpose: Purpose, next: String) -> Result<(String, String), ApiError> {
    let (flow, verifier) = (token(""), token(""));
    let challenge = URL_SAFE_NO_PAD.encode(ring::digest::digest(&ring::digest::SHA256, verifier.as_bytes()));
    let hashed = hash(&flow);
    let settings = write(&state.db, move |tx| {
        let settings = settings(tx)?
            .ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, "github_off", "Signing in with GitHub is not set up on this server."))?;
        let now = now_ms();
        tx.execute("DELETE FROM github_flows WHERE expires_at <= ?1", [now])?;
        tx.execute(
            "INSERT INTO github_flows (state, verifier, purpose, next, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            (hashed, verifier, serde_json::to_string(&purpose).unwrap_or_default(), next, now + FLOW_LIVES_MS),
        )?;
        // Only a sign-in may end in asking for a membership.
        let orgs = if matches!(purpose, Purpose::Login) { settings.orgs } else { Vec::new() };
        Ok(Settings { orgs, ..settings })
    })
    .await?;
    let mut url = url::Url::parse(&format!("{}/login/oauth/authorize", state.auth.github.web)).map_err(broken)?;
    url.query_pairs_mut()
        .append_pair("client_id", &settings.client_id)
        .append_pair("redirect_uri", &callback_url(state))
        .append_pair("state", &flow)
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256");
    if !settings.orgs.is_empty() {
        url.query_pairs_mut().append_pair("scope", "read:org");
    }
    Ok((url.to_string(), cookie(state, FLOW, &flow)))
}

#[derive(Deserialize)]
struct Next {
    next: Option<String>,
}

async fn begin(State(state): State<AppState>, Near(from): Near, Query(q): Query<Next>) -> Response {
    let next = local(&state, q.next.as_deref().unwrap_or("/"));
    if state.auth.take_from("github", from, auth::DEVICE_START).is_err() {
        return see_other(&error_page(&state, "/login", "failed"), &[]);
    }
    match go(&state, Purpose::Login, next).await {
        Ok((url, cookie)) => see_other(&url, &[cookie]),
        Err(_) => see_other(&error_page(&state, "/login", "failed"), &[]),
    }
}

fn go_there(url: String, cookie: String) -> Response {
    let mut response = Json(json!({ "url": url })).into_response();
    add_cookies(response.headers_mut(), &[cookie]);
    response
}

#[derive(Deserialize)]
struct WithInvite {
    token: String,
    handle: String,
    name: String,
}

async fn begin_invite(State(state): State<AppState>, _page: OwnPage, Near(from): Near, Input(body): Input<WithInvite>) -> Result<Response, ApiError> {
    state.auth.take_from("invite", from, auth::INVITE)?;
    let (handle, name, invite) = (valid_handle(&body.handle)?, valid_name(&body.name)?, hash(&body.token));
    let purpose = Purpose::Invite { hash: invite.clone(), handle: handle.clone(), name: name.clone() };
    // Said now rather than after the way to GitHub and back. Nothing is held: the callback looks again.
    let new = NewPerson { handle, name, role: Role::Member, password: None, via: "invite", github: None };
    write(&state.db, move |tx| {
        find_invite(tx, &invite)?;
        auth::is_free(tx, &new)
    })
    .await?;
    state.auth.give_back_from("invite", from);
    let (url, cookie) = go(&state, purpose, local(&state, "/")).await?;
    Ok(go_there(url, cookie))
}

async fn begin_link(State(state): State<AppState>, caller: Caller) -> Result<Response, ApiError> {
    caller.in_dashboard()?;
    let purpose = Purpose::Link { person: caller.person.id, session: caller.session };
    let (url, cookie) = go(&state, purpose, local(&state, "/settings")).await?;
    Ok(go_there(url, cookie))
}

async fn unlink(State(state): State<AppState>, caller: Caller) -> ApiResult<Value> {
    caller.in_dashboard()?;
    let me = write(&state.db, move |tx| {
        still(tx, &caller)?;
        let id = &caller.person.id;
        let (password, via): (bool, String) = tx.query_row("SELECT password IS NOT NULL, via FROM people WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        if via == "github-org" {
            return Err(ApiError::new(StatusCode::CONFLICT, "only_way_in", "Your GitHub organisation is what lets you in here. An admin can keep you without it.").into());
        }
        if !password {
            return Err(ApiError::new(StatusCode::CONFLICT, "only_way_in", "GitHub is your only way in. Give yourself a password first.").into());
        }
        tx.execute("UPDATE people SET github_id = NULL, github_login = NULL WHERE id = ?1", [id])?;
        Ok(profile(tx, id)?)
    })
    .await?;
    Ok(Json(json!({ "me": me })))
}

// --- coming back

#[derive(Deserialize)]
struct Back {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

/// Where the browser goes, and the cookies it gets.
type End = (String, Vec<String>);

async fn callback(State(state): State<AppState>, Near(from): Near, headers: HeaderMap, Query(back): Query<Back>) -> Response {
    let ended = [cookie(&state, FLOW, "")];
    let failed = |page: &str, code: &str| see_other(&error_page(&state, page, code), &ended);
    if state.auth.take_from("github", from, auth::DEVICE_START).is_err() {
        return failed("/login", "failed");
    }
    // The state must be one this server gave out, to this very browser, and is used up whatever comes of it.
    let given = back.state.unwrap_or_default();
    if given.is_empty() || read_cookie(&state, &headers, FLOW).is_none_or(|c| hash(&c) != hash(&given)) {
        return failed("/login", "failed");
    }
    let taken = write(&state.db, move |tx| {
        let sql = "DELETE FROM github_flows WHERE state = ?1 RETURNING verifier, purpose, next, expires_at";
        let row = tx.query_row(sql, [hash(&given)], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?)));
        Ok((row.optional()?.filter(|r| r.3 > now_ms()), settings(tx)?))
    })
    .await;
    let Ok((Some((verifier, purpose, next, _)), Some(settings))) = taken else { return failed("/login", "failed") };
    let Ok(purpose) = serde_json::from_str::<Purpose>(&purpose) else { return failed("/login", "failed") };
    let page = if matches!(purpose, Purpose::Link { .. }) { "/settings" } else { "/login" };
    if let Some(error) = back.error {
        return failed(page, if error == "access_denied" { "denied" } else { "failed" });
    }
    // On a task of its own: a browser that goes away half way must not leave half of it done.
    let work = {
        let state = state.clone();
        tokio::spawn(async move { finish(&state, &settings, purpose, next, &verifier, &back.code.unwrap_or_default()).await })
    };
    match work.await {
        Ok(Ok((to, mut cookies))) => {
            cookies.extend(ended);
            see_other(&to, &cookies)
        }
        Ok(Err(code)) => failed(page, code),
        Err(e) => {
            broken(e);
            failed(page, "failed")
        }
    }
}

/// An error's code for the page that shows it.
fn code_of(e: ApiError) -> &'static str {
    match e.code {
        "taken" | "handle_taken" | "name_taken" | "invite_gone" => e.code,
        _ => "failed",
    }
}

fn taken() -> ApiError {
    ApiError::new(StatusCode::CONFLICT, "taken", "That GitHub account belongs to someone else here.")
}

async fn finish(state: &AppState, settings: &Settings, purpose: Purpose, next: String, verifier: &str, code: &str) -> Result<End, &'static str> {
    let failed = |e: String| {
        eprintln!("github: {e}");
        "failed"
    };
    let tokens = state.auth.github.exchange(&state.http, settings, code, verifier, &callback_url(state)).await.map_err(failed)?;
    let user = state.auth.github.user(&state.http, &tokens.access).await.map_err(failed)?;
    let (github_id, login) = (user.id, user.login.clone());
    let session = match purpose {
        Purpose::Link { person, session } => {
            write(&state.db, move |tx| {
                let stands = tx.query_row("SELECT 1 FROM sessions WHERE hash = ?1 AND person_id = ?2", (&session, &person), |_| Ok(())).optional()?;
                stands.ok_or_else(ApiError::unauthorized)?;
                let owner: Option<String> = tx.query_row("SELECT id FROM people WHERE github_id = ?1", [github_id], |r| r.get(0)).optional()?;
                if owner.is_some_and(|o| o != person) {
                    return Err(taken().into());
                }
                let changed = tx.execute(
                    "UPDATE people SET github_id = ?1, github_login = ?2 WHERE id = ?3 AND deleted_at IS NULL AND (via <> 'github-org' OR github_id = ?1)",
                    (github_id, login, person),
                )?;
                if changed == 0 {
                    return Err(taken().into());
                }
                Ok(())
            })
            .await
            .map_err(code_of)?;
            return Ok((next, Vec::new()));
        }
        Purpose::Invite { hash, handle, name } => write(&state.db, move |tx| {
            let owner = tx.query_row("SELECT 1 FROM people WHERE github_id = ?1", [github_id], |_| Ok(())).optional()?;
            if owner.is_some() {
                return Err(taken().into());
            }
            let new = NewPerson { handle, name, role: Role::Member, password: None, via: "invite", github: Some((github_id, login)) };
            let person = accept_invite(tx, &hash, new)?;
            Ok(add_session(tx, &person)?)
        })
        .await
        .map_err(code_of)?,
        Purpose::Login => {
            let known = read(state, move |c| {
                let sql = "SELECT id, via FROM people WHERE github_id = ?1 AND deleted_at IS NULL";
                c.query_row(sql, [github_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).optional()
            })
            .await
            .map_err(code_of)?;
            let by_org = known.as_ref().is_none_or(|k| k.1 == "github-org");
            if by_org {
                if settings.orgs.is_empty() {
                    return Err(if known.is_some() { "not-member" } else { "not-invited" });
                }
                match state.auth.github.membership(&state.http, &tokens.access, &settings.orgs).await {
                    Membership::Active => {}
                    Membership::Blocked => return Err("org-blocked"),
                    Membership::None | Membership::BadToken => return Err("not-member"),
                    Membership::Unknown(e) => return Err(failed(e)),
                }
            }
            let Some((person, _)) = known else {
                return ask_for_handle(state, user, tokens, next).await.map_err(code_of);
            };
            write(&state.db, move |tx| {
                let here = tx.execute(
                    "UPDATE people SET github_login = ?1 WHERE id = ?2 AND github_id = ?3 AND deleted_at IS NULL",
                    (login, &person, github_id),
                )?;
                if here == 0 {
                    return Err(ApiError::unauthorized().into());
                }
                if by_org {
                    // An admin may have kept them meanwhile: then their token is not wanted any more.
                    remember(tx, &person, &tokens)?;
                }
                Ok(add_session(tx, &person)?)
            })
            .await
            .map_err(code_of)?
        }
    };
    crate::planner::people_changed(state);
    Ok((next, vec![auth::session_cookie(state, &session)]))
}

/// Keep what the daily check needs, for someone an organisation let in and for nobody else.
fn remember(c: &Connection, person: &str, tokens: &Tokens) -> rusqlite::Result<()> {
    c.execute(
        "INSERT OR REPLACE INTO github_members (person_id, access_token, expires_at, refresh_token, check_at)
         SELECT id, ?2, ?3, ?4, ?5 FROM people WHERE id = ?1 AND via = 'github-org'",
        (person, &tokens.access, tokens.expires_at, &tokens.refresh, now_ms() + CHECK_EVERY_MS),
    )?;
    Ok(())
}

// --- an organisation's member, for the first time

async fn ask_for_handle(state: &AppState, user: api::User, tokens: Tokens, next: String) -> Result<End, ApiError> {
    let secret = token("");
    let hashed = hash(&secret);
    let name = user.name.as_deref().and_then(|n| valid_name(n).ok()).unwrap_or_else(|| user.login.clone());
    write(&state.db, move |tx| {
        let now = now_ms();
        tx.execute("DELETE FROM github_joins WHERE expires_at <= ?1 OR github_id = ?2", (now, user.id))?;
        tx.execute(
            "INSERT INTO github_joins (hash, github_id, login, name, tokens, next, expires_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
            (hashed, user.id, user.login, name, serde_json::to_string(&tokens).unwrap_or_default(), next, now + FLOW_LIVES_MS),
        )?;
        Ok(())
    })
    .await?;
    Ok((format!("{}/join", state.config.public_url), vec![cookie(state, JOIN, &secret)]))
}

fn too_late() -> ApiError {
    ApiError::new(StatusCode::GONE, "too_late", "That took too long. Sign in with GitHub again.")
}

fn joining(state: &AppState, headers: &HeaderMap) -> Result<String, ApiError> {
    read_cookie(state, headers, JOIN).map(|c| hash(&c)).ok_or_else(too_late)
}

async fn look_join(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Value> {
    let hashed = joining(&state, &headers)?;
    let home = state.config.public_url.clone();
    let found = read(&state, move |c| {
        let sql = "SELECT login, name, next FROM github_joins WHERE hash = ?1 AND expires_at > ?2";
        let row = c.query_row(sql, (hashed, now_ms()), |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))).optional()?;
        let Some((login, name, next)) = row else { return Ok(None) };
        // The GitHub login, or with a number after it when someone here has or had that handle.
        let base = valid_handle(&login).unwrap_or_else(|_| "me".into());
        let mut handle = base.clone();
        for n in 2..100 {
            let used = c.query_row("SELECT 1 FROM people WHERE handle = ?1", [&handle], |_| Ok(())).optional()?;
            if used.is_none() {
                break;
            }
            handle = format!("{}-{n}", &base[..base.len().min(29)]);
        }
        let next = next.strip_prefix(&home).unwrap_or("/").to_string();
        Ok(Some(json!({ "login": login, "name": name, "handle": handle, "next": next })))
    })
    .await?;
    found.map(Json).ok_or_else(too_late)
}

#[derive(Deserialize)]
struct Join {
    handle: String,
    name: String,
}

async fn join(State(state): State<AppState>, _page: OwnPage, headers: HeaderMap, Input(body): Input<Join>) -> Result<impl IntoResponse, ApiError> {
    let hashed = joining(&state, &headers)?;
    let (handle, name) = (valid_handle(&body.handle)?, valid_name(&body.name)?);
    let (secret, me) = write(&state.db, move |tx| {
        let sql = "DELETE FROM github_joins WHERE hash = ?1 AND expires_at > ?2 RETURNING github_id, login, tokens";
        let row = tx.query_row(sql, (hashed, now_ms()), |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))).optional()?;
        let (github_id, login, tokens) = row.ok_or_else(too_late)?;
        let tokens: Tokens = serde_json::from_str(&tokens).map_err(|_| too_late())?;
        if tx.query_row("SELECT 1 FROM people WHERE github_id = ?1", [github_id], |_| Ok(())).optional()?.is_some() {
            return Err(taken().into());
        }
        let new = NewPerson { handle, name, role: Role::Member, password: None, via: "github-org", github: Some((github_id, login)) };
        let person = add_person(tx, &new)?;
        remember(tx, &person, &tokens)?;
        Ok((add_session(tx, &person)?, profile(tx, &person)?))
    })
    .await?;
    let (mut headers, body) = signed_in(&state, &secret, me);
    add_cookies(&mut headers, &[cookie(&state, JOIN, "")]);
    Ok((headers, body))
}

// --- still a member?

/// Turn someone an organisation let in into an invited person.
pub(crate) fn keep(c: &Connection, person: &str) -> rusqlite::Result<()> {
    c.execute("UPDATE people SET via = 'invite' WHERE id = ?1 AND via = 'github-org'", [person])?;
    forget(c, person)
}

/// Drop a person's GitHub tokens.
pub(crate) fn forget(c: &Connection, person: &str) -> rusqlite::Result<()> {
    c.execute("DELETE FROM github_members WHERE person_id = ?1", [person]).map(|_| ())
}

struct Member {
    tokens: Tokens,
    settings: Option<Settings>,
}

enum Due {
    /// No organisation let them in, or it was asked less than a day ago.
    No,
    /// They left before, and have to come by GitHub again.
    Left,
    Yes(Box<Member>),
}

/// Whether a person may still be here. Asks GitHub when an organisation let them in and the last answer is a day old; when it
/// says they left, all they have here ends. GitHub not answering changes nothing.
pub(crate) async fn still_in(state: &AppState, person: &str) -> Result<bool, ApiError> {
    let who = person.to_string();
    let due = state
        .db
        .run(move |c| {
            let look = || {
                let via: Option<String> = c.query_row("SELECT via FROM people WHERE id = ?1", [&who], |r| r.get(0)).optional()?;
                if via.as_deref() != Some("github-org") {
                    return Ok(Due::No);
                }
                let sql = "SELECT access_token, expires_at, refresh_token, check_at FROM github_members WHERE person_id = ?1";
                let row = c.query_row(sql, [&who], |r| Ok((Tokens { access: r.get(0)?, expires_at: r.get(1)?, refresh: r.get(2)? }, r.get::<_, i64>(3)?)));
                let Some((tokens, check_at)) = row.optional()? else { return Ok(Due::Left) };
                let now = now_ms();
                if check_at > now {
                    return Ok(Due::No);
                }
                c.execute("UPDATE github_members SET check_at = ?1 WHERE person_id = ?2", (now + CHECKING_MS, &who))?;
                Ok::<_, rusqlite::Error>(Due::Yes(Box::new(Member { tokens, settings: settings(c)? })))
            };
            look().map_err(|e| e.to_string())
        })
        .await
        .map_err(broken)?;
    match due {
        Due::No => Ok(true),
        Due::Left => Ok(false),
        Due::Yes(member) => {
            let (state, person) = (state.clone(), person.to_string());
            // To its end, even if whoever asked hangs up: a used refresh token must not be lost.
            tokio::spawn(async move { check(&state, &person, *member).await }).await.map_err(broken)?
        }
    }
}

async fn check(state: &AppState, person: &str, member: Member) -> Result<bool, ApiError> {
    let Member { mut tokens, settings } = member;
    let answer = match settings.filter(|s| !s.orgs.is_empty()) {
        // No organisation lets anyone in any more.
        None => Membership::None,
        Some(settings) => {
            let github = &state.auth.github;
            let old = tokens.expires_at.is_some_and(|t| t <= now_ms() + 60_000);
            let mut answer = if old { Membership::BadToken } else { github.membership(&state.http, &tokens.access, &settings.orgs).await };
            if let (Membership::BadToken, Some(refresh)) = (&answer, tokens.refresh.clone()) {
                answer = match github.refresh(&state.http, &settings, &refresh).await {
                    Ok(Some(new)) => {
                        tokens = new.clone();
                        let who = person.to_string();
                        write(&state.db, move |tx| {
                            let sql = "UPDATE github_members SET access_token = ?1, expires_at = ?2, refresh_token = ?3 WHERE person_id = ?4";
                            Ok(tx.execute(sql, (new.access, new.expires_at, new.refresh, who))?)
                        })
                        .await?;
                        github.membership(&state.http, &tokens.access, &settings.orgs).await
                    }
                    Ok(None) => Membership::BadToken,
                    Err(e) => Membership::Unknown(e),
                };
            }
            answer
        }
    };
    let next = match answer {
        Membership::Active => CHECK_EVERY_MS,
        Membership::Unknown(e) => {
            eprintln!("github: could not ask whether {person} is still in the organisation: {e}");
            CHECK_AGAIN_MS
        }
        // Without a token that works nobody can say they are still there: they come by GitHub again.
        Membership::None | Membership::Blocked | Membership::BadToken => {
            let who = person.to_string();
            let asked_with = tokens.access;
            let ended = write(&state.db, move |tx| {
                // An admin kept them, or they signed in anew, while GitHub was asked.
                let sql = "DELETE FROM github_members WHERE person_id = ?1 AND access_token = ?2";
                if tx.execute(sql, (&who, asked_with))? == 0 {
                    return Ok(None);
                }
                end_sign_ins(tx, &who)?;
                Ok(Some(()))
            })
            .await?;
            if ended.is_none() {
                return Ok(true);
            }
            eprintln!("github: {person} is no longer let in by an organisation; everything they had here has ended");
            // Machines may take long to answer, and the person need not wait for it.
            let (state, person) = (state.clone(), person.to_string());
            state.tasks.clone().spawn(async move {
                match after_end(&state, &person, &person).await {
                    Ok(missed) if !missed.is_empty() => eprintln!("github: could not take {person}'s SSH keys off {}", missed.join(", ")),
                    Ok(_) => {}
                    Err(e) => eprintln!("github: {}", e.message),
                }
            });
            return Ok(false);
        }
    };
    let who = person.to_string();
    write(&state.db, move |tx| Ok(tx.execute("UPDATE github_members SET check_at = ?1 WHERE person_id = ?2", (now_ms() + next, who))?)).await?;
    Ok(true)
}

pub fn router() -> axum::Router<AppState> {
    axum::Router::new()
        .route("/api/github", get(get_settings).put(put_settings).delete(delete_settings))
        .route("/api/auth/github", get(begin))
        .route("/api/auth/github/invite", post(begin_invite))
        .route("/api/auth/github/link", post(begin_link).delete(unlink))
        .route("/api/auth/github/callback", get(callback))
        .route("/api/auth/github/join", get(look_join).post(join))
}

