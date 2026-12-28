use super::*;

#[test]
fn addresses() {
    for (typed, url) in [
        ("mango.example.com", "https://mango.example.com"),
        (" https://Mango.example.com/dashboard?x=1 ", "https://mango.example.com"),
        ("https://mango.example.com:8443/", "https://mango.example.com:8443"),
        ("http://localhost:7420", "http://localhost:7420"),
        ("http://127.0.0.1:7420", "http://127.0.0.1:7420"),
    ] {
        assert_eq!(clean_url(typed).as_deref(), Ok(url), "{typed}");
    }
    for bad in ["", "http://mango.example.com", "http://127.0.0.1.example.com", "ftp://x", "https://", "https://me:pw@x.com", "a b", "file:///etc/passwd"] {
        assert!(clean_url(bad).is_err(), "{bad}");
    }
}

#[test]
fn only_the_servers_own_page_is_opened() {
    let own = "https://m.example.com";
    assert!(valid_page("https://m.example.com/device?code=AB", own));
    for bad in ["https://evil.example.com/device", "http://m.example.com/device", "javascript:alert(1)", "https://m.example.com.evil.com/", ""] {
        assert!(!valid_page(bad, own), "{bad}");
    }
}

#[test]
fn another_servers_sign_in_is_not_passed_on() {
    let good = "https://good.example";
    assert!(same_server(good, "https://good.example/").is_ok());
    assert!(valid_page("https://good.example/device?code=AB", good), "the page alone does not tell");
    assert!(same_server("https://evil.example", good).unwrap_err().contains(good));
    for bad in ["https://good.example:8443", "http://good.example", "", "javascript:alert(1)"] {
        assert!(same_server(good, bad).is_err(), "{bad}");
    }
}

#[test]
fn device_ids_in_a_path() {
    assert_eq!(device_path("dev_12ab").as_deref(), Some("/api/devices/dev_12ab"));
    assert!(device_path("../people/x").is_none() && device_path("").is_none());
}

/// A server that gives one answer per connection and hands back what it was sent.
fn serve(answers: Vec<&'static str>) -> (String, std::thread::JoinHandle<Vec<String>>) {
    use std::io::{Read, Write};
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", l.local_addr().unwrap());
    let t = std::thread::spawn(move || {
        answers
            .into_iter()
            .map(|a| {
                let (mut s, _) = l.accept().unwrap();
                let mut buf = [0u8; 8192];
                let n = s.read(&mut buf).unwrap();
                let (head, body) = a.split_once('|').unwrap();
                write!(s, "HTTP/1.1 {head}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len()).unwrap();
                String::from_utf8_lossy(&buf[..n]).into_owned()
            })
            .collect()
    });
    (url, t)
}

#[tokio::test]
async fn answers_and_what_they_mean() {
    let (url, t) = serve(vec![
        r#"200 OK|{"a":1}"#,
        r#"401 Unauthorized|{"error":{"code":"unauthorized","message":"no"}}"#,
        r#"409 Conflict|{"error":{"code":"conflict","message":"Changed."},"current":{"rev":7}}"#,
        "502 Bad Gateway|<html>nginx</html>",
        "200 OK|<html>hello</html>",
        "302 Found\r\nlocation: http://127.0.0.1:1/steal|",
    ]);
    let http = Http::new(&url, Some("mgs_secret".into())).unwrap();
    assert_eq!(http.ask(Method::GET, "/api/x", None).await.unwrap()["a"], 1);
    assert!(matches!(http.ask(Method::GET, "/", None).await, Err(Fail::SignedOut)));
    match http.ask(Method::PUT, "/", Some(json!({}))).await {
        Err(Fail::Refused { status, message, body }) => {
            assert_eq!((status.as_u16(), message.as_str()), (409, "Changed."));
            assert_eq!(body["current"]["rev"], 7);
        }
        other => panic!("{other:?}"),
    }
    for what in ["proxy page", "another site", "redirect, not followed"] {
        let e = http.ask(Method::GET, "/", None).await.unwrap_err();
        assert!(matches!(&e, Fail::Offline(m) if !m.contains("mgs_secret")), "{what}: {e:?}");
    }
    let sent = t.join().unwrap();
    assert!(sent[0].to_lowercase().contains("authorization: bearer mgs_secret"));
    let gone = Http::new(&url, None).unwrap().ask(Method::GET, "/", None).await;
    assert!(matches!(gone, Err(Fail::Offline(_))));
}

#[test]
fn asset_ids_in_a_path() {
    use super::assets::file_path;
    assert_eq!(file_path("ast_1", "ver-2").as_deref(), Some("/api/assets/files/ast_1/ver-2"));
    for (entry, version) in [("../people", "x"), ("a", ""), ("a/b", "c"), ("a", "b?c=1"), ("a", "%2e%2e")] {
        assert!(file_path(entry, version).is_none(), "{entry} {version}");
    }
}

#[tokio::test]
async fn assets_go_to_the_disk_whole_or_not_at_all() {
    use super::assets::save;
    let dir = std::env::temp_dir().join(format!("mango-cloud-assets-{}", uuid::Uuid::new_v4()));
    let (url, t) = serve(vec![
        r#"200 OK|{"url":"http://127.0.0.1:1/api/assets","token":"mga_x"}"#,
        r#"200 OK|{"url":"http://assets.example.com","token":"mga_x"}"#,
        "200 OK|first",
        "200 OK|second",
        "302 Found\r\nlocation: http://127.0.0.1:1/steal|",
        r#"404 Not Found|{"error":{"code":"no_entry","message":"It was deleted."}}"#,
        r#"401 Unauthorized|{"error":{"code":"unauthorized","message":"no"}}"#,
        "200 OK|never kept",
    ]);
    let http = Http::new(&url, Some("mgs_secret".into())).unwrap();
    assert_eq!(http.access("/api/assets/token").await.unwrap()["token"], "mga_x");
    assert!(http.access("/api/assets/token").await.is_err(), "a token for plain http elsewhere is not taken");

    let jobs = crate::assets::Jobs::default();
    let job = jobs.begin("j", |_| {});
    let to = dir.join("Props/Crates");
    let get = |name: &'static str, replace: bool| save(&http, &job, "/api/assets/files/e/v", to.to_str().unwrap().into(), name.into(), replace);
    let kept = || std::fs::read_to_string(to.join("a.png")).unwrap();
    assert_eq!(get("a.png", false).await, Ok(true));
    assert_eq!(kept(), "first");
    assert_eq!(get("a.png", false).await, Ok(false), "taken: the server is not even asked");
    assert_eq!(get("a.png", true).await, Ok(true));
    assert_eq!(kept(), "second");
    assert!(get("a.png", true).await.is_err(), "a redirect is not followed");
    assert_eq!(get("a.png", true).await.unwrap_err(), "It was deleted.");
    assert!(get("a.png", true).await.unwrap_err().contains("Connect it again"));
    jobs.cancel("j");
    assert_eq!(get("b.png", false).await.unwrap_err(), "Cancelled.");
    assert_eq!(kept(), "second");
    assert_eq!(std::fs::read_dir(&to).unwrap().count(), 1, "nothing half done is left");
    // The last answer was never asked for: end the server's wait.
    let _ = Http::new(&url, None).unwrap().ask(Method::GET, "/", None).await;
    let sent = t.join().unwrap();
    assert!(sent[2].starts_with("GET /api/assets/files/e/v ") && sent[2].to_lowercase().contains("authorization: bearer mgs_secret"));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[tokio::test]
async fn windows_share_one_asset_token() {
    use super::assets::{AssetAccess, Who};
    let saved = |device: &str| Saved {
        url: "https://m.example.com".into(),
        me: Me { id: "per_1".into(), handle: "maria".into(), name: "Maria".into(), role: "member".into() },
        device_id: device.into(),
        public_key: String::new(),
        sync: Value::Null,
    };
    let (access, made) = (AssetAccess::default(), std::sync::atomic::AtomicU32::new(0));
    let get = |device: &str, refused: Option<&'static str>| {
        let (who, access, made) = (Who::from(&saved(device)), &access, &made);
        async move {
            let ask = async {
                let n = made.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
                tokio::time::sleep(Duration::from_millis(20)).await;
                Ok::<_, String>(json!({ "url": "https://m.example.com/api/assets", "token": format!("mga_{n}") }))
            };
            access.get(who, refused, ask).await.unwrap()["token"].as_str().unwrap().to_string()
        }
    };
    let (a, b) = tokio::join!(get("d1", None), get("d1", None));
    assert_eq!((a.as_str(), b.as_str()), ("mga_1", "mga_1"), "both have the first one's");
    let (a, b) = tokio::join!(get("d1", Some("mga_1")), get("d1", Some("mga_1")));
    assert_eq!((a.as_str(), b.as_str()), ("mga_2", "mga_2"), "refused in both, made anew once");
    assert_eq!(get("d1", Some("mga_1")).await, "mga_2", "an old one says nothing of this one");
    assert_eq!(get("d2", None).await, "mga_3", "another sign-in has its own");
    access.forget().await;
    assert_eq!(get("d2", None).await, "mga_4");
    // A failure keeps nothing, not even what was refused.
    let failed = access.get(Who::from(&saved("d2")), Some("mga_4"), async { Err::<Value, _>("offline") }).await;
    assert_eq!(failed, Err("offline"));
    assert_eq!(get("d2", None).await, "mga_5");
}

/// Ends the server however the test ends.
struct Running(std::process::Child, PathBuf);
impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
        let _ = std::fs::remove_dir_all(&self.1);
    }
}

/// This side against the real program on this computer, without the keychain and without any machine:
/// `(cd ../server && cargo build)`, then `MANGO_CLOUD=$PWD/../server/target/debug/mango-cloud cargo test real_server -- --ignored`.
#[tokio::test]
#[ignore = "needs MANGO_CLOUD, the mango-cloud program"]
async fn real_server() {
    let bin = std::env::var("MANGO_CLOUD").expect("MANGO_CLOUD names the program");
    let dir = std::env::temp_dir().join(format!("mango-desktop-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    let url = format!("http://127.0.0.1:{port}");
    let command = |args: &[&str]| {
        let mut c = std::process::Command::new(&bin);
        crate::bin::hide_console(&mut c);
        c.env("HOME", &dir).args(args).arg("--data-dir").arg(&dir);
        c
    };
    let listen = format!("127.0.0.1:{port}");
    let child = command(&["serve", "--no-update-check", "--public-url", &url, "--listen", &listen])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .unwrap();
    let _running = Running(child, dir.clone());
    let http = Http::new(&url, None).unwrap();
    let mut about = http.ask(Method::GET, "/api/state", None).await;
    for _ in 0..100 {
        if about.is_ok() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
        about = http.ask(Method::GET, "/api/state", None).await;
    }
    let about = about.unwrap();
    assert_eq!((field::<bool>(&about, "needsSetup"), field::<String>(&about, "publicUrl")), (Some(true), Some(url.clone())));

    // What the person does in the browser.
    let said = String::from_utf8(command(&["setup-code"]).output().unwrap().stdout).unwrap();
    let code = said.split_whitespace().find(|w| w.len() >= 9 && w.contains('-') && w.chars().all(|c| c == '-' || c.is_ascii_uppercase() || c.is_ascii_digit())).unwrap();
    let browser = |path: String, cookie: String, body: Value| {
        let req = http.client.post(format!("{url}{path}")).header("Origin", &url).header("Cookie", cookie).header("Content-Type", "application/json").body(body.to_string());
        async move {
            let r = req.send().await.unwrap();
            assert!(r.status().is_success(), "{path}: {}", r.status());
            r.headers().get_all("set-cookie").iter().filter_map(|c| c.to_str().ok()?.split(';').next().map(str::to_string)).collect::<Vec<_>>().join("; ")
        }
    };
    let cookie = browser("/api/setup".into(), String::new(), json!({ "code": code, "handle": "maria", "name": "Maria", "password": "long enough words" })).await;

    let seed = mango_envs::token::new_seed().unwrap();
    let line = mango_envs::token::public_line(&seed, "").unwrap();
    let started = http.ask(Method::POST, "/api/device/start", Some(json!({ "name": device_name(), "kind": "desktop", "publicKey": line }))).await.unwrap();
    let text = |k: &str| field::<String>(&started, k).unwrap();
    assert!(valid_page(&text("verificationUrl"), &url), "{started}");
    let poll = || http.ask(Method::POST, "/api/device/poll", Some(json!({ "deviceCode": text("deviceCode") })));
    assert_eq!(poll().await.unwrap()["status"], "pending");
    browser(format!("/api/device/requests/{}", text("userCode")), cookie, json!({ "allow": true })).await;
    tokio::time::sleep(Duration::from_secs(field::<u64>(&started, "interval").unwrap())).await;
    let ok = poll().await.unwrap();
    assert_eq!(ok["status"], "ok", "{ok}");
    assert_eq!(field::<Me>(&ok, "me").unwrap().handle, "maria");
    let device = device_path(&field::<String>(&ok, "deviceId").unwrap()).expect("an id this side takes");
    let me = Http::new(&url, field(&ok, "token")).unwrap();

    // The list: written, refused on an old base, deleted. The address is a documentation one: nothing answers there.
    assert!(me.ask(Method::GET, "/api/server", None).await.unwrap().get("lore").is_some());
    let data: envs::Data = serde_json::from_value(json!({ "name": "forge", "ssh": "root@192.0.2.1", "port": 2222, "kind": "incus" })).unwrap();
    let put = |base: i64, data: Option<envs::Data>| {
        let me = me.clone();
        async move { serde_json::to_value(envs::put(&me, "h-forge", base, data.as_ref()).await.unwrap()).unwrap() }
    };
    let first = put(0, Some(data.clone())).await;
    let list = me.ask(Method::GET, "/api/sync/envs?since=0", None).await.unwrap();
    let entry = &list["envs"][0];
    assert_eq!((entry["id"].as_str(), entry["data"]["ssh"].as_str(), entry["data"]["port"].as_i64()), (Some("h-forge"), Some("root@192.0.2.1"), Some(2222)), "{list} {first}");
    let stale = put(0, Some(data)).await;
    assert!(stale.to_string().contains("192.0.2.1"), "the newest comes back: {stale}");
    put(entry["rev"].as_i64().unwrap(), None).await;
    let after = me.ask(Method::GET, &format!("/api/sync/envs?since={}", entry["rev"]), None).await.unwrap();
    assert!(after["envs"][0]["data"].is_null() && after["envs"][0]["id"] == "h-forge", "{after}");

    // The Planner's space answers with that token.
    let p = me.ask(Method::POST, "/api/planner/token", None).await.unwrap();
    let (space, token) = (field::<String>(&p, "url").unwrap(), field::<String>(&p, "token").unwrap());
    assert!(safe(&Url::parse(&space).unwrap()));
    let hello = Http::new(&space, Some(token)).unwrap().ask(Method::GET, "/v1/hello", None).await.unwrap();
    assert_eq!(hello["me"]["name"], "Maria", "{hello}");

    // Signed out: the token ends.
    me.ask(Method::DELETE, &device, None).await.unwrap();
    assert!(matches!(me.ask(Method::GET, "/api/server", None).await, Err(Fail::SignedOut)));
}
