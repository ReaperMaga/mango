use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::body::Body;
use axum::extract::Path;
use axum::http::{Request, StatusCode};
use axum::Form;
use tower::ServiceExt;

use super::*;
use crate::testing::{As, Server};

const SECRET: &str = "shhh0123456789";

/// A pretend GitHub: who has which login, and who is in the organisation.
#[derive(Default)]
struct Hub {
    /// By code: PKCE challenge and user id.
    codes: HashMap<String, (String, i64)>,
    /// By access token: user id. Taken out, the token is dead.
    tokens: HashMap<String, i64>,
    refresh: HashMap<String, i64>,
    logins: HashMap<i64, String>,
    /// What the membership of a user answers: 200 with a state, or another status.
    member: HashMap<i64, (u16, &'static str)>,
    /// Give expiring tokens.
    expiring: bool,
    down: bool,
    limited: bool,
    made: usize,
}

type Shared = Arc<Mutex<Hub>>;

impl Hub {
    fn give(&mut self, user: i64) -> Value {
        self.made += 1;
        let access = format!("gho_{}_{user}", self.made);
        self.tokens.insert(access.clone(), user);
        if !self.expiring {
            return json!({ "access_token": access, "token_type": "bearer", "scope": "" });
        }
        let refresh = format!("ghr_{}_{user}", self.made);
        self.refresh.insert(refresh.clone(), user);
        json!({ "access_token": access, "token_type": "bearer", "scope": "", "expires_in": 28800, "refresh_token": refresh, "refresh_token_expires_in": 15897600 })
    }
}

async fn token_route(State(hub): State<Shared>, Form(f): Form<HashMap<String, String>>) -> Response {
    let mut hub = hub.lock().unwrap();
    if hub.down {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    let field = |name: &str| f.get(name).cloned().unwrap_or_default();
    if field("client_secret") != SECRET || field("client_id") != "Ov23test" {
        return Json(json!({ "error": "incorrect_client_credentials" })).into_response();
    }
    if field("grant_type") == "refresh_token" {
        return match hub.refresh.remove(&field("refresh_token")) {
            Some(user) => Json(hub.give(user)).into_response(),
            None => Json(json!({ "error": "bad_refresh_token" })).into_response(),
        };
    }
    let challenge = URL_SAFE_NO_PAD.encode(ring::digest::digest(&ring::digest::SHA256, field("code_verifier").as_bytes()));
    match hub.codes.remove(&field("code")) {
        Some((wanted, user)) if wanted == challenge && field("redirect_uri").ends_with("/api/auth/github/callback") => Json(hub.give(user)).into_response(),
        _ => Json(json!({ "error": "bad_verification_code" })).into_response(),
    }
}

fn user_of(hub: &Hub, headers: &HeaderMap) -> Option<i64> {
    hub.tokens.get(headers.get("authorization")?.to_str().ok()?.strip_prefix("Bearer ")?).copied()
}

async fn user_route(State(hub): State<Shared>, headers: HeaderMap) -> Response {
    let hub = hub.lock().unwrap();
    match user_of(&hub, &headers) {
        Some(id) => Json(json!({ "id": id, "login": hub.logins[&id], "name": null, "email": "same@example.com" })).into_response(),
        None => StatusCode::UNAUTHORIZED.into_response(),
    }
}

async fn member_route(State(hub): State<Shared>, Path(org): Path<String>, headers: HeaderMap) -> Response {
    let hub = hub.lock().unwrap();
    if hub.down {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    if hub.limited {
        return (StatusCode::FORBIDDEN, [("x-ratelimit-remaining", "0")]).into_response();
    }
    let Some(user) = user_of(&hub, &headers) else { return StatusCode::UNAUTHORIZED.into_response() };
    let (status, state) = hub.member.get(&user).copied().unwrap_or((404, ""));
    (StatusCode::from_u16(status).unwrap(), Json(json!({ "state": state, "role": "member", "organization": { "login": org } }))).into_response()
}

struct Setup {
    s: Server,
    hub: Shared,
    ada: As,
}

async fn setup(orgs: &[&str]) -> Setup {
    let hub = Shared::default();
    hub.lock().unwrap().logins = HashMap::from([(1, "Ben-Hub".into()), (2, "mel".into()), (3, "eve".into())]);
    let routes = axum::Router::new()
        .route("/login/oauth/access_token", post(token_route))
        .route("/user", get(user_route))
        .route("/user/memberships/orgs/{org}", get(member_route))
        .with_state(hub.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, routes).await.unwrap() });

    let mut s = Server::new();
    s.state.auth = Arc::new(crate::auth::Auth::with_github(Github { web: base.clone(), api: base }));
    s.router = crate::http::router(s.state.clone());
    let ada = s.browser(&s.person("ada", "Ada", "admin"));
    let body = json!({ "clientId": "Ov23test", "clientSecret": SECRET, "orgs": orgs }).to_string();
    let (status, answer) = s.ask(&ada, "PUT", "/api/github", body).await;
    assert_eq!((status, answer["hasSecret"].as_bool()), (StatusCode::OK, Some(true)));
    assert!(!answer.to_string().contains(SECRET));
    Setup { s, hub, ada }
}

/// Where an answer leads and the cookies it sets.
struct Went {
    to: String,
    cookies: HashMap<String, String>,
}

fn went(answer: Response) -> Went {
    let lines = answer.headers().get_all("set-cookie").iter().map(|v| v.to_str().unwrap().to_string());
    let cookies = lines.filter_map(|l| l.split(';').next()?.split_once('=').map(|(k, v)| (k.to_string(), v.to_string()))).collect();
    Went { to: answer.headers().get("location").map(|l| l.to_str().unwrap().to_string()).unwrap_or_default(), cookies }
}

impl Setup {
    async fn get(&self, path: &str, cookies: &str) -> Response {
        let request = Request::get(path).header("cookie", cookies).body(Body::empty()).unwrap();
        self.s.router.clone().oneshot(request).await.unwrap()
    }

    /// GitHub lets `user` through to this address; the answer is the callback's path.
    fn allow(&self, url: &str, user: i64) -> String {
        let q: HashMap<String, String> = url::Url::parse(url).unwrap().query_pairs().into_owned().collect();
        assert_eq!((q["code_challenge_method"].as_str(), q["client_id"].as_str()), ("S256", "Ov23test"));
        assert_eq!(q["redirect_uri"], "http://localhost:8480/api/auth/github/callback");
        assert!(!url.contains(SECRET));
        let mut hub = self.hub.lock().unwrap();
        hub.made += 1;
        let code = format!("code{}", hub.made);
        hub.codes.insert(code.clone(), (q["code_challenge"].clone(), user));
        format!("/api/auth/github/callback?code={code}&state={}", q["state"])
    }

    async fn sign_in(&self, user: i64, next: &str) -> Went {
        let begun = went(self.get(&format!("/api/auth/github?next={next}"), "").await);
        let back = self.allow(&begun.to, user);
        went(self.get(&back, &format!("mango_github={}", begun.cookies["mango_github"])).await)
    }

    async fn me(&self, session: &str) -> Value {
        self.s.ask(&As::Browser(session.into()), "GET", "/api/state", "").await.1["me"].clone()
    }

    /// Someone the organisation lets in, all the way to their session.
    async fn join(&self, user: i64, handle: &str) -> String {
        self.hub.lock().unwrap().member.insert(user, (200, "active"));
        let there = self.sign_in(user, "/lore").await;
        assert_eq!(there.to, "http://localhost:8480/join");
        assert!(!there.cookies.contains_key("mango_session"));
        let cookie = format!("mango_join={}", there.cookies["mango_join"]);
        let answer = self.post("/api/auth/github/join", &cookie, json!({ "handle": handle, "name": handle })).await;
        assert_eq!(answer.status(), StatusCode::OK);
        went(answer).cookies["mango_session"].clone()
    }

    async fn post(&self, path: &str, cookies: &str, body: Value) -> Response {
        let request = Request::post(path).header("cookie", cookies).header("origin", "http://localhost:8480").header("content-type", "application/json");
        self.s.router.clone().oneshot(request.body(Body::from(body.to_string())).unwrap()).await.unwrap()
    }

    fn due(&self) {
        self.s.sql("UPDATE github_members SET check_at = 1", &[]);
    }
}

fn error(code: &str) -> String {
    format!("http://localhost:8480/login?error={code}")
}

#[tokio::test]
async fn an_invite_links_the_account_and_its_number_opens_the_door() {
    let t = setup(&[]).await;
    let begun = went(t.get("/api/auth/github", "").await);
    assert!(!begun.to.contains("scope"), "nothing is asked for that isn't needed: {}", begun.to);
    // Nobody knows them, and no organisation is named.
    assert_eq!(t.sign_in(1, "/").await.to, error("not-invited"));

    let (_, made) = t.s.ask(&t.ada, "POST", "/api/invites", r#"{"label":"","role":"member","expiresInDays":1}"#).await;
    let invite = made["url"].as_str().unwrap().split('#').nth(1).unwrap().to_string();
    let answer = t.post("/api/auth/github/invite", "", json!({ "token": "wrong", "handle": "ben", "name": "Ben" })).await;
    assert_eq!(answer.status(), StatusCode::NOT_FOUND);
    let answer = t.post("/api/auth/github/invite", "", json!({ "token": invite, "handle": "ben", "name": "Ben" })).await;
    let cookie = answer.headers()["set-cookie"].to_str().unwrap().to_string();
    assert!(cookie.contains("SameSite=Lax") && cookie.contains("HttpOnly"));
    let body: Value = serde_json::from_slice(&axum::body::to_bytes(answer.into_body(), 10_000).await.unwrap()).unwrap();
    let back = t.allow(body["url"].as_str().unwrap(), 1);
    let done = went(t.get(&back, cookie.split(';').next().unwrap()).await);
    assert_eq!(done.to, "http://localhost:8480/");
    let me = t.me(&done.cookies["mango_session"]).await;
    assert_eq!((me["handle"].as_str(), me["via"].as_str(), me["password"].as_bool()), (Some("ben"), Some("invite"), Some(false)));
    assert_eq!(me["github"]["login"], "Ben-Hub");
    // Their GitHub token was not kept.
    let kept: i64 = t.s.state.db.blocking(|c| c.query_row("SELECT count(*) FROM github_members", [], |r| r.get(0)).map_err(|e| e.to_string())).unwrap();
    assert_eq!(kept, 0);

    // The login changed hands: the number is who they are, the name and the email are not.
    {
        let mut hub = t.hub.lock().unwrap();
        hub.logins.insert(1, "benjamin".into());
        hub.logins.insert(3, "Ben-Hub".into());
    }
    let again = t.sign_in(1, "/planner").await;
    assert_eq!(again.to, "http://localhost:8480/planner");
    let session = &again.cookies["mango_session"];
    assert_eq!(t.me(session).await["github"]["login"], "benjamin");
    assert_eq!(t.sign_in(3, "/").await.to, error("not-invited"));

    // GitHub is their only way in until they have a password.
    let ben = As::Browser(session.clone());
    let unlink = t.s.ask(&ben, "DELETE", "/api/auth/github/link", "").await;
    assert_eq!((unlink.0, unlink.1["error"]["code"].as_str()), (StatusCode::CONFLICT, Some("only_way_in")));
    assert_eq!(t.s.ask(&ben, "PATCH", "/api/me", r#"{"password":"long enough now"}"#).await.0, StatusCode::OK);
    assert_eq!(t.s.ask(&ben, "DELETE", "/api/auth/github/link", "").await.1["me"]["github"], Value::Null);
    assert_eq!(t.sign_in(1, "/").await.to, error("not-invited"));
}

#[tokio::test]
async fn a_state_works_once_here_and_not_for_long() {
    let t = setup(&[]).await;
    t.s.sql("UPDATE people SET github_id = 1 WHERE id = 'per_ada'", &[]);
    let start = || async { went(t.get("/api/auth/github", "").await) };
    let begun = start().await;
    let cookie = format!("mango_github={}", begun.cookies["mango_github"]);
    let back = t.allow(&begun.to, 1);
    // Another browser, with no cookie or with one of its own flow.
    let other = start().await;
    for wrong in [String::new(), format!("mango_github={}", other.cookies["mango_github"])] {
        assert_eq!(went(t.get(&back, &wrong).await).to, error("failed"));
    }
    // A state nobody gave out, even when the cookie agrees; and none at all.
    assert_eq!(went(t.get("/api/auth/github/callback?code=x&state=made-up", "mango_github=made-up").await).to, error("failed"));
    assert_eq!(went(t.get("/api/auth/github/callback?code=x", "mango_github=").await).to, error("failed"));
    let done = went(t.get(&back, &cookie).await);
    assert_eq!(done.to, "http://localhost:8480/");
    assert!(done.cookies["mango_github"].is_empty(), "the cookie is taken back");
    // Replayed.
    assert_eq!(went(t.get(&back, &cookie).await).to, error("failed"));
    // Too late.
    let begun = start().await;
    let back = t.allow(&begun.to, 1);
    t.s.sql("UPDATE github_flows SET expires_at = 1", &[]);
    assert_eq!(went(t.get(&back, &format!("mango_github={}", begun.cookies["mango_github"])).await).to, error("failed"));
    // "Cancel" on GitHub's page.
    let begun = start().await;
    let state = url::Url::parse(&begun.to).unwrap().query_pairs().find(|q| q.0 == "state").unwrap().1.to_string();
    let back = format!("/api/auth/github/callback?error=access_denied&state={state}");
    assert_eq!(went(t.get(&back, &format!("mango_github={state}")).await).to, error("denied"));
    // PKCE: a code that was meant for another flow is worth nothing.
    let (one, two) = (start().await, start().await);
    let code = t.allow(&one.to, 1).split("code=").nth(1).unwrap().split('&').next().unwrap().to_string();
    let state = &two.cookies["mango_github"];
    let back = format!("/api/auth/github/callback?code={code}&state={state}");
    assert_eq!(went(t.get(&back, &format!("mango_github={state}")).await).to, error("failed"));
}

#[tokio::test]
async fn next_never_leads_elsewhere() {
    let t = setup(&[]).await;
    let home = "http://localhost:8480/";
    for bad in ["//evil.test", "/\\evil.test", "https://evil.test", "javascript:alert(1)", "/\tevil", "/a\nb", "evil", "", "/api/logout", "\\\\evil.test"] {
        assert_eq!(local(&t.s.state, bad), home, "{bad:?}");
    }
    // Tidied up, this path would begin with two slashes: the address says whose it is.
    assert_eq!(local(&t.s.state, "/.//evil.test"), "http://localhost:8480//evil.test");
    assert_eq!(local(&t.s.state, "/device?code=ABCD-EFGH"), "http://localhost:8480/device?code=ABCD-EFGH");
    t.s.sql("UPDATE people SET github_id = 1 WHERE id = 'per_ada'", &[]);
    assert_eq!(t.sign_in(1, "//evil.test/x").await.to, home);
    assert_eq!(t.sign_in(1, "/device%3Fcode%3DABCD-EFGH").await.to, "http://localhost:8480/device?code=ABCD-EFGH");
}

#[tokio::test]
async fn an_organisation_lets_its_active_members_in() {
    let t = setup(&["acme"]).await;
    let begun = went(t.get("/api/auth/github", "").await);
    assert!(begun.to.contains("scope=read%3Aorg"));
    assert_eq!(t.sign_in(1, "/").await.to, error("not-member"));
    for (answer, code) in [((200, "pending"), "not-member"), ((403, ""), "org-blocked"), ((302, ""), "not-member"), ((500, ""), "failed"), ((200, "odd"), "not-member")] {
        t.hub.lock().unwrap().member.insert(1, answer);
        assert_eq!(t.sign_in(1, "/").await.to, error(code), "{answer:?}");
    }
    t.hub.lock().unwrap().member.insert(1, (200, "active"));
    let there = t.sign_in(1, "/lore").await;
    let cookie = format!("mango_join={}", there.cookies["mango_join"]);
    t.s.person("ben-hub", "Someone", "member");
    let shown: Value = serde_json::from_slice(&axum::body::to_bytes(t.get("/api/auth/github/join", &cookie).await.into_body(), 10_000).await.unwrap()).unwrap();
    assert_eq!(shown, json!({ "login": "Ben-Hub", "name": "Ben-Hub", "handle": "ben-hub-2", "next": "/lore" }));
    assert_eq!(t.get("/api/auth/github/join", "mango_join=guess").await.status(), StatusCode::GONE);
    let elsewhere = Request::post("/api/auth/github/join").header("cookie", &cookie).header("origin", "https://evil.test").header("content-type", "application/json");
    let answer = t.s.router.clone().oneshot(elsewhere.body(Body::from(r#"{"handle":"ben","name":"Ben"}"#)).unwrap()).await.unwrap();
    assert_eq!(answer.status(), StatusCode::FORBIDDEN);
    // A taken handle can be tried again with another.
    assert_eq!(t.post("/api/auth/github/join", &cookie, json!({ "handle": "ada", "name": "Ben" })).await.status(), StatusCode::CONFLICT);
    let session = went(t.post("/api/auth/github/join", &cookie, json!({ "handle": "ben", "name": "Ben" })).await).cookies["mango_session"].clone();
    let me = t.me(&session).await;
    assert_eq!((me["role"].as_str(), me["via"].as_str()), (Some("member"), Some("github-org")));
    assert_eq!(t.post("/api/auth/github/join", &cookie, json!({ "handle": "ben2", "name": "Ben 2" })).await.status(), StatusCode::GONE);
    // The organisation is what lets them in, so the link stays.
    assert_eq!(t.s.ask(&As::Browser(session), "DELETE", "/api/auth/github/link", "").await.0, StatusCode::CONFLICT);
}

#[tokio::test]
async fn whoever_leaves_the_organisation_loses_everything_here() {
    let t = setup(&["acme"]).await;
    let session = t.join(1, "ben").await;
    let ben = t.me(&session).await["id"].as_str().unwrap().to_string();
    let device = t.s.device(&ben, "dev_1", None);
    t.s.device(&ben, "dev_lore", None);
    t.s.sql("INSERT INTO refresh_tokens (hash, device_id, created_at) VALUES (?1, 'dev_lore', ?2)", &[&hash("mgr_x"), &now_ms()]);
    assert_eq!(t.s.ask(&As::Browser(session.clone()), "PATCH", "/api/me", r#"{"password":"long enough now"}"#).await.0, StatusCode::OK);

    // GitHub down, out of patience, or the app's secret wrong: they stay.
    for trouble in 0..2 {
        t.hub.lock().unwrap().down = trouble == 0;
        t.hub.lock().unwrap().limited = trouble == 1;
        t.due();
        assert!(t.me(&session).await.is_object());
    }
    let next: i64 = t.s.state.db.blocking(|c| c.query_row("SELECT check_at FROM github_members", [], |r| r.get(0)).map_err(|e| e.to_string())).unwrap();
    assert!((1..=CHECK_AGAIN_MS).contains(&(next - now_ms())), "asked again soon");
    t.hub.lock().unwrap().limited = false;
    t.due();
    assert!(t.me(&session).await.is_object());

    // They leave. Lore's renewal is what notices.
    t.hub.lock().unwrap().member.remove(&1);
    assert!(t.me(&session).await.is_object(), "asked a moment ago");
    t.due();
    let refresh = Request::post("/oidc/token").header("content-type", "application/x-www-form-urlencoded");
    let body = "client_id=lore-cli&grant_type=refresh_token&refresh_token=mgr_x";
    let answer = t.s.router.clone().oneshot(refresh.body(Body::from(body)).unwrap()).await.unwrap();
    assert_eq!(answer.status(), StatusCode::BAD_REQUEST);
    assert!(t.me(&session).await.is_null());
    assert_eq!(t.s.ask(&device, "GET", "/api/devices", "").await.0, StatusCode::UNAUTHORIZED);
    // Nor does the password they gave themselves help.
    let answer = t.post("/api/login", "", json!({ "handle": "ben", "password": "long enough now" })).await;
    assert_eq!(answer.status(), StatusCode::FORBIDDEN);
    assert_eq!(t.sign_in(1, "/").await.to, error("not-member"));
    // Back in the organisation, they are who they were.
    t.hub.lock().unwrap().member.insert(1, (200, "active"));
    let again = t.sign_in(1, "/").await;
    assert_eq!(t.me(&again.cookies["mango_session"]).await["id"], ben.as_str());
}

#[tokio::test]
async fn expiring_tokens_are_renewed_and_dead_ones_end_it() {
    let t = setup(&["acme"]).await;
    t.hub.lock().unwrap().expiring = true;
    let session = t.join(1, "ben").await;
    for _ in 0..3 {
        // Hours later the token has run out; GitHub gives a new one, and a new refresh token with it.
        t.hub.lock().unwrap().tokens.clear();
        t.s.sql("UPDATE github_members SET expires_at = 1", &[]);
        t.due();
        assert!(t.me(&session).await.is_object());
    }
    // An app whose secret was changed says nothing about its people.
    t.s.sql("UPDATE github SET client_secret = 'old'", &[]);
    t.s.sql("UPDATE github_members SET expires_at = 1", &[]);
    t.due();
    assert!(t.me(&session).await.is_object());
    t.s.sql("UPDATE github SET client_secret = ?1", &[&SECRET]);
    // They took the app's access away: nobody can tell any more whether they are there.
    t.hub.lock().unwrap().refresh.clear();
    t.due();
    assert!(t.me(&session).await.is_null());

    // The other kind of token, dead too.
    t.hub.lock().unwrap().expiring = false;
    let mel = t.join(2, "mel").await;
    t.hub.lock().unwrap().tokens.clear();
    t.due();
    assert!(t.me(&mel).await.is_null());
}

#[tokio::test]
async fn an_admin_can_keep_them_and_the_list_counts_at_once() {
    let t = setup(&["acme"]).await;
    let (ben, mel) = (t.join(1, "ben").await, t.join(2, "mel").await);
    let id = t.me(&ben).await["id"].as_str().unwrap().to_string();
    let (status, kept) = t.s.ask(&t.ada, "PATCH", &format!("/api/people/{id}"), r#"{"keep":true}"#).await;
    assert_eq!((status, kept["via"].as_str()), (StatusCode::OK, Some("invite")));
    // Another organisation now; mel is not in it as far as GitHub says.
    t.hub.lock().unwrap().member.clear();
    let body = json!({ "clientId": "Ov23test", "orgs": ["other"] }).to_string();
    assert_eq!(t.s.ask(&t.ada, "PUT", "/api/github", body).await.0, StatusCode::OK);
    assert!(t.me(&ben).await.is_object() && t.me(&mel).await.is_null());
    // Kept people sign in with GitHub like anyone invited.
    assert_eq!(t.sign_in(1, "/").await.to, "http://localhost:8480/");
}

#[tokio::test]
async fn linking_is_for_the_browser_that_asked_and_one_account_has_one_person() {
    let t = setup(&[]).await;
    let As::Browser(session) = &t.ada else { unreachable!() };
    let link = || async {
        let answer = t.post("/api/auth/github/link", &format!("mango_session={session}"), json!({})).await;
        let cookie = answer.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_string();
        let body: Value = serde_json::from_slice(&axum::body::to_bytes(answer.into_body(), 10_000).await.unwrap()).unwrap();
        (body["url"].as_str().unwrap().to_string(), cookie)
    };
    assert_eq!(t.s.ask(&As::Elsewhere(session.clone()), "POST", "/api/auth/github/link", "{}").await.0, StatusCode::FORBIDDEN);
    let (url, cookie) = link().await;
    // A session cookie is Strict, so it does not come back from GitHub with the browser. The flow remembers whose it was.
    let done = went(t.get(&t.allow(&url, 1), &cookie).await);
    assert_eq!(done.to, "http://localhost:8480/settings");
    assert!(!done.cookies.contains_key("mango_session"));
    assert_eq!(t.me(session).await["github"]["login"], "Ben-Hub");

    t.s.sql("INSERT INTO people (id, handle, name, role, via, github_id, created_at) VALUES ('per_mel', 'mel', 'Mel', 'member', 'invite', 2, 1)", &[]);
    let (url, cookie) = link().await;
    assert_eq!(went(t.get(&t.allow(&url, 2), &cookie).await).to, "http://localhost:8480/settings?error=taken");
    // Signed out meanwhile.
    let (url, cookie) = link().await;
    t.s.sql("DELETE FROM sessions", &[]);
    assert_eq!(went(t.get(&t.allow(&url, 3), &cookie).await).to, "http://localhost:8480/settings?error=failed");
}

#[tokio::test]
async fn settings_check_what_they_are_given() {
    let t = setup(&[]).await;
    for bad in [
        json!({ "clientId": "", "clientSecret": "x" }),
        json!({ "clientId": "a b", "clientSecret": "x" }),
        json!({ "clientId": "Ov23test", "clientSecret": "x&y=z" }),
        json!({ "clientId": "Ov23test", "orgs": ["../user"] }),
        json!({ "clientId": "Ov23test", "orgs": ["-acme"] }),
        // Another app's secret is not this one's.
        json!({ "clientId": "Ov23other" }),
    ] {
        assert_eq!(t.s.ask(&t.ada, "PUT", "/api/github", bad.to_string()).await.0, StatusCode::BAD_REQUEST, "{bad}");
    }
    let (_, off) = t.s.ask(&t.ada, "DELETE", "/api/github", "").await;
    assert_eq!((off["hasSecret"].as_bool(), off["clientId"].as_str()), (Some(false), Some("")));
    assert_eq!(went(t.get("/api/auth/github", "").await).to, error("failed"));
    assert_eq!(t.s.ask(&As::Nobody, "GET", "/api/state", "").await.1["github"], false);
}

#[tokio::test]
async fn an_admin_no_more_changes_nothing() {
    let s = Server::new();
    let eve = s.person("eve", "Eve", "admin");
    let was = crate::auth::tests::caller(&s, &s.browser(&eve)).await;
    s.sql("UPDATE people SET role = 'member' WHERE id = ?1", &[&eve]);
    let body = PutSettings { client_id: "Ov23evil".into(), client_secret: Some(SECRET.into()), orgs: vec!["evil".into()] };
    let refused = [
        put_settings(State(s.state.clone()), Admin(was.clone()), Input(body)).await.unwrap_err().code,
        delete_settings(State(s.state.clone()), Admin(was.clone())).await.unwrap_err().code,
    ];
    assert_eq!(refused, ["forbidden"; 2]);
    s.sql("DELETE FROM sessions", &[]);
    assert_eq!(unlink(State(s.state.clone()), was).await.unwrap_err().code, "unauthorized");
    let saved = s.state.db.blocking(|c| settings(c).map(|s| s.is_some()).map_err(|_| "broken".to_string())).unwrap();
    assert!(!saved);
}
