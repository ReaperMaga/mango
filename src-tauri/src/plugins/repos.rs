//! Plugin repositories the user saved (Settings > Plugins > Browse): every plugin in one is listed
//! beside the official catalog.
//!
//! Under the plugins folder:
//! - `plugin-repos.json`: the saved repositories, each with its last good scan, written atomically.
//! - `sources/<id>/`: a clone per saved repository, fetched again when its scan is older than an hour.
//!   Separate from `repos/`, which `gc_repos` keeps for installed plugins only.
//! - `sources/.tmp-<uuid>/`: a clone being made; moved into place only once it is complete.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::catalog::{CatalogSource, PluginCatalogEntry};
use super::gitops;
use super::store::{discover, is_regular_file, lock, move_dir, now_ms, read_manifest, remove_tree, write_atomic, Ctx};
use super::validate::{normalize_ref, normalize_subpath, validate_url, valid_id, MANIFEST_FILE};
use super::PluginManifest;

const FILE: &str = "plugin-repos.json";
const SCHEMA: u64 = 1;
/// A repository is fetched again once its last try is older than this.
const RESCAN_AFTER_MS: u64 = 60 * 60 * 1000;
const TAGS_MAX: usize = 10;
const TAG_LEN_MAX: usize = 32;
const DESCRIPTION_LEN_MAX: usize = 500;
/// Leftover `.tmp-` clones older than this are from an interrupted add or refresh.
const TMP_MAX_AGE: Duration = Duration::from_secs(24 * 3600);

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PluginRepo {
    pub id: String,
    pub url: String,
    #[serde(rename = "ref")]
    pub reference: Option<String>,
    pub subpath: Option<String>,
    pub added_at: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PluginRepoListing {
    pub repo: PluginRepo,
    pub entries: Vec<PluginCatalogEntry>,
    pub commit: Option<String>,
    pub scanned_at: u64,
    pub error: Option<String>,
}

/// A good scan: what the repository held at `commit`.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct Scan {
    commit: String,
    scanned_at: u64,
    entries: Vec<PluginCatalogEntry>,
}

/// One saved repository as `plugin-repos.json` holds it.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct Saved {
    #[serde(flatten)]
    repo: PluginRepo,
    scan: Option<Scan>,
    /// Unix ms of the last scan tried, good or not (what the hour is counted from).
    checked_at: u64,
    error: Option<String>,
}

impl Saved {
    fn listing(&self) -> PluginRepoListing {
        PluginRepoListing {
            repo: self.repo.clone(),
            entries: self.scan.as_ref().map(|s| s.entries.clone()).unwrap_or_default(),
            commit: self.scan.as_ref().map(|s| s.commit.clone()),
            scanned_at: self.scan.as_ref().map_or(0, |s| s.scanned_at),
            error: self.error.clone(),
        }
    }

    /// Reads one record written by this or another build; `None` when it can't be used.
    fn from_value(v: &Value) -> Option<Saved> {
        let repo: PluginRepo = serde_json::from_value(v.clone()).ok()?;
        if !valid_repo_id(&repo.id) || repo.url.trim().is_empty() {
            return None;
        }
        Some(Saved {
            repo,
            scan: v.get("scan").and_then(|s| serde_json::from_value(s.clone()).ok()),
            checked_at: v.get("checkedAt").and_then(Value::as_u64).unwrap_or(0),
            error: v.get("error").and_then(Value::as_str).map(str::to_string),
        })
    }
}

/// Ids are Mango's own (a uuid), but they name a folder: check them anyway.
fn valid_repo_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric())
}

/// What makes two saved repositories the same one.
fn same_key(url: &str, reference: Option<&str>, subpath: Option<&str>) -> (String, String, String) {
    let u = url.trim().trim_end_matches('/');
    let u = u.strip_suffix(".git").unwrap_or(u).trim_end_matches('/');
    (u.to_ascii_lowercase(), reference.unwrap_or("").to_string(), subpath.unwrap_or("").to_string())
}

impl Ctx {
    fn repos_file(&self) -> PathBuf {
        self.base.join(FILE)
    }
    fn sources_root(&self) -> PathBuf {
        self.base.join("sources")
    }

    /// The saved list; a missing or unreadable file is an empty list (a corrupt one is set aside once).
    fn load_repos(&self) -> Vec<Saved> {
        let file = self.repos_file();
        let Ok(bytes) = fs::read(&file) else {
            return Vec::new();
        };
        let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes);
        let parsed = serde_json::from_slice::<Value>(bytes).ok();
        let items = parsed.as_ref().and_then(|v| {
            (v.get("schema").and_then(Value::as_u64) == Some(SCHEMA)).then(|| v.get("repos")?.as_array())?
        });
        let Some(items) = items else {
            let backup = self.base.join(format!("{FILE}.corrupt"));
            if !backup.exists() {
                let _ = fs::copy(&file, &backup);
            }
            return Vec::new();
        };
        let mut out: Vec<Saved> = Vec::new();
        for s in items.iter().filter_map(Saved::from_value) {
            if !out.iter().any(|o| o.repo.id == s.repo.id) {
                out.push(s);
            }
        }
        out
    }

    fn save_repos(&self, repos: &[Saved]) -> Result<(), String> {
        fs::create_dir_all(&self.base)
            .map_err(|e| format!("Could not create the plugins folder {}: {e}", self.base.display()))?;
        let json = serde_json::to_vec_pretty(&serde_json::json!({ "schema": SCHEMA, "repos": repos }))
            .map_err(|e| format!("Could not save the plugin repositories: {e}"))?;
        write_atomic(&self.repos_file(), &json)
    }

    /// The saved repositories with their plugins, each scanned again when its last try is older
    /// than an hour (or `force`). A repository that can't be reached keeps its last scan.
    pub fn repos(&self, force: bool, progress: &dyn Fn(&str)) -> Result<Vec<PluginRepoListing>, String> {
        let _g = lock(&self.sources);
        let mut repos = self.load_repos();
        let now = now_ms();
        let mut changed = false;
        for saved in repos.iter_mut() {
            if !force && now.saturating_sub(saved.checked_at) < RESCAN_AFTER_MS {
                continue;
            }
            changed = true;
            saved.checked_at = now;
            match self.rescan(&saved.repo, progress) {
                Ok(scan) => {
                    saved.scan = Some(scan);
                    saved.error = None;
                }
                Err(e) => saved.error = Some(e),
            }
        }
        if changed {
            self.save_repos(&repos)?;
        }
        self.prune_sources(&repos);
        Ok(repos.iter().map(Saved::listing).collect())
    }

    /// Saves a repository after scanning it: refused when it holds no valid plugin or is saved already.
    pub fn repo_add(
        &self,
        url: &str,
        reference: Option<&str>,
        subpath: Option<&str>,
        progress: &dyn Fn(&str),
    ) -> Result<PluginRepoListing, String> {
        let url = validate_url(url, cfg!(test))?;
        let reference = normalize_ref(reference)?;
        let subpath = match subpath.map(normalize_subpath).transpose()? {
            Some(s) if !s.is_empty() => Some(s),
            _ => None,
        };
        let key = same_key(&url, reference.as_deref(), subpath.as_deref());
        let duplicate = |repos: &[Saved]| {
            repos.iter().any(|s| same_key(&s.repo.url, s.repo.reference.as_deref(), s.repo.subpath.as_deref()) == key)
        };
        let already = || {
            let mut what = url.clone();
            if let Some(r) = &reference {
                what.push_str(&format!(" at {r}"));
            }
            if let Some(s) = &subpath {
                what.push_str(&format!(" (folder {s})"));
            }
            format!("{what} is saved already")
        };
        {
            let _g = lock(&self.sources);
            if duplicate(&self.load_repos()) {
                return Err(already());
            }
        }

        // Cloned and scanned outside the lock (listing others need not wait), in a folder of its own.
        let root = self.sources_root();
        fs::create_dir_all(&root).map_err(|e| format!("Could not create {}: {e}", root.display()))?;
        let tmp = root.join(format!(".tmp-{}", uuid::Uuid::new_v4().simple()));
        let scanned = gitops::clone(&url, reference.as_deref(), &tmp, progress).and_then(|()| {
            let commit = gitops::head(&tmp)?;
            scan_tree(&tmp, &url, reference.as_deref(), subpath.as_deref(), &commit)
        });
        let scan = match scanned {
            Ok(scan) => scan,
            Err(e) => {
                let _ = remove_tree(&tmp);
                return Err(e);
            }
        };

        let _g = lock(&self.sources);
        let mut repos = self.load_repos();
        if duplicate(&repos) {
            let _ = remove_tree(&tmp);
            return Err(already());
        }
        let id = uuid::Uuid::new_v4().simple().to_string();
        let mut scan = scan;
        for e in scan.entries.iter_mut() {
            e.repo = Some(id.clone());
        }
        let dest = root.join(&id);
        if let Err(e) = move_dir(&tmp, &dest) {
            let _ = remove_tree(&tmp);
            return Err(e);
        }
        let now = now_ms();
        let saved = Saved {
            repo: PluginRepo { id, url, reference, subpath, added_at: now },
            scan: Some(scan),
            checked_at: now,
            error: None,
        };
        let listing = saved.listing();
        repos.push(saved);
        if let Err(e) = self.save_repos(&repos) {
            let _ = remove_tree(&dest);
            return Err(e);
        }
        Ok(listing)
    }

    /// Forgets a saved repository and deletes its clone. Plugins installed from it stay.
    pub fn repo_remove(&self, id: &str) -> Result<(), String> {
        let _g = lock(&self.sources);
        let mut repos = self.load_repos();
        let i = repos
            .iter()
            .position(|s| s.repo.id == id)
            .ok_or("That plugin repository is not saved (any more); reload the list")?;
        let removed = repos.remove(i);
        self.save_repos(&repos)?;
        if valid_repo_id(&removed.repo.id) {
            let clone = self.sources_root().join(&removed.repo.id);
            remove_tree(&clone).map_err(|e| {
                format!("Removed the repository, but could not delete its copy in {}: {e}", clone.display())
            })?;
        }
        Ok(())
    }

    /// Fetches a saved repository's clone (cloning it again when it is missing) and scans it.
    /// Call with `sources` held.
    fn rescan(&self, repo: &PluginRepo, progress: &dyn Fn(&str)) -> Result<Scan, String> {
        // Stored values passed these checks when saved; check again anyway.
        let url = validate_url(&repo.url, cfg!(test))?;
        let reference = normalize_ref(repo.reference.as_deref())?;
        let subpath = match repo.subpath.as_deref().map(normalize_subpath).transpose()? {
            Some(s) if !s.is_empty() => Some(s),
            _ => None,
        };
        if !valid_repo_id(&repo.id) {
            return Err("This saved repository has an invalid id; remove it and add it again".into());
        }
        progress(&format!("Checking {url}"));
        let root = self.sources_root();
        let dir = root.join(&repo.id);
        let commit = if dir.join(".git").exists() {
            let commit = self.latest(&dir, reference.as_deref(), progress)?;
            gitops::reset_to(&dir, &commit)?;
            commit
        } else {
            fs::create_dir_all(&root).map_err(|e| format!("Could not create {}: {e}", root.display()))?;
            let tmp = root.join(format!(".tmp-{}", uuid::Uuid::new_v4().simple()));
            if let Err(e) = gitops::clone(&url, reference.as_deref(), &tmp, progress) {
                let _ = remove_tree(&tmp);
                return Err(e);
            }
            if dir.exists() {
                remove_tree(&dir).map_err(|e| format!("Could not clear {}: {e}", dir.display()))?;
            }
            move_dir(&tmp, &dir)?;
            gitops::head(&dir)?
        };
        let mut scan = scan_tree(&dir, &url, reference.as_deref(), subpath.as_deref(), &commit)?;
        for e in scan.entries.iter_mut() {
            e.repo = Some(repo.id.clone());
        }
        Ok(scan)
    }

    /// Deletes clones of repositories no longer saved and old leftovers of interrupted clones.
    /// Call with `sources` held (an add's own `.tmp-` clone is younger than a day).
    fn prune_sources(&self, repos: &[Saved]) {
        let Ok(entries) = fs::read_dir(self.sources_root()) else {
            return;
        };
        let now = SystemTime::now();
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let stale = if name.starts_with(".tmp-") {
                let t = e.metadata().and_then(|m| m.modified()).unwrap_or(SystemTime::UNIX_EPOCH);
                now.duration_since(t).map(|d| d > TMP_MAX_AGE).unwrap_or(false)
            } else {
                !repos.iter().any(|s| s.repo.id == name)
            };
            if stale {
                let _ = remove_tree(&e.path());
            }
        }
    }
}

/// Every valid plugin in a checkout (under `subpath` when given), as catalog entries without `repo`.
fn scan_tree(
    checkout: &Path,
    url: &str,
    reference: Option<&str>,
    subpath: Option<&str>,
    commit: &str,
) -> Result<Scan, String> {
    let root = match subpath {
        Some(sub) => {
            let dir = checkout.join(sub);
            if !fs::symlink_metadata(&dir).map(|m| m.is_dir()).unwrap_or(false) {
                return Err(format!("{url} has no folder \"{sub}\""));
            }
            dir
        }
        None => checkout.to_path_buf(),
    };
    let found = discover(&root);
    let where_ = match subpath {
        Some(sub) => format!("the folder \"{sub}\" of {url}"),
        None => url.to_string(),
    };
    if found.is_empty() {
        return Err(format!("{where_} holds no {MANIFEST_FILE}, so it has no Mango plugin"));
    }
    let mut entries: Vec<PluginCatalogEntry> = Vec::new();
    let mut problems = Vec::new();
    for rel in found {
        let folder = match (subpath, rel.is_empty()) {
            (Some(sub), true) => sub.to_string(),
            (Some(sub), false) => format!("{sub}/{rel}"),
            (None, _) => rel,
        };
        let dir = if folder.is_empty() { checkout.to_path_buf() } else { checkout.join(&folder) };
        let file = if folder.is_empty() { MANIFEST_FILE.to_string() } else { format!("{folder}/{MANIFEST_FILE}") };
        if !is_regular_file(&dir.join(MANIFEST_FILE)) {
            continue;
        }
        match read_manifest(&dir, &file) {
            Ok(m) if !valid_id(&m.id) => problems.push(format!("{file}: the id \"{}\" is not valid", m.id)),
            Ok(m) if entries.iter().any(|e| e.id == m.id) => {
                problems.push(format!("{file}: the id \"{}\" is used by another plugin here", m.id))
            }
            Ok(m) => entries.push(entry(m, url, reference, (!folder.is_empty()).then_some(folder))),
            Err(e) => problems.push(e),
        }
    }
    if entries.is_empty() {
        return Err(format!("No valid plugin found in {where_}:\n{}", problems.join("\n")));
    }
    Ok(Scan { commit: commit.to_string(), scanned_at: now_ms(), entries })
}

fn entry(m: PluginManifest, url: &str, reference: Option<&str>, folder: Option<String>) -> PluginCatalogEntry {
    let tags = m
        .extra
        .get("tags")
        .and_then(Value::as_array)
        .map(|a| {
            let mut out: Vec<String> = Vec::new();
            for t in a.iter().filter_map(Value::as_str).map(str::trim) {
                if !t.is_empty() && t.chars().count() <= TAG_LEN_MAX && !out.iter().any(|o| o == t) {
                    out.push(t.to_string());
                }
                if out.len() >= TAGS_MAX {
                    break;
                }
            }
            out
        })
        .unwrap_or_default();
    let icon = m
        .extra
        .get("icon")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 64 && s.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-'))
        .map(str::to_string);
    let description: String =
        m.description.as_deref().map(str::trim).unwrap_or("").chars().take(DESCRIPTION_LEN_MAX).collect();
    PluginCatalogEntry {
        id: m.id,
        name: m.name,
        description,
        author: m.author.as_deref().map(str::trim).unwrap_or("").to_string(),
        version: m.version,
        tags,
        official: false,
        homepage: m.homepage.map(|h| h.trim().to_string()).filter(|h| !h.is_empty()),
        icon,
        source: CatalogSource { url: url.to_string(), reference: reference.map(str::to_string), subpath: folder },
        min_app_version: m.min_app_version,
        repo: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(tag: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("mango-plugin-repos-{tag}-{}", uuid::Uuid::new_v4().simple()));
            fs::create_dir_all(&dir).unwrap();
            TempDir(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = remove_tree(&self.0);
        }
    }

    fn git(dir: &Path, args: &[&str]) -> String {
        let mut cmd = std::process::Command::new(crate::bin::git());
        crate::bin::hide_console(&mut cmd);
        let out = cmd
            .args(["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"])
            .arg("-C")
            .arg(dir)
            .args(args)
            .output()
            .expect("git runs");
        assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    fn write_plugin(dir: &Path, manifest: &str) {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join(MANIFEST_FILE), manifest).unwrap();
        fs::write(dir.join("main.js"), "export function activate() {}").unwrap();
    }

    /// A mono repository: two plugins under `plugins/`, one under `extra/`, one broken.
    fn origin(t: &TempDir) -> (PathBuf, String) {
        let origin = t.0.join("origin");
        fs::create_dir_all(&origin).unwrap();
        git(&origin, &["init", "--quiet", "--initial-branch=main"]);
        write_plugin(
            &origin.join("plugins/alpha"),
            r#"{"id":"alpha","name":"Alpha","version":"1.0.0","description":" Does a ","author":"Ann",
                "tags":[" one ","two","",3,"two"],"icon":"git-branch","homepage":"https://example.com"}"#,
        );
        write_plugin(&origin.join("plugins/beta"), r#"{"id":"beta","name":"Beta","version":"2.0.0","icon":"Bad Icon"}"#);
        write_plugin(&origin.join("extra/gamma"), r#"{"id":"gamma","name":"Gamma","version":"0.1.0"}"#);
        write_plugin(&origin.join("plugins/broken"), r#"{"id":"Broken!","name":"x","version":"1"}"#);
        git(&origin, &["add", "-A"]);
        git(&origin, &["commit", "--quiet", "-m", "first"]);
        let url = origin.to_string_lossy().into_owned();
        (origin, url)
    }

    #[test]
    fn add_list_refresh_remove() {
        let t = TempDir::new("flow");
        let (origin, url) = origin(&t);
        let ctx = Ctx::new(t.0.join("store"));
        let lines = RefCell::new(0usize);
        let progress = |_: &str| *lines.borrow_mut() += 1;

        assert!(ctx.repos(false, &progress).unwrap().is_empty());
        assert!(ctx.repo_add("ext::sh", None, None, &progress).is_err());
        assert!(ctx.repo_add(&url, None, Some("../x"), &progress).is_err());

        // The whole repository: every valid plugin, the broken one left out.
        let all = ctx.repo_add(&url, None, None, &progress).unwrap();
        let ids: Vec<&str> = all.entries.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, vec!["gamma", "alpha", "beta"]);
        assert!(all.error.is_none() && all.commit.is_some() && all.scanned_at > 0);
        let alpha = &all.entries[1];
        assert_eq!(alpha.source.subpath.as_deref(), Some("plugins/alpha"));
        assert_eq!(alpha.source.url, url);
        assert_eq!(alpha.repo.as_deref(), Some(all.repo.id.as_str()));
        assert!(!alpha.official);
        assert_eq!(alpha.description, "Does a");
        assert_eq!(alpha.author, "Ann");
        assert_eq!(alpha.tags, vec!["one", "two"]);
        assert_eq!(alpha.icon.as_deref(), Some("git-branch"));
        assert_eq!(alpha.homepage.as_deref(), Some("https://example.com"));
        assert!(all.entries[2].icon.is_none());
        let json = serde_json::to_value(&all).unwrap();
        assert_eq!(json["entries"][0]["repo"], all.repo.id.as_str());
        assert!(json["repo"]["ref"].is_null() && json["repo"]["addedAt"].is_u64());
        assert!(t.0.join("store/sources").join(&all.repo.id).join(".git").exists());

        // The same repository again is refused, also written a little differently.
        let dup = ctx.repo_add(&format!("{url}/"), Some(" "), Some("./"), &progress).unwrap_err();
        assert!(dup.contains("saved already"), "{dup}");

        // A folder limits it; a folder without plugins is refused, so is a missing one.
        let sub = ctx.repo_add(&url, Some("main"), Some("plugins/"), &progress).unwrap();
        assert_eq!(sub.repo.subpath.as_deref(), Some("plugins"));
        let ids: Vec<&str> = sub.entries.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, vec!["alpha", "beta"]);
        assert_eq!(sub.entries[1].source.subpath.as_deref(), Some("plugins/beta"));
        assert_eq!(sub.entries[1].source.reference.as_deref(), Some("main"));
        let one = ctx.repo_add(&url, None, Some("extra/gamma"), &progress).unwrap();
        assert_eq!(one.entries.len(), 1);
        assert_eq!(one.entries[0].source.subpath.as_deref(), Some("extra/gamma"));
        assert!(ctx.repo_add(&url, None, Some("plugins/broken"), &progress).unwrap_err().contains("No valid plugin"));
        assert!(ctx.repo_add(&url, None, Some("nowhere"), &progress).unwrap_err().contains("no folder"));
        assert_eq!(fs::read_dir(t.0.join("store/sources")).unwrap().count(), 3, "no leftover clones");

        // Fresh scans are not fetched again; forced ones see a new commit.
        let listed = ctx.repos(false, &progress).unwrap();
        assert_eq!(listed.len(), 3);
        assert_eq!(listed[0].repo, all.repo);
        write_plugin(&origin.join("plugins/delta"), r#"{"id":"delta","name":"Delta","version":"1.0.0"}"#);
        git(&origin, &["add", "-A"]);
        git(&origin, &["commit", "--quiet", "-m", "delta"]);
        let second = git(&origin, &["rev-parse", "HEAD"]);
        assert_eq!(ctx.repos(false, &progress).unwrap()[1].entries.len(), 2);
        let listed = ctx.repos(true, &progress).unwrap();
        assert_eq!(listed[1].entries.len(), 3);
        assert_eq!(listed[1].commit.as_deref(), Some(second.as_str()));

        // A missing clone is cloned again.
        remove_tree(&t.0.join("store/sources").join(&sub.repo.id)).unwrap();
        let listed = ctx.repos(true, &progress).unwrap();
        assert!(listed[1].error.is_none() && listed[1].entries.len() == 3, "{:?}", listed[1].error);

        // When the repository can't be reached, the last scan stays with the reason.
        remove_tree(&origin).unwrap();
        remove_tree(&t.0.join("store/sources").join(&one.repo.id)).unwrap();
        let listed = ctx.repos(true, &progress).unwrap();
        assert!(listed.iter().all(|l| l.error.is_some()), "{listed:?}");
        assert_eq!(listed[0].entries.len(), 4, "the last good scan, delta included");
        assert_eq!(listed[1].commit.as_deref(), Some(second.as_str()));
        assert_eq!(listed[2].entries[0].id, "gamma");
        // Still there after a reload, and not tried again within the hour.
        let again = ctx.repos(false, &progress).unwrap();
        assert!(again[2].error.is_some() && again[2].entries.len() == 1);

        // Remove: gone from the list with its clone, the others stay.
        ctx.repo_remove(&sub.repo.id).unwrap();
        assert!(!t.0.join("store/sources").join(&sub.repo.id).exists());
        assert!(ctx.repo_remove(&sub.repo.id).unwrap_err().contains("not saved"));
        assert!(ctx.repo_remove("../../etc").is_err());
        let ids: Vec<String> = ctx.repos(false, &progress).unwrap().into_iter().map(|l| l.repo.id).collect();
        assert_eq!(ids, vec![all.repo.id.clone(), one.repo.id.clone()]);
        assert!(*lines.borrow() > 0, "progress was reported");
    }

    #[test]
    fn bad_file_tolerated() {
        let t = TempDir::new("bad");
        let ctx = Ctx::new(t.0.clone());
        let progress = |_: &str| {};
        fs::write(t.0.join(FILE), "{ not json").unwrap();
        assert!(ctx.repos(false, &progress).unwrap().is_empty());
        assert!(t.0.join(format!("{FILE}.corrupt")).exists());
        fs::write(t.0.join(FILE), r#"{"schema":9,"repos":[]}"#).unwrap();
        assert!(ctx.repos(false, &progress).unwrap().is_empty());
        fs::write(t.0.join(FILE), r#"[1,2]"#).unwrap();
        assert!(ctx.repos(false, &progress).unwrap().is_empty());

        // Unusable records are skipped, a broken scan is read as none, the rest kept.
        let now = now_ms();
        fs::write(
            t.0.join(FILE),
            format!(
                r#"{{"schema":1,"repos":[
                    {{"id":"../x","url":"https://h/a","ref":null,"subpath":null,"addedAt":1}},
                    {{"id":"abc","url":"https://h/b","ref":null,"subpath":null,"addedAt":2,"checkedAt":{now},
                      "scan":{{"commit":"c","scannedAt":5,"entries":"nope"}},"error":"offline","future":true}},
                    {{"id":"abc","url":"https://h/c","ref":null,"subpath":null,"addedAt":3}},
                    {{"url":"https://h/d"}}
                ]}}"#
            ),
        )
        .unwrap();
        let listed = ctx.repos(false, &progress).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].repo.url, "https://h/b");
        assert!(listed[0].entries.is_empty() && listed[0].commit.is_none() && listed[0].scanned_at == 0);
        assert_eq!(listed[0].error.as_deref(), Some("offline"));
    }
}
