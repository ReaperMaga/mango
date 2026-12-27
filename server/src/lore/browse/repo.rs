//! One repository, as the person who asks sees it: its branches, revisions, folders and changes. What belongs to a revision
//! never changes, so it is kept in memory for the next one who asks; every request asks Lore for the repository itself first,
//! so nobody is answered from memory what Lore would not show them. Folders with something of a linked repository are not kept:
//! that one was not asked for.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use bytes::Bytes;
use futures_util::{StreamExt, TryStreamExt};

use super::cache::Cache;
use super::client::{Client, Fail};
use super::content::{Piece, Source};
use super::wire::{self, call};
use super::{Id, Sig, MAX_PATH, NO_SIG};

/// Entries of a folder that are answered.
pub const MAX_ENTRIES: usize = 2000;
/// Entries of a folder that are looked at to find the folders among them, which come first.
const MAX_SORTED: usize = 5000;
/// Entries read to find one by its name.
const MAX_SEARCHED: usize = 1_000_000;
/// Revisions remembered while a folder is read. Entries that name one after those are told without.
const MAX_REVISIONS: usize = 20_000;
pub const MAX_CHANGES: usize = 2000;
/// A message, or the name of who made a revision, longer than this is cut.
const MAX_MESSAGE: usize = 8 << 10;
/// Questions to Lore at once, for one request.
const AT_ONCE: usize = 16;

/// Kept between requests. About 100 MiB at most.
pub struct Kept {
    revisions: Cache<(Id, Sig), Arc<Rev>>,
    folders: Cache<(Id, Sig, String), Arc<Folder>>,
    entries: Cache<(Id, Sig, String), Option<Arc<Entry>>>,
    changes: Cache<(Id, Sig), Arc<Changes>>,
}

impl Default for Kept {
    fn default() -> Self {
        Self { revisions: Cache::new(32 << 20), folders: Cache::new(32 << 20), entries: Cache::new(8 << 20), changes: Cache::new(32 << 20) }
    }
}

impl Kept {
    pub fn clear(&self) {
        self.revisions.clear();
        self.folders.clear();
        self.entries.clear();
        self.changes.clear();
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Rev {
    pub sig: Sig,
    pub number: u64,
    pub branch: Option<Id>,
    pub message: String,
    pub at: i64,
    /// Who made it, as Lore wrote it down.
    pub by: String,
    /// The one before it, and the one merged into it.
    pub parent: Option<Sig>,
    pub merged: Option<Sig>,
}

/// Bytes as an id or a signature; none for all zeros, which is Lore's way of saying so.
pub fn exact<const N: usize>(bytes: &[u8]) -> Option<[u8; N]> {
    bytes.try_into().ok().filter(|b| *b != [0; N])
}

fn cut(mut text: String) -> String {
    if text.len() > MAX_MESSAGE {
        let end = (0..=MAX_MESSAGE).rev().find(|i| text.is_char_boundary(*i)).unwrap_or_default();
        text.truncate(end);
        text.push('…');
    }
    text
}

impl Rev {
    pub fn read(r: wire::Revision) -> Option<Self> {
        let parent = |p: Option<wire::Parent>| p.and_then(|p| exact(&p.signature));
        Some(Self {
            sig: exact(&r.signature)?,
            number: r.number,
            branch: r.identifier.and_then(|i| exact(&i.branch_id)),
            message: cut(r.message),
            at: r.timestamp as i64,
            by: cut(if r.created_by.is_empty() { r.committed_by } else { r.created_by }),
            parent: parent(r.parent),
            merged: parent(r.merged),
        })
    }

    fn weight(&self) -> usize {
        300 + self.message.len() + self.by.len()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    Dir,
    File,
    /// Another repository, linked in here.
    Link,
}

impl Kind {
    fn read(kind: i32) -> Self {
        match kind {
            wire::DIRECTORY => Self::Dir,
            wire::FILE => Self::File,
            _ => Self::Link,
        }
    }
}

/// A content, and the repository it is in: another one below a link.
#[derive(Debug, Clone, PartialEq)]
pub struct Place {
    pub repo: Id,
    pub address: wire::Address,
}

#[derive(Debug, Clone)]
pub struct Entry {
    pub name: String,
    pub kind: Kind,
    pub size: u64,
    pub executable: bool,
    /// The revision that changed it last, and the repository that is in: another one below a link.
    pub repo: Id,
    pub last: Option<Arc<Rev>>,
    pub place: Option<Place>,
}

impl Entry {
    fn weight(&self) -> usize {
        300 + self.name.len() + self.last.as_ref().map_or(0, |r| r.weight())
    }
}

#[derive(Debug)]
pub struct Folder {
    pub entries: Vec<Entry>,
    pub more: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Add,
    Modify,
    Delete,
    Move,
    Copy,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Change {
    pub path: String,
    pub from: Option<String>,
    pub action: Action,
    pub kind: Kind,
    pub old: Option<Place>,
    pub new: Option<Place>,
}

#[derive(Debug)]
pub struct Changes {
    pub list: Vec<Change>,
    pub more: bool,
}

/// The repositories a stream has named so far, by index.
struct Partitions(HashMap<u32, Id>);

impl Partitions {
    fn new(own: Id) -> Self {
        Self(HashMap::from([(0, own)]))
    }
    fn learn(&mut self, p: Option<wire::Partition>) {
        if let Some((index, id)) = p.and_then(|p| Some((p.index, exact(&p.id)?))) {
            self.0.insert(index, id);
        }
    }
    fn get(&self, index: u32) -> Result<Id, Fail> {
        self.0.get(&index).copied().ok_or_else(|| Fail::broken("an unknown linked repository"))
    }
}

#[derive(Clone)]
pub struct Repo {
    pub client: Client,
    pub kept: Arc<Kept>,
    pub id: Id,
    pub record: Arc<wire::Repository>,
}

impl Repo {
    pub fn new(client: &Client, kept: &Arc<Kept>, record: wire::Repository) -> Option<Self> {
        Some(Self { client: client.clone(), kept: kept.clone(), id: exact(&record.id)?, record: Arc::new(record) })
    }

    pub async fn open(client: &Client, kept: &Arc<Kept>, id: Id) -> Result<Self, Fail> {
        let answer: wire::OneRepository = client.one(call::REPOSITORY, None, wire::ById { id: Some(sent(&id)) }).await?;
        answer.repository.and_then(|r| Self::new(client, kept, r)).ok_or(Fail::Missing)
    }

    /// At most `most` branches, in no order.
    pub async fn branches(&self, most: usize) -> Result<Vec<wire::Branch>, Fail> {
        let answers = self.client.many::<_, wire::OneBranch>(call::BRANCHES, Some(self.id), wire::Everything {}).await?;
        let branches = answers.try_filter_map(|b| async move { Ok(b.branch.filter(|b| !b.deleted)) });
        Ok(branches.take(most).try_collect().await?)
    }

    pub async fn branch(&self, id: &[u8]) -> Result<wire::Branch, Fail> {
        let answer: wire::OneBranch = self.client.one(call::BRANCH, Some(self.id), wire::ById { id: Some(sent(id)) }).await?;
        answer.branch.filter(|b| !b.deleted).ok_or(Fail::Missing)
    }

    /// A branch's newest revision; none when nothing was ever pushed to it.
    pub async fn tip(&self, branch: &[u8]) -> Result<Option<Sig>, Fail> {
        Ok(exact(&self.branch(branch).await?.latest))
    }

    pub async fn revision(&self, sig: Sig) -> Result<Arc<Rev>, Fail> {
        self.revision_in(self.id, sig).await
    }

    async fn revision_in(&self, repo: Id, sig: Sig) -> Result<Arc<Rev>, Fail> {
        if let Some(rev) = self.kept.revisions.get(&(repo, sig)) {
            return Ok(rev);
        }
        let answer: wire::OneRevision = self.client.one(call::REVISION, Some(repo), wire::BySignature { signature: Some(sent(&sig)) }).await?;
        let rev = answer.revision.and_then(Rev::read).filter(|r| r.sig == sig).ok_or(Fail::Missing)?;
        let (weight, rev) = (rev.weight(), Arc::new(rev));
        self.kept.revisions.put((repo, sig), rev.clone(), weight);
        Ok(rev)
    }

    /// All of these, in their order.
    pub async fn revisions(&self, sigs: Vec<Sig>) -> Result<Vec<Arc<Rev>>, Fail> {
        let each = sigs.into_iter().map(|sig| self.revision(sig));
        futures_util::stream::iter(each.collect::<Vec<_>>()).buffered(AT_ONCE).try_collect().await
    }

    /// `most` revisions from `start` back, each the first parent of the one before, and the one after those.
    pub async fn back_from(&self, start: Sig, most: usize) -> Result<(Vec<Sig>, Option<Sig>), Fail> {
        let (mut found, mut at) = (Vec::new(), Some(start));
        while let Some(from) = at.filter(|_| found.len() <= most) {
            let page: wire::Revisions = self.client.one(call::REVISIONS, Some(self.id), wire::BySignature { signature: Some(sent(&from)) }).await?;
            at = page.older.as_deref().and_then(exact);
            found.extend(from_anchor(page.items, from)?);
        }
        let next = found.get(most).copied().or(at);
        found.truncate(most);
        Ok((found, next))
    }

    // --- folders

    pub async fn folder(&self, at: Sig, path: &str) -> Result<Arc<Folder>, Fail> {
        let key = (self.id, at, path.to_string());
        if let Some(folder) = self.kept.folders.get(&key) {
            return Ok(folder);
        }
        let (mut folder, _) = self.read(at, path, None).await?;
        let named: HashMap<(Id, Sig), Arc<Rev>> = folder.entries.iter().filter_map(|e| e.last.clone().map(|r| ((e.repo, r.sig), r))).collect();
        let each: Vec<_> = named.into_iter().map(|(key, known)| async move { Ok::<_, Fail>((key, self.in_full(key.0, known).await?)) }).collect();
        let last: HashMap<(Id, Sig), (Arc<Rev>, bool)> = futures_util::stream::iter(each).buffer_unordered(AT_ONCE).try_collect().await?;
        // Only what was told in full is kept: Lore may know more the next time.
        let mut full = true;
        for entry in &mut folder.entries {
            let found = entry.last.take().and_then(|r| last.get(&(entry.repo, r.sig)).cloned());
            full &= found.as_ref().is_some_and(|f| f.1);
            entry.last = found.map(|f| f.0);
        }
        let (weight, folder) = (300 + folder.entries.iter().map(Entry::weight).sum::<usize>(), Arc::new(folder));
        if full && folder.entries.iter().all(|e| self.owns(e)) {
            self.kept.folders.put(key, folder.clone(), weight);
        }
        Ok(folder)
    }

    /// Whether an entry is this repository's own. A link is; what is below it isn't.
    fn owns(&self, e: &Entry) -> bool {
        e.kind == Kind::Link || e.repo == self.id && e.place.as_ref().is_none_or(|p| p.repo == self.id)
    }

    /// What a tree says of a revision leaves out who created it and what it merged. False when no more than that could be had.
    async fn in_full(&self, repo: Id, known: Arc<Rev>) -> Result<(Arc<Rev>, bool), Fail> {
        match self.revision_in(repo, known.sig).await {
            Err(Fail::Missing | Fail::Broken) => Ok((known, false)),
            other => Ok((other?, true)),
        }
    }

    /// The file, folder or link at a path that is not empty.
    pub async fn entry(&self, at: Sig, path: &str) -> Result<Option<Arc<Entry>>, Fail> {
        let (parent, name) = path.rsplit_once('/').unwrap_or(("", path));
        if let Some(folder) = self.kept.folders.get(&(self.id, at, parent.to_string())) {
            let found = folder.entries.iter().find(|e| e.name == name);
            if found.is_some() || !folder.more {
                return Ok(found.cloned().map(Arc::new));
            }
        }
        let key = (self.id, at, path.to_string());
        if let Some(entry) = self.kept.entries.get(&key) {
            return Ok(entry);
        }
        let found = match self.read(at, parent, Some(name)).await {
            Ok((_, found)) => found,
            // Not kept: it is also the answer for a linked repository this person may not see.
            Err(Fail::Missing) => return Ok(None),
            Err(e) => return Err(e),
        };
        let mut full = true;
        let found = match found {
            Some(mut entry) => {
                full = false;
                if let Some(last) = entry.last.take() {
                    let (last, all) = self.in_full(entry.repo, last).await?;
                    (entry.last, full) = (Some(last), all);
                }
                Some(Arc::new(entry))
            }
            None => None,
        };
        let weight = 200 + path.len() + found.as_ref().map_or(0, |e| e.weight());
        if full && found.as_ref().is_none_or(|e| self.owns(e)) {
            self.kept.entries.put(key, found.clone(), weight);
        }
        Ok(found)
    }

    async fn read(&self, at: Sig, path: &str, wanted: Option<&str>) -> Result<(Folder, Option<Entry>), Fail> {
        match self.ask_tree(at, path, wanted, false).await {
            // Lore looks into a link from above it, not at the link itself.
            Err(Fail::Missing) if !path.is_empty() => {
                let (parent, name) = path.rsplit_once('/').unwrap_or(("", path));
                match self.ask_tree(at, parent, Some(name), false).await?.1 {
                    Some(entry) if entry.kind == Kind::Link => self.ask_tree(at, path, wanted, true).await,
                    _ => Err(Fail::Missing),
                }
            }
            other => other,
        }
    }

    /// A folder's entries, or the one with this name. Only as much of the answer is read, and kept, as is needed. `link`: the
    /// folder is one, so it is asked for with everything beside it.
    async fn ask_tree(&self, at: Sig, path: &str, wanted: Option<&str>, link: bool) -> Result<(Folder, Option<Entry>), Fail> {
        let from = if link { path.rsplit_once('/').map_or("", |p| p.0) } else { path };
        let request = wire::TreeRequest {
            signature: Some(sent(&at)),
            path: Some(from.to_string()).filter(|p| !p.is_empty()),
            depth: Some(if link { 2 } else { 1 }),
            with_last_revision: true,
        };
        let mut items = self.client.many::<_, wire::TreeItem>(call::TREE, Some(self.id), request).await?;
        let (mut partitions, mut revisions) = (Partitions::new(self.id), HashMap::new());
        let (mut entries, mut more, mut seen) = (Vec::new(), false, 0);
        while let Some(item) = items.message().await? {
            partitions.learn(item.partition);
            if let Some((index, within, rev)) = item.revision.and_then(|r| Some((r.index, r.partition, Rev::read(r.revision?)?))) {
                if revisions.len() < MAX_REVISIONS {
                    // Enough to ask for it: `in_full`.
                    let rev = if wanted.is_some() { Rev { message: String::new(), ..rev } } else { rev };
                    revisions.insert(index, (partitions.get(within)?, Arc::new(rev)));
                }
            }
            let Some(node) = item.node else { continue };
            seen += 1;
            if node.path.len() > MAX_PATH {
                // Nobody could ask for it, and names have no limit in Lore.
                more = true;
                continue;
            }
            let (parent, name) = node.path.rsplit_once('/').unwrap_or(("", &node.path));
            if name.is_empty() || link && parent != path || wanted.is_some_and(|w| w != name) {
                if seen >= MAX_SEARCHED {
                    return Err(Fail::Slow);
                }
                continue;
            }
            let kind = Kind::read(node.kind);
            let within = partitions.get(node.partition)?;
            let (repo, last) = revisions.get(&node.last_revision).cloned().map_or((within, None), |(repo, rev)| (repo, Some(rev)));
            let entry = Entry {
                name: name.to_string(),
                kind,
                size: node.size,
                executable: kind == Kind::File && node.mode & 1 != 0,
                repo,
                last,
                place: node.address.map(|address| Place { repo: within, address }),
            };
            if wanted.is_some() {
                return Ok((Folder { entries: Vec::new(), more: true }, Some(entry)));
            }
            if entries.len() == MAX_SORTED {
                more = true;
                break;
            }
            entries.push(entry);
        }
        entries.sort_by_cached_key(|e| (e.kind != Kind::Dir, e.name.to_lowercase(), e.name.clone()));
        more |= entries.len() > MAX_ENTRIES;
        entries.truncate(MAX_ENTRIES);
        Ok((Folder { entries, more }, None))
    }

    // --- changes

    /// What a revision changed, against its first parent.
    pub async fn changes(&self, rev: &Rev) -> Result<Arc<Changes>, Fail> {
        let key = (self.id, rev.sig);
        if let Some(changes) = self.kept.changes.get(&key) {
            return Ok(changes);
        }
        let (mut list, mut more) = (Vec::new(), false);
        self.each_change(rev, |change| {
            let full = list.len() == MAX_CHANGES;
            if full || change.path.len() > MAX_PATH || change.from.as_ref().is_some_and(|f| f.len() > MAX_PATH) {
                more = true;
            } else {
                list.push(change);
            }
            !full
        })
        .await?;
        pair_moves(&mut list);
        list.sort_by(|a, b| a.path.cmp(&b.path));
        let weight = list.iter().map(|c| 400 + c.path.len() + c.from.as_ref().map_or(0, String::len)).sum::<usize>() + 100;
        let changes = Arc::new(Changes { list, more });
        if changes.list.iter().all(|c| c.kind == Kind::Link || [&c.old, &c.new].into_iter().flatten().all(|p| p.repo == self.id)) {
            self.kept.changes.put(key, changes.clone(), weight);
        }
        Ok(changes)
    }

    /// What a revision did to the file or link at a path. A folder there may have taken its place, or made room for it.
    pub async fn change(&self, rev: &Rev, path: &str) -> Result<Option<Change>, Fail> {
        let is = |c: &Change| c.path == path && c.kind != Kind::Dir;
        let changes = self.changes(rev).await?;
        let mut found = changes.list.iter().find(|c| is(c)).cloned();
        if found.is_none() && changes.more {
            self.each_change(rev, |change| {
                if is(&change) {
                    found = Some(change);
                }
                found.is_none()
            })
            .await?;
        }
        Ok(found)
    }

    /// Hands over one change after the other, until `go_on` has enough.
    async fn each_change(&self, rev: &Rev, mut go_on: impl FnMut(Change) -> bool) -> Result<(), Fail> {
        // The first revision is compared with nothing, which is all zeros.
        let request = wire::ChangesRequest { from: Some(sent(&rev.parent.unwrap_or(NO_SIG))), to: Some(sent(&rev.sig)) };
        let mut items = self.client.many::<_, wire::ChangesItem>(call::CHANGES, Some(self.id), request).await?;
        let mut partitions = Partitions::new(self.id);
        while let Some(item) = items.message().await? {
            partitions.learn(item.partition);
            let Some(change) = item.change.or_else(|| item.conflict?.to) else { continue };
            let repo = partitions.get(change.partition)?;
            if let Some(change) = read_change(change, repo) {
                if !go_on(change) {
                    break;
                }
            }
        }
        Ok(())
    }
}

fn read_change(c: wire::Change, repo: Id) -> Option<Change> {
    let kind = Kind::read(c.kind);
    let action = match c.action {
        wire::ADD => Action::Add,
        wire::DELETE => Action::Delete,
        wire::MOVE => Action::Move,
        wire::COPY => Action::Copy,
        // A folder something changed in has not changed itself.
        wire::KEEP if kind == Kind::Dir => return None,
        // Still there, with something else in it.
        wire::KEEP => Action::Modify,
        _ => return None,
    };
    let place = |a: Option<wire::Address>| a.map(|address| Place { repo, address });
    Some(Change { path: c.path, from: Some(c.from).filter(|f| !f.is_empty()), action, kind, old: place(c.old), new: place(c.new) })
}

/// Of a revision that is committed Lore tells a move as a deletion and an addition. A file keeps its context (its identity,
/// made when it was added) wherever it goes, so the two halves are known by it.
fn pair_moves(list: &mut Vec<Change>) {
    let identity = |p: &Option<Place>| p.as_ref().filter(|p| p.address.context.iter().any(|b| *b != 0)).map(|p| (p.repo, p.address.context.clone()));
    let is = |c: &Change, action| c.action == action && c.kind == Kind::File;
    let mut gone: HashMap<_, _> = list.iter().filter(|c| is(c, Action::Delete)).filter_map(|c| Some((identity(&c.old)?, c.clone()))).collect();
    let mut moved = HashSet::new();
    for change in list.iter_mut().filter(|c| is(c, Action::Add)) {
        if let Some(before) = identity(&change.new).and_then(|id| gone.remove(&id)) {
            moved.insert(before.path.clone());
            (change.action, change.from, change.old) = (Action::Move, Some(before.path), before.old);
        }
    }
    list.retain(|c| !(is(c, Action::Delete) && moved.contains(&c.path)));
}

/// A page's revisions from the one asked for on. Lore answers whole pages of its own, which may begin with newer ones.
fn from_anchor(items: Vec<wire::RevisionItem>, anchor: Sig) -> Result<Vec<Sig>, Fail> {
    let sigs: Vec<Sig> = items.iter().filter_map(|i| exact(&i.signature)).collect();
    let at = sigs.iter().position(|s| *s == anchor).ok_or_else(|| Fail::broken("a page without the revision it was asked for"))?;
    Ok(sigs[at..].to_vec())
}

fn sent(id: &[u8]) -> Bytes {
    Bytes::copy_from_slice(id)
}

/// Where a file's pieces come from: the repository it is in, and what it was stored as.
pub struct Pieces {
    client: Client,
    repo: Id,
    context: Bytes,
}

impl Pieces {
    pub fn new(client: &Client, place: &Place) -> Self {
        Self { client: client.clone(), repo: place.repo, context: place.address.context.clone() }
    }
}

impl Source for Pieces {
    async fn get(&self, wanted: Vec<Sig>) -> Result<HashMap<Sig, Piece>, Fail> {
        let most = wanted.len();
        let asked = wanted.iter().map(|hash| wire::Address { hash: sent(hash), context: self.context.clone() }).collect();
        let mut answers = self.client.each::<_, wire::Content>(call::CONTENT, Some(self.repo), asked).await?;
        let mut pieces = HashMap::new();
        for _ in 0..most {
            let Some(answer) = answers.message().await? else { break };
            match answer.status.filter(|s| s.code != 0) {
                None => {}
                Some(s) if s.code == tonic::Code::NotFound as u32 => continue,
                Some(s) => return Err(tonic::Status::new((s.code as i32).into(), s.message).into()),
            }
            let hash = answer.address.and_then(|a| exact(&a.hash)).filter(|h| wanted.contains(h));
            let (Some(hash), Some(f)) = (hash, answer.fragment) else { return Err(Fail::broken("a piece nobody asked for")) };
            if f.size_payload as usize != answer.payload.len() {
                return Err(Fail::broken("a piece of another size than it says"));
            }
            pieces.insert(hash, Piece { flags: f.flags, size: f.size_content, payload: answer.payload });
        }
        Ok(pieces)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(n: u8) -> wire::RevisionItem {
        wire::RevisionItem { number: n.into(), signature: vec![n; 32].into() }
    }

    #[test]
    fn a_page_begins_where_it_was_asked_to() {
        let page = || vec![item(9), item(8), item(7)];
        assert_eq!(from_anchor(page(), [8; 32]).unwrap(), [[8; 32], [7; 32]]);
        assert_eq!(from_anchor(page(), [9; 32]).unwrap().len(), 3);
        assert_eq!(from_anchor(page(), [1; 32]), Err(Fail::Broken));
    }

    #[test]
    fn keep_is_a_modification_and_folders_are_not() {
        let address = |n: u8| Some(wire::Address { hash: vec![n; 32].into(), context: vec![n; 16].into() });
        let c = |action, kind| wire::Change { path: "a/b".into(), action, kind, old: address(1), new: address(2), ..Default::default() };
        let read = read_change(c(wire::KEEP, wire::FILE), [3; 16]).unwrap();
        assert_eq!((read.action, read.kind, read.from, read.new.unwrap().repo), (Action::Modify, Kind::File, None, [3; 16]));
        assert_eq!(read_change(c(wire::KEEP, wire::DIRECTORY), [3; 16]), None);
        assert_eq!(read_change(c(wire::ADD, wire::DIRECTORY), [3; 16]).unwrap().kind, Kind::Dir);
    }

    #[test]
    fn a_file_is_followed_by_its_identity() {
        let change = |path: &str, action, context: u8, hash: u8| {
            let place = Some(Place { repo: [1; 16], address: wire::Address { hash: vec![hash; 32].into(), context: vec![context; 16].into() } });
            let (old, new) = if action == Action::Delete { (place, None) } else { (None, place) };
            Change { path: path.into(), from: None, action, kind: Kind::File, old, new }
        };
        // Moved and changed at once; the same content in another file; two without an identity.
        let mut list = vec![
            change("a", Action::Delete, 5, 1),
            change("b/a", Action::Add, 5, 2),
            change("c", Action::Delete, 6, 3),
            change("d", Action::Add, 7, 3),
            change("e", Action::Delete, 0, 4),
            change("f", Action::Add, 0, 4),
        ];
        pair_moves(&mut list);
        let told: Vec<_> = list.iter().map(|c| (c.path.as_str(), c.action, c.from.as_deref())).collect();
        let (add, delete) = (Action::Add, Action::Delete);
        assert_eq!(told, [("b/a", Action::Move, Some("a")), ("c", delete, None), ("d", add, None), ("e", delete, None), ("f", add, None)]);
        assert_eq!((list[0].old.clone().unwrap().address.hash[0], list[0].new.clone().unwrap().address.hash[0]), (1, 2));
    }

    #[test]
    fn a_revision_is_read_with_care() {
        let r = wire::Revision { signature: vec![1; 32].into(), committed_by: "ben".into(), message: "ä".repeat(MAX_MESSAGE), ..Default::default() };
        let rev = Rev::read(r.clone()).unwrap();
        assert_eq!((rev.by.as_str(), rev.branch, rev.parent, rev.message.len()), ("ben", None, None, MAX_MESSAGE + 3));
        assert_eq!(Rev::read(wire::Revision { created_by: "ada".into(), ..r.clone() }).unwrap().by, "ada");
        assert_eq!(Rev::read(wire::Revision { created_by: "a".repeat(1 << 20), ..r.clone() }).unwrap().by.len(), MAX_MESSAGE + 3);
        assert_eq!(Rev::read(wire::Revision { signature: vec![0; 32].into(), ..r.clone() }), None);
        assert_eq!(Rev::read(wire::Revision { signature: vec![1; 31].into(), ..r }), None);
    }
}
