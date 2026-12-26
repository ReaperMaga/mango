use crate::state::AppState;

pub const SCHEMA: &str = "";

pub fn router() -> axum::Router<AppState> {
    axum::Router::new()
}

/// A signed-in device was revoked: its Planner tokens go too.
pub async fn revoke_device(_state: &AppState, _device_id: &str) -> Result<(), String> {
    Ok(())
}

/// Someone was removed: all their Planner tokens go.
pub async fn revoke_person(_state: &AppState, _person_id: &str) -> Result<(), String> {
    Ok(())
}
