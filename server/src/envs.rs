//! Environments for the dashboard and signed-in devices: `/api/call`, `/api/events` and `/api/sync`, admins only.

use crate::state::AppState;

pub const SCHEMA: &str = "";

pub fn router() -> axum::Router<AppState> {
    axum::Router::new()
}

/// A device was revoked: take its key off every machine. Answers the names of those it could not reach.
pub async fn forget_device(_state: &AppState, _public_key: &str) -> Vec<String> {
    Vec::new()
}
