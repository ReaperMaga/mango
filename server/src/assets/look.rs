//! What files look like: a client that opened one says what it is and sends a small picture, so the others need not open it. The
//! server opens nothing; of a picture it only checks what it says it is.

use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use bytes::Bytes;
use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::{json, Map, Value};

use super::blobs::{self, Kind};
use super::store::{Access, Entry};
use super::{act, blocking, broken, to_the_end, Asker};
use crate::api::{ApiError, ApiResult};
use crate::auth::Input;
use crate::state::AppState;

const MAX_INFO: usize = 2 << 10;
const MAX_THUMB: usize = 256 << 10;
const MAX_THUMBS: usize = 64;

/// The pictures taken, by their first bytes.
fn picture(start: &[u8]) -> Option<&'static str> {
    crate::lore::picture(start).filter(|kind| matches!(*kind, "image/png" | "image/jpeg" | "image/webp"))
}

#[derive(Deserialize)]
pub struct Look {
    version: String,
    info: Map<String, Value>,
    thumb: Option<String>,
}

fn read_thumb(sent: &str) -> Result<Bytes, ApiError> {
    let bytes = STANDARD.decode(sent).map_err(|_| ApiError::invalid("thumb must be a picture in base64, or null."))?;
    if bytes.len() > MAX_THUMB {
        return Err(ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "too_large", format!("A small picture has at most {MAX_THUMB} bytes.")));
    }
    if picture(&bytes).is_none() {
        return Err(ApiError::invalid("thumb must be a PNG, JPEG or WebP picture."));
    }
    Ok(bytes.into())
}

pub async fn look(State(state): State<AppState>, who: Asker, Path(id): Path<String>, Input(sent): Input<Look>) -> ApiResult<Entry> {
    let info = serde_json::to_string(&sent.info).map_err(broken)?;
    if info.len() > MAX_INFO {
        return Err(ApiError::invalid(format!("info has at most {MAX_INFO} bytes of JSON.")));
    }
    let thumb = sent.thumb.as_deref().map(read_thumb).transpose()?;
    let (of, version) = (id.clone(), sent.version.clone());
    act(&state, &who, move |w| w.live(&of).and_then(|_| w.content(&of, &version)).map(drop)).await?;
    to_the_end(async move {
        let _held = state.assets.disk.clone().read_owned().await;
        let hash = match thumb {
            None => None,
            Some(bytes) => {
                let of = state.clone();
                let hash = blocking(move || {
                    blobs::check_space(&of, bytes.len() as u64)?;
                    blobs::keep(&of, Kind::Thumb, &bytes)
                });
                Some(hash.await?)
            }
        };
        act(&state, &who, move |w| w.set_look(&id, &sent.version, &info, hash.as_deref())).await
    })
    .await
    .map(Json)
}

#[derive(Deserialize)]
pub struct Ids {
    ids: Vec<String>,
}

/// One picture as the answer holds it: the length of its header (4 bytes, big endian), the header, the picture.
fn packed(id: &str, version: &str, bytes: &[u8]) -> Option<Bytes> {
    let header = json!({ "id": id, "version": version, "type": picture(bytes)?, "size": bytes.len() }).to_string();
    Some([&(header.len() as u32).to_be_bytes(), header.as_bytes(), bytes].concat().into())
}

/// `POST …/thumbs`: many pictures in one answer, so a grid of files is not a request for each.
pub async fn thumbs(State(state): State<AppState>, who: Asker, Path(collection): Path<String>, Input(asked): Input<Ids>) -> Result<Response, ApiError> {
    if asked.ids.len() > MAX_THUMBS {
        return Err(ApiError::invalid(format!("At most {MAX_THUMBS} pictures are answered at once.")));
    }
    let found = act(&state, &who, move |w| {
        let of = w.need(&collection, Access::View)?;
        let mut found = Vec::new();
        for id in asked.ids {
            if let Some((version, hash)) = w.thumb(&of, &id)? {
                found.push((id, version, hash));
            }
        }
        Ok(found)
    })
    .await?;
    // Read as they are sent. One that can't be read is left out like one that isn't there: whoever asked draws it without.
    let pieces = futures_util::stream::iter(found).filter_map(move |(id, version, hash)| {
        let file = blobs::path(&state, Kind::Thumb, &hash);
        async move { tokio::fs::read(file).await.ok().and_then(|bytes| packed(&id, &version, &bytes)).map(Ok::<_, std::convert::Infallible>) }
    });
    Ok(([(header::CONTENT_TYPE, HeaderValue::from_static("application/octet-stream"))], Body::from_stream(pieces)).into_response())
}
