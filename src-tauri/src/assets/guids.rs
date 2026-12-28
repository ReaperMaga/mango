//! Unity's `.meta` files: each has the id that prefabs and materials know another file by. Kept while Mango runs, and only files
//! that are new or changed are read again.

use std::collections::{BTreeMap, HashMap};
use std::fs::File;
use std::io::Read as _;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use super::tree;

const MAX_GUIDS: usize = 500;
/// The id is in the second line.
const HEAD: u64 = 1024;
/// Files read at the same time: each is tiny, and opening it is what takes long.
const THREADS: usize = 8;

/// The ids of `.meta` files, by collection.
#[derive(Default)]
pub(super) struct Guids(Mutex<HashMap<String, Arc<Mutex<Known>>>>);

type Stamp = (u64, u64);
#[derive(Default)]
struct Known {
    root: PathBuf,
    /// Size and time of each `.meta` when it was read, and its id: empty when it has none.
    files: HashMap<String, (Stamp, String)>,
    by_guid: HashMap<String, Vec<String>>,
}

fn is_guid(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// The id a `.meta` begins with; empty when it has none.
fn read(file: &Path) -> String {
    let mut head = Vec::new();
    if File::open(file).and_then(|f| f.take(HEAD).read_to_end(&mut head)).is_err() {
        return String::new();
    }
    let guid = head.split(|b| *b == b'\n').find_map(|line| line.strip_prefix(b"guid:"));
    let guid = guid.map(|g| String::from_utf8_lossy(g).trim().to_ascii_lowercase());
    guid.filter(|g| is_guid(g)).unwrap_or_default()
}

impl Known {
    /// The files with these ids, when all of them are known and as they were.
    fn all(&self, root: &Path, guids: &[String]) -> bool {
        self.root == root
            && guids.iter().all(|g| {
                let same = |path: &String| tree::stamp(root, path).is_some_and(|now| self.files.get(path).is_some_and(|(then, _)| *then == now));
                self.by_guid.get(g).is_some_and(|paths| paths.iter().all(same))
            })
    }

    fn refresh(&mut self, root: &Path) -> Result<(), String> {
        let mut before = if self.root == root { std::mem::take(&mut self.files) } else { HashMap::new() };
        let mut files = HashMap::new();
        let mut new = Vec::new();
        for (path, stamp) in tree::metas(root)? {
            match before.remove(&path) {
                Some(known) if known.0 == stamp => drop(files.insert(path, known)),
                _ => new.push((path, stamp)),
            }
        }
        let some = new.len().div_ceil(THREADS).max(1);
        let read_some = |part: &[(String, Stamp)]| part.iter().map(|(path, stamp)| (path.clone(), (*stamp, read(&root.join(path))))).collect::<Vec<_>>();
        std::thread::scope(|s| {
            let parts: Vec<_> = new.chunks(some).map(|part| s.spawn(move || read_some(part))).collect();
            files.extend(parts.into_iter().flat_map(|p| p.join().unwrap_or_default()));
        });
        self.by_guid = HashMap::new();
        for (path, (_, guid)) in files.iter().filter(|(_, (_, guid))| !guid.is_empty()) {
            self.by_guid.entry(guid.clone()).or_default().push(path.clone());
        }
        (self.root, self.files) = (root.to_path_buf(), files);
        Ok(())
    }
}

impl Guids {
    /// By guid, the `.meta` files of the collection at `root` that have it.
    pub(super) fn find(&self, id: &str, root: &Path, guids: &[String]) -> Result<BTreeMap<String, Vec<String>>, String> {
        if guids.len() > MAX_GUIDS {
            return Err(format!("At most {MAX_GUIDS} ids can be looked up at once."));
        }
        let known = self.0.lock().unwrap_or_else(|e| e.into_inner()).entry(id.to_string()).or_default().clone();
        let mut known = known.lock().unwrap_or_else(|e| e.into_inner());
        if !known.all(root, guids) {
            known.refresh(root)?;
        }
        let paths = |guid: &String| {
            let mut paths = known.by_guid.get(guid)?.clone();
            paths.sort();
            Some((guid.clone(), paths))
        };
        Ok(guids.iter().filter_map(paths).collect())
    }

    pub(super) fn forget(&self, id: &str) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
    }
}
