//! Errors as every endpoint answers them: `{ "error": { "code", "message" } }`, the message one a person can act on. What a program
//! needs to go on from there stands beside `error`.

use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::{json, Value};

#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub code: &'static str,
    pub message: String,
    pub beside: Option<(&'static str, Value)>,
}

impl ApiError {
    pub fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        Self { status, code, message: message.into(), beside: None }
    }
    /// With one more thing beside `error`.
    pub fn with(self, name: &'static str, value: Value) -> Self {
        Self { beside: Some((name, value)), ..self }
    }
    /// What is answered, without the status.
    pub fn body(self) -> Value {
        let mut body = json!({ "error": { "code": self.code, "message": self.message } });
        if let Some((name, value)) = self.beside {
            body[name] = value;
        }
        body
    }
    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, "invalid", message)
    }
    pub fn unauthorized() -> Self {
        Self::new(StatusCode::UNAUTHORIZED, "unauthorized", "Sign in to Mango Cloud first.")
    }
    pub fn internal() -> Self {
        Self::new(StatusCode::INTERNAL_SERVER_ERROR, "internal", "Something went wrong on the server. Its log says more.")
    }
    pub fn forbidden() -> Self {
        Self::new(StatusCode::FORBIDDEN, "forbidden", "Your account may not do this. Ask an admin of this server.")
    }
}

/// A plain message is something that went wrong while doing what was asked.
impl From<String> for ApiError {
    fn from(message: String) -> Self {
        Self::new(StatusCode::UNPROCESSABLE_ENTITY, "failed", message)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, Json(self.body())).into_response()
    }
}

pub type ApiResult<T> = Result<Json<T>, ApiError>;
