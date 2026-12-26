//! Field-level patches to JSON documents, exactly as `applyPatch` in plugins/planner/src/patch.ts.
//!
//! Paths alternate: containers (`views`, `options`) at even depths and the entries in them by id at odd depths. A container
//! that is not there yet is made, an entry never is: that would bring back half of what someone else deleted.

use serde::{Deserialize, Deserializer};
use serde_json::{Map, Value};

/// Sets the field at `path`, or removes it when `value` was left out (null is a value).
#[derive(Debug, Clone, Deserialize)]
pub struct PatchOp {
    pub path: Vec<String>,
    #[serde(default, deserialize_with = "present")]
    pub value: Option<Value>,
}

/// A value that is there is `Some`, null too; one left out is the default, `None`.
fn present<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Value>, D::Error> {
    Value::deserialize(d).map(Some)
}

/// Keys that could reach an object's prototype in JavaScript never come out of a document.
fn is_safe(key: &str) -> bool {
    !matches!(key, "" | "__proto__" | "constructor" | "prototype")
}

/// A list of objects with a string `id`, read as an object by id (later wins).
fn by_id(list: &[Value]) -> Map<String, Value> {
    list.iter()
        .filter_map(|e| Some((e.as_object()?.get("id")?.as_str().filter(|id| is_safe(id))?.to_string(), e.clone())))
        .collect()
}

pub fn apply(doc: &mut Map<String, Value>, ops: &[PatchOp]) {
    for op in ops {
        if !op.path.is_empty() && op.path.iter().all(|k| is_safe(k)) && finds_way(doc, op, 0) {
            set(doc, op);
        }
    }
}

/// Whether the op does anything, looking from `depth` on. One that finds no way through leaves the document as it was, its
/// arrays included.
fn finds_way(at: &Map<String, Value>, op: &PatchOp, depth: usize) -> bool {
    if depth == op.path.len() - 1 {
        return true;
    }
    match at.get(&op.path[depth]) {
        Some(Value::Object(child)) => finds_way(child, op, depth + 1),
        Some(Value::Array(list)) => finds_way(&by_id(list), op, depth + 1),
        // A new container is empty, so the entry after it is missing unless it is the last key.
        _ => depth.is_multiple_of(2) && op.value.is_some() && depth + 2 == op.path.len(),
    }
}

/// Change `doc` along a path that [`finds_way`]. Arrays met on it are stored as the objects they were read as.
fn set(doc: &mut Map<String, Value>, op: &PatchOp) {
    let (last, steps) = op.path.split_last().expect("not empty");
    let mut at = doc;
    for key in steps {
        let child = at.entry(key.clone()).or_insert(Value::Null);
        match child {
            Value::Object(_) => {}
            Value::Array(list) => *child = Value::Object(by_id(list)),
            _ => *child = Value::Object(Map::new()),
        }
        at = child.as_object_mut().expect("made one above");
    }
    match &op.value {
        Some(value) => {
            at.insert(last.clone(), value.clone());
        }
        None => {
            at.remove(last);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn check(name: &str, doc: Value, ops: Value, want: Value) {
        let mut doc = doc.as_object().unwrap().clone();
        apply(&mut doc, &serde_json::from_value::<Vec<PatchOp>>(ops).unwrap());
        assert_eq!(Value::Object(doc), want, "{name}");
    }

    /// The table of plugins/planner/server/internal/patch/patch_test.go.
    #[test]
    fn as_the_plugin_and_the_standalone_server_do() {
        let set = |value: Value, path: &[&str]| json!({ "path": path, "value": value });
        let remove = |path: &[&str]| json!({ "path": path });
        check("set a field", json!({}), json!([set(json!(1), &["a"])]), json!({"a":1}));
        check("replace a field", json!({"a":{"b":1}}), json!([set(json!("x"), &["a"])]), json!({"a":"x"}));
        check("remove a field", json!({"a":1,"b":2}), json!([remove(&["a"])]), json!({"b":2}));
        check("remove a missing field", json!({"b":2}), json!([remove(&["a"])]), json!({"b":2}));
        check("null sets null", json!({"a":1}), json!([set(Value::Null, &["a"])]), json!({"a":null}));
        check("a missing container is made", json!({}), json!([set(json!({"name":"A"}), &["views", "v1"])]), json!({"views":{"v1":{"name":"A"}}}));
        check("a missing entry is never made", json!({}), json!([set(json!("B"), &["views", "v1", "name"])]), json!({}));
        check("a missing entry in a container", json!({"views":{}}), json!([set(json!("B"), &["views", "v1", "name"])]), json!({"views":{}}));
        check(
            "a field of an entry",
            json!({"views":{"v1":{"name":"A","k":1}}}),
            json!([set(json!("B"), &["views", "v1", "name"])]),
            json!({"views":{"v1":{"k":1,"name":"B"}}}),
        );
        check("removing makes no container", json!({}), json!([remove(&["views", "v1"])]), json!({}));
        check("removing an entry", json!({"views":{"v1":{},"v2":{}}}), json!([remove(&["views", "v1"])]), json!({"views":{"v2":{}}}));
        check("removing in a missing entry", json!({"views":{}}), json!([remove(&["views", "v1", "name"])]), json!({"views":{}}));
        check(
            "a container inside an entry is made",
            json!({"props":{"p1":{}}}),
            json!([set(json!({"label":"x"}), &["props", "p1", "options", "o1"])]),
            json!({"props":{"p1":{"options":{"o1":{"label":"x"}}}}}),
        );
        check(
            "a container that is not the last but one is never made",
            json!({"props":{"p1":{}}}),
            json!([set(json!("x"), &["props", "p1", "options", "o1", "label"])]),
            json!({"props":{"p1":{}}}),
        );
        check("a scalar container counts as missing", json!({"views":"x"}), json!([set(json!(1), &["views", "v1"])]), json!({"views":{"v1":1}}));
        for entry in [json!(5), Value::Null] {
            let doc = json!({ "views": { "v1": entry } });
            check("a scalar or null entry counts as missing", doc.clone(), json!([set(json!(1), &["views", "v1", "name"])]), doc);
        }
        check(
            "an array is read as entries and stored as an object",
            json!({"views":[{"id":"a","n":1},{"id":"b"},{"id":"a","n":2},3,null,{"id":"__proto__"},{"id":""},{"id":5},{"n":1}]}),
            json!([set(json!(7), &["views", "b", "n"])]),
            json!({"views":{"a":{"id":"a","n":2},"b":{"id":"b","n":7}}}),
        );
        check(
            "an array at an entry's container",
            json!({"v":{"e":{"c":[{"id":"k"}]}}}),
            json!([set(json!(1), &["v", "e", "c", "k", "x"])]),
            json!({"v":{"e":{"c":{"k":{"id":"k","x":1}}}}}),
        );
        check("an array is replaced when it is the last key", json!({"views":[{"id":"a"}]}), json!([set(json!({}), &["views"])]), json!({"views":{}}));
        check(
            "an op that does nothing leaves an array as it was",
            json!({"views":[{"id":"a"}]}),
            json!([set(json!(1), &["views", "x", "n"])]),
            json!({"views":[{"id":"a"}]}),
        );
        check("removing through an array", json!({"views":[{"id":"a"},{"id":"b"}]}), json!([remove(&["views", "a"])]), json!({"views":{"b":{"id":"b"}}}));
        check("an empty path does nothing", json!({"a":1}), json!([set(json!("x"), &[]), remove(&[])]), json!({"a":1}));
        for path in [&["__proto__"][..], &["constructor"], &["prototype"], &[""], &["a", "b", "__proto__"], &["a", ""]] {
            check("unsafe keys do nothing", json!({"a":{"b":{}}}), json!([set(json!(1), path), remove(path)]), json!({"a":{"b":{}}}));
        }
        check(
            "ops apply in order",
            json!({}),
            json!([set(json!({}), &["views", "v1"]), set(json!("x"), &["views", "v1", "name"]), remove(&["views", "v1", "gone"])]),
            json!({"views":{"v1":{"name":"x"}}}),
        );
        check(
            "a later op changes a value an earlier one set",
            json!({}),
            json!([set(json!({"v1":{"a":1}}), &["views"]), set(json!(2), &["views", "v1", "a"])]),
            json!({"views":{"v1":{"a":2}}}),
        );
    }
}
