//! The first owner, passwords, people and invites.

use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::Json;
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::limits::{INVITE, OWN_PASSWORD, SETUP};
use super::secrets::{code, hash, id, now_ms, read_code, token};
use super::{
    broken, cookie, ended, set_cookie, still, still_admin, write, Admin, Caller, Input, Near, OwnPage, Person, Refused, Role, PERSON,
};
use crate::api::{ApiError, ApiResult};
use crate::state::AppState;

const DAY_MS: i64 = 24 * 60 * 60 * 1000;
/// Long enough for any password manager, short enough that hashing one stays cheap.
const MAX_PASSWORD: usize = 1024;

#[derive(Debug, Serialize)]
pub(crate) struct GithubName {
    login: String,
}

/// A person as they see themselves, and as admins see them.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Profile {
    #[serde(flatten)]
    pub person: Person,
    github: Option<GithubName>,
    /// `setup`, `invite` or `github-org`: what let them in.
    via: String,
    /// They have one.
    password: bool,
    created_at: i64,
    last_seen_at: Option<i64>,
}

impl Profile {
    const COLUMNS: &str = "p.github_login, p.via, p.password IS NOT NULL, p.created_at, p.last_seen_at";
    fn read(r: &rusqlite::Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            person: Person::read(r)?,
            github: r.get::<_, Option<String>>(4)?.map(|login| GithubName { login }),
            via: r.get(5)?,
            password: r.get(6)?,
            created_at: r.get(7)?,
            last_seen_at: r.get(8)?,
        })
    }
}

pub(crate) fn profile(c: &Connection, person: &str) -> rusqlite::Result<Option<Profile>> {
    let sql = format!("SELECT {PERSON}, {} FROM people p WHERE p.id = ?1 AND p.deleted_at IS NULL", Profile::COLUMNS);
    c.query_row(&sql, [person], Profile::read).optional()
}

fn gone() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "not_found", "There is nobody with that account any more.")
}

/// `a-z 0-9 . _ -`, starting with a letter or digit, up to 32.
pub(crate) fn valid_handle(typed: &str) -> Result<String, ApiError> {
    let handle = typed.trim().to_ascii_lowercase();
    let fine = (1..=32).contains(&handle.len())
        && handle.starts_with(|c: char| c.is_ascii_alphanumeric())
        && handle.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c));
    fine.then_some(handle)
        .ok_or_else(|| ApiError::invalid("A handle has up to 32 letters, digits, dots, dashes or underscores, and starts with a letter or digit."))
}

/// As the Planner's protocol has it: 1 to 64 printable characters, not starting with `@`.
pub(crate) fn valid_name(typed: &str) -> Result<String, ApiError> {
    let name = typed.trim();
    if name.is_empty() || name.chars().count() > 64 || name.starts_with('@') || !printable(name) {
        return Err(ApiError::invalid("A name has 1 to 64 characters and does not start with @."));
    }
    Ok(name.to_string())
}

/// No control characters, nor the invisible ones that reorder or hide what stands beside them.
pub(super) fn printable(s: &str) -> bool {
    !s.chars().any(|c| c.is_control() || matches!(c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}'))
}

fn valid_password(password: &str) -> Result<(), ApiError> {
    if password.chars().count() < 10 {
        return Err(ApiError::invalid("Use a password with at least 10 characters."));
    }
    if password.len() > MAX_PASSWORD {
        return Err(ApiError::invalid("That password is too long."));
    }
    Ok(())
}

/// Two people with one name could not be told apart where the Planner shows only names.
fn name_is_free(c: &Connection, name: &str, except: &str) -> Result<(), Refused> {
    let lower = name.to_lowercase();
    let mut names = c.prepare("SELECT name FROM people WHERE deleted_at IS NULL AND id <> ?1")?;
    for other in names.query_map([except], |r| r.get::<_, String>(0))? {
        if other?.to_lowercase() == lower {
            return Err(ApiError::new(StatusCode::CONFLICT, "name_taken", "Someone here has that name already. Add something to tell you apart.").into());
        }
    }
    Ok(())
}

pub(crate) struct NewPerson {
    pub handle: String,
    pub name: String,
    pub role: Role,
    pub password: Option<String>,
    pub via: &'static str,
    /// GitHub's numeric id and the login of today.
    pub github: Option<(i64, String)>,
}

/// Whether the handle and name can be had. A handle that was ever used stays taken.
pub(crate) fn is_free(c: &Connection, new: &NewPerson) -> Result<(), Refused> {
    let used = c.query_row("SELECT 1 FROM people WHERE handle = ?1", [&new.handle], |_| Ok(())).optional()?.is_some();
    if used {
        return Err(ApiError::new(StatusCode::CONFLICT, "handle_taken", format!("The handle {} is taken. Pick another.", new.handle)).into());
    }
    name_is_free(c, &new.name, "")
}

pub(crate) fn add_person(c: &Connection, new: &NewPerson) -> Result<String, Refused> {
    is_free(c, new)?;
    let person = id("per_");
    let (github_id, login) = new.github.clone().unzip();
    c.execute(
        "INSERT INTO people (id, handle, name, role, password, via, github_id, github_login, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
        (&person, &new.handle, &new.name, new.role.as_str(), &new.password, new.via, github_id, login, now_ms()),
    )?;
    Ok(person)
}

/// A new browser session; answers its secret.
pub(crate) fn add_session(c: &Connection, person: &str) -> rusqlite::Result<String> {
    let (secret, now) = (token(""), now_ms());
    c.execute("DELETE FROM sessions WHERE last_seen_at < ?1", [now - super::IDLE.as_millis() as i64])?;
    c.execute("INSERT INTO sessions (hash, person_id, created_at, last_seen_at) VALUES (?1, ?2, ?3, ?3)", (hash(&secret), person, now))?;
    c.execute("UPDATE people SET last_seen_at = ?1 WHERE id = ?2", (now, person))?;
    Ok(secret)
}

/// What signs a browser in: the cookie and who they are.
pub(crate) fn signed_in(state: &AppState, secret: &str, me: Option<Profile>) -> (HeaderMap, Json<Value>) {
    // Often someone new.
    crate::planner::people_changed(state);
    (set_cookie(state, secret), Json(json!({ "me": me })))
}

// --- state and setup

pub async fn state(State(state): State<AppState>, caller: Option<Caller>) -> ApiResult<Value> {
    let (needs_setup, me, github) = state
        .db
        .run(move |c| {
            let read = || {
                let me = caller.map(|a| profile(c, &a.person.id)).transpose()?.flatten();
                Ok::<_, rusqlite::Error>((!has_owner(c)?, me, crate::github::is_on(c)?))
            };
            read().map_err(|e| e.to_string())
        })
        .await
        .map_err(broken)?;
    Ok(Json(json!({
        "version": env!("CARGO_PKG_VERSION"), "publicUrl": state.config.public_url, "needsSetup": needs_setup, "me": me, "github": github,
    })))
}

fn has_owner(c: &Connection) -> rusqlite::Result<bool> {
    c.query_row("SELECT EXISTS (SELECT 1 FROM people WHERE role = 'owner')", [], |r| r.get(0))
}

/// The code the first owner is made with, for `mango-cloud setup-code` and the start-up line. None once there is an owner.
pub async fn setup_code(state: &AppState) -> Result<Option<String>, String> {
    write(&state.db, |tx| {
        if has_owner(tx)? {
            return Ok(None);
        }
        tx.execute("INSERT OR IGNORE INTO setup (id, code) VALUES (1, ?1)", [code(3)])?;
        Ok(Some(tx.query_row("SELECT code FROM setup", [], |r| r.get(0))?))
    })
    .await
    .map_err(|e| e.message)
}

#[derive(Deserialize)]
pub struct Setup {
    code: String,
    handle: String,
    name: String,
    password: String,
}

pub async fn setup(State(state): State<AppState>, _page: OwnPage, Near(from): Near, Input(body): Input<Setup>) -> Result<impl IntoResponse, ApiError> {
    state.auth.take_from("setup", from, SETUP)?;
    let done = || ApiError::new(StatusCode::CONFLICT, "set_up", "This server is set up already. Sign in, or ask an admin for an invite.");
    let typed = read_code(&body.code);
    let right = state
        .db
        .run(move |c| {
            let read = || Ok::<_, rusqlite::Error>((has_owner(c)?, c.query_row("SELECT code FROM setup", [], |r| r.get::<_, String>(0)).optional()?));
            read().map_err(|e| e.to_string())
        })
        .await
        .map_err(broken)?;
    match right {
        (true, _) => return Err(done()),
        // Compared as hashes, so how long it takes says nothing about how much of it fits.
        (false, Some(code)) if hash(&code) == hash(&typed) => state.auth.give_back_from("setup", from),
        _ => return Err(ApiError::new(StatusCode::FORBIDDEN, "wrong_code", "That is not the setup code. The server printed it in its own terminal; mango-cloud setup-code shows it again.")),
    }
    let (handle, name) = (valid_handle(&body.handle)?, valid_name(&body.name)?);
    valid_password(&body.password)?;
    let password = state.auth.hash_password(body.password).await.map_err(broken)?;
    let (secret, me) = write(&state.db, move |tx| {
        if has_owner(tx)? {
            return Err(done().into());
        }
        let new = NewPerson { handle, name, role: Role::Owner, password: Some(password), via: "setup", github: None };
        let person = add_person(tx, &new)?;
        tx.execute("DELETE FROM setup", [])?;
        Ok((add_session(tx, &person)?, profile(tx, &person)?))
    })
    .await?;
    Ok(signed_in(&state, &secret, me))
}

// --- sign-in with a password

#[derive(Deserialize)]
pub struct Login {
    handle: String,
    password: String,
}

pub async fn login(State(state): State<AppState>, _page: OwnPage, Near(from): Near, headers: HeaderMap, Input(body): Input<Login>) -> Result<impl IntoResponse, ApiError> {
    // Only what could be a handle becomes a counter or a query.
    let handle: String = body.handle.trim().to_ascii_lowercase().chars().take(64).collect();
    state.auth.take_login(&handle, from)?;
    let wrong = || ApiError::new(StatusCode::UNAUTHORIZED, "wrong_login", "That handle and password don't fit together.");
    let who = handle.clone();
    let found = state
        .db
        .run(move |c| {
            let sql = "SELECT id, password FROM people WHERE handle = ?1 AND deleted_at IS NULL AND password IS NOT NULL";
            c.query_row(sql, [who], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).optional().map_err(|e| e.to_string())
        })
        .await
        .map_err(broken)?;
    let too_long = body.password.len() > MAX_PASSWORD;
    let (person, stored) = found.unzip();
    let password = if too_long { String::new() } else { body.password };
    let fits = state.auth.check_password(password, stored.clone()).await.map_err(broken)? && !too_long;
    let Some(person) = person.filter(|_| fits) else { return Err(wrong()) };
    state.auth.login_was_right(&handle, from);
    // An organisation let them in: a password must not outlast their place in it.
    if !crate::github::still_in(&state, &person).await? {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "not_member", "Sign in with GitHub: your place in the organisation has to be checked."));
    }
    let old = cookie(&headers, &state).map(|s| hash(&s));
    let (secret, me) = write(&state.db, move |tx| {
        // The password was looked at outside this transaction: it must still be the one.
        let same = tx.query_row("SELECT password IS ?2 AND deleted_at IS NULL FROM people WHERE id = ?1", (&person, stored), |r| r.get::<_, bool>(0))?;
        if !same {
            return Err(wrong().into());
        }
        if let Some(old) = old {
            tx.execute("DELETE FROM sessions WHERE hash = ?1", [old])?;
        }
        Ok((add_session(tx, &person)?, profile(tx, &person)?))
    })
    .await?;
    Ok(signed_in(&state, &secret, me))
}

pub async fn logout(State(state): State<AppState>, _page: OwnPage, headers: HeaderMap) -> Result<impl IntoResponse, ApiError> {
    if let Some(hash) = cookie(&headers, &state).map(|s| hash(&s)) {
        write(&state.db, move |tx| Ok(tx.execute("DELETE FROM sessions WHERE hash = ?1", [hash])?)).await?;
        ended(&state);
    }
    Ok((set_cookie(&state, ""), Json(json!({ "ok": true }))))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchMe {
    name: Option<String>,
    password: Option<String>,
    current_password: Option<String>,
}

pub async fn patch_me(State(state): State<AppState>, caller: Caller, Input(body): Input<PatchMe>) -> ApiResult<Value> {
    let person = caller.person.id.clone();
    let name = body.name.as_deref().map(valid_name).transpose()?;
    let mut password = None;
    if let Some(new) = body.password {
        caller.in_dashboard()?;
        valid_password(&new)?;
        let who = person.clone();
        let stored: Option<String> = state
            .db
            .run(move |c| c.query_row("SELECT password FROM people WHERE id = ?1", [who], |r| r.get(0)).map_err(|e| e.to_string()))
            .await
            .map_err(broken)?;
        // Someone who came by GitHub has none yet, and gives themselves one.
        if stored.is_some() {
            state.auth.take("password", &person, OWN_PASSWORD)?;
            let current = body.current_password.unwrap_or_default();
            if current.len() > MAX_PASSWORD || !state.auth.check_password(current, stored).await.map_err(broken)? {
                return Err(ApiError::new(StatusCode::FORBIDDEN, "wrong_password", "That is not your current password."));
            }
            state.auth.give_back("password", &person);
        }
        password = Some(state.auth.hash_password(new).await.map_err(broken)?);
    }
    let changed = password.is_some();
    let me = write(&state.db, move |tx| {
        still(tx, &caller)?;
        if let Some(name) = &name {
            name_is_free(tx, name, &person)?;
            tx.execute("UPDATE people SET name = ?1 WHERE id = ?2", (name, &person))?;
        }
        if let Some(password) = &password {
            tx.execute("UPDATE people SET password = ?1 WHERE id = ?2", (password, &person))?;
            tx.execute("DELETE FROM sessions WHERE person_id = ?1 AND hash <> ?2", (&person, &caller.session))?;
            tx.execute("DELETE FROM device_requests WHERE person_id = ?1", [&person])?;
        }
        Ok(profile(tx, &person)?)
    })
    .await?;
    if changed {
        ended(&state);
    }
    crate::planner::people_changed(&state);
    Ok(Json(json!({ "me": me })))
}

/// Change a person's name (the Planner's own `POST /v1/me` does it too).
pub async fn rename(state: &AppState, person: &str, name: &str) -> Result<String, ApiError> {
    let (person, name) = (person.to_string(), valid_name(name)?);
    let name = write(&state.db, move |tx| {
        name_is_free(tx, &name, &person)?;
        tx.execute("UPDATE people SET name = ?1 WHERE id = ?2", (&name, &person))?;
        Ok(name)
    })
    .await?;
    crate::planner::people_changed(state);
    Ok(name)
}

/// `mango-cloud reset-password <handle>`, for whoever has the server's own terminal: a new random password, which ends every
/// browser session. Devices stay signed in; the dashboard lists them.
pub async fn reset_password(state: &AppState, handle: &str) -> Result<String, String> {
    let handle = valid_handle(handle).map_err(|e| e.message)?;
    let password = code(5);
    let hashed = state.auth.hash_password(password.clone()).await?;
    write(&state.db, move |tx| {
        let person = tx
            .query_row("SELECT id FROM people WHERE handle = ?1 AND deleted_at IS NULL", [&handle], |r| r.get::<_, String>(0))
            .optional()?
            .ok_or_else(|| ApiError::invalid(format!("Nobody here has the handle {handle}.")))?;
        tx.execute("UPDATE people SET password = ?1 WHERE id = ?2", (&hashed, &person))?;
        tx.execute("DELETE FROM sessions WHERE person_id = ?1", [&person])?;
        tx.execute("DELETE FROM device_requests WHERE person_id = ?1", [&person])?;
        Ok(())
    })
    .await
    .map_err(|e| e.message)?;
    Ok(password)
}

// --- people

pub async fn list(State(state): State<AppState>, _admin: Admin) -> ApiResult<Vec<Profile>> {
    let people = state
        .db
        .run(|c| {
            let sql = format!("SELECT {PERSON}, {} FROM people p WHERE p.deleted_at IS NULL ORDER BY p.created_at, p.id", Profile::COLUMNS);
            let mut all = c.prepare(&sql).map_err(|e| e.to_string())?;
            let rows = all.query_map([], Profile::read).map_err(|e| e.to_string())?;
            rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
        })
        .await
        .map_err(broken)?;
    Ok(Json(people))
}

#[derive(Deserialize)]
pub struct PatchPerson {
    role: Option<Role>,
    /// Keep someone an organisation let in, whatever becomes of their place there.
    #[serde(default)]
    keep: bool,
}

fn role_of(c: &Connection, person: &str) -> Result<Role, Refused> {
    let role = c.query_row("SELECT role FROM people WHERE id = ?1 AND deleted_at IS NULL", [person], |r| r.get::<_, String>(0)).optional()?;
    Ok(Role::read(&role.ok_or_else(gone)?))
}

pub async fn set_role(State(state): State<AppState>, Admin(admin): Admin, Path(person): Path<String>, Input(body): Input<PatchPerson>) -> ApiResult<Value> {
    admin.in_dashboard()?;
    if body.role == Some(Role::Owner) {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "owner", "A server has one owner, made when it was set up."));
    }
    let row = write(&state.db, move |tx| {
        still_admin(tx, &admin)?;
        let was = role_of(tx, &person)?;
        if body.keep {
            crate::github::keep(tx, &person)?;
        }
        if let Some(role) = body.role.filter(|r| *r != was) {
            if was == Role::Owner {
                return Err(ApiError::new(StatusCode::FORBIDDEN, "owner", "The owner's role can't be changed.").into());
            }
            tx.execute("UPDATE people SET role = ?1 WHERE id = ?2", (role.as_str(), &person))?;
            if role == Role::Member {
                // An admin's open invites go. Environments have nothing to do with a role: theirs stay theirs, and they stay in those they were let in to.
                tx.execute("DELETE FROM invites WHERE created_by = ?1", [&person])?;
            }
        }
        Ok(profile(tx, &person)?.ok_or_else(gone)?)
    })
    .await?;
    ended(&state);
    Ok(Json(serde_json::to_value(row).map_err(broken)?))
}

pub async fn remove(State(state): State<AppState>, Admin(admin): Admin, Path(person): Path<String>) -> ApiResult<Value> {
    admin.in_dashboard()?;
    let (who, asked) = (person.clone(), admin.person.id.clone());
    write(&state.db, move |tx| {
        still_admin(tx, &admin)?;
        if role_of(tx, &who)? == Role::Owner {
            return Err(ApiError::new(StatusCode::FORBIDDEN, "owner", "The owner can't be removed.").into());
        }
        end_sign_ins(tx, &who)?;
        tx.execute("DELETE FROM invites WHERE created_by = ?1", [&who])?;
        crate::github::forget(tx, &who)?;
        crate::assets::forget_person(tx, &who)?;
        // GitHub's id is freed, so the same person can be invited again under a new handle.
        tx.execute(
            "UPDATE people SET deleted_at = ?1, password = NULL, role = 'member', github_id = NULL, github_login = NULL WHERE id = ?2",
            (now_ms(), &who),
        )?;
        Ok(())
    })
    .await?;
    let unreachable = after_end(&state, &person, &asked).await?;
    Ok(Json(json!({ "ok": true, "unreachable": unreachable })))
}

/// Every browser, device and Lore login of a person ends. [`after_end`] does the rest.
pub(crate) fn end_sign_ins(c: &Connection, person: &str) -> Result<(), Refused> {
    for table in ["sessions", "devices", "device_requests"] {
        c.execute(&format!("DELETE FROM {table} WHERE person_id = ?1"), [person])?;
    }
    Ok(())
}

/// The other half of [`end_sign_ins`]: Planner tokens, live connections, SSH keys, and the environments of someone deleted. Answers
/// the machines it could not reach, as `asked` may know them.
pub(crate) async fn after_end(state: &AppState, person: &str, asked: &str) -> Result<Vec<String>, ApiError> {
    ended(state);
    let planner = crate::planner::revoke_person(state, person).await;
    let unreachable = crate::envs::forget_person(state, asked).await;
    planner.map_err(broken)?;
    Ok(unreachable)
}

// --- invites

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Invite {
    id: String,
    label: String,
    role: Role,
    created_at: i64,
    expires_at: i64,
    /// The names of the asking admin's environments it gives.
    envs: Vec<String>,
}

impl Invite {
    /// `id, label, role, created_at, expires_at`
    fn read(r: &rusqlite::Row<'_>) -> rusqlite::Result<Self> {
        let role = Role::read(&r.get::<_, String>(2)?);
        Ok(Self { id: r.get(0)?, label: r.get(1)?, role, created_at: r.get(3)?, expires_at: r.get(4)?, envs: Vec::new() })
    }
}

pub async fn invites(State(state): State<AppState>, Admin(admin): Admin) -> ApiResult<Vec<Invite>> {
    let read = move |c: &mut Connection| {
        let mut all = c.prepare("SELECT id, label, role, created_at, expires_at FROM invites WHERE expires_at > ?1 ORDER BY created_at DESC")?;
        let mut all = all.query_map([now_ms()], Invite::read)?.collect::<rusqlite::Result<Vec<_>>>()?;
        for i in &mut all {
            i.envs = crate::envs::of_invite(c, &i.id, &admin.person.id)?;
        }
        Ok::<_, rusqlite::Error>(all)
    };
    Ok(Json(state.db.run(move |c| read(c).map_err(|e| e.to_string())).await.map_err(broken)?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewInvite {
    #[serde(default)]
    label: String,
    role: Role,
    expires_in_days: i64,
    /// Environments of the inviting admin's own, which whoever comes is let in to.
    #[serde(default)]
    envs: Vec<String>,
}

pub async fn invite(State(state): State<AppState>, Admin(admin): Admin, Input(body): Input<NewInvite>) -> ApiResult<Value> {
    admin.in_dashboard()?;
    if body.role == Role::Owner {
        return Err(ApiError::invalid("Invite someone as an admin or a member."));
    }
    if !(1..=30).contains(&body.expires_in_days) {
        return Err(ApiError::invalid("An invite is good for 1 to 30 days."));
    }
    let label = body.label.trim().to_string();
    if label.chars().count() > 64 || !printable(&label) {
        return Err(ApiError::invalid("A label has up to 64 characters."));
    }
    let (secret, now) = (token(""), now_ms());
    let invite = Invite { id: id("inv_"), label, role: body.role, created_at: now, expires_at: now + body.expires_in_days * DAY_MS, envs: Vec::new() };
    let url = format!("{}/invite#{secret}", state.config.public_url);
    let mut invite = invite;
    let invite = write(&state.db, move |tx| {
        still_admin(tx, &admin)?;
        tx.execute("DELETE FROM invites WHERE expires_at <= ?1", [now])?;
        tx.execute(
            "INSERT INTO invites (id, hash, label, role, created_by, created_at, expires_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
            (&invite.id, hash(&secret), &invite.label, invite.role.as_str(), &admin.person.id, now, invite.expires_at),
        )?;
        crate::envs::add_to_invite(tx, &invite.id, &admin.person.id, &body.envs)?;
        invite.envs = crate::envs::of_invite(tx, &invite.id, &admin.person.id)?;
        Ok(invite)
    })
    .await?;
    Ok(Json(json!({ "invite": invite, "url": url })))
}

pub async fn uninvite(State(state): State<AppState>, Admin(admin): Admin, Path(invite): Path<String>) -> ApiResult<Value> {
    admin.in_dashboard()?;
    write(&state.db, move |tx| {
        still_admin(tx, &admin)?;
        Ok(tx.execute("DELETE FROM invites WHERE id = ?1", [invite])?)
    })
    .await?;
    Ok(Json(json!({ "ok": true })))
}

/// The invite with this hash of its token.
pub(crate) fn find_invite(c: &Connection, hash: &str) -> Result<Invite, Refused> {
    let sql = "SELECT id, label, role, created_at, expires_at FROM invites WHERE hash = ?1 AND expires_at > ?2";
    let gone = || ApiError::new(StatusCode::NOT_FOUND, "invite_gone", "This invite was used, taken back or has run out. Ask for a new one.");
    c.query_row(sql, (hash, now_ms()), Invite::read).optional()?.ok_or_else(|| gone().into())
}

/// Use up an invite: it makes one person.
pub(crate) fn accept_invite(c: &Connection, hash: &str, mut new: NewPerson) -> Result<String, Refused> {
    let invite = find_invite(c, hash)?;
    new.role = invite.role;
    let person = add_person(c, &new)?;
    crate::envs::from_invite(c, &invite.id, &person)?;
    c.execute("DELETE FROM invites WHERE id = ?1", [invite.id])?;
    Ok(person)
}

#[derive(Deserialize)]
pub struct InviteToken {
    token: String,
}

pub async fn look(State(state): State<AppState>, Near(from): Near, Input(body): Input<InviteToken>) -> ApiResult<Value> {
    state.auth.take_from("invite", from, INVITE)?;
    let invite = write(&state.db, move |tx| find_invite(tx, &hash(&body.token))).await?;
    state.auth.give_back_from("invite", from);
    Ok(Json(json!({ "label": invite.label, "role": invite.role, "expiresAt": invite.expires_at })))
}

#[derive(Deserialize)]
pub struct Accept {
    token: String,
    handle: String,
    name: String,
    password: String,
}

pub async fn accept(State(state): State<AppState>, _page: OwnPage, Near(from): Near, Input(body): Input<Accept>) -> Result<impl IntoResponse, ApiError> {
    state.auth.take_from("invite", from, INVITE)?;
    // Looked at before the costly hash, and again in the transaction that uses it up.
    let invite = hash(&body.token);
    let look = invite.clone();
    write(&state.db, move |tx| find_invite(tx, &look)).await?;
    state.auth.give_back_from("invite", from);
    let (handle, name) = (valid_handle(&body.handle)?, valid_name(&body.name)?);
    valid_password(&body.password)?;
    let password = Some(state.auth.hash_password(body.password).await.map_err(broken)?);
    let (secret, me) = write(&state.db, move |tx| {
        let person = accept_invite(tx, &invite, NewPerson { handle, name, role: Role::Member, password, via: "invite", github: None })?;
        Ok((add_session(tx, &person)?, profile(tx, &person)?))
    })
    .await?;
    Ok(signed_in(&state, &secret, me))
}
