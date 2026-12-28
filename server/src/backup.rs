//! Copies of the database, once a day, when asked and before an update changes it. Seven of each are kept, in `backups/` in the data folder.
//!
//! Only the database: not Lore's store, not the files in the asset collections, and not the SSH key, the list of environments or the certificate beside it.

use std::path::{Path, PathBuf};
use std::time::Duration;

use axum::extract::State;
use axum::routing::get;
use axum::{Json, Router};
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;

use crate::api::ApiResult;
use crate::auth::Admin;
use crate::state::AppState;

const KEPT: usize = 7;
const DAY_MS: i64 = 24 * 60 * 60 * 1000;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backup {
    name: String,
    size: u64,
    created_at: i64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Why {
    Daily,
    Asked,
    /// A newer version is about to be installed, or to change the tables.
    Update,
    /// An update was taken back, and with it what the newer version had changed.
    Undone,
}

impl Why {
    fn prefix(self) -> &'static str {
        match self {
            Why::Daily => "daily-",
            Why::Asked => "manual-",
            Why::Update => "update-",
            Why::Undone => "undone-",
        }
    }
}

fn folder(data_dir: &Path) -> PathBuf {
    data_dir.join("backups")
}

/// The copies there are, newest first.
pub fn list(data_dir: &Path) -> Vec<Backup> {
    let entries = std::fs::read_dir(folder(data_dir)).into_iter().flatten().flatten();
    let mut all: Vec<Backup> = entries
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let ours = [Why::Daily, Why::Asked, Why::Update, Why::Undone].iter().any(|w| name.starts_with(w.prefix())) && name.ends_with(".sqlite3");
            let meta = e.metadata().ok().filter(|m| ours && m.is_file())?;
            let created = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?;
            Some(Backup { name, size: meta.len(), created_at: created.as_millis() as i64 })
        })
        .collect();
    all.sort_by(|a, b| (b.created_at, &b.name).cmp(&(a.created_at, &a.name)));
    all
}

/// Copy the database as it is at this moment, beside whoever is using it, and forget the oldest copies.
pub fn make(data_dir: &Path, why: Why) -> Result<String, String> {
    let dir = folder(data_dir);
    crate::files::private_dir(&dir)?;
    let failed = |e: rusqlite::Error| format!("Could not copy the database: {e}");
    let db = data_dir.join(crate::db::FILE);
    // A connection of its own: the server goes on writing meanwhile.
    let c = Connection::open_with_flags(&db, OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX).map_err(failed)?;
    c.busy_timeout(Duration::from_secs(30)).map_err(failed)?;
    let when: String = c.query_row("SELECT strftime('%Y%m%d-%H%M%S', 'now')", [], |r| r.get(0)).map_err(failed)?;
    let name = format!("{}{when}.sqlite3", why.prefix());
    let unfinished = dir.join(format!(".{name}.new"));
    // Made first, readable by this user alone; SQLite takes an empty file.
    crate::files::write_private(&unfinished, b"")?;
    let copied = c
        .execute("VACUUM INTO ?1", [unfinished.to_string_lossy()])
        .map_err(failed)
        .and_then(|_| std::fs::File::open(&unfinished).and_then(|f| f.sync_all()).map_err(|e| e.to_string()))
        .and_then(|()| std::fs::rename(&unfinished, dir.join(&name)).map_err(|e| e.to_string()));
    if let Err(e) = copied {
        let _ = std::fs::remove_file(&unfinished);
        return Err(e);
    }
    for old in list(data_dir).iter().filter(|b| b.name.starts_with(why.prefix())).skip(KEPT) {
        let _ = std::fs::remove_file(dir.join(&old.name));
    }
    Ok(name)
}

/// After an update was taken back, with the server stopped: when a newer version changed the database, put the newest copy in its
/// place that this version can read. Answers which.
pub fn go_back(data_dir: &Path) -> Result<Option<String>, String> {
    let (db, schemas) = (data_dir.join(crate::db::FILE), AppState::schemas());
    if crate::db::can_read(&db, &schemas)? {
        return Ok(None);
    }
    let readable = |b: &Backup| crate::db::can_read(&folder(data_dir).join(&b.name), &schemas).unwrap_or(false);
    let copy = list(data_dir).into_iter().find(readable).ok_or("There is no copy of the database from before the update.")?;
    // What was written meanwhile is not lost.
    make(data_dir, Why::Undone)?;
    let failed = |e: std::io::Error| format!("Could not put the copy {} back: {e}", copy.name);
    let new = data_dir.join(format!(".{}.new", crate::db::FILE));
    crate::files::write_private(&new, b"")?;
    std::fs::copy(folder(data_dir).join(&copy.name), &new).and_then(|_| std::fs::File::open(&new)?.sync_all()).map_err(failed)?;
    // What SQLite still has beside the old file must not be taken for the new one's.
    for end in ["-wal", "-shm"] {
        match std::fs::remove_file(data_dir.join(format!("{}{end}", crate::db::FILE))) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(failed(e)),
            _ => {}
        }
    }
    std::fs::rename(&new, &db).map_err(failed)?;
    Ok(Some(copy.name))
}

/// Whether the last daily copy is a day old.
fn due(all: &[Backup], now: i64) -> bool {
    // A little less than a day, so looking every hour does not make it an hour later each day.
    all.iter().find(|b| b.name.starts_with(Why::Daily.prefix())).is_none_or(|b| now - b.created_at > DAY_MS - 30 * 60 * 1000)
}

/// Look every hour whether it is time.
pub fn start(state: &AppState) {
    let state = state.clone();
    tokio::spawn(async move {
        loop {
            let dir = state.config.data_dir.clone();
            let work = tokio::task::spawn_blocking(move || if due(&list(&dir), crate::auth::now_ms()) { make(&dir, Why::Daily).map(Some) } else { Ok(None) });
            match work.await {
                Ok(Ok(Some(name))) => println!("Copied the database to backups/{name}"),
                Ok(Err(e)) => eprintln!("The daily backup failed: {e}"),
                _ => {}
            }
            tokio::select! {
                () = state.shutdown.cancelled() => return,
                () = tokio::time::sleep(Duration::from_secs(60 * 60)) => {}
            }
        }
    });
}

pub fn router() -> Router<AppState> {
    Router::new().route("/api/backups", get(all).post(now))
}

async fn all(_: Admin, State(state): State<AppState>) -> ApiResult<Vec<Backup>> {
    let dir = state.config.data_dir.clone();
    Ok(Json(tokio::task::spawn_blocking(move || list(&dir)).await.map_err(|e| e.to_string())?))
}

async fn now(_: Admin, State(state): State<AppState>) -> ApiResult<Vec<Backup>> {
    // One at a time: two in the same second would be the same file.
    static ONE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _one = ONE.lock().await;
    let dir = state.config.data_dir.clone();
    let made = tokio::task::spawn_blocking(move || make(&dir, Why::Asked).map(|_| list(&dir))).await.map_err(|e| e.to_string())??;
    Ok(Json(made))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::Server;
    use std::os::unix::fs::PermissionsExt;

    #[tokio::test]
    async fn a_copy_is_whole_private_and_for_admins() {
        let s = Server::new();
        let (ada, mia) = (s.person("ada", "Ada", "admin"), s.person("mia", "Mia", "member"));
        for method in ["GET", "POST"] {
            assert_eq!(s.ask(&s.browser(&mia), method, "/api/backups", "").await.0, 403);
        }
        let ada = s.browser(&ada);
        assert_eq!(s.ask(&ada, "GET", "/api/backups", "").await.1, serde_json::json!([]));
        let (_, made) = s.ask(&ada, "POST", "/api/backups", "").await;
        let name = made[0]["name"].as_str().unwrap();
        assert!(name.starts_with("manual-") && made[0]["size"].as_u64().unwrap() > 4096);
        let file = folder(&s.state.config.data_dir).join(name);
        assert_eq!(std::fs::metadata(&file).unwrap().permissions().mode() & 0o777, 0o600);
        let people: i64 = Connection::open(&file).unwrap().query_row("SELECT COUNT(*) FROM people", [], |r| r.get(0)).unwrap();
        assert_eq!(people, 2);
    }

    #[test]
    fn a_taken_back_update_leaves_a_database_this_version_reads() {
        let dir = tempfile::tempdir().unwrap();
        let dir = dir.path();
        let open = || crate::db::Db::open(&dir.join(crate::db::FILE), &AppState::schemas(), || Ok(())).map(drop);
        let sql = |sql: &str| Connection::open(dir.join(crate::db::FILE)).unwrap().execute_batch(sql).unwrap();
        let people = |file: &Path| -> i64 { Connection::open(file).unwrap().query_row("SELECT COUNT(*) FROM people", [], |r| r.get(0)).unwrap() };
        let add = |id: &str| sql(&format!("INSERT INTO people (id, handle, name, role, password, via, created_at) VALUES ('{id}', '{id}', '{id}', 'member', 'x', 'invite', 1)"));
        open().unwrap();
        add("ada");
        assert_eq!(go_back(dir), Ok(None));
        let before = make(dir, Why::Update).unwrap();
        // What a newer version does: another step, and someone new. The connection stays open, so there is a -wal.
        let newer = Connection::open(dir.join(crate::db::FILE)).unwrap();
        newer.execute_batch("UPDATE schema_versions SET version = version + 1 WHERE module = 'auth'").unwrap();
        add("mia");
        let of_the_newer = make(dir, Why::Asked).unwrap();
        assert!(open().is_err());
        drop(newer);

        assert_eq!(go_back(dir), Ok(Some(before)));
        open().unwrap();
        assert_eq!(people(&dir.join(crate::db::FILE)), 1);
        assert_eq!(std::fs::metadata(dir.join(crate::db::FILE)).unwrap().permissions().mode() & 0o777, 0o600);
        let undone = list(dir).into_iter().find(|b| b.name.starts_with("undone-")).unwrap();
        assert_eq!(people(&folder(dir).join(undone.name)), 2);
        assert!(list(dir).iter().any(|b| b.name == of_the_newer));
        assert_eq!(go_back(dir), Ok(None));
    }

    #[test]
    fn seven_of_each_are_kept() {
        let s = Server::new();
        let dir = &s.state.config.data_dir;
        crate::files::private_dir(&folder(dir)).unwrap();
        let old = std::time::SystemTime::now() - Duration::from_secs(3 * 24 * 60 * 60);
        for i in 0..9 {
            for w in ["daily", "manual"] {
                let f = std::fs::File::create(folder(dir).join(format!("{w}-2020010{i}-000000.sqlite3"))).unwrap();
                f.set_modified(old + Duration::from_secs(i)).unwrap();
            }
        }
        std::fs::write(folder(dir).join("mine.txt"), "x").unwrap();
        let now = crate::auth::now_ms();
        assert!(due(&list(dir), now));
        let made = make(dir, Why::Daily).unwrap();
        assert!(!due(&list(dir), now));
        let all = list(dir);
        assert_eq!(all[0].name, made);
        assert_eq!((all.iter().filter(|b| b.name.starts_with("daily-")).count(), all.len()), (7, 16));
        assert!(!all.iter().any(|b| b.name == "daily-20200102-000000.sqlite3"));
        assert!(folder(dir).join("mine.txt").is_file());
    }
}
