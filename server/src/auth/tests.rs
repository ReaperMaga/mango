use axum::http::{header, StatusCode};
use serde_json::{json, Value};

use super::*;
use crate::testing::{As, Server};

pub const PASSWORD: &str = "correct horse battery";
const KEY: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8g";

/// The session cookie an answer sets.
pub fn cookie_of(response: &axum::response::Response) -> Option<As> {
    let all = response.headers().get_all(header::SET_COOKIE).iter().filter_map(|v| v.to_str().ok());
    all.filter_map(|v| v.strip_prefix("mango_session=")?.split(';').next()).find(|v| !v.is_empty()).map(|v| As::Browser(v.into()))
}

/// A request from the dashboard's page, signed in as nobody.
fn page() -> As {
    As::Browser(String::new())
}

async fn owner(s: &Server) -> As {
    let code = setup_code(&s.state).await.unwrap().unwrap();
    let body = json!({ "code": code.to_lowercase().replace('-', " "), "handle": "Maria", "name": "Maria B", "password": PASSWORD });
    let answer = s.send(&page(), "POST", "/api/setup", body.to_string()).await;
    assert_eq!(answer.status(), StatusCode::OK);
    cookie_of(&answer).unwrap()
}

async fn login(s: &Server, handle: &str, password: &str) -> (StatusCode, Option<As>) {
    let answer = s.send(&page(), "POST", "/api/login", json!({ "handle": handle, "password": password }).to_string()).await;
    (answer.status(), cookie_of(&answer))
}

async fn me(s: &Server, who: &As) -> Value {
    s.ask(who, "GET", "/api/state", "").await.1["me"].clone()
}

/// Let a device in as `who`; answers its token and id.
async fn device(s: &Server, who: &As, kind: &str, key: Option<&str>) -> (As, String) {
    let (status, started) =
        s.ask(&As::Nobody, "POST", "/api/device/start", json!({ "name": "Laptop", "kind": kind, "publicKey": key }).to_string()).await;
    assert_eq!(status, StatusCode::OK, "{started}");
    let path = format!("/api/device/requests/{}", started["userCode"].as_str().unwrap());
    assert_eq!(s.ask(who, "POST", &path, json!({ "allow": true }).to_string()).await.0, StatusCode::OK);
    let poll = json!({ "deviceCode": started["deviceCode"] }).to_string();
    let (_, got) = s.ask(&As::Nobody, "POST", "/api/device/poll", poll.clone()).await;
    assert_eq!(got["status"], "ok", "{got}");
    // Once.
    assert_eq!(s.ask(&As::Nobody, "POST", "/api/device/poll", poll).await.1["status"], "expired");
    (As::Token(got["token"].as_str().unwrap().into()), got["deviceId"].as_str().unwrap().into())
}

#[tokio::test]
async fn the_first_owner_and_only_the_first() {
    let s = Server::new();
    assert_eq!(s.ask(&As::Nobody, "GET", "/api/state", "").await.1["needsSetup"], true);
    let body = |code: &str| json!({ "code": code, "handle": "eve", "name": "Eve", "password": PASSWORD }).to_string();
    let (status, e) = s.ask(&page(), "POST", "/api/setup", body("BBBB-BBBB-BBBB")).await;
    assert_eq!((status, e["error"]["code"].as_str()), (StatusCode::FORBIDDEN, Some("wrong_code")));
    // The code stays the same however often it is asked for.
    let code = setup_code(&s.state).await.unwrap().unwrap();
    assert_eq!(setup_code(&s.state).await.unwrap().unwrap(), code);
    // Another site's page can't even with the code.
    assert_eq!(s.ask(&As::Elsewhere(String::new()), "POST", "/api/setup", body(&code)).await.0, StatusCode::FORBIDDEN);

    let maria = owner(&s).await;
    let me = me(&s, &maria).await;
    assert_eq!((me["handle"].as_str(), me["role"].as_str(), me["via"].as_str()), (Some("maria"), Some("owner"), Some("setup")));
    assert_eq!((me["password"].as_bool(), me["github"].is_null()), (Some(true), true));
    assert!(me["id"].as_str().is_some_and(|i| i.len() == 16 && i.starts_with("per_")));
    assert_eq!(s.ask(&page(), "POST", "/api/setup", body(&code)).await.1["error"]["code"], "set_up");
    assert_eq!(setup_code(&s.state).await.unwrap(), None);
}

#[tokio::test]
async fn passwords_and_their_sessions() {
    let s = Server::new();
    let first = owner(&s).await;
    let (status, second) = login(&s, " MARIA ", PASSWORD).await;
    let second = second.unwrap();
    assert_eq!(status, StatusCode::OK);
    // One answer for a wrong password and for nobody.
    let ask = |handle: &str| json!({ "handle": handle, "password": "wrong password" }).to_string();
    let wrong = s.ask(&page(), "POST", "/api/login", ask("maria")).await;
    assert_eq!(wrong, s.ask(&page(), "POST", "/api/login", ask("nobody")).await);
    assert_eq!(wrong.0, StatusCode::UNAUTHORIZED);
    // Not from another site's page, nor from no page at all.
    let right = json!({ "handle": "maria", "password": PASSWORD }).to_string();
    for who in [As::Elsewhere(String::new()), As::Nobody] {
        assert_eq!(s.ask(&who, "POST", "/api/login", right.clone()).await.1["error"]["code"], "origin");
    }

    let patch = |body: Value| body.to_string();
    let (status, _) = s.ask(&second, "PATCH", "/api/me", patch(json!({ "password": "another long one", "currentPassword": "nope" }))).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = s.ask(&second, "PATCH", "/api/me", patch(json!({ "password": "another long one" }))).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = s.ask(&second, "PATCH", "/api/me", patch(json!({ "password": "short", "currentPassword": PASSWORD }))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = s.ask(&second, "PATCH", "/api/me", patch(json!({ "password": "another long one", "currentPassword": PASSWORD }))).await;
    assert_eq!(status, StatusCode::OK);
    // The browser that changed it stays, the other is out.
    assert!(me(&s, &second).await.is_object());
    assert!(me(&s, &first).await.is_null());
    assert_eq!(login(&s, "maria", PASSWORD).await.0, StatusCode::UNAUTHORIZED);

    let new = reset_password(&s.state, "maria").await.unwrap();
    assert!(me(&s, &second).await.is_null());
    let (_, third) = login(&s, "maria", &new).await;
    let third = third.unwrap();
    assert!(reset_password(&s.state, "nobody").await.is_err());
    assert_eq!(s.send(&third, "POST", "/api/logout", "").await.status(), StatusCode::OK);
    assert!(me(&s, &third).await.is_null());
}

#[tokio::test]
async fn sessions_end_without_use_and_never_store_the_secret() {
    let s = Server::new();
    let maria = owner(&s).await;
    let As::Browser(secret) = &maria else { unreachable!() };
    let stored: String = s.state.db.blocking(|c| c.query_row("SELECT hash FROM sessions", [], |r| r.get(0)).map_err(|e| e.to_string())).unwrap();
    assert!(stored != *secret && hash(secret) == stored);
    // The hash itself opens nothing.
    assert!(me(&s, &As::Browser(stored)).await.is_null());
    let day = 24 * 60 * 60 * 1000;
    s.sql("UPDATE sessions SET last_seen_at = ?1", &[&(now_ms() - 29 * day)]);
    assert!(me(&s, &maria).await.is_object());
    // That was use: it counts from now again.
    s.sql("UPDATE sessions SET last_seen_at = last_seen_at - ?1", &[&(29 * day)]);
    assert!(me(&s, &maria).await.is_object());
    s.sql("UPDATE sessions SET last_seen_at = ?1", &[&(now_ms() - 31 * day)]);
    assert!(me(&s, &maria).await.is_null());
}

#[tokio::test]
async fn cookies_are_as_strict_as_the_address_allows() {
    let dir = tempfile::tempdir().unwrap();
    let mut state = AppState::for_tests(dir.path());
    let line = session_cookie(&state, "abc");
    assert!(line.starts_with("mango_session=abc; Path=/;") && line.contains("HttpOnly; SameSite=Strict") && !line.contains("Secure"));
    let mut config = (*state.config).clone();
    config.public_url = "https://mango.example.com".into();
    state.config = std::sync::Arc::new(config);
    let line = session_cookie(&state, "abc");
    assert!(line.starts_with("__Host-mango_session=abc; Path=/;") && line.ends_with("; Secure") && !line.contains("Domain"));
}

#[tokio::test]
async fn changes_need_the_page_and_an_admin() {
    let s = Server::new();
    let maria = owner(&s).await;
    let As::Browser(secret) = maria.clone() else { unreachable!() };
    let invite = json!({ "label": "Ben", "role": "member", "expiresInDays": 7 }).to_string();
    let elsewhere = s.ask(&As::Elsewhere(secret), "POST", "/api/invites", invite.clone()).await;
    assert_eq!((elsewhere.0, elsewhere.1["error"]["code"].as_str()), (StatusCode::FORBIDDEN, Some("origin")));
    let ben = s.browser(&s.person("ben", "Ben", "member"));
    for (method, path) in [("GET", "/api/people"), ("GET", "/api/invites"), ("POST", "/api/invites"), ("GET", "/api/devices?all=1"), ("GET", "/api/github")] {
        assert_eq!(s.ask(&ben, method, path, invite.clone()).await.0, StatusCode::FORBIDDEN, "{path}");
        assert_eq!(s.ask(&As::Nobody, method, path, invite.clone()).await.0, StatusCode::UNAUTHORIZED, "{path}");
    }
    // A bad token is not saved by a good cookie beside it.
    let request = axum::http::Request::builder()
        .uri("/api/people")
        .header(header::AUTHORIZATION, "Bearer mgs_nothing")
        .header(header::COOKIE, match &maria { As::Browser(c) => format!("mango_session={c}"), _ => unreachable!() });
    let answer = tower::ServiceExt::oneshot(s.router.clone(), request.body(axum::body::Body::empty()).unwrap()).await.unwrap();
    assert_eq!(answer.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn invites_open_once_and_never_make_an_owner() {
    let s = Server::new();
    let maria = owner(&s).await;
    let new = |role: &str, days: i64| json!({ "label": "Ben", "role": role, "expiresInDays": days }).to_string();
    assert_eq!(s.ask(&maria, "POST", "/api/invites", new("owner", 7)).await.0, StatusCode::BAD_REQUEST);
    assert_eq!(s.ask(&maria, "POST", "/api/invites", new("member", 400)).await.0, StatusCode::BAD_REQUEST);
    let (_, made) = s.ask(&maria, "POST", "/api/invites", new("admin", 7)).await;
    let token = made["url"].as_str().unwrap().strip_prefix("http://localhost:8480/invite#").unwrap().to_string();
    assert!(!s.ask(&maria, "GET", "/api/invites", "").await.1.to_string().contains(&token));
    let look = s.ask(&As::Nobody, "POST", "/api/invites/look", json!({ "token": token }).to_string()).await;
    assert_eq!((look.0, look.1["role"].as_str()), (StatusCode::OK, Some("admin")));

    let accept = |handle: &str, name: &str| json!({ "token": token, "handle": handle, "name": name, "password": PASSWORD }).to_string();
    assert_eq!(s.ask(&page(), "POST", "/api/invites/accept", accept("maria", "Ben")).await.1["error"]["code"], "handle_taken");
    assert_eq!(s.ask(&page(), "POST", "/api/invites/accept", accept("ben", "MARIA b")).await.1["error"]["code"], "name_taken");
    for bad in ["../x", "-ben", "be n", "", "bén", &"b".repeat(33)] {
        assert_eq!(s.ask(&page(), "POST", "/api/invites/accept", accept(bad, "Ben")).await.0, StatusCode::BAD_REQUEST, "{bad}");
    }
    for bad in ["@ben", "", "Be\u{202e}n", "a\nb"] {
        assert_eq!(s.ask(&page(), "POST", "/api/invites/accept", accept("ben", bad)).await.0, StatusCode::BAD_REQUEST, "{bad:?}");
    }
    let answer = s.send(&page(), "POST", "/api/invites/accept", accept("ben", "Ben")).await;
    let ben = cookie_of(&answer).unwrap();
    assert_eq!(me(&s, &ben).await["role"], "admin");
    assert_eq!(s.ask(&page(), "POST", "/api/invites/accept", accept("ben2", "Ben 2")).await.1["error"]["code"], "invite_gone");

    // One that ran out, and one whose maker is no admin any more.
    let (_, made) = s.ask(&ben, "POST", "/api/invites", new("admin", 1)).await;
    let late = json!({ "token": made["url"].as_str().unwrap().split('#').nth(1).unwrap() }).to_string();
    let ben_id = me(&s, &ben).await["id"].as_str().unwrap().to_string();
    assert_eq!(s.ask(&maria, "PATCH", &format!("/api/people/{ben_id}"), json!({ "role": "member" }).to_string()).await.0, StatusCode::OK);
    assert_eq!(s.ask(&As::Nobody, "POST", "/api/invites/look", late).await.0, StatusCode::NOT_FOUND);
    let (_, made) = s.ask(&maria, "POST", "/api/invites", new("member", 1)).await;
    s.sql("UPDATE invites SET expires_at = 1", &[]);
    let late = json!({ "token": made["url"].as_str().unwrap().split('#').nth(1).unwrap() }).to_string();
    assert_eq!(s.ask(&As::Nobody, "POST", "/api/invites/look", late).await.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn the_owner_stays_and_a_deleted_handle_is_gone_for_good() {
    let s = Server::new();
    let maria = owner(&s).await;
    let maria_id = me(&s, &maria).await["id"].as_str().unwrap().to_string();
    let ada = s.browser(&s.person("ada", "Ada", "admin"));
    let path = format!("/api/people/{maria_id}");
    assert_eq!(s.ask(&ada, "DELETE", &path, "").await.1["error"]["code"], "owner");
    assert_eq!(s.ask(&ada, "PATCH", &path, json!({ "role": "member" }).to_string()).await.1["error"]["code"], "owner");
    assert_eq!(s.ask(&ada, "PATCH", "/api/people/per_ada", json!({ "role": "owner" }).to_string()).await.1["error"]["code"], "owner");
    assert_eq!(s.ask(&ada, "PATCH", "/api/people/per_nobody", json!({ "role": "member" }).to_string()).await.0, StatusCode::NOT_FOUND);

    let ben = s.person("ben", "Ben", "member");
    let (browser, phone) = (s.browser(&ben), s.device(&ben, "dev_1", None));
    assert_eq!(s.ask(&ada, "DELETE", "/api/people/per_ben", "").await.0, StatusCode::OK);
    assert!(me(&s, &browser).await.is_null() && me(&s, &phone).await.is_null());
    assert_eq!(s.ask(&ada, "DELETE", "/api/people/per_ben", "").await.0, StatusCode::NOT_FOUND);
    let again = NewPerson { handle: "ben".into(), name: "Ben".into(), role: Role::Member, password: None, via: "invite", github: None };
    let refused = write(&s.state.db, move |tx| add_person(tx, &again)).await.unwrap_err();
    assert_eq!(refused.code, "handle_taken");
}

#[tokio::test]
async fn a_device_signs_in_and_out() {
    let s = Server::new();
    let maria = owner(&s).await;
    let start = |kind: &str, key: Value| json!({ "name": "Laptop", "kind": kind, "publicKey": key }).to_string();
    let refused = [
        start("desktop", Value::Null),
        start("phone", Value::Null),
        start("lore", Value::Null),
        start("desktop", json!("ssh-rsa AAAAB3Nz")),
        start("desktop", json!("ssh-ed25519 AAAA")),
        start("desktop", json!(format!("command=\"x\" {KEY}"))),
        start("desktop", json!(format!("{KEY}\nssh-ed25519 AAAA"))),
    ];
    for body in refused {
        assert_eq!(s.ask(&As::Nobody, "POST", "/api/device/start", body.clone()).await.0.as_u16() / 100, 4, "{body}");
    }

    let (_, started) = s.ask(&As::Nobody, "POST", "/api/device/start", start("desktop", json!(format!("{KEY} maria@laptop")))).await;
    let code = started["userCode"].as_str().unwrap();
    assert!(code.len() == 9 && code.chars().all(|c| "BCDFGHJKLMNPQRSTVWXZ-".contains(c)), "{code}");
    assert_eq!(started["verificationUrl"], format!("http://localhost:8480/device?code={code}"));
    let poll = json!({ "deviceCode": started["deviceCode"] }).to_string();
    assert_eq!(s.ask(&As::Nobody, "POST", "/api/device/poll", poll.clone()).await.1["status"], "pending");
    // The code is no device code, and nobody lets a device in without signing in.
    assert_eq!(s.ask(&As::Nobody, "POST", "/api/device/poll", json!({ "deviceCode": code }).to_string()).await.1["status"], "expired");
    let path = format!("/api/device/requests/{}", code.to_lowercase().replace('-', ""));
    assert_eq!(s.ask(&As::Nobody, "GET", &path, "").await.0, StatusCode::UNAUTHORIZED);
    let (_, shown) = s.ask(&maria, "GET", &path, "").await;
    assert_eq!((shown["kind"].as_str(), shown["name"].as_str(), shown["userCode"].as_str()), (Some("desktop"), Some("Laptop"), Some(code)));
    assert_eq!(s.ask(&maria, "POST", &path, json!({ "allow": false }).to_string()).await.0, StatusCode::OK);
    assert_eq!(s.ask(&maria, "POST", &path, json!({ "allow": true }).to_string()).await.0, StatusCode::NOT_FOUND);
    assert_eq!(s.ask(&As::Nobody, "POST", "/api/device/poll", poll).await.1["status"], "denied");

    let (laptop, id) = device(&s, &maria, "desktop", Some(KEY)).await;
    let (phone, _) = device(&s, &maria, "phone", Some(&KEY.replace("Hh8g", "Hh8h"))).await;
    assert_eq!(me(&s, &laptop).await["handle"], "maria");
    assert_eq!(device_key(&s.state, &id).await.unwrap().as_deref(), Some(KEY));
    // Signing in again keeps the device and ends its old token.
    let (again, same) = device(&s, &maria, "desktop", Some(KEY)).await;
    assert_eq!(same, id);
    assert!(me(&s, &laptop).await.is_null() && me(&s, &again).await.is_object());
    // A device's token makes no new way in and ends nothing but itself.
    let (_, waiting) = s.ask(&As::Nobody, "POST", "/api/device/start", start("desktop", json!(KEY))).await;
    let path = format!("/api/device/requests/{}", waiting["userCode"].as_str().unwrap());
    let person = me(&s, &again).await["id"].as_str().unwrap().to_string();
    let forbidden = [
        ("POST", path, json!({ "allow": true })),
        ("POST", "/api/invites".into(), json!({ "label": "", "role": "admin", "expiresInDays": 7 })),
        ("PATCH", "/api/me".into(), json!({ "password": "another long one", "currentPassword": PASSWORD })),
        ("PATCH", format!("/api/people/{person}"), json!({ "keep": true })),
        ("DELETE", format!("/api/devices/{id}"), json!({})),
        ("PUT", "/api/github".into(), json!({ "clientId": "x", "clientSecret": "y" })),
    ];
    for (method, path, body) in forbidden {
        assert_eq!(s.ask(&phone, method, &path, body.to_string()).await.1["error"]["code"], "dashboard_only", "{method} {path}");
    }
    assert_eq!(s.ask(&again, "DELETE", &format!("/api/devices/{id}"), "").await.0, StatusCode::OK);
    assert!(me(&s, &again).await.is_null() && me(&s, &phone).await.is_object());

    // Others' devices: an admin may end them, a member can't tell they are there.
    let ben = s.browser(&s.person("ben", "Ben", "member"));
    let left = s.ask(&maria, "GET", "/api/devices", "").await.1[0]["id"].as_str().unwrap().to_string();
    assert_eq!(s.ask(&ben, "DELETE", &format!("/api/devices/{left}"), "").await.0, StatusCode::NOT_FOUND);
    s.device("per_ben", "dev_ben", None);
    assert_eq!(s.ask(&maria, "GET", "/api/devices?all=1", "").await.1.as_array().unwrap().len(), 2);
    assert_eq!(s.ask(&maria, "DELETE", "/api/devices/dev_ben", "").await.0, StatusCode::OK);
}

#[tokio::test]
async fn codes_can_not_be_guessed_at_leisure_and_run_out() {
    let s = Server::new();
    let maria = owner(&s).await;
    for _ in 0..10 {
        assert_eq!(s.ask(&maria, "GET", "/api/device/requests/BBBB-BBBB", "").await.0, StatusCode::NOT_FOUND);
    }
    assert_eq!(s.ask(&maria, "GET", "/api/device/requests/BBBB-BBBB", "").await.0, StatusCode::TOO_MANY_REQUESTS);

    let s = Server::new();
    let maria = owner(&s).await;
    let body = json!({ "name": "Laptop", "kind": "desktop", "publicKey": KEY }).to_string();
    let (_, started) = s.ask(&As::Nobody, "POST", "/api/device/start", body.clone()).await;
    s.sql("UPDATE device_requests SET expires_at = ?1", &[&now_ms()]);
    let path = format!("/api/device/requests/{}", started["userCode"].as_str().unwrap());
    assert_eq!(s.ask(&maria, "POST", &path, json!({ "allow": true }).to_string()).await.0, StatusCode::NOT_FOUND);
    let poll = json!({ "deviceCode": started["deviceCode"] }).to_string();
    assert_eq!(s.ask(&As::Nobody, "POST", "/api/device/poll", poll).await.1["status"], "expired");
    let mut last = StatusCode::OK;
    for _ in 0..30 {
        last = s.ask(&As::Nobody, "POST", "/api/device/start", body.clone()).await.0;
    }
    assert_eq!(last, StatusCode::TOO_MANY_REQUESTS);
}

#[tokio::test]
async fn whose_keys_come_off_the_machines() {
    let s = Server::new();
    let other = KEY.replace("Hh8g", "Hh8h");
    for (person, role) in [("ada", "admin"), ("ben", "admin"), ("mel", "member")] {
        s.person(person, person, role);
    }
    s.device("per_ada", "dev_1", Some(KEY));
    s.device("per_ada", "dev_2", Some(&other));
    s.device("per_ben", "dev_3", Some(&other));
    // A member claiming someone's key keeps nothing alive.
    s.device("per_mel", "dev_4", Some(KEY));
    let keys = |person: &str| {
        let person = person.to_string();
        s.state.db.blocking(move |c| devices::keys_nobody_else_has(c, &person).map_err(|_| "no".to_string())).unwrap()
    };
    assert_eq!(keys("per_ada"), [KEY.to_string()]);
    let one = |id: &str| s.state.db.blocking(|c| end_device(c, id).map_err(|_| "no".to_string())).unwrap();
    assert_eq!(one("dev_1").as_deref(), Some(KEY));
    assert_eq!(one("dev_2"), None);
    assert_eq!(one("dev_3"), Some(other));
}

#[tokio::test]
async fn long_connections_learn_that_a_sign_in_ended() {
    let s = Server::new();
    let ada = s.person("ada", "Ada", "admin");
    s.browser(&ada);
    let caller = |c: &Caller| c.clone();
    let session: String = s.state.db.blocking(|c| c.query_row("SELECT hash FROM sessions", [], |r| r.get(0)).map_err(|e| e.to_string())).unwrap();
    let who = caller(&find(&s.state, session, false).await.unwrap().unwrap());
    assert!(is_alive(&s.state, &who).await);
    s.sql("UPDATE people SET role = 'member'", &[]);
    assert!(!is_alive(&s.state, &who).await);
    s.sql("UPDATE people SET role = 'admin'", &[]);
    s.sql("DELETE FROM sessions", &[]);
    assert!(!is_alive(&s.state, &who).await);
}

#[test]
fn addresses_count_by_network() {
    let n = |s: &str| network(s.parse().unwrap()).to_string();
    assert_eq!(n("203.0.113.9"), "203.0.113.9");
    assert_eq!(n("::ffff:203.0.113.9"), "203.0.113.9");
    assert_eq!(n("2001:db8:1:2:3:4:5:6"), n("2001:db8:1:2:ffff::1"));
    assert_ne!(n("2001:db8:1:2::1"), n("2001:db8:1:3::1"));
}
