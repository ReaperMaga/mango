//! The collections' tables, who may do what in one, and how what is in them changes. Nothing here touches the disk.

use std::collections::{BTreeMap, HashSet};

use axum::http::StatusCode;
use rusqlite::{Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;

use super::{broken, Event, Work};
use crate::api::ApiError;
use crate::auth::{id, Refused};

pub const SCHEMA: crate::db::Schema = crate::db::Schema { module: "assets", steps: &["
CREATE TABLE asset_tokens (
  hash TEXT PRIMARY KEY, person_id TEXT NOT NULL, device_id TEXT NOT NULL UNIQUE REFERENCES devices (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL) WITHOUT ROWID;
-- horizon: the highest seq of a deleted entry that is forgotten.
CREATE TABLE asset_collections (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, everyone TEXT, seq INTEGER NOT NULL DEFAULT 0,
  horizon INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, created_by TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE asset_people (
  collection_id TEXT NOT NULL REFERENCES asset_collections (id) ON DELETE CASCADE, person_id TEXT NOT NULL REFERENCES people (id),
  access TEXT NOT NULL, since INTEGER NOT NULL, PRIMARY KEY (collection_id, person_id)) WITHOUT ROWID;
-- lower: the name as names are compared. size, hash, look and info are the current version's, so a list reads one table.
-- deleted_with: what was deleted when this went; its own id when that was itself.
CREATE TABLE asset_entries (
  id TEXT PRIMARY KEY, collection_id TEXT NOT NULL REFERENCES asset_collections (id) ON DELETE CASCADE, parent TEXT, kind TEXT NOT NULL,
  name TEXT NOT NULL, lower TEXT NOT NULL, seq INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, by_person TEXT NOT NULL,
  version TEXT, size INTEGER, hash TEXT, versions INTEGER, look TEXT, info TEXT,
  deleted_at INTEGER, deleted_by TEXT, deleted_with TEXT);
CREATE UNIQUE INDEX asset_entries_by_name ON asset_entries (collection_id, IFNULL(parent, ''), lower) WHERE deleted_at IS NULL;
CREATE INDEX asset_entries_by_seq ON asset_entries (collection_id, seq);
CREATE INDEX asset_entries_by_parent ON asset_entries (parent) WHERE parent IS NOT NULL;
CREATE INDEX asset_entries_sizes ON asset_entries (collection_id, size) WHERE deleted_at IS NULL AND kind = 'file';
CREATE INDEX asset_entries_deleted ON asset_entries (deleted_at) WHERE deleted_at IS NOT NULL;
-- seq: the collection's when it was added. thumb: the SHA-256 of its picture.
CREATE TABLE asset_versions (
  id TEXT PRIMARY KEY, entry_id TEXT NOT NULL REFERENCES asset_entries (id) ON DELETE CASCADE, seq INTEGER NOT NULL, at INTEGER NOT NULL,
  by_person TEXT NOT NULL, size INTEGER NOT NULL, hash TEXT NOT NULL, look TEXT NOT NULL DEFAULT 'none', info TEXT, thumb TEXT) WITHOUT ROWID;
CREATE INDEX asset_versions_by_entry ON asset_versions (entry_id, seq);
CREATE INDEX asset_versions_by_hash ON asset_versions (hash);
CREATE INDEX asset_versions_by_thumb ON asset_versions (thumb) WHERE thumb IS NOT NULL;
-- hash: all of it is there and in its place, but not in the collection yet. entry_id: what it became.
CREATE TABLE asset_uploads (
  id TEXT PRIMARY KEY, collection_id TEXT NOT NULL REFERENCES asset_collections (id) ON DELETE CASCADE, person_id TEXT NOT NULL,
  parent TEXT, name TEXT NOT NULL, clash TEXT NOT NULL, size INTEGER NOT NULL, touched_at INTEGER NOT NULL, hash TEXT, entry_id TEXT) WITHOUT ROWID;
CREATE INDEX asset_uploads_by_hash ON asset_uploads (hash) WHERE hash IS NOT NULL;
CREATE INDEX asset_uploads_by_collection ON asset_uploads (collection_id);
", "
-- What the id in a `.meta` file of Unity is, by the content of that file; empty when it has none. Read when someone first asks.
CREATE TABLE asset_guids (hash TEXT PRIMARY KEY, guid TEXT NOT NULL) WITHOUT ROWID;
CREATE INDEX asset_guids_by_guid ON asset_guids (guid);
CREATE INDEX asset_entries_metas ON asset_entries (collection_id, hash) WHERE deleted_at IS NULL AND kind = 'file' AND substr(lower, -5) = '.meta';
"] };

pub const MAX_IDS: usize = 5000;
const MAX_ENTRIES: i64 = 100_000;
const MAX_DEPTH: usize = 32;
const MAX_VERSIONS: i64 = 20;
const MAX_NAME: usize = 200;
const DAY: i64 = 24 * 60 * 60 * 1000;
pub const KEEP_DELETED: i64 = 30 * DAY;
pub const KEEP_UPLOADS: i64 = DAY;

/// Someone was removed: they are in no collection any more. The collections and what they added stay.
pub fn forget_person(c: &Connection, person: &str) -> rusqlite::Result<()> {
    for table in ["asset_people", "asset_tokens", "asset_uploads"] {
        c.execute(&format!("DELETE FROM {table} WHERE person_id = ?1"), [person])?;
    }
    Ok(())
}

/* ---------- who may do what ---------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Access {
    View,
    Edit,
    Manage,
}

impl Access {
    pub fn as_str(self) -> &'static str {
        match self {
            Access::View => "view",
            Access::Edit => "edit",
            Access::Manage => "manage",
        }
    }
    /// Anything unknown gets the least.
    fn read(s: &str) -> Self {
        match s {
            "manage" => Access::Manage,
            "edit" => Access::Edit,
            _ => Access::View,
        }
    }
}

/// A collection as whoever asked sees it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: String,
    name: String,
    description: String,
    pub everyone: Option<Access>,
    pub access: Access,
    people: i64,
    files: i64,
    bytes: i64,
    pub seq: i64,
    created_at: i64,
    created_by: String,
    pub updated_at: i64,
}

fn no_collection() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "no_collection", "There is no such collection, or you are not in it.")
}

pub fn no_entry() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "no_entry", "That is no longer in the collection.")
}

pub fn no_version() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "no_version", "That version of the file is no longer kept.")
}

impl Work<'_> {
    /// The collections this person is in, or `only` that one, by name. Their files are counted by [`count`](Self::count).
    pub fn collections(&self, only: Option<&str>) -> rusqlite::Result<Vec<Collection>> {
        let sql = "SELECT c.id, c.name, c.description, c.everyone, (SELECT access FROM asset_people WHERE collection_id = c.id AND person_id = ?1),
                     (SELECT count(*) FROM asset_people WHERE collection_id = c.id), c.seq, c.created_at, c.created_by, c.updated_at
                   FROM asset_collections c WHERE ?2 IS NULL OR c.id = ?2";
        let admin = self.me.role.is_admin().then_some(Access::Manage);
        let access = |s: Option<String>| s.map(|s| Access::read(&s));
        let mut all = Vec::new();
        let mut rows = self.c.prepare_cached(sql)?;
        let mut rows = rows.query((&self.me.id, only))?;
        while let Some(r) = rows.next()? {
            let everyone = access(r.get(3)?);
            // The most of what they have; `None` is less than any.
            let Some(access) = admin.max(everyone).max(access(r.get(4)?)) else { continue };
            all.push(Collection {
                id: r.get(0)?,
                name: r.get(1)?,
                description: r.get(2)?,
                everyone,
                access,
                people: r.get(5)?,
                files: 0,
                bytes: 0,
                seq: r.get(6)?,
                created_at: r.get(7)?,
                created_by: r.get(8)?,
                updated_at: r.get(9)?,
            });
        }
        all.sort_by_cached_key(|c| (c.name.to_lowercase(), c.id.clone()));
        Ok(all)
    }

    pub fn count(&self, all: &mut [Collection]) -> rusqlite::Result<()> {
        let sql = "SELECT count(*), COALESCE(sum(size), 0) FROM asset_entries WHERE collection_id = ?1 AND deleted_at IS NULL AND kind = 'file'";
        let mut count = self.c.prepare_cached(sql)?;
        for c in all {
            (c.files, c.bytes) = count.query_row([&c.id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        }
        Ok(())
    }

    /// The collection, when this person may do that much in it.
    pub fn need(&self, collection: &str, needed: Access) -> Result<Collection, Refused> {
        let found = self.collections(Some(collection))?.pop().ok_or_else(no_collection)?;
        if found.access >= needed {
            return Ok(found);
        }
        let what = if needed == Access::Manage { "manage" } else { "change" };
        let why = format!("You may not {what} this collection. Ask someone who manages it.");
        Err(ApiError::new(StatusCode::FORBIDDEN, "not_allowed", why).into())
    }

    /// An entry by its id alone, and the collection it is in. One this person may not know of is not there, and what is deleted
    /// is there only for those who could bring it back.
    pub fn entry(&self, id: &str, needed: Access) -> Result<(Entry, Collection), Refused> {
        let of: Option<String> = self.c.prepare_cached("SELECT collection_id FROM asset_entries WHERE id = ?1")?.query_row([id], |r| r.get(0)).optional()?;
        let collection = self.need(&of.ok_or_else(no_entry)?, needed).map_err(|e| match e {
            Refused::Api(e) if e.status == StatusCode::NOT_FOUND => no_entry().into(),
            e => e,
        })?;
        let entry = self.get(id)?.filter(|e| e.deleted_at.is_none() || collection.access >= Access::Edit).ok_or_else(no_entry)?;
        Ok((entry, collection))
    }

    /// [`entry`](Self::entry), to change it.
    pub fn live(&self, id: &str) -> Result<(Entry, Collection), Refused> {
        let (entry, collection) = self.entry(id, Access::Edit)?;
        if entry.deleted_at.is_some() {
            return Err(no_entry().into());
        }
        Ok((entry, collection))
    }
}

/* ---------- entries ---------- */

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: String,
    pub kind: &'static str,
    pub parent: Option<String>,
    pub name: String,
    pub seq: i64,
    created_at: i64,
    updated_at: i64,
    by: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    deleted_by: Option<String>,
    #[serde(flatten)]
    pub file: Option<File>,
}

#[derive(Debug, Clone, Serialize)]
pub struct File {
    pub version: String,
    size: i64,
    pub hash: String,
    versions: i64,
    look: String,
    info: Option<Box<RawValue>>,
}

const COLUMNS: &str = "id, kind, parent, name, seq, created_at, updated_at, by_person, deleted_at, deleted_by, version, size, hash, versions, look, info";

fn read(r: &Row<'_>) -> rusqlite::Result<Entry> {
    let file = match r.get::<_, Option<String>>(10)? {
        None => None,
        Some(version) => Some(File {
            version,
            size: r.get(11)?,
            hash: r.get(12)?,
            versions: r.get(13)?,
            look: r.get(14)?,
            info: r.get::<_, Option<String>>(15)?.and_then(|s| RawValue::from_string(s).ok()),
        }),
    };
    Ok(Entry {
        id: r.get(0)?,
        kind: if file.is_some() { "file" } else { "folder" },
        parent: r.get(2)?,
        name: r.get(3)?,
        seq: r.get(4)?,
        created_at: r.get(5)?,
        updated_at: r.get(6)?,
        by: r.get(7)?,
        deleted_at: r.get(8)?,
        deleted_by: r.get(9)?,
        file,
    })
}

/// What a write did: the collection's seq now, and every entry it changed.
#[derive(Debug, Serialize)]
pub struct Written {
    pub seq: i64,
    pub entries: Vec<Entry>,
}

/// Entries, and the names of the people they mention.
#[derive(Debug, Serialize)]
pub struct Listed {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seq: Option<i64>,
    pub entries: Vec<Entry>,
    pub people: BTreeMap<String, String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub resync: bool,
}

/// What to do when a name is taken.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Clash {
    Replace,
    Number,
    Refuse,
}

impl Clash {
    pub fn as_str(self) -> &'static str {
        match self {
            Clash::Replace => "replace",
            Clash::Number => "number",
            Clash::Refuse => "refuse",
        }
    }
    pub fn read(s: &str) -> Option<Self> {
        [Clash::Replace, Clash::Number, Clash::Refuse].into_iter().find(|c| c.as_str() == s)
    }
}

/// Where a file is to go.
#[derive(Debug, Clone)]
pub struct Place {
    pub collection: String,
    pub parent: Option<String>,
    pub name: String,
    pub clash: Clash,
}

/// A file's content, and what is known of it.
struct Content {
    size: i64,
    hash: String,
    look: String,
    info: Option<String>,
    thumb: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Version {
    id: String,
    at: i64,
    pub by: String,
    size: i64,
    hash: String,
    current: bool,
}

/// A name has to work as a file's name on every system.
pub fn check_name(name: &str) -> Result<(), ApiError> {
    let fine = (1..=MAX_NAME).contains(&name.chars().count())
        && !name.contains(|c: char| c.is_control() || r#"/\:*?"<>|"#.contains(c))
        && !name.ends_with(['.', ' ']);
    if fine {
        return Ok(());
    }
    Err(ApiError::invalid(format!(
        r#"A name has 1 to {MAX_NAME} characters, none of / \ : * ? " < > |, and does not end with a dot or a space."#
    )))
}

fn exists(there: &Entry) -> ApiError {
    let message = format!("There is a {} named {} already.", there.kind, there.name);
    match serde_json::to_value(there) {
        Ok(entry) => ApiError::new(StatusCode::CONFLICT, "exists", message).with("entry", entry),
        Err(e) => broken(e),
    }
}

/// The ids of what is in folder ?1 and below it, itself too, as far as `$further` holds.
macro_rules! below {
    ($further:literal) => {
        concat!(
            "WITH RECURSIVE below (id) AS (SELECT ?1 UNION ALL SELECT e.id FROM asset_entries e JOIN below b ON e.parent = b.id WHERE ",
            $further,
            ") "
        )
    };
}

impl Work<'_> {
    pub fn get(&self, id: &str) -> rusqlite::Result<Option<Entry>> {
        self.c.prepare_cached(&format!("SELECT {COLUMNS} FROM asset_entries WHERE id = ?1"))?.query_row([id], read).optional()
    }

    fn query(&self, rest: &str, params: impl rusqlite::Params) -> rusqlite::Result<Vec<Entry>> {
        self.c.prepare_cached(&format!("SELECT {COLUMNS} FROM asset_entries WHERE {rest}"))?.query_map(params, read)?.collect()
    }

    /// The names of everyone these entries mention, those who left too.
    pub fn names<'e>(&self, ids: impl Iterator<Item = &'e str>) -> rusqlite::Result<BTreeMap<String, String>> {
        let mut name = self.c.prepare_cached("SELECT name FROM people WHERE id = ?1")?;
        let mut names = BTreeMap::new();
        for id in ids.collect::<HashSet<_>>() {
            if let Some(name) = name.query_row([id], |r| r.get(0)).optional()? {
                names.insert(id.to_string(), name);
            }
        }
        Ok(names)
    }

    fn listed(&self, seq: Option<i64>, entries: Vec<Entry>) -> rusqlite::Result<Listed> {
        let people = self.names(entries.iter().flat_map(|e| std::iter::once(e.by.as_str()).chain(e.deleted_by.as_deref())))?;
        Ok(Listed { seq, entries, people, resync: false })
    }

    /// Everything in a collection that is not deleted.
    pub fn list(&self, of: &Collection) -> rusqlite::Result<Listed> {
        self.listed(Some(of.seq), self.query("collection_id = ?1 AND deleted_at IS NULL", [&of.id])?)
    }

    pub fn changes(&self, of: &Collection, since: i64) -> rusqlite::Result<Listed> {
        let horizon: i64 = self.c.query_row("SELECT horizon FROM asset_collections WHERE id = ?1", [&of.id], |r| r.get(0))?;
        if since < horizon || since > of.seq {
            return Ok(Listed { seq: Some(of.seq), entries: Vec::new(), people: BTreeMap::new(), resync: true });
        }
        self.listed(Some(of.seq), self.query("collection_id = ?1 AND seq > ?2", (&of.id, since))?)
    }

    pub fn deleted(&self, of: &Collection) -> rusqlite::Result<Listed> {
        let rest = "collection_id = ?1 AND deleted_with = id AND deleted_at > ?2 ORDER BY deleted_at DESC, id";
        self.listed(None, self.query(rest, (&of.id, self.now - KEEP_DELETED))?)
    }

    /// A write is done: everything it changed has `seq`, the collection's next.
    fn wrote(&mut self, of: &Collection, seq: i64) -> rusqlite::Result<()> {
        self.c.execute("UPDATE asset_collections SET seq = ?1, updated_at = ?2 WHERE id = ?3", (seq, self.now, &of.id))?;
        self.news.push(Event::Entries { collection: of.id.clone(), seq });
        Ok(())
    }

    /// The answer to a write of many: those with its seq are what it changed, if there are any.
    fn written(&mut self, of: &Collection) -> Result<Written, Refused> {
        let seq = of.seq + 1;
        let entries = self.query("collection_id = ?1 AND seq = ?2", (&of.id, seq))?;
        if entries.is_empty() {
            return Ok(Written { seq: of.seq, entries });
        }
        self.wrote(of, seq)?;
        Ok(Written { seq, entries })
    }

    /// The entry of a write of one.
    fn one(&mut self, of: &Collection, id: &str) -> Result<Entry, Refused> {
        self.wrote(of, of.seq + 1)?;
        Ok(self.get(id)?.ok_or_else(no_entry)?)
    }

    fn named(&self, of: &Collection, parent: Option<&str>, name: &str) -> rusqlite::Result<Option<Entry>> {
        Ok(self.query("collection_id = ?1 AND IFNULL(parent, '') = ?2 AND lower = ?3 AND deleted_at IS NULL", (&of.id, parent.unwrap_or(""), name.to_lowercase()))?.pop())
    }

    /// The first of `crate (2).png`, `crate (3).png` … that is free.
    fn numbered(&self, of: &Collection, parent: Option<&str>, name: &str, file: bool) -> rusqlite::Result<String> {
        let (stem, end) = match name.rfind('.') {
            Some(dot) if file && dot > 0 => name.split_at(dot),
            _ => (name, ""),
        };
        let mut n = 2;
        loop {
            let end = format!(" ({n}){end}");
            let room = MAX_NAME.saturating_sub(end.chars().count());
            // An ending that leaves no room for a stem is no ending worth keeping.
            let new = if room > 0 { stem.chars().take(room).collect::<String>() + &end } else { format!("({n})") };
            if self.named(of, parent, &new)?.is_none() {
                return Ok(new);
            }
            n += 1;
        }
    }

    /// The folder and those it is in, up to the top. Refused when it is none, or not there any more.
    fn path(&self, of: &Collection, folder: Option<&str>) -> Result<Vec<String>, Refused> {
        let Some(folder) = folder else { return Ok(Vec::new()) };
        let sql = "SELECT EXISTS (SELECT 1 FROM asset_entries WHERE id = ?1 AND collection_id = ?2 AND kind = 'folder' AND deleted_at IS NULL)";
        if !self.c.prepare_cached(sql)?.query_row((folder, &of.id), |r| r.get(0))? {
            return Err(ApiError::new(StatusCode::NOT_FOUND, "no_folder", "That folder is no longer in the collection.").into());
        }
        let sql = "WITH RECURSIVE up (id) AS (SELECT ?1 UNION ALL SELECT e.parent FROM asset_entries e JOIN up ON e.id = up.id WHERE e.parent IS NOT NULL) SELECT id FROM up";
        Ok(self.c.prepare_cached(sql)?.query_map([folder], |r| r.get(0))?.collect::<Result<_, _>>()?)
    }

    /// How many folders are in each other here, this one too; a file is none.
    fn height(&self, id: &str) -> rusqlite::Result<usize> {
        let sql = "WITH RECURSIVE below (id, n) AS (SELECT id, 1 FROM asset_entries WHERE id = ?1 AND kind = 'folder'
                     UNION ALL SELECT e.id, n + 1 FROM asset_entries e JOIN below b ON e.parent = b.id WHERE e.kind = 'folder')
                   SELECT COALESCE(max(n), 0) FROM below";
        self.c.prepare_cached(sql)?.query_row([id], |r| r.get(0))
    }

    /// Room for `more` entries.
    fn room(&mut self, of: &Collection, more: i64) -> Result<(), Refused> {
        let left = match &self.room {
            Some((id, left)) if *id == of.id => *left,
            _ => {
                let sql = "SELECT count(*) FROM asset_entries WHERE collection_id = ?1 AND deleted_at IS NULL";
                MAX_ENTRIES - self.c.prepare_cached(sql)?.query_row([&of.id], |r| r.get::<_, i64>(0))?
            }
        };
        if more > left {
            return Err(ApiError::invalid(format!("A collection holds at most {MAX_ENTRIES} files and folders.")).into());
        }
        self.room = Some((of.id.clone(), left - more));
        Ok(())
    }

    fn insert(&self, of: &Collection, parent: Option<&str>, kind: &str, name: &str) -> rusqlite::Result<String> {
        let id = id("ast_");
        self.c
            .prepare_cached(
                "INSERT INTO asset_entries (id, collection_id, parent, kind, name, lower, seq, created_at, updated_at, by_person)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9)",
            )?
            .execute((&id, &of.id, parent, kind, name, name.to_lowercase(), of.seq + 1, self.now, &self.me.id))?;
        Ok(id)
    }

    /// Make what is missing of `path`; every folder of it, the last one last.
    pub fn folders(&mut self, of: &Collection, parent: Option<String>, path: &str) -> Result<Written, Refused> {
        let names: Vec<&str> = path.split('/').collect();
        names.iter().try_for_each(|n| check_name(n))?;
        if self.path(of, parent.as_deref())?.len() + names.len() > MAX_DEPTH {
            return Err(too_deep());
        }
        let (mut parent, mut entries, mut made) = (parent, Vec::new(), false);
        for name in names {
            let folder = match self.named(of, parent.as_deref(), name)? {
                Some(file) if file.file.is_some() => return Err(exists(&file).into()),
                Some(folder) => folder,
                None => {
                    made = true;
                    self.room(of, 1)?;
                    let id = self.insert(of, parent.as_deref(), "folder", name)?;
                    self.get(&id)?.ok_or_else(no_entry)?
                }
            };
            parent = Some(folder.id.clone());
            entries.push(folder);
        }
        if made {
            self.wrote(of, of.seq + 1)?;
        }
        Ok(Written { seq: of.seq + i64::from(made), entries })
    }

    pub fn rename(&mut self, id: &str, name: &str) -> Result<Entry, Refused> {
        check_name(name)?;
        let (entry, of) = self.live(id)?;
        if entry.name == name {
            return Ok(entry);
        }
        if let Some(other) = self.named(&of, entry.parent.as_deref(), name)?.filter(|o| o.id != id) {
            return Err(exists(&other).into());
        }
        self.c.execute(
            "UPDATE asset_entries SET name = ?1, lower = ?2, seq = ?3, updated_at = ?4 WHERE id = ?5",
            (name, name.to_lowercase(), of.seq + 1, self.now, id),
        )?;
        self.one(&of, id)
    }

    /// One of the entries a request names, which must be in this collection.
    fn asked(&self, of: &Collection, id: &str) -> Result<Entry, Refused> {
        let sql = "SELECT EXISTS (SELECT 1 FROM asset_entries WHERE id = ?1 AND collection_id = ?2)";
        if !self.c.prepare_cached(sql)?.query_row((id, &of.id), |r| r.get(0))? {
            return Err(no_entry().into());
        }
        Ok(self.get(id)?.ok_or_else(no_entry)?)
    }

    pub fn relocate(&mut self, of: &Collection, ids: &[String], parent: Option<&str>) -> Result<Written, Refused> {
        let above = self.path(of, parent)?;
        for id in ids {
            let entry = self.asked(of, id)?;
            if entry.deleted_at.is_some() {
                return Err(no_entry().into());
            }
            if entry.parent.as_deref() == parent {
                continue;
            }
            if above.contains(id) {
                return Err(ApiError::invalid(format!("{} can't be moved into itself.", entry.name)).into());
            }
            if above.len() + self.height(id)? > MAX_DEPTH {
                return Err(too_deep());
            }
            if let Some(other) = self.named(of, parent, &entry.name)? {
                return Err(exists(&other).into());
            }
            self.c
                .prepare_cached("UPDATE asset_entries SET parent = ?1, seq = ?2, updated_at = ?3 WHERE id = ?4")?
                .execute((parent, of.seq + 1, self.now, id))?;
        }
        self.written(of)
    }

    pub fn delete(&mut self, of: &Collection, ids: &[String]) -> Result<Written, Refused> {
        // What this write has just deleted from inside a folder goes along with the folder after all: one delete, brought back by one restore.
        let sql = concat!(
            below!("e.deleted_at IS NULL OR e.seq = ?2"),
            "UPDATE asset_entries SET deleted_at = ?3, deleted_by = ?4, deleted_with = ?1, seq = ?2 WHERE id IN (SELECT id FROM below)"
        );
        for id in ids {
            if self.asked(of, id)?.deleted_at.is_none() {
                self.c.prepare_cached(sql)?.execute((id, of.seq + 1, self.now, &self.me.id))?;
            }
        }
        self.written(of)
    }

    pub fn restore(&mut self, of: &Collection, ids: &[String]) -> Result<Written, Refused> {
        // What was deleted by itself comes first, as it brings along what was below it; of those the last deleted, which may be the
        // folder the others were in.
        let mut asked = ids.iter().map(|id| self.asked(of, id)).collect::<Result<Vec<_>, _>>()?;
        let mut with = self.c.prepare_cached("SELECT deleted_with FROM asset_entries WHERE id = ?1")?;
        let mut root = |id: &str| with.query_row([id], |r| r.get::<_, Option<String>>(0));
        let mut own = HashSet::new();
        for e in &asked {
            if root(&e.id)?.as_deref() == Some(&e.id) {
                own.insert(e.id.clone());
            }
        }
        asked.sort_by_key(|e| (!own.contains(&e.id), std::cmp::Reverse(e.seq)));
        for entry in asked {
            // Meanwhile it may have come back along with its folder.
            if let Some(root) = root(&entry.id)? {
                self.bring_back(of, &entry, &root)?;
            }
        }
        self.room(of, 0)?;
        self.written(of)
    }

    fn bring_back(&self, of: &Collection, entry: &Entry, root: &str) -> Result<(), Refused> {
        let file = entry.file.is_some();
        // To the top when its folder is gone, or is so deep by now that this no longer fits.
        let parent = match self.path(of, entry.parent.as_deref()) {
            Ok(above) if above.len() + self.height(&entry.id)? <= MAX_DEPTH => entry.parent.as_deref(),
            Ok(_) | Err(Refused::Api(_)) => None,
            Err(e) => return Err(e),
        };
        let name = match self.named(of, parent, &entry.name)? {
            Some(_) => self.numbered(of, parent, &entry.name, file)?,
            None => entry.name.clone(),
        };
        self.c
            .prepare_cached("UPDATE asset_entries SET parent = ?1, name = ?2, lower = ?3 WHERE id = ?4")?
            .execute((parent, &name, name.to_lowercase(), &entry.id))?;
        let sql = concat!(
            below!("e.deleted_with = ?2"),
            "UPDATE asset_entries SET deleted_at = NULL, deleted_by = NULL, deleted_with = NULL, seq = ?3 WHERE id IN (SELECT id FROM below)"
        );
        self.c.prepare_cached(sql)?.execute((&entry.id, root, of.seq + 1))?;
        Ok(())
    }

    /* ---------- files and their versions ---------- */

    /// Whether a file could go there now. Asked before its bytes are taken, and again by [`add_file`](Self::add_file).
    pub fn check_place(&self, at: &Place) -> Result<(Collection, Option<Entry>), Refused> {
        check_name(&at.name)?;
        let of = self.need(&at.collection, Access::Edit)?;
        self.path(&of, at.parent.as_deref())?;
        let there = self.named(&of, at.parent.as_deref(), &at.name)?;
        match (&there, at.clash) {
            (Some(e), Clash::Refuse) => Err(exists(e).into()),
            (Some(e), Clash::Replace) if e.file.is_none() => Err(exists(e).into()),
            _ => Ok((of, there)),
        }
    }

    /// The file that has this name and this content already.
    pub fn same(&self, at: &Place, hash: &str) -> Result<Option<Entry>, Refused> {
        let of = self.need(&at.collection, Access::Edit)?;
        let there = self.named(&of, at.parent.as_deref(), &at.name)?;
        Ok(there.filter(|e| e.file.as_ref().is_some_and(|f| f.hash == hash)))
    }

    /// Put a content that is in its place on the disk into the collection. The one a file has already is no new version of it.
    pub fn add_file(&mut self, at: &Place, hash: String, size: u64) -> Result<Entry, Refused> {
        let (of, there) = self.check_place(at)?;
        let id = match there {
            Some(entry) if at.clash == Clash::Replace => {
                if entry.file.as_ref().is_some_and(|f| f.hash == hash) {
                    return Ok(entry);
                }
                entry.id
            }
            taken => {
                self.room(&of, 1)?;
                let parent = at.parent.as_deref();
                let name = if taken.is_some() { self.numbered(&of, parent, &at.name, true)? } else { at.name.clone() };
                self.insert(&of, parent, "file", &name)?
            }
        };
        self.add_version(&of, &id, Content { size: size as i64, hash, look: "none".into(), info: None, thumb: None })?;
        self.one(&of, &id)
    }

    fn add_version(&self, of: &Collection, entry: &str, new: Content) -> rusqlite::Result<()> {
        let (version, seq) = (id("ver_"), of.seq + 1);
        self.c
            .prepare_cached(
                "INSERT INTO asset_versions (id, entry_id, seq, at, by_person, size, hash, look, info, thumb) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            )?
            .execute((&version, entry, seq, self.now, &self.me.id, new.size, new.hash, new.look, new.info, new.thumb))?;
        self.c
            .prepare_cached(
                "DELETE FROM asset_versions WHERE entry_id = ?1 AND seq <= (SELECT seq FROM asset_versions WHERE entry_id = ?1 ORDER BY seq DESC LIMIT 1 OFFSET ?2)",
            )?
            .execute((entry, MAX_VERSIONS))?;
        self.c
            .prepare_cached("UPDATE asset_entries SET version = ?1, by_person = ?2, updated_at = ?3 WHERE id = ?4")?
            .execute((&version, &self.me.id, self.now, entry))?;
        self.show(entry, seq)
    }

    /// Copy what the current version is onto its entry.
    fn show(&self, entry: &str, seq: i64) -> rusqlite::Result<()> {
        self.c
            .prepare_cached(
                "UPDATE asset_entries SET seq = ?2, versions = (SELECT count(*) FROM asset_versions WHERE entry_id = ?1),
                   (size, hash, look, info) = (SELECT v.size, v.hash, v.look, v.info FROM asset_versions v WHERE v.id = version) WHERE id = ?1",
            )?
            .execute((entry, seq))?;
        Ok(())
    }

    pub fn versions(&self, entry: &Entry) -> rusqlite::Result<Vec<Version>> {
        let current = entry.file.as_ref().map(|f| f.version.as_str());
        let sql = "SELECT id, at, by_person, size, hash FROM asset_versions WHERE entry_id = ?1 ORDER BY seq DESC";
        let read = |r: &Row<'_>| {
            let id: String = r.get(0)?;
            Ok(Version { current: Some(id.as_str()) == current, id, at: r.get(1)?, by: r.get(2)?, size: r.get(3)?, hash: r.get(4)? })
        };
        self.c.prepare_cached(sql)?.query_map([&entry.id], read)?.collect()
    }

    pub fn restore_version(&mut self, id: &str, version: &str) -> Result<Entry, Refused> {
        let (entry, of) = self.live(id)?;
        let sql = "SELECT size, hash, look, info, thumb FROM asset_versions WHERE id = ?1 AND entry_id = ?2";
        let read = |r: &Row<'_>| Ok(Content { size: r.get(0)?, hash: r.get(1)?, look: r.get(2)?, info: r.get(3)?, thumb: r.get(4)? });
        let old = self.c.query_row(sql, (version, id), read).optional()?.ok_or_else(no_version)?;
        if entry.file.as_ref().is_some_and(|f| f.version == version) {
            return Ok(entry);
        }
        self.add_version(&of, id, old)?;
        self.one(&of, id)
    }

    /// The hash and size of one version's content.
    pub fn content(&self, entry: &str, version: &str) -> Result<(String, u64), Refused> {
        let sql = "SELECT hash, size FROM asset_versions WHERE id = ?1 AND entry_id = ?2";
        let found = self.c.prepare_cached(sql)?.query_row((version, entry), |r| Ok((r.get(0)?, r.get::<_, i64>(1)? as u64))).optional()?;
        Ok(found.ok_or_else(no_version)?)
    }

    /// Note what a version is. Clients hear of it when it is the current one.
    pub fn set_look(&mut self, id: &str, version: &str, info: &str, thumb: Option<&str>) -> Result<Entry, Refused> {
        let (entry, of) = self.live(id)?;
        self.content(id, version)?;
        let look = if thumb.is_some() { "thumb" } else { "info" };
        let changed = self.c.execute(
            "UPDATE asset_versions SET look = ?1, info = ?2, thumb = ?3 WHERE id = ?4 AND (look, info, thumb) IS NOT (?1, ?2, ?3)",
            (look, info, thumb, version),
        )?;
        if changed == 0 || entry.file.as_ref().is_none_or(|f| f.version != version) {
            return Ok(entry);
        }
        self.show(id, of.seq + 1)?;
        self.one(&of, id)
    }

    /// The hash of an entry's picture, with the version it shows.
    pub fn thumb(&self, of: &Collection, id: &str) -> rusqlite::Result<Option<(String, String)>> {
        let sql = "SELECT v.id, v.thumb FROM asset_entries e JOIN asset_versions v ON v.id = e.version
                   WHERE e.id = ?1 AND e.collection_id = ?2 AND v.thumb IS NOT NULL AND (e.deleted_at IS NULL OR ?3)";
        self.c.prepare_cached(sql)?.query_row((id, &of.id, of.access >= Access::Edit), |r| Ok((r.get(0)?, r.get(1)?))).optional()
    }
}

fn too_deep() -> Refused {
    ApiError::invalid(format!("Folders can be in each other {MAX_DEPTH} deep at most.")).into()
}

/// Forget what was deleted long ago, and the uploads nobody went on with. The horizon becomes the highest seq that went, so a client
/// away longer than that is told to read everything again.
pub fn prune(c: &Connection, now: i64) -> rusqlite::Result<()> {
    let old = now - KEEP_DELETED;
    c.execute(
        "UPDATE asset_collections SET horizon = max(horizon, (SELECT max(seq) FROM asset_entries WHERE collection_id = asset_collections.id AND deleted_at <= ?1))
         WHERE id IN (SELECT DISTINCT collection_id FROM asset_entries WHERE deleted_at <= ?1)",
        [old],
    )?;
    c.execute("DELETE FROM asset_entries WHERE deleted_at <= ?1", [old])?;
    c.execute("DELETE FROM asset_uploads WHERE touched_at <= ?1", [now - KEEP_UPLOADS])?;
    Ok(())
}
