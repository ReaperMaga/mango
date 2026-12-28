//! Many small files in one request. A project is thousands of them, and each on its own costs a round trip, a few waits for the
//! disk and a transaction. The body: the length of a JSON header (4 bytes, big endian), the header, then the bytes of every file in
//! its order, right after each those of what goes beside it. Every file is in or refused by itself, as if it had come alone.

use axum::body::{Body, Bytes};
use axum::extract::{Path, State};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};

use super::blobs;
use super::files::whole;
use super::store::{Access, Clash, Entry, Place};
use super::{act, blocking, to_the_end, Asker, Work, MAX_BODY};
use crate::api::{ApiError, ApiResult};
use crate::auth::Refused;
use crate::state::AppState;

/// How many files are taken at once, those beside others too: the database is held for as long as they take.
pub const MAX_FILES: usize = 256;
/// The room the header has in a request.
const HEADER: usize = 512 << 10;
/// The most bytes of files at once.
pub const MAX_BYTES: usize = MAX_BODY - HEADER;

#[derive(Deserialize)]
struct Head {
    /// It was sent before, and nobody knows whether it arrived: a file that is there with the same content is that one.
    #[serde(default)]
    again: bool,
    files: Vec<New>,
}

#[derive(Deserialize)]
struct New {
    #[serde(default)]
    parent: Option<String>,
    name: String,
    size: usize,
    exists: Clash,
    #[serde(default)]
    beside: Option<Beside>,
}

/// A file that belongs to another: it goes where that one went, and is called like it got called, with this at the end.
#[derive(Deserialize)]
struct Beside {
    ending: String,
    size: usize,
    exists: Clash,
}

fn read(body: &Bytes) -> Result<(Head, Vec<Bytes>), ApiError> {
    let invalid = || ApiError::invalid("The files in this request do not add up.");
    let length = body.first_chunk::<4>().map(|n| u32::from_be_bytes(*n) as usize).ok_or_else(invalid)?;
    let mut at = length.checked_add(4).filter(|end| *end <= body.len()).ok_or_else(invalid)?;
    let head: Head = serde_json::from_slice(&body[4..at]).map_err(|e| ApiError::invalid(format!("The request can't be read: {e}")))?;
    let sizes: Vec<usize> = head.files.iter().flat_map(|f| [Some(f.size), f.beside.as_ref().map(|b| b.size)]).flatten().collect();
    if sizes.len() > MAX_FILES {
        return Err(ApiError::invalid(format!("At most {MAX_FILES} files are taken at once.")));
    }
    let mut contents = Vec::with_capacity(sizes.len());
    for size in sizes {
        let end = at.checked_add(size).filter(|end| *end <= body.len()).ok_or_else(invalid)?;
        contents.push(body.slice(at..end));
        at = end;
    }
    (at == body.len()).then_some((head, contents)).ok_or_else(invalid)
}

/// What became of one, as it is answered. Only trouble with the database ends all of them.
fn told(result: Result<Entry, Refused>) -> Result<(Option<Entry>, Value), Refused> {
    match result {
        Ok(entry) => {
            let value = json!({ "entry": entry });
            Ok((Some(entry), value))
        }
        Err(Refused::Api(e)) => Ok((None, e.body())),
        Err(e) => Err(e),
    }
}

impl Work<'_> {
    fn add_one(&mut self, at: &Place, hash: String, size: usize, again: bool) -> Result<Entry, Refused> {
        if again {
            if let Some(there) = self.same(at, &hash)? {
                return Ok(there);
            }
        }
        self.add_file(at, hash, size as u64)
    }
}

/// `PUT …/batch`
pub async fn add(State(state): State<AppState>, who: Asker, Path(collection): Path<String>, body: Body) -> ApiResult<Value> {
    let (head, contents) = read(&whole(body).await?)?;
    let of = collection.clone();
    act(&state, &who, move |w| w.need(&of, Access::Edit).map(drop)).await?;
    to_the_end(async move {
        let _held = state.assets.disk.clone().read_owned().await;
        let of = state.clone();
        let hashes = blocking(move || {
            blobs::check_space(&of, contents.iter().map(|c| c.len() as u64).sum())?;
            blobs::keep_all(&of, &contents)
        });
        let hashes = hashes.await?;
        let done = act(&state, &who, move |w| {
            let mut hashes = hashes.into_iter();
            let mut next = || hashes.next().ok_or_else(ApiError::internal);
            let mut done = Vec::with_capacity(head.files.len());
            for file in head.files {
                let at = Place { collection: collection.clone(), parent: file.parent.filter(|p| !p.is_empty()), name: file.name, clash: file.exists };
                let hash = next()?;
                let beside = file.beside.map(|b| Ok::<_, ApiError>((next()?, b))).transpose()?;
                let (entry, mut answer) = told(w.add_one(&at, hash, file.size, head.again))?;
                if let (Some(entry), Some((hash, b))) = (entry, beside) {
                    let at = Place { parent: entry.parent, name: entry.name + &b.ending, clash: b.exists, ..at };
                    answer["beside"] = told(w.add_one(&at, hash, b.size, head.again))?.1;
                }
                done.push(answer);
            }
            Ok(done)
        });
        Ok(Json(json!({ "files": done.await? })))
    })
    .await
}
