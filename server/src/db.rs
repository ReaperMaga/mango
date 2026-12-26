//! The one SQLite file (`mango-server.sqlite3`). Each module owns its tables and hands its schema to [`Db::open`].

use std::path::Path;
use std::sync::{Arc, Mutex};

use rusqlite::Connection;

#[derive(Clone)]
pub struct Db(Arc<Mutex<Connection>>);

impl Db {
    /// Open (or make) the file and run every module's schema (`CREATE TABLE IF NOT EXISTS …`).
    pub fn open(file: &Path, schemas: &[&str]) -> Result<Self, String> {
        let conn = Connection::open(file).map_err(|e| format!("Could not open {}: {e}", file.display()))?;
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
}
