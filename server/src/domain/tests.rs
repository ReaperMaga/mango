use std::sync::{Arc, Mutex};

use axum::extract::{Request, State};
use axum::response::IntoResponse;
use axum::{Json, Router};
use serde_json::{json, Value};

use super::*;

const TOKEN: &str = "abcdefghij_0123456789-ABCDEFGHIJ";

type Answers = fn(&str) -> (u16, Value);
/// Each request's method and path, and its body.
type Asked = Arc<Mutex<Vec<(String, Value)>>>;

/// A server that writes down what it was asked and answers with `f`.
async fn pretend(f: Answers) -> (String, Asked) {
    let asked = Asked::default();
    async fn answer(State((f, asked)): State<(Answers, Asked)>, request: Request) -> impl IntoResponse {
        let what = format!("{} {}", request.method(), request.uri());
        let signed = request.headers().get("authorization").is_none_or(|h| h == format!("Bearer {TOKEN}").as_str());
        let body = axum::body::to_bytes(request.into_body(), 1 << 20).await.unwrap();
        asked.lock().unwrap().push((what.clone(), serde_json::from_slice(&body).unwrap_or_default()));
        let (status, body) = if signed { f(&what) } else { (403, json!({ "success": false, "errors": [{ "code": 9109, "message": "Invalid access token" }] })) };
        (axum::http::StatusCode::from_u16(status).unwrap(), Json(body))
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let router = Router::new().fallback(answer).with_state((f, asked.clone()));
    tokio::spawn(async move { axum::serve(listener, router).await });
    (url, asked)
}

fn http() -> reqwest::Client {
    crate::tls::use_ring();
    reqwest::Client::new()
}

fn record(id: &str, kind: &str, content: &str, proxied: bool) -> Record {
    Record { id: id.into(), kind: kind.into(), content: content.into(), proxied }
}

#[test]
fn a_name_is_taken_as_people_type_it() {
    for (typed, name) in [
        ("mango.example.com", "mango.example.com"),
        (" https://Mango.Example.com/ ", "mango.example.com"),
        ("mängo.example.com", "xn--mngo-loa.example.com"),
        ("a.b-c.example.co.uk", "a.b-c.example.co.uk"),
    ] {
        assert_eq!(domain_name(typed).as_deref(), Ok(name));
    }
    for bad in ["", "mango", "localhost", "203.0.113.24", "https://a.example.com/x", "a.example.com:443", "-a.example.com", "a..example.com", "a_b.example.com", "a.example.com?x=1", "$(id).example.com"] {
        assert!(domain_name(bad).is_err(), "{bad}");
    }
}

#[test]
fn only_public_addresses_count() {
    for ip in ["8.8.8.8", "100.63.0.1", "2a01:4f8::1"] {
        assert!(address(ip).is_ok(), "{ip}");
    }
    for ip in ["10.0.0.5", "192.168.1.2", "172.16.0.1", "100.64.0.1", "127.0.0.1", "169.254.1.1", "0.0.0.0", "203.0.113.24", "fe80::1", "fd00::1", "::1", "2001:db8::1", "x"] {
        assert!(address(ip).is_err(), "{ip}");
    }
}

#[test]
fn the_token_lives_at_least_two_hours_and_at_most_two_days() {
    for (now, day) in [
        (1_798_286_400, "2026-12-27"),          // 2026-12-26 12:00
        (1_798_286_400 + 11 * 3600, "2026-12-28"), // 23:00: tomorrow is an hour away
        (1_709_164_800, "2024-03-01"),          // 2024-02-29 00:00
        (1_709_078_400, "2024-02-29"),
        (1_798_718_400, "2027-01-01"), // 2026-12-31 12:00
    ] {
        assert_eq!(last_day(now), day, "{now}");
    }
}

#[test]
fn lines_break_between_words() {
    assert_eq!(wrapped("one two three\nfour https://example.com/long five", 9), "one two\nthree\nfour\nhttps://example.com/long\nfive");
}

#[test]
fn the_link_asks_for_dns_only() {
    let link = url::Url::parse(&token_link()).unwrap();
    assert_eq!((link.host_str(), link.path()), (Some("dash.cloudflare.com"), "/profile/api-tokens"));
    assert!(!token_link().contains('+'));
    let permissions = link.query_pairs().find(|(k, _)| k == "permissionGroupKeys").unwrap().1.into_owned();
    assert_eq!(serde_json::from_str::<Value>(&permissions).unwrap(), json!([{ "key": "zone", "type": "read" }, { "key": "dns", "type": "edit" }]));
}

#[test]
fn what_has_to_change() {
    let ip: IpAddr = "8.8.8.8".parse().unwrap();
    assert_eq!(change(&[], ip), Change::Add);
    let mail = record("m", "MX", "mail.example.com", false);
    assert_eq!(change(std::slice::from_ref(&mail), ip), Change::Add);
    assert_eq!(change(&[mail.clone(), record("a", "A", "8.8.8.8", false)], ip), Change::None);
    let proxied = record("a", "A", "8.8.8.8", true);
    assert_eq!(change(&[mail, proxied.clone()], ip), Change::Replace(vec![proxied]));
    let both = [record("a", "A", "8.8.8.8", false), record("b", "AAAA", "2a01:4f8::1", false)];
    assert_eq!(change(&both, ip), Change::Replace(both.to_vec()));
}

#[tokio::test]
async fn a_record_at_cloudflare() {
    let (api, asked) = pretend(|what| match what {
        "GET /zones?name=example.com" => (200, json!({ "success": true, "result": [{ "id": "z1", "name": "example.com", "status": "active" }] })),
        w if w.starts_with("GET /zones?name=") => (200, json!({ "success": true, "result": [] })),
        "GET /zones/z1/dns_records?name=mango.example.com" => {
            (200, json!({ "success": true, "result": [{ "id": "r1", "type": "CNAME", "content": "old.example.com", "proxied": true }, { "id": "r2", "type": "TXT", "content": "x" }] }))
        }
        "GET /user/tokens/verify" => (200, json!({ "success": true, "result": { "status": "active", "expires_on": "2026-12-27T00:00:00Z" } })),
        w if w.starts_with("POST ") => (200, json!({ "success": true, "result": {} })),
        "GET /zones/z6/dns_records?name=a.example.com" => (400, json!({ "success": false, "errors": [{ "code": 6003, "message": "Invalid request headers" }], "result": null })),
        _ => (404, json!({ "success": false, "errors": [{ "code": 1, "message": "No\u{1b}[31m such\nthing" }] })),
    })
    .await;
    let c = Cloudflare::new(api.clone(), http(), TOKEN).unwrap();
    let zone = c.zone("mango.example.com").await.unwrap().unwrap();
    assert_eq!(zone.id, "z1");
    assert_eq!(c.zone("mango.example.org").await, Ok(None));
    let records = c.records(&zone, "mango.example.com").await.unwrap();
    assert_eq!(records.len(), 2);
    let ip: IpAddr = "8.8.8.8".parse().unwrap();
    asked.lock().unwrap().clear();
    let new = json!({ "type": "A", "name": "mango.example.com", "content": "8.8.8.8", "ttl": 1, "proxied": false });
    c.point(&zone, "mango.example.com", ip, &[]).await.unwrap();
    // A CNAME can't become an A: it goes and the new one comes, in one request. Its text record is left alone.
    let Change::Replace(old) = change(&records, ip) else { panic!() };
    c.point(&zone, "mango.example.com", ip, &old).await.unwrap();
    c.point(&zone, "mango.example.com", ip, &[record("a1", "A", "1.1.1.1", true), record("a2", "A", "9.9.9.9", false)]).await.unwrap();
    let mut patched = new.clone();
    patched["id"] = json!("a1");
    assert_eq!(
        *asked.lock().unwrap(),
        [
            ("POST /zones/z1/dns_records".to_string(), new.clone()),
            ("POST /zones/z1/dns_records/batch".into(), json!({ "deletes": [{ "id": "r1" }], "posts": [new] })),
            ("POST /zones/z1/dns_records/batch".into(), json!({ "deletes": [{ "id": "a2" }], "patches": [patched] })),
        ]
    );
    assert_eq!(c.expiry().await, Expiry::On("2026-12-27".into()));
    let malformed = Zone { id: "z6".into(), ..zone.clone() };
    assert!(c.records(&malformed, "a.example.com").await.unwrap_err().contains("does not take this token"));
    let gone = Zone { id: "z9".into(), ..zone };
    assert_eq!(c.records(&gone, "a.example.com").await.unwrap_err(), "Cloudflare says: No[31m suchthing");
    let wrong = "wrong_token_0123456789_wrong";
    let e = Cloudflare::new(api, http(), wrong).unwrap().zone("mango.example.com").await.unwrap_err();
    assert!(e.contains("does not take this token") && !e.contains(wrong));
}

#[tokio::test]
async fn where_a_name_leads() {
    let (dns, _) = pretend(|what| {
        let data = |all: &[&str]| (200, json!({ "Status": 0, "Answer": all.iter().map(|d| json!({ "name": "x", "data": d })).collect::<Vec<_>>() }));
        match what {
            "GET /?name=here.example.com&type=A" => data(&["real.example.com.", "8.8.8.8"]),
            "GET /?name=stale.example.com&type=A" => data(&["8.8.8.8"]),
            "GET /?name=stale.example.com&type=AAAA" => data(&["2a01:4f8::1"]),
            w if w.starts_with("GET /?name=none.") => (200, json!({ "Status": 3 })),
            w if w.starts_with("GET /?name=broken.") => (200, json!({ "Status": 2 })),
            _ => (200, json!({ "Status": 0 })),
        }
    })
    .await;
    let (down, _) = pretend(|_| (500, json!({}))).await;
    let look = Look { http: http(), trace: String::new(), resolvers: vec![format!("{down}/"), format!("{dns}/")] };
    let ours: Vec<IpAddr> = vec!["8.8.8.8".parse().unwrap()];
    assert_eq!(look.at("here.example.com", &ours).await, Seen::Here);
    assert_eq!(look.at("stale.example.com", &ours).await, Seen::Elsewhere(vec!["2a01:4f8::1".parse().unwrap()]));
    assert_eq!(look.at("none.example.com", &ours).await, Seen::Nothing);
    assert!(matches!(look.at("broken.example.com", &ours).await, Seen::Unknown(_)));
}
