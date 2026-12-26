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
    s.state.envs.0.hub.claim(&id, &caller(s, who).await);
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
async fn members_other_pages_and_strangers_are_refused_everywhere() {
    let s = Server::new();
    let at = listen(&s).await;
    let (mia, ada) = (s.person("mia", "Mia", "member"), s.person("ada", "Ada", "admin"));
    let As::Browser(cookie) = s.browser(&ada) else { unreachable!() };
    for (who, status) in [
        (As::Nobody, 401),
        (As::Token("mgs_nope".into()), 401),
        (s.browser(&mia), 403),
        (s.device(&mia, "dev_mia", Some(KEY)), 403),
        (As::Elsewhere(cookie), 403),
    ] {
        for (method, path) in [
            ("POST", "/api/call/env_hosts"),
            ("POST", "/api/call/pty_spawn"),
            ("PUT", "/api/sync/envs/a"),
            ("POST", "/api/sync/envs/a/access"),
        ] {
            assert_eq!(s.ask(&who, method, path, "{}").await.0, status, "{who:?} {path}");
        }
        assert_eq!(connect(&at, &who).await.err(), Some(status), "{who:?}");
        if !matches!(who, As::Elsewhere(_)) {
            assert_eq!(s.ask(&who, "GET", "/api/sync/envs", "").await.0, status);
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
    assert_eq!((status.as_u16(), body["error"]["code"].as_str()), (422, Some("failed")));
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
    for (who, end) in [(&browser, "DELETE FROM sessions"), (&laptop, "UPDATE people SET role = 'member'")] {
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
        assert!(connect(&at, who).await.is_err());
    }
}

#[tokio::test]
async fn a_browser_that_does_not_listen_is_let_go() {
    let hub = super::Hub::default();
    let s = Server::new();
    let who = s.browser(&s.person("ada", "Ada", "admin"));
    let owner = caller(&s, &who).await;
    let (_, heard) = hub.connect(&owner.session);
    hub.claim("t", &owner);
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
    for (who, path, status) in [
        (s.browser(&ada), "/api/sync/envs/e1/access", 403),
        (s.device(&ada, "dev_keyless", None), "/api/sync/envs/e1/access", 403),
        (laptop.clone(), "/api/sync/envs/nope/access", 404),
    ] {
        assert_eq!(s.ask(&who, "POST", path, "").await.0, status, "{who:?}");
    }
    let mut away = machine("Box");
    away["ssh"] = json!("me@127.0.0.1");
    away["port"] = json!(1);
    s.ask(&laptop, "PUT", "/api/sync/envs/e1", json!({ "base": 0, "data": away }).to_string()).await;
    let (status, body) = s.ask(&laptop, "POST", "/api/sync/envs/e1/access", "").await;
    assert_eq!(status, 422, "{body}");
    // It may have arrived before the connection broke: a revoke still goes there.
    assert_eq!(super::forget_device(&s.state, KEY).await, ["Box"]);
    assert_eq!(super::forget_device(&s.state, "ssh-ed25519 other").await, Vec::<String>::new());
    super::sync::try_again(&s.state).await;
    let left = s.state.db.blocking(|c| c.query_row("SELECT COUNT(*) FROM env_access WHERE revoked_at IS NOT NULL", [], |r| r.get::<_, i64>(0)).map_err(|e| e.to_string()));
    assert_eq!(left.unwrap(), 1);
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
