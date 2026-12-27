use std::path::PathBuf;
use std::process::{Command, Stdio};

use axum::http::{header, StatusCode};
use serde_json::{json, Value};

use super::repo::MAX_ENTRIES;
use super::*;
use crate::testing::{As, Server};

mod fake;

/// A percent-encoded path, as the dashboard sends it.
fn coded(path: &str) -> String {
    path.bytes().map(|b| if b.is_ascii_alphanumeric() || b".-_".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

#[test]
fn paths_and_ids_are_checked() {
    for fine in ["", "a", "a/b c/ä.txt", "...", "..a/b..", "a:b"] {
        assert_eq!(checked(fine).unwrap(), fine);
    }
    let long = "a/".repeat(MAX_PATH / 2) + "a";
    for bad in ["/", "/a", "a/", "a//b", "..", "a/../b", ".", "./a", "a/.", "a\0b", "a\\b", "..\\a", &long] {
        assert_eq!(checked(bad).unwrap_err().code, "invalid", "{bad:?}");
    }
    assert_eq!(unhex::<2>("aB01", "x").unwrap(), [0xab, 1]);
    assert_eq!(hex(&[0xab, 1]), "ab01");
    for bad in ["", "ab0", "ab012", "ab0g", "+b01", "äb0"] {
        assert_eq!(unhex::<2>(bad, "x").unwrap_err().code, "invalid", "{bad:?}");
    }
}

#[test]
fn what_is_shown_is_known_by_its_bytes() {
    let cases: [(&[u8], Option<&str>); 8] = [
        (b"\x89PNG\r\n\x1a\n...", Some("image/png")),
        (b"\xff\xd8\xff\xe0", Some("image/jpeg")),
        (b"GIF89a", Some("image/gif")),
        (b"RIFF\0\0\0\0WEBPVP8 ", Some("image/webp")),
        (b"\0\0\0\x1cftypavif", Some("image/avif")),
        (b"<svg xmlns='http://www.w3.org/2000/svg'/>", None),
        (b"<html>", None),
        (b"", None),
    ];
    for (bytes, kind) in cases {
        assert_eq!(raw::picture(bytes), kind);
    }
    let cut = &"ä".as_bytes()[..1];
    assert!(raw::looks_like_text(cut, false) && !raw::looks_like_text(cut, true));
    assert!(!raw::looks_like_text(b"a\0", false) && !raw::looks_like_text(b"\xff\xff", false));
    let name = raw::disposition("attachment", "a/b/\"ä\r\n;.html");
    assert_eq!(name, "attachment; filename=\"_____.html\"; filename*=UTF-8''%22%C3%A4%0D%0A%3B.html");
}

const REPO: &str = "00112233445566778899aabbccddeeff";

fn routes() -> Vec<String> {
    let rev = "ab".repeat(32);
    let below = ["", "/tree", "/file?path=a", "/raw?path=a", "/history", "/people"].map(|r| format!("/api/lore/repos/{REPO}{r}"));
    let revisions = ["", "/diff?path=a"].map(|r| format!("/api/lore/repos/{REPO}/revisions/{rev}{r}"));
    ["/api/lore/repos".to_string()].into_iter().chain(below).chain(revisions).collect()
}

#[tokio::test]
async fn only_people_ask_and_only_a_running_server_answers() {
    let s = Server::new();
    let ben = s.person("ben", "Ben", "member");
    let (browser, device) = (s.browser(&ben), s.device(&ben, "dev_ben", None));
    for route in routes() {
        assert_eq!(s.ask(&As::Nobody, "GET", &route, "").await.0, StatusCode::UNAUTHORIZED, "{route}");
        assert_eq!(s.send(&browser, "POST", &route, "").await.status(), StatusCode::METHOD_NOT_ALLOWED, "{route}");
        for who in [&browser, &device] {
            let (status, answer) = s.ask(who, "GET", &route, "").await;
            assert_eq!((status, answer["error"]["code"].as_str()), (StatusCode::SERVICE_UNAVAILABLE, Some("lore_off")), "{route}");
        }
    }
    for bad in ["xyz".to_string(), format!("{REPO}/tree?path=../a"), format!("{REPO}/raw?path=/etc/passwd"), format!("{REPO}/history?path=a%00")] {
        assert_eq!(s.ask(&browser, "GET", &format!("/api/lore/repos/{bad}"), "").await.0, StatusCode::BAD_REQUEST, "{bad}");
    }
}

/// Epic's server and CLI, and people with computers of their own.
struct Lab {
    s: Server,
    root: tempfile::TempDir,
    bin: String,
    url: String,
}

fn lore_bin() -> String {
    std::env::var("MANGO_LORE_BIN").expect("MANGO_LORE_BIN names a lore binary")
}

impl Lab {
    async fn start(port: u16, lore: u16) -> Self {
        let bin = lore_bin();
        let s = Server::at(&format!("http://localhost:{port}"));
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await.unwrap();
        tokio::spawn(crate::http::serve(listener, None, s.state.clone(), s.router.clone()));
        let this = Self { s, root: tempfile::tempdir().unwrap(), bin, url: format!("lore://localhost:{lore}") };
        this.install(lore).await;
        this
    }

    async fn install(&self, port: u16) {
        crate::lore::start(&self.s.state);
        let boss = self.s.browser(&self.s.person("boss", "The Boss", "admin"));
        assert_eq!(self.s.ask(&boss, "PUT", "/api/lore/settings", format!(r#"{{"port":{port}}}"#)).await.0, StatusCode::OK);
        assert_eq!(self.s.ask(&boss, "POST", "/api/lore/install", "").await.0, StatusCode::OK);
        self.running().await;
    }

    async fn running(&self) {
        for _ in 0..600 {
            let now = self.s.state.lore.status();
            if now.state == crate::lore::LoreState::Running {
                return;
            }
            assert_ne!(now.state, crate::lore::LoreState::Failed, "{now:?}");
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
        panic!("{:?}\n{}", self.s.state.lore.status(), self.s.state.lore.0.log.lines().join("\n"));
    }

    fn command(&self, who: &str) -> Command {
        let home = self.root.path().join(who);
        std::fs::create_dir_all(home.join("auth")).unwrap();
        let mut c = Command::new("timeout");
        c.arg("60").arg(&self.bin).args(["-P", "--non-interactive"]).env_clear().env("HOME", &home).env("PATH", "/usr/bin:/bin");
        c.env("LORE_AUTH_PATH", home.join("auth")).env("LORE_AUTH_STORE", "fallback").stdin(Stdio::null());
        c
    }

    fn dir(&self, who: &str, repo: &str) -> PathBuf {
        let dir = self.root.path().join(who).join(repo);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn lore(&self, who: &str, repo: &str, args: &[&str]) -> String {
        let out = self.command(who).args(args).current_dir(self.dir(who, repo)).output().unwrap();
        let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
        println!("--- {who}: lore {}\n{text}", args.join(" "));
        assert!(out.status.success());
        text
    }

    async fn login(&self, who: &str, session: &As) {
        let mut c = tokio::process::Command::from(self.command(who));
        let child = c.args(["auth", "login", "--no-browser", &self.url]).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
        let newest = "SELECT user_code FROM device_requests WHERE status = 'pending'";
        let code = loop {
            let code: Option<String> = self.s.state.db.blocking(|c| c.query_row(newest, [], |r| r.get(0)).optional().map_err(|e| e.to_string())).unwrap();
            match code {
                Some(code) => break code,
                None => tokio::time::sleep(Duration::from_millis(50)).await,
            }
        };
        assert_eq!(self.s.ask(session, "POST", &format!("/api/device/requests/{code}"), r#"{"allow":true}"#).await.0, StatusCode::OK);
        let out = tokio::time::timeout(Duration::from_secs(30), child.wait_with_output()).await.unwrap().unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    }

    /// Everything that changed in the folder, committed and pushed.
    fn push(&self, who: &str, repo: &str, message: &str) {
        self.lore(who, repo, &["stage", "--scan", "."]);
        self.lore(who, repo, &["commit", message]);
        self.lore(who, repo, &["push"]);
    }

    async fn get(&self, who: &As, path: &str) -> Value {
        let (status, answer) = self.s.ask(who, "GET", path, "").await;
        assert_eq!(status, StatusCode::OK, "{path}: {answer}");
        answer
    }

    async fn refused(&self, who: &As, path: &str) -> (u16, String) {
        let (status, answer) = self.s.ask(who, "GET", path, "").await;
        (status.as_u16(), answer["error"]["code"].as_str().unwrap_or_default().to_string())
    }
}

/// Something that does not repeat, so that it is stored as many pieces.
fn noise(len: usize) -> Vec<u8> {
    let mut x = 0x2545_f491_4f6c_dd1d_u64;
    (0..len)
        .map(|_| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            (x >> 32) as u8
        })
        .collect()
}

fn column<'a>(list: &'a Value, key: &str) -> Vec<&'a str> {
    list.as_array().unwrap().iter().map(|e| e[key].as_str().unwrap()).collect()
}

/// Every route against Epic's server, filled by Epic's CLI. Downloads the pinned server from GitHub; ports 41481 and 41438.
///
/// `MANGO_LORE_BIN=/path/lore cargo test -- --ignored real_lore_browse --nocapture`
#[tokio::test(flavor = "multi_thread")]
#[ignore]
async fn real_lore_browse() {
    let lab = Lab::start(41481, 41438).await;
    let (ada_id, ben_id) = (lab.s.person("ada", "Ada A", "admin"), lab.s.person("ben", "Ben B", "member"));
    let (ada, ben) = (lab.s.browser(&ada_id), lab.s.browser(&ben_id));
    assert_eq!(lab.get(&ben, "/api/lore/repos").await, json!({ "repos": [], "recent": [] }));
    lab.login("ada", &ada).await;
    lab.login("ben", &ben).await;

    // --- a repository with a past
    lab.lore("ada", "game", &["repository", "create", "--description", "A game", &format!("{}/game", lab.url)]);
    let a = lab.dir("ada", "game");
    let put = |at: &PathBuf, name: &str, bytes: &[u8]| {
        let to = at.join(name);
        std::fs::create_dir_all(to.parent().unwrap()).unwrap();
        std::fs::write(to, bytes).unwrap();
    };
    let lines = |to: usize| (1..=to).map(|n| format!("line {n}\n")).collect::<String>();
    let big = noise(6 << 20);
    let compressible = "all work and no play\n".repeat(20_000);
    let png = [b"\x89PNG\r\n\x1a\n".as_slice(), &noise(3000)].concat();
    put(&a, "readme.md", b"# Game\n");
    put(&a, "src/main.rs", lines(20).as_bytes());
    put(&a, "src/deep/er/mod.rs", b"mod a;\n");
    put(&a, "docs with space/Gr\u{fc}\u{df}e \u{4f60}\u{597d}.txt", "Grüße\n".as_bytes());
    put(&a, "old.txt", b"going away\n");
    put(&a, "moved.txt", lines(50).as_bytes());
    put(&a, "empty", b"");
    lab.push("ada", "game", "First");
    put(&a, "assets/big.bin", &big);
    put(&a, "assets/log.txt", compressible.as_bytes());
    put(&a, "assets/logo.png", &png);
    put(&a, "assets/evil.svg", b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
    put(&a, "run.sh", b"#!/bin/sh\n");
    Command::new("chmod").args(["755"]).arg(a.join("run.sh")).status().unwrap();
    lab.push("ada", "game", "Assets");
    lab.lore("ben", "", &["clone", &format!("{}/game", lab.url), "game"]);
    let b = lab.dir("ben", "game");
    put(&b, "src/main.rs", lines(20).replace("line 10\n", "line ten\n").as_bytes());
    std::fs::remove_file(b.join("old.txt")).unwrap();
    lab.push("ben", "game", "Ten, and one less");
    std::fs::create_dir_all(b.join("docs")).unwrap();
    std::fs::rename(b.join("moved.txt"), b.join("docs/here.txt")).unwrap();
    lab.lore("ben", "game", &["stage", "move", "moved.txt", "docs/here.txt"]);
    lab.lore("ben", "game", &["commit", "Moved"]);
    lab.lore("ben", "game", &["push"]);
    lab.lore("ada", "game", &["sync"]);
    lab.lore("ada", "game", &["branch", "create", "feature"]);
    put(&a, "src/main.rs", (lines(20).replace("line 10\n", "line ten\n") + "more\n").as_bytes());
    lab.push("ada", "game", "On a branch");
    lab.lore("ada", "bare", &["repository", "create", &format!("{}/bare", lab.url)]);

    // --- the overview
    let all = lab.get(&ben, "/api/lore/repos").await;
    println!("{all:#}");
    assert_eq!(column(&all["repos"], "name"), ["bare", "game"], "an empty one goes by when it was made");
    let (bare, game) = (&all["repos"][0], &all["repos"][1]);
    assert_eq!((bare["latest"].is_null(), game["description"].as_str()), (true, Some("A game")));
    assert_eq!(game["createdBy"], json!({ "handle": "ada", "name": "Ada A" }));
    assert!(game["createdAt"].as_i64().unwrap() > crate::auth::now_ms() - 600_000);
    assert_eq!(game["latest"]["message"], "On a branch");
    let messages: Vec<_> = all["recent"].as_array().unwrap().iter().map(|r| (r["branch"]["name"].as_str().unwrap(), r["revision"]["message"].as_str().unwrap())).collect();
    assert_eq!(messages, [("feature", "On a branch"), ("main", "Moved"), ("main", "Ten, and one less"), ("main", "Assets"), ("main", "First")]);

    // --- the repository
    let at = |rest: &str| format!("/api/lore/repos/{}{rest}", game["id"].as_str().unwrap());
    let one = lab.get(&ada, &at("")).await;
    println!("{one:#}");
    assert_eq!(column(&one["branches"], "name"), ["main", "feature"]);
    assert_eq!((&one["branches"][0]["isDefault"], &one["defaultBranch"]), (&json!(true), &json!("main")));
    assert_eq!(one["branches"][0]["latest"]["by"], json!({ "handle": "ben", "name": "Ben B" }));
    let feature = one["branches"][1]["id"].as_str().unwrap().to_string();

    // --- folders
    let top = lab.get(&ada, &at("/tree")).await;
    println!("{top:#}");
    assert_eq!(column(&top["entries"], "name"), ["assets", "docs", "docs with space", "src", "empty", "readme.md", "run.sh"]);
    let entry = |list: &Value, name: &str| list["entries"].as_array().unwrap().iter().find(|e| e["name"] == name).unwrap().clone();
    assert_eq!(entry(&top, "assets")["size"], big.len() + compressible.len() + png.len() + 71);
    assert_eq!((entry(&top, "run.sh")["executable"].clone(), entry(&top, "empty")["executable"].clone()), (json!(true), json!(false)));
    let last = |e: Value| e["last"]["message"].as_str().unwrap_or_default().to_string();
    assert_eq!((last(entry(&top, "src")), last(entry(&top, "readme.md"))), ("Ten, and one less".into(), "First".into()));
    let src = lab.get(&ada, &at("/tree?path=src")).await;
    assert_eq!((column(&src["entries"], "name"), src["path"].as_str()), (vec!["deep", "main.rs"], Some("src")));
    let docs = lab.get(&ada, &at(&format!("/tree?path={}", coded("docs with space")))).await;
    assert_eq!(column(&docs["entries"], "name"), ["Gr\u{fc}\u{df}e \u{4f60}\u{597d}.txt"]);
    for nothing in ["nothing", "readme.md", "src/nothing", "readme.md/a"] {
        assert_eq!(lab.refused(&ada, &at(&format!("/tree?path={nothing}"))).await, (404, "no_file".into()), "{nothing}");
    }

    // --- files
    let file = async |path: &str| lab.get(&ben, &at(&format!("/file?path={}", coded(path)))).await;
    let main = file("src/main.rs").await;
    assert_eq!((main["kind"].as_str(), main["text"].as_str().unwrap().contains("line ten"), last(main.clone())), (Some("text"), true, "Ten, and one less".into()));
    assert_eq!(main["last"]["by"]["name"], "Ben B");
    assert_eq!(file("docs with space/Gr\u{fc}\u{df}e \u{4f60}\u{597d}.txt").await["text"], "Grüße\n");
    assert_eq!(file("assets/log.txt").await["text"], compressible);
    assert_eq!((file("assets/logo.png").await["kind"].clone(), file("assets/big.bin").await["kind"].clone()), (json!("image"), json!("binary")));
    assert_eq!((file("empty").await["kind"].clone(), file("empty").await["text"].clone()), (json!("text"), json!("")));
    assert_eq!(file("assets/evil.svg").await["kind"], "text");
    assert_eq!(lab.get(&ben, &at(&format!("/file?path=src/main.rs&branch={feature}"))).await["text"].as_str().unwrap().matches("more").count(), 1);
    for nothing in ["src", "old.txt", "moved.txt", "nothing/at/all", ""] {
        assert_eq!(lab.refused(&ada, &at(&format!("/file?path={nothing}"))).await, (404, "no_file".into()), "{nothing}");
    }

    // --- bytes
    let raw = async |rest: &str| {
        let answer = lab.s.send(&ben, "GET", &at(&format!("/raw?path={rest}")), "").await;
        let (head, body) = answer.into_parts();
        (head, axum::body::to_bytes(body, usize::MAX).await.unwrap())
    };
    let (head, bytes) = raw("assets/big.bin&download=1").await;
    assert_eq!((head.status, bytes == big), (StatusCode::OK, true));
    assert_eq!(head.headers[header::CONTENT_LENGTH], big.len().to_string());
    assert_eq!(head.headers[header::CONTENT_TYPE], "application/octet-stream");
    assert_eq!(head.headers[header::CONTENT_DISPOSITION], "attachment; filename=\"big.bin\"; filename*=UTF-8''big.bin");
    let (head, bytes) = raw("assets/logo.png").await;
    assert_eq!((head.headers[header::CONTENT_TYPE].to_str().unwrap(), bytes == png), ("image/png", true));
    assert_eq!(head.headers[header::CONTENT_SECURITY_POLICY], "default-src 'none'; sandbox");
    assert_eq!(head.headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
    for hidden in ["assets/evil.svg", "assets/big.bin", "readme.md"] {
        assert_eq!(raw(hidden).await.0.status, StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let (_, bytes) = raw("assets/log.txt&download=1").await;
    assert_eq!(bytes, compressible);
    assert_eq!(raw("empty&download=1").await.1.len(), 0);

    // --- history
    let history = lab.get(&ada, &at("/history")).await;
    assert_eq!((column(&history["revisions"], "message"), history["next"].is_null()), (vec!["Moved", "Ten, and one less", "Assets", "First"], true));
    let revs = column(&history["revisions"], "rev");
    let branched = lab.get(&ada, &at(&format!("/history?branch={feature}"))).await;
    assert_eq!(column(&branched["revisions"], "message"), ["On a branch", "Moved", "Ten, and one less", "Assets", "First"]);
    let older = lab.get(&ada, &at(&format!("/history?before={}", revs[2]))).await;
    assert_eq!(column(&older["revisions"], "message"), ["Assets", "First"]);
    let of = async |rest: &str| {
        let h = lab.get(&ada, &at(&format!("/history?{rest}"))).await;
        column(&h["revisions"], "message").into_iter().map(str::to_string).collect::<Vec<_>>()
    };
    assert_eq!(of("path=src/main.rs").await, ["Ten, and one less", "First"]);
    assert_eq!(of(&format!("path=src/main.rs&branch={feature}")).await, ["On a branch", "Ten, and one less", "First"]);
    assert_eq!(of("path=src").await, ["Ten, and one less", "First"]);
    assert_eq!(of("path=src/deep").await, ["First"]);
    assert_eq!(of(&format!("path=old.txt&rev={}", revs[2])).await, ["First"]);
    println!("moved: {:?}", of("path=docs/here.txt").await);
    assert_eq!(lab.refused(&ada, &at("/history?path=old.txt")).await, (404, "no_file".into()));

    let who = lab.get(&ada, &at("/people")).await;
    assert_eq!((who["counted"].as_i64(), who["all"].as_bool()), (Some(4), Some(true)));
    let who: Vec<_> = who["people"].as_array().unwrap().iter().map(|p| (p["person"]["name"].as_str().unwrap(), p["revisions"].as_i64().unwrap())).collect();
    assert_eq!(who, [("Ben B", 2), ("Ada A", 2)]);

    // --- revisions and what they changed
    let revision = async |n: usize| lab.get(&ben, &at(&format!("/revisions/{}", revs[n]))).await;
    let changes = |r: &Value| -> Vec<(String, String, String)> {
        let list = r["changes"].as_array().unwrap().iter();
        list.map(|c| (c["action"].as_str().unwrap().into(), c["path"].as_str().unwrap().into(), c["from"].as_str().unwrap_or_default().into())).collect()
    };
    let owned = |list: &[(&str, &str, &str)]| list.iter().map(|(a, b, c)| (a.to_string(), b.to_string(), c.to_string())).collect::<Vec<_>>();
    let first = revision(3).await;
    println!("{first:#}");
    assert_eq!((first["parents"].clone(), first["number"].clone()), (json!([]), json!(1)));
    assert!(changes(&first).contains(&("add".into(), "src/main.rs".into(), String::new())));
    let ten = revision(1).await;
    println!("{ten:#}");
    assert_eq!((ten["parents"].clone(), ten["merge"].clone()), (json!([revs[2]]), json!(false)));
    assert_eq!(changes(&ten), owned(&[("delete", "old.txt", ""), ("modify", "src/main.rs", "")]));
    let moved = revision(0).await;
    println!("{moved:#}");
    assert_eq!(changes(&moved), owned(&[("add", "docs", ""), ("move", "docs/here.txt", "moved.txt")]));

    let diff = async |n: usize, path: &str| lab.get(&ben, &at(&format!("/revisions/{}/diff?path={}", revs[n], coded(path)))).await;
    let d = diff(1, "src/main.rs").await;
    assert_eq!((d["added"].clone(), d["removed"].clone()), (json!(1), json!(1)));
    assert_eq!(d["text"], "@@ -7,7 +7,7 @@\n line 7\n line 8\n line 9\n-line 10\n+line ten\n line 11\n line 12\n line 13\n");
    assert_eq!(diff(1, "old.txt").await["text"], "@@ -1 +0,0 @@\n-going away\n");
    assert_eq!(diff(3, "readme.md").await["text"], "@@ -0,0 +1 @@\n+# Game\n");
    let d = diff(0, "docs/here.txt").await;
    assert_eq!((d["from"].as_str(), d["text"].as_str(), d["binary"].clone()), (Some("moved.txt"), Some(""), json!(false)));
    assert_eq!((diff(2, "assets/big.bin").await["binary"].clone(), diff(2, "assets/logo.png").await["binary"].clone()), (json!(true), json!(true)));
    assert_eq!(diff(2, "assets/log.txt").await["added"], 20_000);
    for nothing in ["readme.md", "src", "nothing"] {
        assert_eq!(lab.refused(&ada, &at(&format!("/revisions/{}/diff?path={nothing}", revs[1]))).await, (404, "no_file".into()), "{nothing}");
    }

    // --- what is not there
    let none = "12".repeat(32);
    for route in ["", "/tree", "/file?path=a", "/raw?path=a", "/history", "/people"] {
        assert_eq!(lab.refused(&ada, &format!("/api/lore/repos/{}{route}", "12".repeat(16))).await, (404, "no_repo".into()), "{route}");
        if !route.is_empty() {
            let sep = if route.contains('?') { '&' } else { '?' };
            assert_eq!(lab.refused(&ada, &at(&format!("{route}{sep}rev={none}"))).await, (404, "no_revision".into()), "{route}");
            assert_eq!(lab.refused(&ada, &at(&format!("{route}{sep}branch={}", &none[..32]))).await, (404, "no_branch".into()), "{route}");
        }
    }
    assert_eq!(lab.refused(&ada, &at(&format!("/revisions/{none}"))).await, (404, "no_revision".into()));

    // --- a repository without a revision
    let bare = |rest: &str| format!("/api/lore/repos/{}{rest}", bare["id"].as_str().unwrap());
    let one = lab.get(&ada, &bare("")).await;
    println!("{one:#}");
    assert_eq!((one["latest"].is_null(), column(&one["branches"], "name")), (true, vec!["main"]));
    assert_eq!(lab.get(&ada, &bare("/tree")).await, json!({ "rev": "", "path": "", "entries": [], "more": false }));
    assert_eq!(lab.get(&ada, &bare("/history")).await, json!({ "revisions": [], "next": null }));
    assert_eq!(lab.get(&ada, &bare("/people")).await, json!({ "people": [], "counted": 0, "all": true }));
    for route in ["/tree?path=a", "/file?path=a", "/raw?path=a", "/history?path=a"] {
        assert_eq!(lab.refused(&ada, &bare(route)).await, (404, "no_file".into()), "{route}");
    }

    // --- a merge, seen from both branches
    lab.lore("ada", "game", &["branch", "switch", "main"]);
    put(&a, "readme.md", b"# Game\n\nChanged on main.\n");
    lab.push("ada", "game", "On main meanwhile");
    lab.lore("ada", "game", &["branch", "merge", "feature", "--message", "Merged"]);
    lab.lore("ada", "game", &["push"]);
    let history = lab.get(&ada, &at("/history")).await;
    println!("{history:#}");
    assert_eq!(column(&history["revisions"], "message")[..3], ["Merged", "On main meanwhile", "Moved"]);
    let merge = lab.get(&ada, &at(&format!("/revisions/{}", history["revisions"][0]["rev"].as_str().unwrap()))).await;
    println!("{merge:#}");
    assert_eq!((merge["merge"].clone(), merge["parents"].as_array().unwrap().len()), (json!(true), 2));
    assert_eq!(changes(&merge), owned(&[("modify", "src/main.rs", "")]));
    assert_eq!(of("path=src/main.rs").await, ["Merged", "Ten, and one less", "First"]);

    // --- many revisions: pages that fit together
    for n in 0..(PAGE + 8) {
        put(&a, "count.txt", format!("{n}\n").as_bytes());
        lab.lore("ada", "game", &["stage", "count.txt"]);
        lab.lore("ada", "game", &["commit", &format!("n{n}")]);
    }
    lab.lore("ada", "game", &["push"]);
    for (rest, page) in [("", PAGE), ("&path=count.txt", PATH_PAGE)] {
        let (mut seen, mut before) = (Vec::new(), String::new());
        loop {
            let h = lab.get(&ada, &at(&format!("/history?{before}{rest}"))).await;
            let found = column(&h["revisions"], "message");
            seen.extend(found.iter().map(|m| m.to_string()));
            let Some(next) = h["next"].as_str() else { break };
            assert_eq!(found.len(), page);
            before = format!("before={next}");
        }
        let counted: Vec<String> = (0..PAGE + 8).rev().map(|n| format!("n{n}")).collect();
        assert_eq!(seen[..PAGE + 8], counted);
        assert_eq!(seen.len(), PAGE + 8 + if rest.is_empty() { 6 } else { 0 });
    }

    assert_eq!(of("path=src/main.rs").await, ["Merged", "Ten, and one less", "First"], "from a later revision too");

    // --- the first revision of a branch that is gone, read anew
    let on_branch = branched["revisions"][0]["rev"].as_str().unwrap();
    lab.lore("ada", "game", &["branch", "archive", "feature"]);
    lab.s.state.lore.0.browse.forget();
    let one = lab.get(&ada, &at(&format!("/revisions/{on_branch}"))).await;
    assert_eq!(changes(&one), owned(&[("modify", "src/main.rs", "")]));

    // --- a folder in a file's place, and a file in a folder's
    put(&a, "one", b"a file\n");
    put(&a, "two/in", b"in a folder\n");
    lab.push("ada", "game", "Places");
    std::fs::remove_file(a.join("one")).unwrap();
    std::fs::remove_dir_all(a.join("two")).unwrap();
    lab.lore("ada", "game", &["stage", "--scan", "."]);
    put(&a, "one/in", b"in a folder\n");
    put(&a, "two", b"a file\n");
    lab.push("ada", "game", "Replaced");
    let rev = lab.get(&ada, &at("/history")).await["revisions"][0]["rev"].as_str().unwrap().to_string();
    for (path, text) in [("one", "@@ -1 +0,0 @@\n-a file\n"), ("two", "@@ -0,0 +1 @@\n+a file\n")] {
        assert_eq!(lab.get(&ada, &at(&format!("/revisions/{rev}/diff?path={path}"))).await["text"], text);
    }

    // --- a folder moved, a file that may be run now, a folder too full to show, another repository linked in
    let newest = async || {
        let rev = lab.get(&ada, &at("/history")).await["revisions"][0]["rev"].as_str().unwrap().to_string();
        lab.get(&ada, &at(&format!("/revisions/{rev}"))).await
    };
    std::fs::rename(a.join("src/deep"), a.join("src/deeper")).unwrap();
    lab.lore("ada", "game", &["stage", "move", "src/deep", "src/deeper"]);
    lab.push("ada", "game", "Folder moved");
    println!("{:#}", newest().await);
    assert!(changes(&newest().await).contains(&("move".into(), "src/deeper/er/mod.rs".into(), "src/deep/er/mod.rs".into())));
    Command::new("chmod").args(["755"]).arg(a.join("readme.md")).status().unwrap();
    lab.push("ada", "game", "May be run");
    println!("{:#}", newest().await);
    assert_eq!(changes(&newest().await), owned(&[("modify", "readme.md", "")]));
    for n in 0..MAX_ENTRIES + 100 {
        put(&a, &format!("full/{n:05}"), format!("{n}").as_bytes());
    }
    put(&a, "full/zzz/a", b"a folder comes first");
    lab.push("ada", "game", "Full");
    let full = lab.get(&ada, &at("/tree?path=full")).await;
    assert_eq!((full["entries"].as_array().unwrap().len(), full["more"].clone(), full["entries"][0]["name"].clone()), (MAX_ENTRIES, json!(true), json!("zzz")));
    assert_eq!(newest().await["more"], true);
    let past = format!("full/{:05}", MAX_ENTRIES + 99);
    assert_eq!(file(&past).await["last"]["message"], "Full");
    let d = lab.get(&ada, &at(&format!("/revisions/{}/diff?path={past}", newest().await["rev"].as_str().unwrap()))).await;
    assert_eq!(d["added"], 1);

    put(&lab.dir("ada", "bare"), "lib/linked.txt", b"from the other repository\n");
    lab.push("ada", "bare", "In the other");
    lab.lore("ada", "game", &["link", "add", "vendor", &format!("{}/bare", lab.url), "lib"]);
    lab.lore("ada", "game", &["commit", "Linked"]);
    lab.lore("ada", "game", &["push"]);
    println!("{:#}", newest().await);
    let top = lab.get(&ada, &at("/tree")).await;
    assert_eq!(entry(&top, "vendor")["kind"], "link");
    println!("{:#}", entry(&top, "vendor"));
    let vendor = lab.get(&ada, &at("/tree?path=vendor")).await;
    println!("{vendor:#}");
    assert_eq!(column(&vendor["entries"], "name"), ["linked.txt"]);
    assert_eq!(file("vendor/linked.txt").await["text"], "from the other repository\n");
    assert_eq!(of("path=vendor/linked.txt").await, ["In the other"]);
    println!("vendor: {:?}", of("path=vendor").await);

    // --- a deleted person keeps their name; a stranger has none
    lab.s.sql("UPDATE people SET deleted_at = 1 WHERE handle = 'ben'", &[]);
    let one = lab.get(&ada, &at(&format!("/revisions/{}", revs[0]))).await;
    assert_eq!(one["by"], json!({ "handle": "ben", "name": "Ben B" }));
    lab.s.sql("UPDATE people SET handle = 'gone' WHERE handle = 'ben'", &[]);
    let one = lab.get(&ada, &at(&format!("/revisions/{}", revs[0]))).await;
    assert_eq!(one["by"], json!({ "handle": "ben", "name": null }));

    // --- erased on purpose
    lab.lore("ada", "game", &["file", "obliterate", "--path", "assets/logo.png"]);
    let logo = lab.get(&ada, &at("/file?path=assets/logo.png")).await;
    assert_eq!((logo["kind"].as_str(), logo["size"].as_u64()), (Some("binary"), Some(png.len() as u64)));
    assert_eq!(lab.refused(&ada, &at("/raw?path=assets/logo.png&download=1")).await, (410, "erased".into()));

    // --- the connection is made anew after a restart, and there is none without a server
    let boss = lab.s.browser("per_boss");
    lab.s.ask(&boss, "POST", "/api/lore/restart", "").await;
    lab.running().await;
    assert_eq!(lab.get(&ada, "/api/lore/repos").await["repos"].as_array().unwrap().len(), 2);
    lab.s.ask(&boss, "POST", "/api/lore/stop", "").await;
    assert_eq!(lab.refused(&ada, "/api/lore/repos").await, (503, "lore_off".into()));
    lab.s.ask(&boss, "POST", "/api/lore/remove", r#"{"deleteData":true}"#).await;
    lab.s.state.shutdown.cancel();
}

/// With HTTPS: Epic's server shows the certificate we gave it, a new one after it changed, and is not believed with another.
/// Ports 41482 and 41439.
///
/// `MANGO_LORE_BIN=/path/lore cargo test -- --ignored real_lore_over_https --nocapture`
#[tokio::test(flavor = "multi_thread")]
#[ignore]
async fn real_lore_over_https() {
    let root = tempfile::tempdir().unwrap();
    let make = || rcgen::generate_simple_self_signed(vec!["localhost".to_string()]).unwrap();
    let (first, second, own) = (make(), make(), make());
    let folder = root.path().to_path_buf();
    let path = |name: &str| folder.join(name);
    let install = |c: &rcgen::CertifiedKey<rcgen::KeyPair>, to: &str| {
        std::fs::write(path(&format!("{to}.key")), c.signing_key.serialize_pem()).unwrap();
        std::fs::write(path(&format!("{to}.pem")), c.cert.pem()).unwrap();
    };
    install(&first, "cert");
    install(&own, "own");
    // For everyone but us: this server looks itself up at its public address, and Lore fetches the keys there.
    let system = std::fs::read_to_string("/etc/ssl/certs/ca-certificates.crt").unwrap();
    std::fs::write(path("roots.pem"), format!("{system}\n{}\n{}", first.cert.pem(), second.cert.pem())).unwrap();
    std::env::set_var("SSL_CERT_FILE", path("roots.pem"));

    let mut s = Server::at("https://localhost:41482");
    let source = crate::tls::Source::Files { cert: path("cert.pem"), key: path("cert.key") };
    let (tls, certs) = crate::tls::start(&source, &s.state.config.data_dir).unwrap();
    s.state.certs = certs;
    s.router = crate::http::router(s.state.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:41482").await.unwrap();
    tokio::spawn(crate::http::serve(listener, Some(tls), s.state.clone(), s.router.clone()));
    let lab = Lab { s, root, bin: lore_bin(), url: "lores://localhost:41439".into() };
    lab.install(41439).await;
    let ada = lab.s.browser(&lab.s.person("ada", "Ada A", "member"));
    let empty = json!({ "repos": [], "recent": [] });
    assert_eq!(lab.get(&ada, "/api/lore/repos").await, empty);

    // Renewed: it is looked for once a minute, and Lore is started again with it.
    install(&second, "cert");
    let was = lab.s.state.lore.status().started_at;
    for _ in 0..450 {
        let now = lab.s.state.lore.status();
        if now.started_at.is_some() && now.started_at != was {
            break;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    assert_eq!(lab.s.state.certs.current().unwrap().generation, 2);
    assert_eq!(lab.get(&ada, "/api/lore/repos").await, empty);

    // The owner's own certificate, which nobody vouches for.
    let boss = lab.s.browser("per_boss");
    let local = crate::lore::dir(&lab.s.state).join("config/local.toml");
    let files = format!("cert_file = {:?}\npkey_file = {:?}\n", path("own.pem"), path("own.key"));
    std::fs::write(&local, format!("[server.quic.certificate]\n{files}[server.grpc.certificate]\n{files}")).unwrap();
    lab.s.ask(&boss, "POST", "/api/lore/restart", "").await;
    lab.running().await;
    assert_eq!(lab.refused(&ada, "/api/lore/repos").await, (503, "lore_certificate".into()));
    std::fs::write(&local, "").unwrap();
    lab.s.ask(&boss, "POST", "/api/lore/restart", "").await;
    lab.running().await;
    assert_eq!(lab.get(&ada, "/api/lore/repos").await, empty);
    lab.s.ask(&boss, "POST", "/api/lore/stop", "").await;
    lab.s.state.shutdown.cancel();
}
