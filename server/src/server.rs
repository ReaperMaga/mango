//! `GET /api/server`: what this server is, and whether there is a newer release.

use axum::extract::State;
use axum::routing::get;
use axum::{Json, Router};
use serde_json::{json, Value};

use crate::api::ApiResult;
use crate::auth::Caller;
use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new().route("/api/server", get(about))
}

async fn about(_: Caller, State(state): State<AppState>) -> ApiResult<Value> {
    let lore = state.lore.status();
    Ok(Json(json!({
        "version": env!("CARGO_PKG_VERSION"),
        "publicUrl": state.config.public_url,
        "sshPublicKey": state.envs.public_key(),
        "lore": { "state": lore.state, "url": lore.url },
        "planner": { "url": format!("{}/planner", state.config.public_url) },
        "update": state.updates.found(),
    })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{As, Server};

    #[tokio::test]
    async fn says_what_it_is_to_those_signed_in() {
        let s = Server::new();
        assert_eq!(s.ask(&As::Nobody, "GET", "/api/server", "").await.0, 401);
        let mia = s.browser(&s.person("mia", "Mia", "member"));
        let (_, body) = s.ask(&mia, "GET", "/api/server", "").await;
        assert_eq!((&body["version"], &body["lore"]["state"], &body["update"]), (&json!(env!("CARGO_PKG_VERSION")), &json!("absent"), &Value::Null));
        assert!(body["sshPublicKey"].as_str().unwrap().starts_with("ssh-ed25519 AAAA"));
    }
}
