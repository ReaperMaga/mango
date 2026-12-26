//! The one SQLite file (`mango-server.sqlite3`). Each module owns its tables and hands its schema to [`Db::open`].

use std::path::Path;
use std::sync::{Arc, Mutex};

use rusqlite::Connection;

pub const FILE: &str = "mango-server.sqlite3";

/// Only this user reads it: it holds GitHub's secrets. SQLite gives the files it makes beside it the same mode.
fn private(file: &Path) -> std::io::Result<()> {
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    std::fs::OpenOptions::new().append(true).create(true).mode(0o600).open(file)?;
    for end in ["", "-wal", "-shm"] {
        let mut name = file.as_os_str().to_owned();
        name.push(end);
        match std::fs::set_permissions(&name, std::fs::Permissions::from_mode(0o600)) {
            // The other two are there only while someone has it open, and may go at any moment.
            Err(e) if !end.is_empty() && e.kind() == std::io::ErrorKind::NotFound => {}
            other => other?,
        }
    }
    Ok(())
}

#[derive(Clone)]
pub struct Db(Arc<Mutex<Connection>>);

impl Db {
    /// Open (or make) the file and run every module's schema (`CREATE TABLE IF NOT EXISTS …`).
    pub fn open(file: &Path, schemas: &[&str]) -> Result<Self, String> {
        private(file).map_err(|e| format!("Could not open {}: {e}", file.display()))?;
        let conn = Connection::open(file).map_err(|e| format!("Could not open {}: {e}", file.display()))?;
        // The command line (`setup-code`, `backup`) opens the same file beside a running server.
        conn.busy_timeout(std::time::Duration::from_secs(10)).map_err(|e| e.to_string())?;
        conn.pragma_update(None, "journal_mode", "WAL").map_err(|e| e.to_string())?;
        conn.pragma_update(None, "foreign_keys", "ON").map_err(|e| e.to_string())?;
        for schema in schemas {
            conn.execute_batch(schema).map_err(|e| format!("Could not prepare the database: {e}"))?;
        }
        Ok(Self(Arc::new(Mutex::new(conn))))
    }

    /// Run `f` on the connection, off the async runtime.
    pub async fn run<T, F>(&self, f: F) -> Result<T, String>
    where
        T: Send + 'static,
        F: FnOnce(&mut Connection) -> Result<T, String> + Send + 'static,
    {
        let db = self.0.clone();
        tokio::task::spawn_blocking(move || f(&mut db.lock().unwrap_or_else(|e| e.into_inner())))
            .await
            .map_err(|e| format!("Background task failed: {e}"))?
    }

    /// The connection itself, for tests. Blocks: inside the server use [`Db::run`].
    #[cfg(test)]
    pub fn blocking<T>(&self, f: impl FnOnce(&mut Connection) -> Result<T, String>) -> Result<T, String> {
        f(&mut self.0.lock().unwrap_or_else(|e| e.into_inner()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn nobody_else_reads_the_database() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(FILE);
        let modes = || {
            let mut all: Vec<_> = std::fs::read_dir(dir.path()).unwrap().flatten().map(|e| (e.file_name(), e.metadata().unwrap().permissions().mode() & 0o777)).collect();
            all.sort();
            all
        };
        let schema = &["CREATE TABLE IF NOT EXISTS t (a)", "INSERT INTO t VALUES (1)"][..];
        let first = Db::open(&file, schema).unwrap();
        assert_eq!(modes().len(), 3, "the database, -wal and -shm");
        assert!(modes().iter().all(|(_, m)| *m == 0o600), "{:?}", modes());
        // One an older version left open to others, still in use.
        for (name, _) in modes() {
            std::fs::set_permissions(dir.path().join(name), std::fs::Permissions::from_mode(0o644)).unwrap();
        }
        let _second = Db::open(&file, schema).unwrap();
        assert!(modes().iter().all(|(_, m)| *m == 0o600), "{:?}", modes());
        drop(first);
    }
}
