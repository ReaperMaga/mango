use axum::http::{Request, StatusCode};
use jsonwebtoken::jwk::JwkSet;
use jsonwebtoken::{decode, decode_header, Algorithm, DecodingKey, Validation};
use serde_json::Value;
use tower::ServiceExt;

use super::*;
use crate::testing::{As, Server};

async fn form(s: &Server, path: &str, body: &str) -> (StatusCode, Value) {
    let request = Request::post(format!("/oidc/{path}")).header("content-type", "application/x-www-form-urlencoded");
    let answer = s.router.clone().oneshot(request.body(axum::body::Body::from(body.to_string())).unwrap()).await.unwrap();
    assert_eq!(answer.headers()["cache-control"], "no-store");
    let status = answer.status();
    let bytes = axum::body::to_bytes(answer.into_body(), usize::MAX).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap())
}

const DEVICE: &str = "client_id=lore-cli&grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code&device_code=";

/// `lore login` as `who`: access and refresh token.
async fn login(s: &Server, who: &As) -> (String, String) {
    let (_, started) = form(s, "device_authorization", "client_id=lore-cli&scope=offline_access").await;
    let path = format!("/api/device/requests/{}", started["user_code"].as_str().unwrap());
    let (_, shown) = s.ask(who, "GET", &path, "").await;
    assert_eq!(shown["kind"], "lore");
    assert_eq!(s.ask(who, "POST", &path, r#"{"allow":true}"#).await.0, StatusCode::OK);
    tokens(form(s, "token", &format!("{DEVICE}{}", started["device_code"].as_str().unwrap())).await)
}

fn tokens((status, body): (StatusCode, Value)) -> (String, String) {
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["token_type"], "Bearer");
    (body["access_token"].as_str().unwrap().into(), body["refresh_token"].as_str().unwrap().into())
}

async fn refresh(s: &Server, token: &str) -> (StatusCode, Value) {
    form(s, "token", &format!("client_id=lore-cli&grant_type=refresh_token&refresh_token={token}")).await
}

fn published(s: &Server) -> JwkSet {
    keys::published(&s.state.config.data_dir).unwrap()
}

fn check(set: &JwkSet, token: &str) -> Value {
    let header = decode_header(token).unwrap();
    assert_eq!((header.alg, header.typ.as_deref()), (Algorithm::ES256, Some("at+jwt")));
    let jwk = set.find(header.kid.as_deref().unwrap()).unwrap();
    let mut rules = Validation::new(Algorithm::ES256);
    rules.set_audience(&["https://localhost"]);
    rules.set_issuer(&["http://localhost:8480/oidc"]);
    decode::<Value>(token, &DecodingKey::from_jwk(jwk).unwrap(), &rules).unwrap().claims
}

#[tokio::test]
async fn tokens_say_who_and_check_out_against_the_published_key() {
    let s = Server::new();
    let ben = s.browser(&s.person("ben", "Ben B", "member"));
    let (access, _) = login(&s, &ben).await;
    let claims = check(&published(&s), &access);
    assert_eq!((claims["sub"].as_str(), claims["identity"].as_str(), claims["name"].as_str()), (Some("per_ben"), Some("ben"), Some("Ben B")));
    assert_eq!(claims["exp"].as_i64().unwrap() - claims["iat"].as_i64().unwrap(), 3600);
    assert_eq!(claims["lore"], serde_json::json!([]));
    let ada = s.browser(&s.person("ada", "Ada", "admin"));
    assert_eq!(check(&published(&s), &login(&s, &ada).await.0)["lore"][0], "admin");
    // Nothing private is published.
    let text = serde_json::to_string(&published(&s)).unwrap();
    assert!(!text.contains("\"d\""), "{text}");
    use std::os::unix::fs::PermissionsExt;
    let mode = std::fs::metadata(s.state.config.data_dir.join("oidc/key.pem")).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600);
}

#[tokio::test]
async fn a_new_key_leaves_the_old_one_published_for_a_day() {
    let s = Server::new();
    let ben = s.browser(&s.person("ben", "Ben", "member"));
    let (old, _) = login(&s, &ben).await;
    rotate(&s.state.config.data_dir).unwrap();
    let (new, _) = login(&s, &ben).await;
    assert_ne!(decode_header(&old).unwrap().kid, decode_header(&new).unwrap().kid);
    let set = published(&s);
    assert_eq!(set.keys.len(), 2);
    check(&set, &old);
    check(&set, &new);
    let file = s.state.config.data_dir.join("oidc/retired.json");
    let mut all: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    all[0]["until"] = 1.into();
    std::fs::write(&file, all.to_string()).unwrap();
    assert_eq!(published(&s).keys.len(), 1);
}

#[tokio::test]
async fn one_login_never_ends_another() {
    let s = Server::new();
    let ben = s.browser(&s.person("ben", "Ben", "member"));
    let (_, mut first) = login(&s, &ben).await;
    let (_, mut second) = login(&s, &ben).await;
    for _ in 0..3 {
        first = tokens(refresh(&s, &first).await).1;
        second = tokens(refresh(&s, &second).await).1;
    }
    let (_, devices) = s.ask(&ben, "GET", "/api/devices", "").await;
    assert_eq!(devices.as_array().unwrap().len(), 2);
    // Signing one out in the dashboard ends that one.
    let id = |c: &rusqlite::Connection| c.query_row("SELECT device_id FROM refresh_tokens WHERE hash = ?1", [hash(&first)], |r| r.get::<_, String>(0));
    let gone = s.state.db.blocking(|c| id(c).map_err(|e| e.to_string())).unwrap();
    assert_eq!(s.ask(&ben, "DELETE", &format!("/api/devices/{gone}"), "").await.0, StatusCode::OK);
    assert_eq!(refresh(&s, &first).await.1["error"], "invalid_grant");
    second = tokens(refresh(&s, &second).await).1;
    // So does logging out, which answers the same for any token.
    for token in [second.as_str(), "nothing", second.as_str()] {
        assert_eq!(form(&s, "revoke", &format!("client_id=lore-cli&token_type_hint=refresh_token&token={token}")).await.0, StatusCode::OK);
    }
    assert_eq!(refresh(&s, &second).await.1["error"], "invalid_grant");
}

#[tokio::test]
async fn a_copied_refresh_token_ends_its_login_and_a_lost_answer_does_not() {
    let s = Server::new();
    let ben = s.browser(&s.person("ben", "Ben", "member"));
    let (_, other) = login(&s, &ben).await;
    let (_, first) = login(&s, &ben).await;
    let (_, lost) = tokens(refresh(&s, &first).await);
    // The answer never arrived: the same token again, a moment later.
    let (_, second) = tokens(refresh(&s, &first).await);
    let (_, third) = tokens(refresh(&s, &second).await);
    s.sql("UPDATE refresh_tokens SET spent_at = spent_at - 61000 WHERE spent_at IS NOT NULL", &[]);
    // Whoever holds the lost answer now has a copy.
    assert_eq!(refresh(&s, &lost).await.1["error"], "invalid_grant");
    assert_eq!(refresh(&s, &third).await.1["error"], "invalid_grant");
    tokens(refresh(&s, &other).await);
}

#[tokio::test]
async fn logins_end_with_their_person_and_without_use() {
    let s = Server::new();
    let ada = s.browser(&s.person("ada", "Ada", "admin"));
    let ben = s.browser(&s.person("ben", "Ben", "member"));
    let (_, token) = login(&s, &ben).await;
    assert_eq!(s.ask(&ada, "DELETE", "/api/people/per_ben", "").await.0, StatusCode::OK);
    assert_eq!(refresh(&s, &token).await.1["error"], "invalid_grant");
    let (_, token) = login(&s, &ada).await;
    s.sql("UPDATE refresh_tokens SET created_at = created_at - ?1", &[&(IDLE_MS + 1)]);
    assert_eq!(refresh(&s, &token).await.1["error"], "invalid_grant");
}

#[tokio::test]
async fn it_answers_as_the_rfcs_have_it() {
    let s = Server::new();
    let (_, started) = form(&s, "device_authorization", "client_id=lore-cli").await;
    assert_eq!((started["interval"].as_i64(), started["expires_in"].as_i64()), (Some(5), Some(600)));
    let poll = format!("{DEVICE}{}", started["device_code"].as_str().unwrap());
    let error = |a: (StatusCode, Value)| (a.0.as_u16(), a.1["error"].as_str().unwrap().to_string());
    assert_eq!(error(form(&s, "token", &poll).await), (400, "authorization_pending".into()));
    // Too soon, and from then on it has to wait longer.
    assert_eq!(error(form(&s, "token", &poll).await), (400, "slow_down".into()));
    s.sql("UPDATE device_requests SET polled_at = polled_at - 6000", &[]);
    assert_eq!(error(form(&s, "token", &poll).await), (400, "slow_down".into()));
    s.sql("UPDATE device_requests SET polled_at = polled_at - 16000", &[]);
    assert_eq!(error(form(&s, "token", &poll).await), (400, "authorization_pending".into()));
    // A Lore login can't be collected as a device's token.
    let body = serde_json::json!({ "deviceCode": started["device_code"] }).to_string();
    assert_eq!(s.ask(&As::Nobody, "POST", "/api/device/poll", body).await.1["status"], "expired");
    s.sql("UPDATE device_requests SET expires_at = 1", &[]);
    assert_eq!(error(form(&s, "token", &poll).await), (400, "expired_token".into()));

    for (body, want) in [
        ("client_id=other&grant_type=refresh_token&refresh_token=x", (401, "invalid_client")),
        ("grant_type=refresh_token&refresh_token=x", (401, "invalid_client")),
        ("client_id=lore-cli&client_id=lore-cli&grant_type=refresh_token", (400, "invalid_request")),
        ("client_id=lore-cli", (400, "invalid_request")),
        ("client_id=lore-cli&grant_type=password&username=ben&password=x", (400, "unsupported_grant_type")),
        ("client_id=lore-cli&grant_type=client_credentials", (400, "unsupported_grant_type")),
        ("client_id=lore-cli&grant_type=refresh_token", (400, "invalid_grant")),
    ] {
        assert_eq!(error(form(&s, "token", body).await), (want.0, want.1.into()), "{body}");
    }
    let (status, document) = s.ask(&As::Nobody, "GET", "/oidc/.well-known/openid-configuration", "").await;
    assert_eq!((status, document["issuer"].as_str()), (StatusCode::OK, Some("http://localhost:8480/oidc")));
}
