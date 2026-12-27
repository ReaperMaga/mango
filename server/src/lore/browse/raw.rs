//! A file's bytes. They are whatever someone pushed, answered on the dashboard's own origin: a browser may show them as a
//! picture or save them, and never run them.

use std::io;
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{header, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use bytes::Bytes;
use tokio::sync::{mpsc, OwnedSemaphorePermit};
use tokio_util::sync::CancellationToken;

use super::client::slow;
use super::content::{Reader, Source};
use super::{asked, file_at, open, read, within, AskedFor, MAX_PICTURE, PATIENCE};
use crate::api::ApiError;
use crate::auth::Caller;
use crate::state::AppState;

/// Until Lore has sent the next pieces, and until whoever downloads has taken the last ones.
const NEXT: Duration = Duration::from_secs(30);
const TAKEN: Duration = Duration::from_secs(60);

/// The pictures browsers show, by their first bytes. SVG is none of them: it can hold scripts.
pub fn picture(start: &[u8]) -> Option<&'static str> {
    let at = |from: usize, what: &[u8]| start.get(from..from + what.len()) == Some(what);
    if at(0, b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if at(0, b"\xff\xd8\xff") {
        Some("image/jpeg")
    } else if at(0, b"GIF87a") || at(0, b"GIF89a") {
        Some("image/gif")
    } else if at(0, b"RIFF") && at(8, b"WEBP") {
        Some("image/webp")
    } else if at(4, b"ftypavif") || at(4, b"ftypavis") {
        Some("image/avif")
    } else {
        None
    }
}

/// UTF-8 without a NUL. `whole`: this is all of it, so it may not end within a letter.
pub fn looks_like_text(start: &[u8], whole: bool) -> bool {
    !start.contains(&0)
        && match std::str::from_utf8(start) {
            Ok(_) => true,
            Err(e) => !whole && e.error_len().is_none(),
        }
}

/// `Content-Disposition` with a name (RFC 6266): plain letters for old programs, and all of it in percent signs.
pub fn disposition(how: &str, path: &str) -> HeaderValue {
    use std::fmt::Write;
    let name = path.rsplit('/').next().unwrap_or_default();
    let fine = |c: char| c.is_ascii_alphanumeric() || " .-_()+,=@".contains(c);
    let plain: String = name.chars().map(|c| if fine(c) { c } else { '_' }).collect();
    let mut full = String::new();
    for b in name.bytes() {
        if b.is_ascii_alphanumeric() || b".-_".contains(&b) {
            full.push(b as char);
        } else {
            let _ = write!(full, "%{b:02X}");
        }
    }
    HeaderValue::from_str(&format!("{how}; filename=\"{plain}\"; filename*=UTF-8''{full}")).unwrap_or(HeaderValue::from_static("attachment"))
}

pub async fn raw(State(state): State<AppState>, caller: Caller, Path(repo): Path<String>, query: AskedFor) -> Result<Response, ApiError> {
    // Waited for before the request's own turn: slow downloads must not take the turns of everything else too.
    let places = state.lore.0.browse.downloads.clone();
    let place = tokio::time::timeout(PATIENCE, places.acquire_owned()).await.ok().and_then(Result::ok).ok_or_else(slow)?;
    let (path, download, kind, reader) = within(&state, async {
        let asked = asked(query)?;
        let repo = open(&state, caller, &repo).await?;
        let (_, _, content) = file_at(&repo, &asked).await?;
        let download = asked.download.as_deref().is_some_and(|d| d != "0");
        let mut reader = read(&repo.client, &content).await?;
        let kind = reader.peek().await?.and_then(|start| picture(start)).filter(|_| reader.size <= MAX_PICTURE);
        let kind = match kind {
            _ if download => "application/octet-stream",
            Some(kind) => kind,
            None => {
                let message = "Only pictures (PNG, JPEG, GIF, WebP, AVIF) up to 20 MiB are shown. Download this file instead.";
                return Err(ApiError::new(StatusCode::UNSUPPORTED_MEDIA_TYPE, "not_a_picture", message));
            }
        };
        Ok((asked.path, download, kind, reader))
    })
    .await?;
    let headers = [
        (header::CONTENT_TYPE, HeaderValue::from_static(kind)),
        (header::CONTENT_LENGTH, reader.size.into()),
        (header::CONTENT_DISPOSITION, disposition(if download { "attachment" } else { "inline" }, &path)),
        (header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'none'; sandbox")),
        (header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")),
        // No other site may put it in its page.
        (HeaderName::from_static("cross-origin-resource-policy"), HeaderValue::from_static("same-origin")),
    ];
    Ok((headers, body(reader, place, state.shutdown.clone())).into_response())
}

/// The content as it comes, a few pieces ahead of whoever reads it. What can't be sent to its end ends in an error, so that no
/// one takes a part for the whole.
pub fn body<S: Source + 'static>(mut reader: Reader<S>, place: OwnedSemaphorePermit, stop: CancellationToken) -> Body {
    let (to, from) = mpsc::channel::<Bytes>(1);
    let size = reader.size;
    tokio::spawn(async move {
        let _place = place;
        loop {
            let next = tokio::select! {
                () = stop.cancelled() => return,
                next = tokio::time::timeout(NEXT, reader.next()) => next,
            };
            match next {
                Ok(Ok(Some(bytes))) => {
                    if to.send_timeout(bytes, TAKEN).await.is_err() {
                        return;
                    }
                }
                Ok(Ok(None)) => return,
                Ok(Err(e)) => return eprintln!("lore: a download ended early: {e:?}"),
                Err(_) => return eprintln!("lore: a download ended early: the Lore server stopped answering"),
            }
        }
    });
    let stream = futures_util::stream::unfold((from, size), |(mut from, left)| async move {
        if left == 0 {
            return None;
        }
        Some(match from.recv().await {
            Some(bytes) => {
                let left = left.saturating_sub(bytes.len() as u64);
                (Ok(bytes), (from, left))
            }
            None => (Err(io::Error::other("cut short")), (from, 0)),
        })
    });
    Body::from_stream(stream)
}
