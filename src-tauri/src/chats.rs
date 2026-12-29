//! Chat history: a SQLite file (`chats.sqlite3` in the app data folder).
//!
//! One row per chat, holding the chat as the frontend's JSON, so the frontend's `Thread` type stays
//! the single description of a chat and loading old data stays its job (`normalizeLoaded`). Saves
//! are incremental: the frontend sends only the chats that changed, and the ones it deleted.
//! The layout (tabs, panes) is one small JSON value in `meta`.
//!
//! A history grows to hundreds of MB, and one reply is one string in the webview, which cannot hold more than
//! about 512 MB. So no command returns all of it: `chats_index` lists the chats with their sizes, and the frontend
//! reads them by id in batches it keeps small (`chats_read`, `utils/chatLoad.ts`).
//!
//! The Orchestrator's runs (`stores/orchestrator.ts`) live beside the chats, in `orchestrations`: one row
//! per run, its JSON as the frontend wrote it (`normalizeOrchestration` reads it back), saved the same way.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

const FILE: &str = "chats.sqlite3";
const UI_KEY: &str = "ui";

#[derive(Default)]
pub struct ChatsState {
    db: Mutex<Option<Connection>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRow {
    pub id: String,
    pub project_path: String,
    pub updated_at: i64,
    /// The chat as JSON. Checked to be JSON before it is stored.
    pub data: String,
}

/// A saved chat without its content.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatEntry {
    pub id: String,
    /// The bytes of its JSON.
    pub size: i64,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatIndex {
    /// Every saved chat, in the order they were first saved.
    pub chats: Vec<ChatEntry>,
    /// The saved layout (JSON), or None before the first save.
    pub ui: Option<String>,
}

fn open(path: &Path) -> Result<Connection, String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    }
    let conn = Connection::open(path).map_err(|e| format!("Could not open the chat history ({}): {e}", path.display()))?;
    init(&conn).map_err(|e| format!("Could not prepare the chat history ({}): {e}", path.display()))?;
    Ok(conn)
}

fn init(conn: &Connection) -> rusqlite::Result<()> {
    // WAL: a save never blocks a read and survives a crash mid-write; NORMAL sync is safe with WAL.
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS threads (
             id           TEXT PRIMARY KEY,
             project_path TEXT NOT NULL,
             updated_at   INTEGER NOT NULL,
             data         TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS threads_project ON threads(project_path);
         CREATE TABLE IF NOT EXISTS orchestrations (
             id           TEXT PRIMARY KEY,
             project_path TEXT NOT NULL,
             updated_at   INTEGER NOT NULL,
             data         TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS meta (
             key   TEXT PRIMARY KEY,
             value TEXT NOT NULL
         );
         PRAGMA user_version = 1;",
    )
}

fn index(conn: &Connection) -> rusqlite::Result<ChatIndex> {
    // `octet_length` comes from the row's header: the chats themselves are not read.
    let mut stmt = conn.prepare("SELECT id, octet_length(data) FROM threads ORDER BY rowid")?;
    let chats = stmt.query_map([], |r| Ok(ChatEntry { id: r.get(0)?, size: r.get(1)? }))?.collect::<rusqlite::Result<Vec<_>>>()?;
    let ui = conn
        .query_row("SELECT value FROM meta WHERE key = ?1", [UI_KEY], |r| r.get::<_, String>(0))
        .optional()?;
    Ok(ChatIndex { chats, ui })
}

/// These chats' JSON, in the order asked for; ones that are gone are left out.
fn read(conn: &Connection, ids: &[String]) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare_cached("SELECT data FROM threads WHERE id = ?1")?;
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        if let Some(data) = stmt.query_row([id], |r| r.get::<_, String>(0)).optional()? {
            out.push(data);
        }
    }
    Ok(out)
}

fn save(conn: &mut Connection, upsert: &[ChatRow], remove: &[String], ui: Option<&str>) -> Result<(), String> {
    for row in upsert {
        if row.id.is_empty() || serde_json::from_str::<serde::de::IgnoredAny>(&row.data).is_err() {
            return Err(format!("Chat {:?} was not saved: its data is not valid JSON.", row.id));
        }
    }
    if let Some(ui) = ui {
        serde_json::from_str::<serde::de::IgnoredAny>(ui).map_err(|_| "The layout was not saved: it is not valid JSON.".to_string())?;
    }
    let fail = |e: rusqlite::Error| format!("Could not save the chat history: {e}");
    // One transaction: a save lands whole or not at all.
    let tx = conn.transaction().map_err(fail)?;
    {
        let mut put = tx
            .prepare_cached(
                "INSERT INTO threads (id, project_path, updated_at, data) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(id) DO UPDATE SET project_path = excluded.project_path,
                     updated_at = excluded.updated_at, data = excluded.data",
            )
            .map_err(fail)?;
        for row in upsert {
            put.execute(params![row.id, row.project_path, row.updated_at, row.data]).map_err(fail)?;
        }
        let mut del = tx.prepare_cached("DELETE FROM threads WHERE id = ?1").map_err(fail)?;
        for id in remove {
            del.execute([id]).map_err(fail)?;
        }
        if let Some(ui) = ui {
            tx.execute(
                "INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![UI_KEY, ui],
            )
            .map_err(fail)?;
        }
    }
    tx.commit().map_err(fail)
}

fn load_runs(conn: &Connection) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare("SELECT data FROM orchestrations ORDER BY rowid")?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Two kinds of runs share the table, told apart by `format`: teams (2; the oldest have none) and slices (3). A row keeps its kind,
/// a team's only gives way to a higher `revision`, and one of a newer Mango than this is neither written over nor deleted.
/// Which copy of a run of slices counts is decided by the one window that saves it (`utils/sliceSaves.ts`).
fn save_runs(conn: &mut Connection, upsert: &[ChatRow], remove: &[String]) -> Result<(), String> {
    for row in upsert {
        if row.id.is_empty() || serde_json::from_str::<serde::de::IgnoredAny>(&row.data).is_err() {
            return Err(format!("Orchestration {:?} was not saved: its data is not valid JSON.", row.id));
        }
    }
    let fail = |e: rusqlite::Error| format!("Could not save the orchestrations: {e}");
    let tx = conn.transaction().map_err(fail)?;
    {
        let mut put = tx
            .prepare_cached(
                "INSERT INTO orchestrations (id, project_path, updated_at, data) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(id) DO UPDATE SET project_path = excluded.project_path,
                     updated_at = excluded.updated_at, data = excluded.data
                 WHERE orchestrations.data = excluded.data OR
                     (json_extract(orchestrations.data, '$.format') IS NULL OR
                       (json_extract(orchestrations.data, '$.format') = 2 AND json_extract(excluded.data, '$.format') = 2
                        AND json_extract(excluded.data, '$.revision') > coalesce(json_extract(orchestrations.data, '$.revision'), 0)) OR
                       (json_extract(orchestrations.data, '$.format') = 3 AND json_extract(excluded.data, '$.format') = 3))",
            )
            .map_err(fail)?;
        for row in upsert {
            if put.execute(params![row.id, row.project_path, row.updated_at, row.data]).map_err(fail)? == 0 {
                return Err("A newer copy of the run exists. Reload Mango before continuing.".into());
            }
        }
        let mut del = tx.prepare_cached("DELETE FROM orchestrations WHERE id = ?1 AND coalesce(json_extract(data, '$.format'), 1) IN (1, 2, 3)").map_err(fail)?;
        for id in remove {
            del.execute([id]).map_err(fail)?;
        }
    }
    tx.commit().map_err(fail)
}

fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|d| d.join(FILE))
        .map_err(|e| format!("Could not locate the app data folder: {e}"))
}

/// Run `f` on the open database (opening it on first use), off the UI thread.
async fn with_db<T: Send + 'static>(
    app: AppHandle,
    f: impl FnOnce(&mut Connection) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<ChatsState>();
        let mut guard = state.db.lock().unwrap_or_else(|e| e.into_inner());
        if guard.is_none() {
            *guard = Some(open(&db_path(&app)?)?);
        }
        f(guard.as_mut().expect("opened above"))
    })
    .await
    .map_err(|e| format!("The chat history task failed: {e}"))?
}

/// Which chats are saved, how large each is, and the layout.
#[tauri::command]
pub async fn chats_index(app: AppHandle) -> Result<ChatIndex, String> {
    with_db(app, |c| index(c).map_err(|e| format!("Could not read the chat history: {e}"))).await
}

/// These chats, as the JSON the frontend stored. The caller keeps a batch small (see the top of this file).
#[tauri::command]
pub async fn chats_read(app: AppHandle, ids: Vec<String>) -> Result<Vec<String>, String> {
    with_db(app, move |c| read(c, &ids).map_err(|e| format!("Could not read the chat history: {e}"))).await
}

/// Save the chats that changed, delete the ones that are gone, and the layout when given.
#[tauri::command]
pub async fn chats_save(app: AppHandle, upsert: Vec<ChatRow>, remove: Vec<String>, ui: Option<String>) -> Result<(), String> {
    with_db(app, move |c| save(c, &upsert, &remove, ui.as_deref())).await
}

/// Every saved orchestration, as the JSON the frontend stored.
#[tauri::command]
pub async fn orchestrations_load(app: AppHandle) -> Result<Vec<String>, String> {
    with_db(app, |c| load_runs(c).map_err(|e| format!("Could not read the orchestrations: {e}"))).await
}

/// Save the orchestrations that changed and delete the removed ones, in one transaction.
#[tauri::command]
pub async fn orchestrations_save(app: AppHandle, upsert: Vec<ChatRow>, remove: Vec<String>) -> Result<(), String> {
    with_db(app, move |c| save_runs(c, &upsert, &remove)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(id: &str, data: &str) -> ChatRow {
        ChatRow { id: id.into(), project_path: "/p".into(), updated_at: 1, data: data.into() }
    }

    /// Every chat's JSON, as the frontend gets it: the index, then the chats it names.
    fn all(c: &Connection) -> Vec<String> {
        let ids: Vec<String> = index(c).unwrap().chats.into_iter().map(|e| e.id).collect();
        read(c, &ids).unwrap()
    }

    fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        c
    }

    #[test]
    fn saves_updates_and_deletes() {
        let mut c = mem();
        save(&mut c, &[row("a", r#"{"id":"a"}"#), row("b", r#"{"id":"b"}"#)], &[], Some(r#"{"tabs":[]}"#)).unwrap();
        save(&mut c, &[row("a", r#"{"id":"a","title":"x"}"#)], &["b".into()], None).unwrap();
        assert_eq!(all(&c), vec![r#"{"id":"a","title":"x"}"#.to_string()]);
        assert_eq!(index(&c).unwrap().ui.as_deref(), Some(r#"{"tabs":[]}"#));
    }

    #[test]
    fn rejects_bad_json_without_saving_anything() {
        let mut c = mem();
        let err = save(&mut c, &[row("a", "{}"), row("b", "{not json")], &[], None).unwrap_err();
        assert!(err.contains("\"b\""), "{err}");
        assert!(all(&c).is_empty());
    }

    #[test]
    fn empty_database_has_no_layout() {
        let snap = index(&mem()).unwrap();
        assert!(snap.chats.is_empty() && snap.ui.is_none());
    }

    #[test]
    fn lists_chats_with_their_size_and_reads_the_ones_asked_for() {
        let mut c = mem();
        // Sizes are bytes, not characters: they bound what one reply holds.
        let b = r#"{"id":"b","title":"ä"}"#;
        save(&mut c, &[row("a", r#"{"id":"a"}"#), row("b", b), row("c", "{}")], &[], None).unwrap();
        // Saved again: it keeps its place.
        save(&mut c, &[row("a", r#"{"id":"a","n":1}"#)], &[], None).unwrap();
        let sizes: Vec<_> = index(&c).unwrap().chats.into_iter().map(|e| (e.id, e.size)).collect();
        assert_eq!(sizes, [("a".to_string(), 16), ("b".to_string(), b.len() as i64), ("c".to_string(), 2)]);
        assert_eq!(read(&c, &["b".into(), "gone".into(), "a".into()]).unwrap(), [b, r#"{"id":"a","n":1}"#]);
        assert!(read(&c, &[]).unwrap().is_empty());
    }

    #[test]
    fn protects_newer_run_formats_and_revisions() {
        let mut c = mem();
        let original = r#"{"id":"run","format":2,"revision":3}"#;
        save_runs(&mut c, &[row("run", original)], &[]).unwrap();
        assert!(save_runs(&mut c, &[row("run", r#"{"id":"run"}"#)], &[]).is_err());
        assert!(save_runs(&mut c, &[row("run", r#"{"id":"run","format":2,"revision":2}"#)], &[]).is_err());
        assert_eq!(load_runs(&c).unwrap(), [original]);
        save_runs(&mut c, &[row("newer", r#"{"id":"newer","format":4}"#)], &[]).unwrap();
        assert!(save_runs(&mut c, &[row("newer", r#"{"id":"newer","format":3,"seq":9}"#)], &[]).is_err());
        save_runs(&mut c, &[], &["newer".into()]).unwrap();
        assert_eq!(load_runs(&c).unwrap().len(), 2);
    }

    #[test]
    fn runs_of_slices_are_saved_again_and_deleted() {
        let mut c = mem();
        let slices = |seq: u32| format!(r#"{{"id":"s","format":3,"seq":{seq}}}"#);
        save_runs(&mut c, &[row("s", &slices(0)), row("team", r#"{"id":"team","format":2,"revision":1}"#)], &[]).unwrap();
        for seq in [1, 2, 2] {
            save_runs(&mut c, &[row("s", &slices(seq))], &[]).unwrap();
            assert_eq!(load_runs(&c).unwrap()[0], slices(seq));
        }
        // Each keeps its kind.
        assert!(save_runs(&mut c, &[row("s", r#"{"id":"s","format":2,"revision":9}"#)], &[]).is_err());
        assert!(save_runs(&mut c, &[row("team", r#"{"id":"team","format":3,"seq":9}"#)], &[]).is_err());
        assert_eq!(load_runs(&c).unwrap()[0], slices(2));
        save_runs(&mut c, &[], &["s".into()]).unwrap();
        assert_eq!(load_runs(&c).unwrap().len(), 1);
    }

    #[test]
    fn saves_updates_and_deletes_orchestrations_beside_the_chats() {
        let mut c = mem();
        save(&mut c, &[row("a", r#"{"id":"a"}"#)], &[], None).unwrap();
        save_runs(&mut c, &[row("o1", r#"{"id":"o1"}"#), row("o2", r#"{"id":"o2"}"#)], &[]).unwrap();
        save_runs(&mut c, &[row("o1", r#"{"id":"o1","title":"x"}"#)], &["o2".into()]).unwrap();
        assert_eq!(load_runs(&c).unwrap(), vec![r#"{"id":"o1","title":"x"}"#.to_string()]);
        // The chats are their own table.
        assert_eq!(all(&c), vec![r#"{"id":"a"}"#.to_string()]);
        let err = save_runs(&mut c, &[row("o3", "{}"), row("o4", "[nope")], &[]).unwrap_err();
        assert!(err.contains("\"o4\""), "{err}");
        assert_eq!(load_runs(&c).unwrap().len(), 1);
    }

    #[test]
    fn reopens_a_file() {
        let dir = std::env::temp_dir().join(format!("mango-chats-{}", uuid::Uuid::new_v4()));
        let path = dir.join(FILE);
        save(&mut open(&path).unwrap(), &[row("a", "{}")], &[], None).unwrap();
        assert_eq!(all(&open(&path).unwrap()).len(), 1);
        let _ = std::fs::remove_dir_all(dir);
    }
}
