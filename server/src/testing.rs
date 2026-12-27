//! A server for tests: a scratch folder, people with sign-ins of their own, requests through the whole router.

use axum::body::Body;
use axum::http::{header, Request, Response, StatusCode};
use axum::Router;
use serde_json::Value;
use tower::ServiceExt;

use crate::auth::{hash, now_ms, token};
use crate::state::AppState;

pub struct Server {
    pub state: AppState,
    pub router: Router,
    _dir: tempfile::TempDir,
}

/// How a request says who it is from.
#[derive(Clone, Debug)]
pub enum As {
    Nobody,
    /// A device's or a Planner's token.
    Token(String),
    /// A browser's session, on the server's own page.
    Browser(String),
    /// The same cookie, sent by another site's page.
    Elsewhere(String),
}

impl Server {
    pub fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let state = AppState::for_tests(dir.path());
        Self { router: crate::http::router(state.clone()), state, _dir: dir }
    }

    /// One people reach at `public_url`, for tests that really listen there.
    pub fn at(public_url: &str) -> Self {
        let mut this = Self::new();
        let mut config = (*this.state.config).clone();
        config.public_url = public_url.into();
        this.state.config = std::sync::Arc::new(config);
        this.router = crate::http::router(this.state.clone());
        this
    }

    /// One the installer set up: root's update service writes to this folder.
    pub fn with_updater(&mut self, folder: &std::path::Path) {
        let mut config = (*self.state.config).clone();
        config.updater = Some(folder.to_path_buf());
        self.state.config = std::sync::Arc::new(config);
        self.router = crate::http::router(self.state.clone());
    }

    /// One that looks for newer releases.
    pub fn with_update_check(&mut self) {
        let mut config = (*self.state.config).clone();
        config.update_check = true;
        self.state.config = std::sync::Arc::new(config);
        self.router = crate::http::router(self.state.clone());
    }

    /// Someone new; their id.
    pub fn person(&self, handle: &str, name: &str, role: &str) -> String {
        let id = format!("per_{handle}");
        self.sql(
            "INSERT INTO people (id, handle, name, role, password, via, created_at) VALUES (?1, ?2, ?3, ?4, 'x', 'invite', 1)",
            &[&id, &handle, &name, &role],
        );
        id
    }

    /// One more browser of theirs.
    pub fn browser(&self, person: &str) -> As {
        let secret = token("");
        self.sql("INSERT INTO sessions (hash, person_id, created_at, last_seen_at) VALUES (?1, ?2, ?3, ?3)", &[&hash(&secret), &person, &now_ms()]);
        As::Browser(secret)
    }

    /// One more device of theirs, `id`.
    pub fn device(&self, person: &str, id: &str, public_key: Option<&str>) -> As {
        let secret = token("mgs_");
        self.sql(
            "INSERT INTO devices (id, person_id, name, kind, token_hash, public_key, created_at) VALUES (?1, ?2, ?1, 'desktop', ?3, ?4, 1)",
            &[&id, &person, &hash(&secret), &public_key],
        );
        As::Token(secret)
    }

    pub fn sql(&self, sql: &str, params: &[&dyn rusqlite::ToSql]) {
        self.state.db.blocking(|c| c.execute(sql, params).map_err(|e| e.to_string())).unwrap();
    }

    pub async fn send(&self, who: &As, method: &str, path: &str, body: impl Into<Body>) -> Response<Body> {
        let ours = self.state.config.public_url.as_str();
        let cookie = if self.state.config.is_https() { "__Host-mango_session" } else { "mango_session" };
        let mut request = Request::builder().method(method).uri(path).header(header::CONTENT_TYPE, "application/json");
        request = match who {
            As::Nobody => request,
            As::Token(t) => request.header(header::AUTHORIZATION, format!("Bearer {t}")),
            As::Browser(s) => request.header(header::COOKIE, format!("{cookie}={s}")).header(header::ORIGIN, ours),
            As::Elsewhere(s) => request.header(header::COOKIE, format!("{cookie}={s}")).header(header::ORIGIN, "https://evil.test"),
        };
        self.router.clone().oneshot(request.body(body.into()).unwrap()).await.unwrap()
    }

    /// The status and the JSON answered.
    pub async fn ask(&self, who: &As, method: &str, path: &str, body: impl Into<Body>) -> (StatusCode, Value) {
        let response = self.send(who, method, path, body).await;
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX).await.unwrap();
        (status, serde_json::from_slice(&bytes).unwrap_or_else(|_| panic!("not JSON: {}", String::from_utf8_lossy(&bytes))))
    }
}
