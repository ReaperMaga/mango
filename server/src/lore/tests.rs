use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};

use axum::http::StatusCode;

use super::*;
use crate::testing::{As, Server};

#[test]
fn settings_are_toml_whatever_the_paths() {
    let dir = tempfile::tempdir().unwrap();
    let mut state = AppState::for_tests(dir.path());
    let text = supervisor::settings(&state, 41437, Path::new("/a \"b\"\\c"), None);
    assert!(text.contains(r#"path = "/a \"b\"\\c/store""#), "{text}");
    assert!(text.contains("host = \"127.0.0.1\"") && !text.contains("certificate"));
    assert!(text.contains(r#"jwt_issuer = "http://localhost:8480/oidc""#) && text.contains(r#"jwt_audience = ["https://localhost"]"#));

    let mut config = (*state.config).clone();
    config.public_url = "https://mango.example.com".into();
    state.config = Arc::new(config);
    let cert = crate::tls::CertFiles { cert: "/d/cert.pem".into(), key: "/d/key.pem".into(), generation: 1 };
    let text = supervisor::settings(&state, 41337, Path::new("/d"), Some(&cert));
    assert_eq!(text.matches("cert_file = \"/d/cert.pem\"\npkey_file = \"/d/key.pem\"").count(), 2);
    assert!(text.contains("host = \"0.0.0.0\"") && text.contains("[server.grpc.certificate]"));
    assert_eq!(url(&state, 41337), "lores://mango.example.com:41337");
}

#[tokio::test]
async fn admins_run_it_and_everyone_sees_it() {
    let s = Server::new();
    let ada = s.browser(&s.person("ada", "Ada", "admin"));
    let ben = s.browser(&s.person("ben", "Ben", "member"));
    start(&s.state);
    let (status, seen) = s.ask(&ben, "GET", "/api/lore", "").await;
    assert_eq!((status, seen["state"].as_str(), seen["url"].is_null()), (StatusCode::OK, Some("absent"), true));
    for path in ["install", "update", "start", "stop", "restart", "remove"] {
        assert_eq!(s.ask(&ben, "POST", &format!("/api/lore/{path}"), "{}").await.0, StatusCode::FORBIDDEN, "{path}");
    }
    assert_eq!(s.ask(&ben, "GET", "/api/lore/log", "").await.0, StatusCode::FORBIDDEN);
    assert_eq!(s.ask(&ada, "POST", "/api/lore/start", "").await.0, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(s.ask(&ada, "PUT", "/api/lore/settings", r#"{"port":443}"#).await.0, StatusCode::BAD_REQUEST);
    assert_eq!(s.ask(&ada, "PUT", "/api/lore/settings", r#"{"port":41999}"#).await.1["port"], 41999);
    s.state.shutdown.cancel();
}

/// A program that is not Lore, under the name and in the folder ours has.
fn pretend(dir: &Path) -> PathBuf {
    let bin = dir.join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    let to = bin.join("loreserver-9.9.9");
    std::fs::copy("/bin/bash", &to).unwrap();
    std::fs::set_permissions(&to, std::fs::Permissions::from_mode(0o700)).unwrap();
    to
}

fn alive(pid: u32) -> bool {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).unwrap_or_default();
    !stat.is_empty() && !stat.contains(") Z ")
}

#[tokio::test]
async fn a_leftover_is_known_by_what_it_runs() {
    let (ours, theirs) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    // It waits for a line that never comes.
    let run = |p: PathBuf| loop {
        match Command::new(&p).args(["-c", "read line"]).stdin(Stdio::piped()).spawn() {
            // Another test forked while the copy was being written.
            Err(e) if e.kind() == std::io::ErrorKind::ExecutableFileBusy => std::thread::sleep(Duration::from_millis(20)),
            other => break other.unwrap(),
        }
    };
    // Another data folder's server and an unrelated program are nobody's leftovers.
    let mut leftover = run(pretend(ours.path()));
    let kept_open = leftover.stdin.take();
    let mut other = run(pretend(theirs.path()));
    let mut unrelated = Command::new("/bin/sleep").arg("300").spawn().unwrap();
    // An update has replaced its file meanwhile.
    std::fs::remove_file(ours.path().join("bin/loreserver-9.9.9")).unwrap();
    assert!(alive(leftover.id()) && alive(other.id()));
    let reaper = std::thread::spawn(move || leftover.wait().unwrap());
    child::end_leftovers(&ours.path().join("bin"), &child::Log::default()).await.unwrap();
    use std::os::unix::process::ExitStatusExt;
    assert_eq!(reaper.join().unwrap().signal(), Some(15));
    drop(kept_open);
    assert!(alive(other.id()) && alive(unrelated.id()));
    for p in [&mut other, &mut unrelated] {
        p.kill().unwrap();
        p.wait().unwrap();
    }
}

#[tokio::test]
async fn output_is_kept_and_a_child_ends_when_asked() {
    let log = child::Log::default();
    let mut command = Command::new("/bin/sh");
    command.args(["-c", "echo out; echo ERROR why >&2; exec sleep 300"]);
    let child = child::spawn(command, &log).await.unwrap();
    for _ in 0..100 {
        if log.lines().len() == 2 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(log.last_error().as_deref(), Some("ERROR why"));
    assert!(!child.stop(Duration::from_secs(5)).await.success());
    for i in 0..600 {
        log.add(i.to_string());
    }
    assert_eq!((log.lines().len(), log.lines().last().map(String::as_str)), (500, Some("599")));
    assert!(child::spawn(Command::new("/nowhere/loreserver"), &log).await.is_err());
}

/// The real thing: Epic's CLI against Epic's server, both signing people in here. Downloads the pinned server from GitHub.
/// `MANGO_LORE_BIN` names a `lore` of the pinned version. Uses ports 41480 and 41437, and a folder of its own.
///
/// `MANGO_LORE_BIN=/path/lore cargo test -- --ignored real_lore --nocapture`
#[tokio::test(flavor = "multi_thread")]
#[ignore]
async fn real_lore() {
    let lore_bin = std::env::var("MANGO_LORE_BIN").expect("MANGO_LORE_BIN names a lore binary");
    std::env::set_var("MANGO_TEST_ACCESS_SECONDS", "8");
    let s = Server::at("http://localhost:41480");
    let listener = tokio::net::TcpListener::bind("127.0.0.1:41480").await.unwrap();
    tokio::spawn(crate::http::serve(listener, None, s.state.clone(), s.router.clone()));
    start(&s.state);
    let ada = s.browser(&s.person("ada", "Ada A", "admin"));
    let maria = s.browser(&s.person("maria", "Maria B", "member"));

    assert_eq!(s.ask(&ada, "PUT", "/api/lore/settings", r#"{"port":41437}"#).await.0, StatusCode::OK);
    assert_eq!(s.ask(&ada, "POST", "/api/lore/install", "").await.1["state"], "installing");
    assert_eq!(s.ask(&ada, "POST", "/api/lore/stop", "").await.0, StatusCode::CONFLICT);
    let running = |s: &Server| s.state.lore.status().state == LoreState::Running;
    let wait = |what: &'static str| {
        let s = &s;
        async move {
            for _ in 0..600 {
                if running(s) {
                    return;
                }
                assert_ne!(s.state.lore.status().state, LoreState::Failed, "{what}: {:?}", s.state.lore.status());
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
            panic!("{what}: {:?}\n{}", s.state.lore.status(), s.state.lore.0.log.lines().join("\n"));
        }
    };
    wait("install").await;
    let (_, status) = s.ask(&maria, "GET", "/api/lore", "").await;
    println!("{status}");
    assert_eq!(status["url"], "lore://localhost:41437");

    let scratch = tempfile::tempdir().unwrap();
    let root = scratch.path().to_path_buf();
    // One command of a computer: each has its own HOME and token store.
    let run = |computer: &str, at: &str, args: &[&str]| {
        let (home, cwd) = (root.join(computer), root.join(at));
        std::fs::create_dir_all(home.join("auth")).unwrap();
        std::fs::create_dir_all(&cwd).unwrap();
        let mut c = Command::new("timeout");
        c.arg("60").arg(&lore_bin).args(args).current_dir(cwd).env_clear().env("HOME", &home).env("PATH", "/usr/bin:/bin");
        c.env("LORE_AUTH_PATH", home.join("auth")).env("LORE_AUTH_STORE", "fallback").stdin(Stdio::null());
        let out = c.output().unwrap();
        let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
        println!("--- {computer}: lore {}\n{text}", args.join(" "));
        (out.status.success(), text)
    };
    const URL: &str = "lore://localhost:41437";
    let login = |computer: &'static str, who: &As| {
        let (s, who, home, lore_bin) = (&s, who.clone(), root.join(computer), lore_bin.clone());
        async move {
            std::fs::create_dir_all(home.join("auth")).unwrap();
            let mut c = tokio::process::Command::new(lore_bin);
            c.args(["auth", "login", "--no-browser", URL]).env_clear().env("HOME", &home).env("PATH", "/usr/bin:/bin");
            c.env("LORE_AUTH_PATH", home.join("auth")).env("LORE_AUTH_STORE", "fallback");
            let child = c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
            let code = loop {
                let newest = "SELECT user_code FROM device_requests WHERE status = 'pending'";
                let code: Option<String> = s.state.db.blocking(|c| c.query_row(newest, [], |r| r.get(0)).optional().map_err(|e| e.to_string())).unwrap();
                match code {
                    Some(code) => break code,
                    None => tokio::time::sleep(Duration::from_millis(50)).await,
                }
            };
            assert_eq!(s.ask(&who, "POST", &format!("/api/device/requests/{code}"), r#"{"allow":true}"#).await.0, StatusCode::OK);
            let out = tokio::time::timeout(Duration::from_secs(30), child.wait_with_output()).await.unwrap().unwrap();
            assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        }
    };

    // The same person on two computers.
    login("laptop", &maria).await;
    login("desktop", &maria).await;
    assert_eq!(s.ask(&maria, "GET", "/api/devices", "").await.1.as_array().unwrap().len(), 2);

    let url = format!("{URL}/demo");
    let push = |computer: &str, text: &str| {
        let at = format!("{computer}/demo");
        std::fs::write(root.join(&at).join(format!("{computer}.txt")), text).unwrap();
        for args in [vec!["stage", &format!("{computer}.txt")], vec!["commit", text]] {
            assert!(run(computer, &at, &args).0);
        }
        run(computer, &at, &["push"])
    };
    assert!(run("laptop", "laptop/demo", &["repository", "create", &url]).0);
    assert!(push("laptop", "from the laptop").0);
    assert!(run("desktop", "desktop", &["clone", &url, "demo"]).0);
    assert!(root.join("desktop/demo/laptop.txt").is_file());

    // Three rounds, each after both access tokens ran out: both renew, and neither ends the other.
    let renewals = |s: &Server| s.state.db.blocking(|c| c.query_row("SELECT count(*) FROM refresh_tokens", [], |r| r.get::<_, i64>(0)).map_err(|e| e.to_string())).unwrap();
    for round in 0..3 {
        let before = renewals(&s);
        tokio::time::sleep(Duration::from_secs(9)).await;
        for (computer, other) in [("desktop", "laptop"), ("laptop", "desktop")] {
            assert!(run(computer, &format!("{computer}/demo"), &["sync"]).0);
            assert!(push(computer, &format!("{computer} {round}")).0, "{computer} (after {other}) in round {round}");
        }
        assert!(renewals(&s) >= before + 2, "both logins renewed themselves");
    }

    // One is signed out in the dashboard: it stops at its next renewal, the other goes on.
    let laptop: String = {
        let first = "SELECT id FROM devices WHERE kind = 'lore' ORDER BY created_at LIMIT 1";
        s.state.db.blocking(|c| c.query_row(first, [], |r| r.get(0)).map_err(|e| e.to_string())).unwrap()
    };
    assert_eq!(s.ask(&maria, "DELETE", &format!("/api/devices/{laptop}"), "").await.0, StatusCode::OK);
    tokio::time::sleep(Duration::from_secs(9)).await;
    assert!(!push("laptop", "too late").0);
    assert!(run("desktop", "desktop/demo", &["sync"]).0);
    assert!(push("desktop", "still here").0);

    // Someone else sees the handle, which is what Lore wrote down.
    login("adas", &ada).await;
    assert!(run("adas", "adas", &["clone", &url, "demo"]).0);
    let (_, history) = run("adas", "adas/demo", &["history"]);
    assert!(history.contains("maria") && history.contains("still here"));
    // An admin's token carries what a member's does not.
    let (_, listed) = run("adas", "adas", &["repository", "list", URL]);
    println!("{listed}");

    // A key rotated under a running server: the next token is signed with it, and Lore takes it.
    crate::oidc::rotate(&s.state.config.data_dir).unwrap();
    tokio::time::sleep(Duration::from_secs(9)).await;
    assert!(run("desktop", "desktop/demo", &["sync"]).0);
    assert!(push("desktop", "with a new key").0);

    // Killed: it comes back by itself, with every push that is a few seconds old.
    tokio::time::sleep(Duration::from_secs(4)).await;
    let pid = || {
        let bin = dir(&s.state).join("bin").canonicalize().unwrap();
        let entries = std::fs::read_dir("/proc").unwrap().flatten();
        let pids: Vec<u32> = entries
            .filter_map(|e| e.file_name().to_str()?.parse().ok())
            .filter(|p: &u32| std::fs::read_link(format!("/proc/{p}/exe")).is_ok_and(|e| e.starts_with(&bin)))
            .collect();
        assert!(pids.len() <= 1, "never two on one store: {pids:?}");
        pids.first().copied()
    };
    let old = pid().unwrap();
    Command::new("kill").args(["-KILL", "--", &old.to_string()]).status().unwrap();
    while running(&s) {
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    wait("after a crash").await;
    assert_ne!(pid(), Some(old));
    assert!(run("adas", "adas", &["clone", &url, "again"]).0);
    assert_eq!(std::fs::read_to_string(root.join("adas/again/desktop.txt")).unwrap(), "with a new key");
    // Not tested because it does not hold: killed within a second or two of a push, Lore forgets that push, and the computer that
    // made it can't push on until the content is there again (0.14.0 answers a push before writing it).

    // Stop, start, and remove without and with the data.
    assert_eq!(s.ask(&ada, "POST", "/api/lore/stop", "").await.1["state"], "stopped");
    assert_eq!(pid(), None);
    assert_eq!(s.ask(&ada, "POST", "/api/lore/start", "").await.1["state"], "starting");
    wait("start").await;
    let own = dir(&s.state).join("config/local.toml");
    std::fs::write(&own, "# mine\n").unwrap();
    assert_eq!(s.ask(&ada, "POST", "/api/lore/remove", r#"{"deleteData":false}"#).await.1["state"], "absent");
    assert!(dir(&s.state).join("store").is_dir() && pid().is_none());
    s.ask(&ada, "POST", "/api/lore/install", "").await;
    wait("installed again").await;
    assert_eq!(std::fs::read_to_string(&own).unwrap(), "# mine\n");
    assert!(run("adas", "adas", &["clone", &url, "kept"]).0);
    assert_eq!(std::fs::read_to_string(root.join("adas/kept/desktop.txt")).unwrap(), "with a new key");
    assert_eq!(s.ask(&ada, "POST", "/api/lore/remove", r#"{"deleteData":true}"#).await.1["storeBytes"], Value::Null);
    assert!(!dir(&s.state).join("store").exists() && own.is_file());
    s.state.shutdown.cancel();
}

/// An order waits for its turn: whoever lost their rights meanwhile is not obeyed.
#[tokio::test]
async fn orders_of_an_admin_no_more_are_not_obeyed() {
    let s = Server::new();
    let eve = s.person("eve", "Eve", "admin");
    let was = crate::auth::tests::caller(&s, &s.browser(&eve)).await;
    start(&s.state);
    let store = dir(&s.state).join("store");
    std::fs::create_dir_all(&store).unwrap();
    s.sql("UPDATE people SET role = 'member' WHERE id = ?1", &[&eve]);
    let all = Remove { delete_data: true };
    assert_eq!(remove(State(s.state.clone()), Admin(was.clone()), Input(all)).await.unwrap_err().code, "forbidden");
    assert!(store.is_dir());
    s.sql("DELETE FROM sessions", &[]);
    assert_eq!(settings(State(s.state.clone()), Admin(was), Input(Settings { port: 41500 })).await.unwrap_err().code, "unauthorized");
    assert_eq!(s.state.lore.status().port, 41337);
}

/// Someone else on Lore's port, by TCP or by UDP alone, is said in words, and another port gets out of it.
#[tokio::test]
async fn a_port_another_program_has_is_named() {
    let ours = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let s = Server::at(&format!("http://localhost:{}", ours.local_addr().unwrap().port()));
    tokio::spawn(crate::http::serve(ours, None, s.state.clone(), s.router.clone()));
    pretend(&dir(&s.state));
    let tcp = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let udp = std::net::UdpSocket::bind("127.0.0.1:0").unwrap();
    let (tcp, udp) = (tcp.local_addr().unwrap().port(), (udp.local_addr().unwrap().port(), udp));
    let free = {
        let probe = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        probe.local_addr().unwrap().port()
    };
    s.sql("UPDATE lore SET version = '9.9.9', port = ?1, wanted = 1", &[&tcp]);
    let ada = s.browser(&s.person("ada", "Ada", "admin"));
    start(&s.state);
    let problem = async || {
        for _ in 0..200 {
            if let Some(p) = s.state.lore.status().problem {
                return p;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("{:?}", s.state.lore.status());
    };
    let taken = |port: u16| format!("Port {port} is already used by another program on this server. Stop that program or pick another port.");
    assert_eq!(problem().await, taken(tcp));
    assert_eq!(s.state.lore.status().state, LoreState::Starting);
    let pick = async |port: u16| assert_eq!(s.ask(&ada, "PUT", "/api/lore/settings", format!(r#"{{"port":{port}}}"#)).await.0, StatusCode::OK);
    pick(udp.0).await;
    assert_eq!(problem().await, taken(udp.0));
    // On a free one it is started: here a program that is no Lore server and ends at once.
    pick(free).await;
    let why = problem().await;
    assert!(why.starts_with("The Lore server ended by itself"), "{why}");
    s.state.shutdown.cancel();
}
