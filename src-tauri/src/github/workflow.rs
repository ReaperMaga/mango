//! Operations for a phase. The webview never supplies a Git command or an API route.
use super::{
    gh, gh_error, issue_number, issue_repo, run_process, At, MISSING, STDOUT_CAP, TIMEOUT,
};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::AppHandle;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    Inspect,
    Checkout {
        branch: String,
        base: String,
        start: String,
        fetch: bool,
    },
    Verify {
        branch: String,
        start: String,
        head: String,
        /// Only that `head` is checked out and builds on `start`: uncommitted work is fine.
        #[serde(default)]
        dirty: bool,
    },
    Publish {
        branch: String,
        head: String,
        /// What this run pushed there before: only that may be on the remote branch.
        #[serde(default)]
        previous: Option<String>,
    },
    Repository,
    Branch {
        branch: String,
    },
    Rules {
        branch: String,
    },
    Find {
        branch: String,
    },
    Open {
        branch: String,
        base: String,
        title: String,
        body: String,
    },
    Pull {
        number: u64,
    },
    Merge {
        number: u64,
        head: String,
    },
    Checks {
        head: String,
    },
}

pub(crate) fn hash(s: &str) -> Result<&str, String> {
    if s.len() != 40 || !s.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid commit ID.".into());
    }
    Ok(s)
}

pub(crate) fn branch_name(s: &str) -> Result<&str, String> {
    let name = crate::git::safe_ref(s)?;
    if name.len() > 200
        || name.starts_with(['/', '.'])
        || name.ends_with('/')
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-/".contains(&b))
    {
        return Err("Invalid phase branch.".into());
    }
    Ok(name)
}

pub(crate) fn dedicated(s: &str) -> Result<&str, String> {
    let name = branch_name(s)?;
    if !name.strip_prefix("feat/mango-").is_some_and(|id| {
        !id.is_empty()
            && id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
    }) {
        return Err("Expected a dedicated Mango branch.".into());
    }
    Ok(name)
}

pub(super) fn run(
    app: &AppHandle,
    path: String,
    repo: Option<String>,
    action: Action,
) -> Result<Value, String> {
    let at = match crate::vcs::env_at(app, &path) {
        Some(env) => At::Env(Box::new(env?)),
        None => At::local(&path),
    };
    if let Some(expected) = &repo {
        crate::git::check_run_origin(&at, expected)?;
    }
    use Action::*;
    if matches!(
        action,
        Inspect | Checkout { .. } | Verify { .. } | Publish { .. }
    ) {
        return crate::git::run_workflow(&at, repo.as_deref(), action);
    }
    let expected = repo.ok_or("Missing GitHub repository.")?;
    let (host, owner, name) = issue_repo(app, &path, Some(&expected))?;
    let encoded = |s: &str| branch_name(s).map(|name| name.replace('/', "%2F"));
    let (route, method, input) = match action {
        Repository => (String::new(), "GET", None),
        Branch { branch } => (format!("/branches/{}", encoded(&branch)?), "GET", None),
        Rules { branch } => (
            format!("/rules/branches/{}", encoded(&branch)?),
            "GET",
            None,
        ),
        Find { branch } => (
            format!("/pulls?state=all&head={owner}:{}", encoded(&branch)?),
            "GET",
            None,
        ),
        Open {
            branch,
            base,
            title,
            body,
        } => (
            "/pulls".into(),
            "POST",
            Some(json!({
                "head": dedicated(&branch)?, "base": branch_name(&base)?,
                "title": super::cut(&title, super::TITLE_MAX), "body": super::cut(&body, super::BODY_MAX),
            })),
        ),
        Pull { number } => (format!("/pulls/{}", issue_number(number)?), "GET", None),
        Merge { number, head } => (
            format!("/pulls/{}/merge", issue_number(number)?),
            "PUT",
            Some(json!({"sha": hash(&head)?})),
        ),
        Checks { head } => (
            format!("/commits/{}/check-runs?per_page=100", hash(&head)?),
            "GET",
            None,
        ),
        _ => return Err("Unknown workflow operation.".into()),
    };
    let mut cmd = gh(None);
    cmd.arg("api");
    if host != "github.com" {
        cmd.args(["--hostname", &host]);
    }
    cmd.arg(format!("repos/{owner}/{name}{route}"))
        .args(["--method", method]);
    if input.is_some() {
        cmd.args(["--input", "-"]);
    }
    let out = run_process(
        cmd,
        input.map(|v| v.to_string().into_bytes()),
        STDOUT_CAP,
        TIMEOUT,
        "gh",
        MISSING,
    )?;
    if !out.ok() {
        return Err(gh_error(&out, None));
    }
    serde_json::from_slice(&out.stdout).map_err(|e| format!("Unexpected GitHub response: {e}"))
}
