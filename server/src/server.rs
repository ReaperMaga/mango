//! `GET /api/server`: what this server is, and whether there is a newer release.
//!
//! The update check asks GitHub for the newest release once a day and compares; it sends nothing about this server or its
//! people, installs nothing, and `--no-update-check` turns it off.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::State;
use axum::routing::get;
use axum::{Json, Router};
use serde::Serialize;
use serde_json::{json, Value};

use crate::api::ApiResult;
use crate::auth::Caller;
use crate::state::AppState;

const VERSION: &str = env!("CARGO_PKG_VERSION");
const LATEST: &str = "https://api.github.com/repos/ReaperMaga/mango/releases/latest";
const DAY: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Update {
    latest: String,
    /// The release's page.
    url: String,
}

/// The newer release the last check found, if there is one.
#[derive(Clone, Default)]
pub struct Updates(Arc<Mutex<Option<Update>>>);

pub fn router() -> Router<AppState> {
    Router::new().route("/api/server", get(about))
}

async fn about(_: Caller, State(state): State<AppState>) -> ApiResult<Value> {
    let lore = state.lore.status();
    let update = state.updates.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    Ok(Json(json!({
        "version": VERSION,
        "publicUrl": state.config.public_url,
        "sshPublicKey": state.envs.public_key(),
        "lore": { "state": lore.state, "url": lore.url },
        "planner": { "url": format!("{}/planner", state.config.public_url) },
        "update": update,
    })))
}

/// `1.2.3`; a prerelease or anything else is not offered to anyone.
fn numbers(version: &str) -> Option<[u64; 3]> {
    let parts: Vec<u64> = version.split('.').map(|p| p.parse().ok().filter(|_| p.bytes().all(|b| b.is_ascii_digit()))).collect::<Option<_>>()?;
    parts.try_into().ok()
}

fn newer(tag: &str, than: &str) -> Option<Update> {
    let latest = tag.strip_prefix('v')?;
    // A prerelease is older than the release it leads to.
    let (own, pre) = than.split_once('-').map_or((than, false), |(v, _)| (v, true));
    let (new, own) = (numbers(latest)?, numbers(own)?);
    (new > own || pre && new == own).then(|| Update { latest: latest.into(), url: format!("https://github.com/ReaperMaga/mango/releases/tag/{tag}") })
}

async fn ask(state: &AppState) -> Result<Option<Update>, reqwest::Error> {
    let answer = state.http.get(LATEST).header("accept", "application/vnd.github+json").timeout(Duration::from_secs(20)).send().await?;
    let release: Value = answer.error_for_status()?.json().await?;
    Ok(release["tag_name"].as_str().and_then(|tag| newer(tag, VERSION)))
}

/// Look once a day, the first time a little after the start.
pub fn start(state: &AppState) {
    if !state.config.update_check {
        return;
    }
    let state = state.clone();
    tokio::spawn(async move {
        let mut wait = Duration::from_secs(30);
        loop {
            tokio::select! {
                () = state.shutdown.cancelled() => return,
                () = tokio::time::sleep(wait) => {}
            }
            wait = DAY;
            match ask(&state).await {
                Ok(found) => {
                    if let Some(u) = &found {
                        println!("Mango Server {} is out: {}", u.latest, u.url);
                    }
                    *state.updates.0.lock().unwrap_or_else(|e| e.into_inner()) = found;
                }
                // No internet is not worth more than a line.
                Err(e) => eprintln!("Could not look for a newer release: {}", e.without_url()),
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{As, Server};

    #[test]
    fn only_a_newer_release_is_offered() {
        let u = newer("v1.10.0", "1.9.3").unwrap();
        assert_eq!((u.latest.as_str(), u.url.as_str()), ("1.10.0", "https://github.com/ReaperMaga/mango/releases/tag/v1.10.0"));
        assert!(newer("v1.9.3", "1.9.3-beta.1").is_some());
        for tag in ["v1.9.3", "v1.9.2", "v0.99.0", "1.10.0", "v2.0.0-beta.1", "v2.0", "v2.0.0.0", "v+2.0.0", "v2.0.0/../x", "mobile-v3.0.0", ""] {
            assert_eq!(newer(tag, "1.9.3"), None, "{tag}");
        }
    }

    #[tokio::test]
    async fn says_what_it_is_to_those_signed_in() {
        let s = Server::new();
        assert_eq!(s.ask(&As::Nobody, "GET", "/api/server", "").await.0, 401);
        let mia = s.browser(&s.person("mia", "Mia", "member"));
        let (_, body) = s.ask(&mia, "GET", "/api/server", "").await;
        assert_eq!((&body["version"], &body["lore"]["state"], &body["update"]), (&json!(VERSION), &json!("absent"), &Value::Null));
        assert!(body["sshPublicKey"].as_str().unwrap().starts_with("ssh-ed25519 AAAA"));
    }
}
