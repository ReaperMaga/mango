//! `GET /api/server`: what this server is.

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
    Ok(Json(json!({
        "version": env!("CARGO_PKG_VERSION"),
        "publicUrl": state.config.public_url,
        "sshPublicKey": state.envs.public_key(),
        "planner": { "url": format!("{}/planner", state.config.public_url) },
        "update": null,
    })))
}
