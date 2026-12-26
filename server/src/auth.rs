//! Who is asking. Handlers take a [`Caller`] (anyone signed in) or an [`Admin`] as an argument; there is no other way
//! to reach a person, so a handler without one is public.

use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use serde::{Deserialize, Serialize};

use crate::api::ApiError;
use crate::state::AppState;

pub const SCHEMA: &str = "";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    /// Made at first setup. Everything an admin may, and can't be removed.
    Owner,
    /// Environments, Lore, the Planner, people.
    Admin,
    /// Lore and the Planner. Never environments: those are shells on machines.
    Member,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Person {
    /// `per_` and 12 hex characters. Permanent: Planner documents hold it.
    pub id: String,
    /// `a-z 0-9 . _ -`, permanent once made: Lore writes it on every revision.
    pub handle: String,
    /// What people see; may change.
    pub name: String,
    pub role: Role,
}

#[derive(Debug, Clone)]
pub struct Caller {
    pub person: Person,
    /// The signed-in device a bearer token belongs to; none for the dashboard's cookie session.
    pub device: Option<String>,
}

pub struct Admin(pub Caller);

impl FromRequestParts<AppState> for Caller {
    type Rejection = ApiError;
    async fn from_request_parts(_parts: &mut Parts, _state: &AppState) -> Result<Self, ApiError> {
        Err(ApiError::unauthorized())
    }
}

impl FromRequestParts<AppState> for Admin {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        let caller = Caller::from_request_parts(parts, state).await?;
        match caller.person.role {
            Role::Owner | Role::Admin => Ok(Self(caller)),
            Role::Member => Err(ApiError::forbidden()),
        }
    }
}

pub fn router() -> axum::Router<AppState> {
    axum::Router::new()
}
