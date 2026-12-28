//! The Asset Browser's collections on this computer (`assets_*`): folders of files the person chose, or ones Mango made in
//! its data folder. The plugin (`plugins/asset-browser`) shows them beside the ones a Mango Cloud keeps.
//!
//! - `folders.rs`: the list of collections (`asset-folders.json`). A collection is its folder; nothing of Mango's is in it.
//! - `tree.rs`: what is in one: every path is confined to it, acts on the entry itself and never replaces silently.
//! - `looks.rs`: what was found out by opening a file (a thumbnail, its size): a cache, in SQLite.
//! - `guids.rs`: which file has an id that Unity's prefabs and materials name.
//! - `target.rs`: where a file is saved: a folder of the person's, or one in a project, also in a remote environment.
//! - `copy.rs`: copying in and out, with progress and a way to stop; `mango_cloud/assets.rs` downloads with it too.
//! - `write.rs`: files whose bytes come from the page (unpacked, pasted).

mod copy;
mod folders;
mod guids;
mod looks;
mod target;
#[cfg(test)]
mod tests;
mod tree;
mod write;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;
use tauri::ipc::Response;
use tauri::{AppHandle, Manager, State};

pub(crate) use copy::{said, saved, Beside, Job, Jobs, PIECE};
pub(crate) use target::{Between, Target};

use crate::file_ops::{failed, show};
use crate::git::blocking;
use crate::trash_bin::move_to_trash;
use folders::{absolute, Folders, Saved};
use guids::Guids;
use looks::Looks;

#[derive(Default)]
pub struct AssetsState {
    folders: Folders,
    looks: Looks,
    guids: Guids,
    writes: write::Writes,
    pub(crate) jobs: Jobs,
}

/// `AssetFolder` in ipc.ts.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetFolder {
    id: String,
    name: String,
    dir: String,
    managed: bool,
    missing: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Look {
    info: Value,
    thumb: bool,
}

/// `AssetFile` in ipc.ts.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetFile {
    path: String,
    dir: bool,
    size: u64,
    modified_ms: u64,
    look: Option<Look>,
}

#[derive(Debug, Serialize)]
pub struct Listing {
    files: Vec<AssetFile>,
    more: bool,
}

#[derive(Debug, Clone, serde::Deserialize)]
pub struct Move {
    from: String,
    to: String,
}

/// A file outside the collections, dropped or picked. `folder`: the ones above it that come along.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Outside {
    path: String,
    name: String,
    folder: String,
    size: u64,
}

#[derive(Debug, Serialize)]
pub struct OutsideList {
    files: Vec<Outside>,
    more: bool,
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| format!("Could not locate the app data folder: {e}"))
}

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_cache_dir().map_err(|e| format!("Could not locate the cache folder: {e}"))
}

fn looks_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(cache_dir(app)?.join(looks::FILE))
}

/// The folder of collection `id`, links resolved.
fn root(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    let saved = app.state::<AssetsState>().folders.find(&data_dir(app)?, id)?;
    tree::root(Path::new(&saved.dir))
}

/// Looks are a cache: when it fails, thumbnails are made again, and what was asked for is still done.
fn cached(result: Result<(), String>) {
    if let Err(e) = result {
        eprintln!("asset looks: {e}");
    }
}

#[tauri::command]
pub async fn assets_folders(app: AppHandle) -> Result<Vec<AssetFolder>, String> {
    blocking(move || {
        let list = app.state::<AssetsState>().folders.all(&data_dir(&app)?)?;
        Ok(list.into_iter().map(Saved::shown).collect())
    })
    .await
}

#[tauri::command]
pub async fn assets_folder_add(app: AppHandle, name: String, dir: Option<String>) -> Result<AssetFolder, String> {
    blocking(move || app.state::<AssetsState>().folders.add(&data_dir(&app)?, &name, dir.as_deref()).map(Saved::shown)).await
}

#[tauri::command]
pub async fn assets_folder_rename(app: AppHandle, id: String, name: String) -> Result<AssetFolder, String> {
    blocking(move || app.state::<AssetsState>().folders.rename(&data_dir(&app)?, &id, &name).map(Saved::shown)).await
}

#[tauri::command]
pub async fn assets_folder_remove(app: AppHandle, id: String, files: bool) -> Result<(), String> {
    blocking(move || {
        let state = app.state::<AssetsState>();
        state.folders.remove(&data_dir(&app)?, &id, files, move_to_trash)?;
        cached(looks_file(&app).and_then(|f| state.looks.with(&f, |c| looks::forget(c, &id))));
        state.guids.forget(&id);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn assets_list(app: AppHandle, id: String) -> Result<Listing, String> {
    blocking(move || {
        let (mut files, more) = tree::list(&root(&app, &id)?, tree::MAX_FILES)?;
        // Without the cache the files are still there to see.
        cached(looks_file(&app).and_then(|f| app.state::<AssetsState>().looks.with(&f, |c| looks::fill(c, &id, &mut files, !more))));
        Ok(Listing { files, more })
    })
    .await
}

#[tauri::command]
pub async fn assets_make_folder(app: AppHandle, id: String, path: String) -> Result<(), String> {
    blocking(move || tree::make_folders(&root(&app, &id)?, &path).map(|_| ())).await
}

#[tauri::command]
pub async fn assets_move(app: AppHandle, id: String, moves: Vec<Move>) -> Result<(), String> {
    blocking(move || {
        tree::move_all(&root(&app, &id)?, &moves)?;
        cached(looks_file(&app).and_then(|f| app.state::<AssetsState>().looks.with(&f, |c| looks::moved(c, &id, &moves))));
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn assets_delete(app: AppHandle, id: String, paths: Vec<String>) -> Result<(), String> {
    blocking(move || tree::delete(&root(&app, &id)?, &paths, move_to_trash)).await
}

#[tauri::command]
pub async fn assets_copy_in(app: AppHandle, job_id: String, id: String, source: String, path: String, replace: bool) -> Result<AssetFile, String> {
    let job = app.state::<AssetsState>().jobs.start(&app, &job_id);
    blocking(move || copy::copy_in(&job, &root(&app, &id)?, &source, &path, replace)).await
}

/// One piece of a file, packed as `write.rs` says: null, or the file after its last piece.
#[tauri::command]
pub async fn assets_write(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Option<AssetFile>, String> {
    let packed = write::bytes(request.body())?;
    blocking(move || {
        let (head, piece) = write::unpack(&packed)?;
        app.state::<AssetsState>().writes.piece(&root(&app, &head.id)?, head, piece)
    })
    .await
}

/// `project`: `to` is a folder in it, and nothing leads out of it.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn assets_save(
    app: AppHandle,
    job_id: String,
    id: String,
    path: String,
    to: String,
    name: String,
    replace: bool,
    project: Option<String>,
) -> Result<&'static str, String> {
    let job = app.state::<AssetsState>().jobs.start(&app, &job_id);
    blocking(move || copy::save(&job, &root(&app, &id)?, &path, Target::of(&app, to, project)?, &name, replace).map(said)).await
}

/// Raw bytes, so the page gets an `ArrayBuffer` and no base64.
#[tauri::command]
pub async fn assets_read(app: AppHandle, id: String, path: String, at: u64, length: u64) -> Result<Response, String> {
    blocking(move || {
        let file = tree::file(&root(&app, &id)?, &path)?;
        copy::read(&file, &path, at, length).map(Response::new)
    })
    .await
}

#[tauri::command]
pub async fn assets_look_put(
    app: AppHandle,
    id: String,
    path: String,
    size: u64,
    modified_ms: u64,
    info: Value,
    thumb: Option<String>,
) -> Result<(), String> {
    blocking(move || {
        let look = looks::check(&info, thumb.as_deref())?;
        // Changed meanwhile: what was seen is of a file that is no more.
        if tree::stamp(&root(&app, &id)?, &path) != Some((size, modified_ms)) {
            return Ok(());
        }
        app.state::<AssetsState>().looks.with(&looks_file(&app)?, |c| looks::put(c, &id, &path, (size, modified_ms), &look))
    })
    .await
}

#[tauri::command]
pub async fn assets_thumbs(app: AppHandle, id: String, paths: Vec<String>) -> Result<Response, String> {
    blocking(move || {
        if paths.len() > looks::MAX_THUMBS {
            return Err(format!("At most {} thumbnails can be read at once.", looks::MAX_THUMBS));
        }
        let root = root(&app, &id)?;
        let now: Vec<_> = paths.into_iter().filter_map(|p| tree::stamp(&root, &p).map(|s| (p, s))).collect();
        app.state::<AssetsState>().looks.with(&looks_file(&app)?, |c| looks::pack(c, &id, &now)).map(Response::new)
    })
    .await
}

#[tauri::command]
pub async fn assets_guids(app: AppHandle, id: String, guids: Vec<String>) -> Result<BTreeMap<String, Vec<String>>, String> {
    blocking(move || app.state::<AssetsState>().guids.find(&id, &root(&app, &id)?, &guids)).await
}

#[tauri::command]
pub async fn assets_reveal(app: AppHandle, id: String, path: Option<String>) -> Result<(), String> {
    blocking(move || {
        let root = root(&app, &id)?;
        match path.filter(|p| !p.is_empty()) {
            Some(p) => show(&tree::existing(&root, &p)?.0, false),
            None => show(&root, true),
        }
    })
    .await
}

#[tauri::command]
pub async fn assets_outside(paths: Vec<String>) -> Result<OutsideList, String> {
    blocking(move || {
        let (files, more) = tree::outside(&paths, tree::MAX_OUTSIDE)?;
        Ok(OutsideList { files, more })
    })
    .await
}

#[tauri::command]
pub async fn assets_outside_read(path: String, at: u64, length: u64) -> Result<Response, String> {
    blocking(move || {
        let file = absolute(&path)?;
        let meta = std::fs::metadata(&file).map_err(|e| failed(&format!("read {path}"), &e))?;
        // Anything else (a pipe, a device) might never end.
        if !meta.is_file() {
            return Err(format!("{path} is not a file."));
        }
        copy::read(&file, &path, at, length).map(Response::new)
    })
    .await
}

#[tauri::command]
pub async fn assets_cancel(state: State<'_, AssetsState>, job_id: String) -> Result<(), String> {
    state.jobs.cancel(&job_id);
    state.writes.cancel(&job_id);
    Ok(())
}
