//! The one SQLite file (`mango-cloud.sqlite3`). Each module owns its tables and hands its [`Schema`] to [`Db::open`].
//!
//! A schema is a list of steps, and the file remembers how many of each module's it has had. To change tables that are out
//! there, add a step to the end of the list; a step that was in a release is never edited, moved or taken out, or files made
//! with it would stay as they were.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

use rusqlite::{Connection, OpenFlags, TransactionBehavior};

pub const FILE: &str = "mango-cloud.sqlite3";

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

/// One module's tables, as the steps that make them out of nothing.
pub struct Schema {
    /// What the file knows the module by: never change it.
    pub module: &'static str,
    /// SQL, run once each and in order. Foreign keys are not enforced meanwhile (a table can be made anew under its old name),
    /// but all of them must hold at the end.
    pub steps: &'static [&'static str],
}

/// How many steps of each module the file has had.
const VERSIONS: &str = "CREATE TABLE IF NOT EXISTS schema_versions (module TEXT PRIMARY KEY, version INTEGER NOT NULL) WITHOUT ROWID";

fn steps_had(c: &Connection) -> rusqlite::Result<HashMap<String, usize>> {
    c.prepare("SELECT module, version FROM schema_versions")?.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect()
}

fn is_newer(had: &HashMap<String, usize>, schemas: &[&Schema]) -> bool {
    let known = |module: &str| schemas.iter().find(|s| s.module == module).map_or(0, |s| s.steps.len());
    had.iter().any(|(module, version)| *version > known(module))
}

/// Whether a version with these schemas can go on with the file: it is a database of ours, and no newer version changed it.
pub fn can_read(file: &Path, schemas: &[&Schema]) -> Result<bool, String> {
    let failed = |e: rusqlite::Error| format!("Could not read {}: {e}", file.display());
    let c = Connection::open_with_flags(file, OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX).map_err(failed)?;
    Ok(!is_newer(&steps_had(&c).map_err(failed)?, schemas))
}

/// Bring the file up to these schemas: every step it has not had, all of them or none. `copy` runs first when there is something to
/// lose, and nothing changes if it fails. A file a newer version has changed is refused as it is.
fn update(conn: &mut Connection, schemas: &[&Schema], copy: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
    let failed = |e: rusqlite::Error| format!("Could not prepare the database: {e}");
    conn.pragma_update(None, "foreign_keys", "OFF").map_err(failed)?;
    // Held from the first look on: the command line may open the same file at this moment.
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(failed)?;
    tx.execute_batch(VERSIONS).map_err(failed)?;
    let had = steps_had(&tx).map_err(failed)?;
    if is_newer(&had, schemas) {
        return Err("A newer Mango Cloud has used this database, and this version can't read it. Install the newer version again, or put \
                    back a copy from before the update."
            .into());
    }
    let missing: Vec<_> = schemas.iter().map(|s| (*s, had.get(s.module).copied().unwrap_or(0))).filter(|(s, at)| *at < s.steps.len()).collect();
    if missing.is_empty() {
        return Ok(());
    }
    if !had.is_empty() {
        copy()?;
    }
    for (schema, at) in missing {
        for (n, step) in schema.steps.iter().enumerate().skip(at) {
            tx.execute_batch(step).map_err(|e| format!("Could not update the database ({} {}): {e}", schema.module, n + 1))?;
        }
        tx.execute("INSERT OR REPLACE INTO schema_versions (module, version) VALUES (?1, ?2)", (schema.module, schema.steps.len())).map_err(failed)?;
    }
    if tx.prepare("PRAGMA foreign_key_check").and_then(|mut s| s.exists([])).map_err(failed)? {
        return Err("Could not update the database: something in it would point at what is no longer there. Nothing was changed.".into());
    }
    tx.commit().map_err(failed)
}

#[derive(Clone)]
pub struct Db(Arc<Mutex<Connection>>);

impl Db {
    /// Open (or make) the file and give it every module's tables as this version has them. `copy` keeps a copy of the file
    /// before one an older version made is changed.
    pub fn open(file: &Path, schemas: &[&Schema], copy: impl FnOnce() -> Result<(), String>) -> Result<Self, String> {
        private(file).map_err(|e| format!("Could not open {}: {e}", file.display()))?;
        let mut conn = Connection::open(file).map_err(|e| format!("Could not open {}: {e}", file.display()))?;
        // The command line (`setup-code`, `backup`) opens the same file beside a running server.
        conn.busy_timeout(std::time::Duration::from_secs(10)).map_err(|e| e.to_string())?;
        conn.pragma_update(None, "journal_mode", "WAL").map_err(|e| e.to_string())?;
        update(&mut conn, schemas, copy)?;
        conn.pragma_update(None, "foreign_keys", "ON").map_err(|e| e.to_string())?;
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

    fn no_copy() -> Result<(), String> {
        panic!("nothing to copy")
    }

    #[test]
    fn nobody_else_reads_the_database() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(FILE);
        let modes = || {
            let mut all: Vec<_> = std::fs::read_dir(dir.path()).unwrap().flatten().map(|e| (e.file_name(), e.metadata().unwrap().permissions().mode() & 0o777)).collect();
            all.sort();
            all
        };
        let schema = &[&Schema { module: "t", steps: &["CREATE TABLE t (a); INSERT INTO t VALUES (1)"] }][..];
        let first = Db::open(&file, schema, no_copy).unwrap();
        assert_eq!(modes().len(), 3, "the database, -wal and -shm");
        assert!(modes().iter().all(|(_, m)| *m == 0o600), "{:?}", modes());
        // One an older version left open to others, still in use.
        for (name, _) in modes() {
            std::fs::set_permissions(dir.path().join(name), std::fs::Permissions::from_mode(0o644)).unwrap();
        }
        let _second = Db::open(&file, schema, no_copy).unwrap();
        assert!(modes().iter().all(|(_, m)| *m == 0o600), "{:?}", modes());
        drop(first);
    }

    const ONE: &str = "CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT NOT NULL); INSERT INTO people VALUES ('a', 'Ada'), ('m', 'Mia')";
    const TWO: &str = "CREATE TABLE logins (hash TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people (id) ON DELETE CASCADE);
        INSERT INTO logins VALUES ('1', 'a'), ('2', 'm')";
    /// A table made anew, as SQLite needs it for most changes. With foreign keys on, dropping the old one would take the logins along.
    const ANEW: &str = "CREATE TABLE people_new (id TEXT PRIMARY KEY, name TEXT NOT NULL CHECK (name <> ''), team TEXT NOT NULL DEFAULT 'art');
        INSERT INTO people_new (id, name) SELECT id, name FROM people; DROP TABLE people; ALTER TABLE people_new RENAME TO people";

    fn text(db: &Db, sql: &str) -> String {
        db.blocking(|c| c.query_row(sql, [], |r| r.get(0)).map_err(|e| e.to_string())).unwrap()
    }

    #[test]
    fn an_older_file_is_copied_then_brought_up_to_date_once() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(FILE);
        drop(Db::open(&file, &[&Schema { module: "auth", steps: &[ONE, TWO] }], no_copy).unwrap());
        let newer = [&Schema { module: "auth", steps: &[ONE, TWO, ANEW] }, &Schema { module: "assets", steps: &["CREATE TABLE assets (id)"] }];
        let mut copied = false;
        let db = Db::open(&file, &newer, || {
            // As backup::make does it: from a connection of its own, while the update holds the file.
            let old = Connection::open(&file).unwrap();
            old.execute("VACUUM INTO ?1", [dir.path().join("copy").to_str().unwrap()]).unwrap();
            copied = true;
            Ok(())
        })
        .unwrap();
        assert!(copied);
        assert_eq!(text(&db, "SELECT group_concat(name || team || hash) FROM people JOIN logins ON person = id"), "Adaart1,Miaart2");
        assert_eq!(text(&db, "SELECT group_concat(module || version) FROM schema_versions"), "assets1,auth3");
        // Foreign keys count again.
        assert!(db.blocking(|c| c.execute("INSERT INTO logins VALUES ('3', 'nobody')", []).map_err(|e| e.to_string())).is_err());
        drop(db);
        // The second start has nothing to do, and the copy is what the older version knows.
        drop(Db::open(&file, &newer, no_copy).unwrap());
        drop(Db::open(&dir.path().join("copy"), &[&Schema { module: "auth", steps: &[ONE, TWO] }], no_copy).unwrap());
    }

    #[test]
    fn an_update_that_fails_changes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(FILE);
        let old = [&Schema { module: "auth", steps: &[ONE, TWO] }];
        drop(Db::open(&file, &old, no_copy).unwrap());
        let open = |steps: &'static [&'static str], copy: Result<(), String>| Db::open(&file, &[&Schema { module: "auth", steps }], || copy).err().unwrap();
        assert!(open(&[ONE, TWO, ANEW, "NOT SQL"], Ok(())).contains("(auth 4)"));
        assert!(open(&[ONE, TWO, "DELETE FROM people WHERE id = 'm'"], Ok(())).contains("Nothing was changed"));
        assert_eq!(open(&[ONE, TWO, ANEW], Err("The disk is full.".into())), "The disk is full.");
        let db = Db::open(&file, &old, no_copy).unwrap();
        assert_eq!(text(&db, "SELECT group_concat(name) FROM people JOIN logins ON person = id"), "Ada,Mia");
        assert_eq!(text(&db, "SELECT group_concat(name) FROM pragma_table_info('people')"), "id,name");
    }

    #[test]
    fn a_file_of_a_newer_version_is_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(FILE);
        let (one, two) = (&Schema { module: "auth", steps: &[ONE] }, &Schema { module: "auth", steps: &[ONE, TWO] });
        let assets = &Schema { module: "assets", steps: &["CREATE TABLE assets (id)"] };
        drop(Db::open(&file, &[two, assets], no_copy).unwrap());
        for older in [&[one, assets][..], &[two][..]] {
            assert!(Db::open(&file, older, no_copy).err().unwrap().contains("newer Mango Cloud"));
        }
        drop(Db::open(&file, &[two, assets], no_copy).unwrap());
    }
}
