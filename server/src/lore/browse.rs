//! Looking into the repositories, for the dashboard: files, contents, history and who did what. This server asks its own Lore
//! server over gRPC on loopback, always as the person who asks ([`crate::oidc::reading_token`]), and only ever reads: there is
//! no call here that changes anything ([`wire::call`]).
//!
//! What a repository holds is its people's, not ours: contents are never trusted ([`raw`]), and whatever is read, waited for
//! or kept has a limit.

mod cache;
mod client;
mod content;
mod diff;
mod raw;
mod repo;
#[cfg(test)]
mod tests;
mod wire;

use std::collections::{BinaryHeap, HashMap, HashSet};
use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::rejection::QueryRejection;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::get;
use axum::Json;
use futures_util::{StreamExt, TryStreamExt};
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use tokio::sync::Semaphore;

use crate::api::{ApiError, ApiResult};
use crate::auth::Caller;
use crate::state::AppState;
use client::{Client, Fail};
use content::{Reader, Trouble};
pub(crate) use raw::{disposition, picture};
use repo::{exact, Action, Change, Entry, Kept, Kind, Place, Pieces, Repo, Rev};

type Id = [u8; 16];
type Sig = [u8; 32];
const NO_SIG: Sig = [0; 32];

/// For everything but sending a file, which goes on as long as it moves.
const PATIENCE: Duration = Duration::from_secs(20);
const REQUESTS_AT_ONCE: usize = 32;
const DOWNLOADS_AT_ONCE: usize = 32;

/// On the overview: repositories shown, and what of each is looked at for its newest change.
const MAX_REPOS: usize = 500;
const MAX_TIPS: usize = 50;
const MAX_BRANCHES: usize = 1000;
/// Repositories the newest changes of all are taken from, and how many are told.
const RECENT_REPOS: usize = 30;
const RECENT: usize = 20;
/// Revisions on a page of a history. With a path each takes a look at a folder.
const PAGE: usize = 50;
const PATH_PAGE: usize = 25;
/// Revisions looked at to find who works here.
const COUNTED: usize = 500;
const MAX_TEXT: u64 = 1 << 20;
const MAX_PICTURE: u64 = 20 << 20;
const MAX_PATH: usize = 4096;

/// What the routes here share.
pub struct Browse {
    line: client::Line,
    kept: Arc<Kept>,
    requests: Semaphore,
    downloads: Arc<Semaphore>,
}

impl Default for Browse {
    fn default() -> Self {
        Self { line: Default::default(), kept: Arc::default(), requests: Semaphore::new(REQUESTS_AT_ONCE), downloads: Arc::new(Semaphore::new(DOWNLOADS_AT_ONCE)) }
    }
}

impl Browse {
    /// The store was deleted.
    pub fn forget(&self) {
        self.kept.clear();
    }
}

// --- what is asked

#[derive(Deserialize, Default)]
#[serde(default)]
struct Asked {
    rev: Option<String>,
    branch: Option<String>,
    path: String,
    before: Option<String>,
    download: Option<String>,
}

type AskedFor = Result<Query<Asked>, QueryRejection>;

fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write;
    bytes.iter().fold(String::with_capacity(bytes.len() * 2), |mut s, b| {
        let _ = write!(s, "{b:02x}");
        s
    })
}

fn unhex<const N: usize>(text: &str, what: &str) -> Result<[u8; N], ApiError> {
    let digits = text.as_bytes();
    let mut out = [0; N];
    if digits.len() != 2 * N || !digits.iter().all(u8::is_ascii_hexdigit) {
        return Err(ApiError::invalid(format!("That is no {what}: it has {} hex digits.", 2 * N)));
    }
    for (to, pair) in out.iter_mut().zip(digits.as_chunks::<2>().0) {
        let digit = |d: u8| (d as char).to_digit(16).unwrap_or_default() as u8;
        *to = digit(pair[0]) << 4 | digit(pair[1]);
    }
    Ok(out)
}

/// A path as Lore has it: from the top of the repository, empty for the top itself. Lore reads `\` as `/`, so no name has one.
fn checked(path: &str) -> Result<&str, ApiError> {
    let fine = path.is_empty() || path.split('/').all(|p| !matches!(p, "" | "." | "..")) && !path.contains(['\0', '\\']);
    if fine && path.len() <= MAX_PATH {
        Ok(path)
    } else {
        Err(ApiError::invalid("That is no path in a repository: it starts at its top, without .. and without a / at either end."))
    }
}

fn no(code: &'static str, message: &str) -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, code, message)
}
fn no_repo() -> ApiError {
    no("no_repo", "There is no such repository on the Lore server.")
}
fn no_branch() -> ApiError {
    no("no_branch", "There is no such branch in this repository.")
}
fn no_revision() -> ApiError {
    no("no_revision", "There is no such revision in this repository.")
}
fn no_file() -> ApiError {
    no("no_file", "There is nothing at this path in this revision.")
}

impl From<Trouble> for ApiError {
    fn from(t: Trouble) -> Self {
        match t {
            Trouble::Erased => ApiError::new(StatusCode::GONE, "erased", "The content of this file was erased from the Lore server."),
            Trouble::Oodle => ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "unsupported", "This file is packed with Oodle, which Mango Cloud can't unpack. Get it with the lore command."),
            Trouble::Broken(why) => Fail::broken(why).into(),
            Trouble::Lore(f) => f.or(no_file),
        }
    }
}

/// One request's work: when its turn comes, and not for ever.
async fn within<T>(state: &AppState, work: impl Future<Output = Result<T, ApiError>>) -> Result<T, ApiError> {
    let work = async {
        let _turn = state.lore.0.browse.requests.acquire().await;
        work.await
    };
    tokio::time::timeout(PATIENCE, work).await.unwrap_or_else(|_| Err(client::slow()))
}

async fn open(state: &AppState, caller: Caller, repo: &str) -> Result<Repo, ApiError> {
    let id: Id = unhex(repo, "repository")?;
    let client = Client::new(state, caller).await?;
    Repo::open(&client, &state.lore.0.browse.kept, id).await.map_err(|f| f.or(no_repo))
}

fn asked(query: AskedFor) -> Result<Asked, ApiError> {
    let Query(asked) = query.map_err(|_| ApiError::invalid("This address can't be read."))?;
    checked(&asked.path)?;
    Ok(asked)
}

/// The revision someone means. None when nothing was pushed there yet.
async fn wanted(repo: &Repo, asked: &Asked) -> Result<Option<Sig>, ApiError> {
    if let Some(rev) = &asked.rev {
        return Ok(Some(known(repo, rev).await?.sig));
    }
    let branch = match &asked.branch {
        Some(id) => unhex::<16>(id, "branch")?.to_vec(),
        None => repo.record.default_branch_id.to_vec(),
    };
    repo.tip(&branch).await.map_err(|f| f.or(no_branch))
}

async fn known(repo: &Repo, rev: &str) -> Result<Arc<Rev>, ApiError> {
    repo.revision(unhex(rev, "revision")?).await.map_err(|f| f.or(no_revision))
}

// --- what is answered (docs/development/mango-cloud.md)

#[derive(Serialize, Clone, PartialEq, Eq, Hash)]
struct LorePerson {
    handle: String,
    name: Option<String>,
}

#[derive(Serialize)]
struct LoreRevision {
    rev: String,
    number: u64,
    branch: Option<String>,
    message: String,
    at: i64,
    by: LorePerson,
    merge: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LoreRepo {
    id: String,
    name: String,
    description: String,
    created_at: u64,
    created_by: LorePerson,
    /// Its name.
    default_branch: String,
    latest: Option<LoreRevision>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LoreBranch {
    id: String,
    name: String,
    is_default: bool,
    created_at: u64,
    created_by: LorePerson,
    latest: Option<LoreRevision>,
}

#[derive(Serialize)]
struct Named {
    id: String,
    name: String,
}

#[derive(Serialize)]
struct LoreRecent {
    repo: Named,
    branch: Named,
    revision: LoreRevision,
}

#[derive(Serialize)]
struct LoreRepos {
    repos: Vec<LoreRepo>,
    recent: Vec<LoreRecent>,
}

#[derive(Serialize)]
struct LoreRepoDetail {
    #[serde(flatten)]
    repo: LoreRepo,
    branches: Vec<LoreBranch>,
}

#[derive(Serialize)]
struct LoreEntry {
    name: String,
    kind: &'static str,
    size: u64,
    executable: bool,
    last: Option<LoreRevision>,
}

#[derive(Serialize)]
struct LoreFolder {
    rev: String,
    path: String,
    entries: Vec<LoreEntry>,
    more: bool,
}

#[derive(Serialize)]
struct LoreFile {
    rev: String,
    path: String,
    size: u64,
    kind: &'static str,
    text: Option<String>,
    last: Option<LoreRevision>,
}

#[derive(Serialize)]
struct LoreHistory {
    revisions: Vec<LoreRevision>,
    next: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LoreContributor {
    person: LorePerson,
    revisions: usize,
    last_at: i64,
}

#[derive(Serialize)]
struct LorePeople {
    people: Vec<LoreContributor>,
    counted: usize,
    all: bool,
}

#[derive(Serialize)]
struct LoreChange {
    path: String,
    from: Option<String>,
    action: &'static str,
    kind: &'static str,
}

#[derive(Serialize)]
struct LoreRevisionDetail {
    #[serde(flatten)]
    revision: LoreRevision,
    parents: Vec<String>,
    changes: Vec<LoreChange>,
    more: bool,
}

#[derive(Serialize)]
struct LoreDiff {
    path: String,
    from: Option<String>,
    added: usize,
    removed: usize,
    binary: bool,
    large: bool,
    text: Option<String>,
}

fn kind(k: Kind) -> &'static str {
    match k {
        Kind::Dir => "dir",
        Kind::File => "file",
        Kind::Link => "link",
    }
}

/// Who Lore's names are. It writes the handle on what is made through its CLI; an id is understood too. Someone deleted keeps
/// their name here.
struct People(HashMap<String, LorePerson>);

impl People {
    async fn find<'a>(state: &AppState, written: impl IntoIterator<Item = &'a str>) -> Result<Self, ApiError> {
        let written: HashSet<String> = written.into_iter().map(str::to_string).collect();
        let found = state.db.run(move |c| {
            let find = |c: &rusqlite::Connection| -> rusqlite::Result<HashMap<String, LorePerson>> {
                let mut people = c.prepare("SELECT handle, name FROM people WHERE handle = ?1 OR id = ?1")?;
                let mut found = HashMap::new();
                for who in written {
                    if let Some(person) = people.query_row([&who], |r| Ok(LorePerson { handle: r.get(0)?, name: r.get(1)? })).optional()? {
                        found.insert(who, person);
                    }
                }
                Ok(found)
            };
            find(c).map_err(|e| e.to_string())
        });
        found.await.map(Self).map_err(|e| Fail::broken(e).into())
    }

    fn person(&self, written: &str) -> LorePerson {
        self.0.get(written).cloned().unwrap_or_else(|| LorePerson { handle: written.to_string(), name: None })
    }

    fn revision(&self, r: &Rev) -> LoreRevision {
        LoreRevision {
            rev: hex(&r.sig),
            number: r.number,
            branch: r.branch.map(|b| hex(&b)),
            message: r.message.clone(),
            at: r.at,
            by: self.person(&r.by),
            merge: r.merged.is_some(),
        }
    }

    fn repo(&self, of: &Tips) -> LoreRepo {
        let r = &of.repo.record;
        LoreRepo {
            id: hex(&of.repo.id),
            name: r.name.clone(),
            description: r.description.clone(),
            created_at: r.created,
            created_by: self.person(&r.creator),
            default_branch: of.branches.iter().find(|(b, _)| b.id == r.default_branch_id).map_or(&r.default_branch_name, |(b, _)| &b.name).clone(),
            latest: of.newest().map(|r| self.revision(r)),
        }
    }
}

// --- repositories

/// A repository's branches, each with its newest revision; the default one first, then by newest change.
struct Tips {
    repo: Repo,
    branches: Vec<(wire::Branch, Option<Arc<Rev>>)>,
}

impl Tips {
    async fn of(repo: Repo, most: usize) -> Result<Self, Fail> {
        let default = repo.record.default_branch_id.clone();
        let mut branches = repo.branches(MAX_BRANCHES).await?;
        // Of more branches than are read the default one may be among the others.
        if branches.iter().all(|b| b.id != default) {
            match repo.branch(&default).await {
                Ok(b) => branches.push(b),
                Err(Fail::Missing) => {}
                Err(e) => return Err(e),
            }
        }
        branches.sort_by_key(|b| (b.id != default, std::cmp::Reverse(b.created)));
        branches.truncate(most);
        let each: Vec<_> = branches.into_iter().map(|b| {
            let repo = &repo;
            async move {
                let latest = match exact(&b.latest) {
                    Some(sig) => match repo.revision(sig).await {
                        Ok(rev) => Some(rev),
                        // Lost there. The other branches are still to be seen.
                        Err(Fail::Missing) => None,
                        Err(e) => return Err(e),
                    },
                    None => None,
                };
                Ok::<_, Fail>((b, latest))
            }
        }).collect();
        let mut branches: Vec<_> = futures_util::stream::iter(each).buffered(8).try_collect().await?;
        branches.sort_by_key(|(b, latest)| (b.id != default, std::cmp::Reverse(latest.as_ref().map_or(b.created as i64, |r| r.at))));
        Ok(Self { repo, branches })
    }

    fn newest(&self) -> Option<&Arc<Rev>> {
        self.branches.iter().filter_map(|b| b.1.as_ref()).max_by_key(|r| r.at)
    }

    fn names(&self) -> impl Iterator<Item = &str> {
        let branches = self.branches.iter().flat_map(|(b, latest)| [Some(b.creator.as_str()), latest.as_ref().map(|r| r.by.as_str())]);
        branches.flatten().chain([self.repo.record.creator.as_str()])
    }
}

async fn repos(State(state): State<AppState>, caller: Caller) -> ApiResult<LoreRepos> {
    within(&state, async {
        let client = Client::new(&state, caller).await?;
        let kept = &state.lore.0.browse.kept;
        let answers = client.many::<_, wire::OneRepository>(wire::call::REPOSITORIES, None, wire::Everything {}).await?;
        let answers = answers.map_err(Fail::from).try_filter_map(|r| async { Ok(r.repository.and_then(|r| Repo::new(&client, kept, r))) });
        let found: Vec<Repo> = answers.take(MAX_REPOS).try_collect().await?;
        let each: Vec<_> = found.into_iter().map(|repo| async {
            match Tips::of(repo.clone(), MAX_TIPS).await {
                // Deleted since the list was made.
                Err(Fail::Missing) => Ok(None),
                // One that can't be read must not hide the others.
                Err(Fail::Broken) => Ok(Some(Tips { repo, branches: Vec::new() })),
                other => other.map(Some),
            }
        }).collect();
        let all: Vec<Option<Tips>> = futures_util::stream::iter(each).buffer_unordered(8).try_collect().await?;
        let mut all: Vec<Tips> = all.into_iter().flatten().collect();
        all.sort_by_cached_key(|t| (std::cmp::Reverse(t.newest().map_or(t.repo.record.created as i64, |r| r.at)), t.repo.record.name.clone()));
        let recent = recent(&all).await?;
        let people = People::find(&state, all.iter().flat_map(Tips::names).chain(recent.iter().map(|r| r.2.by.as_str()))).await?;
        let recent = recent.iter().map(|(repo, branch, rev)| LoreRecent {
            repo: Named { id: hex(&repo.id), name: repo.record.name.clone() },
            branch: Named { id: hex(&branch.id), name: branch.name.clone() },
            revision: people.revision(rev),
        });
        Ok(Json(LoreRepos { recent: recent.collect(), repos: all.iter().map(|t| people.repo(t)).collect() }))
    })
    .await
}

/// The newest revisions of all branches: the newest tip, then the newest of the others and that one's parent, and so on.
async fn recent(all: &[Tips]) -> Result<Vec<(&Repo, &wire::Branch, Arc<Rev>)>, Fail> {
    let mut heap = BinaryHeap::new();
    let mut known: HashMap<(Id, Sig), Arc<Rev>> = HashMap::new();
    for (n, tips) in all.iter().take(RECENT_REPOS).enumerate() {
        for (b, (_, latest)) in tips.branches.iter().enumerate() {
            if let Some(rev) = latest {
                // Of two at the same moment the default branch's comes first.
                heap.push((rev.at, std::cmp::Reverse((n, b)), rev.sig));
                known.insert((tips.repo.id, rev.sig), rev.clone());
            }
        }
    }
    let (mut found, mut told) = (Vec::new(), HashSet::new());
    while let Some((_, std::cmp::Reverse((n, b)), sig)) = heap.pop().filter(|_| found.len() < RECENT) {
        let tips = &all[n];
        if !told.insert((tips.repo.id, sig)) {
            continue;
        }
        let Some(rev) = known.get(&(tips.repo.id, sig)).cloned() else { continue };
        if let Some(parent) = rev.parent {
            match tips.repo.revision(parent).await {
                Ok(before) => {
                    heap.push((before.at, std::cmp::Reverse((n, b)), parent));
                    known.insert((tips.repo.id, parent), before);
                }
                // One that can't be read must not hide the others.
                Err(Fail::Missing | Fail::Broken) => {}
                Err(e) => return Err(e),
            }
        }
        // The branch it was made on, if that is still there; otherwise the one it was found on.
        let made_on = tips.branches.iter().find(|(b, _)| rev.branch.is_some_and(|id| b.id == id[..]));
        found.push((&tips.repo, &made_on.unwrap_or(&tips.branches[b]).0, rev));
    }
    Ok(found)
}

async fn repo(State(state): State<AppState>, caller: Caller, Path(repo): Path<String>) -> ApiResult<LoreRepoDetail> {
    within(&state, async {
        let tips = Tips::of(open(&state, caller, &repo).await?, MAX_BRANCHES).await.map_err(|f| f.or(no_repo))?;
        let people = People::find(&state, tips.names()).await?;
        let branches = tips.branches.iter().map(|(b, latest)| LoreBranch {
            id: hex(&b.id),
            name: b.name.clone(),
            is_default: b.id == tips.repo.record.default_branch_id,
            created_at: b.created,
            created_by: people.person(&b.creator),
            latest: latest.as_ref().map(|r| people.revision(r)),
        });
        Ok(Json(LoreRepoDetail { repo: people.repo(&tips), branches: branches.collect() }))
    })
    .await
}

// --- files

async fn tree(State(state): State<AppState>, caller: Caller, Path(repo): Path<String>, query: AskedFor) -> ApiResult<LoreFolder> {
    within(&state, async {
        let asked = asked(query)?;
        let repo = open(&state, caller, &repo).await?;
        let Some(at) = wanted(&repo, &asked).await? else {
            // Nothing was pushed yet: an empty top, and nothing below it.
            let empty = LoreFolder { rev: String::new(), path: String::new(), entries: Vec::new(), more: false };
            return if asked.path.is_empty() { Ok(Json(empty)) } else { Err(no_file()) };
        };
        let folder = repo.folder(at, &asked.path).await.map_err(|f| f.or(no_file))?;
        let people = People::find(&state, folder.entries.iter().filter_map(|e| Some(e.last.as_ref()?.by.as_str()))).await?;
        let entries = folder.entries.iter().map(|e| LoreEntry {
            name: e.name.clone(),
            kind: kind(e.kind),
            size: e.size,
            executable: e.executable,
            last: e.last.as_ref().map(|r| people.revision(r)),
        });
        Ok(Json(LoreFolder { rev: hex(&at), entries: entries.collect(), path: asked.path, more: folder.more }))
    })
    .await
}

/// The file at a path, and the revision that was looked at.
async fn file_at(repo: &Repo, asked: &Asked) -> Result<(Sig, Arc<Entry>, Place), ApiError> {
    let at = wanted(repo, asked).await?.filter(|_| !asked.path.is_empty()).ok_or_else(no_file)?;
    let entry = repo.entry(at, &asked.path).await?.filter(|e| e.kind == Kind::File).ok_or_else(no_file)?;
    let place = entry.place.clone().ok_or_else(no_file)?;
    Ok((at, entry, place))
}

/// A file's content from its start.
async fn read(client: &Client, place: &Place) -> Result<Reader<Pieces>, Trouble> {
    let hash = place.address.hash[..].try_into().unwrap_or(NO_SIG);
    Reader::open(Pieces::new(client, place), hash).await
}

/// What a content is, for showing it.
#[derive(Debug, PartialEq)]
enum Shown {
    Text(String),
    Picture,
    Binary,
    /// Text, or a picture, but more of it than is shown.
    Large,
}

/// Its size, when that can be told, and what it is.
async fn examine(client: &Client, place: &Place) -> Result<(Option<u64>, Shown), ApiError> {
    let look = async {
        let mut reader = read(client, place).await?;
        let size = reader.size;
        let start = reader.peek().await?.cloned().unwrap_or_default();
        let shown = if raw::picture(&start).is_some() {
            if size <= MAX_PICTURE { Shown::Picture } else { Shown::Large }
        } else if !raw::looks_like_text(&start, start.len() as u64 == size) {
            Shown::Binary
        } else if size > MAX_TEXT {
            Shown::Large
        } else {
            let all = reader.all().await?;
            String::from_utf8(all).ok().filter(|t| !t.contains('\0')).map_or(Shown::Binary, Shown::Text)
        };
        Ok((Some(size), shown))
    };
    match look.await {
        // There is a file; what was in it is gone, or can't be read here. `raw` says which.
        Err(Trouble::Erased | Trouble::Oodle) => Ok((None, Shown::Binary)),
        other => other.map_err(ApiError::from),
    }
}

async fn file(State(state): State<AppState>, caller: Caller, Path(repo): Path<String>, query: AskedFor) -> ApiResult<LoreFile> {
    within(&state, async {
        let asked = asked(query)?;
        let repo = open(&state, caller, &repo).await?;
        let (at, entry, place) = file_at(&repo, &asked).await?;
        let (size, shown) = examine(&repo.client, &place).await?;
        let people = People::find(&state, entry.last.iter().map(|r| r.by.as_str())).await?;
        let (kind, text) = match shown {
            Shown::Text(text) => ("text", Some(text)),
            Shown::Picture => ("image", None),
            Shown::Binary => ("binary", None),
            Shown::Large => ("large", None),
        };
        let last = entry.last.as_ref().map(|r| people.revision(r));
        Ok(Json(LoreFile { rev: hex(&at), path: asked.path, size: size.unwrap_or(entry.size), kind, text, last }))
    })
    .await
}

// --- history

async fn history(State(state): State<AppState>, caller: Caller, Path(repo): Path<String>, query: AskedFor) -> ApiResult<LoreHistory> {
    within(&state, async {
        let asked = asked(query)?;
        let repo = open(&state, caller, &repo).await?;
        let start = match &asked.before {
            Some(before) => Some(known(&repo, before).await?.sig),
            None => wanted(&repo, &asked).await?,
        };
        let (found, next) = match start {
            None if asked.path.is_empty() => (Vec::new(), None),
            None => return Err(no_file()),
            Some(start) if asked.path.is_empty() => {
                let (sigs, next) = repo.back_from(start, PAGE).await?;
                (repo.revisions(sigs).await?, next)
            }
            Some(start) => {
                let (found, next) = path_history(&repo, start, &asked.path).await?;
                // Lore may not know who changed something that is there.
                if found.is_empty() && asked.before.is_none() && repo.entry(start, &asked.path).await?.is_none() {
                    return Err(no_file());
                }
                (found, next)
            }
        };
        let people = People::find(&state, found.iter().map(|r| r.by.as_str())).await?;
        Ok(Json(LoreHistory { revisions: found.iter().map(|r| people.revision(r)).collect(), next: next.map(|s| hex(&s)) }))
    })
    .await
}

/// Lore has no history of a path, but says of each entry which revision changed it last: that one, then the one that did as of
/// its parent, until the path is not there. So it ends where a file was moved from elsewhere.
async fn path_history(repo: &Repo, start: Sig, path: &str) -> Result<(Vec<Arc<Rev>>, Option<Sig>), Fail> {
    let (mut found, mut at) = (Vec::new(), start);
    loop {
        let Some(entry) = repo.entry(at, path).await? else { return Ok((found, None)) };
        if found.len() == PATH_PAGE {
            return Ok((found, Some(at)));
        }
        let Some(last) = entry.last.clone() else { return Ok((found, None)) };
        let before = last.parent;
        found.push(last);
        match before {
            // What is below a link has its history in the other repository.
            Some(before) if entry.repo == repo.id => at = before,
            _ => return Ok((found, None)),
        }
    }
}

async fn people(State(state): State<AppState>, caller: Caller, Path(repo): Path<String>, query: AskedFor) -> ApiResult<LorePeople> {
    within(&state, async {
        let asked = asked(query)?;
        let repo = open(&state, caller, &repo).await?;
        let (sigs, next) = match wanted(&repo, &asked).await? {
            Some(start) => repo.back_from(start, COUNTED).await?,
            None => (Vec::new(), None),
        };
        let revisions = repo.revisions(sigs).await?;
        let people = People::find(&state, revisions.iter().map(|r| r.by.as_str())).await?;
        let mut by: HashMap<LorePerson, (usize, i64)> = HashMap::new();
        for r in &revisions {
            let (count, last) = by.entry(people.person(&r.by)).or_default();
            (*count, *last) = (*count + 1, r.at.max(*last));
        }
        let mut list: Vec<_> = by.into_iter().map(|(person, (revisions, last_at))| LoreContributor { person, revisions, last_at }).collect();
        list.sort_by(|a, b| (b.revisions, b.last_at).cmp(&(a.revisions, a.last_at)).then_with(|| a.person.handle.cmp(&b.person.handle)));
        Ok(Json(LorePeople { people: list, counted: revisions.len(), all: next.is_none() }))
    })
    .await
}

// --- one revision

async fn revision(State(state): State<AppState>, caller: Caller, Path((repo, rev)): Path<(String, String)>) -> ApiResult<LoreRevisionDetail> {
    within(&state, async {
        let repo = open(&state, caller, &repo).await?;
        let rev = known(&repo, &rev).await?;
        let changes = repo.changes(&rev).await?;
        let people = People::find(&state, [rev.by.as_str()]).await?;
        let list = changes.list.iter().map(|c| LoreChange { path: c.path.clone(), from: c.from.clone(), action: action(c.action), kind: kind(c.kind) });
        Ok(Json(LoreRevisionDetail {
            revision: people.revision(&rev),
            parents: rev.parent.iter().chain(&rev.merged).map(|s| hex(s)).collect(),
            changes: list.collect(),
            more: changes.more,
        }))
    })
    .await
}

fn action(a: Action) -> &'static str {
    match a {
        Action::Add => "add",
        Action::Modify => "modify",
        Action::Delete => "delete",
        Action::Move => "move",
        Action::Copy => "copy",
    }
}

async fn revision_diff(
    State(state): State<AppState>,
    caller: Caller,
    Path((repo, rev)): Path<(String, String)>,
    query: AskedFor,
) -> ApiResult<LoreDiff> {
    within(&state, async {
        let asked = asked(query)?;
        let repo = open(&state, caller, &repo).await?;
        let rev = known(&repo, &rev).await?;
        let change = repo.change(&rev, &asked.path).await?;
        let change = change.ok_or_else(|| no("no_file", "This revision did not change a file at this path."))?;
        Ok(Json(diff_of(&repo.client, change).await?))
    })
    .await
}

async fn diff_of(client: &Client, change: Change) -> Result<LoreDiff, ApiError> {
    let side = |place: Option<Place>| async move {
        match place {
            // A link's content is a revision of the other repository.
            _ if change.kind == Kind::Link => Ok(Shown::Binary),
            None => Ok(Shown::Text(String::new())),
            Some(place) => examine(client, &place).await.map(|s| s.1),
        }
    };
    let (old, new) = tokio::try_join!(side(change.old), side(change.new))?;
    let mut answer = LoreDiff { path: change.path, from: change.from, added: 0, removed: 0, binary: false, large: false, text: None };
    match (old, new) {
        (Shown::Text(old), Shown::Text(new)) => {
            let diff = tokio::task::spawn_blocking(move || diff::diff(&old, &new)).await.map_err(|e| ApiError::from(Fail::broken(e)))?;
            (answer.added, answer.removed, answer.text) = (diff.added, diff.removed, Some(diff.text));
        }
        (Shown::Picture | Shown::Binary, _) | (_, Shown::Picture | Shown::Binary) => answer.binary = true,
        _ => answer.large = true,
    }
    Ok(answer)
}

pub fn router() -> axum::Router<AppState> {
    axum::Router::new()
        .route("/api/lore/repos", get(repos))
        .route("/api/lore/repos/{repo}", get(repo))
        .route("/api/lore/repos/{repo}/tree", get(tree))
        .route("/api/lore/repos/{repo}/file", get(file))
        .route("/api/lore/repos/{repo}/raw", get(raw::raw))
        .route("/api/lore/repos/{repo}/history", get(history))
        .route("/api/lore/repos/{repo}/people", get(people))
        .route("/api/lore/repos/{repo}/revisions/{rev}", get(revision))
        .route("/api/lore/repos/{repo}/revisions/{rev}/diff", get(revision_diff))
}
