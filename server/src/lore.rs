use crate::state::AppState;

pub const SCHEMA: &str = "";

pub fn router() -> axum::Router<AppState> {
    axum::Router::new()
}
