use std::time::Duration;

use axum::body::Body;
use futures_util::StreamExt;
use serde_json::{json, Value};

use crate::testing::{As, Server};

/// Ana with a laptop and its Planner token.
async fn setup() -> (Server, String, As) {
    let s = Server::new();
    let ana = s.person("ana", "Ana", "member");
    let laptop = s.device(&ana, "dev_laptop", None);
    let planner = give(&s, &laptop).await;
    (s, ana, planner)
}

async fn give(s: &Server, device: &As) -> As {
    let (status, body) = s.ask(device, "POST", "/api/planner/token", "").await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["url"], "http://localhost:8480/planner");
    let token = body["token"].as_str().unwrap();
    assert!(token.starts_with("pls_") && token.len() == 47);
    As::Token(token.into())
}

async fn write(s: &Server, who: &As, id: &str, ops: Value) -> (u16, Value) {
    let (status, body) = s.ask(who, "POST", "/planner/v1/write", json!({ "mutationId": id, "ops": ops }).to_string()).await;
    (status.as_u16(), body)
}

fn board(id: &str, n: i64) -> Value {
    json!({ "op": "create", "kind": "collection", "id": id, "collectionId": id, "data": { "n": n } })
}

#[tokio::test]
async fn only_a_planner_token_gets_in_and_it_opens_nothing_else() {
    let (s, ana, planner) = setup().await;
    let laptop = s.device(&ana, "dev_other", None);
    for who in [As::Nobody, As::Token("pls_nope".into()), laptop, s.browser(&ana)] {
        for (method, path) in [("GET", "/planner/v1/hello"), ("GET", "/planner/v1/events"), ("POST", "/planner/v1/write"), ("GET", "/planner/v1/people")] {
            let (status, body) = s.ask(&who, method, path, "{}").await;
            assert_eq!((status.as_u16(), body["error"]["code"].as_str()), (401, Some("unauthorized")), "{who:?} {path}");
        }
    }
    assert_eq!(s.ask(&planner, "GET", "/api/server", "").await.0, 401);
    assert_eq!(s.ask(&planner, "POST", "/api/planner/token", "").await.0, 401);
    assert_eq!(s.ask(&s.browser(&ana), "POST", "/api/planner/token", "").await.0, 403);
    for (method, path) in [("GET", "/planner/v1/nowhere"), ("POST", "/planner/v1/hello"), ("GET", "/planner/"), ("GET", "/planner/v2/hello")] {
        assert_eq!(s.ask(&planner, method, path, "").await.0, 404, "{path}");
    }
    // The dashboard's own page about the Planner.
    let page = s.send(&As::Nobody, "GET", "/planner", "").await;
    assert_eq!((page.status().as_u16(), page.headers()["content-type"].to_str().unwrap()), (200, "text/html; charset=utf-8"));
    let (status, hello) = s.ask(&planner, "GET", "/planner/v1/hello", "").await;
    assert_eq!(status, 200);
    assert_eq!(hello["me"], json!({ "id": ana, "name": "Ana" }));
    assert_eq!((&hello["protocol"], &hello["role"], &hello["seq"], &hello["space"]["name"]), (&json!(1), &json!("write"), &json!(0), &json!("Mango")));
}

#[tokio::test]
async fn a_token_ends_with_its_device_and_its_person() {
    let (s, ana, first) = setup().await;
    let ok = async |who: &As| s.ask(who, "GET", "/planner/v1/hello", "").await.0 == 200;
    let phone = give(&s, &s.device(&ana, "dev_phone", None)).await;
    let third = s.device(&ana, "dev_third", None);
    let old = give(&s, &third).await;
    let new = give(&s, &third).await;
    assert!(ok(&first).await && ok(&phone).await && ok(&new).await && !ok(&old).await);
    super::revoke_device(&s.state, "dev_laptop").await.unwrap();
    assert!(!ok(&first).await && ok(&phone).await);
    // Whoever removes a device without saying so ends it just the same.
    s.sql("DELETE FROM devices WHERE id = 'dev_phone'", &[]);
    assert!(!ok(&phone).await);
    super::revoke_person(&s.state, &ana).await.unwrap();
    assert!(!ok(&new).await);
    let again = give(&s, &third).await;
    s.sql("UPDATE people SET deleted_at = 1", &[]);
    assert!(!ok(&again).await);
}

#[tokio::test]
async fn people_are_the_servers_and_a_new_name_is_everyones() {
    let (s, ana, planner) = setup().await;
    let ben = s.person("ben", "ben", "admin");
    let cleo = s.person("cleo", "Cleo", "member");
    s.sql("UPDATE people SET deleted_at = 1 WHERE id = ?1", &[&cleo]);
    let (_, body) = s.ask(&planner, "GET", "/planner/v1/people", "").await;
    let all = json!([{ "id": ana, "name": "Ana", "active": true }, { "id": ben, "name": "ben", "active": true }, { "id": cleo, "name": "Cleo", "active": false }]);
    assert_eq!(body, json!({ "me": { "id": ana, "name": "Ana" }, "people": all }));

    let (status, body) = s.ask(&planner, "POST", "/planner/v1/me", r#"{"name":"  Rita  "}"#).await;
    assert_eq!((status.as_u16(), &body["me"]["name"]), (200, &json!("Rita")));
    let (_, state) = s.ask(&s.browser(&ana), "GET", "/api/state", "").await;
    assert_eq!(state["me"]["name"], "Rita");
    for (sent, status, code) in [
        (r#"{"name":"BEN"}"#, 409, "conflict"),
        (r#"{"name":"@me"}"#, 400, "invalid"),
        (r#"{"nom":"x"}"#, 400, "invalid"),
        ("nope", 400, "invalid"),
    ] {
        let (got, body) = s.ask(&planner, "POST", "/planner/v1/me", sent).await;
        assert_eq!((got.as_u16(), body["error"]["code"].as_str()), (status, Some(code)), "{sent}");
    }
}

#[tokio::test]
async fn writes_reads_and_refusals() {
    let (s, _, planner) = setup().await;
    let ops = json!([
        { "op": "create", "kind": "collection", "id": "c1", "collectionId": "c1", "data": { "name": "Board" } },
        { "op": "create", "kind": "item", "id": "i1", "collectionId": "c1", "data": { "title": "<a>", "values": {} } },
        { "op": "patch", "kind": "item", "id": "i1", "collectionId": "c1", "patch": [{ "path": ["values", "p1"], "value": null }, { "path": ["title"] }] },
    ]);
    let (status, body) = write(&s, &planner, "m1", ops).await;
    assert_eq!((status, &body["seq"], &body["docs"][1]["data"]), (200, &json!(1), &json!({ "values": { "p1": null } })));
    let (_, body) = s.ask(&planner, "GET", "/planner/v1/collections", "").await;
    let c = &body["docs"][0];
    assert_eq!((&c["kind"], &c["collectionId"], &c["seq"], &c["data"]), (&json!("collection"), &json!("c1"), &json!(1), &json!({ "name": "Board" })));
    assert_eq!(s.ask(&planner, "GET", "/planner/v1/collections/c1/items", "").await.1["docs"].as_array().unwrap().len(), 1);
    assert_eq!(s.ask(&planner, "GET", "/planner/v1/collections/other/items", "").await.1, json!({ "seq": 1, "docs": [] }));
    assert_eq!(s.ask(&planner, "GET", "/planner/v1/collections/a%2Fb/items", "").await.0, 400);

    write(&s, &planner, "m2", json!([{ "op": "delete", "kind": "item", "id": "i1", "collectionId": "c1" }])).await;
    let (_, body) = s.ask(&planner, "GET", "/planner/v1/changes?since=1", "").await;
    assert_eq!((&body["seq"], body.get("more"), &body["docs"][0]["data"]), (&json!(2), None, &Value::Null));
    assert_eq!(s.ask(&planner, "GET", "/planner/v1/changes?since=9", "").await.1, json!({ "seq": 2, "docs": [], "resync": true }));
    for bad in ["-1", "x", "1.5"] {
        assert_eq!(s.ask(&planner, "GET", &format!("/planner/v1/changes?since={bad}"), "").await.0, 400);
    }

    for bad in [
        r#"{"mutationId":"#,
        r#"{"ops":[]}"#,
        r#"{"mutationId":"x","ops":[{"op":"create","kind":"item","id":"i","collectionId":"c","data":[1]}]}"#,
        r#"{"mutationId":"x","ops":[{"op":"create","kind":"item","id":"i","collectionId":"c","data":null}]}"#,
        r#"{"mutationId":"x","ops":[{"op":"patch","kind":"item","id":"i","collectionId":"c","patch":[{"path":["a",1]}]}]}"#,
        r#"{"mutationId":"x","ops":[{"op":"patch","kind":"item","id":"i","collectionId":"c","patch":[{"value":1}]}]}"#,
        r#"{"mutationId":"x","ops":[{"op":"patch","kind":"item","id":"i","collectionId":"c"}]}"#,
        r#"{"mutationId":"x","ops":[{"op":"delete","kind":"board","id":"i1","collectionId":"c1"}]}"#,
        r#"{"mutationId":"x","ops":[]} {}"#,
    ] {
        let (status, body) = s.ask(&planner, "POST", "/planner/v1/write", bad).await;
        assert_eq!((status.as_u16(), body["error"]["code"].as_str()), (400, Some("invalid")), "{bad}");
    }
    let (status, body) = s.ask(&planner, "POST", "/planner/v1/write", vec![b' '; super::MAX_BODY + 1]).await;
    assert_eq!((status.as_u16(), body["error"]["code"].as_str()), (413, Some("too_large")));
}

#[tokio::test]
async fn any_page_may_ask_with_a_token() {
    let (s, _, _) = setup().await;
    let request = axum::http::Request::builder().method("OPTIONS").uri("/planner/v1/write").header("origin", "tauri://localhost");
    let r = tower::ServiceExt::oneshot(s.router.clone(), request.body(Body::empty()).unwrap()).await.unwrap();
    assert_eq!(r.status(), 204);
    assert_eq!(r.headers()["access-control-allow-origin"], "tauri://localhost");
    assert_eq!(r.headers()["access-control-allow-headers"], "Authorization, Content-Type");
    // The rest of the server allows no other origin anything.
    let r = s.send(&As::Elsewhere("x".into()), "GET", "/api/server", "").await;
    assert!(r.headers().get("access-control-allow-origin").is_none());
}

/// The next event: its name and data. Pings are skipped.
struct Events(axum::body::BodyDataStream, String);
impl Events {
    async fn open(s: &Server, who: &As, query: &str) -> Self {
        let r = s.send(who, "GET", &format!("/planner/v1/events{query}"), "").await;
        assert_eq!((r.status().as_u16(), &r.headers()["content-type"]), (200, &"text/event-stream".parse().unwrap()));
        Self(r.into_body().into_data_stream(), String::new())
    }
    /// None: the stream ended.
    async fn next(&mut self) -> Option<(String, String)> {
        loop {
            if let Some((event, rest)) = self.1.split_once("\n\n") {
                let (event, rest) = (event.to_string(), rest.to_string());
                self.1 = rest;
                if let Some((name, data)) = event.strip_prefix("event: ").and_then(|e| e.split_once("\ndata: ")) {
                    return Some((name.into(), data.into()));
                }
                continue;
            }
            let piece = tokio::time::timeout(Duration::from_secs(5), self.0.next()).await.expect("no event within 5 s")?;
            self.1.push_str(std::str::from_utf8(&piece.unwrap()).unwrap());
        }
    }
}

#[tokio::test]
async fn streams_the_backlog_then_every_write_then_nothing_once_revoked() {
    let (s, ana, planner) = setup().await;
    write(&s, &planner, "m1", json!([board("c1", 1)])).await;
    write(&s, &planner, "m2", json!([board("c2", 2)])).await;
    let mut events = Events::open(&s, &planner, "?since=1").await;
    let (name, data) = events.next().await.unwrap();
    assert!(name == "hello" && data.contains(r#""seq":2"#) && data.contains(r#""name":"Ana""#), "{data}");
    let (name, data) = events.next().await.unwrap();
    assert!(name == "docs" && data.starts_with(r#"{"seq":2,"docs":[{"kind":"collection","id":"c2""#), "{data}");

    // A write that changes nothing sends nothing.
    write(&s, &planner, "m3", json!([board("c1", 9)])).await;
    write(&s, &planner, "m4", json!([{ "op": "delete", "kind": "collection", "id": "c2", "collectionId": "c2" }])).await;
    let (name, data) = events.next().await.unwrap();
    assert!(name == "docs" && data.starts_with(r#"{"seq":3,"#) && data.contains(r#""data":null"#), "{data}");

    // A rename on the server is heard at once.
    crate::auth::rename(&s.state, &ana, "Ana Lopes").await.unwrap();
    super::people_changed(&s.state);
    assert_eq!(events.next().await.unwrap().0, "people");

    let mut ahead = Events::open(&s, &planner, "?since=50").await;
    ahead.next().await.unwrap();
    assert_eq!(ahead.next().await.unwrap(), ("resync".into(), r#"{"seq":3}"#.into()));

    super::revoke_device(&s.state, "dev_laptop").await.unwrap();
    assert_eq!(events.next().await, None);
    assert_eq!(ahead.next().await, None);
}

#[tokio::test]
async fn a_reader_too_far_behind_is_told_to_read_again() {
    let (s, _, planner) = setup().await;
    let mut events = Events::open(&s, &planner, "").await;
    events.next().await.unwrap();
    for i in 0..400 {
        write(&s, &planner, &format!("m{i}"), json!([board(&format!("c{i}"), i)])).await;
    }
    let mut seen = Vec::new();
    loop {
        let (name, data) = events.next().await.unwrap();
        if name == "resync" {
            assert_eq!(data, r#"{"seq":400}"#);
            break;
        }
        seen.push(data);
    }
    assert!(seen.len() < 20, "{}", seen.len());
    // And it goes on live.
    write(&s, &planner, "last", json!([board("last", 1)])).await;
    assert!(events.next().await.unwrap().1.starts_with(r#"{"seq":401,"#));
}

#[tokio::test]
async fn streams_end_when_the_server_stops() {
    let (s, _, planner) = setup().await;
    let mut events = Events::open(&s, &planner, "").await;
    events.next().await.unwrap();
    s.state.shutdown.cancel();
    assert_eq!(events.next().await, None);
}
