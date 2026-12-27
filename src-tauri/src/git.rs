//! Source control for the Changes panel: status, diffs, staging, commits,
//! branches and sync. Everything shells out to the user's own `git`, so
//! hooks, credentials and config behave exactly as they do in a terminal.

use std::collections::HashMap;
use std::ffi::OsString;
use std::fs;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::envs::ssh::{self, Mode};
use crate::envs::{self, EnvHost};

mod operation;
mod worktree_cleanup;
pub(crate) use operation::{GitConflict, GitConflictHistory, GitConflictSide, GitOperation};
pub(crate) use operation::{abort as operation_abort, conflict_of, history as conflict_history, proceed as operation_continue, skip as operation_skip, take as conflict_take};

/// Local commands finish in milliseconds; this only catches a stuck process.
pub(crate) const LOCAL_TIMEOUT: Duration = Duration::from_secs(120);
/// Fetch, pull, push, and commit (hooks may run a test suite).
pub(crate) const SLOW_TIMEOUT: Duration = Duration::from_secs(600);
/// A diff larger than this is cut off with a marker line.
pub(crate) const DIFF_CAP: usize = 400 * 1024;
/// The last line of a diff that was cut off at [`DIFF_CAP`].
const DIFF_TRUNCATED: &str = "\\ Diff truncated at 400 KB";
/// How much of stderr is kept for error messages.
const STDERR_CAP: usize = 64 * 1024;
/// Upper bounds for one command line's worth of paths.
const CHUNK_PATHS: usize = 200;
const CHUNK_BYTES: usize = 8000;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitFile {
    /// Relative to the repository root, forward slashes.
    pub path: String,
    /// Previous path for renames and copies.
    pub orig_path: Option<String>,
    /// Staged side: M, A, D, R or C.
    pub index: Option<String>,
    /// Working-tree side: M, D, `?` for untracked, `U` for a conflict.
    pub worktree: Option<String>,
    pub conflicted: bool,
}

/// Which version control a folder is under.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Vcs {
    #[default]
    Git,
    /// Unity Version Control (formerly Plastic SCM), driven through `cm`.
    Plastic,
    /// Epic Games' Lore, driven through `lore` (`lore/`).
    Lore,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    pub vcs: Vcs,
    /// Unity VCS only: the repository the workspace is bound to, e.g. "game@org@cloud".
    pub repository: Option<String>,
    pub is_repo: bool,
    pub root: Option<String>,
    /// Set when the folder is a linked worktree: the root of the repository's main
    /// working tree, in the same form as `root`.
    pub main_root: Option<String>,
    pub branch: Option<String>,
    pub head: Option<String>,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub files: Vec<GitFile>,
    /// A merge, rebase, cherry-pick or revert that stopped half way (Lore: a merge waiting to be committed).
    pub operation: Option<GitOperation>,
}

/// One working tree of a repository, from `git worktree list`.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitWorktree {
    /// Its folder: as git prints it on this computer, an `env://` path for a remote project.
    pub path: String,
    /// Checked-out branch; None when detached.
    pub branch: Option<String>,
    /// Short hash of its HEAD; None when unborn.
    pub head: Option<String>,
    pub is_main: bool,
    pub is_current: bool,
    pub locked: bool,
    /// Its folder is gone; `git worktree prune` would drop it.
    pub prunable: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitCommit {
    pub hash: String,
    pub short_hash: String,
    pub subject: String,
    pub author: String,
    /// Unix ms.
    pub time: u64,
}

/// What a [`GitRef`] names.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum GitRefKind {
    Branch,
    Remote,
    Tag,
    /// A detached HEAD.
    Head,
}

/// A ref pointing at a commit of the history graph.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitRef {
    /// Short name: "main", "origin/main", "v1.2.0", "HEAD".
    pub name: String,
    pub kind: GitRefKind,
    /// The checked-out branch, or the detached HEAD.
    pub current: bool,
}

/// One commit of the history graph.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitGraphCommit {
    pub hash: String,
    pub short_hash: String,
    /// First parent first; empty for a root commit.
    pub parents: Vec<String>,
    pub subject: String,
    pub author: String,
    pub author_email: String,
    /// Author date, unix ms.
    pub time: i64,
    pub refs: Vec<GitRef>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GitGraph {
    /// Full hash of HEAD; None on an unborn branch.
    pub head: Option<String>,
    /// None when detached.
    pub branch: Option<String>,
    pub commits: Vec<GitGraphCommit>,
    pub more: bool,
}

/// One file a commit changed against its first parent.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitFile {
    pub path: String,
    pub old_path: Option<String>,
    /// A, M, D, R, C or T.
    pub status: String,
    /// None for binary files.
    pub additions: Option<u64>,
    pub deletions: Option<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitDetail {
    pub hash: String,
    pub short_hash: String,
    pub parents: Vec<String>,
    pub subject: String,
    pub body: String,
    pub author: String,
    pub author_email: String,
    /// Author date, unix ms.
    pub time: i64,
    pub committer: String,
    /// Committer date, unix ms.
    pub commit_time: i64,
    pub refs: Vec<GitRef>,
    pub files: Vec<GitCommitFile>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitBranches {
    pub current: Option<String>,
    pub local: Vec<String>,
}

/// One local branch, with how it stands against its upstream.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitLocalBranch {
    pub name: String,
    pub is_current: bool,
    /// e.g. "origin/main"; None when the branch tracks nothing.
    pub upstream: Option<String>,
    /// The upstream ref no longer exists (deleted on the remote).
    pub upstream_gone: bool,
    pub ahead: u32,
    pub behind: u32,
    /// Tip commit time, unix ms.
    pub time: i64,
    pub subject: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitRemoteBranch {
    /// Full short name, e.g. "origin/feature/x".
    pub name: String,
    /// The remote it lives on, e.g. "origin".
    pub remote: String,
    pub time: i64,
    pub subject: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitBranchList {
    pub current: Option<String>,
    pub local: Vec<GitLocalBranch>,
    pub remote: Vec<GitRemoteBranch>,
    pub remotes: Vec<String>,
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/// What `git status --porcelain=v2 --branch -z` says.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct ParsedStatus {
    /// Full hash of HEAD; `None` on an unborn branch.
    pub oid: Option<String>,
    /// `None` when HEAD is detached.
    pub branch: Option<String>,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub files: Vec<GitFile>,
}

/// One side of an `XY` status pair. `.` means unchanged; a type change is
/// shown as a modification.
fn side(code: u8) -> Option<String> {
    match code {
        b'.' | b' ' => None,
        b'T' => Some("M".into()),
        other => Some((other as char).to_string()),
    }
}

pub(crate) fn lossy(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// Parse porcelain v2 output (`-z`: records end in NUL, paths are verbatim).
pub(crate) fn parse_status(bytes: &[u8]) -> ParsedStatus {
    let mut out = ParsedStatus::default();
    let mut records = bytes.split(|&b| b == 0);
    while let Some(record) = records.next() {
        let Some(&kind) = record.first() else { continue };
        match kind {
            b'#' => {
                let line = lossy(record);
                let mut words = line.splitn(3, ' ').skip(1);
                let (Some(key), Some(value)) = (words.next(), words.next()) else { continue };
                match key {
                    "branch.oid" if value != "(initial)" => out.oid = Some(value.to_string()),
                    "branch.head" if value != "(detached)" => out.branch = Some(value.to_string()),
                    "branch.upstream" => out.upstream = Some(value.to_string()),
                    "branch.ab" => {
                        for part in value.split(' ') {
                            if let Some(n) = part.strip_prefix('+') {
                                out.ahead = n.parse().unwrap_or(0);
                            } else if let Some(n) = part.strip_prefix('-') {
                                out.behind = n.parse().unwrap_or(0);
                            }
                        }
                    }
                    _ => {}
                }
            }
            // 1 XY sub mH mI mW hH hI path
            // 2 XY sub mH mI mW hH hI Xscore path NUL origPath
            b'1' | b'2' => {
                let renamed = kind == b'2';
                let fields: Vec<&[u8]> = record
                    .splitn(if renamed { 10 } else { 9 }, |&b| b == b' ')
                    .collect();
                // The original path is its own record; take it even if this one is malformed.
                let orig = if renamed { records.next() } else { None };
                let (Some(xy), Some(path)) = (fields.get(1), fields.last()) else { continue };
                if xy.len() != 2 || fields.len() != if renamed { 10 } else { 9 } {
                    continue;
                }
                out.files.push(GitFile {
                    path: lossy(path),
                    orig_path: orig.filter(|o| !o.is_empty()).map(lossy),
                    index: side(xy[0]),
                    worktree: side(xy[1]),
                    conflicted: false,
                });
            }
            // u XY sub m1 m2 m3 mW h1 h2 h3 path
            b'u' => {
                let fields: Vec<&[u8]> = record.splitn(11, |&b| b == b' ').collect();
                if fields.len() != 11 {
                    continue;
                }
                out.files.push(GitFile {
                    path: lossy(fields[10]),
                    orig_path: None,
                    index: None,
                    worktree: Some("U".into()),
                    conflicted: true,
                });
            }
            b'?' => {
                if let Some(path) = record.get(2..).filter(|p| !p.is_empty()) {
                    out.files.push(GitFile {
                        path: lossy(path),
                        orig_path: None,
                        index: None,
                        worktree: Some("?".into()),
                        conflicted: false,
                    });
                }
            }
            // `!` (ignored) and anything unknown.
            _ => {}
        }
    }
    out
}

/// Parse `git log --pretty=format:%H%x1f%h%x1f%s%x1f%an%x1f%ct%x1e`.
pub(crate) fn parse_log(text: &str) -> Vec<GitCommit> {
    text.split('\x1e')
        .filter_map(|record| {
            let mut fields = record.trim_matches(['\n', '\r']).split('\x1f');
            let hash = fields.next().filter(|h| !h.is_empty())?;
            let short_hash = fields.next()?;
            let subject = fields.next()?;
            let author = fields.next()?;
            let seconds: u64 = fields.next()?.trim().parse().ok()?;
            Some(GitCommit {
                hash: hash.to_string(),
                short_hash: short_hash.to_string(),
                subject: subject.to_string(),
                author: author.to_string(),
                time: seconds.saturating_mul(1000),
            })
        })
        .collect()
}

/// Old path of a staged rename whose new path is `file`, from
/// `git diff --cached -M --name-status -z --diff-filter=R`.
pub(crate) fn rename_source(name_status: &[u8], file: &str) -> Option<String> {
    let mut tokens = name_status.split(|&b| b == 0);
    while let Some(status) = tokens.next() {
        if status.is_empty() {
            continue;
        }
        let (old, new) = (tokens.next()?, tokens.next()?);
        if status.first() == Some(&b'R') && new == file.as_bytes() {
            return Some(lossy(old));
        }
    }
    None
}

/// The refs in a `%D` decoration printed with `--decorate=full`
/// (`HEAD -> refs/heads/main, tag: refs/tags/v1, refs/remotes/origin/main`).
/// Stashes, notes, `origin/HEAD` and anything else that is not a branch or tag are left out.
pub(crate) fn parse_decorations(text: &str) -> Vec<GitRef> {
    let mut refs = Vec::new();
    for part in text.split(", ").map(str::trim).filter(|p| !p.is_empty()) {
        let (full, current) = match part.strip_prefix("HEAD -> ") {
            Some(branch) => (branch, true),
            None if part == "HEAD" => {
                refs.push(GitRef { name: "HEAD".into(), kind: GitRefKind::Head, current: true });
                continue;
            }
            None => (part.strip_prefix("tag: ").unwrap_or(part), false),
        };
        let (name, kind) = if let Some(name) = full.strip_prefix("refs/heads/") {
            (name, GitRefKind::Branch)
        } else if let Some(name) = full.strip_prefix("refs/remotes/") {
            // "origin/HEAD" points at the default branch; it is not one.
            if name.ends_with("/HEAD") || !name.contains('/') {
                continue;
            }
            (name, GitRefKind::Remote)
        } else if let Some(name) = full.strip_prefix("refs/tags/") {
            (name, GitRefKind::Tag)
        } else {
            continue;
        };
        if !name.is_empty() {
            refs.push(GitRef { name: name.to_string(), kind, current });
        }
    }
    refs
}

/// The `--pretty` format [`parse_graph`] reads: the subject last, so a stray separator in it is harmless.
const GRAPH_FORMAT: &str = "--pretty=format:%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1e";

fn parents_of(field: &str) -> Vec<String> {
    field.split_whitespace().map(str::to_string).collect()
}

fn unix_ms(field: &str) -> Option<i64> {
    field.trim().parse::<i64>().ok().map(|s| s.saturating_mul(1000))
}

/// Parse `git log` output in [`GRAPH_FORMAT`].
pub(crate) fn parse_graph(text: &str) -> Vec<GitGraphCommit> {
    text.split('\x1e')
        .filter_map(|record| {
            let record = record.trim_start_matches(['\n', '\r']);
            let f: Vec<&str> = record.splitn(8, '\x1f').collect();
            let [hash, short, parents, author, email, time, decorations, subject] = f[..] else { return None };
            if hash.is_empty() {
                return None;
            }
            Some(GitGraphCommit {
                hash: hash.to_string(),
                short_hash: short.to_string(),
                parents: parents_of(parents),
                subject: subject.trim_end_matches(['\n', '\r']).to_string(),
                author: author.to_string(),
                author_email: email.to_string(),
                time: unix_ms(time)?,
                refs: parse_decorations(decorations),
            })
        })
        .collect()
}

/// The `--format` [`parse_commit_meta`] reads: the body last, as it may hold anything.
const DETAIL_FORMAT: &str = "--format=%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%cn%x1f%ct%x1f%D%x1f%s%x1f%b";

/// Parse `git show -s` output in [`DETAIL_FORMAT`]; `files` is left empty.
pub(crate) fn parse_commit_meta(text: &str) -> Option<GitCommitDetail> {
    let f: Vec<&str> = text.trim_start_matches(['\n', '\r']).splitn(11, '\x1f').collect();
    let [hash, short, parents, author, email, time, committer, commit_time, decorations, subject, body] = f[..] else {
        return None;
    };
    if hash.is_empty() {
        return None;
    }
    Some(GitCommitDetail {
        hash: hash.to_string(),
        short_hash: short.to_string(),
        parents: parents_of(parents),
        subject: subject.to_string(),
        body: body.trim().to_string(),
        author: author.to_string(),
        author_email: email.to_string(),
        time: unix_ms(time)?,
        committer: committer.to_string(),
        commit_time: unix_ms(commit_time)?,
        refs: parse_decorations(decorations),
        files: Vec::new(),
    })
}

/// The files of `--name-status -z` output (`M\0path\0`, `R100\0old\0new\0`), joined with
/// the line counts of `--numstat -z` output (`1\t2\tpath\0`, `1\t2\t\0old\0new\0`, `-\t-\tpath\0` for binary).
pub(crate) fn parse_commit_files(name_status: &[u8], numstat: &[u8]) -> Vec<GitCommitFile> {
    let count = |n: &[u8]| std::str::from_utf8(n).ok()?.trim().parse::<u64>().ok();
    let mut counts: HashMap<Vec<u8>, (Option<u64>, Option<u64>)> = HashMap::new();
    let mut tokens = numstat.split(|&b| b == 0);
    while let Some(token) = tokens.next() {
        let token = token.strip_prefix(b"\n").unwrap_or(token);
        let mut parts = token.splitn(3, |&b| b == b'\t');
        let (Some(added), Some(deleted), Some(path)) = (parts.next(), parts.next(), parts.next()) else { continue };
        // A rename names both paths in the next two tokens.
        let path = if path.is_empty() {
            let (Some(_old), Some(new)) = (tokens.next(), tokens.next()) else { break };
            new
        } else {
            path
        };
        counts.insert(path.to_vec(), (count(added), count(deleted)));
    }

    let mut files = Vec::new();
    let mut tokens = name_status.split(|&b| b == 0);
    while let Some(token) = tokens.next() {
        let token = token.strip_prefix(b"\n").unwrap_or(token);
        let Some(&letter) = token.first() else { continue };
        let (old, path) = if matches!(letter, b'R' | b'C') {
            let (Some(old), Some(new)) = (tokens.next(), tokens.next()) else { break };
            (Some(old), new)
        } else {
            let Some(path) = tokens.next() else { break };
            (None, path)
        };
        let (additions, deletions) = counts.get(path).copied().unwrap_or((None, None));
        files.push(GitCommitFile {
            path: lossy(path),
            old_path: old.map(lossy),
            status: (letter as char).to_string(),
            additions,
            deletions,
        });
    }
    files
}

/// A commit hash from the UI: 4 to 64 hex digits.
pub(crate) fn safe_hash(hash: &str) -> Result<&str, String> {
    let hash = hash.trim();
    if (4..=64).contains(&hash.len()) && hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(hash)
    } else {
        Err(format!("\"{hash}\" is not a commit hash"))
    }
}

/// Turn captured diff bytes into text, cutting at a line boundary and adding
/// the marker line when the output was capped.
pub(crate) fn finish_diff(mut bytes: Vec<u8>, truncated: bool) -> String {
    if !truncated {
        return lossy(&bytes);
    }
    match bytes.iter().rposition(|&b| b == b'\n') {
        Some(end) => bytes.truncate(end + 1),
        None => bytes.clear(),
    }
    let mut text = lossy(&bytes);
    text.push_str(DIFF_TRUNCATED);
    text.push('\n');
    text
}

/// Git's own "new file" header line, present before the first hunk.
fn is_new_file_diff(diff: &str) -> bool {
    diff.lines()
        .take_while(|l| !l.starts_with("@@"))
        .any(|l| l.starts_with("new file mode "))
}

/// A path relative to the repository root that cannot escape it.
pub(crate) fn clean_rel(file: &str) -> Result<&str, String> {
    let bad = || format!("\"{file}\" is not a path inside the repository");
    if file.is_empty() || file.contains('\0') || file.starts_with(['/', '\\']) {
        return Err(bad());
    }
    let path = Path::new(file);
    if path.is_absolute()
        || path
            .components()
            .any(|c| !matches!(c, Component::Normal(_) | Component::CurDir))
    {
        return Err(bad());
    }
    Ok(file)
}

/// Split a path list so no single command line gets too long (Windows caps
/// it at 32k characters).
pub(crate) fn chunks(paths: &[String]) -> Vec<&[String]> {
    let mut out = Vec::new();
    let (mut start, mut bytes) = (0, 0);
    for (i, p) in paths.iter().enumerate() {
        if i > start && (i - start >= CHUNK_PATHS || bytes + p.len() > CHUNK_BYTES) {
            out.push(&paths[start..i]);
            start = i;
            bytes = 0;
        }
        bytes += p.len() + 1;
    }
    if start < paths.len() {
        out.push(&paths[start..]);
    }
    out
}

/// Git redraws progress with `\r`; keep only the final state of each line.
pub(crate) fn tidy_output(text: &str) -> String {
    text.lines()
        .map(|l| l.rsplit('\r').next().unwrap_or(l).trim_end())
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

/// Field separator in our `for-each-ref` format (never appears in ref data).
const REF_SEP: char = '\u{1f}';

/// "ahead 2, behind 1" / "gone" / "" → (ahead, behind, gone).
fn parse_track(track: &str) -> (u32, u32, bool) {
    let mut ahead = 0;
    let mut behind = 0;
    let mut gone = false;
    for part in track.split(',').map(str::trim) {
        if part == "gone" {
            gone = true;
        } else if let Some(n) = part.strip_prefix("ahead ") {
            ahead = n.trim().parse().unwrap_or(0);
        } else if let Some(n) = part.strip_prefix("behind ") {
            behind = n.trim().parse().unwrap_or(0);
        }
    }
    (ahead, behind, gone)
}

/// Parse `for-each-ref` output in the format used by `branch_list`.
fn parse_refs(text: &str, current: Option<&str>) -> (Vec<GitLocalBranch>, Vec<GitRemoteBranch>) {
    let mut local = Vec::new();
    let mut remote = Vec::new();
    for line in text.lines() {
        let f: Vec<&str> = line.split(REF_SEP).collect();
        if f.len() < 6 {
            continue;
        }
        let (full, upstream, track, time, subject) = (f[0], f[2], f[3], f[4], f[5]);
        let time = time.trim().parse::<i64>().unwrap_or(0) * 1000;
        if let Some(name) = full.strip_prefix("refs/heads/") {
            let (ahead, behind, gone) = parse_track(track);
            local.push(GitLocalBranch {
                name: name.to_string(),
                is_current: current == Some(name),
                upstream: Some(upstream.to_string()).filter(|u| !u.is_empty()),
                upstream_gone: gone,
                ahead,
                behind,
                time,
                subject: subject.to_string(),
            });
        } else if let Some(name) = full.strip_prefix("refs/remotes/") {
            // "origin/HEAD" is a pointer to the default branch, not a branch.
            if name.ends_with("/HEAD") || !name.contains('/') {
                continue;
            }
            let remote_name = name.split('/').next().unwrap_or_default().to_string();
            remote.push(GitRemoteBranch { name: name.to_string(), remote: remote_name, time, subject: subject.to_string() });
        }
    }
    (local, remote)
}

/// A ref name that is safe to hand to git as an argument.
pub(crate) fn safe_ref(name: &str) -> Result<&str, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter a branch name".into());
    }
    if name.starts_with('-') || name.contains(char::is_whitespace) || name.contains("..") {
        return Err(format!("\"{name}\" is not a valid branch name"));
    }
    Ok(name)
}

// ---------------------------------------------------------------------------
// Running git
// ---------------------------------------------------------------------------

pub(crate) struct Output {
    pub code: Option<i32>,
    pub stdout: Vec<u8>,
    pub stderr: Vec<u8>,
    /// stdout hit its cap and the rest was dropped.
    pub truncated: bool,
}

impl Output {
    pub(crate) fn ok(&self) -> bool {
        self.code == Some(0)
    }
    pub(crate) fn text(&self) -> String {
        lossy(&self.stdout)
    }
    pub(crate) fn line(&self) -> String {
        self.text().trim_end_matches(['\n', '\r']).to_string()
    }
    /// stderr then stdout, cleaned up for display.
    pub(crate) fn combined(&self) -> String {
        tidy_output(&format!("{}\n{}", lossy(&self.stderr), lossy(&self.stdout)))
    }
    /// A human-readable reason for a failed command.
    pub(crate) fn error(&self, what: &str) -> String {
        let detail = self.combined();
        if !detail.is_empty() {
            return detail;
        }
        match self.code {
            Some(code) => format!("{what} failed (exit code {code})"),
            None => format!("{what} was interrupted"),
        }
    }
}

/// Read up to `cap` bytes. With `drain`, keep reading (and dropping) after
/// the cap so the writer never blocks; without it, stop, which closes the
/// pipe and ends the writer.
pub(crate) fn read_capped(mut source: impl Read, cap: usize, drain: bool) -> (Vec<u8>, bool) {
    let mut out = Vec::new();
    let mut truncated = false;
    let mut buf = [0u8; 16 * 1024];
    loop {
        match source.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                let room = cap - out.len();
                out.extend_from_slice(&buf[..n.min(room)]);
                if n > room {
                    truncated = true;
                    if !drain {
                        break;
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break,
        }
    }
    (out, truncated)
}

/// Run `cmd` to completion with no terminal: stdin from `stdin` (or
/// nothing), stdout kept up to `cap` bytes, and the process stopped after
/// `timeout`. `program` names it in messages; `missing` is the error when it
/// cannot be found. Shared by the git and Unity VCS backends.
pub(crate) fn run_process(
    mut cmd: Command,
    mut stdin: Option<Vec<u8>>,
    cap: usize,
    timeout: Duration,
    program: &str,
    missing: &str,
) -> Result<Output, String> {
    cmd.stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => missing.to_string(),
        _ => format!("Could not run {program}: {e}"),
    })?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let out = std::thread::spawn(move || match stdout {
        Some(s) => read_capped(s, cap, false),
        None => (Vec::new(), false),
    });
    let err = std::thread::spawn(move || match stderr {
        Some(s) => read_capped(s, STDERR_CAP, true).0,
        None => Vec::new(),
    });
    if let (Some(mut pipe), Some(bytes)) = (child.stdin.take(), stdin.take()) {
        // A command that exits early closes the pipe; its error says why.
        let _ = pipe.write_all(&bytes);
    }

    let deadline = Instant::now() + timeout;
    let mut nap = Duration::from_millis(1);
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(nap);
                nap = (nap * 2).min(Duration::from_millis(20));
            }
            Ok(None) => {
                // The readers are left to finish on their own: a helper
                // process may still hold the pipes open.
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!(
                    "{program} did not finish within {} seconds and was stopped",
                    timeout.as_secs()
                ));
            }
            Err(e) => return Err(format!("Could not wait for {program}: {e}")),
        }
    };
    let (stdout, truncated) = out.join().unwrap_or_default();
    let stderr = err.join().unwrap_or_default();
    Ok(Output { code: status.code(), stdout, stderr, truncated })
}

const NO_SSH: &str = "ssh was not found. Install the OpenSSH client.";

/// [`EnvAt::send`]'s process: fed by a thread of its own, so that one which takes nothing can still be stopped.
fn send_to(mut cmd: Command, from: &mut (impl Read + Send), timeout: Duration, go_on: &mut impl FnMut(u64) -> Result<(), String>) -> Result<Output, String> {
    let mut child = cmd.spawn().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => NO_SSH.to_string(),
        _ => format!("Could not run ssh: {e}"),
    })?;
    let (mut pipe, stdout, stderr) = (child.stdin.take(), child.stdout.take(), child.stderr.take());
    let sent = AtomicU64::new(0);
    let deadline = Instant::now() + timeout;
    std::thread::scope(|s| {
        let out = s.spawn(move || stdout.map(|o| read_capped(o, STDERR_CAP, true).0).unwrap_or_default());
        let err = s.spawn(move || stderr.map(|e| read_capped(e, STDERR_CAP, true).0).unwrap_or_default());
        let feed = s.spawn(|| {
            let mut piece = vec![0; 256 * 1024];
            // Taken: its end is the script's end of input.
            let Some(mut pipe) = pipe.take() else { return Ok(()) };
            loop {
                let n = match from.read(&mut piece) {
                    Ok(0) => return Ok(()),
                    Ok(n) => n,
                    Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(e) => return Err(format!("Could not read the file: {e}")),
                };
                // A script that ended early closes the pipe; its answer says why.
                if pipe.write_all(&piece[..n]).is_err() {
                    return Ok(());
                }
                sent.fetch_add(n as u64, Ordering::Relaxed);
            }
        });
        let ended = loop {
            match child.try_wait() {
                Ok(Some(status)) => break Ok(status),
                Ok(None) if Instant::now() >= deadline => break Err(format!("ssh did not finish within {} seconds and was stopped", timeout.as_secs())),
                Ok(None) => {}
                Err(e) => break Err(format!("Could not wait for ssh: {e}")),
            }
            if let Err(e) = go_on(sent.load(Ordering::Relaxed)) {
                break Err(e);
            }
            std::thread::sleep(Duration::from_millis(50));
        };
        if ended.is_err() {
            let _ = child.kill();
            let _ = child.wait();
        }
        let fed = feed.join().unwrap_or(Ok(()));
        let (stdout, stderr) = (out.join().unwrap_or_default(), err.join().unwrap_or_default());
        let status = ended?;
        fed?;
        Ok(Output { code: status.code(), stdout, stderr, truncated: false })
    })
}

/// The git binary and a PATH on which it can find its helpers (ssh,
/// credential helpers, hooks' interpreters) when the app was started from a
/// launcher with a minimal environment.
fn tools() -> &'static (PathBuf, Option<OsString>) {
    static TOOLS: OnceLock<(PathBuf, Option<OsString>)> = OnceLock::new();
    TOOLS.get_or_init(|| {
        let git = crate::bin::git();
        let path = crate::bin::augmented_path(git.parent().filter(|p| !p.as_os_str().is_empty()));
        (git, path)
    })
}

// ---------------------------------------------------------------------------
// Where the repository is
// ---------------------------------------------------------------------------

/// A folder git runs in: on this computer, or inside a remote environment, where
/// the instance's own `git` runs as its agent user over SSH (see `envs/`).
#[derive(Debug, Clone)]
pub(crate) enum At {
    Local(PathBuf),
    Env(Box<EnvAt>),
}

#[derive(Debug, Clone)]
pub(crate) struct EnvAt {
    pub host: EnvHost,
    pub instance: String,
    /// Absolute folder inside the instance (checked by `envs::valid_instance_dir`).
    pub dir: String,
}

impl At {
    pub(crate) fn local(path: impl Into<PathBuf>) -> At {
        At::Local(path.into())
    }

    /// The same place, another folder (a work tree's root, as git printed it).
    fn moved(&self, dir: String) -> At {
        match self {
            At::Local(_) => At::Local(PathBuf::from(dir)),
            At::Env(e) => At::Env(Box::new(EnvAt { dir, ..(**e).clone() })),
        }
    }

    /// The folder, for messages.
    pub(crate) fn shown(&self) -> String {
        match self {
            At::Local(p) => p.display().to_string(),
            At::Env(e) => format!("{} in {}", e.dir, e.instance),
        }
    }

    /// Refuse a folder that isn't there. Inside an environment the command itself
    /// checks (it starts with `cd`), which saves a connection.
    pub(crate) fn check(&self) -> Result<(), String> {
        match self {
            At::Local(p) => existing_dir(&p.to_string_lossy()).map(|_| ()),
            At::Env(_) => Ok(()),
        }
    }

    /// Key for the work tree root cache (remote folders only).
    pub(crate) fn env_key(&self) -> Option<String> {
        match self {
            At::Local(_) => None,
            At::Env(e) => Some(format!("{}\u{0}{}\u{0}{}", e.host.id, e.instance, e.dir)),
        }
    }
}

impl EnvAt {
    /// The command line for the master (or a joined environment) running `argv` here.
    fn remote(&self, login: bool, env: &[(String, String)], argv: &[String]) -> Result<Vec<String>, String> {
        let inner = if login {
            ssh::as_agent(Some(&self.dir), env, argv)
        } else {
            ssh::as_agent_plain(Some(&self.dir), env, argv)
        };
        ssh::in_instance(&self.host, &self.instance, Mode::Batch, &inner)
    }

    /// Run `argv` as the agent user in this folder, in a login shell (git hooks and
    /// credential helpers may need what the profile sets up). A connection or environment
    /// problem is an error; anything else is the command's own result, as for a local process.
    pub(crate) fn run(
        &self,
        env: &[(String, String)],
        argv: &[String],
        stdin: Option<Vec<u8>>,
        cap: usize,
        timeout: Duration,
    ) -> Result<Output, String> {
        self.exec(true, env, argv, stdin, cap, timeout)
    }

    /// [`EnvAt::run`] without the login shell (`ssh::as_agent_plain`): for reads and fixed
    /// scripts that run often. When it finds a tool missing ([`profile_needed`]), it runs
    /// again in the login shell, and so does everything after it in this environment.
    pub(crate) fn run_plain(
        &self,
        env: &[(String, String)],
        argv: &[String],
        stdin: Option<Vec<u8>>,
        cap: usize,
        timeout: Duration,
    ) -> Result<Output, String> {
        if self.needs_profile() {
            return self.exec(true, env, argv, stdin, cap, timeout);
        }
        let out = self.exec_raw(false, env, argv, stdin.clone(), cap, timeout)?;
        if !profile_needed(&out) {
            return Ok(out);
        }
        self.remember_needs_profile();
        self.exec(true, env, argv, stdin, cap, timeout)
    }

    /// This environment's tools are found only through the login shell's PATH.
    fn needs_profile(&self) -> bool {
        login_only().lock().is_ok_and(|s| s.contains(&self.place()))
    }

    fn remember_needs_profile(&self) {
        if let Ok(mut s) = login_only().lock() {
            s.insert(self.place());
        }
    }

    fn place(&self) -> String {
        format!("{}\u{0}{}", self.host.id, self.instance)
    }

    fn exec(
        &self,
        login: bool,
        env: &[(String, String)],
        argv: &[String],
        stdin: Option<Vec<u8>>,
        cap: usize,
        timeout: Duration,
    ) -> Result<Output, String> {
        let out = self.exec_raw(login, env, argv, stdin, cap, timeout)?;
        match self.git_missing(&out) {
            Some(missing) => Err(missing),
            None => Ok(out),
        }
    }

    /// [`EnvAt::exec`] that leaves a missing git to the caller.
    fn exec_raw(
        &self,
        login: bool,
        env: &[(String, String)],
        argv: &[String],
        stdin: Option<Vec<u8>>,
        cap: usize,
        timeout: Duration,
    ) -> Result<Output, String> {
        let cmd = ssh::command(&ssh::batch_argv(&self.host, &self.remote(login, env, argv)?, timeout)?);
        self.settled(run_process(cmd, stdin, cap, timeout, "ssh", NO_SSH)?)
    }

    /// Run a fixed `sh` script in this folder with `from` as its stdin, a piece at a time: a file larger than the memory.
    /// `go_on` hears how many bytes went, now and then; its error ends the script, whose stdin is cut short then.
    pub(crate) fn send(
        &self,
        script: &str,
        args: &[&str],
        mut from: impl Read + Send,
        timeout: Duration,
        mut go_on: impl FnMut(u64) -> Result<(), String>,
    ) -> Result<Output, String> {
        let mut argv: Vec<String> = ["sh", "-c", script, "sh"].map(String::from).to_vec();
        argv.extend(args.iter().map(|a| a.to_string()));
        // A connection of its own: a large file would hold up what else goes over the shared one.
        let mut cmd = ssh::command(&ssh::argv(&self.host, Mode::Batch, &self.remote(self.needs_profile(), &[], &argv)?)?);
        cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        let out = send_to(cmd, &mut from, timeout, &mut go_on)?;
        self.settled(out)
    }

    /// A connection or environment problem as an error; anything else is the command's own result.
    fn settled(&self, out: Output) -> Result<Output, String> {
        if out.ok() {
            return Ok(out);
        }
        let stderr = lossy(&out.stderr);
        // ssh exits 255 on connection trouble (a capped read can also end it that way);
        // incus says `Error: …` (instance stopped or gone), and sudo explains itself.
        let infra = (out.code == Some(255) && !out.truncated)
            || stderr.lines().any(|l| l.starts_with("Error: ") || l.starts_with("sudo: "));
        if infra {
            return Err(ssh::explain(&self.host, out.code, &stderr, ""));
        }
        // `as_agent` could not enter the folder.
        if let Some(line) = stderr.lines().find(|l| l.starts_with("Mango: the folder ")) {
            return Err(format!("The folder {}", &line["Mango: the folder ".len()..]));
        }
        Ok(out)
    }

    /// The message for a command that failed because git isn't installed here.
    fn git_missing(&self, out: &Output) -> Option<String> {
        let stderr = lossy(&out.stderr);
        (out.code == Some(127) && (stderr.contains("git: command not found") || stderr.contains("git: not found") || stderr.contains("'git': No such file"))).then(|| {
            format!(
                "git is not installed in {}. Install it there (for example `sudo apt install git` in its terminal), then try again.",
                self.instance
            )
        })
    }

    /// Run a fixed `sh` script in this folder; `args` are its `$1`, `$2`, ….
    pub(crate) fn sh(&self, script: &str, args: &[&str]) -> Result<Output, String> {
        let mut argv: Vec<String> = ["sh", "-c", script, "sh"].map(String::from).to_vec();
        argv.extend(args.iter().map(|a| a.to_string()));
        self.run_plain(&[], &argv, None, usize::MAX, LOCAL_TIMEOUT)
    }
}

/// A command that failed because something it runs isn't on the plain PATH: the shell's
/// `command not found` (bash) or `not found` (dash), `env` not finding git, or git not
/// finding a filter or helper.
fn profile_needed(out: &Output) -> bool {
    let stderr = lossy(&out.stderr);
    !out.ok()
        && (out.code == Some(127)
            || stderr.contains(": command not found")
            || stderr.contains(": not found")
            || stderr.contains("'git': No such file")
            // git's own words for a filter, textconv driver or helper it can't start.
            || stderr.lines().any(|l| l.contains("cannot run ") && l.ends_with("No such file or directory")))
}

/// Environments (host, instance) whose tools only the login shell finds ([`EnvAt::run_plain`]).
fn login_only() -> &'static Mutex<std::collections::HashSet<String>> {
    static SET: OnceLock<Mutex<std::collections::HashSet<String>>> = OnceLock::new();
    SET.get_or_init(Default::default)
}

/// Work tree roots of remote folders, so an action costs one SSH connection instead of
/// two. Every status read refreshes it; a stale entry only makes git fail with its own message.
fn env_roots() -> &'static Mutex<HashMap<String, String>> {
    static ROOTS: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    ROOTS.get_or_init(Default::default)
}

fn remember_root(at: &At, root: Option<&str>) {
    let (Some(key), Ok(mut roots)) = (at.env_key(), env_roots().lock()) else { return };
    match root {
        Some(r) => roots.insert(key, r.to_string()),
        None => roots.remove(&key),
    };
}

/// One git invocation: a local process, or an SSH command line for a remote folder.
struct Git<'a> {
    at: &'a At,
    args: Vec<String>,
    env: Vec<(&'static str, &'static str)>,
    stdin: Option<Vec<u8>>,
    cap: usize,
    timeout: Duration,
    /// In an environment, start git from a login shell (see `EnvAt::run`). Off for reads.
    login: bool,
}

/// A git invocation in `at` that can never wait for a terminal.
fn git(at: &At) -> Git<'_> {
    Git {
        at,
        args: ["--no-pager", "-c", "core.quotepath=off", "-c", "color.ui=never"].map(String::from).to_vec(),
        env: vec![
            // Never hang on a credential prompt nobody can see.
            ("GIT_TERMINAL_PROMPT", "0"),
            // File names are data, not glob patterns (`pages/[id].vue`).
            ("GIT_LITERAL_PATHSPECS", "1"),
        ],
        stdin: None,
        cap: usize::MAX,
        timeout: LOCAL_TIMEOUT,
        login: true,
    }
}

impl Git<'_> {
    fn arg(mut self, arg: impl AsRef<str>) -> Self {
        self.args.push(arg.as_ref().to_string());
        self
    }
    fn args<I, S>(mut self, args: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        self.args.extend(args.into_iter().map(|a| a.as_ref().to_string()));
        self
    }
    /// For commands that only look: don't take the index lock, so polling
    /// never collides with the user's (or an agent's) own git. In an environment they
    /// also skip the login shell, as they run on every refresh (`EnvAt::run_plain`).
    fn read_only(mut self) -> Self {
        self.env.push(("GIT_OPTIONAL_LOCKS", "0"));
        self.login = false;
        self
    }
    fn slow(mut self) -> Self {
        self.timeout = SLOW_TIMEOUT;
        self
    }
    fn stdin(mut self, bytes: Vec<u8>) -> Self {
        self.stdin = Some(bytes);
        self
    }
    /// Keep at most `bytes` of stdout and stop the command there.
    fn cap(mut self, bytes: usize) -> Self {
        self.cap = bytes;
        self
    }
    fn env_remove(mut self, key: &str) -> Self {
        self.env.retain(|(k, _)| *k != key);
        self
    }

    fn run(self) -> Result<Output, String> {
        match self.at {
            At::Local(dir) => {
                let (bin, path) = tools();
                let mut cmd = Command::new(bin);
                crate::bin::hide_console(&mut cmd);
                cmd.current_dir(dir).envs(self.env.iter().copied()).args(&self.args);
                if let Some(path) = path {
                    cmd.env("PATH", path);
                }
                run_process(cmd, self.stdin, self.cap, self.timeout, "git", "git is not installed or not on PATH")
            }
            At::Env(e) => {
                let env: Vec<(String, String)> = self.env.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
                let mut argv = vec!["git".to_string()];
                argv.extend(self.args);
                if self.login {
                    e.run(&env, &argv, self.stdin, self.cap, self.timeout)
                } else {
                    e.run_plain(&env, &argv, self.stdin, self.cap, self.timeout)
                }
            }
        }
    }

    /// Run and turn a non-zero exit into an error.
    fn run_ok(self, what: &str) -> Result<Output, String> {
        let out = self.run()?;
        if out.ok() {
            Ok(out)
        } else {
            Err(out.error(what))
        }
    }
}

/// Run `cmds` (all in the same place, none with stdin) and return each one's output, in
/// order; a failing command doesn't stop the ones after it. In an environment they go
/// together, one after another, in a single SSH call ([`BATCH`]) instead of one each.
fn run_all(cmds: Vec<Git<'_>>) -> Result<Vec<Output>, String> {
    let Some(At::Env(e)) = cmds.first().map(|c| c.at) else {
        return cmds.into_iter().map(Git::run).collect();
    };
    let outs = run_env_words(e, &cmds, &[])?;
    if let Some(missing) = outs.iter().find_map(|o| e.git_missing(o)) {
        return Err(missing);
    }
    Ok(outs)
}

/// The git commands `cmds` and then the plain commands `extra` (words, program first, with the
/// most stdout to keep) in one [`env_batch`], without the check for a missing git.
fn run_env_words(e: &EnvAt, cmds: &[Git<'_>], extra: &[(Vec<String>, usize)]) -> Result<Vec<Output>, String> {
    let login = cmds.iter().any(|c| c.login);
    let timeout = cmds.iter().map(|c| c.timeout).max().unwrap_or(LOCAL_TIMEOUT);
    let mut words: Vec<(Vec<String>, usize)> = cmds
        .iter()
        .map(|c| {
            debug_assert!(c.stdin.is_none() && matches!(c.at, At::Env(o) if o.dir == e.dir));
            let mut one: Vec<String> = vec!["env".into()];
            one.extend(c.env.iter().map(|(k, v)| format!("{k}={v}")));
            one.push("git".into());
            one.extend(c.args.iter().cloned());
            (one, c.cap)
        })
        .collect();
    words.extend(extra.iter().cloned());
    env_batch(e, login, &words, timeout)
}

/// Run each of `cmds` (its words, program first, and the most stdout to keep) in the folder of
/// `e`, one after another in a single SSH call ([`BATCH`]), and return each one's output. A tool
/// found only on the login shell's PATH runs them all again there ([`EnvAt::run_plain`]).
pub(crate) fn env_batch(e: &EnvAt, login: bool, cmds: &[(Vec<String>, usize)], timeout: Duration) -> Result<Vec<Output>, String> {
    let mut argv: Vec<String> = ["bash", "-c", BATCH, "mango"].map(String::from).to_vec();
    let mut caps = Vec::new();
    for (one, cap) in cmds {
        let cap = (*cap).min(1 << 40);
        argv.extend([one.len().to_string(), cap.to_string()]);
        argv.extend(one.iter().cloned());
        caps.push(cap);
    }
    let batch = |login: bool| -> Result<Vec<Output>, String> {
        let out = e.exec(login, &[], &argv, None, usize::MAX, timeout)?;
        parse_batch(&out.stdout, &caps).ok_or_else(|| {
            let detail = tidy_output(&lossy(&out.stderr));
            format!("Could not read the answer from {}.{}", e.instance, if detail.is_empty() { String::new() } else { format!("\n{detail}") })
        })
    };
    let mut outs = batch(login || e.needs_profile())?;
    // A tool (git, git-lfs, lore) only on the login shell's PATH.
    if !login && !e.needs_profile() && outs.iter().any(profile_needed) {
        e.remember_needs_profile();
        outs = batch(true)?;
    }
    Ok(outs)
}

/// `bash` script (in an environment's work tree) behind [`run_all`]. Its arguments are, per
/// command, the number of words, the most stdout to send back, then the words. Each command
/// prints a header (`MANGO-RUN <exit code> <stdout bytes> <stderr bytes>`), its stdout up
/// to the cap, then its stderr. Stdout is cut at the source (as a local capped read does),
/// so a huge diff never lands in full on the instance's disk; the size in the header is
/// then one past the cap. It all goes out in one write at the end: sshd sends small
/// writes of a session without a terminal one round trip apart (Nagle), so piece by piece
/// costs a round trip each.
const BATCH: &str = r#"d=$(mktemp -d) || exit 1
trap 'rm -rf -- "$d"' EXIT
while [ "$#" -gt 0 ]; do
  n=$1 cap=$2
  shift 2
  # One byte past the cap tells a cut-off answer apart; git stops once head has it.
  "${@:1:$n}" 2>"$d/e" </dev/null | head -c "$((cap + 1))" >"$d/o"
  c=${PIPESTATUS[0]}
  shift "$n"
  {
    printf 'MANGO-RUN %s %s %s\n' "$c" $(wc -c <"$d/o") $(wc -c <"$d/e")
    head -c "$cap" "$d/o"
    cat "$d/e"
  } >>"$d/all" || exit 1
done
cat "$d/all""#;

/// The outputs [`BATCH`] printed, one per cap; `None` when they aren't all there.
fn parse_batch(stdout: &[u8], caps: &[usize]) -> Option<Vec<Output>> {
    const HEAD: &[u8] = b"MANGO-RUN ";
    // A login shell's profile may print something first.
    let mut at = stdout.windows(HEAD.len()).position(|w| w == HEAD)?;
    let mut outs = Vec::with_capacity(caps.len());
    for &cap in caps {
        let rest = stdout.get(at..)?.strip_prefix(HEAD)?;
        let nl = rest.iter().position(|b| *b == b'\n')?;
        let mut fields = std::str::from_utf8(&rest[..nl]).ok()?.split_whitespace();
        let code: i32 = fields.next()?.parse().ok()?;
        let out_len: usize = fields.next()?.parse().ok()?;
        let err_len: usize = fields.next()?.parse().ok()?;
        let kept = out_len.min(cap);
        let body = rest.get(nl + 1..nl + 1 + kept + err_len)?;
        outs.push(Output {
            code: Some(code),
            stdout: body[..kept].to_vec(),
            stderr: body[kept..].to_vec(),
            truncated: out_len > cap,
        });
        at += HEAD.len() + nl + 1 + kept + err_len;
    }
    Some(outs)
}

pub(crate) async fn blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("Background task failed: {e}"))?
}

// ---------------------------------------------------------------------------
// Repository state
// ---------------------------------------------------------------------------

pub(crate) fn existing_dir(path: &str) -> Result<PathBuf, String> {
    let dir = PathBuf::from(path.trim());
    if path.trim().is_empty() {
        return Err("No folder given".into());
    }
    if !dir.is_dir() {
        return Err(format!("{} is not a folder", dir.display()));
    }
    Ok(dir)
}

/// Where a folder sits in its repository, from one `git rev-parse`.
struct Located {
    /// The work tree root, as git prints it.
    root: String,
    /// Short hash of HEAD; None on an unborn branch.
    head: Option<String>,
    /// For a linked worktree, the main working tree's root.
    main_root: Option<String>,
    /// The git folder (`.git`, or a linked worktree's), absolute, forward slashes.
    git_dir: String,
}

/// The work tree containing `dir`, the short hash of its HEAD (when it has a
/// commit) and, for a linked worktree, the main one's root. `None` when `dir`
/// is not inside a work tree.
fn locate(dir: &At) -> Result<Option<Located>, String> {
    located(dir, &locate_cmd(dir).run()?)
}

fn locate_cmd(dir: &At) -> Git<'_> {
    git(dir).read_only().args(["rev-parse", "--show-toplevel", "--git-common-dir", "--git-dir", "--short", "HEAD"])
}

/// What [`locate_cmd`] found, run in `dir`.
fn located(dir: &At, out: &Output) -> Result<Option<Located>, String> {
    let text = out.text();
    let mut lines = text.lines();
    let Some(root) = lines.next().filter(|l| !l.is_empty()) else {
        let reason = lossy(&out.stderr);
        // Git refuses repositories owned by someone else; that is not "no repo".
        if reason.contains("safe.directory") {
            return Err(tidy_output(&reason));
        }
        return Ok(None);
    };
    let (common, git_dir) = (lines.next().unwrap_or_default(), lines.next().unwrap_or_default());
    // On an unborn branch the command fails after printing the paths.
    let head = lines
        .next()
        .filter(|h| out.ok() && !h.is_empty() && h.bytes().all(|b| b.is_ascii_hexdigit()))
        .map(str::to_string);
    let cwd = match dir {
        At::Local(p) => p.to_string_lossy().into_owned(),
        At::Env(e) => e.dir.clone(),
    };
    Ok(Some(Located { root: root.to_string(), head, main_root: main_root_of(&cwd, common, git_dir), git_dir: resolve_path(&cwd, git_dir) }))
}

/// Whether a path git printed is absolute (`/x`, `C:/x`, `\\server\x`).
fn is_absolute_path(p: &str) -> bool {
    let b = p.as_bytes();
    p.starts_with(['/', '\\']) || (b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && matches!(b[2], b'/' | b'\\'))
}

/// `p` made absolute against `cwd` (when relative) with `.` and `..` folded away,
/// forward slashes throughout. Purely textual: nothing is looked up on disk.
fn resolve_path(cwd: &str, p: &str) -> String {
    let joined = if is_absolute_path(p) { p.replace('\\', "/") } else { format!("{}/{}", cwd.replace('\\', "/"), p.replace('\\', "/")) };
    let mut prefix = String::new();
    let mut rest = joined.as_str();
    if let Some(r) = rest.strip_prefix("//") {
        prefix.push_str("//");
        rest = r;
    } else if let Some(r) = rest.strip_prefix('/') {
        prefix.push('/');
        rest = r;
    } else if rest.len() >= 2 && rest.as_bytes()[1] == b':' {
        prefix.push_str(&rest[..2]);
        prefix.push('/');
        rest = rest[2..].trim_start_matches('/');
    }
    let mut parts: Vec<&str> = Vec::new();
    for part in rest.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            _ => parts.push(part),
        }
    }
    prefix + &parts.join("/")
}

/// The parent folder of a `/`-separated path; None at the top.
fn parent_path(p: &str) -> Option<&str> {
    let p = p.trim_end_matches('/');
    let at = p.rfind('/')?;
    let parent = &p[..at];
    // Keep the root itself: "/x" -> "/", "C:/x" -> "C:/".
    if parent.is_empty() || parent.ends_with(':') {
        return Some(&p[..=at]);
    }
    Some(parent)
}

/// The main working tree's root when `git_dir` is a linked worktree's (git keeps those in
/// `<common dir>/worktrees/<name>`). None for the main one, and when the main one has no
/// working tree of its own (a bare repository) or keeps its `.git` elsewhere.
fn main_root_of(cwd: &str, common: &str, git_dir: &str) -> Option<String> {
    if common.is_empty() || git_dir.is_empty() {
        return None;
    }
    let common = resolve_path(cwd, common);
    let git_dir = resolve_path(cwd, git_dir);
    let name = git_dir.strip_prefix(&format!("{}/worktrees/", common.trim_end_matches('/')))?;
    if name.is_empty() || name.contains('/') {
        return None;
    }
    let (parent, last) = common.rsplit_once('/')?;
    (last == ".git" && !parent.is_empty() && !parent.ends_with(':')).then(|| parent.to_string())
}

/// Repository root for a command that needs one.
fn require_root(at: &At) -> Result<At, String> {
    at.check()?;
    let cached = at.env_key().and_then(|k| env_roots().lock().ok()?.get(&k).cloned());
    if let Some(root) = cached {
        return Ok(at.moved(root));
    }
    match locate(at)? {
        Some(found) => {
            remember_root(at, Some(&found.root));
            Ok(at.moved(found.root))
        }
        None => Err(format!("{} is not inside a git repository", at.shown())),
    }
}

fn read_status(dir: &At, untracked: bool) -> Result<ParsedStatus, String> {
    let out = status_cmd(dir, untracked).run_ok("git status")?;
    Ok(parse_status(&out.stdout))
}

fn status_cmd(dir: &At, untracked: bool) -> Git<'_> {
    git(dir)
        .read_only()
        .args(["status", "--porcelain=v2", "--branch", "-z"])
        // Every untracked file, not just its folder: each one is a row with a diff.
        .arg(if untracked { "--untracked-files=all" } else { "--untracked-files=no" })
}

fn has_head_cmd(root: &At) -> Git<'_> {
    git(root).read_only().args(["rev-parse", "-q", "--verify", "HEAD^{commit}"])
}

/// Which of `paths` (relative to `dir`, forward slashes) git ignores. Empty
/// when `dir` is not in a repository or git is missing: ignoring is a hint
/// for the file tree, never a reason to fail a listing.
pub(crate) fn ignored_paths(dir: &Path, paths: &[String]) -> Vec<String> {
    ignored_paths_known(dir, paths).unwrap_or_default()
}

/// [`ignored_paths`], or None when git could not tell (not a repository, git missing).
pub(crate) fn ignored_paths_known(dir: &Path, paths: &[String]) -> Option<Vec<String>> {
    if paths.is_empty() {
        return Some(Vec::new());
    }
    let mut input = Vec::new();
    for p in paths {
        input.extend_from_slice(p.as_bytes());
        input.push(0);
    }
    let at = At::local(dir);
    // check-ignore refuses literal pathspecs; the paths arrive on stdin, never as patterns.
    let cmd = git(&at).read_only().args(["check-ignore", "-z", "--stdin"]).stdin(input).env_remove("GIT_LITERAL_PATHSPECS");
    // Exit 0: some are ignored, 1: none are, 128: not a repository.
    match cmd.run() {
        Ok(out) if out.ok() => Some(
            out.stdout
                .split(|b| *b == 0)
                .filter(|s| !s.is_empty())
                .map(lossy)
                .collect(),
        ),
        Ok(out) if out.code == Some(1) => Some(Vec::new()),
        _ => None,
    }
}

pub(crate) fn status_of(at: &At) -> Result<GitStatus, String> {
    status_probing(at, None).map(|(status, _)| status)
}

/// A plain command run in the same SSH call as a status read in an environment (its words,
/// program first), and what in its output makes the status beside the point.
pub(crate) type Probe<'a> = (&'a [String], &'a dyn Fn(&Output) -> bool);

/// [`status_of`], and in an environment the `probe` run in the same SSH call: its output comes
/// back with the status. When the probe's output wins, the status is empty, and a git that isn't
/// installed there is no error.
pub(crate) fn status_probing(at: &At, probe: Option<Probe<'_>>) -> Result<(GitStatus, Option<Output>), String> {
    at.check()?;
    // All at once: one round trip to an environment. Outside a work tree status just fails.
    let cmds = vec![locate_cmd(at), status_cmd(at, true)];
    let (where_, status, state, probed) = match at {
        At::Env(e) => {
            // In an environment the merge or rebase state comes in the same call (`operation::STATE`).
            let mut extra = vec![(operation::state_words(), 512 * 1024)];
            if let Some((words, _)) = probe {
                extra.push((words.to_vec(), 64 * 1024));
            }
            let mut outs = run_env_words(e, &cmds, &extra)?;
            let probed = match probe {
                Some((_, wins)) => {
                    let probed = outs.pop().ok_or("git gave no answer")?;
                    if wins(&probed) {
                        return Ok((GitStatus::default(), Some(probed)));
                    }
                    Some(probed)
                }
                None => None,
            };
            if let Some(missing) = outs.iter().find_map(|o| e.git_missing(o)) {
                return Err(missing);
            }
            let [w, s, st]: [Output; 3] = outs.try_into().map_err(|_| "git gave no answer")?;
            (w, s, Some(st), probed)
        }
        At::Local(_) => {
            let [w, s]: [Output; 2] = run_all(cmds)?.try_into().map_err(|_| "git gave no answer")?;
            (w, s, None, None)
        }
    };
    let found = located(at, &where_)?;
    remember_root(at, found.as_ref().map(|f| f.root.as_str()));
    let Some(Located { root, head, main_root, git_dir }) = found else {
        return Ok((GitStatus::default(), probed));
    };
    if !status.ok() {
        return Err(status.error("git status"));
    }
    let parsed = parse_status(&status.stdout);
    let files = match state {
        Some(out) => operation::parse_state(&out.stdout),
        None => operation::read_local(&at.moved(root.clone()), Path::new(&git_dir)),
    };
    let op = operation::parse_operation(&files, parsed.branch.as_deref(), parsed.upstream.as_deref());
    Ok((
        GitStatus {
            vcs: Vcs::Git,
            repository: None,
            is_repo: true,
            root: Some(root),
            main_root,
            branch: parsed.branch,
            head: match (&parsed.oid, head) {
                (None, _) => None,
                (Some(oid), Some(short)) if oid.starts_with(&short) => Some(short),
                (Some(oid), _) => Some(oid.chars().take(7).collect()),
            },
            upstream: parsed.upstream,
            ahead: parsed.ahead,
            behind: parsed.behind,
            files: parsed.files,
            operation: op,
        },
        probed,
    ))
}

// ---------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------

pub(crate) fn diff_of(at: &At, file: &str, staged: bool) -> Result<String, String> {
    let root = require_root(at)?;
    let file = clean_rel(file)?;
    let diff_cmd = |paths: &[&str]| {
        let cmd = git(&root).read_only().cap(DIFF_CAP).args(["diff", "--no-color", "--no-ext-diff", "-M"]);
        let cmd = if staged { cmd.arg("--cached") } else { cmd };
        cmd.arg("--").args(paths.iter().copied())
    };
    let diff_text = |out: Output| -> Result<String, String> {
        // A capped diff ends git with a broken pipe; that is still a result.
        if !out.ok() && !out.truncated {
            return Err(out.error("git diff"));
        }
        Ok(finish_diff(out.stdout, out.truncated))
    };
    let diff = |paths: &[&str]| diff_text(diff_cmd(paths).run()?);
    let tracked_cmd = || git(&root).read_only().args(["ls-files", "-z", "--"]).arg(file);

    if !staged {
        // Whether the file is tracked only matters when there's no diff, but asking right
        // away saves a second round trip to an environment.
        let [out, tracked]: [Output; 2] =
            run_all(vec![diff_cmd(&[file]), tracked_cmd()])?.try_into().map_err(|_| "git gave no answer")?;
        let text = diff_text(out)?;
        if !text.is_empty() {
            return Ok(text);
        }
        // Nothing against the index: either unchanged or not tracked at all.
        if !tracked.ok() {
            return Err(tracked.error("git ls-files"));
        }
        if !tracked.stdout.is_empty() {
            return Ok(String::new());
        }
        return untracked_diff(&root, file);
    }
    let text = diff(&[file])?;
    // A staged rename limited to its new path looks like a brand-new
    // file; ask for both sides so only the real edits show.
    if is_new_file_diff(&text) {
        let renames = git(&root)
            .read_only()
            .args(["diff", "--cached", "-M", "--name-status", "-z", "--diff-filter=R"])
            .run()?;
        if let Some(old) = renames.ok().then(|| rename_source(&renames.stdout, file)).flatten() {
            return diff(&[old.as_str(), file]);
        }
    }
    Ok(text)
}

/// The editor opens text files up to this size; a larger committed version gets no change markers.
pub(crate) const BASE_CAP: usize = 5 * 1024 * 1024;

/// What `file` (relative to the folder `at`, not the repository root) holds in HEAD, for the
/// editor's change markers. `None` when there is no committed version to compare with (a new or
/// untracked file, an unborn branch, a folder outside any repository) or it is binary or too large.
pub(crate) fn base_of(at: &At, file: &str) -> Result<Option<String>, String> {
    let file = clean_rel(file)?.replace('\\', "/");
    at.check()?;
    // `HEAD:./x` is relative to the folder git runs in; `cat-file blob` applies no filters or textconv.
    let out = git(at)
        .read_only()
        .cap(BASE_CAP + 1)
        .args(["cat-file", "blob"])
        .arg(format!("HEAD:./{file}"))
        .run()?;
    if !out.ok() || out.truncated || out.stdout.len() > BASE_CAP || out.stdout.contains(&0) {
        return Ok(None);
    }
    Ok(String::from_utf8(out.stdout).ok())
}

/// An untracked file as an added one.
fn untracked_diff(root: &At, file: &str) -> Result<String, String> {
    if !matches!(entry(root, file), Ok(Entry::File)) {
        return Ok(String::new());
    }
    let out = git(root)
        .read_only()
        .cap(DIFF_CAP)
        .args(["diff", "--no-color", "--no-ext-diff", "--no-index", "--", "/dev/null"])
        .arg(file)
        .run()?;
    // --no-index exits 1 when the two sides differ, which is the expected case.
    if !matches!(out.code, Some(0) | Some(1)) && !out.truncated {
        return Err(out.error("git diff"));
    }
    Ok(finish_diff(out.stdout, out.truncated))
}

// ---------------------------------------------------------------------------
// Staging and discarding
// ---------------------------------------------------------------------------

pub(crate) fn stage(at: &At, files: &[String]) -> Result<(), String> {
    let root = require_root(at)?;
    if files.is_empty() {
        git(&root).args(["add", "-A"]).run_ok("git add")?;
        return Ok(());
    }
    for file in files {
        clean_rel(file)?;
    }
    for chunk in chunks(files) {
        git(&root).args(["add", "-A", "--"]).args(chunk).run_ok("git add")?;
    }
    Ok(())
}

pub(crate) fn unstage(at: &At, files: &[String]) -> Result<(), String> {
    let root = require_root(at)?;
    for file in files {
        clean_rel(file)?;
    }
    let status = read_status(&root, false)?;
    // Only what is actually staged, and never a conflicted path: resetting
    // one would silently drop its conflict state.
    let mut paths: Vec<String> = Vec::new();
    for f in status.files.iter().filter(|f| f.index.is_some() && !f.conflicted) {
        if !files.is_empty() && !files.iter().any(|want| want == &f.path) {
            continue;
        }
        paths.push(f.path.clone());
        // The other half of a rename, or it would stay behind as a staged deletion.
        if let Some(orig) = &f.orig_path {
            paths.push(orig.clone());
        }
    }
    paths.sort();
    paths.dedup();

    let unborn = status.oid.is_none();
    for chunk in chunks(&paths) {
        if unborn {
            // No HEAD to restore from: take the entries out of the index.
            git(&root)
                .args(["rm", "--cached", "-q", "--ignore-unmatch", "--"])
                .args(chunk)
                .run_ok("git rm --cached")?;
        } else {
            git(&root)
                .args(["restore", "--staged", "--"])
                .args(chunk)
                .run_ok("git restore --staged")?;
        }
    }
    Ok(())
}

/// `sh` script (in an environment's work tree): what `$1` is, like `fs::symlink_metadata`.
const ENTRY_KIND: &str = r#"if [ -L "$1" ]; then echo file; elif [ -d "$1" ]; then echo dir; elif [ -e "$1" ]; then echo file; else echo missing; fi"#;

/// `sh` script (in an environment's work tree) doing what [`remove_untracked`] does: a real
/// folder is refused (exit 3), then the file goes, then each parent folder that is now empty,
/// up to (never including) the work tree root.
const REMOVE_UNTRACKED: &str = r#"f=$1
if [ -d "$f" ] && [ ! -L "$f" ]; then exit 3; fi
if [ ! -e "$f" ] && [ ! -L "$f" ]; then exit 0; fi
rm -f -- "$f" || exit 1
d=$(dirname -- "$f")
while [ "$d" != . ] && [ "$d" != / ] && rmdir -- "$d" 2>/dev/null; do d=$(dirname -- "$d"); done
exit 0"#;

/// What is at a path in the work tree, not following a symlink.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Entry {
    Missing,
    Dir,
    File,
}

pub(crate) fn entry(root: &At, rel: &str) -> Result<Entry, String> {
    let rel = clean_rel(rel)?;
    match root {
        At::Local(root) => match fs::symlink_metadata(root.join(rel)) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Entry::Missing),
            Err(e) => Err(format!("Could not read {rel}: {e}")),
            Ok(meta) if meta.is_dir() => Ok(Entry::Dir),
            Ok(_) => Ok(Entry::File),
        },
        At::Env(e) => {
            let out = e.sh(ENTRY_KIND, &[rel])?;
            match out.line().as_str() {
                "dir" => Ok(Entry::Dir),
                "file" => Ok(Entry::File),
                "missing" => Ok(Entry::Missing),
                _ => Err(out.error(&format!("Reading {rel}"))),
            }
        }
    }
}

/// [`remove_untracked`] for a work tree here or in an environment.
pub(crate) fn remove_untracked_at(root: &At, rel: &str) -> Result<(), String> {
    let e = match root {
        At::Local(root) => return remove_untracked(root, rel),
        At::Env(e) => e,
    };
    let rel = clean_rel(rel)?;
    let out = e.sh(REMOVE_UNTRACKED, &[rel])?;
    match out.code {
        Some(0) => Ok(()),
        Some(3) => Err(format!(
            "{} is a folder with its own repository; delete it yourself if you mean to",
            rel.trim_end_matches('/')
        )),
        _ => Err(format!("Could not delete {rel}: {}", out.combined())),
    }
}

/// Delete an untracked file, then any folders that only existed to hold it.
pub(crate) fn remove_untracked(root: &Path, rel: &str) -> Result<(), String> {
    let target = root.join(clean_rel(rel)?);
    match fs::symlink_metadata(&target) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(format!("Could not read {rel}: {e}")),
        // Only a nested repository is reported as a folder. Too much to delete on a click.
        Ok(meta) if meta.is_dir() => {
            return Err(format!(
                "{} is a folder with its own repository; delete it yourself if you mean to",
                rel.trim_end_matches('/')
            ))
        }
        Ok(_) => {}
    }
    fs::remove_file(&target).map_err(|e| format!("Could not delete {rel}: {e}"))?;
    let mut dir = target.parent();
    while let Some(d) = dir {
        // remove_dir only succeeds on an empty folder.
        if d == root || !d.starts_with(root) || fs::remove_dir(d).is_err() {
            break;
        }
        dir = d.parent();
    }
    Ok(())
}

/// Throw away changes. For each file:
/// - untracked (or added with `add -N`): the file is deleted;
/// - changed in the working tree: the working tree goes back to the staged
///   version (to HEAD when nothing is staged), staged changes are kept;
/// - only staged: it goes back to HEAD, so a staged new file is unstaged
///   and deleted.
///
/// An empty list means every working-tree change; staged-only files and
/// conflicts are left alone.
pub(crate) fn discard(at: &At, files: &[String]) -> Result<(), String> {
    let root = require_root(at)?;
    for file in files {
        clean_rel(file)?;
    }
    let status = read_status(&root, true)?;
    let by_path: HashMap<&str, &GitFile> =
        status.files.iter().map(|f| (f.path.as_str(), f)).collect();

    let targets: Vec<&GitFile> = if files.is_empty() {
        status
            .files
            .iter()
            .filter(|f| f.worktree.is_some() && !f.conflicted)
            .collect()
    } else {
        // A path with no changes any more (a stale click) is simply skipped.
        files.iter().filter_map(|f| by_path.get(f.as_str()).copied()).collect()
    };
    if let Some(f) = targets.iter().find(|f| f.conflicted) {
        return Err(format!(
            "{} has merge conflicts. Resolve them, or abort the merge, instead of discarding.",
            f.path
        ));
    }

    let mut untracked: Vec<String> = Vec::new();
    let mut intent_to_add: Vec<String> = Vec::new();
    let mut worktree: Vec<String> = Vec::new();
    let mut staged_only: Vec<String> = Vec::new();
    for f in targets {
        match (f.index.as_deref(), f.worktree.as_deref()) {
            (_, Some("?")) => untracked.push(f.path.clone()),
            // `git add -N`: the index holds an empty placeholder, not content.
            (None, Some("A" | "R" | "C")) => intent_to_add.push(f.path.clone()),
            (_, Some(_)) => worktree.push(f.path.clone()),
            (Some(_), None) => {
                staged_only.push(f.path.clone());
                if let Some(orig) = &f.orig_path {
                    staged_only.push(orig.clone());
                }
            }
            (None, None) => {}
        }
    }

    for chunk in chunks(&worktree) {
        git(&root)
            .args(["restore", "--worktree", "--"])
            .args(chunk)
            .run_ok("git restore")?;
    }
    for chunk in chunks(&staged_only) {
        if status.oid.is_none() {
            git(&root).args(["rm", "-f", "-q", "--"]).args(chunk).run_ok("git rm")?;
        } else {
            // Paths missing from HEAD are removed from the index and the folder.
            git(&root)
                .args(["restore", "--source=HEAD", "--staged", "--worktree", "--"])
                .args(chunk)
                .run_ok("git restore")?;
        }
    }
    for chunk in chunks(&intent_to_add) {
        git(&root)
            .args(["rm", "--cached", "-f", "-q", "--"])
            .args(chunk)
            .run_ok("git rm --cached")?;
    }
    for file in intent_to_add.iter().chain(&untracked) {
        remove_untracked_at(&root, file)?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Commit, sync, history, branches
// ---------------------------------------------------------------------------

fn short_head(root: &At) -> Result<String, String> {
    Ok(git(root)
        .read_only()
        .args(["rev-parse", "--short", "HEAD"])
        .run_ok("git rev-parse")?
        .line())
}

pub(crate) fn commit(at: &At, message: &str, amend: bool) -> Result<String, String> {
    let root = require_root(at)?;
    let message = message.trim();
    if message.is_empty() && !amend {
        return Err("Write a commit message first".into());
    }

    let mut cmd = git(&root).slow().args(["commit", "-q"]);
    if amend {
        cmd = cmd.arg("--amend");
    }
    cmd = if message.is_empty() {
        cmd.arg("--no-edit")
    } else {
        cmd.args(["-F", "-"]).stdin(format!("{message}\n").into_bytes())
    };
    let out = cmd.run()?;
    if out.ok() {
        return short_head(&root);
    }

    // Work out why, without depending on the language of git's messages.
    let status = read_status(&root, false).unwrap_or_default();
    let conflicts = status.files.iter().filter(|f| f.conflicted).count();
    if conflicts > 0 {
        return Err(format!(
            "{conflicts} file{} still {} merge conflicts. Resolve and stage {} before committing.",
            if conflicts == 1 { "" } else { "s" },
            if conflicts == 1 { "has" } else { "have" },
            if conflicts == 1 { "it" } else { "them" },
        ));
    }
    let identity = git(&root).read_only().args(["var", "GIT_AUTHOR_IDENT"]).run()?;
    if !identity.ok() {
        return Err("Git doesn't know who you are yet. Set your name and email, then commit again:\n  git config --global user.name \"Your Name\"\n  git config --global user.email you@example.com".into());
    }
    let merging = git(&root)
        .read_only()
        .args(["rev-parse", "-q", "--verify", "MERGE_HEAD"])
        .run()?
        .ok();
    if !amend && !merging && !status.files.iter().any(|f| f.index.is_some()) {
        return Err("Nothing is staged. Stage the changes you want in this commit first.".into());
    }
    Err(out.error("git commit"))
}

fn remotes(root: &At) -> Result<Vec<String>, String> {
    Ok(parse_remotes(&remotes_cmd(root).run_ok("git remote")?))
}

fn remotes_cmd(root: &At) -> Git<'_> {
    git(root).read_only().arg("remote")
}

fn parse_remotes(out: &Output) -> Vec<String> {
    out.text().lines().map(str::trim).filter(|l| !l.is_empty()).map(str::to_string).collect()
}

/// `git remote -v` in `at` (URLs with `insteadOf` applied), for finding which GitHub repository
/// a project belongs to. `Ok(None)` when git refused, for example outside a repository; a
/// connection or environment problem is an error.
pub(crate) fn remote_list(at: &At) -> Result<Option<String>, String> {
    at.check()?;
    let out = git(at).read_only().args(["remote", "-v"]).run()?;
    Ok(out.ok().then(|| out.text()))
}

/// What `gh_repo_create` needs to know about a folder on this computer before it makes a GitHub repository for it.
pub(crate) struct RepoStart {
    /// The folder is (inside) a git repository.
    pub is_repo: bool,
    /// It has a commit to push.
    pub has_commit: bool,
    /// Its remotes' names.
    pub remotes: Vec<String>,
}

/// Reads (never changes) whether the folder is a git repository, has a commit, and which remotes it has. In an
/// environment the three reads go in one SSH call.
pub(crate) fn repo_start(at: &At) -> Result<RepoStart, String> {
    let outs = run_all(vec![
        git(at).read_only().args(["rev-parse", "--is-inside-work-tree"]),
        git(at).read_only().args(["rev-parse", "--verify", "-q", "HEAD"]),
        remotes_cmd(at),
    ])?;
    let is_repo = outs[0].ok() && outs[0].text().trim() == "true";
    Ok(RepoStart {
        is_repo,
        has_commit: is_repo && outs[1].ok(),
        remotes: if is_repo && outs[2].ok() { parse_remotes(&outs[2]) } else { Vec::new() },
    })
}

fn init_main(at: &At) -> Git<'_> {
    git(at).args(["init", "--initial-branch=main"])
}

pub(crate) fn repo_init(at: &At) -> Result<(), String> {
    init_main(at).run_ok("git init").map(|_| ())
}

/// The git commands that tie a folder in an environment to a GitHub repository just made for it: `git init` when it is
/// none yet, `git remote add origin <url>`, and a push of the current branch when there is a commit.
fn attach_cmds<'a>(at: &'a At, init: bool, url: &str, push: bool) -> Vec<Git<'a>> {
    let mut cmds = Vec::new();
    if init {
        cmds.push(init_main(at));
    }
    cmds.push(git(at).args(["remote", "add", "origin", url]));
    if push {
        cmds.push(git(at).args(["push", "-u", "origin", "HEAD"]).slow());
    }
    cmds
}

/// Runs [`attach_cmds`] (in an environment, one SSH call in its login shell, where its credentials are). Err when the
/// folder could not be made a repository or given the remote; Ok(Some(why)) when only the push failed.
pub(crate) fn repo_attach(at: &At, init: bool, url: &str, push: bool) -> Result<Option<String>, String> {
    let outs = run_all(attach_cmds(at, init, url, push))?;
    let setup = outs.len() - usize::from(push);
    if let Some(bad) = outs[..setup].iter().find(|o| !o.ok()) {
        return Err(format!("Could not add the repository as the remote origin: {}", tidy_output(&bad.combined())));
    }
    Ok(push.then(|| outs.last()).flatten().filter(|o| !o.ok()).map(|o| explain_sync_failure(tidy_output(&o.combined()))))
}

const NO_REMOTE: &str =
    "This repository has no remote yet. Add one first:\n  git remote add origin <url>";

/// Add a plain-language first line to the failures people actually hit.
fn explain_sync_failure(detail: String) -> String {
    let lower = detail.to_lowercase();
    let lead = if lower.contains("terminal prompts disabled")
        || lower.contains("authentication failed")
        || lower.contains("permission denied (publickey")
    {
        "The remote asked for credentials Mango can't enter. Sign in first (Settings > Version control for GitHub or GitLab, a credential helper, or an SSH key), then try again."
    } else if lower.contains("non-fast-forward") || lower.contains("fetch first") {
        "The remote has commits you don't have yet. Pull, then push again."
    } else if lower.contains("could not resolve host") || lower.contains("could not read from remote") {
        "Couldn't reach the remote. Check the connection and the remote's address."
    } else {
        return detail;
    };
    format!("{lead}\n\n{detail}")
}

// ---------------------------------------------------------------------------
// Sync summaries: what a fetch, pull, push, merge or rebase did, in one or two
// lines, read from the repository before and after rather than from git's own
// (localised, progress-laden) output.
// ---------------------------------------------------------------------------

/// "1 commit", "3 commits".
fn count(n: u64, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// Files and lines that differ between two commits.
#[derive(Debug, Default, PartialEq, Eq)]
struct DiffSize {
    files: u64,
    added: u64,
    removed: u64,
}

/// `git diff --numstat` lines: `added<TAB>removed<TAB>path`, `-` for binary files.
fn parse_numstat(text: &str) -> DiffSize {
    let mut size = DiffSize::default();
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        let mut parts = line.splitn(3, '\t');
        size.files += 1;
        size.added += parts.next().and_then(|n| n.parse().ok()).unwrap_or(0);
        size.removed += parts.next().and_then(|n| n.parse().ok()).unwrap_or(0);
    }
    size
}

/// "12 files changed, +80 −10" (the line counts only when there are any).
fn describe_size(size: &DiffSize) -> String {
    let files = format!("{} changed", count(size.files, "file", "files"));
    match (size.added, size.removed) {
        (0, 0) => files,
        (a, 0) => format!("{files}, +{a}"),
        (0, r) => format!("{files}, \u{2212}{r}"),
        (a, r) => format!("{files}, +{a} \u{2212}{r}"),
    }
}

/// Full hash of HEAD, `None` on an unborn branch.
fn head_oid(root: &At) -> Option<String> {
    let out = git(root).read_only().args(["rev-parse", "-q", "--verify", "HEAD^{commit}"]).run().ok()?;
    Some(out.line()).filter(|s| out.ok() && !s.is_empty())
}

/// Commits reachable from `to` but not from `from`, merges left out.
fn commits_between(root: &At, from: &str, to: &str) -> u64 {
    parse_count(commits_between_cmd(root, from, to).run().ok())
}

fn commits_between_cmd<'a>(root: &'a At, from: &str, to: &str) -> Git<'a> {
    git(root).read_only().args(["rev-list", "--count", "--no-merges"]).arg(format!("{from}..{to}"))
}

fn parse_count(out: Option<Output>) -> u64 {
    out.filter(Output::ok).and_then(|o| o.line().parse().ok()).unwrap_or(0)
}

fn diff_size(root: &At, from: &str, to: &str) -> DiffSize {
    parse_diff_size(diff_size_cmd(root, from, to).run().ok())
}

fn diff_size_cmd<'a>(root: &'a At, from: &str, to: &str) -> Git<'a> {
    git(root).read_only().args(["diff", "--numstat", "--no-color", "--no-ext-diff"]).arg(from).arg(to)
}

fn parse_diff_size(out: Option<Output>) -> DiffSize {
    out.filter(Output::ok).map(|o| parse_numstat(&o.text())).unwrap_or_default()
}

/// Every remote-tracking ref and the commit it points at.
fn remote_refs_cmd(root: &At) -> Git<'_> {
    git(root).read_only().args(["for-each-ref", "--format=%(objectname) %(refname)", "refs/remotes"])
}

fn parse_remote_refs(out: &Output) -> HashMap<String, String> {
    if !out.ok() {
        return HashMap::new();
    }
    out.text()
        .lines()
        .filter_map(|l| l.split_once(' '))
        .filter(|(_, name)| !name.ends_with("/HEAD"))
        .map(|(oid, name)| (name.to_string(), oid.to_string()))
        .collect()
}

/// What a fetch changed among the remote-tracking branches.
fn describe_fetch(before: &HashMap<String, String>, after: &HashMap<String, String>) -> String {
    let updated = after.iter().filter(|(k, v)| before.get(*k).is_some_and(|b| b != *v)).count() as u64;
    let added = after.keys().filter(|k| !before.contains_key(*k)).count() as u64;
    let removed = before.keys().filter(|k| !after.contains_key(*k)).count() as u64;
    let mut parts = Vec::new();
    if updated > 0 {
        parts.push(format!("{} updated", count(updated, "branch", "branches")));
    }
    if added > 0 {
        parts.push(format!("{} new", count(added, "branch", "branches")));
    }
    if removed > 0 {
        parts.push(format!("{} removed", count(removed, "branch", "branches")));
    }
    if parts.is_empty() {
        "Fetched. Nothing new on the remote.".into()
    } else {
        format!("Fetched: {}.", parts.join(", "))
    }
}

/// The second line after a fetch: how far behind the current branch now is.
fn describe_behind(status: &ParsedStatus) -> Option<String> {
    let (branch, upstream) = (status.branch.as_deref()?, status.upstream.as_deref()?);
    (status.behind > 0).then(|| {
        format!("{branch} is {} behind {upstream}. Update to bring them in.", count(status.behind.into(), "commit", "commits"))
    })
}

/// The fetch runs in one batch with the reads around it ([`run_all`]): in an environment that is
/// one SSH call instead of five. Without a remote git refuses the fetch by itself. `--prune` drops
/// the remote-tracking branches deleted on the remote, or they stay listed under Remote forever.
pub(crate) fn fetch(at: &At) -> Result<String, String> {
    let root = require_root(at)?;
    let [names, before, out, after, status]: [Output; 5] = run_all(vec![
        remotes_cmd(&root),
        remote_refs_cmd(&root),
        git(&root).slow().args(["fetch", "--prune"]),
        remote_refs_cmd(&root),
        status_cmd(&root, false),
    ])?
    .try_into()
    .map_err(|_| "git gave no answer")?;
    if !names.ok() {
        return Err(names.error("git remote"));
    }
    if parse_remotes(&names).is_empty() {
        return Err(NO_REMOTE.into());
    }
    if !out.ok() {
        return Err(explain_sync_failure(out.error("git fetch")));
    }
    let title = describe_fetch(&parse_remote_refs(&before), &parse_remote_refs(&after));
    let behind = status.ok().then(|| parse_status(&status.stdout)).as_ref().and_then(describe_behind);
    Ok(match behind {
        Some(line) => format!("{title}\n{line}"),
        None => title,
    })
}

/// Like [`fetch`], the pull goes in one batch with the reads around it. Git refuses it by itself
/// in each case refused here (no remote, a detached HEAD, no upstream), leaving the repository as
/// it was. Only when commits came in does a second batch read what they changed.
pub(crate) fn pull(at: &At) -> Result<String, String> {
    let root = require_root(at)?;
    let [names, before, out, after]: [Output; 4] = run_all(vec![
        remotes_cmd(&root),
        status_cmd(&root, false),
        git(&root).slow().args(["pull", "--prune"]),
        status_cmd(&root, false),
    ])?
    .try_into()
    .map_err(|_| "git gave no answer")?;
    if !names.ok() {
        return Err(names.error("git remote"));
    }
    if parse_remotes(&names).is_empty() {
        return Err(NO_REMOTE.into());
    }
    if !before.ok() {
        return Err(before.error("git status"));
    }
    let before = parse_status(&before.stdout);
    let Some(branch) = before.branch else {
        return Err("HEAD is detached, so there is no branch to pull into. Switch to a branch first.".into());
    };
    let Some(upstream) = before.upstream else {
        return Err(format!(
            "{branch} isn't tracking a remote branch yet. Publish it first, then pull."
        ));
    };
    let after = after.ok().then(|| parse_status(&after.stdout));
    if out.ok() {
        return Ok(match (before.oid, after.and_then(|s| s.oid)) {
            (Some(from), Some(to)) if from == to => format!("{branch} is already up to date with {upstream}."),
            (Some(from), Some(to)) => {
                let (commits, size) = match run_all(vec![
                    commits_between_cmd(&root, &from, &upstream),
                    diff_size_cmd(&root, &from, &to),
                ]) {
                    Ok(outs) => {
                        let mut outs = outs.into_iter();
                        (parse_count(outs.next()), parse_diff_size(outs.next()))
                    }
                    Err(_) => (0, DiffSize::default()),
                };
                let title = if commits > 0 {
                    format!("Pulled {} into {branch}.", count(commits, "commit", "commits"))
                } else {
                    format!("Updated {branch} from {upstream}.")
                };
                format!("{title}\n{}", describe_size(&size))
            }
            _ => format!("Pulled {upstream} into {branch}."),
        });
    }
    let conflicted: Vec<String> = after
        .map(|s| s.files.into_iter().filter(|f| f.conflicted).map(|f| f.path).collect())
        .unwrap_or_default();
    if !conflicted.is_empty() {
        let shown: Vec<String> = conflicted.iter().take(12).map(|p| format!("  {p}")).collect();
        let more = conflicted.len().saturating_sub(shown.len());
        return Err(format!(
            "Pull stopped: merge conflicts in {} file{}.\n{}{}\nResolve them in the Changes view and commit, or abort from the bar at its top.",
            conflicted.len(),
            if conflicted.len() == 1 { "" } else { "s" },
            shown.join("\n"),
            if more > 0 { format!("\n  …and {more} more") } else { String::new() },
        ));
    }
    Err(explain_sync_failure(out.error("git pull")))
}

pub(crate) fn check_run_origin(at: &At, repo: &str) -> Result<(), String> {
    at.check()?;
    for out in run_all(vec![
        git(at).args(["remote", "get-url", "--all", "origin"]),
        git(at).args(["remote", "get-url", "--push", "--all", "origin"]),
    ])? {
        if !out.ok() || !crate::github::run_origin_matches(repo, &out.line()) {
            return Err("Set origin and its single push URL to the run repository.".into());
        }
    }
    Ok(())
}

/// Whether `head` is on the remote branch already (`remote`: its line of `git ls-remote`). An error when anything but the
/// commit this run left there (`previous`) is.
fn publish_over(remote: &str, head: &str, target: &str, previous: Option<&str>) -> Result<bool, String> {
    if remote == format!("{head}\t{target}") {
        return Ok(true);
    }
    match previous.map(crate::github::workflow::hash).transpose()? {
        Some(p) if remote == format!("{p}\t{target}") => Ok(false),
        _ => Err("The remote phase branch already exists at a different commit.".into()),
    }
}

pub(crate) fn run_workflow(at: &At, repo: Option<&str>, action: crate::github::workflow::Action) -> Result<serde_json::Value, String> {
    use crate::github::workflow::{branch_name, dedicated, hash, Action::*};
    at.check()?;
    let status = read_status(at, true)?;
    if matches!(action, Inspect) {
        return Ok(serde_json::json!({"branch": status.branch, "head": status.oid, "dirty": !status.files.is_empty()}));
    }
    if !status.files.is_empty() && !matches!(action, Verify { dirty: true, .. }) {
        return Err("Commit or set aside outstanding changes first.".into());
    }
    match action {
        Checkout { branch, base, start, fetch } => {
            let branch = dedicated(&branch)?;
            let start = hash(&start)?;
            if fetch {
                repo.ok_or("Missing origin.")?;
                let source = format!("refs/heads/{}", branch_name(&base)?);
                git(at).slow().args(["fetch", "--no-tags", "--no-recurse-submodules", "origin", &source]).run_ok("git fetch")?;
                if git(at).args(["rev-parse", "FETCH_HEAD"]).run_ok("git rev-parse")?.line() != start {
                    return Err("Base branch moved. Resume to retry.".into());
                }
            }
            git(at).args(["switch", "--no-track", "-c", branch, start]).run_ok("git switch")?;
        }
        Verify { ref branch, ref head, .. } | Publish { ref branch, ref head, .. }
            if status.branch.as_ref() != Some(branch) || status.oid.as_ref() != Some(head) => {
            return Err("The phase checkout changed.".into());
        }
        Verify { branch, start, head, dirty } => {
            if !git(at).args(["merge-base", "--is-ancestor", hash(&start)?, hash(&head)?]).run()?.ok() {
                return Err(format!("The history of {branch} was rewritten: the last verified commit is no longer part of it."));
            }
            if dirty {
                return Ok(serde_json::Value::Null);
            }
            if git(at).args(["diff", "--no-ext-diff", "--name-only", &start, &head, "--"]).run_ok("git diff")?.stdout.is_empty() {
                return Err("The phase commit contains no changes.".into());
            }
        }
        Publish { branch, head, previous } => {
            let dest = format!("{}:refs/heads/{}", hash(&head)?, dedicated(&branch)?);
            check_run_origin(at, repo.ok_or("Missing push destination.")?)?;
            // A lost response can be retried. A branch already there is only moved on from the commit this run left it
            // at (`previous`), never by force and never relying on its upstream.
            let target = format!("refs/heads/{branch}");
            let remote = git(at).slow().args(["ls-remote", "--refs", "origin", &target]).run_ok("git ls-remote")?.line();
            if !remote.is_empty() && publish_over(&remote, &head, &target, previous.as_deref())? {
                return Ok(serde_json::Value::Null);
            }
            git(at).slow().args(["-c", "remote.origin.mirror=false", "push", "--no-follow-tags", "--recurse-submodules=no", "origin", &dest])
                .run_ok("git push").map_err(explain_sync_failure)?;
        }
        _ => return Err("Unknown Git operation.".into()),
    }
    Ok(serde_json::Value::Null)
}

/// The Orchestrator publishes only the current branch to the run's repository. Neither the
/// branch's upstream nor push.default selects the destination. See also coordinator/tracker.ts.
pub(crate) fn push_run(at: &At, repo: &str) -> Result<(), String> {
    at.check()?;
    let outs = run_all(vec![
        git(at).args(["remote", "get-url", "--push", "--all", "origin"]),
        status_cmd(at, false),
    ])?;
    if !outs[0].ok() || !crate::github::run_origin_matches(repo, &outs[0].line()) {
        return Err("Set origin to the run's GitHub repository with a single push URL.".into());
    }
    if !outs[1].ok() {
        return Err(outs[1].error("git status"));
    }
    let status = parse_status(&outs[1].stdout);
    if status.branch.is_none() || status.oid.is_none() {
        return Err("Check out a branch with at least one commit before pushing.".into());
    }
    let mut cmd = git(at).slow().args(["-c", "remote.origin.mirror=false", "push", "--no-follow-tags", "--recurse-submodules=no"]);
    if status.upstream.is_none() {
        cmd = cmd.arg("--set-upstream");
    }
    cmd.args(["origin", "HEAD"]).run_ok("git push").map(|_| ()).map_err(explain_sync_failure)
}

pub(crate) fn push(at: &At) -> Result<String, String> {
    let root = require_root(at)?;
    let status = read_status(&root, false)?;
    let Some(branch) = status.branch else {
        return Err("HEAD is detached, so there is no branch to push. Switch to a branch first.".into());
    };
    if status.oid.is_none() {
        return Err("There are no commits to push yet.".into());
    }
    let cmd = if status.upstream.is_some() {
        git(&root).slow().arg("push")
    } else {
        // First push: publish the branch and start tracking it.
        let all = remotes(&root)?;
        let preferred = git(&root)
            .read_only()
            .args(["config", "--get", "remote.pushDefault"])
            .run()?
            .line();
        let remote = if all.contains(&preferred) {
            preferred
        } else if all.iter().any(|r| r == "origin") {
            "origin".to_string()
        } else {
            all.first().cloned().ok_or(NO_REMOTE)?
        };
        git(&root).slow().args(["push", "-u"]).arg(remote).arg(&branch)
    };
    let out = cmd.run()?;
    if !out.ok() {
        return Err(explain_sync_failure(out.error("git push")));
    }
    Ok(match status.upstream {
        Some(upstream) if status.ahead == 0 => format!("Nothing to push. {upstream} already has every commit."),
        Some(upstream) => format!("Pushed {} to {upstream}.", count(status.ahead.into(), "commit", "commits")),
        None => {
            let tracks = read_status(&root, false).ok().and_then(|s| s.upstream);
            match tracks {
                Some(upstream) => format!("Published {branch} to {upstream}.\n{branch} now tracks it, so Update and Push work from here."),
                None => format!("Published {branch}."),
            }
        }
    })
}

pub(crate) fn log(at: &At, limit: u32) -> Result<Vec<GitCommit>, String> {
    let root = require_root(at)?;
    let log = git(&root)
        .read_only()
        .args(["log", "--no-show-signature", "--no-color"])
        .arg(format!("--max-count={}", limit.clamp(1, 500)))
        .arg("--pretty=format:%H%x1f%h%x1f%s%x1f%an%x1f%ct%x1e");
    // Together: one round trip to an environment. On an unborn branch the log just fails.
    let [head, out]: [Output; 2] = run_all(vec![has_head_cmd(&root), log])?.try_into().map_err(|_| "git gave no answer")?;
    if !head.ok() {
        return Ok(Vec::new());
    }
    if !out.ok() {
        return Err(out.error("git log"));
    }
    Ok(parse_log(&out.text()))
}

/// What to show of the history graph (`git_graph`).
#[derive(Debug, Default)]
pub(crate) struct GraphQuery {
    /// None (or empty): every local branch, remote branch, tag and HEAD.
    pub refs: Option<Vec<String>>,
    pub skip: u32,
    pub limit: u32,
    pub text: Option<String>,
    pub author: Option<String>,
    pub paths: Option<Vec<String>>,
}

/// A page of the history graph, newest first in `--date-order`.
pub(crate) fn graph(at: &At, q: &GraphQuery) -> Result<GitGraph, String> {
    let root = require_root(at)?;
    let limit = q.limit.clamp(1, 1000);
    let text = q.text.as_deref().map(str::trim).filter(|t| !t.is_empty());
    let author = q.author.as_deref().map(str::trim).filter(|a| !a.is_empty());
    let refs: Vec<&str> =
        q.refs.iter().flatten().map(|r| r.trim()).filter(|r| !r.is_empty()).map(safe_ref).collect::<Result<_, _>>()?;
    let paths: Vec<&str> =
        q.paths.iter().flatten().map(|p| p.trim()).filter(|p| !p.is_empty()).map(clean_rel).collect::<Result<_, _>>()?;

    let log_cmd = |with_head: bool| {
        let mut cmd = git(&root)
            .read_only()
            .args(["log", "--date-order", "--no-show-signature", "--no-color", "--decorate=full", GRAPH_FORMAT])
            .arg(format!("--skip={}", q.skip))
            .arg(format!("--max-count={}", limit + 1));
        if !paths.is_empty() {
            // Parents rewritten to the nearest commit that touches the paths, so the graph stays connected.
            cmd = cmd.arg("--parents");
        }
        if text.is_some() || author.is_some() {
            // Literal, case-insensitive "contains" for both; together they must both match.
            cmd = cmd.args(["--regexp-ignore-case", "--fixed-strings"]);
        }
        if let Some(text) = text {
            cmd = cmd.arg(format!("--grep={text}"));
        }
        if let Some(author) = author {
            cmd = cmd.arg(format!("--author={author}"));
        }
        if refs.is_empty() {
            cmd = cmd.args(["--branches", "--remotes", "--tags"]);
            if with_head {
                cmd = cmd.arg("HEAD");
            }
        } else {
            cmd = cmd.args(refs.iter().copied());
        }
        cmd.arg("--").args(paths.iter().copied())
    };
    // All three at once: one round trip to an environment.
    let [head, branch, out]: [Output; 3] = run_all(vec![
        has_head_cmd(&root),
        git(&root).read_only().args(["symbolic-ref", "-q", "--short", "HEAD"]),
        log_cmd(true),
    ])?
    .try_into()
    .map_err(|_| "git gave no answer")?;
    let head = Some(head.line()).filter(|h| head.ok() && !h.is_empty());
    let branch = Some(branch.line()).filter(|b| branch.ok() && !b.is_empty());
    let out = match (&head, refs.is_empty()) {
        // An unborn branch: "HEAD" names nothing yet, but other branches may have commits.
        (None, true) => {
            let out = log_cmd(false).run()?;
            if !out.ok() {
                return Ok(GitGraph { head, branch, ..Default::default() });
            }
            out
        }
        // The current branch alone, with no commit on it yet: an empty history, not a bad revision.
        (None, false) if refs == ["HEAD"] => return Ok(GitGraph { head, branch, ..Default::default() }),
        _ => out,
    };
    if !out.ok() {
        return Err(out.error("git log"));
    }
    let mut commits = parse_graph(&out.text());
    let more = commits.len() > limit as usize;
    commits.truncate(limit as usize);
    Ok(GitGraph { head, branch, commits, more })
}

/// `git show` of one commit, its diff against the first parent (a root commit: against nothing).
fn show_cmd<'a>(root: &'a At, hash: &str) -> Git<'a> {
    git(root)
        .read_only()
        .args(["show", "--no-color", "--no-ext-diff", "--no-show-signature", "--format=", "-M", "-m", "--first-parent", "--root"])
        .arg(format!("{hash}^{{commit}}"))
}

/// Git's complaint about a commit it doesn't have, said plainly.
fn commit_error(out: &Output, hash: &str, what: &str) -> String {
    let err = lossy(&out.stderr);
    if ["unknown revision", "bad revision", "bad object", "Not a valid object name"].iter().any(|m| err.contains(m)) {
        format!("There is no commit {hash} in this repository")
    } else {
        out.error(what)
    }
}

/// One commit with its full message and the files it changed against its first parent.
pub(crate) fn commit_show(at: &At, hash: &str) -> Result<GitCommitDetail, String> {
    let hash = safe_hash(hash)?;
    let root = require_root(at)?;
    let [meta, names, counts]: [Output; 3] = run_all(vec![
        git(&root)
            .read_only()
            .args(["show", "-s", "--no-color", "--no-show-signature", "--decorate=full", DETAIL_FORMAT])
            .arg(format!("{hash}^{{commit}}"))
            .arg("--"),
        show_cmd(&root, hash).args(["-z", "--name-status", "--"]),
        show_cmd(&root, hash).args(["-z", "--numstat", "--"]),
    ])?
    .try_into()
    .map_err(|_| "git gave no answer")?;
    if !meta.ok() {
        return Err(commit_error(&meta, hash, "git show"));
    }
    let mut detail = parse_commit_meta(&meta.text()).ok_or_else(|| format!("Could not read commit {hash}"))?;
    for out in [&names, &counts] {
        if !out.ok() {
            return Err(out.error("git show"));
        }
    }
    detail.files = parse_commit_files(&names.stdout, &counts.stdout);
    Ok(detail)
}

/// Unified diff of one file of a commit against its first parent (a root commit: against nothing).
pub(crate) fn commit_diff(at: &At, hash: &str, file: &str) -> Result<String, String> {
    let hash = safe_hash(hash)?;
    let file = clean_rel(file)?;
    let root = require_root(at)?;
    let diff_cmd = |paths: &[&str]| show_cmd(&root, hash).cap(DIFF_CAP).arg("--").args(paths.iter().copied());
    let diff_text = |out: Output| -> Result<String, String> {
        // A capped diff ends git with a broken pipe; that is still a result.
        if !out.ok() && !out.truncated {
            return Err(commit_error(&out, hash, "git show"));
        }
        Ok(finish_diff(out.stdout, out.truncated))
    };
    // A rename limited to its new path looks like a brand-new file; the renames come
    // along in the same round trip so the diff can be asked again with both paths.
    let [out, renames]: [Output; 2] = run_all(vec![
        diff_cmd(&[file]),
        show_cmd(&root, hash).args(["-z", "--name-status", "--diff-filter=RC", "--"]),
    ])?
    .try_into()
    .map_err(|_| "git gave no answer")?;
    let text = diff_text(out)?;
    if is_new_file_diff(&text) && renames.ok() {
        if let Some(old) = rename_source(&renames.stdout, file) {
            return diff_text(diff_cmd(&[old.as_str(), file]).run()?);
        }
    }
    Ok(text)
}

/// Raw bytes of `file` in `hash` (a commit's version), for the media viewer. A file the
/// commit deleted is read from its first parent, so its last version still shows.
pub(crate) fn commit_bytes(at: &At, hash: &str, file: &str) -> Result<crate::files::FileBytes, String> {
    use base64::Engine as _;
    let hash = safe_hash(hash)?;
    let file = clean_rel(file)?.replace('\\', "/");
    let root = require_root(at)?;
    let cap = crate::files::MAX_MEDIA as usize;
    let read = |rev: &str| {
        git(&root)
            .read_only()
            .cap(cap + 1)
            .args(["cat-file", "blob"])
            .arg(format!("{rev}:{file}"))
            .run()
    };
    let out = read(hash)?;
    let out = if out.ok() || out.truncated {
        out
    } else {
        let parent = read(&format!("{hash}^"))?;
        if parent.ok() || parent.truncated { parent } else { out }
    };
    if !out.ok() {
        return Err(commit_error(&out, hash, "git cat-file"));
    }
    if out.truncated || out.stdout.len() > cap {
        return Err(crate::files::too_large_media(&file, out.stdout.len() as u64));
    }
    let size = out.stdout.len() as u64;
    Ok(crate::files::FileBytes {
        data: base64::engine::general_purpose::STANDARD.encode(&out.stdout),
        size,
        modified_ms: 0,
    })
}

pub(crate) fn branches(at: &At) -> Result<GitBranches, String> {
    let root = require_root(at)?;
    let [head, out]: [Output; 2] = run_all(vec![
        git(&root).read_only().args(["symbolic-ref", "-q", "--short", "HEAD"]),
        git(&root).read_only().args(["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"]),
    ])?
    .try_into()
    .map_err(|_| "git gave no answer")?;
    let current = Some(head.line()).filter(|b| head.ok() && !b.is_empty());
    if !out.ok() {
        return Err(out.error("git for-each-ref"));
    }
    let mut local: Vec<String> =
        out.text().lines().filter(|l| !l.is_empty()).map(str::to_string).collect();
    // A branch with no commits yet has no ref, but it is still where you are.
    if let Some(current) = &current {
        if !local.contains(current) {
            local.insert(0, current.clone());
        }
    }
    Ok(GitBranches { current, local })
}

pub(crate) fn checkout(at: &At, branch: &str, create: bool) -> Result<(), String> {
    let root = require_root(at)?;
    let branch = branch.trim();
    if branch.is_empty() {
        return Err("Enter a branch name".into());
    }
    if branch.starts_with('-') {
        return Err(format!("\"{branch}\" is not a valid branch name"));
    }
    if create {
        let valid = git(&root)
            .read_only()
            .args(["check-ref-format", "--branch"])
            .arg(branch)
            .run()?;
        if !valid.ok() {
            return Err(format!("\"{branch}\" is not a valid branch name"));
        }
        git(&root).args(["switch", "-c"]).arg(branch).run_ok("git switch")?;
    } else {
        git(&root).arg("switch").arg(branch).run_ok("git switch")?;
    }
    Ok(())
}

/// Check out one commit as a detached HEAD (`git switch --detach`). Git refuses when uncommitted
/// changes would be overwritten, so nothing is lost.
pub(crate) fn checkout_commit(at: &At, hash: &str) -> Result<(), String> {
    let root = require_root(at)?;
    let hash = safe_hash(hash)?;
    git(&root).args(["switch", "--detach"]).arg(format!("{hash}^{{commit}}")).run_ok("git switch")?;
    Ok(())
}

pub(crate) fn branch_list(at: &At) -> Result<GitBranchList, String> {
    let root = require_root(at)?;
    let format = [
        "%(refname)", "%(refname:short)", "%(upstream:short)", "%(upstream:track,nobracket)",
        "%(committerdate:unix)", "%(contents:subject)",
    ]
    .join("%1f");
    let refs = git(&root)
        .read_only()
        .args(["for-each-ref", "--sort=-committerdate"])
        .arg(format!("--format={format}"))
        .args(["refs/heads", "refs/remotes"]);
    // One round trip in an environment: HEAD, the refs and the remotes together.
    let [head, out, names]: [Output; 3] = run_all(vec![
        git(&root).read_only().args(["symbolic-ref", "-q", "--short", "HEAD"]),
        refs,
        remotes_cmd(&root),
    ])?
    .try_into()
    .map_err(|_| "git gave no answer")?;
    // Fails on a detached HEAD: then no branch is current.
    let current = Some(head.line()).filter(|b| head.ok() && !b.is_empty());
    if !out.ok() {
        return Err(out.error("git for-each-ref"));
    }
    if !names.ok() {
        return Err(names.error("git remote"));
    }
    let (mut local, remote) = parse_refs(&out.text(), current.as_deref());
    // A branch with no commits yet has no ref, but it is still where you are.
    if let Some(cur) = &current {
        if !local.iter().any(|b| &b.name == cur) {
            local.insert(0, GitLocalBranch {
                name: cur.clone(), is_current: true, upstream: None, upstream_gone: false,
                ahead: 0, behind: 0, time: 0, subject: String::new(),
            });
        }
    }
    Ok(GitBranchList { current, local, remote, remotes: parse_remotes(&names) })
}

fn valid_new_branch(root: &At, name: &str) -> Result<(), String> {
    let ok = git(root).read_only().args(["check-ref-format", "--branch"]).arg(name).run()?;
    if ok.ok() { Ok(()) } else { Err(format!("\"{name}\" is not a valid branch name")) }
}

/// Create `name` at `from` (or at HEAD) and optionally switch to it.
pub(crate) fn branch_create(at: &At, name: &str, from: Option<&str>, checkout: bool) -> Result<(), String> {
    let root = require_root(at)?;
    let name = safe_ref(name)?;
    valid_new_branch(&root, name)?;
    let mut cmd = if checkout { git(&root).args(["switch", "-c"]) } else { git(&root).arg("branch") };
    cmd = cmd.arg(name);
    if let Some(from) = from.map(str::trim).filter(|f| !f.is_empty()) {
        cmd = cmd.arg(safe_ref(from)?);
    }
    cmd.run_ok(if checkout { "git switch" } else { "git branch" })?;
    Ok(())
}

/// Check out a remote branch such as "origin/feature": switch to the local
/// branch of that name if there is one, otherwise create it tracking the remote.
pub(crate) fn checkout_remote(at: &At, branch: &str) -> Result<String, String> {
    let root = require_root(at)?;
    let branch = safe_ref(branch)?;
    let remote = remotes(&root)?
        .into_iter()
        .filter(|r| branch.starts_with(&format!("{r}/")))
        .max_by_key(String::len)
        .ok_or_else(|| format!("\"{branch}\" is not a remote branch"))?;
    let local = &branch[remote.len() + 1..];
    let exists = git(&root)
        .read_only()
        .args(["show-ref", "--verify", "--quiet"])
        .arg(format!("refs/heads/{local}"))
        .run()?
        .ok();
    if exists {
        git(&root).arg("switch").arg(local).run_ok("git switch")?;
    } else {
        git(&root).args(["switch", "-c"]).arg(local).arg("--track").arg(branch).run_ok("git switch")?;
    }
    Ok(local.to_string())
}

/// What to tell the user when a merge or rebase stopped on conflicts.
fn conflict_report(root: &At, what: &str) -> Option<String> {
    operation::stopped_on_conflicts(root, what)
}

/// Merge `branch` into the current branch.
pub(crate) fn merge(at: &At, branch: &str) -> Result<String, String> {
    let root = require_root(at)?;
    let branch = safe_ref(branch)?;
    let before = head_oid(&root);
    let current = read_status(&root, false).ok().and_then(|s| s.branch).unwrap_or_else(|| "HEAD".into());
    let out = git(&root).slow().args(["merge", "--no-edit"]).arg(branch).run()?;
    if out.ok() {
        let after = head_oid(&root);
        return Ok(match (before, after) {
            (Some(from), Some(to)) if from == to => format!("{current} already has every commit from {branch}."),
            (Some(from), Some(to)) => format!(
                "Merged {} from {branch} into {current}.\n{}",
                count(commits_between(&root, &from, &to), "commit", "commits"),
                describe_size(&diff_size(&root, &from, &to)),
            ),
            _ => format!("Merged {branch} into {current}."),
        });
    }
    Err(conflict_report(&root, "Merge").unwrap_or_else(|| out.error("git merge")))
}

/// Rebase the current branch onto `onto`.
pub(crate) fn rebase(at: &At, onto: &str) -> Result<String, String> {
    let root = require_root(at)?;
    let onto = safe_ref(onto)?;
    let before = head_oid(&root);
    let current = read_status(&root, false).ok().and_then(|s| s.branch).unwrap_or_else(|| "HEAD".into());
    let out = git(&root).slow().arg("rebase").arg(onto).run()?;
    if out.ok() {
        let after = head_oid(&root);
        return Ok(match (before, after) {
            (Some(from), Some(to)) if from == to => format!("{current} is already up to date with {onto}."),
            (Some(from), Some(_)) => {
                let under = commits_between(&root, &from, onto);
                if under > 0 {
                    format!("Rebased {current} onto {onto}.\nPicked up {} from {onto}.", count(under, "commit", "commits"))
                } else {
                    format!("Rebased {current} onto {onto}.")
                }
            }
            _ => format!("Rebased {current} onto {onto}."),
        });
    }
    Err(conflict_report(&root, "Rebase").unwrap_or_else(|| out.error("git rebase")))
}

pub(crate) fn branch_rename(at: &At, from: &str, to: &str) -> Result<(), String> {
    let root = require_root(at)?;
    let from = safe_ref(from)?;
    let to = safe_ref(to)?;
    valid_new_branch(&root, to)?;
    git(&root).args(["branch", "-m"]).arg(from).arg(to).run_ok("git branch -m")?;
    Ok(())
}

/// After a pull request or merge request merged on a forge: switch to its base branch, pull the
/// latest changes, and optionally delete the local head branch. `head_sha` is the commit the pull
/// request's branch pointed at: a local branch still at it may be force-deleted, since a squash or
/// rebase merge never makes it an ancestor of the base.
pub(crate) fn after_merge(
    at: &At,
    base: &str,
    head: Option<&str>,
    head_sha: Option<&str>,
    delete_branch: bool,
) -> Result<String, String> {
    let root = require_root(at)?;
    let base = safe_ref(base)?;
    let head = if delete_branch {
        match head.map(str::trim).filter(|h| !h.is_empty()) {
            Some(h) => Some(safe_ref(h)?.to_string()),
            None => None,
        }
    } else {
        None
    };
    let head_sha = match head_sha.map(str::trim).filter(|s| !s.is_empty()) {
        Some(s) => Some(safe_hash(s)?.to_string()),
        None => None,
    };
    let before = read_status(&root, false)?;
    let mut lines = Vec::new();
    if before.branch.as_deref() != Some(base) {
        let out = git(&root).arg("switch").arg(base).run()?;
        if !out.ok() {
            return Err(format!("Couldn't switch to {base}: {}", out.error("git switch")));
        }
        lines.push(format!("Switched to {base}."));
    }
    let pulled = pull(&root).map_err(|e| format!("Couldn't pull {base}: {e}"))?;
    lines.push(pulled);
    if let Some(head) = head {
        if head != base {
            let tip = git(&root)
                .read_only()
                .args(["rev-parse", "--verify", "--quiet"])
                .arg(format!("refs/heads/{head}"))
                .run()?;
            if tip.ok() && !tip.line().is_empty() {
                let force = head_sha.as_deref().is_some_and(|sha| tip.line().eq_ignore_ascii_case(sha));
                branch_delete(&root, &head, force, false).map_err(|e| format!("Couldn't delete {head}: {e}"))?;
                lines.push(format!("Deleted branch {head}."));
            }
        }
    }
    Ok(lines.join("\n"))
}

/// Delete a local branch. Without `force`, git refuses branches whose commits
/// are not merged anywhere; that refusal comes back as an error mentioning
/// "not fully merged" so the UI can offer to delete anyway.
///
/// Git refuses a branch checked out in a linked worktree. With `with_worktree` that
/// worktree goes too, but only once git has agreed to delete the branch, and never one
/// with uncommitted or untracked changes (`force` is about commits, not about those) or
/// the one `at` is in. Returns the removed worktree's folder, in the form [`worktrees`] gives.
pub(crate) fn branch_delete(at: &At, branch: &str, force: bool, with_worktree: bool) -> Result<Option<String>, String> {
    let root = require_root(at)?;
    let branch = safe_ref(branch)?;
    let delete = || {
        git(&root)
            .arg("branch")
            .arg(if force { "-D" } else { "-d" })
            .arg(branch)
            .run_ok("git branch -d")
            .map(|_| ())
    };
    let list = if with_worktree { worktree_list(&root)? } else { Vec::new() };
    let Some(entry) = list.iter().skip(1).find(|w| !w.bare && w.branch.as_deref() == Some(branch)) else {
        delete()?;
        return Ok(None);
    };
    let folder = worktree_path(&root, &entry.path);
    if folder_key(&root, &entry.path) == folder_key(&root, &root_dir(&root)) {
        return Err(format!("{branch} is checked out in this worktree; switch to another branch first"));
    }
    if entry.prunable {
        // The folder is gone already: forget it, then the branch is free.
        worktree_remove(&root, &folder, false)?;
        delete()?;
        return Ok(Some(folder));
    }
    let place = root.moved(entry.path.clone());
    let status = git(&place).read_only().args(["status", "--porcelain", "-z"]).run_ok("git status")?;
    if !status.stdout.is_empty() {
        return Err(format!("{branch} has uncommitted changes in its worktree {folder}; commit or discard them first"));
    }
    // Let go of the branch so git can judge it (merged or not) and delete it; put it back if git refuses.
    git(&place).args(["checkout", "--quiet", "--detach"]).run_ok("git checkout --detach")?;
    if let Err(e) = delete() {
        let _ = git(&place).args(["checkout", "--quiet"]).arg(branch).arg("--").run();
        return Err(e);
    }
    worktree_remove(&root, &folder, false).map_err(|e| {
        let detail = e.strip_prefix(worktree_cleanup::PREFIX).unwrap_or(&e);
        format!("Deleted {branch}, but its worktree {folder} stays: {detail}")
    })?;
    Ok(Some(folder))
}

// ---------------------------------------------------------------------------
// Worktrees
// ---------------------------------------------------------------------------

/// One entry of `git worktree list --porcelain`, as git printed it.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct RawWorktree {
    pub path: String,
    /// Full hash; None for an unborn branch.
    pub head: Option<String>,
    pub branch: Option<String>,
    pub bare: bool,
    pub locked: bool,
    pub prunable: bool,
}

/// Parse `git worktree list --porcelain`, with `-z` (`sep` NUL) or without (`sep` newline):
/// attribute lines, each entry ended by an empty one. The main working tree comes first.
pub(crate) fn parse_worktrees(text: &str, sep: char) -> Vec<RawWorktree> {
    let mut out = Vec::new();
    let mut cur: Option<RawWorktree> = None;
    for line in text.split(sep) {
        let line = if sep == '\n' { line.trim_end_matches('\r') } else { line };
        let (key, value) = line.split_once(' ').unwrap_or((line, ""));
        match key {
            "" => out.extend(cur.take()),
            "worktree" => {
                out.extend(cur.take());
                cur = Some(RawWorktree { path: value.to_string(), ..Default::default() });
            }
            _ => {
                let Some(w) = cur.as_mut() else { continue };
                match key {
                    "HEAD" => w.head = Some(value.to_string()).filter(|h| !h.is_empty() && h.bytes().any(|b| b != b'0')),
                    "branch" => w.branch = Some(value.strip_prefix("refs/heads/").unwrap_or(value).to_string()),
                    "bare" => w.bare = true,
                    "locked" => w.locked = true,
                    "prunable" => w.prunable = true,
                    _ => {}
                }
            }
        }
    }
    out.extend(cur);
    out
}

/// The repository's worktrees, main first. Git before 2.36 has no `-z` here; it gets the
/// line form (only a folder name with a line break in it would read wrong).
fn worktree_list(root: &At) -> Result<Vec<RawWorktree>, String> {
    let out = git(root).read_only().args(["worktree", "list", "--porcelain", "-z"]).run()?;
    if out.ok() {
        return Ok(parse_worktrees(&out.text(), '\0'));
    }
    if !lossy(&out.stderr).contains("unknown switch") {
        return Err(out.error("git worktree list"));
    }
    let out = git(root).read_only().args(["worktree", "list", "--porcelain"]).run_ok("git worktree list")?;
    Ok(parse_worktrees(&out.text(), '\n'))
}

/// A folder path reduced for comparing: the real path when it exists on this computer,
/// forward slashes, no trailing one. Remote folders compare as given.
fn folder_key(at: &At, dir: &str) -> String {
    let dir = match at {
        At::Local(_) => fs::canonicalize(dir).map_or_else(|_| dir.to_string(), |p| p.to_string_lossy().into_owned()),
        At::Env(_) => dir.to_string(),
    };
    let dir = dir.replace('\\', "/");
    let trimmed = dir.trim_end_matches('/');
    let key = if trimmed.is_empty() { "/" } else { trimmed };
    if cfg!(windows) { key.to_lowercase() } else { key.to_string() }
}

/// A worktree folder in the form the frontend uses: as is on this computer,
/// `env://<hostId>/<instance>/<dir>` inside an environment (see `envs::parse_env_path`).
fn worktree_path(at: &At, dir: &str) -> String {
    match at {
        At::Local(_) => dir.to_string(),
        At::Env(e) => {
            let dir = dir.trim_end_matches('/');
            format!("env://{}/{}{}", e.host.id, e.instance, if dir.is_empty() { "/" } else { dir })
        }
    }
}

fn to_worktree(at: &At, current: &str, raw: RawWorktree, is_main: bool) -> GitWorktree {
    GitWorktree {
        is_current: folder_key(at, &raw.path) == current,
        path: worktree_path(at, &raw.path),
        branch: raw.branch,
        head: raw.head.map(|h| h.chars().take(7).collect()),
        is_main,
        locked: raw.locked,
        prunable: raw.prunable,
    }
}

/// The worktrees of the repository `at` is in: the main one first, bare entries left out.
pub(crate) fn worktrees(at: &At) -> Result<Vec<GitWorktree>, String> {
    let root = require_root(at)?;
    let current = folder_key(&root, &root_dir(&root));
    Ok(worktree_list(&root)?
        .into_iter()
        .enumerate()
        .filter(|(_, w)| !w.bare)
        .map(|(i, w)| to_worktree(&root, &current, w, i == 0))
        .collect())
}

/// The folder an `At` points at, as a string.
fn root_dir(at: &At) -> String {
    match at {
        At::Local(p) => p.to_string_lossy().into_owned(),
        At::Env(e) => e.dir.clone(),
    }
}

/// Where a new worktree for `branch` goes: `<parent>/<repo>.worktrees/<branch, '/' as '-'>`
/// beside the main working tree.
pub(crate) fn worktree_folder(main_root: &str, branch: &str) -> Result<String, String> {
    let main = main_root.replace('\\', "/");
    let main = main.trim_end_matches('/');
    let parent = parent_path(main).ok_or_else(|| format!("{main_root} has no parent folder to put worktrees in"))?;
    let name = &main[main.rfind('/').map_or(0, |i| i + 1)..];
    if name.is_empty() || name.ends_with(':') {
        return Err(format!("{main_root} has no parent folder to put worktrees in"));
    }
    let leaf = branch.replace(['/', '\\'], "-");
    Ok(format!("{}/{name}.worktrees/{leaf}", parent.trim_end_matches('/')))
}

/// Add a linked worktree for `branch` beside the repository (see [`worktree_folder`]).
/// `create`: a new branch from `from` (HEAD when None); otherwise an existing local
/// branch that no other worktree has checked out.
pub(crate) fn worktree_add(at: &At, branch: &str, from: Option<&str>, create: bool) -> Result<GitWorktree, String> {
    let root = require_root(at)?;
    let branch = safe_ref(branch)?;
    let list = worktree_list(&root)?;
    let main = list.first().filter(|w| !w.bare).ok_or("This repository has no main working tree to put worktrees beside")?;
    let folder = worktree_folder(&main.path, branch)?;
    if let At::Local(_) = root {
        if Path::new(&folder).exists() {
            return Err(format!("{folder} already exists; pick another branch name"));
        }
    }
    let local_branch = git(&root)
        .read_only()
        .args(["show-ref", "--verify", "--quiet"])
        .arg(format!("refs/heads/{branch}"))
        .run()?
        .ok();
    let mut cmd = git(&root).args(["worktree", "add"]);
    if create {
        valid_new_branch(&root, branch)?;
        if local_branch {
            return Err(format!("A branch named \"{branch}\" already exists"));
        }
        cmd = cmd.arg("-b").arg(branch).arg("--").arg(&folder);
        if let Some(from) = from.map(str::trim).filter(|f| !f.is_empty()) {
            cmd = cmd.arg(safe_ref(from)?);
        }
    } else {
        if !local_branch {
            return Err(format!("There is no local branch named \"{branch}\""));
        }
        if let Some(other) = list.iter().find(|w| w.branch.as_deref() == Some(branch)) {
            return Err(format!("{branch} is already checked out in {}", worktree_path(&root, &other.path)));
        }
        cmd = cmd.arg("--").arg(&folder).arg(branch);
    }
    let out = cmd.run()?;
    if !out.ok() {
        let detail = out.error("git worktree add");
        if detail.contains("already exists") || detail.contains("already registered") {
            return Err(format!("{} already exists; pick another branch name", worktree_path(&root, &folder)));
        }
        if let Some(line) = detail.lines().find(|l| l.contains("is already used by worktree at") || l.contains("is already checked out at")) {
            return Err(format!("{branch} is already checked out in another worktree ({})", line.trim_start_matches("fatal: ")));
        }
        return Err(detail);
    }
    let current = folder_key(&root, &root_dir(&root));
    worktree_list(&root)?
        .into_iter()
        .enumerate()
        .find(|(_, w)| !w.bare && w.branch.as_deref() == Some(branch))
        .map(|(i, w)| to_worktree(&root, &current, w, i == 0))
        .ok_or_else(|| format!("git added the worktree, but it is not in `git worktree list`; look in {folder}"))
}

/// A worktree just added, with the env files copied into it from the folder it was made from.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitWorktreeAdded {
    #[serde(flatten)]
    pub worktree: GitWorktree,
    #[serde(flatten)]
    pub env: EnvCopy,
}

/// What [`copy_env_files`] did. Names only (relative to the work tree, with `/`): never what the files hold.
#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EnvCopy {
    /// Copied into the new worktree.
    pub env_copied: Vec<String>,
    /// Found, but not copied (unreadable, a link out of the project, no room to write it).
    pub env_not_copied: Vec<String>,
    /// The folder could not be looked through at all, so nothing is known about its env files.
    pub env_unread: bool,
}

/// [`worktree_add`], then [`copy_env_files`] from the work tree `at` is in into the new one. Copying
/// never fails the worktree: what could not be copied is named in the answer.
pub(crate) fn worktree_add_with_env(at: &At, branch: &str, from: Option<&str>, create: bool) -> Result<GitWorktreeAdded, String> {
    let worktree = worktree_add(at, branch, from, create)?;
    let env = match require_root(at) {
        Ok(root) => {
            let dest = match (&root, envs::parse_env_path(&worktree.path)) {
                (At::Local(_), None) => Some(worktree.path.clone()),
                (At::Env(_), Some(Ok(folder))) => Some(folder.dir),
                _ => None,
            };
            match dest {
                Some(dest) => copy_env_files(&root, &dest),
                None => EnvCopy { env_unread: true, ..EnvCopy::default() },
            }
        }
        Err(_) => EnvCopy { env_unread: true, ..EnvCopy::default() },
    };
    Ok(GitWorktreeAdded { worktree, env })
}

/// The env files of the work tree `root` that git does not track (untracked or ignored), anywhere in
/// it: `.env`, `.env.*` and `*.env`, the names Settings > Projects > Environment variables lists
/// (`env_files::is_env_name`). `--others` without `--exclude-standard` lists ignored files too, and
/// `--directory` stops at a folder git tracks nothing in (`node_modules/`), so those are never walked.
fn untracked_env_files(root: &At) -> Result<Vec<String>, String> {
    let out = git(root).read_only().args(["ls-files", "-z", "--others", "--directory"]).run_ok("git ls-files")?;
    Ok(out
        .stdout
        .split(|b| *b == 0)
        .filter_map(|raw| std::str::from_utf8(raw).ok())
        .filter(|rel| !rel.is_empty() && !rel.ends_with('/') && clean_rel(rel).is_ok())
        .filter(|rel| crate::env_files::is_env_name(rel.rsplit('/').next().unwrap_or(rel)))
        .map(str::to_string)
        .collect())
}

/// Copy the env files git did not put into a new worktree (`dest`, in `root`'s own form: a local path or
/// a folder inside the environment) from the work tree `root`, at the same relative paths. A file already
/// there is left as it is; a link is followed only while it stays inside the project.
pub(crate) fn copy_env_files(root: &At, dest: &str) -> EnvCopy {
    match root {
        At::Local(dir) => match untracked_env_files(root) {
            Ok(names) => copy_env_local(dir, Path::new(dest), &names),
            Err(_) => EnvCopy { env_unread: true, ..EnvCopy::default() },
        },
        At::Env(e) => copy_env_remote(e, dest),
    }
}

fn copy_env_local(src_root: &Path, dest_root: &Path, names: &[String]) -> EnvCopy {
    let mut done = EnvCopy::default();
    let (Ok(src_top), Ok(dest_top)) = (fs::canonicalize(src_root), fs::canonicalize(dest_root)) else {
        done.env_not_copied = names.to_vec();
        return done;
    };
    for rel in names {
        match copy_env_one(&src_top, &dest_top, rel) {
            Ok(true) => done.env_copied.push(rel.clone()),
            Ok(false) => {}
            Err(()) => done.env_not_copied.push(rel.clone()),
        }
    }
    done
}

/// One file: Ok(false) when the worktree has it already. Errors carry nothing: the name says enough,
/// and nothing about the file's contents may reach a message.
fn copy_env_one(src_top: &Path, dest_top: &Path, rel: &str) -> Result<bool, ()> {
    let real = fs::canonicalize(src_top.join(rel)).map_err(drop)?;
    if !real.starts_with(src_top) || !real.is_file() {
        return Err(());
    }
    let dest = dest_top.join(rel);
    if fs::symlink_metadata(&dest).is_ok() {
        return Ok(false);
    }
    let (Some(parent), Some(leaf)) = (dest.parent(), dest.file_name()) else { return Err(()) };
    // The folders on the way must stay inside the worktree (a link checked out there could lead out).
    let mut existing = parent;
    while fs::symlink_metadata(existing).is_err() {
        existing = existing.parent().ok_or(())?;
    }
    if !fs::canonicalize(existing).map_err(drop)?.starts_with(dest_top) {
        return Err(());
    }
    fs::create_dir_all(parent).map_err(drop)?;
    let parent = fs::canonicalize(parent).map_err(drop)?;
    if !parent.starts_with(dest_top) {
        return Err(());
    }
    let target = parent.join(leaf);
    let mut from = fs::File::open(&real).map_err(drop)?;
    // `create_new`: never replaces a file, even one written since the check above.
    let mut to = fs::OpenOptions::new().write(true).create_new(true).open(&target).map_err(drop)?;
    let copied = std::io::copy(&mut from, &mut to).and_then(|_| to.sync_all());
    drop(to);
    if copied.is_err() {
        let _ = fs::remove_file(&target);
        return Err(());
    }
    // Secrets are often readable by their owner only: keep that.
    if let Ok(meta) = from.metadata() {
        let _ = fs::set_permissions(&target, meta.permissions());
    }
    Ok(true)
}

/// The same inside an environment, in one call: list, pick by name ([`untracked_env_files`]'s rule,
/// templates left out) and copy, printing `c<name>` (copied) or `n<name>` (not copied), each ended by NUL.
/// `$1` is the new worktree's folder; it runs in the work tree it was made from.
const ENV_COPY_SCRIPT: &str = r#"dtop=$(cd -- "$1" 2>/dev/null && pwd -P) || exit 3
top=$(pwd -P) || exit 3
git ls-files -z --others --directory | xargs -0 sh -c '
top=$1; dtop=$2; shift 2
for rel do
  case $rel in */|/*|../*|*/../*) continue;; esac
  b=${rel##*/}
  case $b in .env|.env.*|*.env) ;; *) continue;; esac
  case $(printf "%s" "$b" | tr "[:upper:]" "[:lower:]") in .env.example|.env.sample|.env.template|example.env|sample.env|template.env) continue;; esac
  d=$dtop/$rel
  if [ -e "$d" ] || [ -L "$d" ]; then continue; fi
  s=$(readlink -f -- "$top/$rel" 2>/dev/null) || s=
  p=${d%/*}
  q=$p
  while [ ! -e "$q" ] && [ ! -L "$q" ]; do q=${q%/*}; done
  qq=$(cd -- "$q" 2>/dev/null && pwd -P) || qq=
  ok=
  case $s in "$top"/*)
    case $qq/ in "$dtop"/*)
      if [ -f "$s" ] && mkdir -p -- "$p" 2>/dev/null; then
        pp=$(cd -- "$p" 2>/dev/null && pwd -P) || pp=
        case $pp/ in "$dtop"/*) cp -p -- "$s" "$d" 2>/dev/null && ok=1;; esac
      fi;;
    esac;;
  esac
  if [ -n "$ok" ]; then printf "c%s\000" "$rel"; else printf "n%s\000" "$rel"; fi
done
' sh "$top" "$dtop"
"#;

fn copy_env_remote(e: &EnvAt, dest: &str) -> EnvCopy {
    let Ok(out) = e.sh(ENV_COPY_SCRIPT, &[dest]) else {
        return EnvCopy { env_unread: true, ..EnvCopy::default() };
    };
    let mut done = parse_env_copy(&out.stdout);
    // Nothing printed and a failure: the folders could not be entered or git listed nothing.
    if !out.ok() && done.env_copied.is_empty() && done.env_not_copied.is_empty() {
        done.env_unread = true;
    }
    done
}

/// The script's answer: `c<name>` / `n<name>` records, each ended by NUL.
fn parse_env_copy(stdout: &[u8]) -> EnvCopy {
    let mut done = EnvCopy::default();
    for rec in stdout.split(|b| *b == 0).filter(|r| r.len() > 1) {
        let name = lossy(&rec[1..]);
        match rec[0] {
            b'c' => done.env_copied.push(name),
            b'n' => done.env_not_copied.push(name),
            _ => {}
        }
    }
    done
}

/// Remove the linked worktree whose folder is `worktree` (same form as [`worktrees`] gives);
/// its branch is kept. Refuses the main one, and one with uncommitted or untracked
/// changes unless `force`. A worktree whose folder is already gone is only pruned.
pub(crate) fn worktree_remove(at: &At, worktree: &str, force: bool) -> Result<(), String> {
    worktree_remove_inner(at, worktree, force, false)
}

/// A separate confirmation for the leftovers of a previously verified local worktree.
pub(crate) fn worktree_cleanup_only(at: &At, worktree: &str) -> Result<(), String> {
    worktree_remove_inner(at, worktree, false, true)
}

fn worktree_remove_inner(at: &At, worktree: &str, force: bool, cleanup_only: bool) -> Result<(), String> {
    let root = require_root(at)?;
    let dir = match (&root, envs::parse_env_path(worktree)) {
        (At::Local(_), None) => worktree.trim().to_string(),
        (At::Env(e), Some(Ok(folder))) if folder.host_id == e.host.id && folder.instance == e.instance => folder.dir,
        (_, Some(Err(e))) => return Err(e),
        _ => return Err(format!("{worktree} is not a worktree of this repository")),
    };
    if dir.is_empty() {
        return Err("No worktree folder given".into());
    }
    let key = folder_key(&root, &dir);
    let list = worktree_list(&root)?;
    let main_entry = list.first().ok_or("Git returned no worktrees")?;
    let root_key = folder_key(&root, &main_entry.path);
    if let At::Local(_) = &root {
        if let Some(result) = worktree_cleanup::retry(&root_key, &key, force || cleanup_only) {
            result?;
            let main = root.moved(list[0].path.clone());
            if list.iter().skip(1).any(|w| w.locked && folder_key(&root, &w.path) == key) {
                git(&main).args(["worktree", "unlock", "--"]).arg(&dir).run_ok("git worktree unlock")?;
            }
            return git(&main).args(["worktree", "prune"]).run_ok("git worktree prune").map(|_| ());
        }
    }
    // An old notification must never force-remove a new worktree at the same path.
    if cleanup_only {
        return Err("No pending cleanup for this worktree. Check the folder before removing it".into());
    }
    let (index, entry) = list
        .iter()
        .enumerate()
        .find(|(_, w)| folder_key(&root, &w.path) == key)
        .ok_or_else(|| format!("{worktree} is not a worktree of this repository"))?;
    if index == 0 {
        return Err("The main worktree can't be removed; it is the repository itself".into());
    }
    // Run from the main working tree: never from inside the folder being removed.
    let main = root.moved(list[0].path.clone());
    let prune = || git(&main).args(["worktree", "prune"]).run_ok("git worktree prune").map(|_| ());
    if entry.prunable {
        return prune();
    }
    let name = entry.branch.clone().unwrap_or_else(|| "This worktree".into());
    let place = root.moved(entry.path.clone());
    if !force {
        // Its folder may be gone without git knowing yet (older git, or a lock): let git say.
        if let Ok(status) = git(&place).read_only().args(["status", "--porcelain", "-z"]).run() {
            if status.ok() && !status.stdout.is_empty() {
                return Err(format!("{name} has uncommitted changes; commit or discard them first"));
            }
        }
    }
    // Claude Code locks the worktrees it makes itself (`.claude/worktrees/<name>`). Removing one
    // was the user's choice: unlock it first; the check for uncommitted changes above still held.
    if entry.locked {
        git(&main).args(["worktree", "unlock", "--"]).arg(&entry.path).run_ok("git worktree unlock")?;
    }
    // Git for Windows can unregister a tree halfway through deleting a deeply nested
    // ignored directory (e.g. node_modules). Enable long paths for this command only.
    let mut cmd = git(&main);
    if cfg!(windows) && matches!(main, At::Local(_)) {
        cmd = cmd.args(["-c", "core.longpaths=true"]);
    }
    cmd = cmd.args(["worktree", "remove"]);
    if force {
        cmd = cmd.arg("--force");
    }
    let receipt = match &root {
        At::Local(_) => worktree_cleanup::Receipt::capture(Path::new(&list[0].path), Path::new(&entry.path)),
        At::Env(_) => None,
    };
    let out = cmd.arg("--").arg(&entry.path).run()?;
    if !out.ok() {
        if entry.locked {
            // Left in place: lock it again, as it was.
            let _ = git(&main).args(["worktree", "lock", "--"]).arg(&entry.path).run();
        }
        let detail = out.error("git worktree remove");
        if detail.contains("contains modified or untracked files") {
            return Err(format!("{name} has uncommitted changes; commit or discard them first"));
        }
        if detail.contains("locked working tree") {
            return Err(format!("{name} is locked (`git worktree lock`); unlock it first with `git worktree unlock`"));
        }
        if detail.contains("failed to delete") {
            if let Some(receipt) = receipt {
                worktree_cleanup::remember(&root_key, &key, receipt);
                if let Some(result) = worktree_cleanup::retry(&root_key, &key, force) {
                    result?;
                    // A failed Git removal may have kept its registration, which we relocked above.
                    if entry.locked {
                        let _ = git(&main).args(["worktree", "unlock", "--"]).arg(&entry.path).run();
                    }
                    return prune();
                }
            }
            return Err(format!("Git could not finish removing {worktree}. Close terminals, editors and running programs using that folder, then retry. Some files may already have been removed. {detail}"));
        }
        return Err(detail);
    }
    prune()
}

/// How far a folder's branch is ahead of another branch.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitAhead {
    /// The branch compared with.
    pub base: String,
    /// Commits on HEAD that `base` doesn't have.
    pub ahead: u32,
}

/// What a linked worktree compares with: the main working tree's HEAD (git ≥ 2.23).
const MAIN_HEAD: &str = "main-worktree/HEAD";

/// Commits on HEAD that `base` doesn't have. Without `base`, the branch checked out in the
/// repository's main working tree (what a linked worktree is merged into); both reads go in
/// one call.
pub(crate) fn ahead_of(at: &At, base: Option<&str>) -> Result<GitAhead, String> {
    let root = require_root(at)?;
    let count = |base: &str| git(&root).read_only().args(["rev-list", "--count"]).arg(format!("{base}..HEAD")).arg("--");
    let parse = |out: &Output| -> Result<u32, String> {
        if !out.ok() {
            return Err(out.error("git rev-list"));
        }
        out.line().trim().parse().map_err(|_| format!("git gave no count: {}", out.line()))
    };
    if let Some(base) = base.map(str::trim).filter(|b| !b.is_empty()) {
        let base = safe_ref(base)?;
        return Ok(GitAhead { base: base.to_string(), ahead: parse(&count(base).run()?)? });
    }
    let name = git(&root).read_only().args(["symbolic-ref", "-q", "--short", MAIN_HEAD]);
    let [name, ahead]: [Output; 2] = run_all(vec![name, count(MAIN_HEAD)])?.try_into().map_err(|_| "git gave no answer")?;
    let base = name.line();
    if !name.ok() || base.is_empty() {
        return Err("The project's main folder is not on a branch (its HEAD is detached).".into());
    }
    Ok(GitAhead { base, ahead: parse(&ahead)? })
}

/// One working tree the Worktrees popup asks about: its folder (as [`worktrees`] gives it), the
/// branch it has checked out, and the branch it was made from (Mango keeps that; None: the branch
/// checked out in the main working tree).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeAsk {
    pub path: String,
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default)]
    pub base: Option<String>,
}

/// How one working tree stands: what it holds that is not committed, and how far apart it and its
/// base are. Unknown parts are None (a base that is gone, a folder that could not be read).
#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitWorktreeState {
    /// The folder, as asked.
    pub path: String,
    /// Its folder is gone (`git worktree prune` would forget it).
    pub gone: bool,
    /// Files with uncommitted changes, untracked ones included (a new folder counts once).
    pub changed: Option<u32>,
    /// Of those, files with unresolved conflicts.
    pub conflicts: u32,
    /// The branch compared with. None for the main working tree.
    pub base: Option<String>,
    /// Commits here that the base does not have.
    pub ahead: Option<u32>,
    /// Commits on the base that are not here.
    pub behind: Option<u32>,
    /// Everything committed here is in the base already. Either the base has every one of its commits
    /// (a branch never committed to, only made or brought up to date with its base, is not merged, only
    /// new: its reflog says which), or
    /// it is ahead but merging it into the base would change nothing (a squash or rebase merge, even
    /// when the base has moved on since). The second needs git 2.38; older git only knows the first.
    pub merged: bool,
}

/// What a linked worktree is compared with when no base is known: the main working tree's branch.
const MAIN_BRANCH: &str = "main-worktree/HEAD";

/// Porcelain status codes of a file with unresolved conflicts.
const CONFLICT_CODES: [&str; 7] = ["DD", "AU", "UD", "UA", "DU", "AA", "UU"];

/// The state of each asked-for working tree of the repository `at` is in, in the order asked. Every
/// read goes in one call ([`run_all`]): in an environment that is one round trip, with the worktree
/// list read in the same call and answers about a folder that is not one of its worktrees dropped.
/// On this computer the list is read first and only its folders are looked at.
pub(crate) fn worktree_states(at: &At, asks: &[WorktreeAsk]) -> Result<Vec<GitWorktreeState>, String> {
    const MOST: usize = 200;
    if asks.len() > MOST {
        return Err(format!("At most {MOST} worktrees can be read at once"));
    }
    let root = require_root(at)?;
    let local = matches!(root, At::Local(_));
    let mut out: Vec<GitWorktreeState> = asks.iter().map(|a| GitWorktreeState { path: a.path.clone(), ..Default::default() }).collect();
    let listed = if local { Some(worktree_list(&root)?) } else { None };

    /// The reads for one asked-for folder: indexes into the batch.
    struct Plan {
        ask: usize,
        dir: String,
        named_base: Option<String>,
        status: usize,
        counts: usize,
        moved: usize,
        /// `merge-tree` of the base and HEAD, and the base's own tree: equal trees mean nothing to merge.
        merged_tree: usize,
        base_tree: usize,
    }
    let mut cmds: Vec<Git<'_>> = Vec::new();
    // Remote: the list rides along (the line form: `-z` needs git 2.36, and a batch can't fall back).
    if !local {
        cmds.push(git(&root).read_only().args(["worktree", "list", "--porcelain"]));
    }
    let default_base = cmds.len();
    cmds.push(git(&root).read_only().args(["symbolic-ref", "-q", "--short", MAIN_BRANCH]));
    let mut plans = Vec::new();
    for (i, ask) in asks.iter().enumerate() {
        let dir = match (&root, envs::parse_env_path(&ask.path)) {
            (At::Local(_), None) => ask.path.trim().to_string(),
            (At::Env(e), Some(Ok(folder))) if folder.host_id == e.host.id && folder.instance == e.instance => folder.dir,
            _ => continue,
        };
        if dir.is_empty() {
            continue;
        }
        if let Some(list) = &listed {
            let key = folder_key(&root, &dir);
            let Some(entry) = list.iter().find(|w| !w.bare && folder_key(&root, &w.path) == key) else { continue };
            if entry.prunable || !Path::new(&entry.path).is_dir() {
                out[i].gone = true;
                continue;
            }
        }
        // A name git would not take is never passed on: that folder is left unknown.
        let named_base = match ask.base.as_deref().map(str::trim).filter(|b| !b.is_empty()) {
            Some(b) => match safe_ref(b) {
                Ok(b) => Some(b.to_string()),
                Err(_) => continue,
            },
            None => None,
        };
        let tip = match ask.branch.as_deref().map(str::trim).filter(|b| !b.is_empty()) {
            Some(b) => match safe_ref(b) {
                Ok(b) => format!("refs/heads/{b}"),
                Err(_) => continue,
            },
            None => "HEAD".to_string(),
        };
        let status = cmds.len();
        cmds.push(git(&root).read_only().arg("-C").arg(&dir).args(["status", "--porcelain", "--untracked-files=normal"]).cap(4 << 20));
        let counts = cmds.len();
        cmds.push(
            git(&root)
                .read_only()
                .arg("-C")
                .arg(&dir)
                .args(["rev-list", "--left-right", "--count"])
                .arg(format!("{}...HEAD", named_base.as_deref().unwrap_or(MAIN_BRANCH)))
                .arg("--"),
        );
        let moved = cmds.len();
        // The branch's reflog subjects: what made each of its moves (`commit: …`, `merge main: Fast-forward`).
        cmds.push(git(&root).read_only().arg("-C").arg(&dir).args(["log", "-g", "-n", "400", "--format=%gs"]).arg(tip).arg("--"));
        let base_ref = named_base.as_deref().unwrap_or(MAIN_BRANCH).to_string();
        // What merging HEAD into the base would give (git 2.38+; older git fails and nothing is called
        // merged this way). It only writes the result's objects into the object store, as any git
        // read may write loose objects: no ref, index or working tree changes, and no index lock, so
        // it fits a read (`read_only`).
        let merged_tree = cmds.len();
        cmds.push(git(&root).read_only().arg("-C").arg(&dir).args(["merge-tree", "--write-tree", "--no-messages"]).arg(&base_ref).arg("HEAD"));
        let base_tree = cmds.len();
        cmds.push(git(&root).read_only().arg("-C").arg(&dir).args(["rev-parse", "--verify", "--quiet"]).arg(format!("{base_ref}^{{tree}}")));
        plans.push(Plan { ask: i, dir, named_base, status, counts, moved, merged_tree, base_tree });
    }
    if plans.is_empty() {
        return Ok(out);
    }
    let outs = run_all(cmds)?;
    let list = match listed {
        Some(list) => list,
        None => {
            let read = &outs[0];
            if !read.ok() {
                return Err(read.error("git worktree list"));
            }
            parse_worktrees(&read.text(), '\n')
        }
    };
    let main_branch = Some(outs[default_base].line()).filter(|b| outs[default_base].ok() && !b.is_empty());
    for plan in plans {
        let key = folder_key(&root, &plan.dir);
        let Some((index, entry)) = list.iter().enumerate().find(|(_, w)| !w.bare && folder_key(&root, &w.path) == key) else { continue };
        let state = &mut out[plan.ask];
        if entry.prunable {
            state.gone = true;
            continue;
        }
        let status = &outs[plan.status];
        if !status.ok() {
            // The folder went without git knowing yet (it says it can't change into it).
            state.gone = lossy(&status.stderr).contains("cannot change to");
            continue;
        }
        let text = status.text();
        let lines: Vec<&str> = text.lines().filter(|l| !l.is_empty()).collect();
        state.changed = Some(lines.len() as u32);
        state.conflicts = lines.iter().filter(|l| l.get(..2).is_some_and(|code| CONFLICT_CODES.contains(&code))).count() as u32;
        if index == 0 {
            // The main working tree is what the others are compared with.
            continue;
        }
        state.base = plan.named_base.clone().or_else(|| main_branch.clone());
        let counts = &outs[plan.counts];
        if counts.ok() {
            let line = counts.line();
            let mut n = line.split_whitespace().map(|n| n.parse::<u32>().ok());
            if let (Some(Some(behind)), Some(Some(ahead))) = (n.next(), n.next()) {
                state.behind = Some(behind);
                state.ahead = Some(ahead);
            }
        }
        let moved = &outs[plan.moved];
        let has_moved = moved.ok() && moved.text().lines().any(made_own_commit);
        // Ahead, but its changes are all in the base already (a squash merge): merging changes nothing.
        let (merged_tree, base_tree) = (&outs[plan.merged_tree], &outs[plan.base_tree]);
        let first = |o: &Output| o.text().lines().next().unwrap_or("").trim().to_string();
        let nothing_to_merge = merged_tree.ok() && base_tree.ok() && !first(base_tree).is_empty() && first(merged_tree) == first(base_tree);
        state.merged = state.base.is_some()
            && match state.ahead {
                Some(0) => has_moved,
                Some(_) => nothing_to_merge,
                None => false,
            };
    }
    Ok(out)
}

/// Whether a reflog subject is a move that made a commit of the branch's own (`commit: …`,
/// `commit (amend): …`, `cherry-pick: …`, `revert: …`, `am: …`). Being made, a fast-forward to its
/// base, a rebase and a reset are not: a branch that only followed its base has nothing to be merged,
/// and calling it merged would have its worktree offered for removal, or removed, right after an update.
/// Anything unknown counts as no work, which only keeps a worktree.
fn made_own_commit(subject: &str) -> bool {
    let s = subject.trim_start();
    ["commit", "cherry-pick", "revert", "am"]
        .iter()
        .any(|action| s.strip_prefix(action).is_some_and(|rest| rest.starts_with(':') || rest.starts_with(" (")))
}

/// What a pull request from the current branch into `base` is about.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct PrDetails {
    pub branch: String,
    /// Title and body the way `gh pr create --fill` makes them (empty without `with_text`).
    pub title: String,
    pub body: String,
}

/// The current branch and, with `with_text`, a title and body from its commits since `base`:
/// one commit gives its subject and message, several give the branch name and a list.
pub(crate) fn pr_details(at: &At, base: &str, with_text: bool) -> Result<PrDetails, String> {
    let root = require_root(at)?;
    let base = safe_ref(base)?;
    let mut cmds = vec![git(&root).read_only().args(["symbolic-ref", "-q", "--short", "HEAD"])];
    if with_text {
        cmds.push(
            git(&root)
                .read_only()
                .args(["log", "--no-merges", "--no-color", "--reverse", "--format=%s%x1f%b%x1e"])
                .arg(format!("{base}..HEAD"))
                .arg("--"),
        );
    }
    let outs = run_all(cmds)?;
    let branch = outs[0].line();
    if !outs[0].ok() || branch.is_empty() {
        return Err("HEAD is detached, so there is no branch to open a pull request from. Switch to a branch first.".into());
    }
    if !with_text {
        return Ok(PrDetails { branch, title: String::new(), body: String::new() });
    }
    let log = &outs[1];
    if !log.ok() {
        return Err(log.error("git log"));
    }
    let (title, body) = pr_text(&branch, &log.text()).ok_or_else(|| format!("{branch} has no commits that {base} doesn't have, so there is nothing to open a pull request for."))?;
    Ok(PrDetails { branch, title, body })
}

/// [`pr_details`]'s title and body from `log` (`subject \x1f body \x1e`, oldest first); `None` without commits.
fn pr_text(branch: &str, log: &str) -> Option<(String, String)> {
    let commits: Vec<(&str, &str)> = log
        .split('\x1e')
        .map(|c| c.trim_start_matches(['\n', '\r']))
        .filter(|c| !c.trim().is_empty())
        .map(|c| c.split_once('\x1f').map_or((c.trim(), ""), |(s, b)| (s.trim(), b.trim())))
        .collect();
    match commits.as_slice() {
        [] => None,
        [(subject, body)] => Some((subject.to_string(), body.to_string())),
        many => {
            let words = branch.rsplit('/').next().unwrap_or(branch).replace(['-', '_'], " ");
            let mut chars = words.trim().chars();
            let title = chars.next().map(|c| c.to_uppercase().chain(chars).collect()).unwrap_or_else(|| branch.to_string());
            let body = many.iter().map(|(s, _)| format!("- {s}")).collect::<Vec<_>>().join("\n");
            Some((title, body))
        }
    }
}

pub(crate) fn init(at: &At) -> Result<(), String> {
    at.check()?;
    if locate(at)?.is_some() {
        return Ok(());
    }
    let dir = at;
    let configured = git(dir)
        .read_only()
        .args(["config", "--get", "init.defaultBranch"])
        .run()?;
    let mut cmd = git(dir);
    if !configured.ok() || configured.line().is_empty() {
        // Git's built-in default is still "master"; follow the hosts instead.
        cmd = cmd.args(["-c", "init.defaultBranch=main"]);
    }
    cmd.args(["init", "-q"]).run_ok("git init")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn a_large_input_goes_in_pieces_and_can_be_stopped() {
        let sh = |script: &str| {
            let mut cmd = Command::new("sh");
            cmd.args(["-c", script]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
            cmd
        };
        let limit = Duration::from_secs(20);
        let size = 5_000_000;
        let whole = |script: &str| send_to(sh(script), &mut std::io::repeat(7).take(size), limit, &mut |_| Ok(())).unwrap();
        assert_eq!(whole("wc -c").text().trim(), size.to_string());
        assert_eq!(whole("echo exists; exit 3").code, Some(3), "one that does not read says why");
        // Takes nothing, so the pipe is full: it can be stopped all the same.
        let since = Instant::now();
        let mut asked = 0;
        let stopped = send_to(sh("exec sleep 20"), &mut std::io::repeat(7), limit, &mut |_| {
            asked += 1;
            if asked > 5 { Err("Cancelled.".into()) } else { Ok(()) }
        });
        assert_eq!((stopped.err(), since.elapsed() < Duration::from_secs(10)), (Some("Cancelled.".into()), true));
    }

    #[test]
    fn attaching_a_new_github_repository_runs_init_remote_and_push_in_order() {
        let at = At::local("/tmp/p");
        let words = |cmds: Vec<Git<'_>>| cmds.iter().map(|c| c.args[5..].join(" ")).collect::<Vec<_>>();
        assert_eq!(
            words(attach_cmds(&at, true, "https://github.com/you/p.git", true)),
            ["init --initial-branch=main", "remote add origin https://github.com/you/p.git", "push -u origin HEAD"]
        );
        assert_eq!(words(attach_cmds(&at, false, "https://github.com/you/p.git", false)), ["remote add origin https://github.com/you/p.git"]);
    }

    #[test]
    fn missing_tools_ask_for_the_login_shell() {
        let out = |code: i32, err: &str| Output { code: Some(code), stdout: Vec::new(), stderr: err.into(), truncated: false };
        assert!(profile_needed(&out(127, "")));
        assert!(profile_needed(&out(127, "env: 'git': No such file or directory")));
        assert!(profile_needed(&out(128, "git-lfs filter-process: git-lfs: command not found\nfatal: the remote end hung up")));
        assert!(profile_needed(&out(1, "sh: 1: git-lfs: not found")));
        assert!(profile_needed(&out(128, "error: cannot run mangofakefilter: No such file or directory\nerror: cannot fork to run external filter")));
        assert!(!profile_needed(&out(128, "fatal: not a git repository")));
        assert!(!profile_needed(&out(0, "")));
    }

    /// The batch script, run by a local bash, and its output read back.
    #[cfg(unix)]
    #[test]
    fn batch_script_round_trip() {
        let cmds: Vec<(Vec<&str>, usize)> = vec![
            (vec!["printf", "a\\nb"], 100),
            (vec!["sh", "-c", "printf 'MANGO-RUN 9 9 9\\n'; echo oops >&2; exit 3"], 100),
            (vec!["printf", "%s", "0123456789"], 4),
            (vec!["true"], 100),
            (vec!["printf", "\\000\\377 x"], 100),
            // Endless output: the cap stops the command itself.
            (vec!["yes"], 6),
        ];
        let mut cmd = Command::new("bash");
        cmd.args(["-c", BATCH, "mango"]);
        for (argv, cap) in &cmds {
            cmd.args([argv.len().to_string(), cap.to_string()]).args(argv);
        }
        let out = cmd.output().unwrap();
        let caps: Vec<usize> = cmds.iter().map(|c| c.1).collect();
        // Something a profile printed first is skipped.
        let mut noisy = b"welcome\n".to_vec();
        noisy.extend(&out.stdout);
        let got = parse_batch(&noisy, &caps).expect("parsed");
        assert_eq!(got.len(), 6);
        assert_eq!((got[0].code, got[0].stdout.as_slice(), got[0].truncated), (Some(0), &b"a\nb"[..], false));
        assert_eq!(got[1].code, Some(3));
        assert_eq!(got[1].stdout, b"MANGO-RUN 9 9 9\n");
        assert_eq!(got[1].stderr, b"oops\n");
        assert_eq!((got[2].stdout.as_slice(), got[2].truncated), (&b"0123"[..], true));
        assert_eq!((got[3].code, got[3].stdout.len(), got[3].stderr.len()), (Some(0), 0, 0));
        assert_eq!(got[4].stdout, b"\0\xff x");
        assert_eq!((got[5].stdout.as_slice(), got[5].truncated), (&b"y\ny\ny\n"[..], true));
        // A cut-off answer is not a result.
        assert!(parse_batch(&out.stdout[..out.stdout.len() - 1], &caps).is_none());
        assert!(parse_batch(b"", &caps).is_none());
    }

    /// Branch operations against a real repository with a real remote.
    #[test]
    fn branch_operations_on_a_real_repo() {
        let base = std::env::temp_dir().join(format!("mango-branch-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).unwrap();
        let sh = |dir: &Path, args: &[&str]| {
            let out = Command::new("git").current_dir(dir).args(args).output().expect("git runs");
            assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
        };
        let origin = base.join("origin.git");
        let work = base.join("work");
        std::fs::create_dir_all(&origin).unwrap();
        sh(&origin, &["init", "-q", "--bare", "-b", "main"]);
        sh(&base, &["clone", "-q", origin.to_str().unwrap(), "work"]);
        for (k, v) in [("user.email", "t@example.com"), ("user.name", "Test"), ("commit.gpgsign", "false")] {
            sh(&work, &["config", k, v]);
        }
        std::fs::write(work.join("a.txt"), "one\n").unwrap();
        sh(&work, &["add", "."]);
        sh(&work, &["commit", "-q", "-m", "first"]);
        sh(&work, &["push", "-q", "-u", "origin", "HEAD:main"]);
        sh(&work, &["switch", "-q", "-c", "feature/x"]);
        std::fs::write(work.join("b.txt"), "two\n").unwrap();
        sh(&work, &["add", "."]);
        sh(&work, &["commit", "-q", "-m", "feature work"]);
        sh(&work, &["push", "-q", "-u", "origin", "feature/x"]);
        sh(&work, &["switch", "-q", "main"]);
        sh(&work, &["branch", "-q", "-D", "feature/x"]);
        let path = &At::local(&work);

        // Listing: one local branch, two remote ones, no origin/HEAD.
        let list = branch_list(path).unwrap();
        assert_eq!(list.current.as_deref(), Some("main"));
        assert_eq!(list.local.len(), 1);
        assert_eq!(list.local[0].upstream.as_deref(), Some("origin/main"));
        let remote: Vec<&str> = list.remote.iter().map(|b| b.name.as_str()).collect();
        assert!(remote.contains(&"origin/feature/x") && remote.contains(&"origin/main"), "{remote:?}");
        assert_eq!(list.remotes, ["origin"]);

        // Checking out a remote branch creates the tracking local branch.
        assert_eq!(checkout_remote(path, "origin/feature/x").unwrap(), "feature/x");
        let list = branch_list(path).unwrap();
        assert_eq!(list.current.as_deref(), Some("feature/x"));
        assert_eq!(list.local.iter().find(|b| b.is_current).unwrap().upstream.as_deref(), Some("origin/feature/x"));

        // New branch from a start point, without switching.
        branch_create(path, "spike", Some("main"), false).unwrap();
        assert!(branch_create(path, "bad name", None, false).is_err());
        assert_eq!(branch_list(path).unwrap().current.as_deref(), Some("feature/x"));

        // Merge and rebase say what they did.
        checkout(path, "main", false).unwrap();
        assert_eq!(merge(path, "feature/x").unwrap(), "Merged 1 commit from feature/x into main.\n1 file changed, +1");
        assert!(work.join("b.txt").exists());
        assert_eq!(merge(path, "feature/x").unwrap(), "main already has every commit from feature/x.");

        // Push, fetch and pull say what they did.
        assert_eq!(push(path).unwrap(), "Pushed 1 commit to origin/main.");
        assert_eq!(push(path).unwrap(), "Nothing to push. origin/main already has every commit.");
        sh(&base, &["clone", "-q", origin.to_str().unwrap(), "other"]);
        let other = base.join("other");
        for (k, v) in [("user.email", "o@example.com"), ("user.name", "Other"), ("commit.gpgsign", "false")] {
            sh(&other, &["config", k, v]);
        }
        std::fs::write(other.join("a.txt"), "one\nmore\n").unwrap();
        sh(&other, &["commit", "-q", "-am", "from elsewhere"]);
        sh(&other, &["push", "-q"]);
        let behind = "main is 1 commit behind origin/main. Update to bring them in.";
        assert_eq!(fetch(path).unwrap(), format!("Fetched: 1 branch updated.\n{behind}"));
        assert_eq!(fetch(path).unwrap(), format!("Fetched. Nothing new on the remote.\n{behind}"));
        assert_eq!(pull(path).unwrap(), "Pulled 1 commit into main.\n1 file changed, +1");
        assert_eq!(pull(path).unwrap(), "main is already up to date with origin/main.");

        // A branch deleted on the remote leaves the Remote list on the next fetch.
        sh(&other, &["push", "-q", "origin", "--delete", "feature/x"]);
        assert_eq!(fetch(path).unwrap(), "Fetched: 1 branch removed.");
        assert!(!branch_list(path).unwrap().remote.iter().any(|b| b.name == "origin/feature/x"));

        checkout(path, "spike", false).unwrap();
        assert_eq!(rebase(path, "main").unwrap(), "Rebased spike onto main.\nPicked up 2 commits from main.");
        assert!(work.join("b.txt").exists());

        // Rename, then delete: an unmerged branch is refused until forced.
        branch_rename(path, "spike", "spike-2").unwrap();
        std::fs::write(work.join("c.txt"), "three\n").unwrap();
        sh(&work, &["add", "."]);
        sh(&work, &["commit", "-q", "-m", "unmerged work"]);
        checkout(path, "main", false).unwrap();
        let refused = branch_delete(path, "spike-2", false, false).unwrap_err();
        assert!(refused.contains("not fully merged"), "{refused}");
        branch_delete(path, "spike-2", true, false).unwrap();
        assert!(!branch_list(path).unwrap().local.iter().any(|b| b.name == "spike-2"));
        assert!(branch_delete(path, "-D", false, false).is_err());

        // A detached HEAD lists the branches with none current.
        sh(&work, &["switch", "-q", "--detach", "main"]);
        let list = branch_list(path).unwrap();
        assert_eq!(list.current, None);
        assert!(list.local.iter().any(|b| b.name == "main") && !list.local.iter().any(|b| b.is_current));
        assert_eq!(list.remotes, ["origin"]);
        // Pull refuses there with its own words (git refused it in the same batch).
        assert!(pull(path).unwrap_err().contains("HEAD is detached"));

        // A pull that conflicts names the files from the status read after it.
        sh(&work, &["switch", "-q", "main"]);
        sh(&work, &["config", "pull.rebase", "false"]);
        sh(&other, &["pull", "-q"]);
        std::fs::write(other.join("a.txt"), "one\ntheirs\n").unwrap();
        sh(&other, &["commit", "-q", "-am", "theirs"]);
        sh(&other, &["push", "-q"]);
        std::fs::write(work.join("a.txt"), "one\nmine\n").unwrap();
        sh(&work, &["commit", "-q", "-am", "mine"]);
        let stopped = pull(path).unwrap_err();
        assert!(stopped.starts_with("Pull stopped: merge conflicts in 1 file.\n  a.txt\n"), "{stopped}");

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn after_merge_switches_pulls_and_deletes_branch() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        s.write("a.txt", "one\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "base", false).unwrap();
        let main = status_of(&s.at()).unwrap().branch.unwrap();

        // A bare repository next door as the remote, and a second clone that moves main on.
        let remote = Scratch::new();
        git(&remote.at()).args(["init", "-q", "--bare", "-b", main.as_str()]).run_ok("init").unwrap();
        s.git(&["remote", "add", "origin", remote.path()]);
        push(&s.at()).unwrap();
        let other = Scratch::new();
        // Set this before checkout so staging c.txt cannot also record CRLF changes to a.txt.
        git(&other.at())
            .args(["clone", "-q", "-c", "core.autocrlf=false", "-b", main.as_str(), remote.path(), "."])
            .run_ok("clone").unwrap();
        for (k, v) in [("user.email", "o@example.com"), ("user.name", "Other"), ("commit.gpgsign", "false")] {
            other.git(&["config", k, v]);
        }

        // A feature branch whose commits the forge merges; the main branch moves on elsewhere.
        checkout(&s.at(), "feat/merged", true).unwrap();
        s.write("b.txt", "two\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "feature", false).unwrap();
        let head_sha = head_oid(&s.at()).unwrap();
        other.write("c.txt", "three\n");
        stage(&other.at(), &[]).unwrap();
        commit(&other.at(), "elsewhere", false).unwrap();
        push(&other.at()).unwrap();

        let out = after_merge(&s.at(), &main, Some("feat/merged"), Some(&head_sha), true).unwrap();
        assert_eq!(
            out,
            format!("Switched to {main}.\nPulled 1 commit into {main}.\n1 file changed, +1\nDeleted branch feat/merged.")
        );
        assert_eq!(status_of(&s.at()).unwrap().branch.as_deref(), Some(main.as_str()));
        assert_eq!(s.read("c.txt").as_deref(), Some("three\n"));
        assert!(!branches(&s.at()).unwrap().local.iter().any(|b| b == "feat/merged"));

        // Squash and rebase merges leave the branch unmerged in git's eyes: deleting it is safe
        // while the local branch still points at the merged commit.
        checkout(&s.at(), "feat/squashed", true).unwrap();
        s.write("d.txt", "four\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "squash work", false).unwrap();
        let squash_sha = head_oid(&s.at()).unwrap();
        let out = after_merge(&s.at(), &main, Some("feat/squashed"), Some(&squash_sha), true).unwrap();
        assert_eq!(
            out,
            format!("Switched to {main}.\n{main} is already up to date with origin/{main}.\nDeleted branch feat/squashed.")
        );
        assert!(!branches(&s.at()).unwrap().local.iter().any(|b| b == "feat/squashed"));

        // A branch that moved past the merged commit is left alone when git says it isn't merged.
        checkout(&s.at(), "feat/ahead", true).unwrap();
        s.write("e.txt", "five\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "ahead", false).unwrap();
        let ahead_sha = head_oid(&s.at()).unwrap();
        let stale = "0".repeat(40);
        let err = after_merge(&s.at(), &main, Some("feat/ahead"), Some(&stale), true).unwrap_err();
        assert!(err.contains("Couldn't delete feat/ahead") && err.contains("not fully merged"), "{err}");
        assert_eq!(status_of(&s.at()).unwrap().branch.as_deref(), Some(main.as_str()));
        assert!(branches(&s.at()).unwrap().local.iter().any(|b| b == "feat/ahead"));

        // Keeping the branch, a branch that is already gone, and a missing base all answer plainly.
        let out = after_merge(&s.at(), &main, Some("feat/ahead"), Some(&ahead_sha), false).unwrap();
        assert_eq!(out, format!("{main} is already up to date with origin/{main}."));
        assert!(branches(&s.at()).unwrap().local.iter().any(|b| b == "feat/ahead"));
        assert_eq!(
            after_merge(&s.at(), &main, Some("feat/gone"), None, true).unwrap(),
            format!("{main} is already up to date with origin/{main}.")
        );
        assert!(after_merge(&s.at(), "-x", None, None, false).unwrap_err().contains("not a valid branch name"));
        let err = after_merge(&s.at(), "nope", None, None, false).unwrap_err();
        assert!(err.starts_with("Couldn't switch to nope:"), "{err}");
    }

    #[test]
    fn sizes_and_fetch_summaries() {
        let size = parse_numstat("3\t1\tsrc/a.rs\n-\t-\timg.png\n10\t0\tdocs/{old => new}.md\n");
        assert_eq!(size, DiffSize { files: 3, added: 13, removed: 1 });
        assert_eq!(describe_size(&size), "3 files changed, +13 \u{2212}1");
        assert_eq!(describe_size(&DiffSize { files: 1, added: 0, removed: 0 }), "1 file changed");

        let refs = |pairs: &[(&str, &str)]| -> HashMap<String, String> {
            pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
        };
        let before = refs(&[("refs/remotes/origin/main", "a"), ("refs/remotes/origin/old", "b")]);
        assert_eq!(describe_fetch(&before, &before), "Fetched. Nothing new on the remote.");
        let after = refs(&[("refs/remotes/origin/main", "c"), ("refs/remotes/origin/x", "d"), ("refs/remotes/origin/y", "e")]);
        assert_eq!(describe_fetch(&before, &after), "Fetched: 1 branch updated, 2 branches new, 1 branch removed.");
    }

    #[test]
    fn parses_branch_refs() {
        let s = REF_SEP;
        let text = format!(
            "refs/heads/main{s}main{s}origin/main{s}ahead 2, behind 1{s}1700000000{s}Fix the thing\n\
             refs/heads/old{s}old{s}origin/old{s}gone{s}1600000000{s}Old work\n\
             refs/heads/solo{s}solo{s}{s}{s}1500000000{s}\n\
             refs/remotes/origin/HEAD{s}origin/HEAD{s}{s}{s}1700000000{s}x\n\
             refs/remotes/origin/feature/a b{s}origin/feature/a b{s}{s}{s}1650000000{s}Remote work\n"
        );
        let (local, remote) = parse_refs(&text, Some("main"));
        assert_eq!(local.len(), 3);
        assert!(local[0].is_current);
        assert_eq!((local[0].ahead, local[0].behind), (2, 1));
        assert_eq!(local[0].upstream.as_deref(), Some("origin/main"));
        assert_eq!(local[0].time, 1_700_000_000_000);
        assert!(local[1].upstream_gone);
        assert_eq!(local[2].upstream, None);
        assert_eq!(remote.len(), 1);
        assert_eq!(remote[0].name, "origin/feature/a b");
        assert_eq!(remote[0].remote, "origin");
    }

    #[test]
    fn rejects_unsafe_ref_names() {
        assert!(safe_ref("-D").is_err());
        assert!(safe_ref("  ").is_err());
        assert!(safe_ref("a b").is_err());
        assert!(safe_ref("a..b").is_err());
        assert_eq!(safe_ref(" feature/x ").unwrap(), "feature/x");
    }

    fn file(path: &str, index: Option<&str>, worktree: Option<&str>) -> GitFile {
        GitFile {
            path: path.into(),
            orig_path: None,
            index: index.map(str::to_string),
            worktree: worktree.map(str::to_string),
            conflicted: false,
        }
    }

    const H: &str = "1111111111111111111111111111111111111111";
    const Z: &str = "0000000000000000000000000000000000000000";

    #[test]
    fn status_branch_headers() {
        let out = format!("# branch.oid {H}\0# branch.head main\0# branch.upstream origin/main\0# branch.ab +2 -1\0");
        let s = parse_status(out.as_bytes());
        assert_eq!(s.oid.as_deref(), Some(H));
        assert_eq!(s.branch.as_deref(), Some("main"));
        assert_eq!(s.upstream.as_deref(), Some("origin/main"));
        assert_eq!((s.ahead, s.behind), (2, 1));
        assert!(s.files.is_empty());
    }

    #[test]
    fn status_no_upstream() {
        let out = format!("# branch.oid {H}\0# branch.head feat/panel\0? notes.md\0");
        let s = parse_status(out.as_bytes());
        assert_eq!(s.branch.as_deref(), Some("feat/panel"));
        assert_eq!(s.upstream, None);
        assert_eq!((s.ahead, s.behind), (0, 0));
        assert_eq!(s.files, [file("notes.md", None, Some("?"))]);
    }

    #[test]
    fn status_gone_upstream_has_no_counts() {
        // The upstream is configured but its ref was deleted: no `branch.ab` line.
        let out = format!("# branch.oid {H}\0# branch.head old\0# branch.upstream origin/old\0");
        let s = parse_status(out.as_bytes());
        assert_eq!(s.upstream.as_deref(), Some("origin/old"));
        assert_eq!((s.ahead, s.behind), (0, 0));
    }

    #[test]
    fn status_detached_and_unborn() {
        let s = parse_status(format!("# branch.oid {H}\0# branch.head (detached)\0").as_bytes());
        assert_eq!(s.branch, None);
        assert_eq!(s.oid.as_deref(), Some(H));

        let s = parse_status(b"# branch.oid (initial)\0# branch.head main\0");
        assert_eq!(s.oid, None);
        assert_eq!(s.branch.as_deref(), Some("main"));
    }

    #[test]
    fn status_ordinary_entries() {
        let out = format!(
            "1 .M N... 100644 100644 100644 {H} {H} app/stores/git.ts\0\
             1 M. N... 100644 100644 100644 {H} {H} README.md\0\
             1 MM N... 100644 100644 100644 {H} {H} src-tauri/src/lib.rs\0\
             1 A. N... 000000 100644 100644 {Z} {H} app/components/git/GitPanel.vue\0\
             1 .D N... 100644 100644 000000 {H} {H} old.txt\0\
             1 D. N... 100644 000000 000000 {H} {Z} gone.txt\0\
             1 .T N... 100644 100644 120000 {H} {H} link\0"
        );
        let s = parse_status(out.as_bytes());
        assert_eq!(
            s.files,
            [
                file("app/stores/git.ts", None, Some("M")),
                file("README.md", Some("M"), None),
                file("src-tauri/src/lib.rs", Some("M"), Some("M")),
                file("app/components/git/GitPanel.vue", Some("A"), None),
                file("old.txt", None, Some("D")),
                file("gone.txt", Some("D"), None),
                file("link", None, Some("M")),
            ]
        );
    }

    #[test]
    fn status_rename_takes_the_next_record_as_origin() {
        let out = format!(
            "2 R. N... 100644 100644 100644 {H} {H} R100 app/utils/time ago.ts\0app/utils/old time.ts\0\
             1 .M N... 100644 100644 100644 {H} {H} after.txt\0"
        );
        let s = parse_status(out.as_bytes());
        assert_eq!(s.files.len(), 2);
        assert_eq!(
            s.files[0],
            GitFile {
                path: "app/utils/time ago.ts".into(),
                orig_path: Some("app/utils/old time.ts".into()),
                index: Some("R".into()),
                worktree: None,
                conflicted: false,
            }
        );
        // The origin path was consumed, not mistaken for a record of its own.
        assert_eq!(s.files[1], file("after.txt", None, Some("M")));
    }

    #[test]
    fn status_rename_with_worktree_edit() {
        let out = format!("2 RM N... 100644 100644 100644 {H} {H} R087 b.rs\0a.rs\0");
        let s = parse_status(out.as_bytes());
        assert_eq!(s.files[0].index.as_deref(), Some("R"));
        assert_eq!(s.files[0].worktree.as_deref(), Some("M"));
        assert_eq!(s.files[0].orig_path.as_deref(), Some("a.rs"));
    }

    #[test]
    fn status_untracked_with_spaces_and_unicode() {
        let out = "? docs/release notes (draft).md\0? grüße/日本語 ファイル.txt\0! node_modules/\0";
        let s = parse_status(out.as_bytes());
        assert_eq!(
            s.files,
            [
                file("docs/release notes (draft).md", None, Some("?")),
                file("grüße/日本語 ファイル.txt", None, Some("?")),
            ]
        );
    }

    #[test]
    fn status_conflict() {
        let out = format!(
            "u UU N... 100644 100644 100644 100644 {H} {H} {H} app/pages/merge me.vue\0\
             u DU N... 100644 000000 100644 100644 {H} {Z} {H} deleted-by-us.txt\0"
        );
        let s = parse_status(out.as_bytes());
        assert_eq!(s.files.len(), 2);
        for (f, path) in s.files.iter().zip(["app/pages/merge me.vue", "deleted-by-us.txt"]) {
            assert_eq!(f.path, path);
            assert!(f.conflicted);
            assert_eq!(f.index, None);
            assert_eq!(f.worktree.as_deref(), Some("U"));
        }
    }

    #[test]
    fn status_ignores_garbage() {
        let s = parse_status(b"\0\x001 short\0x unknown\0? \0#\0# branch.ab\0");
        assert_eq!(s, ParsedStatus::default());
    }

    #[test]
    fn log_records() {
        let text = "aaaa\x1faa\x1fFix: a | b \u{1f96d}\x1fAda L.\x1f1700000000\x1e\nbbbb\x1fbb\x1f\x1fBob\x1f1700000060\x1e";
        let log = parse_log(text);
        assert_eq!(log.len(), 2);
        assert_eq!(log[0].hash, "aaaa");
        assert_eq!(log[0].short_hash, "aa");
        assert_eq!(log[0].subject, "Fix: a | b \u{1f96d}");
        assert_eq!(log[0].author, "Ada L.");
        assert_eq!(log[0].time, 1_700_000_000_000);
        assert_eq!(log[1].subject, "");
        assert!(parse_log("").is_empty());
    }

    #[test]
    fn decorations_become_refs() {
        let r = |name: &str, kind, current| GitRef { name: name.into(), kind, current };
        assert_eq!(
            parse_decorations("HEAD -> refs/heads/main, refs/remotes/origin/main, refs/remotes/origin/HEAD, tag: refs/tags/v1.0, refs/stash, refs/notes/commits, grafted"),
            [r("main", GitRefKind::Branch, true), r("origin/main", GitRefKind::Remote, false), r("v1.0", GitRefKind::Tag, false)]
        );
        assert_eq!(
            parse_decorations("HEAD, refs/heads/feat/x, refs/remotes/up/feat/x"),
            [r("HEAD", GitRefKind::Head, true), r("feat/x", GitRefKind::Branch, false), r("up/feat/x", GitRefKind::Remote, false)]
        );
        assert!(parse_decorations("").is_empty());
    }

    #[test]
    fn graph_records() {
        let text = "aaaa\x1faa\x1fpp1 pp2\x1fAda\x1fada@x.org\x1f1700000000\x1fHEAD -> refs/heads/main\x1fMerge a | b\x1e\n\
bbbb\x1fbb\x1f\x1fBob\x1fbob@x.org\x1f1700000060\x1f\x1fsub\x1fwith a stray separator\x1e";
        let g = parse_graph(text);
        assert_eq!(g.len(), 2);
        assert_eq!((g[0].hash.as_str(), g[0].short_hash.as_str()), ("aaaa", "aa"));
        assert_eq!(g[0].parents, ["pp1", "pp2"]);
        assert_eq!((g[0].author.as_str(), g[0].author_email.as_str(), g[0].time), ("Ada", "ada@x.org", 1_700_000_000_000));
        assert_eq!(g[0].subject, "Merge a | b");
        assert_eq!(g[0].refs.len(), 1);
        assert!(g[1].parents.is_empty() && g[1].refs.is_empty());
        assert_eq!(g[1].subject, "sub\x1fwith a stray separator");
        assert!(parse_graph("").is_empty());
        assert!(parse_graph("short\x1frecord\x1e").is_empty());
    }

    #[test]
    fn commit_meta_and_files() {
        let meta = "cccc\x1fcc\x1fp1\x1fAda\x1fada@x.org\x1f1700000000\x1fCy\x1f1700000100\x1ftag: refs/tags/v2\x1fSubject\x1f\nBody line\n\nmore\n\n";
        let d = parse_commit_meta(meta).unwrap();
        assert_eq!((d.subject.as_str(), d.body.as_str()), ("Subject", "Body line\n\nmore"));
        assert_eq!((d.committer.as_str(), d.time, d.commit_time), ("Cy", 1_700_000_000_000, 1_700_000_100_000));
        assert_eq!(d.parents, ["p1"]);
        assert_eq!(d.refs[0].kind, GitRefKind::Tag);
        assert!(parse_commit_meta("").is_none());

        let names = b"M\0src/a b.rs\0R087\0old/x.txt\0new/x.txt\0A\0img.png\0D\0gone.txt\0C100\0c1\0c2\0";
        let counts = b"3\t1\tsrc/a b.rs\x002\t2\t\0old/x.txt\0new/x.txt\0-\t-\timg.png\x000\t4\tgone.txt\x000\t0\t\0c1\0c2\0";
        let files = parse_commit_files(names, counts);
        let f = |path: &str, old: Option<&str>, status: &str, add: Option<u64>, del: Option<u64>| GitCommitFile {
            path: path.into(), old_path: old.map(str::to_string), status: status.into(), additions: add, deletions: del,
        };
        assert_eq!(files, [
            f("src/a b.rs", None, "M", Some(3), Some(1)),
            f("new/x.txt", Some("old/x.txt"), "R", Some(2), Some(2)),
            f("img.png", None, "A", None, None),
            f("gone.txt", None, "D", Some(0), Some(4)),
            f("c2", Some("c1"), "C", Some(0), Some(0)),
        ]);
        assert!(parse_commit_files(b"", b"").is_empty());
    }

    #[test]
    fn commit_hashes() {
        assert!(safe_hash("abcd").is_ok());
        assert_eq!(safe_hash(" 0123456789ABCDEFabcdef0123456789abcdef01 ").unwrap(), "0123456789ABCDEFabcdef0123456789abcdef01");
        for bad in ["", "abc", "xyz1", "-abcd", "abcd^", "HEAD", &"a".repeat(65)] {
            assert!(safe_hash(bad).is_err(), "{bad}");
        }
        // Hashes are refs from the UI too.
        assert!(safe_ref("0123456789abcdef0123456789abcdef01234567").is_ok());
    }

    #[test]
    fn rename_lookup() {
        let out = b"R100\0a.txt\0b.txt\0R090\0old name.rs\0new name.rs\0";
        assert_eq!(rename_source(out, "new name.rs").as_deref(), Some("old name.rs"));
        assert_eq!(rename_source(out, "b.txt").as_deref(), Some("a.txt"));
        assert_eq!(rename_source(out, "a.txt"), None);
        assert_eq!(rename_source(b"", "a.txt"), None);
    }

    #[test]
    fn truncated_diff_ends_on_a_line_with_the_marker() {
        let text = finish_diff(b"@@ -1 +1 @@\n-a\n+b\n+half a li".to_vec(), true);
        assert_eq!(text, format!("@@ -1 +1 @@\n-a\n+b\n{DIFF_TRUNCATED}\n"));
        assert_eq!(finish_diff(b"+b\n".to_vec(), false), "+b\n");
    }

    #[test]
    fn relative_paths_only() {
        assert!(clean_rel("app/pages/[id].vue").is_ok());
        assert!(clean_rel("a b/c.txt").is_ok());
        for bad in ["", "/etc/passwd", "../outside", "a/../../b", "\\\\server\\share"] {
            assert!(clean_rel(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn remote_folders_run_git_as_the_agent() {
        let host = EnvHost {
            id: "h".into(), name: "Lab".into(), ssh: "me@lab".into(), port: None, identity_file: None,
            incus_remote: None, tailscale: None, public_address: None, known_hosts: None, direct: None, machine: None,
        };
        let at = At::Env(Box::new(EnvAt { host, instance: "dev".into(), dir: "/home/agent/work/my shop".into() }));
        let root = at.moved("/home/agent/work".into());
        assert_eq!(root.shown(), "/home/agent/work in dev");
        assert!(root.check().is_ok(), "no local disk check for a remote folder");
        let At::Env(e) = &root else { unreachable!() };
        let cmd = git(&root).read_only().args(["add", "-A", "--", "pages/[id].vue", "it's.txt"]);
        let env: Vec<(String, String)> = cmd.env.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        let mut argv = vec!["git".to_string()];
        argv.extend(cmd.args.iter().cloned());
        let line = ssh::line(&e.remote(cmd.login, &env, &argv).unwrap());
        assert!(line.starts_with("incus exec dev -T -- runuser -u agent -- env HOME=/home/agent"), "{line}");
        // A read skips the login shell; anything else keeps it (hooks, credential helpers).
        assert!(!cmd.login && line.contains(" bash -c ") && !line.contains(" -lc "), "{line}");
        assert!(git(&root).args(["commit"]).login);
        for part in ["GIT_TERMINAL_PROMPT=0", "GIT_LITERAL_PATHSPECS=1", "GIT_OPTIONAL_LOCKS=0", "mango /home/agent/work git --no-pager"] {
            assert!(line.contains(part), "{part}: {line}");
        }
        assert!(line.ends_with(r"add -A -- 'pages/[id].vue' 'it'\''s.txt'"), "{line}");
        // Roots are remembered per remote folder only.
        assert_eq!(At::local("/x").env_key(), None);
        remember_root(&at, Some("/home/agent/work"));
        assert_eq!(require_root(&at).unwrap().shown(), "/home/agent/work in dev");
        remember_root(&at, None);
    }

    #[test]
    fn path_chunks() {
        let paths: Vec<String> = (0..450).map(|i| format!("f{i}")).collect();
        let parts = chunks(&paths);
        assert_eq!(parts.iter().map(|c| c.len()).collect::<Vec<_>>(), [200, 200, 50]);
        let long = vec!["x".repeat(5000), "y".repeat(5000), "z".into()];
        assert_eq!(chunks(&long).len(), 2);
        assert!(chunks(&[]).is_empty());
    }

    #[test]
    fn output_keeps_the_last_progress_state() {
        assert_eq!(
            tidy_output("Counting:  10%\rCounting: 100%, done.\n\nTo origin\n   a..b  main -> main\n"),
            "Counting: 100%, done.\nTo origin\n   a..b  main -> main"
        );
    }

    #[test]
    fn parses_worktree_lists() {
        let z = "worktree /r/app\0HEAD 1234567890abcdef1234567890abcdef12345678\0branch refs/heads/main\0\0\
worktree /r/app.worktrees/feat-x\0HEAD 0000000000000000000000000000000000000000\0branch refs/heads/feat/x\0locked\0\0\
worktree /r/app.worktrees/d y\0HEAD abcdef1abcdef1abcdef1abcdef1abcdef1abcde\0detached\0locked because\0prunable gitdir file points to non-existent location\0\0";
        let list = parse_worktrees(z, '\0');
        assert_eq!(list.len(), 3);
        assert_eq!(list[0], RawWorktree {
            path: "/r/app".into(),
            head: Some("1234567890abcdef1234567890abcdef12345678".into()),
            branch: Some("main".into()),
            ..Default::default()
        });
        assert_eq!((list[1].head.as_deref(), list[1].branch.as_deref(), list[1].locked), (None, Some("feat/x"), true));
        assert_eq!((list[2].path.as_str(), list[2].branch.as_deref(), list[2].locked, list[2].prunable), ("/r/app.worktrees/d y", None, true, true));

        // Older git: lines, and a bare main entry.
        let lines = "worktree /r/app.git\r\nbare\r\n\r\nworktree /r/w\r\nHEAD 1234567890abcdef1234567890abcdef12345678\r\nbranch refs/heads/w\r\n";
        let list = parse_worktrees(lines, '\n');
        assert_eq!(list.len(), 2);
        assert!(list[0].bare && !list[1].bare);
        assert_eq!(list[1].branch.as_deref(), Some("w"));
        assert!(parse_worktrees("", '\0').is_empty());
    }

    #[test]
    fn worktree_folders_and_main_roots() {
        assert_eq!(worktree_folder("/home/me/shop", "feat/new-ui").unwrap(), "/home/me/shop.worktrees/feat-new-ui");
        assert_eq!(worktree_folder("/home/me/shop/", "fix").unwrap(), "/home/me/shop.worktrees/fix");
        assert_eq!(worktree_folder("C:/Users/me/shop", "a/b/c").unwrap(), "C:/Users/me/shop.worktrees/a-b-c");
        assert_eq!(worktree_folder(r"C:\Users\me\shop", "x").unwrap(), "C:/Users/me/shop.worktrees/x");
        assert_eq!(worktree_folder("/shop", "x").unwrap(), "/shop.worktrees/x");
        assert!(worktree_folder("/", "x").is_err());

        assert_eq!(resolve_path("/a/b/sub", "../.git"), "/a/b/.git");
        assert_eq!(resolve_path(r"C:\a\sub", "../.git"), "C:/a/.git");
        assert_eq!(resolve_path("/x", "/a/./b/../c/"), "/a/c");
        // Main working tree (from a subfolder: a relative common dir).
        assert_eq!(main_root_of("/r/app/sub", "../.git", "/r/app/.git"), None);
        assert_eq!(main_root_of("/r/app", ".git", ".git"), None);
        // A main folder that happens to be called "worktrees".
        assert_eq!(main_root_of("/r/worktrees", ".git", ".git"), None);
        // Linked.
        assert_eq!(main_root_of("/r/app.worktrees/x/s", "/r/app/.git", "/r/app/.git/worktrees/x").as_deref(), Some("/r/app"));
        assert_eq!(main_root_of("C:/r/w", "C:/r/app/.git", "C:/r/app/.git/worktrees/w").as_deref(), Some("C:/r/app"));
        // A bare repository's worktree has no main working tree.
        assert_eq!(main_root_of("/r/w", "/r/app.git", "/r/app.git/worktrees/w"), None);
    }

    // -- against a real repository ------------------------------------------

    /// A scratch folder, and its path spelt the way git reports it back.
    struct Scratch(PathBuf, String);
    impl Scratch {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("mango-git-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&dir).unwrap();
            // The canonical path is what git reports back as the root. On Windows it comes verbatim
            // (`\\?\C:\…`), which git neither gives back (`C:/…`) nor takes as a remote.
            let real = dir.canonicalize().unwrap().to_str().unwrap().to_string();
            let shown = if cfg!(windows) {
                real.strip_prefix(r"\\?\").unwrap_or(&real).replace('\\', "/")
            } else {
                real
            };
            Scratch(PathBuf::from(&shown), shown)
        }
        fn path(&self) -> &str {
            &self.1
        }
        fn at(&self) -> At {
            At::local(&self.0)
        }
        fn write(&self, rel: &str, text: &str) {
            let p = self.0.join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, text).unwrap();
        }
        fn read(&self, rel: &str) -> Option<String> {
            fs::read_to_string(self.0.join(rel)).ok()
        }
        fn git(&self, args: &[&str]) -> Output {
            let out = git(&At::local(&self.0)).args(args).run().unwrap();
            assert!(out.ok(), "git {args:?}: {}", out.combined());
            out
        }
        /// A repository with an identity that doesn't depend on the machine.
        fn repo() -> Self {
            let s = Scratch::new();
            init(&s.at()).unwrap();
            s.git(&["config", "user.name", "Mango Test"]);
            s.git(&["config", "user.email", "test@mango.invalid"]);
            s.git(&["config", "commit.gpgsign", "false"]);
            // Git for Windows turns autocrlf on system-wide: files must come back byte for byte.
            s.git(&["config", "core.autocrlf", "false"]);
            s
        }
        fn entry(&self, rel: &str) -> Option<GitFile> {
            status_of(&self.at()).unwrap().files.into_iter().find(|f| f.path == rel)
        }
        fn codes(&self, rel: &str) -> (Option<String>, Option<String>) {
            self.entry(rel).map(|f| (f.index, f.worktree)).unwrap_or((None, None))
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn orchestrator_verifies_checkout_ancestry_and_clean_work_before_publication() {
        use crate::github::workflow::Action::*;
        if !have_git() { return; }
        let s = Scratch::repo();
        s.git(&["commit", "--allow-empty", "-m", "chore: start"]);
        let start = s.git(&["rev-parse", "HEAD"]).line();
        let base = s.git(&["branch", "--show-current"]).line();
        let run = |action| run_workflow(&s.at(), None, action);
        let checkout = |branch: &str| Checkout { branch: branch.into(), base: base.clone(), start: start.clone(), fetch: false };
        assert!(run(checkout("main")).is_err());
        assert!(run(checkout("feat/mango-../bad")).is_err());
        let branch = "feat/mango-8".to_string();
        run(checkout(&branch)).unwrap();
        assert_eq!(run(Inspect).unwrap()["branch"], branch);
        s.write("feature", "implemented");
        assert!(run(Inspect).unwrap()["dirty"].as_bool().unwrap());
        assert!(run(checkout("feat/mango-9")).is_err());
        s.git(&["add", "feature"]);
        s.git(&["commit", "-m", "feat: implement"]);
        let head = s.git(&["rev-parse", "HEAD"]).line();
        let check = |start: &str, head: &str, dirty| run(Verify { branch: branch.clone(), start: start.into(), head: head.into(), dirty });
        let verify = || Verify { branch: branch.clone(), start: start.clone(), head: head.clone(), dirty: false };
        run(verify()).unwrap();
        assert!(check(&head, &head, false).is_err());
        // While work is under way only the ancestry counts; rewritten history never passes.
        s.write("feature", "more");
        assert!(check(&start, &head, false).is_err());
        check(&start, &head, true).unwrap();
        s.git(&["checkout", "--", "feature"]);
        s.git(&["commit", "--amend", "-m", "feat: rewritten"]);
        let rewritten = s.git(&["rev-parse", "HEAD"]).line();
        assert!(check(&head, &rewritten, true).unwrap_err().contains("rewritten"));
        s.git(&["reset", "--hard", &head]);
        s.git(&["switch", &base]);
        assert!(run(verify()).is_err());
        assert!(run(Publish { branch: base, head: start, previous: None }).is_err());
    }

    #[test]
    fn orchestrator_moves_its_own_remote_branch_on_and_no_other() {
        let (first, second, target) = ("a".repeat(40), "b".repeat(40), "refs/heads/feat/mango-8");
        let there = |sha: &str| format!("{sha}\t{target}");
        assert_eq!(publish_over(&there(&second), &second, target, None), Ok(true));
        assert_eq!(publish_over(&there(&first), &second, target, Some(&first)), Ok(false));
        for other in [None, Some(second.as_str()), Some("HEAD")] {
            assert!(publish_over(&there(&first), &second, target, other).is_err());
        }
    }

    #[test]
    fn orchestrator_starts_on_main_and_refuses_a_mismatched_push_url() {
        if !have_git() {
            return;
        }
        let s = Scratch::new();
        repo_init(&s.at()).unwrap();
        assert_eq!(s.git(&["symbolic-ref", "--short", "HEAD"]).line(), "main");
        s.git(&["remote", "add", "origin", "https://github.com/acme/app.git"]);
        assert!(push_run(&s.at(), "acme/app").unwrap_err().contains("at least one commit"));
        s.git(&["remote", "set-url", "--push", "origin", "https://example.invalid/acme/app.git"]);
        assert!(push_run(&s.at(), "acme/app").unwrap_err().contains("single push URL"));
    }

    fn pair(index: Option<&str>, worktree: Option<&str>) -> (Option<String>, Option<String>) {
        (index.map(str::to_string), worktree.map(str::to_string))
    }

    fn have_git() -> bool {
        git(&At::local(std::env::temp_dir())).arg("--version").run().map(|o| o.ok()).unwrap_or(false)
    }

    #[test]
    fn worktree_add_copies_untracked_env_files() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        struct Gone(PathBuf);
        impl Drop for Gone {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.0);
            }
        }
        let beside = Gone(PathBuf::from(format!("{}.worktrees", s.path())));
        s.write(".gitignore", "node_modules/\n.env\n");
        s.write(".env.example", "EXAMPLE=1\n");
        s.write("apps/web/index.ts", "export {}\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "base", false).unwrap();
        // Ignored at the root and in a sub-folder, untracked and not ignored, inside an ignored folder, not an env file.
        s.write(".env", "ROOT=secret\n");
        s.write("apps/web/.env", "WEB=secret\n");
        s.write("prod.env", "PROD=secret\n");
        s.write("node_modules/pkg/.env", "NO=1\n");
        s.write("notes.txt", "not an env file\n");
        // A tracked file changed here stays as checked out there.
        s.write(".env.example", "EXAMPLE=changed\n");

        let added = worktree_add_with_env(&s.at(), "feat/env", None, true).unwrap();
        let folder = beside.0.join("feat-env");
        assert_eq!(PathBuf::from(&added.worktree.path), folder);
        let mut copied = added.env.env_copied.clone();
        copied.sort();
        assert_eq!(copied, vec![".env", "apps/web/.env", "prod.env"]);
        assert!(added.env.env_not_copied.is_empty() && !added.env.env_unread);
        assert_eq!(fs::read_to_string(folder.join(".env")).unwrap(), "ROOT=secret\n");
        assert_eq!(fs::read_to_string(folder.join("apps/web/.env")).unwrap(), "WEB=secret\n");
        assert_eq!(fs::read_to_string(folder.join(".env.example")).unwrap(), "EXAMPLE=1\n");
        assert!(!folder.join("node_modules").exists());
        assert!(!folder.join("notes.txt").exists());

        // A file the worktree has already is never replaced.
        fs::write(folder.join("apps/web/.env"), "MINE=1\n").unwrap();
        fs::remove_file(folder.join("prod.env")).unwrap();
        let again = copy_env_files(&s.at(), &added.worktree.path);
        assert_eq!(again.env_copied, vec!["prod.env"]);
        assert_eq!(fs::read_to_string(folder.join("apps/web/.env")).unwrap(), "MINE=1\n");

        // The environment script's answer: names only, NUL-ended.
        let parsed = parse_env_copy(b"c.env\0napps/web/.env\0");
        assert_eq!(parsed.env_copied, vec![".env"]);
        assert_eq!(parsed.env_not_copied, vec!["apps/web/.env"]);
        drop(beside);
    }

    #[test]
    fn worktrees_add_list_and_remove() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        // Worktrees land beside the repository; clean them up with it.
        struct Gone(PathBuf);
        impl Drop for Gone {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.0);
            }
        }
        let beside = Gone(PathBuf::from(format!("{}.worktrees", s.path())));
        s.write("a.txt", "base\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "base", false).unwrap();
        let main_branch = status_of(&s.at()).unwrap().branch.unwrap();
        assert_eq!(status_of(&s.at()).unwrap().main_root, None);

        let only = worktrees(&s.at()).unwrap();
        assert_eq!(only.len(), 1);
        assert!(only[0].is_main && only[0].is_current);
        assert_eq!(only[0].path, s.path());

        // A new branch, in a folder named after it.
        let added = worktree_add(&s.at(), "feat/side", None, true).unwrap();
        let folder = beside.0.join("feat-side");
        assert_eq!(PathBuf::from(&added.path), folder);
        assert_eq!(added.branch.as_deref(), Some("feat/side"));
        assert_eq!(added.head.as_ref().map(String::len), Some(7));
        assert!(!added.is_main && !added.is_current && !added.locked && !added.prunable);
        assert!(worktree_add(&s.at(), "feat/side", None, true).unwrap_err().contains("already exists"));
        assert!(worktree_add(&s.at(), &main_branch, None, false).unwrap_err().contains("already checked out"));
        assert!(worktree_add(&s.at(), "nope", None, false).unwrap_err().contains("no local branch"));

        // Seen from inside the linked one (a subfolder, even).
        let inside = At::local(folder.join("sub"));
        fs::create_dir_all(folder.join("sub")).unwrap();
        let status = status_of(&inside).unwrap();
        assert_eq!(status.main_root.as_deref(), Some(s.path()));
        assert_eq!(status.branch.as_deref(), Some("feat/side"));
        let list = worktrees(&inside).unwrap();
        assert_eq!(list.len(), 2);
        assert!(list[0].is_main && !list[0].is_current);
        assert!(!list[1].is_main && list[1].is_current);

        // An existing branch.
        checkout(&s.at(), "other", true).unwrap();
        checkout(&s.at(), &main_branch, false).unwrap();
        let other = worktree_add(&s.at(), "other", None, false).unwrap();
        assert_eq!(PathBuf::from(&other.path), beside.0.join("other"));

        // Dirty: refused unless forced; the main one never.
        fs::write(folder.join("new.txt"), "x").unwrap();
        let err = worktree_remove(&s.at(), &added.path, false).unwrap_err();
        assert_eq!(err, "feat/side has uncommitted changes; commit or discard them first");
        assert!(worktree_remove(&s.at(), s.path(), true).unwrap_err().contains("main worktree"));
        assert!(worktree_remove(&s.at(), "/nowhere/at/all", true).unwrap_err().contains("not a worktree"));
        worktree_remove(&s.at(), &added.path, true).unwrap();
        assert!(!folder.exists());
        // The branch stays.
        assert!(branches(&s.at()).unwrap().local.contains(&"feat/side".to_string()));

        // A locked one (as Claude Code leaves its own): still refused while dirty, then removed.
        let locked = worktree_add(&s.at(), "locked", None, true).unwrap();
        s.git(&["worktree", "lock", "--reason", "claude agent", &locked.path]);
        assert!(worktrees(&s.at()).unwrap().iter().any(|w| w.path == locked.path && w.locked));
        fs::write(PathBuf::from(&locked.path).join("new.txt"), "x").unwrap();
        assert!(worktree_remove(&s.at(), &locked.path, false).unwrap_err().contains("uncommitted"));
        assert!(worktrees(&s.at()).unwrap().iter().any(|w| w.path == locked.path && w.locked));
        fs::remove_file(PathBuf::from(&locked.path).join("new.txt")).unwrap();
        worktree_remove(&s.at(), &locked.path, false).unwrap();
        assert!(!PathBuf::from(&locked.path).exists());

        // A folder that is already gone is just pruned.
        fs::remove_dir_all(beside.0.join("other")).unwrap();
        worktree_remove(&s.at(), &other.path, false).unwrap();
        assert_eq!(worktrees(&s.at()).unwrap().len(), 1);
    }

    #[test]
    fn worktree_cleanup_refuses_replaced_folders() {
        let s = Scratch::repo();
        s.write("file.txt", "committed");
        s.git(&["add", "."]);
        s.git(&["commit", "-m", "initial"]);
        let folder = s.0.join("linked");
        s.git(&["worktree", "add", "-b", "cleanup-test", folder.to_str().unwrap()]);
        assert!(worktree_cleanup_only(&s.at(), folder.to_str().unwrap()).unwrap_err().contains("No pending cleanup"));
        let receipt = worktree_cleanup::Receipt::capture(&s.0, &folder).unwrap();
        let key = folder_key(&s.at(), folder.to_str().unwrap());
        let root_key = folder_key(&s.at(), s.path());
        worktree_cleanup::remember(&root_key, &key, receipt);
        let git_file = fs::read(folder.join(".git")).unwrap();
        fs::write(folder.join(".git"), "gitdir: elsewhere").unwrap();
        assert!(worktree_remove(&s.at(), folder.to_str().unwrap(), true).unwrap_err().contains("different repository"));
        assert!(folder.join("file.txt").exists());
        fs::write(folder.join(".git"), git_file).unwrap();
        fs::rename(&folder, s.0.join("original")).unwrap();
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join("keep.txt"), "not the worktree").unwrap();
        assert!(worktree_remove(&s.at(), folder.to_str().unwrap(), true).unwrap_err().contains("changed"));
        assert!(folder.join("keep.txt").exists());
        assert!(worktree_cleanup::Receipt::capture(&s.0, &s.0).is_none());
    }

    #[cfg(windows)]
    #[test]
    fn worktree_remove_handles_long_ignored_paths_on_windows() {
        let s = Scratch::repo();
        s.git(&["config", "core.longpaths", "false"]);
        s.write(".gitignore", "node_modules/\n");
        s.git(&["add", "."]);
        s.git(&["commit", "-m", "initial"]);
        let folder = s.0.join("linked");
        s.git(&["worktree", "add", "-b", "long-paths", folder.to_str().unwrap()]);
        s.write(&format!("linked/node_modules/{}index.js", "dependency/".repeat(25)), "ignored");

        worktree_remove(&s.at(), folder.to_str().unwrap(), false).unwrap();
        assert!(!folder.exists());
        assert_eq!(worktrees(&s.at()).unwrap().len(), 1);
        assert_eq!(s.git(&["config", "core.longpaths"]).line(), "false");
    }

    #[cfg(windows)]
    #[test]
    fn worktree_cleanup_retries_after_windows_file_lock() {
        use std::os::windows::fs::OpenOptionsExt;
        let s = Scratch::repo();
        s.write("held.txt", "committed");
        s.git(&["add", "."]);
        s.git(&["commit", "-m", "initial"]);
        let folder = s.0.join("linked");
        s.git(&["worktree", "add", "-b", "cleanup-test", folder.to_str().unwrap()]);
        // A real Windows handle prevents Git (and Mango) from deleting this tracked file.
        let held = fs::OpenOptions::new().read(true).share_mode(1).open(folder.join("held.txt")).unwrap();
        let error = worktree_remove(&s.at(), folder.to_str().unwrap(), false).unwrap_err();
        assert!(error.starts_with(worktree_cleanup::PREFIX), "{error}");
        assert!(folder.exists());
        assert!(worktree_remove(&s.at(), folder.to_str().unwrap(), true).unwrap_err().starts_with(worktree_cleanup::PREFIX));
        drop(held);
        let held_path = folder.join("held.txt");
        let mut permissions = fs::metadata(&held_path).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&held_path, permissions).unwrap();
        // Still requires confirmation after the lock is released.
        assert!(worktree_remove(&s.at(), folder.to_str().unwrap(), false).is_err());
        worktree_cleanup_only(&s.at(), folder.to_str().unwrap()).unwrap();
        assert!(!folder.exists());
        assert!(branches(&s.at()).unwrap().local.contains(&"cleanup-test".to_string()));
        assert_eq!(worktrees(&s.at()).unwrap().len(), 1);
    }

    #[test]
    fn worktree_states_count_changes_and_compare_with_the_base() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        struct Gone(PathBuf);
        impl Drop for Gone {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.0);
            }
        }
        let beside = Gone(PathBuf::from(format!("{}.worktrees", s.path())));
        s.write("a.txt", "base\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "base", false).unwrap();
        let main_branch = status_of(&s.at()).unwrap().branch.unwrap();
        let ask = |w: &GitWorktree, base: Option<&str>| WorktreeAsk { path: w.path.clone(), branch: w.branch.clone(), base: base.map(String::from) };

        let feat = worktree_add(&s.at(), "feat/x", None, true).unwrap();
        let fresh = worktree_add(&s.at(), "fresh", None, true).unwrap();
        let gone = worktree_add(&s.at(), "gone", None, true).unwrap();
        let feat_at = At::local(&feat.path);
        fs::write(PathBuf::from(&feat.path).join("b.txt"), "b\n").unwrap();
        stage(&feat_at, &[]).unwrap();
        commit(&feat_at, "b", false).unwrap();
        // The project folder moves on too: one commit the worktree doesn't have.
        s.write("c.txt", "c\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "c", false).unwrap();
        // Uncommitted work: a changed file and a new one.
        fs::write(PathBuf::from(&feat.path).join("a.txt"), "changed\n").unwrap();
        fs::write(PathBuf::from(&feat.path).join("new.txt"), "new\n").unwrap();
        fs::remove_dir_all(&gone.path).unwrap();

        let list = worktrees(&s.at()).unwrap();
        let main = list.iter().find(|w| w.is_main).unwrap();
        let asks = vec![
            ask(main, None),
            ask(&feat, None),
            ask(&fresh, Some(&main_branch)),
            ask(&gone, None),
            WorktreeAsk { path: "/not/a/worktree".into(), branch: None, base: None },
            WorktreeAsk { path: feat.path.clone(), branch: Some("bad..name".into()), base: None },
        ];
        let states = worktree_states(&s.at(), &asks).unwrap();
        assert_eq!(states.len(), asks.len());
        // The project folder: its own changes only, compared with nothing.
        assert_eq!(states[0], GitWorktreeState { path: main.path.clone(), changed: Some(0), ..Default::default() });
        let f = &states[1];
        assert_eq!((f.changed, f.conflicts, f.ahead, f.behind, f.merged, f.gone), (Some(2), 0, Some(1), Some(1), false, false));
        assert_eq!(f.base.as_deref(), Some(main_branch.as_str()));
        // Never moved: new, not merged, even though the base has everything it has.
        let n = &states[2];
        assert_eq!((n.changed, n.ahead, n.behind, n.merged), (Some(0), Some(0), Some(1), false));
        assert!(states[3].gone && states[3].changed.is_none());
        assert_eq!(states[4], GitWorktreeState { path: "/not/a/worktree".into(), ..Default::default() });
        assert_eq!(states[5].changed, None);

        // Committed and merged into the project's branch: merged, once its changes are gone.
        fs::remove_file(PathBuf::from(&feat.path).join("new.txt")).unwrap();
        fs::write(PathBuf::from(&feat.path).join("a.txt"), "base\n").unwrap();
        merge(&s.at(), "feat/x").unwrap();
        let states = worktree_states(&s.at(), &[ask(&feat, None)]).unwrap();
        assert_eq!((states[0].changed, states[0].ahead, states[0].merged), (Some(0), Some(0), true));
        // Asked from inside a linked worktree, the answers are the same.
        let states = worktree_states(&feat_at, &[ask(&feat, Some(&main_branch))]).unwrap();
        assert!(states[0].merged);
        // Only brought up to date with its base (a fast-forward), never committed to: still new, not merged.
        merge(&At::local(&fresh.path), &main_branch).unwrap();
        let states = worktree_states(&s.at(), &[ask(&fresh, Some(&main_branch))]).unwrap();
        assert_eq!((states[0].changed, states[0].ahead, states[0].behind, states[0].merged), (Some(0), Some(0), Some(0), false));
        drop(beside);
    }

    #[test]
    fn squash_merged_worktrees_read_as_merged() {
        if !have_git() {
            return;
        }
        // `merge-tree --write-tree` came with git 2.38: older git never calls a squash merge merged.
        let version = git(&At::local(std::env::temp_dir())).arg("--version").run().unwrap().line();
        let numbers: Vec<u32> = version.split(|c: char| !c.is_ascii_digit()).filter_map(|n| n.parse().ok()).take(2).collect();
        if numbers.as_slice() < [2, 38].as_slice() {
            return;
        }
        let s = Scratch::repo();
        struct Gone(PathBuf);
        impl Drop for Gone {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.0);
            }
        }
        let _beside = Gone(PathBuf::from(format!("{}.worktrees", s.path())));
        s.write("a.txt", "base\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "base", false).unwrap();
        let main_branch = status_of(&s.at()).unwrap().branch.unwrap();
        let ask = |w: &GitWorktree| WorktreeAsk { path: w.path.clone(), branch: w.branch.clone(), base: Some(main_branch.clone()) };
        let work = |w: &GitWorktree, file: &str, text: &str| {
            let at = At::local(&w.path);
            fs::write(PathBuf::from(&w.path).join(file), text).unwrap();
            stage(&at, &[]).unwrap();
            commit(&at, file, false).unwrap();
        };

        let squashed = worktree_add(&s.at(), "squashed", None, true).unwrap();
        work(&squashed, "b.txt", "b\n");
        work(&squashed, "c.txt", "c\n");
        let partly = worktree_add(&s.at(), "partly", None, true).unwrap();
        work(&partly, "d.txt", "d\n");
        work(&partly, "e.txt", "e\n");
        let fresh = worktree_add(&s.at(), "fresh", None, true).unwrap();

        // Squash `squashed` into the base, and only the first of `partly`'s two commits (by hand).
        s.git(&["merge", "--squash", "squashed"]);
        s.git(&["commit", "-q", "-m", "squashed"]);
        s.write("d.txt", "d\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "part of partly", false).unwrap();

        let read = || worktree_states(&s.at(), &[ask(&squashed), ask(&partly), ask(&fresh)]).unwrap();
        let states = read();
        assert_eq!((states[0].ahead, states[0].merged), (Some(2), true), "squash-merged");
        assert_eq!((states[1].ahead, states[1].merged), (Some(2), false), "partly merged");
        assert_eq!((states[2].ahead, states[2].merged), (Some(0), false), "brand new");

        // The base moves on with something unrelated: still merged.
        s.write("f.txt", "f\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "unrelated", false).unwrap();
        let states = read();
        assert!(states[0].merged);
        assert!(!states[1].merged && !states[2].merged);
    }

    #[test]
    fn deleting_a_branch_can_take_its_worktree() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        struct Gone(PathBuf);
        impl Drop for Gone {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.0);
            }
        }
        let _beside = Gone(PathBuf::from(format!("{}.worktrees", s.path())));
        s.write("a.txt", "base\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "base", false).unwrap();
        let has = |name: &str| branches(&s.at()).unwrap().local.iter().any(|b| b == name);

        // Merged: without the flag git refuses (as before); with it, branch and worktree go.
        let merged = worktree_add(&s.at(), "feat/merged", None, true).unwrap();
        assert!(branch_delete(&s.at(), "feat/merged", false, false).unwrap_err().contains("worktree"));
        assert_eq!(branch_delete(&s.at(), "feat/merged", false, true).unwrap(), Some(merged.path.clone()));
        assert!(!has("feat/merged") && !PathBuf::from(&merged.path).exists());

        // Unmerged: refused and left exactly as it was, then forced.
        let ahead = worktree_add(&s.at(), "feat/ahead", None, true).unwrap();
        let place = At::local(PathBuf::from(&ahead.path));
        fs::write(PathBuf::from(&ahead.path).join("b.txt"), "b\n").unwrap();
        stage(&place, &[]).unwrap();
        commit(&place, "ahead", false).unwrap();
        assert!(branch_delete(&s.at(), "feat/ahead", false, true).unwrap_err().contains("not fully merged"));
        assert_eq!(status_of(&place).unwrap().branch.as_deref(), Some("feat/ahead"));

        // Uncommitted changes: refused even when forced, nothing touched.
        fs::write(PathBuf::from(&ahead.path).join("c.txt"), "c\n").unwrap();
        assert!(branch_delete(&s.at(), "feat/ahead", true, true).unwrap_err().contains("uncommitted"));
        assert!(has("feat/ahead") && PathBuf::from(&ahead.path).exists());
        fs::remove_file(PathBuf::from(&ahead.path).join("c.txt")).unwrap();
        assert_eq!(branch_delete(&s.at(), "feat/ahead", true, true).unwrap(), Some(ahead.path.clone()));
        assert!(!has("feat/ahead") && !PathBuf::from(&ahead.path).exists());

        // A worktree whose folder is gone is pruned on the way; a plain branch returns no folder.
        let gone = worktree_add(&s.at(), "feat/gone", None, true).unwrap();
        fs::remove_dir_all(&gone.path).unwrap();
        assert_eq!(branch_delete(&s.at(), "feat/gone", false, true).unwrap(), Some(gone.path));
        let main_branch = status_of(&s.at()).unwrap().branch.unwrap();
        checkout(&s.at(), "plain", true).unwrap();
        checkout(&s.at(), &main_branch, false).unwrap();
        assert_eq!(branch_delete(&s.at(), "plain", false, true).unwrap(), None);
        assert_eq!(worktrees(&s.at()).unwrap().len(), 1);
    }

    #[test]
    fn a_worktree_counts_what_it_has_over_the_main_branch() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        struct Gone(PathBuf);
        impl Drop for Gone {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.0);
            }
        }
        let beside = Gone(PathBuf::from(format!("{}.worktrees", s.path())));
        s.write("a.txt", "base\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "base", false).unwrap();
        let main_branch = status_of(&s.at()).unwrap().branch.unwrap();
        let added = worktree_add(&s.at(), "feat/ahead-count", None, true).unwrap();
        let wt = At::local(&added.path);
        assert_eq!(ahead_of(&wt, None).unwrap(), GitAhead { base: main_branch.clone(), ahead: 0 });
        assert!(pr_details(&wt, &main_branch, true).unwrap_err().contains("nothing to open"));

        fs::write(beside.0.join("feat-ahead-count").join("b.txt"), "b\n").unwrap();
        stage(&wt, &[]).unwrap();
        commit(&wt, "Add b\n\nBecause b matters.", false).unwrap();
        assert_eq!(ahead_of(&wt, None).unwrap().ahead, 1);
        let pr = pr_details(&wt, &main_branch, true).unwrap();
        assert_eq!((pr.branch.as_str(), pr.title.as_str(), pr.body.as_str()), ("feat/ahead-count", "Add b", "Because b matters."));

        fs::write(beside.0.join("feat-ahead-count").join("c.txt"), "c\n").unwrap();
        stage(&wt, &[]).unwrap();
        commit(&wt, "Add c", false).unwrap();
        assert_eq!(ahead_of(&wt, None).unwrap().ahead, 2);
        assert_eq!(ahead_of(&wt, Some(&main_branch)).unwrap().ahead, 2);
        assert!(ahead_of(&wt, Some("-x")).is_err());
        let pr = pr_details(&wt, &main_branch, true).unwrap();
        assert_eq!((pr.title.as_str(), pr.body.as_str()), ("Ahead count", "- Add b\n- Add c"));

        // Merged into the main branch from the main folder: nothing ahead any more.
        merge(&s.at(), "feat/ahead-count").unwrap();
        assert_eq!(ahead_of(&wt, None).unwrap().ahead, 0);
        // The main folder compares with itself.
        assert_eq!(ahead_of(&s.at(), None).unwrap(), GitAhead { base: main_branch, ahead: 0 });

        // A detached main folder has no branch to name.
        s.git(&["checkout", "-q", "--detach"]);
        assert!(ahead_of(&wt, None).unwrap_err().contains("detached"));
        worktree_remove(&s.at(), &added.path, true).unwrap();
    }

    #[test]
    fn not_a_repository_is_not_an_error() {
        if !have_git() {
            return;
        }
        let s = Scratch::new();
        // Keep discovery from finding a repository above the temp folder.
        fs::create_dir_all(s.0.join("plain")).unwrap();
        let status = status_of(&At::local(s.0.join("plain"))).unwrap();
        if status.is_repo {
            return; // the temp folder itself lives inside a repository
        }
        assert_eq!(status.root, None);
        assert!(status.files.is_empty());
        assert!(status_of(&At::local(s.0.join("missing"))).is_err());
        assert!(stage(&s.at(), &[]).unwrap_err().contains("not inside a git repository"));
    }

    #[test]
    fn unborn_branch_stage_unstage_commit() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        let status = status_of(&s.at()).unwrap();
        assert!(status.is_repo);
        assert_eq!(status.root.as_deref(), Some(s.path()));
        assert_eq!(status.head, None);
        assert!(status.branch.is_some());
        assert!(log(&s.at(), 20).unwrap().is_empty());
        let b = branches(&s.at()).unwrap();
        assert_eq!(b.current, status.branch);
        assert_eq!(b.local, [status.branch.clone().unwrap()]);

        s.write("a.txt", "one\n");
        s.write("docs/read me.md", "hello\n");
        assert_eq!(s.codes("docs/read me.md"), pair(None, Some("?")));

        stage(&s.at(), &[]).unwrap();
        assert_eq!(s.codes("a.txt"), pair(Some("A"), None));
        // No HEAD yet: unstaging has to go through `git rm --cached`.
        unstage(&s.at(), &["a.txt".into()]).unwrap();
        assert_eq!(s.codes("a.txt"), pair(None, Some("?")));
        assert_eq!(s.codes("docs/read me.md"), pair(Some("A"), None));
        unstage(&s.at(), &[]).unwrap();
        assert_eq!(s.codes("docs/read me.md"), pair(None, Some("?")));
        assert_eq!(s.read("a.txt").as_deref(), Some("one\n"));

        let err = commit(&s.at(), "nothing yet", false).unwrap_err();
        assert!(err.contains("Nothing is staged"), "{err}");
        assert!(commit(&s.at(), "   ", false).is_err());

        stage(&s.at(), &[]).unwrap();
        let hash = commit(&s.at(), "First commit\n\n# kept: not a comment", false).unwrap();
        let status = status_of(&s.at()).unwrap();
        assert_eq!(status.head.as_deref(), Some(hash.as_str()));
        assert!(status.files.is_empty());
        let history = log(&s.at(), 20).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].subject, "First commit");
        assert_eq!(history[0].short_hash, hash);
        assert_eq!(history[0].author, "Mango Test");
        assert!(history[0].time > 1_600_000_000_000);
    }

    #[test]
    fn base_is_the_committed_version() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        // Unborn branch: nothing committed yet.
        s.write("src/a.rs", "one\r\ntwo\n");
        assert_eq!(base_of(&s.at(), "src/a.rs").unwrap(), None);
        s.write("pic.bin", "a\0b");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "base", false).unwrap();

        s.write("src/a.rs", "changed\n");
        // Relative to the folder asked about, which may be below the repository root.
        assert_eq!(base_of(&s.at(), "src/a.rs").unwrap().as_deref(), Some("one\r\ntwo\n"));
        assert_eq!(base_of(&At::local(s.0.join("src")), "a.rs").unwrap().as_deref(), Some("one\r\ntwo\n"));
        // Untracked, binary, missing, outside the folder: nothing to compare with, or refused.
        s.write("new.rs", "x\n");
        assert_eq!(base_of(&s.at(), "new.rs").unwrap(), None);
        assert_eq!(base_of(&s.at(), "pic.bin").unwrap(), None);
        assert_eq!(base_of(&s.at(), "gone.rs").unwrap(), None);
        assert!(base_of(&s.at(), "../a.rs").is_err());
    }

    #[test]
    fn diffs_for_every_kind_of_change() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        let body: String = (1..=40).map(|i| format!("line {i}\n")).collect();
        s.write("src/keep.rs", &body);
        s.write("app/pages/[id].vue", "<template>one</template>\n");
        s.write("i.vue", "decoy\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "base", false).unwrap();

        // Unstaged edit.
        s.write("app/pages/[id].vue", "<template>two</template>\n");
        let d = diff_of(&s.at(), "app/pages/[id].vue", false).unwrap();
        assert!(d.contains("-<template>one</template>") && d.contains("+<template>two</template>"), "{d}");
        assert_eq!(diff_of(&s.at(), "app/pages/[id].vue", true).unwrap(), "");
        // Brackets are literal: the decoy `i.vue` matches the glob but is not touched.
        stage(&s.at(), &["app/pages/[id].vue".into()]).unwrap();
        s.write("i.vue", "decoy changed\n");
        assert_eq!(s.codes("i.vue"), pair(None, Some("M")));
        assert_eq!(s.codes("app/pages/[id].vue"), pair(Some("M"), None));
        assert!(diff_of(&s.at(), "app/pages/[id].vue", true).unwrap().contains("+<template>two</template>"));
        assert_eq!(diff_of(&s.at(), "app/pages/[id].vue", false).unwrap(), "");

        // Untracked: all added, from the repository root or a subfolder.
        s.write("notes/to do.md", "- first\n- second\n");
        let d = diff_of(&s.at(), "notes/to do.md", false).unwrap();
        assert!(d.contains("new file mode") && d.contains("+- first") && d.contains("+- second"), "{d}");
        let sub = s.0.join("src");
        assert_eq!(diff_of(&At::local(&sub), "notes/to do.md", false).unwrap(), d);

        // Staged rename with an edit shows only the edit.
        s.git(&["mv", "src/keep.rs", "src/moved.rs"]);
        s.write("src/moved.rs", &body.replace("line 7\n", "line seven\n"));
        stage(&s.at(), &["src/moved.rs".into()]).unwrap();
        let entry = s.entry("src/moved.rs").unwrap();
        assert_eq!(entry.index.as_deref(), Some("R"));
        assert_eq!(entry.orig_path.as_deref(), Some("src/keep.rs"));
        let d = diff_of(&s.at(), "src/moved.rs", true).unwrap();
        assert!(d.contains("rename from src/keep.rs") && d.contains("+line seven"), "{d}");
        assert!(!d.contains("+line 1\n"), "{d}");

        // Binary files are a one-line notice.
        fs::write(s.0.join("blob.bin"), [0u8, 159, 146, 150, 0, 1, 2, 3]).unwrap();
        let d = diff_of(&s.at(), "blob.bin", false).unwrap();
        assert!(d.lines().any(|l| l.starts_with("Binary files ") && l.ends_with(" differ")), "{d}");

        // Oversized diffs are cut at a line boundary with the marker.
        let big: String = (0..60_000).map(|i| format!("row number {i:07}\n")).collect();
        s.write("big.txt", &big);
        let d = diff_of(&s.at(), "big.txt", false).unwrap();
        assert!(d.len() <= DIFF_CAP + DIFF_TRUNCATED.len() + 1, "{}", d.len());
        assert!(d.ends_with(&format!("\n{DIFF_TRUNCATED}\n")));
        assert!(d.len() > DIFF_CAP / 2);

        assert!(diff_of(&s.at(), "../escape", false).is_err());
    }

    #[test]
    fn commit_bytes_use_the_commit_and_a_deleted_files_parent() {
        if !have_git() {
            return;
        }
        use base64::Engine as _;
        let s = Scratch::repo();
        fs::write(s.0.join("pic.bin"), [0u8, 1, 2]).unwrap();
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "base", false).unwrap();
        fs::write(s.0.join("pic.bin"), [0u8, 4, 5, 6]).unwrap();
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "changed", false).unwrap();
        let changed = head_oid(&s.at()).unwrap();
        let got = commit_bytes(&s.at(), &changed, "pic.bin").unwrap();
        assert_eq!(got.size, 4);
        assert_eq!(base64::engine::general_purpose::STANDARD.decode(&got.data).unwrap(), vec![0u8, 4, 5, 6]);
        assert!(commit_bytes(&s.at(), &changed, "../pic.bin").is_err());

        fs::remove_file(s.0.join("pic.bin")).unwrap();
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "deleted", false).unwrap();
        let deleted = head_oid(&s.at()).unwrap();
        let got = commit_bytes(&s.at(), &deleted, "pic.bin").unwrap();
        assert_eq!(base64::engine::general_purpose::STANDARD.decode(&got.data).unwrap(), vec![0u8, 4, 5, 6]);
    }

    #[test]
    fn discard_only_destroys_what_was_asked() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        s.write("tracked.txt", "v1\n");
        s.write("both.txt", "v1\n");
        s.write("removed.txt", "v1\n");
        s.write("staged-edit.txt", "v1\n");
        s.write("pages/[id].vue", "v1\n");
        s.write("pages/i.vue", "v1\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "base", false).unwrap();

        // Unstaged edit goes back to HEAD.
        s.write("tracked.txt", "v2\n");
        discard(&s.at(), &["tracked.txt".into()]).unwrap();
        assert_eq!(s.read("tracked.txt").as_deref(), Some("v1\n"));

        // Staged + unstaged: only the unstaged part goes; the staged version survives.
        s.write("both.txt", "staged\n");
        stage(&s.at(), &["both.txt".into()]).unwrap();
        s.write("both.txt", "unstaged\n");
        assert_eq!(s.codes("both.txt"), pair(Some("M"), Some("M")));
        discard(&s.at(), &["both.txt".into()]).unwrap();
        assert_eq!(s.read("both.txt").as_deref(), Some("staged\n"));
        assert_eq!(s.codes("both.txt"), pair(Some("M"), None));

        // A deleted file comes back.
        fs::remove_file(s.0.join("removed.txt")).unwrap();
        assert_eq!(s.codes("removed.txt"), pair(None, Some("D")));
        discard(&s.at(), &["removed.txt".into()]).unwrap();
        assert_eq!(s.read("removed.txt").as_deref(), Some("v1\n"));

        // Untracked file is deleted along with the folders made for it; its neighbour stays.
        s.write("new dir/deep/scratch file.txt", "x\n");
        s.write("new dir/keep.txt", "x\n");
        discard(&s.at(), &["new dir/deep/scratch file.txt".into()]).unwrap();
        assert!(!s.0.join("new dir/deep").exists());
        assert_eq!(s.read("new dir/keep.txt").as_deref(), Some("x\n"));

        // Brackets are not a glob: `pages/i.vue` keeps its edit.
        s.write("pages/[id].vue", "v2\n");
        s.write("pages/i.vue", "v2\n");
        discard(&s.at(), &["pages/[id].vue".into()]).unwrap();
        assert_eq!(s.read("pages/[id].vue").as_deref(), Some("v1\n"));
        assert_eq!(s.read("pages/i.vue").as_deref(), Some("v2\n"));

        // Staged-only new file: unstaged and deleted. Staged-only edit: back to HEAD.
        s.write("fresh.txt", "new\n");
        s.write("staged-edit.txt", "v2\n");
        stage(&s.at(), &["fresh.txt".into(), "staged-edit.txt".into()]).unwrap();
        discard(&s.at(), &["fresh.txt".into(), "staged-edit.txt".into()]).unwrap();
        assert!(!s.0.join("fresh.txt").exists());
        assert_eq!(s.entry("fresh.txt"), None);
        assert_eq!(s.read("staged-edit.txt").as_deref(), Some("v1\n"));
        assert_eq!(s.entry("staged-edit.txt"), None);

        // `add -N` placeholder: removed like an untracked file, not emptied.
        s.write("intent.txt", "content\n");
        s.git(&["add", "-N", "intent.txt"]);
        discard(&s.at(), &["intent.txt".into()]).unwrap();
        assert!(!s.0.join("intent.txt").exists());
        assert_eq!(s.entry("intent.txt"), None);

        // Paths that are clean, unknown or outside are left alone.
        discard(&s.at(), &["tracked.txt".into(), "no/such/file".into()]).unwrap();
        assert!(discard(&s.at(), &["../outside.txt".into()]).is_err());
        assert_eq!(s.read("tracked.txt").as_deref(), Some("v1\n"));

        // Discard everything: working-tree changes go, staged work is kept.
        s.write("tracked.txt", "again\n");
        s.write("loose.txt", "x\n");
        s.write("kept-staged.txt", "staged new\n");
        stage(&s.at(), &["kept-staged.txt".into()]).unwrap();
        discard(&s.at(), &[]).unwrap();
        let status = status_of(&s.at()).unwrap();
        let left: Vec<&str> = status.files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(left, ["both.txt", "kept-staged.txt"]);
        assert!(status.files.iter().all(|f| f.worktree.is_none()));
        assert_eq!(s.read("kept-staged.txt").as_deref(), Some("staged new\n"));
        assert_eq!(s.read("tracked.txt").as_deref(), Some("v1\n"));
        assert!(!s.0.join("loose.txt").exists());
        assert!(!s.0.join("new dir").exists());
    }

    #[test]
    fn unstaging_a_rename_releases_both_paths() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        let body: String = (1..=30).map(|i| format!("line {i}\n")).collect();
        s.write("old name.txt", &body);
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "base", false).unwrap();

        s.git(&["mv", "old name.txt", "new name.txt"]);
        assert_eq!(s.entry("new name.txt").unwrap().orig_path.as_deref(), Some("old name.txt"));
        unstage(&s.at(), &["new name.txt".into()]).unwrap();
        assert_eq!(s.codes("old name.txt"), pair(None, Some("D")));
        assert_eq!(s.codes("new name.txt"), pair(None, Some("?")));

        // And discarding a staged rename puts the original back.
        stage(&s.at(), &[]).unwrap();
        discard(&s.at(), &["new name.txt".into()]).unwrap();
        assert!(status_of(&s.at()).unwrap().files.is_empty());
        assert_eq!(s.read("old name.txt"), Some(body));
        assert!(!s.0.join("new name.txt").exists());
    }

    #[test]
    fn branches_amend_and_conflicts() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        s.write("a.txt", "base\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "base", false).unwrap();
        let main = status_of(&s.at()).unwrap().branch.unwrap();

        checkout(&s.at(), "feat/side panel", true).unwrap_err();
        assert!(checkout(&s.at(), "-x", true).is_err());
        checkout(&s.at(), "feat/panel", true).unwrap();
        let b = branches(&s.at()).unwrap();
        assert_eq!(b.current.as_deref(), Some("feat/panel"));
        assert!(b.local.contains(&main) && b.local.contains(&"feat/panel".to_string()));

        s.write("a.txt", "theirs\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "side", false).unwrap();
        let amended = commit(&s.at(), "side, reworded", true).unwrap();
        let history = log(&s.at(), 1).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].subject, "side, reworded");
        assert_eq!(history[0].short_hash, amended);

        checkout(&s.at(), &main, false).unwrap();
        assert_eq!(s.read("a.txt").as_deref(), Some("base\n"));
        s.write("a.txt", "ours\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "main side", false).unwrap();
        assert_eq!(log(&s.at(), 20).unwrap().len(), 2);

        // A real conflict: reported as such, and neither discard nor unstage touches it.
        let merge = git(&s.at()).args(["merge", "feat/panel"]).run().unwrap();
        assert!(!merge.ok());
        let entry = s.entry("a.txt").unwrap();
        assert!(entry.conflicted);
        assert!(discard(&s.at(), &["a.txt".into()]).unwrap_err().contains("merge conflicts"));
        discard(&s.at(), &[]).unwrap();
        unstage(&s.at(), &[]).unwrap();
        assert!(s.entry("a.txt").unwrap().conflicted);
        assert!(s.read("a.txt").unwrap().contains("<<<<<<<"));
        let err = commit(&s.at(), "merge", false).unwrap_err();
        assert!(err.contains("merge conflicts"), "{err}");
        assert!(diff_of(&s.at(), "a.txt", false).unwrap().contains("@@@"));

        // Staging the resolved file ends the conflict and the merge can be committed.
        s.write("a.txt", "resolved\n");
        stage(&s.at(), &["a.txt".into()]).unwrap();
        commit(&s.at(), "Merge feat/panel", false).unwrap();
        assert!(status_of(&s.at()).unwrap().files.is_empty());

        // Detached HEAD has no branch.
        let first = log(&s.at(), 20).unwrap().last().unwrap().hash.clone();
        s.git(&["checkout", "-q", "--detach", &first]);
        let status = status_of(&s.at()).unwrap();
        assert_eq!(status.branch, None);
        assert!(first.starts_with(status.head.as_deref().unwrap()));
        assert_eq!(branches(&s.at()).unwrap().current, None);
        assert!(push(&s.at()).unwrap_err().contains("detached"));
    }

    #[test]
    fn sync_with_a_local_remote() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        s.write("a.txt", "one\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "one", false).unwrap();
        let branch = status_of(&s.at()).unwrap().branch.unwrap();

        // No remote at all: a readable error, not a silent success.
        assert!(fetch(&s.at()).unwrap_err().contains("no remote"));
        assert!(push(&s.at()).unwrap_err().contains("no remote"));

        // A bare repository next door stands in for the server.
        let remote = Scratch::new();
        git(&remote.at()).args(["init", "-q", "--bare"]).run_ok("init").unwrap();
        s.git(&["remote", "add", "origin", remote.path()]);
        assert!(pull(&s.at()).unwrap_err().contains("Publish it first"));

        // First push publishes and starts tracking.
        push(&s.at()).unwrap();
        let status = status_of(&s.at()).unwrap();
        assert_eq!(status.upstream.as_deref(), Some(format!("origin/{branch}").as_str()));
        assert_eq!((status.ahead, status.behind), (0, 0));

        s.write("a.txt", "two\n");
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "two", false).unwrap();
        assert_eq!(status_of(&s.at()).unwrap().ahead, 1);
        push(&s.at()).unwrap();
        assert_eq!(status_of(&s.at()).unwrap().ahead, 0);

        // A second clone pushes; the first sees it after fetch and gets it with pull.
        let other = Scratch::new();
        // The bare repository's own HEAD may name a different default branch.
        git(&other.at())
            .args(["clone", "-q", "-b", branch.as_str(), remote.path(), "."])
            .run_ok("clone")
            .unwrap();
        other.git(&["config", "user.name", "Other"]);
        other.git(&["config", "user.email", "other@mango.invalid"]);
        other.git(&["config", "commit.gpgsign", "false"]);
        other.write("b.txt", "from other\n");
        stage(&other.at(), &[]).unwrap();
        commit(&other.at(), "other", false).unwrap();
        push(&other.at()).unwrap();

        fetch(&s.at()).unwrap();
        assert_eq!(status_of(&s.at()).unwrap().behind, 1);
        pull(&s.at()).unwrap();
        assert_eq!(s.read("b.txt").as_deref(), Some("from other\n"));
        assert_eq!(status_of(&s.at()).unwrap().behind, 0);
    }

    #[test]
    fn history_graph_against_a_real_repository() {
        if !have_git() {
            return;
        }
        let s = Scratch::repo();
        let query = |f: &dyn Fn(&mut GraphQuery)| {
            let mut q = GraphQuery { limit: 50, ..Default::default() };
            f(&mut q);
            graph(&s.at(), &q)
        };
        let subjects = |g: &GitGraph| g.commits.iter().map(|c| c.subject.clone()).collect::<Vec<_>>();

        // Unborn: nothing yet, but the branch is known.
        let g = query(&|_| {}).unwrap();
        assert!(g.head.is_none() && g.commits.is_empty() && !g.more && g.branch.is_some());
        // The Git log asks for the current branch alone: empty, not a bad revision.
        let current = query(&|q| q.refs = Some(vec!["HEAD".into()])).unwrap();
        assert!(current.head.is_none() && current.commits.is_empty() && !current.more);
        assert_eq!(current.branch, g.branch);
        let main = g.branch.unwrap();

        s.write("a.txt", "one\n");
        fs::write(s.0.join("bin.dat"), [0u8, 1, 2, 0]).unwrap();
        s.git(&["add", "-A"]);
        s.git(&["commit", "-qm", "root"]);
        s.git(&["checkout", "-qb", "side"]);
        s.git(&["mv", "a.txt", "c.txt"]);
        s.write("b.txt", "bee\n");
        s.git(&["add", "-A"]);
        s.git(&["commit", "-qm", "side work\n\nBody text"]);
        s.git(&["checkout", "-q", &main]);
        s.write("m.txt", "em\n");
        s.git(&["add", "-A"]);
        s.git(&["commit", "-qm", "main work"]);
        s.git(&["merge", "-q", "--no-ff", "side", "-m", "merge side"]);
        s.git(&["tag", "v1"]);
        // A stash is not history.
        s.write("m.txt", "dirty\n");
        s.git(&["stash", "-q"]);

        let g = query(&|_| {}).unwrap();
        assert_eq!(g.commits.len(), 4, "{:?}", subjects(&g));
        assert_eq!(g.branch.as_deref(), Some(main.as_str()));
        let merge = &g.commits[0];
        assert_eq!(merge.subject, "merge side");
        assert_eq!(g.head.as_deref(), Some(merge.hash.as_str()));
        assert_eq!(merge.parents.len(), 2);
        assert_eq!(merge.author_email, "test@mango.invalid");
        assert!(merge.refs.contains(&GitRef { name: main.clone(), kind: GitRefKind::Branch, current: true }));
        assert!(merge.refs.contains(&GitRef { name: "v1".into(), kind: GitRefKind::Tag, current: false }));
        let side = g.commits.iter().find(|c| c.subject == "side work").unwrap();
        assert_eq!(side.refs, [GitRef { name: "side".into(), kind: GitRefKind::Branch, current: false }]);
        let root = g.commits.last().unwrap();
        assert!(root.subject == "root" && root.parents.is_empty());

        // Pages.
        let first = query(&|q| q.limit = 1).unwrap();
        assert!(first.more && first.commits.len() == 1);
        let last = query(&|q| {
            q.limit = 1;
            q.skip = 3;
        })
        .unwrap();
        assert!(!last.more && subjects(&last) == ["root"]);
        // An empty list means everything.
        assert_eq!(query(&|q| q.refs = Some(vec![])).unwrap().commits.len(), 4);

        // Filters.
        assert_eq!(subjects(&query(&|q| q.refs = Some(vec!["side".into()])).unwrap()), ["side work", "root"]);
        assert_eq!(query(&|q| q.refs = Some(vec![root.hash.clone()])).unwrap().commits.len(), 1);
        assert!(query(&|q| q.refs = Some(vec!["a..b".into()])).is_err());
        assert!(query(&|q| q.refs = Some(vec!["no-such-branch".into()])).is_err());
        assert_eq!(query(&|q| q.text = Some("SIDE".into())).unwrap().commits.len(), 2);
        assert_eq!(query(&|q| q.text = Some("[".into())).unwrap().commits.len(), 0, "literal, not a pattern");
        assert_eq!(query(&|q| q.author = Some("nobody".into())).unwrap().commits.len(), 0);
        assert_eq!(query(&|q| q.author = Some("MANGO test".into())).unwrap().commits.len(), 4);
        let both = query(&|q| {
            q.text = Some("work".into());
            q.author = Some("@mango.invalid".into());
        })
        .unwrap();
        assert_eq!(both.commits.len(), 2);
        assert_eq!(query(&|q| q.text = Some("  ".into())).unwrap().commits.len(), 4, "blank is no filter");
        assert_eq!(subjects(&query(&|q| q.paths = Some(vec!["m.txt".into()])).unwrap()), ["main work"]);
        assert!(query(&|q| q.paths = Some(vec!["../x".into()])).is_err());

        // A commit's details.
        let d = commit_show(&s.at(), &merge.hash).unwrap();
        assert_eq!((d.subject.as_str(), d.body.as_str(), d.parents.len()), ("merge side", "", 2));
        assert_eq!(d.committer, "Mango Test");
        let mut files: Vec<_> = d.files.iter().map(|f| (f.path.as_str(), f.old_path.as_deref(), f.status.as_str())).collect();
        files.sort();
        assert_eq!(files, [("b.txt", None, "A"), ("c.txt", Some("a.txt"), "R")], "against the first parent");
        let d = commit_show(&s.at(), &side.short_hash).unwrap();
        assert_eq!(d.body, "Body text");
        let d = commit_show(&s.at(), &root.hash).unwrap();
        let bin = d.files.iter().find(|f| f.path == "bin.dat").unwrap();
        assert_eq!((bin.status.as_str(), bin.additions, bin.deletions), ("A", None, None));
        let a = d.files.iter().find(|f| f.path == "a.txt").unwrap();
        assert_eq!((a.additions, a.deletions), (Some(1), Some(0)));
        assert!(commit_show(&s.at(), "deadbeef").unwrap_err().contains("no commit"));
        assert!(commit_show(&s.at(), "HEAD").is_err());

        // One file's diff.
        let diff = commit_diff(&s.at(), &merge.hash, "c.txt").unwrap();
        assert!(diff.contains("rename from a.txt") && !diff.contains("new file mode"), "{diff}");
        let diff = commit_diff(&s.at(), &merge.hash, "b.txt").unwrap();
        assert!(diff.starts_with("diff --git a/b.txt b/b.txt") && diff.contains("+bee"), "{diff}");
        assert!(commit_diff(&s.at(), &root.hash, "a.txt").unwrap().contains("+one"));
        assert!(commit_diff(&s.at(), &root.hash, "../a.txt").is_err());

        // Detached: HEAD is its own ref, and no branch is current.
        assert!(checkout_commit(&s.at(), "HEAD").unwrap_err().contains("not a commit hash"));
        assert!(checkout_commit(&s.at(), "--orphan").is_err());
        checkout_commit(&s.at(), &merge.parents[0][..10]).unwrap();
        let g = query(&|_| {}).unwrap();
        assert_eq!(g.branch, None);
        let at = g.commits.iter().find(|c| Some(&c.hash) == g.head.as_ref()).unwrap();
        assert_eq!(at.subject, "main work");
        assert!(at.refs.contains(&GitRef { name: "HEAD".into(), kind: GitRefKind::Head, current: true }));
        assert!(g.commits.iter().flat_map(|c| &c.refs).all(|r| !r.current || r.kind == GitRefKind::Head));

        // An orphan branch: HEAD is unborn, the other branches still show.
        s.git(&["checkout", "-q", "--orphan", "fresh"]);
        let g = query(&|_| {}).unwrap();
        assert_eq!((g.head, g.branch.as_deref(), g.commits.len()), (None, Some("fresh"), 4));
        let g = query(&|q| q.refs = Some(vec!["HEAD".into()])).unwrap();
        assert_eq!((g.head, g.branch.as_deref(), g.commits.len()), (None, Some("fresh"), 0));
    }

    /// Two branches that both changed `a.txt` and `b.bin`; `del.txt` deleted on main and changed
    /// on the branch, `mod.txt` the other way round. The branch has two commits.
    fn conflicting() -> (Scratch, String) {
        let s = Scratch::repo();
        s.write("a.txt", "one\ntwo\nthree\n");
        fs::write(s.0.join("b.bin"), [0u8, 1]).unwrap();
        s.write("del.txt", "gone\n");
        s.write("mod.txt", "mod\n");
        s.git(&["add", "-A"]);
        s.git(&["commit", "-qm", "base"]);
        let main = status_of(&s.at()).unwrap().branch.unwrap();
        s.git(&["checkout", "-qb", "feature/x"]);
        s.write("a.txt", "one\nTWO-feat\nthree\n");
        fs::write(s.0.join("b.bin"), [0u8, 2]).unwrap();
        s.write("del.txt", "gone-feat\n");
        s.git(&["rm", "-q", "mod.txt"]);
        s.git(&["commit", "-qam", "feat one"]);
        s.write("k.txt", "extra\n");
        s.git(&["add", "k.txt"]);
        s.git(&["commit", "-qm", "feat two"]);
        s.git(&["checkout", "-q", &main]);
        s.write("a.txt", "one\ntwo-main\nthree\n");
        fs::write(s.0.join("b.bin"), [0u8, 3]).unwrap();
        s.git(&["rm", "-q", "del.txt"]);
        s.write("mod.txt", "mod-main\n");
        s.git(&["commit", "-qam", "main change"]);
        (s, main)
    }

    #[test]
    fn a_merge_with_conflicts_against_a_real_repository() {
        if !have_git() {
            return;
        }
        let (s, main) = conflicting();
        assert_eq!(status_of(&s.at()).unwrap().operation, None);
        let err = merge(&s.at(), "feature/x").unwrap_err();
        assert!(err.contains("Merge stopped: conflicts in 4 files") && err.contains("abort from the bar"), "{err}");

        let st = status_of(&s.at()).unwrap();
        let op = st.operation.clone().unwrap();
        assert_eq!((op.kind, op.branch.as_deref(), op.incoming.as_deref()), ("merge", Some(main.as_str()), Some("feature/x")));
        assert_eq!(op.message.as_deref(), Some("Merge branch 'feature/x'"));
        assert_eq!(st.files.iter().filter(|f| f.conflicted).count(), 4);

        // The sides: text, binary, and a side that deleted the file.
        let a = conflict_of(&s.at(), "a.txt").unwrap();
        assert_eq!(
            (a.base.text.as_deref(), a.ours.text.as_deref(), a.theirs.text.as_deref()),
            (Some("one\ntwo\nthree\n"), Some("one\ntwo-main\nthree\n"), Some("one\nTWO-feat\nthree\n"))
        );
        assert!(!a.binary && !a.too_large);
        let b = conflict_of(&s.at(), "b.bin").unwrap();
        assert!(b.binary && b.ours.present && b.ours.text.is_none());
        let d = conflict_of(&s.at(), "del.txt").unwrap();
        assert!(!d.ours.present && d.theirs.present && d.base.present);
        let m = conflict_of(&s.at(), "mod.txt").unwrap();
        assert!(m.ours.present && !m.theirs.present);
        assert!(conflict_of(&s.at(), "k.txt").is_err());

        // What each side did since they met.
        let h = conflict_history(&s.at(), 30).unwrap();
        assert_eq!((h.ours, h.theirs), (vec!["main change".to_string()], vec!["feat two".to_string(), "feat one".to_string()]));

        // Taking a side whole leaves it for the user to mark resolved; a deleting side deletes.
        conflict_take(&s.at(), "a.txt", "theirs").unwrap();
        assert_eq!(s.read("a.txt").as_deref(), Some("one\nTWO-feat\nthree\n"));
        conflict_take(&s.at(), "mod.txt", "theirs").unwrap();
        assert!(s.read("mod.txt").is_none());
        conflict_take(&s.at(), "b.bin", "ours").unwrap();
        assert_eq!(fs::read(s.0.join("b.bin")).unwrap(), vec![0u8, 3]);
        assert!(conflict_take(&s.at(), "a.txt", "mine").is_err());
        assert!(status_of(&s.at()).unwrap().files.iter().any(|f| f.path == "a.txt" && f.conflicted));
        stage(&s.at(), &["a.txt".into(), "mod.txt".into(), "b.bin".into()]).unwrap();
        // Continue waits for the rest.
        let left = operation_continue(&s.at()).unwrap_err();
        assert!(left.contains("1 file still has conflicts"), "{left}");

        // Abort puts it all back.
        assert!(operation_abort(&s.at()).unwrap().starts_with("Merge aborted"));
        let st = status_of(&s.at()).unwrap();
        assert!(st.operation.is_none() && st.files.is_empty(), "{:?}", st.files);
        assert!(operation_abort(&s.at()).is_err());

        // Merge again and finish it with a commit.
        merge(&s.at(), "feature/x").unwrap_err();
        for f in ["a.txt", "b.bin", "del.txt", "mod.txt"] {
            conflict_take(&s.at(), f, "ours").unwrap();
        }
        stage(&s.at(), &[]).unwrap();
        commit(&s.at(), "Merge branch 'feature/x'", false).unwrap();
        assert!(status_of(&s.at()).unwrap().operation.is_none());
    }

    #[test]
    fn a_rebase_cherry_pick_and_revert_against_a_real_repository() {
        if !have_git() {
            return;
        }
        let (s, main) = conflicting();
        let feat_one = s.git(&["log", "-1", "--format=%H", "feature/x~1"]).line();
        s.git(&["checkout", "-q", "feature/x"]);
        assert!(rebase(&s.at(), &main).unwrap_err().contains("Rebase stopped"));
        let op = status_of(&s.at()).unwrap().operation.unwrap();
        assert_eq!((op.kind, op.branch.as_deref(), op.incoming.as_deref()), ("rebase", Some("feature/x"), Some(main.as_str())));
        assert_eq!((op.step, op.steps, op.subject.as_deref()), (Some(1), Some(2), Some("feat one")));
        assert_eq!(op.commit.as_ref().map(String::len), Some(7));
        // Ours is the new base, theirs the commits being applied.
        let a = conflict_of(&s.at(), "a.txt").unwrap();
        assert_eq!((a.ours.text.as_deref(), a.theirs.text.as_deref()), (Some("one\ntwo-main\nthree\n"), Some("one\nTWO-feat\nthree\n")));
        let h = conflict_history(&s.at(), 30).unwrap();
        assert_eq!((h.ours, h.theirs), (vec!["main change".to_string()], vec!["feat two".to_string(), "feat one".to_string()]));

        assert!(operation_continue(&s.at()).unwrap_err().contains("still have conflicts"));
        for f in ["a.txt", "b.bin", "del.txt", "mod.txt"] {
            conflict_take(&s.at(), f, "theirs").unwrap();
        }
        stage(&s.at(), &[]).unwrap();
        // No editor waits: the second commit applies cleanly and the rebase ends.
        let done = operation_continue(&s.at()).unwrap();
        assert!(done.starts_with("Rebase finished"), "{done}");
        let st = status_of(&s.at()).unwrap();
        assert!(st.operation.is_none());
        assert_eq!(st.branch.as_deref(), Some("feature/x"));
        let subjects = |n: u32| log(&s.at(), n).unwrap().into_iter().map(|c| c.subject).collect::<Vec<_>>();
        assert_eq!(subjects(5), vec!["feat two", "feat one", "main change", "base"]);

        // Skip: rebase the original commits again, leaving out the one that conflicts.
        s.git(&["reset", "-q", "--hard", "ORIG_HEAD"]);
        rebase(&s.at(), &main).unwrap_err();
        let skipped = operation_skip(&s.at()).unwrap();
        assert!(skipped.starts_with("Rebase finished"), "{skipped}");
        assert_eq!(subjects(5), vec!["feat two", "main change", "base"]);

        // Cherry-pick: in progress, then aborted.
        s.git(&["checkout", "-q", &main]);
        assert!(!git(&s.at()).args(["cherry-pick", &feat_one]).run().unwrap().ok());
        let op = status_of(&s.at()).unwrap().operation.unwrap();
        assert_eq!((op.kind, op.subject.as_deref()), ("cherry-pick", Some("feat one")));
        assert_eq!(conflict_history(&s.at(), 30).unwrap().theirs, vec!["feat one".to_string()]);
        assert!(operation_abort(&s.at()).unwrap().starts_with("Cherry-pick aborted"));
        assert!(status_of(&s.at()).unwrap().operation.is_none());

        // Revert: a later commit on the same line makes reverting an older one conflict.
        s.write("a.txt", "one\ntwo-again\nthree\n");
        s.git(&["commit", "-qam", "again"]);
        assert!(!git(&s.at()).args(["revert", "--no-edit", "HEAD~1"]).run().unwrap().ok());
        let op = status_of(&s.at()).unwrap().operation.unwrap();
        assert_eq!((op.kind, op.subject.as_deref()), ("revert", Some("Revert \"main change\"")));
        let left: Vec<String> = status_of(&s.at()).unwrap().files.into_iter().filter(|f| f.conflicted).map(|f| f.path).collect();
        for f in &left {
            conflict_take(&s.at(), f, "ours").unwrap();
        }
        stage(&s.at(), &[]).unwrap();
        let done = operation_continue(&s.at()).unwrap();
        assert!(done.starts_with("Revert finished"), "{done}");
        assert_eq!(subjects(1), vec!["Revert \"main change\""]);
    }
}
