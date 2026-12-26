//! The Planner's documents: JSON with a `seq` that grows with every write, and what changed since one.
//!
//! As plugins/planner/server/internal/store, for the one space a server has. Everything takes the time as an argument.

use std::collections::HashMap;

use axum::http::StatusCode;
use rusqlite::{Connection, OptionalExtension, Row, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use serde_json::{Map, Value};

use super::patch::{self, PatchOp};
use crate::api::ApiError;
use crate::auth::Refused;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS planner_space (id INTEGER PRIMARY KEY CHECK (id = 1), seq INTEGER NOT NULL DEFAULT 0, horizon INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO planner_space (id) VALUES (1);
CREATE TABLE IF NOT EXISTS planner_tokens (
  hash TEXT PRIMARY KEY, person_id TEXT NOT NULL, device_id TEXT NOT NULL UNIQUE REFERENCES devices (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS planner_docs (
  kind TEXT NOT NULL, id TEXT NOT NULL, collection_id TEXT NOT NULL, seq INTEGER NOT NULL, created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL, data TEXT, PRIMARY KEY (kind, id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS planner_docs_by_seq ON planner_docs (seq);
CREATE INDEX IF NOT EXISTS planner_docs_by_collection ON planner_docs (kind, collection_id);
CREATE TABLE IF NOT EXISTS planner_mutations (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, docs TEXT NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS planner_mutations_by_age ON planner_mutations (created_at);
";

/// A document's data, as JSON.
pub const MAX_DOC: usize = 1 << 20;
pub const MAX_OPS: usize = 20_000;
/// Documents in one answer of changes (one write is never split).
pub const PAGE: usize = 5_000;
const DAY: i64 = 24 * 60 * 60 * 1000;
const KEEP_MUTATIONS: i64 = 7 * DAY;
const KEEP_TOMBSTONES: i64 = 90 * DAY;

/// A document as the protocol sends it; without data, a tombstone.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Doc {
    pub kind: String,
    pub id: String,
    pub collection_id: String,
    pub seq: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub data: Option<Box<RawValue>>,
}

/// Where a document is, as a mutation remembers it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Address {
    kind: String,
    id: String,
    collection_id: String,
}

impl From<Address> for Doc {
    /// A document nobody ever wrote.
    fn from(a: Address) -> Self {
        Self { kind: a.kind, id: a.id, collection_id: a.collection_id, seq: 0, created_at: 0, updated_at: 0, data: None }
    }
}

/// One operation as it was sent. Anything left out is empty, and refused by [`Op::check`] in words.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Op {
    pub op: String,
    pub kind: String,
    pub id: String,
    pub collection_id: String,
    pub data: Value,
    pub patch: Option<Vec<PatchOp>>,
}

/// 1 to 128 of `A-Z a-z 0-9 _ -`.
pub fn valid_name(s: &str) -> bool {
    (1..=128).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

impl Op {
    fn check(&self, i: usize) -> Result<(), ApiError> {
        let refuse = |why: &str| Err(ApiError::invalid(format!("ops[{i}]: {why}")));
        if !matches!(self.kind.as_str(), "collection" | "item") {
            return refuse("kind must be collection or item.");
        }
        if !valid_name(&self.id) || !valid_name(&self.collection_id) {
            return refuse("id and collectionId must be 1 to 128 characters of A-Z a-z 0-9 _ -.");
        }
        if self.kind == "collection" && self.collection_id != self.id {
            return refuse("a collection's collectionId is its own id.");
        }
        match self.op.as_str() {
            "create" if !self.data.is_object() => refuse("a create needs data, a JSON object."),
            "patch" if self.patch.is_none() => refuse("a patch needs patch, a list of { path, value }."),
            "create" | "patch" | "delete" => Ok(()),
            _ => refuse("op must be create, patch or delete."),
        }
    }
}

const COLUMNS: &str = "kind, id, collection_id, seq, created_at, updated_at, data";

fn read(row: &Row<'_>) -> rusqlite::Result<Doc> {
    let data = row.get::<_, Option<String>>(6)?.map(RawValue::from_string).transpose();
    Ok(Doc {
        kind: row.get(0)?,
        id: row.get(1)?,
        collection_id: row.get(2)?,
        seq: row.get(3)?,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
        data: data.map_err(|e| rusqlite::Error::FromSqlConversionFailure(6, rusqlite::types::Type::Text, Box::new(e)))?,
    })
}

fn get(c: &Connection, kind: &str, id: &str) -> rusqlite::Result<Option<Doc>> {
    c.prepare_cached(&format!("SELECT {COLUMNS} FROM planner_docs WHERE kind = ?1 AND id = ?2"))?.query_row([kind, id], read).optional()
}

fn query(c: &Connection, rest: &str, params: impl rusqlite::Params) -> rusqlite::Result<Vec<Doc>> {
    c.prepare_cached(&format!("SELECT {COLUMNS} FROM planner_docs WHERE {rest}"))?.query_map(params, read)?.collect()
}

fn space(c: &Connection) -> rusqlite::Result<(i64, i64)> {
    c.query_row("SELECT seq, horizon FROM planner_space", [], |r| Ok((r.get(0)?, r.get(1)?)))
}

pub fn seq(c: &Connection) -> rusqlite::Result<i64> {
    space(c).map(|(seq, _)| seq)
}

/// The live collections, or the live items of one, with the seq they were read at.
pub fn list(c: &Connection, items_of: Option<&str>) -> rusqlite::Result<(i64, Vec<Doc>)> {
    let docs = match items_of {
        None => query(c, "kind = 'collection' AND data IS NOT NULL ORDER BY created_at, id", [])?,
        Some(id) => query(c, "kind = 'item' AND collection_id = ?1 AND data IS NOT NULL ORDER BY created_at, id", [id])?,
    };
    Ok((seq(c)?, docs))
}

#[derive(Debug, Serialize)]
pub struct Changes {
    pub seq: i64,
    pub docs: Vec<Doc>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub more: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub resync: bool,
}

/// Everything written after `since`, oldest first, about `page` documents at most: a page ends between writes, so asking
/// again from its seq misses nothing. One write larger than that comes whole.
pub fn changes(c: &Connection, since: i64, page: usize) -> rusqlite::Result<Changes> {
    let (seq, horizon) = space(c)?;
    if since < horizon || since > seq {
        return Ok(Changes { seq, docs: Vec::new(), more: false, resync: true });
    }
    let mut docs = query(c, "seq > ?1 ORDER BY seq, kind, id LIMIT ?2", (since, page as i64 + 1))?;
    if docs.len() <= page {
        return Ok(Changes { seq, docs, more: false, resync: false });
    }
    // The page ends before the write its first left-out document is part of.
    let cut = docs[page].seq;
    let whole = docs.partition_point(|d| d.seq < cut);
    if whole > 0 {
        docs.truncate(whole);
    } else {
        docs = query(c, "seq = ?1 ORDER BY kind, id", [cut])?;
    }
    Ok(Changes { seq: docs.last().map_or(seq, |d| d.seq), docs, more: true, resync: false })
}

/// What a write did.
#[derive(Debug)]
pub struct Written {
    pub seq: i64,
    /// Every document it named, as it is now.
    pub docs: Vec<Doc>,
    /// Those it changed.
    pub changed: Vec<Doc>,
}

/// The ops on one document, folded onto what is stored.
struct Work {
    at: Address,
    stored: Option<Doc>,
    before: Option<Map<String, Value>>,
    data: Option<Map<String, Value>>,
}

/// Apply `ops`, all of them or none. A mutation seen before is not applied again.
pub fn write(c: &mut Connection, now: i64, mutation: &str, ops: Vec<Op>) -> Result<Written, Refused> {
    if !valid_name(mutation) {
        return Err(ApiError::invalid("mutationId must be 1 to 128 characters of A-Z a-z 0-9 _ -.").into());
    }
    if ops.len() > MAX_OPS {
        return Err(ApiError::invalid(format!("That is {} operations in one write. The most is {MAX_OPS}.", ops.len())).into());
    }
    ops.iter().enumerate().try_for_each(|(i, op)| op.check(i))?;

    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let mut seq = seq(&tx)?;
    let known: Option<String> = tx.query_row("SELECT docs FROM planner_mutations WHERE id = ?1", [mutation], |r| r.get(0)).optional()?;
    if let Some(known) = known {
        let named: Vec<Address> = serde_json::from_str(&known).map_err(broken)?;
        let docs = named.into_iter().map(|a| Ok(get(&tx, &a.kind, &a.id)?.unwrap_or_else(|| a.into()))).collect::<rusqlite::Result<_>>()?;
        return Ok(Written { seq, docs, changed: Vec::new() });
    }

    let mut works: Vec<Work> = Vec::new();
    let mut index: HashMap<(String, String), usize> = HashMap::new();
    for (i, op) in ops.into_iter().enumerate() {
        let key = (op.kind, op.id);
        let at = match index.get(&key) {
            Some(at) => *at,
            None => {
                let stored = get(&tx, &key.0, &key.1)?;
                let before: Option<Map<String, Value>> =
                    stored.as_ref().and_then(|d| d.data.as_ref()).map(|d| serde_json::from_str(d.get())).transpose().map_err(broken)?;
                let collection_id = stored.as_ref().map_or_else(|| op.collection_id.clone(), |d| d.collection_id.clone());
                let at = Address { kind: key.0.clone(), id: key.1.clone(), collection_id };
                works.push(Work { at, stored, data: before.clone(), before });
                index.insert(key, works.len() - 1);
                works.len() - 1
            }
        };
        let work = &mut works[at];
        if work.at.collection_id != op.collection_id {
            let why = format!("ops[{i}]: item {} is in collection {}, not {}.", work.at.id, work.at.collection_id, op.collection_id);
            return Err(ApiError::invalid(why).into());
        }
        match (op.op.as_str(), op.data, &mut work.data) {
            // When it exists, it is the same one (ids are random): a create tried again.
            ("create", Value::Object(data), slot @ None) => *slot = Some(data),
            ("patch", _, Some(data)) => patch::apply(data, op.patch.as_deref().unwrap_or_default()),
            ("delete", _, slot) => *slot = None,
            _ => {}
        }
    }

    let (mut docs, mut changed, mut named) = (Vec::with_capacity(works.len()), Vec::new(), Vec::with_capacity(works.len()));
    for work in works {
        named.push(work.at.clone());
        if work.data == work.before {
            docs.push(work.stored.unwrap_or_else(|| work.at.into()));
            continue;
        }
        let data = work.data.map(|d| serde_json::value::to_raw_value(&d)).transpose().map_err(broken)?;
        if let Some(size) = data.as_ref().map(|d| d.get().len()).filter(|n| *n > MAX_DOC) {
            let why = format!("The {} {} would be {size} bytes of JSON. The most is {MAX_DOC}, so nothing was changed.", work.at.kind, work.at.id);
            return Err(ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "too_large", why).into());
        }
        let created_at = work.stored.as_ref().map_or(now, |d| d.created_at);
        let doc = Doc { data, seq: seq + 1, created_at, updated_at: now, ..work.at.into() };
        tx.prepare_cached(
            "INSERT INTO planner_docs (kind, id, collection_id, seq, created_at, updated_at, data) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT (kind, id) DO UPDATE SET seq = excluded.seq, updated_at = excluded.updated_at, data = excluded.data",
        )?
        .execute((&doc.kind, &doc.id, &doc.collection_id, doc.seq, doc.created_at, doc.updated_at, doc.data.as_ref().map(|d| d.get())))?;
        docs.push(doc.clone());
        changed.push(doc);
    }
    if !changed.is_empty() {
        seq += 1;
        tx.execute("UPDATE planner_space SET seq = ?1", [seq])?;
    }
    let named = serde_json::to_string(&named).map_err(broken)?;
    tx.execute("INSERT INTO planner_mutations (id, created_at, docs) VALUES (?1, ?2, ?3)", (mutation, now, named))?;
    tx.commit()?;
    Ok(Written { seq, docs, changed })
}

fn broken(e: serde_json::Error) -> Refused {
    Refused::Db(rusqlite::Error::ToSqlConversionFailure(Box::new(e)))
}

/// Forget old mutations and tombstones. The horizon becomes the highest seq that went, so a client away longer than that is
/// told to read everything again.
pub fn prune(c: &mut Connection, now: i64) -> rusqlite::Result<()> {
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute("DELETE FROM planner_mutations WHERE created_at < ?1", [now - KEEP_MUTATIONS])?;
    let old = now - KEEP_TOMBSTONES;
    tx.execute(
        "UPDATE planner_space SET horizon = MAX(horizon, (SELECT COALESCE(MAX(seq), 0) FROM planner_docs WHERE data IS NULL AND updated_at < ?1))",
        [old],
    )?;
    tx.execute("DELETE FROM planner_docs WHERE data IS NULL AND updated_at < ?1", [old])?;
    tx.commit()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn open() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c
    }

    fn ops(v: Value) -> Vec<Op> {
        serde_json::from_value(v).unwrap()
    }

    fn put(c: &mut Connection, now: i64, mutation: &str, v: Value) -> Written {
        match write(c, now, mutation, ops(v)) {
            Ok(w) => w,
            Err(Refused::Api(e)) => panic!("{mutation}: {}", e.message),
            Err(Refused::Db(e)) => panic!("{mutation}: {e}"),
        }
    }

    fn collection(id: &str, data: Value) -> Value {
        json!({ "op": "create", "kind": "collection", "id": id, "collectionId": id, "data": data })
    }
    fn item(id: &str, of: &str, data: Value) -> Value {
        json!({ "op": "create", "kind": "item", "id": id, "collectionId": of, "data": data })
    }
    fn patched(kind: &str, id: &str, of: &str, patch: Value) -> Value {
        json!({ "op": "patch", "kind": kind, "id": id, "collectionId": of, "patch": patch })
    }
    fn gone(kind: &str, id: &str, of: &str) -> Value {
        json!({ "op": "delete", "kind": kind, "id": id, "collectionId": of })
    }
    fn data(d: &Doc) -> &str {
        d.data.as_ref().map_or("null", |d| d.get())
    }

    #[test]
    fn creating_again_changes_nothing_and_a_tombstone_comes_back() {
        let mut c = open();
        put(&mut c, 1000, "m1", json!([collection("c1", json!({"name":"A"}))]));
        let w = put(&mut c, 1010, "m2", json!([collection("c1", json!({"name":"B"}))]));
        assert_eq!((w.seq, data(&w.docs[0]), w.docs[0].seq, w.docs[0].updated_at, w.changed.len()), (1, r#"{"name":"A"}"#, 1, 1000, 0));
        let w = put(&mut c, 1020, "m3", json!([gone("collection", "c1", "c1")]));
        assert_eq!((data(&w.docs[0]), w.docs[0].seq), ("null", 2));
        let w = put(&mut c, 1030, "m4", json!([collection("c1", json!({"name":"B"}))]));
        let d = &w.docs[0];
        assert_eq!((w.seq, d.seq, data(d), d.created_at, d.updated_at), (3, 3, r#"{"name":"B"}"#, 1000, 1030));
    }

    #[test]
    fn what_is_not_there_can_be_neither_patched_nor_deleted() {
        let mut c = open();
        let w = put(&mut c, 1, "m1", json!([patched("item", "i1", "c1", json!([{"path":["title"],"value":"x"}])), gone("item", "i2", "c1")]));
        assert_eq!((w.seq, w.docs.len()), (0, 2));
        for d in &w.docs {
            assert_eq!((data(d), d.seq, d.created_at, d.updated_at, d.collection_id.as_str(), d.kind.as_str()), ("null", 0, 0, 0, "c1", "item"));
        }
        // Made and deleted in one write: a document that never was.
        let w = put(&mut c, 1, "m2", json!([item("i3", "c1", json!({})), gone("item", "i3", "c1")]));
        assert_eq!((w.seq, w.docs[0].seq, w.changed.len()), (0, 0, 0));
        let w = put(&mut c, 1, "m3", json!([patched("item", "i3", "c1", json!([{"path":["a"],"value":1}]))]));
        assert_eq!((w.seq, w.docs[0].seq), (0, 0));
    }

    #[test]
    fn ops_on_one_document_are_one_write_of_it() {
        let mut c = open();
        let w = put(
            &mut c,
            1,
            "m1",
            json!([
                collection("c1", json!({"name":"A","views":{}})),
                item("i1", "c1", json!({"title":"t"})),
                patched("collection", "c1", "c1", json!([{"path":["views","v1"],"value":{"name":"Board"}}])),
                patched("collection", "c1", "c1", json!([{"path":["views","v1","name"],"value":null}, {"path":["name"]}])),
            ]),
        );
        assert_eq!((w.seq, w.docs.len(), w.docs[0].id.as_str(), w.docs[1].id.as_str(), w.changed.len()), (1, 2, "c1", "i1", 2));
        assert_eq!(data(&w.docs[0]), r#"{"views":{"v1":{"name":null}}}"#);
        assert_eq!(changes(&c, 0, PAGE).unwrap().docs.len(), 2);
        // A patch that leaves everything as it was is no write.
        let w = put(
            &mut c,
            2,
            "m2",
            json!([patched("item", "i1", "c1", json!([{"path":["title"],"value":"t"}, {"path":["views","v9","name"],"value":"x"}]))]),
        );
        assert_eq!((w.seq, w.docs[0].seq, w.changed.len()), (1, 1, 0));
    }

    #[test]
    fn all_of_a_write_or_nothing() {
        let mut c = open();
        put(&mut c, 1, "m1", json!([item("i1", "c1", json!({}))]));
        let first = collection("c2", json!({}));
        let big = "x".repeat(MAX_DOC);
        for (name, v) in [
            ("collection-mismatch", json!([first, patched("item", "i1", "c9", json!([]))])),
            ("two-collections", json!([first, item("i5", "c1", json!({})), gone("item", "i5", "c2")])),
            ("too-large", json!([first, item("i5", "c1", json!({ "s": big }))])),
            ("bad-op", json!([first, { "op": "move", "kind": "item", "id": "i1", "collectionId": "c1" }])),
            ("bad-id", json!([first, gone("item", "a/b", "c1")])),
            ("own-id", json!([{ "op": "create", "kind": "collection", "id": "c2", "collectionId": "c3", "data": {} }])),
            ("no-data", json!([{ "op": "create", "kind": "item", "id": "i5", "collectionId": "c1" }])),
        ] {
            let Err(Refused::Api(e)) = write(&mut c, 1, name, ops(v)) else { panic!("{name} was taken") };
            assert_eq!(e.code, if name == "too-large" { "too_large" } else { "invalid" }, "{name}");
            assert_eq!(list(&c, None).unwrap().0, 1, "{name}");
            assert!(list(&c, None).unwrap().1.is_empty(), "{name}");
        }
        // A refused mutation was not remembered.
        assert_eq!(put(&mut c, 1, "bad-op", json!([first])).seq, 2);
        // An item stays in its collection, as a tombstone too.
        put(&mut c, 1, "m2", json!([gone("item", "i1", "c1")]));
        assert!(write(&mut c, 1, "m3", ops(json!([item("i1", "c2", json!({}))]))).is_err());
    }

    #[test]
    fn a_mutation_tried_again_is_not_applied_again() {
        let mut c = open();
        put(&mut c, 0, "m1", json!([collection("c1", json!({"n":1})), patched("item", "i9", "c1", json!([]))]));
        put(&mut c, 0, "m2", json!([patched("collection", "c1", "c1", json!([{"path":["n"],"value":2}]))]));
        let again = json!([patched("collection", "c1", "c1", json!([{"path":["n"],"value":3}]))]);
        let w = put(&mut c, 0, "m1", again.clone());
        assert_eq!((w.seq, w.docs.len(), data(&w.docs[0]), w.docs[1].id.as_str(), w.changed.len()), (2, 2, r#"{"n":2}"#, "i9", 0));
        prune(&mut c, 8 * DAY).unwrap();
        assert_eq!(put(&mut c, 8 * DAY, "m1", again).seq, 3);
    }

    #[test]
    fn pages_of_changes_end_between_writes() {
        let mut c = open();
        put(&mut c, 1, "m1", json!([item("a", "c", json!({})), item("b", "c", json!({}))]));
        put(&mut c, 1, "m2", json!([item("c", "c", json!({})), item("d", "c", json!({}))]));
        put(&mut c, 1, "m3", json!([item("e", "c", json!({}))]));
        let page = |since, n| {
            let p = changes(&c, since, n).unwrap();
            (p.seq, p.more, p.resync, p.docs.iter().map(|d| d.id.as_str()).collect::<String>())
        };
        assert_eq!(page(0, 3), (1, true, false, "ab".into()));
        assert_eq!(page(1, 3), (3, false, false, "cde".into()));
        assert_eq!(page(0, 1), (1, true, false, "ab".into()), "a write larger than a page comes whole");
        assert_eq!(page(0, 4), (2, true, false, "abcd".into()));
        assert_eq!(page(3, 3), (3, false, false, String::new()));
        assert_eq!(page(4, 3), (3, false, true, String::new()), "after a reset");
    }

    #[test]
    fn pruned_tombstones_move_the_horizon() {
        let mut c = open();
        put(&mut c, 0, "m1", json!([item("a", "c", json!({})), item("b", "c", json!({}))]));
        put(&mut c, 0, "m2", json!([gone("item", "a", "c")]));
        put(&mut c, 50 * DAY, "m3", json!([gone("item", "b", "c")]));
        prune(&mut c, 100 * DAY).unwrap();
        assert!(changes(&c, 1, PAGE).unwrap().resync);
        let at = changes(&c, 2, PAGE).unwrap();
        assert_eq!((at.resync, at.docs.len()), (false, 1));
        assert_eq!(put(&mut c, 100 * DAY, "m4", json!([gone("item", "a", "c")])).docs[0].seq, 0);
    }

    #[test]
    fn numbers_come_back_as_the_same_numbers() {
        let mut c = open();
        let text = r#"{"big":18446744073709551615,"f":0.1,"g":1.7976931348623157e+308,"n":-9007199254740993}"#;
        let w = put(&mut c, 1, "m1", json!([collection("c1", serde_json::from_str(text).unwrap())]));
        assert_eq!(data(&w.docs[0]), text);
    }
}
