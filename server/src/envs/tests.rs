use std::time::Duration;

use futures_util::StreamExt;
use serde_json::{json, Value};
use tokio::net::TcpListener;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::Message;

use crate::testing::{As, Server};

const KEY: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f me@laptop";

type Ws = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

/// The server on a real port.
async fn listen(s: &Server) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let at = listener.local_addr().unwrap().to_string();
    tokio::spawn(crate::http::serve(listener, None, s.state.clone(), s.router.clone()));
    super::start(&s.state);
    at
}

async fn connect(at: &str, who: &As) -> Result<Ws, u16> {
    let mut request = format!("ws://{at}/api/events").into_client_request().unwrap();
    let h = request.headers_mut();
    let cookie = |s: &str| format!("mango_session={s}").parse().unwrap();
    match who {
        As::Nobody => {}
        As::Token(t) => drop(h.insert("authorization", format!("Bearer {t}").parse().unwrap())),
        As::Browser(s) => {
            h.insert("cookie", cookie(s));
            h.insert("origin", "http://localhost:8480".parse().unwrap());
        }
        As::Elsewhere(s) => {
            h.insert("cookie", cookie(s));
            h.insert("origin", "https://evil.test".parse().unwrap());
        }
    }
    match tokio_tungstenite::connect_async(request).await {
        Ok((ws, _)) => Ok(ws),
        Err(tokio_tungstenite::tungstenite::Error::Http(r)) => Err(r.status().as_u16()),
        Err(e) => panic!("{e}"),
    }
}

/// What the terminal `id` said until it ended or `until` appeared. None: the connection was closed, with this code.
async fn hear(ws: &mut Ws, id: &str, until: &str) -> Result<String, u16> {
    let mut said = String::new();
    loop {
        let message = tokio::time::timeout(Duration::from_secs(10), ws.next()).await.expect("nothing within 10 s");
        match message {
            Some(Ok(Message::Text(t))) => {
                let v: Value = serde_json::from_str(&t).unwrap();
                assert_eq!(v["payload"]["id"], id, "another's terminal");
                if v["event"] == "pty://exit" {
                    return Ok(said + "<exit>");
                }
                said += v["payload"]["data"].as_str().unwrap();
                if !until.is_empty() && said.contains(until) {
                    return Ok(said);
                }
            }
            Some(Ok(Message::Close(f))) => return Err(f.map_or(1005, |f| f.code.into())),
            Some(Ok(_)) => {}
            Some(Err(_)) | None => return Err(1006),
        }
    }
}

/// A terminal as a command would open it for `who`; `cat` echoes what is written.
async fn terminal(s: &Server, who: &As, script: &str) -> String {
    let id = mango_envs::pty::start(&s.state.envs.0.ctx, None, 80, 24, ["sh", "-c", script].map(String::from).to_vec(), &[]).unwrap();
    // It has spoken before anyone knows whose it is.
    tokio::time::sleep(Duration::from_millis(100)).await;
    s.state.envs.0.hub.claim(&id, &caller(s, who).await, None);
    id
}

async fn caller(s: &Server, who: &As) -> crate::auth::Caller {
    use axum::extract::FromRequestParts;
    let request = match who {
        As::Browser(b) => axum::http::Request::builder().header("cookie", format!("mango_session={b}")),
        As::Token(t) => axum::http::Request::builder().header("authorization", format!("Bearer {t}")),
        _ => unreachable!(),
    };
    let mut parts = request.body(()).unwrap().into_parts().0;
    <crate::auth::Caller as FromRequestParts<_>>::from_request_parts(&mut parts, &s.state).await.unwrap()
}

#[tokio::test]
async fn other_pages_and_strangers_are_refused_everywhere() {
    let s = Server::new();
    let at = listen(&s).await;
    let ada = s.person("ada", "Ada", "admin");
    let As::Browser(cookie) = s.browser(&ada) else { unreachable!() };
    for (who, status) in [(As::Nobody, 401), (As::Token("mgs_nope".into()), 401), (As::Elsewhere(cookie), 403)] {
        for (method, path) in [
            ("POST", "/api/call/env_hosts"),
            ("POST", "/api/call/pty_spawn"),
            ("PUT", "/api/sync/envs/a"),
            ("POST", "/api/sync/envs/a/access"),
            ("PUT", "/api/envs/a/people/per_ada"),
            ("DELETE", "/api/envs/a/people/per_ada"),
        ] {
            assert_eq!(s.ask(&who, method, path, "{}").await.0, status, "{who:?} {path}");
        }
        assert_eq!(connect(&at, &who).await.err(), Some(status), "{who:?}");
        if !matches!(who, As::Elsewhere(_)) {
            for path in ["/api/sync/envs", "/api/envs/a/people"] {
                assert_eq!(s.ask(&who, "GET", path, "").await.0, status);
            }
        }
    }
}

#[tokio::test]
async fn only_the_known_commands_run() {
    let s = Server::new();
    let ada = s.browser(&s.person("ada", "Ada", "admin"));
    for no in ["pty_spawn", "env_desktop_open", "fs_read_file", "agent_spawn", "ENV_HOSTS", "..%2Fx"] {
        assert_eq!(s.ask(&ada, "POST", &format!("/api/call/{no}"), "{}").await.0, 404, "{no}");
    }
    assert_eq!(s.ask(&ada, "POST", "/api/call/env_hosts", "").await, (200.try_into().unwrap(), json!([])));
    assert_eq!(s.ask(&ada, "POST", "/api/call/env_hosts", "{").await.0, 400);
    let (status, body) = s.ask(&ada, "POST", "/api/call/env_ping", r#"{"hostId":"gone"}"#).await;
    assert_eq!((status.as_u16(), body["error"]["code"].as_str()), (404, Some("not_found")));
    // A key file on the server is not a request's to name.
    let host = json!({ "host": { "id": "", "name": "Forge", "ssh": "me@forge.test", "port": null, "identityFile": "/etc/hostname", "incusRemote": null, "tailscale": null } });
    let (_, saved) = s.ask(&ada, "POST", "/api/call/env_host_save", host.to_string()).await;
    assert_eq!((&saved["name"], &saved["identityFile"]), (&json!("Forge"), &Value::Null));
}

#[tokio::test]
async fn a_terminal_is_its_openers_alone() {
    let s = Server::new();
    let at = listen(&s).await;
    let (ada, bob) = (s.person("ada", "Ada", "owner"), s.person("bob", "Bob", "admin"));
    let (hers, his, her_other) = (s.browser(&ada), s.browser(&bob), s.browser(&ada));
    let mut her_ws = connect(&at, &hers).await.unwrap();
    let mut other_ws = [connect(&at, &his).await.unwrap(), connect(&at, &her_other).await.unwrap()];

    let id = terminal(&s, &hers, "echo early; cat").await;
    assert!(hear(&mut her_ws, &id, "early").await.is_ok());
    for who in [&his, &her_other] {
        for (command, args) in [("pty_write", json!({ "id": id, "data": "evil\n" })), ("pty_resize", json!({ "id": id, "cols": 1, "rows": 1 })), ("pty_kill", json!({ "id": id }))] {
            assert_eq!(s.ask(who, "POST", &format!("/api/call/{command}"), args.to_string()).await.0, 404, "{command}");
        }
    }
    let write = json!({ "id": id, "data": "hello\n" }).to_string();
    assert_eq!(s.ask(&hers, "POST", "/api/call/pty_write", write).await.0, 200);
    let said = hear(&mut her_ws, &id, "hello\r\nhello").await.unwrap();
    assert!(!said.contains("evil"));

    // The page is loaded again: what was said meanwhile is not lost, nor is the end.
    her_ws.close(None).await.unwrap();
    while her_ws.next().await.is_some() {}
    tokio::time::sleep(Duration::from_millis(100)).await;
    s.ask(&hers, "POST", "/api/call/pty_write", json!({ "id": id, "data": "meanwhile\n\u{4}" }).to_string()).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    let mut her_ws = connect(&at, &hers).await.unwrap();
    assert!(hear(&mut her_ws, &id, "").await.unwrap().ends_with("meanwhile\r\n<exit>"));
    assert_eq!(s.ask(&hers, "POST", "/api/call/pty_write", json!({ "id": id, "data": "x" }).to_string()).await.0, 404);

    // Nobody else heard any of it.
    for ws in &mut other_ws {
        let next = tokio::time::timeout(Duration::from_millis(200), async {
            loop {
                match ws.next().await {
                    Some(Ok(Message::Ping(_))) => {}
                    other => return other,
                }
            }
        });
        assert!(next.await.is_err());
    }
}

#[tokio::test]
async fn everything_ends_with_the_sign_in() {
    let s = Server::new();
    let at = listen(&s).await;
    let ada = s.person("ada", "Ada", "admin");
    let (browser, laptop) = (s.browser(&ada), s.device(&ada, "dev_laptop", None));
    // An admin who becomes a member starts over: what they may do is another thing now.
    for (who, end, over) in [(&browser, "DELETE FROM sessions", true), (&laptop, "UPDATE people SET role = 'member'", false)] {
        let mut ws = connect(&at, who).await.unwrap();
        let id = terminal(&s, who, "echo ready; exec sleep 100").await;
        hear(&mut ws, &id, "ready").await.unwrap();
        s.sql(end, &[]);
        s.state.ended.send_modify(|n| *n += 1);
        // Depending on who looks first, the terminal's end is heard or not; the connection closes.
        let closed = match hear(&mut ws, &id, "").await {
            Ok(_) => hear(&mut ws, &id, "").await.unwrap_err(),
            Err(code) => code,
        };
        assert_eq!(closed, 4401);
        let ctx = s.state.envs.0.ctx.clone();
        assert!(mango_envs::pty::pty_write(ctx, id, "x".into()).await.is_err(), "still running");
        assert_eq!(connect(&at, who).await.is_err(), over);
    }
}

#[tokio::test]
async fn a_browser_that_does_not_listen_is_let_go() {
    let hub = super::Hub::default();
    let s = Server::new();
    let who = s.browser(&s.person("ada", "Ada", "admin"));
    let owner = caller(&s, &who).await;
    let (_, heard) = hub.connect(&owner.session);
    hub.claim("t", &owner, None);
    let fast = hub.clone();
    let started = std::time::Instant::now();
    tokio::task::spawn_blocking(move || {
        for _ in 0..=super::BEHIND {
            fast.emit("pty://data", json!({ "id": "t", "data": "x" }));
        }
    })
    .await
    .unwrap();
    assert!(started.elapsed() >= super::PATIENCE);
    assert!(hub.room().sockets.is_empty());
    assert_eq!(heard.len(), super::BEHIND);
    // What nobody hears is kept, but not without end.
    let big = "y".repeat(100_000);
    for _ in 0..50 {
        hub.emit("pty://data", json!({ "id": "t", "data": big }));
    }
    assert!(hub.room().terminals["t"].size <= super::KEPT);
}

fn machine(name: &str) -> Value {
    json!({ "kind": "machine", "name": name, "ssh": "me@box.test", "port": 2222, "publicAddress": null, "incusRemote": null, "tailscaleTags": null, "instance": "box" })
}

fn incus(name: &str) -> Value {
    json!({ "kind": "incus", "name": name, "ssh": "me@forge.test", "port": null, "publicAddress": "203.0.113.4", "incusRemote": "r", "tailscaleTags": ["tag:mango"], "instance": null })
}

#[tokio::test]
async fn the_list_is_shared_by_revisions() {
    let s = Server::new();
    let ada = s.person("ada", "Ada", "admin");
    let (a, b) = (s.device(&ada, "dev_a", None), s.device(&ada, "dev_b", None));
    let put = async |who: &As, id: &str, base: i64, data: Value| {
        let (status, body) = s.ask(who, "PUT", &format!("/api/sync/envs/{id}"), json!({ "base": base, "data": data }).to_string()).await;
        (status.as_u16(), body)
    };
    let (status, one) = put(&a, "e1", 0, machine("Box")).await;
    assert_eq!((status, &one["rev"], &one["updatedBy"], &one["data"]), (200, &json!(1), &json!("ada"), &machine("Box")));
    assert_eq!(put(&a, "e2", 0, incus("Forge")).await.1["data"], incus("Forge"));

    // Both changed the same revision: the second is told what is there now.
    assert_eq!(put(&a, "e1", 1, machine("Box A")).await.1["rev"], 3);
    let (status, body) = put(&b, "e1", 1, machine("Box B")).await;
    assert_eq!((status, body["error"]["code"].as_str(), &body["current"]["rev"], &body["current"]["data"]["name"]), (409, Some("conflict"), &json!(3), &json!("Box A")));
    assert_eq!(put(&b, "e1", 0, machine("Box B")).await.0, 409);
    assert_eq!(put(&b, "e9", 7, machine("New")).await, (409, json!({ "error": body["error"], "current": null })));
    // The same again is no change.
    assert_eq!(put(&b, "e1", 3, machine("Box A")).await.1["rev"], 3);

    // The dashboard sees and changes the same list.
    let browser = s.browser(&ada);
    let (_, hosts) = s.ask(&browser, "POST", "/api/call/env_hosts", "").await;
    assert_eq!(hosts.as_array().unwrap().len(), 2);
    let m = &hosts[0]["machine"];
    assert!(m["keyFile"].as_str().unwrap().ends_with("/ssh/id_ed25519"));
    assert!(m["publicKey"].as_str().unwrap().ends_with(" mango-machine:e1"));
    let mut forge = hosts[1].clone();
    forge["name"] = json!("Forge 2");
    s.ask(&browser, "POST", "/api/call/env_host_save", json!({ "host": forge }).to_string()).await;
    let (_, list) = s.ask(&a, "GET", "/api/sync/envs?since=3", "").await;
    assert_eq!((&list["rev"], &list["envs"][0]["id"], &list["envs"][0]["data"]["name"]), (&json!(4), &json!("e2"), &json!("Forge 2")));
    assert_eq!(list["envs"].as_array().unwrap().len(), 1);

    let bad = |f: fn(&mut Value)| {
        let mut v = machine("Box");
        f(&mut v);
        v
    };
    for v in [
        bad(|v| v["ssh"] = json!("-oProxyCommand=id")),
        bad(|v| v["ssh"] = json!("me@box;id")),
        bad(|v| v["instance"] = json!("../x")),
        bad(|v| v["instance"] = Value::Null),
        bad(|v| v["kind"] = json!("incus")),
        bad(|v| v["kind"] = json!("other")),
        bad(|v| v["publicAddress"] = json!("a b")),
    ] {
        assert_eq!(put(&a, "e1", 3, v.clone()).await.0, 400, "{v}");
    }
    for id in ["-x", "a%2Fb", "a.b", &"x".repeat(65)] {
        assert_eq!(put(&a, id, 0, machine("Box")).await.0, 400, "{id}");
    }
    assert_eq!(s.ask(&a, "GET", "/api/sync/envs?since=4", "").await.1["envs"], json!([]), "refused changes left nothing");
}

#[tokio::test]
async fn a_removed_entry_leaves_a_tombstone() {
    let s = Server::new();
    let ada = s.person("ada", "Ada", "admin");
    let a = s.device(&ada, "dev_a", None);
    // Nothing listens there: taking the key off fails at once.
    let mut gone = machine("Box");
    gone["ssh"] = json!("me@127.0.0.1");
    gone["port"] = json!(1);
    s.ask(&a, "PUT", "/api/sync/envs/e1", json!({ "base": 0, "data": gone }).to_string()).await;
    assert_eq!(s.ask(&a, "PUT", "/api/sync/envs/e1", r#"{"base":0,"data":null}"#).await.0, 409);
    let (status, body) = s.ask(&a, "PUT", "/api/sync/envs/e1", r#"{"base":1,"data":null}"#).await;
    assert_eq!((status.as_u16(), &body["rev"], &body["data"]), (200, &json!(2), &Value::Null));
    assert_eq!(s.ask(&a, "GET", "/api/sync/envs?since=1", "").await.1["envs"][0]["data"], Value::Null);
    assert_eq!(s.ask(&a, "POST", "/api/call/env_hosts", "").await.1, json!([]));
    assert!(std::path::Path::new(&s.state.envs.0.key.file).is_file(), "the server's own key stays");
    assert_eq!(s.ask(&a, "PUT", "/api/sync/envs/none", r#"{"base":0,"data":null}"#).await.0, 404);
    // And it can come back, on top of the tombstone.
    assert_eq!(s.ask(&a, "PUT", "/api/sync/envs/e1", json!({ "base": 2, "data": gone }).to_string()).await.1["rev"], 3);

    // The dashboard's own removal does the same.
    s.ask(&s.browser(&ada), "POST", "/api/call/env_host_remove", r#"{"id":"e1"}"#).await;
    let (_, list) = s.ask(&a, "GET", "/api/sync/envs", "").await;
    assert_eq!((&list["envs"][0]["rev"], &list["envs"][0]["data"]), (&json!(4), &Value::Null));
}

#[tokio::test]
async fn a_key_that_could_not_come_off_is_named_and_tried_again() {
    let s = Server::new();
    let ada = s.person("ada", "Ada", "admin");
    let laptop = s.device(&ada, "dev_laptop", Some(KEY));
    let mut away = machine("Box");
    away["ssh"] = json!("me@127.0.0.1");
    away["port"] = json!(1);
    s.ask(&laptop, "PUT", "/api/sync/envs/e1", json!({ "base": 0, "data": away }).to_string()).await;
    for (who, path, status) in [
        (s.browser(&ada), "/api/sync/envs/e1/access", 403),
        (s.device(&ada, "dev_keyless", None), "/api/sync/envs/e1/access", 403),
        (laptop.clone(), "/api/sync/envs/nope/access", 404),
    ] {
        assert_eq!(s.ask(&who, "POST", path, "").await.0, status, "{who:?}");
    }
    let (status, body) = s.ask(&laptop, "POST", "/api/sync/envs/e1/access", "").await;
    assert_eq!(status, 422, "{body}");
    // It may have arrived before the connection broke: a revoke still goes there.
    let (_, gone) = s.ask(&s.browser(&ada), "DELETE", "/api/devices/dev_laptop", "").await;
    assert_eq!(gone["unreachable"], json!(["Box"]));
    super::sync::try_again(&s.state).await;
    assert_eq!(keys(&s), [("e1".into(), KEY.rsplit_once(' ').unwrap().0.into(), true)]);
}

/// Environment, key, and whether it has to come off.
fn keys(s: &Server) -> Vec<(String, String, bool)> {
    let read = |c: &mut rusqlite::Connection| {
        let mut all = c.prepare("SELECT env_id, public_key, revoked_at IS NOT NULL FROM env_access ORDER BY env_id, public_key")?;
        let all = all.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<Vec<_>, _>>();
        all
    };
    s.state.db.blocking(|c| read(c).map_err(|e: rusqlite::Error| e.to_string())).unwrap()
}

#[tokio::test]
async fn a_device_never_holds_the_servers_own_key() {
    let s = Server::new();
    let ada = s.person("ada", "Ada", "admin");
    let own = s.state.envs.0.key.public.clone();
    let sly = s.device(&ada, "dev_sly", Some(&own));
    s.ask(&sly, "PUT", "/api/sync/envs/e1", json!({ "base": 0, "data": machine("Box") }).to_string()).await;
    assert_eq!(s.ask(&sly, "POST", "/api/sync/envs/e1/access", "").await.0, 400);
    let noted = s.state.db.blocking(|c| c.query_row("SELECT COUNT(*) FROM env_access", [], |r| r.get::<_, i64>(0)).map_err(|e| e.to_string()));
    assert_eq!(noted.unwrap(), 0);
}

#[test]
fn a_dashboard_terminal_can_not_talk_to_ssh_itself() {
    let dir = tempfile::tempdir().unwrap();
    super::prepare_ssh(dir.path(), "x").unwrap();
    assert!(std::fs::read_to_string(dir.path().join("config")).unwrap().contains("\n  EscapeChar none\n"));
}

/* ---------- private, and let in ---------- */

/// A machine where nothing listens: every try there fails at once.
fn away(name: &str) -> Value {
    let mut v = machine(name);
    v["ssh"] = json!("me@127.0.0.1");
    v["port"] = json!(1);
    v
}

async fn share(s: &Server, who: &As, id: &str, data: Value) {
    let (status, body) = s.ask(who, "PUT", &format!("/api/sync/envs/{id}"), json!({ "base": 0, "data": data }).to_string()).await;
    assert_eq!(status, 200, "{body}");
}

/// `(id, name or none, whose)` of what changed after `since`.
async fn heard(s: &Server, who: &As, since: i64) -> Vec<(String, Option<String>, Option<String>)> {
    let (status, list) = s.ask(who, "GET", &format!("/api/sync/envs?since={since}"), "").await;
    assert_eq!(status, 200);
    let text = |v: &Value| v.as_str().map(String::from);
    list["envs"].as_array().unwrap().iter().map(|e| (text(&e["id"]).unwrap(), text(&e["data"]["name"]), text(&e["access"]["owner"]["handle"]))).collect()
}

fn code(body: &Value) -> &str {
    body["error"]["code"].as_str().unwrap_or("done")
}

#[tokio::test]
async fn an_environment_is_its_owners_alone() {
    let s = Server::new();
    let (ada, boss, bob, mia) = (s.person("ada", "Ada", "admin"), s.person("boss", "Boss", "owner"), s.person("bob", "Bob", "admin"), s.person("mia", "Mia", "member"));
    let hers = s.device(&ada, "dev_ada", None);
    share(&s, &hers, "e1", away("Box")).await;
    share(&s, &s.browser(&bob), "e2", away("Bob's")).await;
    assert_eq!(heard(&s, &hers, 0).await, [("e1".into(), Some("Box".into()), None)]);

    // Not the server's owner, not another admin, not a member: to them it isn't there.
    for person in [&boss, &bob, &mia] {
        let (browser, device) = (s.browser(person), s.device(person, &format!("dev_{person}"), Some(KEY)));
        assert!(!heard(&s, &device, 0).await.iter().any(|(id, ..)| id == "e1"), "{person}");
        let (_, hosts) = s.ask(&browser, "POST", "/api/call/env_hosts", "").await;
        assert!(!hosts.to_string().contains("Box"), "{person}");
        for (method, path, body) in [
            ("POST", "/api/sync/envs/e1/access", json!({})),
            ("PUT", "/api/sync/envs/e1", json!({ "base": 1, "data": null })),
            ("GET", "/api/envs/e1/people", json!({})),
            ("PUT", "/api/envs/e1/people/per_mia", json!({})),
            ("DELETE", "/api/envs/e1/people/per_mia", json!({})),
            ("POST", "/api/call/env_host_remove", json!({ "id": "e1" })),
            ("POST", "/api/call/env_ping", json!({ "hostId": "e1" })),
        ] {
            let (status, body) = s.ask(&device, method, path, body.to_string()).await;
            assert_eq!((status.as_u16(), code(&body)), (404, "not_found"), "{person} {method} {path}");
        }
        let taken = s.ask(&device, "PUT", "/api/sync/envs/e1", json!({ "base": 0, "data": away("Mine") }).to_string()).await.0;
        assert_eq!(taken, if *person == mia { 403 } else { 404 });
    }
    assert_eq!(heard(&s, &hers, 0).await[0].1.as_deref(), Some("Box"));
    assert_eq!(keys(&s), []);
    // An id nobody has yet is as unknown as someone else's.
    assert_eq!(s.ask(&s.browser(&bob), "GET", "/api/envs/nope/people", "").await.0, 404);
}

/// Every command, by someone who is not in the environment it names: refused before anything runs.
#[tokio::test]
async fn no_command_reaches_someone_elses_environment() {
    let s = Server::new();
    let (ada, bob, mia) = (s.person("ada", "Ada", "admin"), s.person("bob", "Bob", "admin"), s.person("mia", "Mia", "member"));
    share(&s, &s.browser(&ada), "e1", away("Box")).await;
    let args = json!({ "hostId": "e1", "id": "e1", "host": { "id": "e1" }, "input": { "hostId": "e1" }, "cols": 80, "rows": 24 }).to_string();
    for (who, admin) in [(s.browser(&bob), true), (s.browser(&mia), false)] {
        for command in mango_envs::COMMANDS {
            // These name no environment. `env_versions` asks the web for what everyone may know.
            if matches!(*command, "env_hosts" | "env_versions") || (admin && matches!(*command, "env_machine_add" | "env_join" | "env_join_preview")) {
                continue;
            }
            let (status, body) = s.ask(&who, "POST", &format!("/api/call/{command}"), args.clone()).await;
            assert!(matches!(status.as_u16(), 403 | 404), "{command}: {status} {body}");
            // And without saying which environment, none of them runs either.
            let (status, body) = s.ask(&who, "POST", &format!("/api/call/{command}"), "{}").await;
            assert!(matches!(status.as_u16(), 403 | 404) || *command == "env_host_save" && admin, "{command}: {status} {body}");
        }
    }
    assert!(super::needs("env_something_new", &json!({})).is_none(), "a command nobody thought of");
}

#[tokio::test]
async fn its_owner_lets_people_in_and_takes_it_back() {
    let s = Server::new();
    let at = listen(&s).await;
    let (ada, bob, mia) = (s.person("ada", "Ada", "admin"), s.person("bob", "Bob", "admin"), s.person("mia", "Mia", "member"));
    let (hers, his, mias) = (s.device(&ada, "dev_ada", None), s.device(&bob, "dev_bob", None), s.device(&mia, "dev_mia", Some(KEY)));
    share(&s, &hers, "e1", away("Box")).await;
    let (_, before) = s.ask(&mias, "GET", "/api/sync/envs", "").await;
    assert_eq!(before["envs"], json!([]));

    let (_, who) = s.ask(&hers, "GET", "/api/envs/e1/people", "").await;
    assert_eq!((&who["people"], who["others"][0]["handle"].as_str(), who["others"].as_array().unwrap().len()), (&json!([]), Some("bob"), 2));
    let (status, who) = s.ask(&hers, "PUT", "/api/envs/e1/people/per_mia", "").await;
    assert_eq!((status.as_u16(), who["people"][0]["name"].as_str(), who["others"].as_array().unwrap().len()), (200, Some("Mia"), 1));
    // Once more changes nothing, and nobody can be let in who isn't here or owns it.
    let (_, list) = s.ask(&hers, "GET", "/api/sync/envs", "").await;
    s.ask(&hers, "PUT", "/api/envs/e1/people/per_mia", "").await;
    assert_eq!(s.ask(&hers, "GET", "/api/sync/envs", "").await.1["rev"], list["rev"]);
    for nobody in ["per_ada", "per_nobody"] {
        assert_eq!(code(&s.ask(&hers, "PUT", &format!("/api/envs/e1/people/{nobody}"), "").await.1), "no_person");
    }

    // A member who was let in has it, though the entry itself did not change.
    assert_eq!(heard(&s, &mias, before["rev"].as_i64().unwrap()).await, [("e1".into(), Some("Box".into()), Some("ada".into()))]);
    let browser = s.browser(&mia);
    let (_, hosts) = s.ask(&browser, "POST", "/api/call/env_hosts", "").await;
    assert_eq!((hosts.as_array().unwrap().len(), &hosts[0]["access"]), (1, &json!({ "owner": { "handle": "ada", "name": "Ada" }, "people": [] })));
    assert_eq!(s.ask(&hers, "POST", "/api/call/env_hosts", "").await.1[0]["access"], json!({ "owner": null, "people": ["Mia"] }));
    // Her own computers hear who is in, on the entry as it was.
    let (_, news) = s.ask(&hers, "GET", "/api/sync/envs?since=1", "").await;
    assert_eq!((&news["envs"][0]["rev"], &news["envs"][0]["access"]["people"]), (&json!(1), &json!(["Mia"])));
    // It is reached (and does not answer), but it stays Ada's.
    assert_eq!(code(&s.ask(&browser, "POST", "/api/call/env_shares", json!({ "hostId": "e1", "instance": "box" }).to_string()).await.1), "failed");
    for (method, path, body, why) in [
        ("PUT", "/api/sync/envs/e1", json!({ "base": 1, "data": null }), "not_yours"),
        ("GET", "/api/envs/e1/people", json!({}), "not_yours"),
        ("PUT", "/api/envs/e1/people/per_bob", json!({}), "not_yours"),
        ("DELETE", "/api/envs/e1/people/per_mia", json!({}), "not_yours"),
        ("POST", "/api/call/env_host_remove", json!({ "id": "e1" }), "not_yours"),
        ("POST", "/api/call/env_host_save", json!({ "host": hosts[0] }), "forbidden"),
        ("POST", "/api/call/env_share_create", json!({ "hostId": "e1", "instance": "box", "label": "x", "via": "public" }), "not_yours"),
        ("POST", "/api/call/env_machine_look", json!({ "access": { "ssh": "me@10.0.0.1" } }), "forbidden"),
        ("PUT", "/api/sync/envs/mine", json!({ "base": 0, "data": away("Mine") }), "forbidden"),
    ] {
        assert_eq!(code(&s.ask(&browser, method, path, body.to_string()).await.1), why, "{method} {path}");
    }
    assert_eq!(heard(&s, &his, 0).await, [], "not for another admin");

    // Her computer asks to be let in to the machine; its key is noted before it goes there.
    assert_eq!(s.ask(&mias, "POST", "/api/sync/envs/e1/access", "").await.0, 422);
    assert_eq!(keys(&s).len(), 1);
    let id = terminal(&s, &browser, "echo ready; exec sleep 100").await;
    let mine = caller(&s, &browser).await;
    s.state.envs.0.hub.claim(&id, &mine, Some("e1"));
    let mut ws = connect(&at, &browser).await.unwrap();
    hear(&mut ws, &id, "ready").await.unwrap();

    let rev = s.ask(&mias, "GET", "/api/sync/envs", "").await.1["rev"].as_i64().unwrap();
    let (status, who) = s.ask(&hers, "DELETE", "/api/envs/e1/people/per_mia", "").await;
    assert_eq!((status.as_u16(), &who["people"], &who["unreachable"]), (200, &json!([]), &json!(["Box"])));
    // The terminal there ends, the sign-in does not.
    hear(&mut ws, &id, "").await.unwrap();
    assert!(mango_envs::pty::pty_write(s.state.envs.0.ctx.clone(), id, "x".into()).await.is_err(), "still running");
    assert_eq!(heard(&s, &mias, rev).await, [("e1".into(), None, None)]);
    assert_eq!(s.ask(&browser, "POST", "/api/call/env_hosts", "").await.1, json!([]));
    assert_eq!(s.ask(&mias, "POST", "/api/sync/envs/e1/access", "").await.0, 404);
    assert!(keys(&s)[0].2, "her key has to come off");
    // And in again.
    s.ask(&hers, "PUT", "/api/envs/e1/people/per_mia", "").await;
    assert_eq!(heard(&s, &mias, rev).await[0].1.as_deref(), Some("Box"));
}

#[tokio::test]
async fn a_removed_environment_is_private_when_it_comes_back() {
    let s = Server::new();
    let (ada, mia) = (s.person("ada", "Ada", "admin"), s.person("mia", "Mia", "member"));
    let (hers, mias) = (s.device(&ada, "dev_ada", None), s.device(&mia, "dev_mia", None));
    share(&s, &hers, "e1", away("Box")).await;
    s.ask(&hers, "PUT", "/api/envs/e1/people/per_mia", "").await;
    let (_, gone) = s.ask(&hers, "PUT", "/api/sync/envs/e1", r#"{"base":1,"data":null}"#).await;
    assert_eq!(heard(&s, &mias, 1).await, [("e1".into(), None, None)]);
    // How to reach it is kept: this server's own key is still there.
    let leaving = || mango_envs::hosts::load(&s.state.envs.0.leaving).unwrap().len();
    assert_eq!(leaving(), 1);
    let again = json!({ "base": gone["rev"], "data": away("Box") }).to_string();
    assert_eq!(s.ask(&hers, "PUT", "/api/sync/envs/e1", again).await.0, 200);
    assert_eq!((leaving(), heard(&s, &mias, 0).await[0].1.as_deref()), (0, None));
}

/// One rule for all the ways a key loses its business on a machine.
#[tokio::test]
async fn whose_keys_come_off_the_machines() {
    let s = Server::new();
    let bare = |k: &str| k.rsplit_once(' ').unwrap().0.to_string();
    let (one, two) = (bare(KEY), bare(&KEY.replace("HR4f", "HR4g")));
    let ada = s.person("ada", "Ada", "admin");
    for (person, role) in [("bob", "admin"), ("mia", "member"), ("eve", "member")] {
        s.person(person, person, role);
    }
    let hers = s.device(&ada, "dev_ada", None);
    share(&s, &hers, "e1", away("Box")).await;
    let mut other = away("Other");
    other["port"] = json!(2);
    share(&s, &hers, "e2", other).await;
    s.device("per_bob", "dev_bob", Some(&two));
    s.device("per_mia", "dev_mia", Some(&one));
    // Someone who is not in, claiming her key, keeps nothing alive.
    s.device("per_eve", "dev_eve", Some(&one));
    let reset = || {
        s.sql("DELETE FROM env_access", &[]);
        for env in ["e1", "e2"] {
            for (key, person) in [(&one, "per_mia"), (&two, "per_bob")] {
                s.sql("INSERT INTO env_access (env_id, env_name, public_key, created_at) VALUES (?1, ?1, ?2, 1)", &[&env, key]);
                s.sql("INSERT OR REPLACE INTO env_people VALUES (?1, ?2, 1, 5, 1)", &[&env, &person]);
            }
        }
    };
    let due = async || {
        super::settle(&s.state, &ada).await;
        keys(&s).into_iter().filter(|k| k.2).map(|(env, key, _)| format!("{env} {}", if key == one { "mia" } else { "bob" })).collect::<Vec<_>>()
    };
    reset();
    assert_eq!(due().await, [""; 0]);
    for (end, off) in [
        ("UPDATE env_people SET allowed = 0 WHERE env_id = 'e1' AND person_id = 'per_mia'", vec!["e1 mia"]),
        ("UPDATE people SET deleted_at = 1 WHERE id = 'per_mia'", vec!["e1 mia", "e2 mia"]),
        ("UPDATE people SET deleted_at = NULL WHERE id = 'per_mia'", vec![]),
        // A role has nothing to do with it.
        ("UPDATE people SET role = 'member' WHERE id = 'per_bob'", vec![]),
        ("UPDATE env_sync SET data = NULL WHERE id = 'e2'", vec!["e2 mia", "e2 bob"]),
        ("DELETE FROM devices WHERE id = 'dev_bob'", vec!["e1 bob", "e2 mia", "e2 bob"]),
    ] {
        reset();
        s.sql(end, &[]);
        let mut found = due().await;
        found.sort();
        let mut off = off;
        off.sort_unstable();
        assert_eq!(found, off, "{end}");
    }

    // Two entries for one machine: her key is still needed there for the other.
    s.sql("UPDATE env_sync SET data = ?1 WHERE id = 'e2'", &[&away("Other").to_string()]);
    mango_envs::hosts::update(&s.state.envs.0.ctx, |list| {
        list.iter_mut().for_each(|h| h.port = Some(1));
        Ok(())
    })
    .unwrap();
    reset();
    s.sql("UPDATE env_people SET allowed = 0 WHERE env_id = 'e1' AND person_id = 'per_mia'", &[]);
    super::settle(&s.state, &ada).await;
    assert!(!keys(&s).iter().any(|k| k.0 == "e1" && k.1 == one), "nothing left to do for e1");
    assert!(keys(&s).contains(&("e2".into(), one.clone(), false)));
}

#[tokio::test]
async fn what_was_someones_leaves_with_them() {
    let s = Server::new();
    let (ada, bob, mia) = (s.person("ada", "Ada", "owner"), s.person("bob", "Bob", "admin"), s.person("mia", "Mia", "member"));
    let (boss, his, mias) = (s.browser(&ada), s.device(&bob, "dev_bob", None), s.device(&mia, "dev_mia", None));
    share(&s, &boss, "e1", away("Ada's")).await;
    share(&s, &his, "e2", away("Bob's")).await;
    s.ask(&his, "PUT", "/api/envs/e2/people/per_mia", "").await;
    assert_eq!(heard(&s, &mias, 0).await.len(), 1);
    // A member keeps what they shared, and shares nothing new.
    assert_eq!(s.ask(&boss, "PATCH", "/api/people/per_bob", r#"{"role":"member"}"#).await.0, 200);
    assert_eq!(heard(&s, &his, 0).await[0].1.as_deref(), Some("Bob's"));
    assert_eq!(s.ask(&his, "DELETE", "/api/envs/e2/people/per_mia", "").await.0, 200);
    s.ask(&his, "PUT", "/api/envs/e2/people/per_mia", "").await;

    assert_eq!(s.ask(&boss, "DELETE", "/api/people/per_bob", "").await.0, 200);
    assert_eq!(heard(&s, &mias, 0).await, [("e2".into(), None, None)]);
    let left = mango_envs::hosts::load(&s.state.envs.0.ctx).unwrap();
    assert_eq!(left.iter().map(|h| h.id.as_str()).collect::<Vec<_>>(), ["e1"]);
    assert_eq!(heard(&s, &boss, 0).await.len(), 1);
}

#[tokio::test]
async fn an_invite_brings_environments_along() {
    let s = Server::new();
    let (ada, bob) = (s.person("ada", "Ada", "admin"), s.person("bob", "Bob", "admin"));
    let (boss, his) = (s.browser(&ada), s.browser(&bob));
    for (id, name) in [("e1", "Box"), ("e2", "Other")] {
        share(&s, &boss, id, away(name)).await;
    }
    let invite = |envs: Value| json!({ "label": "Mia", "role": "member", "expiresInDays": 7, "envs": envs }).to_string();
    // Only one's own can be given away, and a refused invite is no invite.
    assert_eq!(s.ask(&his, "POST", "/api/invites", invite(json!(["e1"]))).await.0, 404);
    let (_, made) = s.ask(&boss, "POST", "/api/invites", invite(json!(["e1", "e2"]))).await;
    assert_eq!(made["invite"]["envs"], json!(["Box", "Other"]));
    let envs = |list: Value| list.as_array().unwrap().iter().map(|i| i["envs"].clone()).collect::<Vec<_>>();
    assert_eq!(envs(s.ask(&boss, "GET", "/api/invites", "").await.1), [json!(["Box", "Other"])]);
    assert_eq!(envs(s.ask(&his, "GET", "/api/invites", "").await.1), [json!([])], "their names are Ada's alone");

    // One of them is gone by the time the invite is used.
    s.ask(&boss, "POST", "/api/call/env_host_remove", r#"{"id":"e2"}"#).await;
    let token = made["url"].as_str().unwrap().split_once('#').unwrap().1;
    let accept = json!({ "token": token, "handle": "mia", "name": "Mia", "password": "a long enough password" }).to_string();
    let page = As::Browser("none".into());
    let (status, me) = s.ask(&page, "POST", "/api/invites/accept", accept).await;
    assert_eq!(status, 200, "{me}");
    let mia = s.device(me["me"]["id"].as_str().unwrap(), "dev_mia", None);
    assert_eq!(heard(&s, &mia, 0).await, [("e1".into(), Some("Box".into()), Some("ada".into()))]);
    let left = s.state.db.blocking(|c| c.query_row("SELECT count(*) FROM env_invites", [], |r| r.get::<_, i64>(0)).map_err(|e| e.to_string()));
    assert_eq!(left.unwrap(), 0);
}

/// From 0.63.0, where every admin had every environment.
#[test]
fn the_first_releases_list_finds_its_owners() {
    let c = rusqlite::Connection::open_in_memory().unwrap();
    for step in crate::auth::SCHEMA.steps.iter().chain(&super::SCHEMA.steps[..1]) {
        c.execute_batch(step).unwrap();
    }
    for (id, role) in [("boss", "owner"), ("ada", "admin"), ("bob", "admin"), ("cyd", "admin"), ("mia", "member")] {
        c.execute("INSERT INTO people (id, handle, name, role, via, created_at) VALUES ('per_' || ?1, ?1, ?1, ?2, 'invite', 1)", (id, role)).unwrap();
        c.execute("INSERT INTO devices (id, person_id, name, kind, public_key, created_at) VALUES ('dev_' || ?1, 'per_' || ?1, 'x', 'desktop', 'key ' || ?1, 1)", [id]).unwrap();
    }
    let data = machine("Box").to_string();
    for (n, (id, by, data)) in [("e1", "ada", Some(&data)), ("e2", "mango-cloud", Some(&data)), ("e3", "ada", None)].into_iter().enumerate() {
        c.execute("INSERT INTO env_sync VALUES (?1, ?2, 1, ?3, ?4)", (id, n as i64 + 1, by, data)).unwrap();
    }
    c.execute_batch("INSERT INTO env_access VALUES ('e1', 'Box', 'key ada', 1, NULL), ('e1', 'Box', 'key bob', 1, NULL), ('e1', 'Box', 'key cyd', 1, 9)").unwrap();
    c.execute_batch(super::SCHEMA.steps[1]).unwrap();
    let seen = |person: &str| {
        let list = super::sync::since(&c, &format!("per_{person}"), 0).unwrap();
        list.iter().map(|e| format!("{} {}", serde_json::to_value(e).unwrap()["id"].as_str().unwrap(), serde_json::to_value(e).unwrap()["data"]["name"].as_str().unwrap_or("-"))).collect::<Vec<_>>()
    };
    assert_eq!(seen("ada"), ["e1 Box", "e3 -", "e2 -"]);
    assert_eq!(seen("boss"), ["e2 Box", "e1 -"]);
    assert_eq!(seen("bob"), ["e1 Box", "e2 -"], "on the machine already");
    assert_eq!(seen("cyd"), ["e1 -", "e2 -"], "their key was taken off before");
    assert_eq!(seen("mia"), [""; 0]);
}
