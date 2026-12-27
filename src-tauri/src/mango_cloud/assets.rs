//! The server's asset collections (`/api/assets`): a token of the plugin's own, and downloads straight to the disk, which the
//! page could only do by holding whole files in memory.

use tauri::{AppHandle, Manager, State};

use super::*;
use crate::assets::{said, saved, AssetsState, Beside, Between, Job, Target, PIECE};

/// A server that sends nothing for this long is not sending any more.
const STALLED: Duration = Duration::from_secs(60);
const LOOK_EVERY: Duration = Duration::from_millis(100);

/// The answer the server gave last, for every window: a new token ends the one before, so each asking for its own would
/// put the others out. In memory only.
#[derive(Default)]
pub(super) struct AssetAccess(tauri::async_runtime::Mutex<Option<Given>>);

struct Given {
    to: Who,
    answer: Value,
}

/// The server, the person and the sign-in a token was made for.
#[derive(Clone, PartialEq)]
pub(super) struct Who(String, String, String);

impl From<&Saved> for Who {
    fn from(s: &Saved) -> Self {
        Who(s.url.clone(), s.me.id.clone(), s.device_id.clone())
    }
}

impl AssetAccess {
    /// What is kept for `to`, unless its token is the `refused` one: then what `ask` gets. One at a time, so a window that
    /// asks meanwhile waits for that answer and has it too.
    pub(super) async fn get<E>(&self, to: Who, refused: Option<&str>, ask: impl std::future::Future<Output = Result<Value, E>>) -> Result<Value, E> {
        let mut kept = self.0.lock().await;
        if let Some(given) = kept.as_ref().filter(|g| g.to == to && g.answer["token"].as_str() != refused) {
            return Ok(given.answer.clone());
        }
        *kept = None;
        let answer = ask.await?;
        *kept = Some(Given { to, answer: answer.clone() });
        Ok(answer)
    }

    pub(super) async fn forget(&self) {
        *self.0.lock().await = None;
    }
}

/// An address and a token for the Asset Browser plugin: the server's own for this person and computer, revoked with it.
/// `refused`: the token that did not work any more.
#[tauri::command]
pub async fn mango_cloud_assets(app: AppHandle, state: State<'_, MangoCloudState>, refused: Option<String>) -> Result<Value, String> {
    let at = app.clone();
    let saved = blocking(move || connected(&at)).await?;
    let ask = async { Http::of(&app).await?.0.access("/api/assets/token").await };
    Ok(state.assets.get(Who::from(&saved), refused.as_deref(), ask).await?)
}

/// Downloads version `version` of file `entry` to `name` in the folder `to`, which is in `project` when there is one.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn mango_cloud_asset_save(
    app: AppHandle,
    job_id: String,
    entry: String,
    version: String,
    to: String,
    name: String,
    replace: bool,
    project: Option<String>,
) -> Result<&'static str, String> {
    let job = app.state::<AssetsState>().jobs.start(&app, &job_id);
    let path = file_path(&entry, &version).ok_or("That is not a file of a collection.")?;
    let (http, _) = Http::of(&app).await?;
    let to = Target::of(&app, to, project)?;
    if !matches!(to, Target::Env { .. }) {
        return save(&http, &job, &path, to, name, replace).await.map(said);
    }
    // Through this computer's disk: only this one is signed in to the server, and the file can be larger than the memory.
    let between = Between::new(&app)?;
    let file = fetch(&http, &job, &path, between.file()?).await?;
    blocking(move || {
        let result = to.take(&job, &file.keep()?, &name, &name, replace);
        drop(between);
        result.map(said)
    })
    .await
}

pub(super) fn file_path(entry: &str, version: &str) -> Option<String> {
    (plain_id(entry) && plain_id(version)).then(|| format!("/api/assets/files/{entry}/{version}"))
}

/// False: the name is taken, and nothing was written.
pub(super) async fn save(http: &Http, job: &Job, path: &str, to: Target, name: String, replace: bool) -> Result<bool, String> {
    // The place first: a taken name costs no download.
    let new = match blocking(move || to.beside(&name, replace)).await {
        Ok(new) => new,
        Err(e) => return saved(Err(e)),
    };
    let new = fetch(http, job, path, new).await?;
    saved(blocking(move || new.keep()).await)
}

async fn fetch(http: &Http, job: &Job, path: &str, mut new: Beside) -> Result<Beside, String> {
    let cut = || format!("{}'s answer was cut off.", http.host());
    // The client's own limit is for short answers; a large file may take hours, as long as it keeps coming.
    let send = http.request(Method::GET, path).timeout(Duration::from_secs(7 * 24 * 3600)).send();
    let mut res = until(job, send).await?.ok_or_else(|| format!("{} did not answer in time.", http.host()))?.map_err(|e| http.unreachable(&e))?;
    if res.status() != StatusCode::OK {
        let status = res.status();
        let bytes = http.short(&mut res).await?;
        return Err(http.refused(status, &bytes).into());
    }
    let total = res.content_length().unwrap_or(0);
    let mut done = 0;
    let mut piece = Vec::with_capacity(PIECE);
    loop {
        let chunk = until(job, res.chunk()).await?.ok_or_else(cut)?.map_err(|_| cut())?;
        let end = chunk.is_none();
        if let Some(chunk) = chunk {
            done += chunk.len() as u64;
            piece.extend_from_slice(&chunk);
        }
        if piece.len() >= PIECE || end {
            (new, piece) = blocking(move || {
                new.write(&piece)?;
                piece.clear();
                Ok((new, piece))
            })
            .await?;
        }
        if end {
            break;
        }
        job.at(done, total);
    }
    if total != 0 && done != total {
        return Err(cut());
    }
    job.go_on()?;
    Ok(new)
}

/// Waits for `work`, looking now and then whether the job was cancelled. None: nothing came for too long.
async fn until<T>(job: &Job, work: impl std::future::Future<Output = T>) -> Result<Option<T>, String> {
    tokio::pin!(work);
    let since = Instant::now();
    loop {
        job.go_on()?;
        tokio::select! {
            done = &mut work => return Ok(Some(done)),
            _ = tokio::time::sleep(LOOK_EVERY) => if since.elapsed() > STALLED { return Ok(None) },
        }
    }
}
