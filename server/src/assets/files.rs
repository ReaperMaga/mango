//! A file's bytes, in and out. They are whatever someone uploaded, answered on the dashboard's own origin: a browser saves them and
//! never shows or runs them.

use std::io::SeekFrom;

use axum::body::{Body, Bytes};
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::io::ReaderStream;

use super::blobs::{self, Kind};
use super::store::{Access, Clash, Entry, Place};
use super::{act, blocking, broken, to_the_end, Asker, MAX_BODY};
use crate::api::{ApiError, ApiResult};
use crate::state::AppState;

/// How much is read from the disk at a time.
const PIECE: usize = 256 << 10;

/// A body of at most 8 MiB, in memory.
pub async fn whole(body: Body) -> Result<Bytes, ApiError> {
    axum::body::to_bytes(body, MAX_BODY).await.map_err(|e| {
        if std::error::Error::source(&e).is_some_and(|e| e.is::<http_body_util::LengthLimitError>()) {
            return ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "too_large", format!("At most {MAX_BODY} bytes are sent at once. Begin an upload for a larger file."));
        }
        ApiError::invalid("The request did not arrive whole.")
    })
}

#[derive(Deserialize)]
pub struct To {
    parent: Option<String>,
    name: Option<String>,
    exists: Option<String>,
}

fn read_clash(exists: Option<&str>) -> Result<Clash, ApiError> {
    Clash::read(exists.unwrap_or("refuse")).ok_or_else(|| ApiError::invalid("exists must be replace, number or refuse."))
}

/// `PUT …/files?parent=&name=&exists=`: a small file in one request.
pub async fn add(State(state): State<AppState>, who: Asker, Path(collection): Path<String>, Query(to): Query<To>, body: Body) -> ApiResult<Entry> {
    let parent = to.parent.filter(|p| !p.is_empty());
    let at = Place { collection, parent, name: to.name.unwrap_or_default(), clash: read_clash(to.exists.as_deref())? };
    // All of it before any refusal: browsers don't read an answer that comes while they are sending.
    let bytes = whole(body).await?;
    let look = at.clone();
    act(&state, &who, move |w| w.check_place(&look).map(drop)).await?;
    to_the_end(async move {
        let _held = state.assets.disk.clone().read_owned().await;
        let (of, size) = (state.clone(), bytes.len() as u64);
        let hash = blocking(move || {
            blobs::check_space(&of, size)?;
            blobs::keep(&of, Kind::Blob, &bytes)
        });
        let hash = hash.await?;
        act(&state, &who, move |w| w.add_file(&at, hash, size)).await
    })
    .await
    .map(Json)
}

/// What a `Range` header asks of a file: from where, and how much. `Ok(None)`: all of it, also when it asks for several parts
/// or in a way not known here. `Err`: a part that is not there.
fn range(asked: Option<&HeaderValue>, size: u64) -> Result<Option<(u64, u64)>, ()> {
    let Some((from, to)) = asked.and_then(|v| v.to_str().ok()).and_then(|v| v.trim().strip_prefix("bytes=")).and_then(|v| v.split_once('-')) else {
        return Ok(None);
    };
    let number = |s: &str| if s.trim().bytes().all(|b| b.is_ascii_digit()) { s.trim().parse::<u64>().ok() } else { None };
    let (from, last) = match (number(from), number(to)) {
        (Some(from), Some(to)) if to < from => return Ok(None),
        (Some(from), Some(to)) => (from, to),
        (Some(from), None) if to.trim().is_empty() => (from, u64::MAX),
        // The last so many bytes.
        (None, Some(0)) if from.trim().is_empty() => return Err(()),
        (None, Some(n)) if from.trim().is_empty() => (size.saturating_sub(n), u64::MAX),
        _ => return Ok(None),
    };
    if from >= size {
        return Err(());
    }
    Ok(Some((from, last.min(size - 1) - from + 1)))
}

pub async fn download(State(state): State<AppState>, who: Asker, Path((id, version)): Path<(String, String)>, asked: HeaderMap) -> Result<Response, ApiError> {
    let found = act(&state, &who, move |w| {
        let (entry, _) = w.entry(&id, Access::View)?;
        let (hash, size) = w.content(&id, &version)?;
        Ok((entry.name, hash, size))
    });
    let (name, hash, size) = found.await?;
    let part = range(asked.get(header::RANGE), size);
    let Ok(part) = part else {
        let mut refused = ApiError::new(StatusCode::RANGE_NOT_SATISFIABLE, "range", format!("This file has {size} bytes.")).into_response();
        refused.headers_mut().insert(header::CONTENT_RANGE, text(format!("bytes */{size}"))?);
        return Ok(refused);
    };
    let (from, length) = part.unwrap_or((0, size));
    let mut file = match tokio::fs::File::open(blobs::path(&state, Kind::Blob, &hash)).await {
        Ok(file) => file,
        Err(e) => {
            eprintln!("assets: the content {hash} can't be read: {e}");
            return Err(ApiError::new(StatusCode::NOT_FOUND, "no_content", "The server no longer has this file's content. Ask an admin of this server."));
        }
    };
    file.seek(SeekFrom::Start(from)).await.map_err(broken)?;
    let headers = [
        (header::CONTENT_TYPE, HeaderValue::from_static("application/octet-stream")),
        (header::CONTENT_LENGTH, length.into()),
        (header::ACCEPT_RANGES, HeaderValue::from_static("bytes")),
        (header::ETAG, text(format!("\"{hash}\""))?),
        (header::CONTENT_DISPOSITION, crate::lore::disposition("attachment", &name)),
        (header::CACHE_CONTROL, HeaderValue::from_static("private, max-age=31536000, immutable")),
        (header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'none'; sandbox")),
        // No other site may put it in its page.
        (HeaderName::from_static("cross-origin-resource-policy"), HeaderValue::from_static("same-origin")),
    ];
    let mut response = (headers, Body::from_stream(ReaderStream::with_capacity(file.take(length), PIECE))).into_response();
    if part.is_some() {
        *response.status_mut() = StatusCode::PARTIAL_CONTENT;
        response.headers_mut().insert(header::CONTENT_RANGE, text(format!("bytes {from}-{}/{size}", from + length - 1))?);
    }
    Ok(response)
}

fn text(value: String) -> Result<HeaderValue, ApiError> {
    HeaderValue::from_str(&value).map_err(broken)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_part_of_a_file_or_all_of_it() {
        for (asked, answer) in [
            ("bytes=0-3", Ok(Some((0, 4)))),
            ("bytes=4-", Ok(Some((4, 6)))),
            ("bytes=8-99", Ok(Some((8, 2)))),
            ("bytes=-3", Ok(Some((7, 3)))),
            ("bytes=-99", Ok(Some((0, 10)))),
            ("bytes=10-", Err(())),
            ("bytes=-0", Err(())),
            ("bytes=0-1,4-5", Ok(None)),
            ("bytes=5-2", Ok(None)),
            ("bytes=-", Ok(None)),
            ("bytes=+1-2", Ok(None)),
            ("lines=1-2", Ok(None)),
        ] {
            assert_eq!(range(Some(&HeaderValue::from_static(asked)), 10), answer, "{asked}");
        }
        assert_eq!(range(None, 10), Ok(None));
        assert_eq!(range(Some(&HeaderValue::from_static("bytes=0-")), 0), Err(()));
    }
}
