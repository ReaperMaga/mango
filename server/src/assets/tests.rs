use std::collections::BTreeSet;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::time::Duration;

use axum::body::Body;
use axum::http::{Request, Response};
use base64::Engine;
use futures_util::StreamExt;
use serde_json::{json, Value};
use tower::ServiceExt;

use super::blobs;
use super::store::{KEEP_DELETED, KEEP_UPLOADS};
use crate::auth::now_ms;
use crate::testing::{As, Server};

/// Ana, a member, and a collection of hers.
struct Setup {
    s: Server,
    ana: String,
    who: As,
    col: String,
}

async fn setup() -> Setup {
    let s = Server::new();
    let ana = s.person("ana", "Ana", "member");
    let who = s.browser(&ana);
    let col = made(&s, &who, json!({ "name": "Props" })).await;
    Setup { s, ana, who, col }
}

async fn made(s: &Server, who: &As, new: Value) -> String {
    let (status, body) = s.ask(who, "POST", "/api/assets/collections", new.to_string()).await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["access"], "manage");
    body["id"].as_str().unwrap().into()
}

async fn ask(s: &Server, who: &As, method: &str, path: &str, body: impl Into<Body>) -> (u16, Value) {
    let (status, body) = s.ask(who, method, &format!("/api/assets{path}"), body).await;
    (status.as_u16(), body)
}

fn code(answer: &(u16, Value)) -> (u16, &str) {
    (answer.0, answer.1["error"]["code"].as_str().unwrap_or("none"))
}

fn text(v: &Value) -> String {
    v.as_str().unwrap_or_else(|| panic!("no text: {v}")).into()
}

impl Setup {
    /// Something in Ana's collection, by Ana.
    async fn on(&self, method: &str, path: &str, body: Value) -> (u16, Value) {
        ask(&self.s, &self.who, method, &format!("/collections/{}{path}", self.col), body.to_string()).await
    }
    async fn ok(&self, method: &str, path: &str, body: Value) -> Value {
        let (status, answer) = self.on(method, path, body).await;
        assert_eq!(status, 200, "{method} {path}: {answer}");
        answer
    }
    async fn put(&self, parent: &str, name: &str, exists: &str, bytes: &str) -> (u16, Value) {
        ask(&self.s, &self.who, "PUT", &format!("/collections/{}/files?parent={parent}&name={name}&exists={exists}", self.col), bytes.to_string()).await
    }
    async fn file(&self, parent: &str, name: &str, bytes: &str) -> Value {
        let (status, entry) = self.put(parent, name, "refuse", bytes).await;
        assert_eq!(status, 200, "{entry}");
        entry
    }
    /// The id of the last folder of a path.
    async fn folder(&self, path: &str) -> String {
        text(&self.ok("POST", "/folders", json!({ "parent": null, "path": path })).await["entries"].as_array().unwrap().last().unwrap()["id"])
    }
    /// Every live path, as `Props/crate.png`.
    async fn tree(&self) -> BTreeSet<String> {
        let list = self.ok("GET", "/entries", json!({})).await;
        let entries = list["entries"].as_array().unwrap();
        let mut paths = BTreeSet::new();
        for mut e in entries {
            let mut path = text(&e["name"]);
            while !e["parent"].is_null() {
                e = entries.iter().find(|p| p["id"] == e["parent"]).expect("a parent that is listed");
                path = format!("{}/{path}", text(&e["name"]));
            }
            paths.insert(path);
        }
        paths
    }
    fn disk(&self, folder: &str) -> Vec<std::path::PathBuf> {
        fn walk(dir: &Path, out: &mut Vec<std::path::PathBuf>) {
            for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
                if e.path().is_dir() {
                    walk(&e.path(), out);
                } else {
                    out.push(e.path());
                }
            }
        }
        let mut all = Vec::new();
        walk(&self.s.state.config.data_dir.join("assets").join(folder), &mut all);
        all
    }
    /// `GET files/…` with headers of its own.
    async fn get(&self, method: &str, entry: &Value, version: &Value, range: Option<&str>) -> (Response<()>, Vec<u8>) {
        let As::Browser(cookie) = &self.who else { panic!() };
        let mut r = Request::builder().method(method).uri(format!("/api/assets/files/{}/{}", text(entry), text(version)));
        r = r.header("cookie", format!("mango_session={cookie}"));
        if let Some(range) = range {
            r = r.header("range", range);
        }
        let (parts, body) = self.s.router.clone().oneshot(r.body(Body::empty()).unwrap()).await.unwrap().into_parts();
        (Response::from_parts(parts, ()), axum::body::to_bytes(body, usize::MAX).await.unwrap().to_vec())
    }
}

fn names(paths: &[&str]) -> BTreeSet<String> {
    paths.iter().map(|p| p.to_string()).collect()
}

#[tokio::test]
async fn who_may_do_what() {
    let t = setup().await;
    let s = &t.s;
    let file = t.file("", "a.png", "a").await;
    let (e, v) = (text(&file["id"]), text(&file["version"]));
    let mut people = Vec::new();
    for (handle, role) in [("vera", "member"), ("ed", "member"), ("mo", "member"), ("ida", "admin"), ("sam", "member")] {
        let id = s.person(handle, handle, role);
        people.push((id.clone(), s.browser(&id)));
    }
    for (i, access) in ["view", "edit", "manage"].into_iter().enumerate() {
        let answer = t.ok("PUT", &format!("/people/{}", people[i].0), json!({ "access": access })).await;
        assert_eq!(answer["people"].as_array().unwrap().len(), i + 2);
    }
    let c = format!("/collections/{}", t.col);
    // What is asked, and what vera (view), ed (edit), mo (manage), ida (an admin) and sam (a stranger) hear. Nothing here changes anything.
    let folder = json!({ "parent": null, "path": "" }).to_string();
    let none = json!({ "ids": [] }).to_string();
    let (ok, no) = (200, 403);
    for (method, path, body, heard) in [
        ("GET", format!("{c}/entries"), "", [ok, ok, ok, ok]),
        ("GET", format!("{c}/changes?since=0"), "", [ok, ok, ok, ok]),
        ("GET", format!("{c}/people"), "", [ok, ok, ok, ok]),
        ("GET", format!("/entries/{e}/versions"), "", [ok, ok, ok, ok]),
        ("GET", format!("{c}/deleted"), "", [no, ok, ok, ok]),
        ("POST", format!("{c}/folders"), &folder, [no, 400, 400, 400]),
        ("POST", format!("{c}/move"), &none, [no, ok, ok, ok]),
        ("POST", format!("{c}/delete"), &none, [no, ok, ok, ok]),
        ("POST", format!("{c}/restore"), &none, [no, ok, ok, ok]),
        ("PUT", format!("{c}/files?name=a.png&exists=refuse"), "a", [no, 409, 409, 409]),
        ("POST", format!("{c}/uploads"), r#"{"parent":null,"name":"a.png","size":1,"exists":"refuse"}"#, [no, 409, 409, 409]),
        ("PATCH", format!("/entries/{e}"), r#"{"name":"a.png"}"#, [no, ok, ok, ok]),
        ("POST", format!("/entries/{e}/versions/{v}/restore"), "", [no, ok, ok, ok]),
        ("PUT", format!("/entries/{e}/look"), r#"{"version":"ver_x","info":{},"thumb":null}"#, [no, 404, 404, 404]),
        ("PATCH", c.clone(), "{}", [no, no, ok, ok]),
        ("PUT", format!("{c}/people/per_nobody"), r#"{"access":"view"}"#, [no, no, 404, 404]),
        ("DELETE", format!("{c}/people/per_nobody"), "", [no, no, ok, ok]),
    ] {
        for ((_, who), status) in people.iter().zip(heard.into_iter().chain([404])) {
            let answer = ask(s, who, method, &path, body.to_string()).await;
            assert_eq!(answer.0, status, "{method} {path} {who:?}: {}", answer.1);
            if status == 403 {
                assert_eq!(code(&answer).1, "not_allowed");
            }
        }
        let (_, sam) = people.last().unwrap();
        let unknown = if path.starts_with("/entries") { "no_entry" } else { "no_collection" };
        assert_eq!(code(&ask(s, sam, method, &path, body.to_string()).await), (404, unknown), "{method} {path}");
        assert_eq!(ask(s, &As::Nobody, method, &path, body.to_string()).await.0, 401);
    }
    let (vera, sam) = (&people[0], &people[4]);
    for (method, path) in [("GET", format!("/api/assets/files/{e}/{v}")), ("POST", format!("/api/assets{c}/thumbs"))] {
        assert_eq!(s.send(&sam.1, method, &path, none.clone()).await.status(), 404);
        assert_eq!(s.send(&vera.1, method, &path, none.clone()).await.status(), 200);
    }
    // Another site's page has the cookie and no use of it.
    let As::Browser(cookie) = &t.who else { panic!() };
    assert_eq!(code(&ask(s, &As::Elsewhere(cookie.clone()), "DELETE", &c, "").await), (403, "origin"));

    // Who else is here is for those who manage.
    let seen = |a: &(u16, Value)| (a.1["people"].as_array().unwrap().len(), a.1["others"].as_array().unwrap().len());
    assert_eq!(seen(&ask(s, &vera.1, "GET", &format!("{c}/people"), "").await), (4, 0));
    assert_eq!(seen(&ask(s, &people[3].1, "GET", &format!("{c}/people"), "").await), (4, 2));

    // Everyone, the most of both counting.
    t.ok("PATCH", "", json!({ "everyone": "edit" })).await;
    for (who, access) in [(vera, "edit"), (sam, "edit"), (&people[2], "manage")] {
        assert_eq!(ask(s, &who.1, "GET", "/collections", "").await.1["collections"][0]["access"], access);
    }
    let kept = t.ok("PATCH", "", json!({ "name": " Crates " })).await;
    assert_eq!((&kept["everyone"], &kept["name"], &kept["people"], &kept["files"], &kept["bytes"]), (&json!("edit"), &json!("Crates"), &json!(4), &json!(1), &json!(1)));
    assert_eq!(code(&t.on("PATCH", "", json!({ "everyone": "manage" })).await), (400, "invalid"));
    t.ok("PATCH", "", json!({ "everyone": null })).await;
    assert_eq!(ask(s, &sam.1, "GET", "/collections", "").await.1, json!({ "collections": [] }));

    // Out by one's own wish, then nothing is there.
    let out = ask(s, &vera.1, "DELETE", &format!("{c}/people/{}", vera.0), "").await;
    assert_eq!(out, (200, json!({ "people": [], "others": [] })));
    assert_eq!(ask(s, &vera.1, "GET", &format!("{c}/entries"), "").await.0, 404);

    // Gone with everything in it.
    assert_eq!(ask(s, &people[1].1, "DELETE", &c, "").await.0, 403);
    assert_eq!(ask(s, &people[2].1, "DELETE", &c, "").await, (200, json!({})));
    assert_eq!(code(&ask(s, &t.who, "GET", &format!("{c}/entries"), "").await), (404, "no_collection"));
    let left = s.state.db.blocking(|c| c.query_row("SELECT count(*) FROM asset_versions", [], |r| r.get::<_, i64>(0)).map_err(|e| e.to_string()));
    assert_eq!(left, Ok(0));
}

#[tokio::test]
async fn an_asset_token_is_its_devices_and_opens_nothing_else() {
    let t = setup().await;
    let s = &t.s;
    let laptop = s.device(&t.ana, "dev_laptop", None);
    let give = async |who: &As| {
        let (status, body) = ask(s, who, "POST", "/token", "").await;
        assert_eq!((status, &body["url"]), (200, &json!("http://localhost:8480/api/assets")), "{body}");
        let token = text(&body["token"]);
        assert!(token.starts_with("mga_") && token.len() == 47);
        As::Token(token)
    };
    assert_eq!(code(&ask(s, &t.who, "POST", "/token", "").await), (403, "device_only"));
    let old = give(&laptop).await;
    let plugin = give(&laptop).await;
    assert_eq!(ask(s, &old, "GET", "/hello", "").await.0, 401);
    let (_, hello) = ask(s, &plugin, "GET", "/hello", "").await;
    assert_eq!(hello["me"], json!({ "id": t.ana, "handle": "ana", "name": "Ana", "role": "member" }));
    assert_eq!(hello["limits"], json!({ "file": 4294967296_u64, "small": 8388608, "chunk": 8388608, "batch": { "files": 256, "bytes": 7864320 } }));
    assert_eq!(ask(s, &plugin, "GET", "/collections", "").await.1["collections"][0]["id"], json!(t.col));
    assert_eq!(ask(s, &laptop, "GET", "/collections", "").await.0, 200);

    for (method, path) in [("GET", "/api/server"), ("GET", "/api/devices"), ("POST", "/api/assets/token"), ("POST", "/api/planner/token"), ("GET", "/planner/v1/hello"), ("PATCH", "/api/me")] {
        assert_eq!(s.ask(&plugin, method, path, "{}").await.0, 401, "{path}");
    }
    assert_eq!(s.ask(&plugin, "GET", "/api/state", "").await.1["me"], Value::Null);

    // It goes with its device, whoever took that away.
    let (status, _) = s.ask(&t.who, "DELETE", "/api/devices/dev_laptop", "").await;
    assert_eq!(status, 200);
    assert_eq!(code(&ask(s, &plugin, "GET", "/hello", "").await), (401, "unauthorized"));
}

#[tokio::test]
async fn someone_removed_is_out_and_what_they_made_stays() {
    let t = setup().await;
    let owner = t.s.person("olga", "Olga", "owner");
    let olga = t.s.browser(&owner);
    let plugin = text(&ask(&t.s, &t.s.device(&t.ana, "dev_a", None), "POST", "/token", "").await.1["token"]);
    t.file("", "a.png", "a").await;
    assert_eq!(t.s.ask(&olga, "DELETE", &format!("/api/people/{}", t.ana), "").await.0, 200);
    assert_eq!(ask(&t.s, &As::Token(plugin), "GET", "/hello", "").await.0, 401);
    let (_, list) = ask(&t.s, &olga, "GET", &format!("/collections/{}/entries", t.col), "").await;
    assert_eq!((list["entries"].as_array().unwrap().len(), &list["people"][&t.ana]), (1, &json!("Ana")));
    assert_eq!(ask(&t.s, &olga, "GET", "/collections", "").await.1["collections"][0]["people"], 0);
}

#[tokio::test]
async fn any_page_may_ask_with_a_token() {
    let t = setup().await;
    let request = Request::builder().method("OPTIONS").uri("/api/assets/uploads/upl_x").header("origin", "tauri://localhost");
    let r = t.s.router.clone().oneshot(request.body(Body::empty()).unwrap()).await.unwrap();
    assert_eq!((r.status().as_u16(), &r.headers()["access-control-allow-origin"]), (204, &"tauri://localhost".parse().unwrap()));
    assert!(r.headers()["access-control-allow-methods"].to_str().unwrap().contains("PATCH"));
    assert!(r.headers()["access-control-allow-headers"].to_str().unwrap().contains("Range"));
    assert!(r.headers().get("access-control-allow-credentials").is_none());
    let r = t.s.send(&As::Elsewhere("x".into()), "GET", "/api/assets/nowhere", "").await;
    assert_eq!((r.status().as_u16(), &r.headers()["access-control-allow-origin"]), (404, &"https://evil.test".parse().unwrap()));
}

#[tokio::test]
async fn names_are_there_once_and_work_everywhere() {
    let t = setup().await;
    for bad in ["", ".", "..", "a%2Fb", "a%5Cb", "a:b", "a*", "a%3F", "a%22", "a%3C", "a%7C", "a.", "a%20", "a%0Ab", &"x".repeat(201)] {
        assert_eq!(code(&t.put("", bad, "number", "x").await), (400, "invalid"), "{bad}");
    }
    let first = t.file("", "Größe.PNG", "1").await;
    assert_eq!((&first["kind"], &first["by"], &first["versions"], &first["look"], &first["info"]), (&json!("file"), &json!(t.ana), &json!(1), &json!("none"), &Value::Null));
    let taken = t.put("", "GRÖSSE.png", "refuse", "2").await;
    assert_eq!(taken.0, 200, "ß is not SS");
    let taken = t.put("", "GRÖßE.png", "refuse", "2").await;
    assert_eq!((code(&taken), &taken.1["entry"]["id"]), ((409, "exists"), &first["id"]));
    // A new version keeps the name as it was; the same content is none.
    let second = t.put("", "größe.png", "replace", "2").await.1;
    assert_eq!((&second["id"], &second["name"], &second["versions"], &second["size"]), (&first["id"], &json!("Größe.PNG"), &json!(2), &json!(1)));
    let same = t.put("", "größe.png", "replace", "2").await.1;
    assert_eq!((&same["version"], &same["seq"]), (&second["version"], &second["seq"]));
    for n in 2..4 {
        assert_eq!(t.put("", "größe.png", "number", "2").await.1["name"], format!("größe ({n}).png"));
    }
    assert_eq!(t.put("", ".env", "number", "2").await.1["name"], ".env");
    assert_eq!(t.put("", ".env", "number", "2").await.1["name"], ".env (2)");
    let long = "x".repeat(200);
    t.file("", &long, "x").await;
    assert_eq!(text(&t.put("", &long, "number", "x").await.1["name"]).len(), 200);

    // A folder is never replaced, but a file may stand beside it.
    t.folder("Wood").await;
    assert_eq!(code(&t.put("", "wood", "replace", "x").await), (409, "exists"));
    assert_eq!(t.put("", "wood", "number", "x").await.1["name"], "wood (2)");
    assert_eq!(code(&t.put("ast_gone", "x", "number", "x").await), (404, "no_folder"));
    assert_eq!(code(&t.put(&text(&first["id"]), "x", "number", "x").await), (404, "no_folder"), "a file is no folder");
    assert_eq!(code(&t.put("", "x", "maybe", "x").await), (400, "invalid"));

    // Renaming: its own name in another case is free, another's is not.
    let path = format!("/entries/{}", text(&first["id"]));
    let to = async |name: &str| ask(&t.s, &t.who, "PATCH", &path, json!({ "name": name }).to_string()).await;
    assert_eq!(to("GRÖßE.png").await.1["name"], "GRÖßE.png");
    assert_eq!(code(&to("WOOD").await), (409, "exists"));
    assert_eq!(code(&to("a/b").await), (400, "invalid"));
}

#[tokio::test]
async fn many_folders_in_one_request() {
    let t = setup().await;
    let made = t.ok("POST", "/folders", json!({ "parent": null, "path": "Props/Crates" })).await;
    let ids = [text(&made["entries"][0]["id"]), text(&made["entries"][1]["id"])];
    // Many at once: what they share is made and answered once. One bad path, and none of them are there.
    let paths: Vec<String> = (0..300).map(|n| format!("Pack/Group {}/Set {n} {}", n % 3, "x".repeat(150))).chain(["Props/crates".into()]).collect();
    let many = t.ok("POST", "/folders", json!({ "parent": null, "paths": paths })).await;
    let (entries, found) = (many["entries"].as_array().unwrap(), many["paths"].as_array().unwrap());
    assert_eq!((entries.len(), found.len(), &found[300]), (1 + 3 + 300 + 2, 301, &json!([ids[0], ids[1]])));
    assert_eq!((found[0][0].clone(), found[0][1].clone()), (found[3][0].clone(), found[3][1].clone()));
    assert_eq!(many["seq"], t.ok("GET", "/entries", json!({})).await["seq"]);
    let before = t.tree().await;
    assert_eq!(code(&t.on("POST", "/folders", json!({ "parent": null, "paths": ["New", "a//b"] })).await), (400, "invalid"));
    assert_eq!(t.tree().await, before);
}

#[tokio::test]
async fn folders_move_but_not_into_themselves() {
    let t = setup().await;
    let made = t.ok("POST", "/folders", json!({ "parent": null, "path": "Props/Crates/Old" })).await;
    let ids: Vec<String> = made["entries"].as_array().unwrap().iter().map(|e| text(&e["id"])).collect();
    assert_eq!((ids.len(), &made["seq"], &made["entries"][2]["parent"], &made["entries"][0]["seq"]), (3, &json!(1), &json!(ids[1]), &json!(1)));
    assert!(made["entries"][0].get("version").is_none() && made["entries"][0].get("info").is_none());
    let again = t.ok("POST", "/folders", json!({ "parent": ids[0], "path": "crates" })).await;
    assert_eq!((&again["seq"], &again["entries"][0]["id"]), (&json!(1), &json!(ids[1])), "nothing was missing");
    t.file(&ids[1], "crate.png", "c").await;
    assert_eq!(code(&t.on("POST", "/folders", json!({ "parent": ids[1], "path": "Crate.png/x" })).await), (409, "exists"));
    assert_eq!(code(&t.on("POST", "/folders", json!({ "parent": null, "path": "a//b" })).await), (400, "invalid"));

    let to = async |id: &str, parent: Value| t.on("POST", "/move", json!({ "ids": [id], "parent": parent })).await;
    for below in &ids {
        assert_eq!(code(&to(&ids[0], json!(below)).await), (400, "invalid"));
    }
    let moved = to(&ids[2], Value::Null).await.1;
    assert_eq!((moved["entries"].as_array().unwrap().len(), &moved["entries"][0]["parent"], &moved["seq"]), (1, &Value::Null, &json!(3)));
    assert_eq!(to(&ids[2], Value::Null).await.1, json!({ "seq": 3, "entries": [] }));
    assert_eq!(t.tree().await, names(&["Old", "Props", "Props/Crates", "Props/Crates/crate.png"]));
    let other = t.folder("Props/old").await;
    let taken = to(&ids[2], json!(ids[0])).await;
    assert_eq!((code(&taken), &taken.1["entry"]["id"]), ((409, "exists"), &json!(other)));
    assert_eq!(code(&to("ast_gone", Value::Null).await), (404, "no_entry"));
    let elsewhere = made_elsewhere(&t).await;
    assert_eq!(code(&to(&elsewhere, Value::Null).await), (404, "no_entry"), "of another collection");

    let deep = vec!["d"; 32].join("/");
    let bottom = t.folder(&deep).await;
    assert_eq!(code(&t.on("POST", "/folders", json!({ "parent": bottom, "path": "x" })).await), (400, "invalid"));
    assert_eq!(code(&to(&ids[0], json!(bottom)).await), (400, "invalid"));
    t.file(&bottom, "fine.png", "x").await;
    assert_eq!(t.on("POST", "/delete", json!({ "ids": vec!["x"; 5001] })).await.0, 400);
}

async fn made_elsewhere(t: &Setup) -> String {
    let col = made(&t.s, &t.who, json!({ "name": "Other", "everyone": "view" })).await;
    text(&ask(&t.s, &t.who, "PUT", &format!("/collections/{col}/files?name=o.png"), "o").await.1["id"])
}

#[tokio::test]
async fn deleting_takes_along_and_restoring_brings_exactly_that_back() {
    let t = setup().await;
    let (props, crates) = (t.folder("Props").await, t.folder("Props/Crates").await);
    let one = text(&t.file(&crates, "one.png", "1").await["id"]);
    let two = text(&t.file(&crates, "two.png", "2").await["id"]);
    let seq = t.ok("POST", "/delete", json!({ "ids": [one] })).await["seq"].as_i64().unwrap();
    // The folder and, sent before it, something in it: one delete.
    let gone = t.ok("POST", "/delete", json!({ "ids": [two, props] })).await;
    let all = gone["entries"].as_array().unwrap();
    assert_eq!((all.len(), gone["seq"].as_i64().unwrap()), (3, seq + 1));
    assert!(all.iter().all(|e| e["seq"] == gone["seq"] && e["deletedBy"] == t.ana && e["deletedAt"].is_i64()));
    assert!(t.tree().await.is_empty());
    assert_eq!(code(&t.put(&crates, "x.png", "refuse", "x").await), (404, "no_folder"));
    assert_eq!(code(&ask(&t.s, &t.who, "PATCH", &format!("/entries/{two}"), r#"{"name":"x"}"#).await), (404, "no_entry"));

    let listed = t.ok("GET", "/deleted", json!({})).await;
    let ids: BTreeSet<String> = listed["entries"].as_array().unwrap().iter().map(|e| text(&e["id"])).collect();
    assert_eq!((ids, &listed["people"][&t.ana]), (BTreeSet::from([one.clone(), props.clone()]), &json!("Ana")));

    // Its name was taken meanwhile. What was deleted before stays deleted.
    t.folder("props").await;
    let back = t.ok("POST", "/restore", json!({ "ids": [props] })).await;
    assert_eq!(back["entries"].as_array().unwrap().len(), 3);
    assert_eq!(t.tree().await, names(&["props", "Props (2)", "Props (2)/Crates", "Props (2)/Crates/two.png"]));
    assert_eq!(t.ok("POST", "/restore", json!({ "ids": [props] })).await["entries"], json!([]));
    t.ok("POST", "/restore", json!({ "ids": [one] })).await;
    assert!(t.tree().await.contains("Props (2)/Crates/one.png"));

    // One thing out of a deleted folder: to the top, and the folder without it afterwards.
    t.ok("POST", "/delete", json!({ "ids": [props] })).await;
    t.ok("POST", "/restore", json!({ "ids": [two] })).await;
    assert_eq!(t.tree().await, names(&["props", "two.png"]));
    t.ok("POST", "/restore", json!({ "ids": [props] })).await;
    assert_eq!(t.tree().await, names(&["props", "two.png", "Props (2)", "Props (2)/Crates", "Props (2)/Crates/one.png"]));

    // Both at once, deleted one after the other: each is where it was.
    t.ok("POST", "/delete", json!({ "ids": [one] })).await;
    t.ok("POST", "/delete", json!({ "ids": [crates] })).await;
    t.ok("POST", "/restore", json!({ "ids": [one, crates] })).await;
    assert!(t.tree().await.contains("Props (2)/Crates/one.png"));
}

#[tokio::test]
async fn versions_come_back_as_new_ones_and_twenty_are_kept() {
    let t = setup().await;
    let first = t.file("", "a.txt", "v0").await;
    let id = text(&first["id"]);
    for i in 1..=20 {
        t.put("", "a.txt", "replace", &format!("v{i}")).await;
    }
    let versions = async || ask(&t.s, &t.who, "GET", &format!("/entries/{id}/versions"), "").await.1;
    let all = versions().await;
    let all = all["versions"].as_array().unwrap();
    assert_eq!((all.len(), &all[0]["current"], &all[1]["current"], &all[0]["by"]), (20, &json!(true), &json!(false), &json!(t.ana)));
    let restore = async |v: &Value| ask(&t.s, &t.who, "POST", &format!("/entries/{id}/versions/{}/restore", text(v)), "").await;
    assert_eq!(code(&restore(&first["version"]).await), (404, "no_version"));
    let oldest = &all[19];
    let back = restore(&oldest["id"]).await.1;
    assert_eq!((&back["hash"], &back["versions"]), (&oldest["hash"], &json!(20)));
    assert_ne!(back["version"], oldest["id"]);
    assert_eq!(t.get("GET", &back["id"], &back["version"], None).await.1, b"v1");
    assert_eq!(restore(&back["version"]).await.1["seq"], back["seq"], "the current one is no new one");
}

#[tokio::test]
async fn changes_since_a_seq() {
    let t = setup().await;
    let a = text(&t.file("", "a", "a").await["id"]);
    t.file("", "b", "b").await;
    t.ok("POST", "/delete", json!({ "ids": [a] })).await;
    let since = async |n: &str| t.on("GET", &format!("/changes?since={n}"), json!({})).await;
    let (_, all) = since("0").await;
    assert_eq!((&all["seq"], all["entries"].as_array().unwrap().len(), all.get("resync")), (&json!(3), 2, None));
    let (_, last) = since("2").await;
    assert_eq!((&last["entries"][0]["id"], last["entries"][0]["deletedAt"].is_i64()), (&json!(a), true));
    assert_eq!(since("3").await.1, json!({ "seq": 3, "entries": [], "people": {} }));
    assert_eq!(since("4").await.1, json!({ "seq": 3, "entries": [], "people": {}, "resync": true }));
    for bad in ["-1", "x", ""] {
        assert_eq!(since(bad).await.0, 400);
    }
    blobs::clear(&t.s.state, now_ms() + KEEP_DELETED + 1000).await.unwrap();
    assert_eq!(since("2").await.1["resync"], true, "a deletion it no longer knows");
    assert_eq!(since("3").await.1.get("resync"), None);
    assert_eq!(t.tree().await, names(&["b"]));
}

#[tokio::test]
async fn a_long_list_is_packed_for_whoever_takes_it() {
    let t = setup().await;
    let sql = "WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
               INSERT INTO asset_entries (id, collection_id, kind, name, lower, seq, created_at, updated_at, by_person)
               SELECT 'ast_' || i, ?1, 'folder', 'f' || i, 'f' || i, 0, 1, 1, ?2 FROM n";
    t.s.sql(sql, &[&t.col, &t.ana]);
    let As::Browser(cookie) = &t.who else { panic!() };
    let r = Request::builder().uri(format!("/api/assets/collections/{}/entries", t.col)).header("cookie", format!("mango_session={cookie}"));
    let r = t.s.router.clone().oneshot(r.header("accept-encoding", "gzip, br").body(Body::empty()).unwrap()).await.unwrap();
    assert_eq!(r.headers()["content-encoding"], "gzip");
    let bytes = axum::body::to_bytes(r.into_body(), usize::MAX).await.unwrap();
    let list: Value = serde_json::from_reader(flate2::read::GzDecoder::new(&bytes[..])).unwrap();
    assert_eq!(list["entries"].as_array().unwrap().len(), 2000);
    assert_eq!(t.tree().await.len(), 2000);
}

#[tokio::test]
async fn parts_of_a_file() {
    let t = setup().await;
    let f = t.file("", "gr%C3%B6%C3%9Fe.txt", "0123456789").await;
    let (r, all) = t.get("GET", &f["id"], &f["version"], None).await;
    assert_eq!((r.status().as_u16(), all.as_slice()), (200, &b"0123456789"[..]));
    let h = |r: &Response<()>, name: &str| r.headers().get(name).map(|v| v.to_str().unwrap().to_string()).unwrap_or_default();
    assert_eq!(h(&r, "content-type"), "application/octet-stream");
    assert!(h(&r, "content-disposition").starts_with("attachment;"));
    assert_eq!(h(&r, "cache-control"), "private, max-age=31536000, immutable");
    assert_eq!((h(&r, "content-length"), h(&r, "accept-ranges")), ("10".into(), "bytes".into()));
    assert!(h(&r, "content-security-policy").contains("sandbox"));

    let (r, part) = t.get("GET", &f["id"], &f["version"], Some("bytes=2-4")).await;
    assert_eq!((r.status().as_u16(), part.as_slice(), h(&r, "content-range"), h(&r, "content-length")), (206, &b"234"[..], "bytes 2-4/10".into(), "3".into()));
    let (r, _) = t.get("GET", &f["id"], &f["version"], Some("bytes=10-")).await;
    assert_eq!((r.status().as_u16(), h(&r, "content-range"), h(&r, "cache-control")), (416, "bytes */10".into(), "no-store".into()));
    let (r, none) = t.get("HEAD", &f["id"], &f["version"], None).await;
    assert_eq!((r.status().as_u16(), none.len(), h(&r, "content-length")), (200, 0, "10".into()));
    assert_eq!(t.get("GET", &f["id"], &json!("ver_x"), None).await.0.status(), 404);

    // Deleted, it is there for those who could bring it back.
    let vera = t.s.person("vera", "Vera", "member");
    t.ok("PUT", &format!("/people/{vera}"), json!({ "access": "view" })).await;
    t.ok("POST", "/delete", json!({ "ids": [f["id"]] })).await;
    assert_eq!(t.get("GET", &f["id"], &f["version"], None).await.0.status(), 200);
    let path = format!("/api/assets/files/{}/{}", text(&f["id"]), text(&f["version"]));
    assert_eq!(t.s.send(&t.s.browser(&vera), "GET", &path, "").await.status(), 404);
}

#[tokio::test]
async fn a_large_file_comes_in_pieces() {
    let t = setup().await;
    let begin = async |name: &str, size: u64, exists: &str| t.on("POST", "/uploads", json!({ "parent": null, "name": name, "size": size, "exists": exists })).await;
    assert_eq!(code(&begin("big.bin", (4 << 30) + 1, "refuse").await), (413, "too_large"));
    let (_, begun) = begin("big.bin", 10, "refuse").await;
    assert_eq!(begun["received"], 0);
    let up = format!("/uploads/{}", text(&begun["id"]));
    let send = async |at: u64, bytes: &str| ask(&t.s, &t.who, "PUT", &format!("{up}?at={at}"), bytes.to_string()).await;
    assert_eq!(send(0, "01234").await, (200, json!({ "received": 5 })));
    for at in [0, 9] {
        let answer = send(at, "56").await;
        assert_eq!((code(&answer), &answer.1["received"]), ((409, "out_of_order"), &json!(5)));
    }
    assert_eq!(code(&send(5, "567890").await), (400, "invalid"));
    let finish = async || ask(&t.s, &t.who, "POST", &format!("{up}/finish"), "").await;
    assert_eq!((code(&finish().await), finish().await.1["received"].clone()), ((409, "out_of_order"), json!(5)));

    // Nobody else's.
    let ida = t.s.browser(&t.s.person("ida", "Ida", "admin"));
    for (method, path) in [("GET", up.clone()), ("PUT", format!("{up}?at=5")), ("DELETE", up.clone()), ("POST", format!("{up}/finish"))] {
        assert_eq!(code(&ask(&t.s, &ida, method, &path, "x").await), (404, "no_upload"));
    }
    // A connection that breaks off within a piece leaves nothing of it.
    let broken = futures_util::stream::iter([Ok("56"), Err(std::io::Error::other("gone"))]);
    assert_eq!(ask(&t.s, &t.who, "PUT", &format!("{up}?at=5"), Body::from_stream(broken)).await.0, 400);
    assert_eq!(ask(&t.s, &t.who, "GET", &up, "").await.1["received"], 5);
    assert_eq!(send(5, "56789").await.0, 200);

    // The name was taken meanwhile: refused, and not lost.
    let rival = t.file("", "BIG.bin", "x").await;
    let refused = finish().await;
    assert_eq!((code(&refused), &refused.1["entry"]["id"]), ((409, "exists"), &rival["id"]));
    blobs::clear(&t.s.state, now_ms()).await.unwrap();
    t.ok("POST", "/delete", json!({ "ids": [rival["id"]] })).await;
    let (first, second) = tokio::join!(finish(), finish());
    assert_eq!((first.0, &first.1), (200, &second.1), "sent twice, it is one file");
    assert_eq!((&first.1["size"], &first.1["versions"]), (&json!(10), &json!(1)));
    assert_eq!(t.get("GET", &first.1["id"], &first.1["version"], None).await.1, b"0123456789");
    assert_eq!(first.1["hash"], "84d89877f0d4041efb6bf91a16f0248f2fd573e6af05c19f96bedb9f882f7882");
    assert!(t.disk("uploads").is_empty());

    // An empty one, and one given up.
    let (_, empty) = begin("empty", 0, "refuse").await;
    assert_eq!(ask(&t.s, &t.who, "POST", &format!("/uploads/{}/finish", text(&empty["id"])), "").await.1["size"], 0);
    let (_, other) = begin("other", 3, "refuse").await;
    let other = format!("/uploads/{}", text(&other["id"]));
    ask(&t.s, &t.who, "PUT", &format!("{other}?at=0"), "ab").await;
    assert_eq!(t.disk("uploads").len(), 1);
    assert_eq!(ask(&t.s, &t.who, "DELETE", &other, "").await, (200, json!({})));
    assert!(t.disk("uploads").is_empty());
    assert_eq!(code(&ask(&t.s, &t.who, "GET", &other, "").await), (404, "no_upload"));
    let more = ask(&t.s, &t.who, "PUT", &format!("/collections/{}/files?name=more", t.col), vec![0; super::MAX_BODY + 1]).await;
    assert_eq!(code(&more), (413, "too_large"));
}

/// A batch as a client sends it: the header, then every file's bytes.
fn batch(again: bool, files: &[(Value, &[u8])]) -> Vec<u8> {
    let head = json!({ "again": again, "files": files.iter().map(|(f, _)| f).collect::<Vec<_>>() }).to_string();
    let mut body = (head.len() as u32).to_be_bytes().to_vec();
    body.extend(head.as_bytes());
    files.iter().for_each(|(_, bytes)| body.extend(*bytes));
    body
}

fn small(parent: &str, name: &str, size: usize, exists: &str) -> Value {
    json!({ "parent": parent, "name": name, "size": size, "exists": exists })
}

#[tokio::test]
async fn many_small_files_in_one_request() {
    let t = setup().await;
    let props = t.folder("Props").await;
    let first = t.file("", "taken.png", "old").await;
    let path = format!("/collections/{}/batch", t.col);
    let send = async |body: Vec<u8>| ask(&t.s, &t.who, "PUT", &path, body).await;
    let seq = first["seq"].as_i64().unwrap();
    // More than any other request may hold.
    let large = vec![7; 300 << 10];
    let mut paired = small(&props, "crate.fbx", 5, "number");
    paired["beside"] = json!({ "ending": ".meta", "size": 4, "exists": "refuse" });
    let files: Vec<(Value, &[u8])> = vec![
        (small("", "large.bin", large.len(), "refuse"), &large),
        (small("", "empty", 0, "refuse"), b""),
        (small("", "a/b", 1, "refuse"), b"x"),
        (small("", "taken.png", 3, "refuse"), b"new"),
        (small("", "taken.png", 3, "number"), b"new"),
        (small("ast_gone", "lost", 1, "refuse"), b"x"),
        (paired.clone(), b"cratemeta"),
        (paired, b"othermet2"),
        (small(&props, "same.bin", 5, "refuse"), b"crate"),
    ];
    let (status, answer) = send(batch(false, &files)).await;
    assert_eq!(status, 200, "{answer}");
    let done = answer["files"].as_array().unwrap();
    let said: Vec<_> = done.iter().map(|d| d["entry"]["name"].as_str().or(d["error"]["code"].as_str()).unwrap()).collect();
    assert_eq!(said, ["large.bin", "empty", "invalid", "taken.png", "taken (2).png", "no_folder", "crate.fbx", "crate (2).fbx", "same.bin"]);
    assert_eq!((&done[3]["error"]["code"], &done[3]["entry"]["id"]), (&json!("exists"), &first["id"]));
    assert_eq!((&done[7]["beside"]["entry"]["name"], &done[7]["beside"]["entry"]["parent"]), (&json!("crate (2).fbx.meta"), &json!(props)));
    assert_eq!(done[8]["entry"]["seq"], json!(seq + 8), "each is a write of its own");
    assert_eq!(t.get("GET", &done[0]["entry"]["id"], &done[0]["entry"]["version"], None).await.1, large);
    assert_eq!(t.get("GET", &done[7]["beside"]["entry"]["id"], &done[7]["beside"]["entry"]["version"], None).await.1, b"met2");
    // Nine contents: "crate" is there once, and what was refused goes with the next clearing.
    assert_eq!((t.disk("blobs").len(), t.disk("uploads").len()), (9, 0));
    let before = t.tree().await;

    // Nobody heard the answer: sent again, nothing comes twice, and what was refused still is.
    let (_, again) = send(batch(true, &files)).await;
    let ids = |a: &Value, n: usize| a["files"][n]["entry"]["id"].clone();
    for n in [0, 1, 6, 8] {
        assert_eq!(ids(&again, n), ids(&answer, n), "{n}");
    }
    assert_eq!(again["files"][6]["beside"]["entry"]["id"], done[6]["beside"]["entry"]["id"]);
    assert_eq!(again["files"][3]["error"]["code"], "exists");
    assert!(t.tree().await.is_superset(&before));

    // Bytes and header that do not fit each other, or too many of them, and nothing of it is there.
    let before = (t.tree().await, t.disk("blobs").len());
    let mut short = batch(false, &[(small("", "short", 5, "refuse"), b"1234")]);
    assert_eq!(code(&send(short.clone()).await), (400, "invalid"));
    short.extend(b"56");
    assert_eq!(code(&send(short).await), (400, "invalid"));
    for body in [vec![], vec![0, 0], vec![255; 8], batch(false, &[(small("", "x", usize::MAX, "refuse"), b"1")])] {
        assert_eq!(code(&send(body).await), (400, "invalid"));
    }
    let many: Vec<(Value, &[u8])> = (0..257).map(|n| (small("", &format!("n{n}"), 0, "refuse"), &b""[..])).collect();
    assert_eq!(code(&send(batch(false, &many)).await), (400, "invalid"));
    assert_eq!(code(&send(vec![0; super::MAX_BODY + 1]).await), (413, "too_large"));
    assert_eq!((t.tree().await, t.disk("blobs").len()), before);

    // Someone who may only look, and a stranger.
    let ed = t.s.person("ed", "Ed", "member");
    let who = t.s.browser(&ed);
    let one = batch(false, &[(small("", "eds", 1, "refuse"), b"e")]);
    assert_eq!(ask(&t.s, &who, "PUT", &path, one.clone()).await.0, 404);
    t.ok("PUT", &format!("/people/{ed}"), json!({ "access": "view" })).await;
    assert_eq!(code(&ask(&t.s, &who, "PUT", &path, one).await), (403, "not_allowed"));
    assert_eq!(t.disk("blobs").len(), before.1);
}

#[tokio::test]
async fn an_upload_stops_when_its_sender_is_out() {
    let t = setup().await;
    let ed = t.s.person("ed", "Ed", "member");
    let who = t.s.browser(&ed);
    t.ok("PUT", &format!("/people/{ed}"), json!({ "access": "edit" })).await;
    let new = json!({ "parent": null, "name": "a", "size": 1, "exists": "refuse" }).to_string();
    let up = text(&ask(&t.s, &who, "POST", &format!("/collections/{}/uploads", t.col), new).await.1["id"]);
    assert_eq!(ask(&t.s, &who, "PUT", &format!("/uploads/{up}?at=0"), "a").await.0, 200);
    t.ok("PUT", &format!("/people/{ed}"), json!({ "access": "view" })).await;
    assert_eq!(code(&ask(&t.s, &who, "POST", &format!("/uploads/{up}/finish"), "").await), (403, "not_allowed"));
    t.ok("DELETE", &format!("/people/{ed}"), json!({})).await;
    assert_eq!(ask(&t.s, &who, "POST", &format!("/uploads/{up}/finish"), "").await.0, 404);
    assert!(t.tree().await.is_empty());
}

const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

#[tokio::test]
async fn looks_and_pictures() {
    let t = setup().await;
    let f = t.file("", "a.glb", "a").await;
    let g = t.file("", "b.glb", "b").await;
    let base64 = |b: &[u8]| base64::engine::general_purpose::STANDARD.encode(b);
    let look = async |of: &Value, info: Value, thumb: Value| {
        let body = json!({ "version": of["version"], "info": info, "thumb": thumb }).to_string();
        ask(&t.s, &t.who, "PUT", &format!("/entries/{}/look", text(&of["id"])), body).await
    };
    for (info, thumb, status) in [
        (json!({}), json!(base64(b"<svg onload=alert(1)>")), 400),
        (json!({}), json!(base64(b"GIF89a")), 400),
        (json!({}), json!("not base64!"), 400),
        (json!({}), json!(base64(&[PNG, &vec![0; 256 << 10]].concat())), 413),
        (json!({ "x": "y".repeat(2048) }), Value::Null, 400),
    ] {
        assert_eq!(look(&f, info, thumb).await.0, status);
    }
    assert!(look(&f, json!([1]), Value::Null).await.0 >= 400);
    let (_, seen) = look(&f, json!({ "triangles": 12 }), json!(base64(PNG))).await;
    assert_eq!((&seen["look"], &seen["info"], &seen["seq"], &seen["updatedAt"]), (&json!("thumb"), &json!({ "triangles": 12 }), &json!(3), &f["updatedAt"]));
    assert_eq!(look(&f, json!({ "triangles": 12 }), json!(base64(PNG))).await.1["seq"], 3, "nothing new");
    assert_eq!(look(&g, json!({}), Value::Null).await.1["look"], "info");

    let r = t.s.send(&t.who, "POST", &format!("/api/assets/collections/{}/thumbs", t.col), json!({ "ids": [g["id"], f["id"], "ast_x"] }).to_string()).await;
    let bytes = axum::body::to_bytes(r.into_body(), usize::MAX).await.unwrap();
    let length = u32::from_be_bytes(bytes[..4].try_into().unwrap()) as usize;
    let header: Value = serde_json::from_slice(&bytes[4..4 + length]).unwrap();
    assert_eq!(header, json!({ "id": f["id"], "version": f["version"], "type": "image/png", "size": PNG.len() }));
    assert_eq!(&bytes[4 + length..], PNG, "one picture, and nothing after it");
    assert_eq!(t.on("POST", "/thumbs", json!({ "ids": vec!["x"; 65] })).await.0, 400);

    // A new content looks like nothing yet; the old one again as it did.
    let new = t.put("", "a.glb", "replace", "a2").await.1;
    assert_eq!((&new["look"], &new["info"]), (&json!("none"), &Value::Null));
    let (_, late) = look(&f, json!({ "late": true }), json!(base64(PNG))).await;
    assert_eq!((&late["look"], &late["seq"]), (&json!("none"), &new["seq"]), "of an old version: noted, and nobody is told");
    let back = ask(&t.s, &t.who, "POST", &format!("/entries/{}/versions/{}/restore", text(&f["id"]), text(&f["version"])), "").await.1;
    assert_eq!((&back["look"], &back["info"]), (&json!("thumb"), &json!({ "late": true })));
}

#[tokio::test]
async fn what_has_an_id_of_a_unity_project() {
    let t = setup().await;
    let (wood, stone, none) = ("0123456789abcdef0123456789abcdef", "ffffffffffffffffffffffffffffffff", "00000000000000000000000000000001");
    let meta = |guid: &str| format!("fileFormatVersion: 2\r\nguid: {guid}\r\nTextureImporter:\r\n  guid: {none}\r\n");
    let props = t.folder("Props").await;
    let first = t.file(&props, "Wood.png.meta", &meta(wood)).await;
    t.file("", "Wood.png", &meta(stone)).await;
    t.file("", "readme.META", "no id in here").await;
    let find = async |guids: Value| t.ok("POST", "/guids", json!({ "guids": guids })).await["found"].clone();
    assert_eq!(find(json!([wood, stone, none])).await, json!({ wood: [first["id"]] }), "only from .meta files");

    // Added since, with the same content elsewhere, and one that was replaced.
    let copy = t.file("", "Copy.png.meta", &meta(wood)).await;
    let rock = t.file("", "Rock.png.meta", &format!("\u{feff}fileFormatVersion: 2\nguid: {stone}")).await;
    let mut both = [text(&first["id"]), text(&copy["id"])];
    both.sort();
    assert_eq!(find(json!([wood, stone])).await, json!({ wood: both, stone: [rock["id"]] }));
    assert_eq!(t.put("", "Rock.png.meta", "replace", "nothing").await.0, 200);
    t.ok("POST", "/delete", json!({ "ids": [copy["id"]] })).await;
    assert_eq!(find(json!([wood, stone])).await, json!({ wood: [first["id"]] }));

    // What was read of a content goes with it.
    let kept = async || t.s.state.db.run(|c| c.query_row("SELECT count(*) FROM asset_guids", [], |r| r.get::<_, i64>(0)).map_err(|e| e.to_string())).await.unwrap();
    let later = now_ms() + KEEP_DELETED + 1000;
    blobs::clear(&t.s.state, later).await.unwrap();
    assert_eq!(kept().await, 4, "wood is there still, and the stone as an old version");
    t.ok("POST", "/delete", json!({ "ids": [first["id"]] })).await;
    blobs::clear(&t.s.state, later).await.unwrap();
    assert_eq!(kept().await, 3);

    for bad in [json!(["ABC"]), json!([wood.to_uppercase()]), json!(vec![wood; 501])] {
        assert_eq!(code(&t.on("POST", "/guids", json!({ "guids": bad })).await), (400, "invalid"));
    }
    let ed = t.s.browser(&t.s.person("ed", "Ed", "member"));
    assert_eq!(ask(&t.s, &ed, "POST", &format!("/collections/{}/guids", t.col), json!({ "guids": [wood] }).to_string()).await.0, 404);
}

#[tokio::test]
async fn contents_are_kept_once_privately_and_as_long_as_something_names_them() {
    let t = setup().await;
    let a = t.file("", "a", "same").await;
    let b = t.file("", "b", "same").await;
    t.file("", "c", "other").await;
    assert_eq!(a["hash"], b["hash"]);
    let blobs_there = || t.disk("blobs").len();
    assert_eq!(blobs_there(), 2);
    let mode = |p: &Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
    let blob = t.disk("blobs").pop().unwrap();
    assert_eq!((mode(&blob), mode(blob.parent().unwrap()), mode(&t.s.state.config.data_dir.join("assets"))), (0o600, 0o700, 0o700));

    t.ok("POST", "/delete", json!({ "ids": [a["id"]] })).await;
    let later = now_ms() + KEEP_DELETED + 1000;
    blobs::clear(&t.s.state, later).await.unwrap();
    assert_eq!(blobs_there(), 2, "b has it still");
    t.ok("POST", "/delete", json!({ "ids": [b["id"]] })).await;
    blobs::clear(&t.s.state, now_ms()).await.unwrap();
    assert_eq!(blobs_there(), 2, "it can come back for 30 days");
    blobs::clear(&t.s.state, later).await.unwrap();
    assert_eq!(blobs_there(), 1);
    assert_eq!(t.ok("GET", "/deleted", json!({})).await["entries"], json!([]));

    // An upload nobody goes on with, and what is left of a request that was cut off.
    let up = text(&t.ok("POST", "/uploads", json!({ "parent": null, "name": "u", "size": 9, "exists": "number" })).await["id"]);
    ask(&t.s, &t.who, "PUT", &format!("/uploads/{up}?at=0"), "abc").await;
    std::fs::write(blobs::upload(&t.s.state, "tmp_left"), "x").unwrap();
    blobs::clear(&t.s.state, now_ms()).await.unwrap();
    assert_eq!(t.disk("uploads").len(), 2);
    blobs::clear(&t.s.state, now_ms() + KEEP_UPLOADS + 1000).await.unwrap();
    assert!(t.disk("uploads").is_empty());
    assert_eq!(ask(&t.s, &t.who, "GET", &format!("/uploads/{up}"), "").await.0, 404);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn clearing_never_takes_what_is_just_being_added() {
    let t = setup().await;
    // The same few contents come and go while everything unnamed is removed, over and over.
    let adding = async |lane: usize| {
        for i in 0..30 {
            let (status, entry) = t.put("", &format!("{lane}-{i}"), "refuse", &format!("content {}", i % 3)).await;
            assert_eq!(status, 200, "{entry}");
            let (r, _) = t.get("GET", &entry["id"], &entry["version"], None).await;
            assert_eq!(r.status(), 200);
            t.s.sql("DELETE FROM asset_entries WHERE id = ?1", &[&text(&entry["id"])]);
        }
    };
    let clearing = async {
        for _ in 0..60 {
            blobs::clear(&t.s.state, now_ms()).await.unwrap();
        }
    };
    tokio::join!(adding(0), adding(1), adding(2), clearing);
}

/// The next event: its name and data. Pings are skipped.
struct Events(axum::body::BodyDataStream, String);
impl Events {
    async fn open(s: &Server, who: &As) -> Self {
        let r = s.send(who, "GET", "/api/assets/events", "").await;
        assert_eq!((r.status().as_u16(), &r.headers()["content-type"]), (200, &"text/event-stream".parse().unwrap()));
        let mut this = Self(r.into_body().into_data_stream(), String::new());
        let (name, data) = this.next().await.unwrap();
        assert!(name == "hello" && data["protocol"] == 1);
        this
    }
    /// None: the stream ended.
    async fn next(&mut self) -> Option<(String, Value)> {
        loop {
            if let Some((event, rest)) = self.1.split_once("\n\n") {
                let (event, rest) = (event.to_string(), rest.to_string());
                self.1 = rest;
                if let Some((name, data)) = event.strip_prefix("event: ").and_then(|e| e.split_once("\ndata: ")) {
                    return Some((name.into(), serde_json::from_str(data).unwrap()));
                }
                continue;
            }
            let piece = tokio::time::timeout(Duration::from_secs(5), self.0.next()).await.expect("no event within 5 s")?;
            self.1.push_str(std::str::from_utf8(&piece.unwrap()).unwrap());
        }
    }
    async fn is(&mut self, name: &str, data: Value) {
        assert_eq!(self.next().await, Some((name.to_string(), data)));
    }
}

#[tokio::test]
async fn streams_hear_only_of_what_their_person_may_see() {
    let t = setup().await;
    let s = &t.s;
    let sam = s.person("sam", "Sam", "member");
    let (mut hers, mut his) = (Events::open(s, &t.who).await, Events::open(s, &s.device(&sam, "dev_sam", None)).await);
    let entries = |seq: i64| json!({ "collection": t.col, "seq": seq });
    t.file("", "a", "a").await;
    hers.is("entries", entries(1)).await;
    // What changed nothing is no news.
    t.put("", "a", "replace", "a").await;

    // Let in: his list changed first, then he hears of writes. The write before that he never hears of.
    t.ok("PUT", &format!("/people/{sam}"), json!({ "access": "view" })).await;
    his.is("collections", json!({})).await;
    hers.is("collections", json!({})).await;
    t.file("", "b", "b").await;
    his.is("entries", entries(2)).await;
    hers.is("entries", entries(2)).await;

    // Out again, and in with everyone.
    t.ok("DELETE", &format!("/people/{sam}"), json!({})).await;
    his.is("collections", json!({})).await;
    hers.is("collections", json!({})).await;
    t.file("", "c", "c").await;
    hers.is("entries", entries(3)).await;
    t.ok("PATCH", "", json!({ "everyone": "view" })).await;
    his.is("collections", json!({})).await;
    hers.is("collections", json!({})).await;

    // Someone else's collection is news to nobody but them and those who see all.
    made(s, &s.browser(&sam), json!({ "name": "Sam's" })).await;
    his.is("collections", json!({})).await;
    s.sql("UPDATE people SET role = 'admin' WHERE id = ?1", &[&t.ana]);
    s.state.ended.send_modify(|n| *n += 1);
    hers.is("collections", json!({})).await;

    s.sql("DELETE FROM devices WHERE id = 'dev_sam'", &[]);
    s.state.ended.send_modify(|n| *n += 1);
    assert_eq!(his.next().await, None);
    s.state.shutdown.cancel();
    assert_eq!(hers.next().await, None);
}

#[tokio::test]
async fn a_stream_too_far_behind_is_told_where_everything_is() {
    let t = setup().await;
    let mut events = Events::open(&t.s, &t.who).await;
    for i in 0..400 {
        t.ok("POST", "/folders", json!({ "parent": null, "path": format!("f{i}") })).await;
    }
    while events.next().await.unwrap().0 != "collections" {}
    let mut last = 0;
    while last < 400 {
        let (name, data) = events.next().await.unwrap();
        assert_eq!(name, "entries");
        last = data["seq"].as_i64().unwrap();
    }
}
