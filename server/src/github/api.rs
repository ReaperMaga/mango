//! What Mango Server asks GitHub: who someone is, and whether they are in an organisation. Errors name what went wrong and
//! never hold a token or the secret.

use std::time::Duration;

use reqwest::{header, Client, Response, StatusCode};
use serde::{Deserialize, Serialize};

use super::Settings;
use crate::auth::now_ms;

const TIMEOUT: Duration = Duration::from_secs(8);
/// Far above any answer asked for here.
const MAX_ANSWER: usize = 256 * 1024;

/// GitHub's two addresses. Others only in tests.
pub struct Github {
    pub web: String,
    pub api: String,
}

impl Default for Github {
    fn default() -> Self {
        // A debug build may be pointed at a pretend GitHub; a release never.
        let or = |name: &str, default: &str| cfg!(debug_assertions).then(|| std::env::var(name).ok()).flatten().unwrap_or(default.into());
        Self { web: or("MANGO_TEST_GITHUB_WEB", "https://github.com"), api: or("MANGO_TEST_GITHUB_API", "https://api.github.com") }
    }
}

/// A person's GitHub token. An app with expiring tokens gives one for 8 hours and a refresh token beside it.
#[derive(Clone, Serialize, Deserialize)]
pub struct Tokens {
    pub access: String,
    pub expires_at: Option<i64>,
    pub refresh: Option<String>,
}

#[derive(Deserialize)]
pub struct User {
    pub id: i64,
    pub login: String,
    pub name: Option<String>,
}

pub enum Membership {
    Active,
    /// Not a member of any, or only asked to be one.
    None,
    /// The organisation does not let this OAuth app look.
    Blocked,
    /// GitHub does not take the token any more.
    BadToken,
    /// GitHub did not say.
    Unknown(String),
}

async fn body(mut response: Response) -> Result<Vec<u8>, String> {
    let mut all = Vec::new();
    while let Some(part) = response.chunk().await.map_err(told)? {
        if all.len() + part.len() > MAX_ANSWER {
            return Err("GitHub's answer is too long".into());
        }
        all.extend_from_slice(&part);
    }
    Ok(all)
}

fn told(e: reqwest::Error) -> String {
    format!("GitHub could not be asked: {}", e.without_url())
}

impl Github {
    /// `Ok(Err(code))` is GitHub's own refusal.
    async fn token(&self, http: &Client, form: &[(&str, &str)]) -> Result<Result<Tokens, String>, String> {
        #[derive(Deserialize)]
        struct Answer {
            access_token: Option<String>,
            expires_in: Option<i64>,
            refresh_token: Option<String>,
            error: Option<String>,
        }
        let form = url::form_urlencoded::Serializer::new(String::new()).extend_pairs(form).finish();
        let response = http
            .post(format!("{}/login/oauth/access_token", self.web))
            .header(header::ACCEPT, "application/json")
            .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
            .timeout(TIMEOUT)
            .body(form)
            .send()
            .await
            .map_err(told)?;
        let status = response.status();
        let answer: Answer = serde_json::from_slice(&body(response).await?).map_err(|_| format!("GitHub's token endpoint answered {status}"))?;
        match answer {
            Answer { error: Some(error), .. } => Ok(Err(error.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_').take(60).collect())),
            Answer { access_token: Some(access), expires_in, refresh_token, .. } if status.is_success() => {
                Ok(Ok(Tokens { access, expires_at: expires_in.map(|s| now_ms() + s.saturating_mul(1000)), refresh: refresh_token.filter(|t| !t.is_empty()) }))
            }
            _ => Err(format!("GitHub's token endpoint answered {status}")),
        }
    }

    pub(super) async fn exchange(&self, http: &Client, s: &Settings, code: &str, verifier: &str, redirect: &str) -> Result<Tokens, String> {
        let form = [
            ("client_id", s.client_id.as_str()),
            ("client_secret", s.client_secret.as_str()),
            ("code", code),
            ("redirect_uri", redirect),
            ("code_verifier", verifier),
        ];
        self.token(http, &form).await?.map_err(|code| format!("GitHub refused the sign-in: {code}"))
    }

    /// New tokens for an old refresh token; `None` when GitHub says it is spent.
    pub(super) async fn refresh(&self, http: &Client, s: &Settings, refresh: &str) -> Result<Option<Tokens>, String> {
        let form = [
            ("client_id", s.client_id.as_str()),
            ("client_secret", s.client_secret.as_str()),
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh),
        ];
        match self.token(http, &form).await? {
            Ok(tokens) => Ok(Some(tokens)),
            Err(code) if code == "bad_refresh_token" => Ok(None),
            // The app's own trouble (a changed secret, a suspended app) says nothing about the person.
            Err(code) => Err(format!("GitHub refused to renew a token: {code}")),
        }
    }

    async fn get(&self, http: &Client, path: &str, token: &str) -> Result<Response, String> {
        http.get(format!("{}{path}", self.api))
            .bearer_auth(token)
            .header(header::ACCEPT, "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .timeout(TIMEOUT)
            .send()
            .await
            .map_err(told)
    }

    pub(super) async fn user(&self, http: &Client, token: &str) -> Result<User, String> {
        let response = self.get(http, "/user", token).await?;
        if response.status() != StatusCode::OK {
            return Err(format!("GitHub answered {} when asked who someone is", response.status()));
        }
        let user: User = serde_json::from_slice(&body(response).await?).map_err(|_| "GitHub did not say who someone is".to_string())?;
        if user.id <= 0 || user.login.is_empty() || user.login.len() > 100 {
            return Err("GitHub did not say who someone is".into());
        }
        Ok(user)
    }

    /// Whether the token's person is an active member of one of `orgs`. Only a clear yes is one.
    pub(super) async fn membership(&self, http: &Client, token: &str, orgs: &[String]) -> Membership {
        let (mut blocked, mut unknown) = (false, None);
        for org in orgs {
            match self.member_of(http, token, org).await {
                Membership::None => {}
                Membership::Blocked => blocked = true,
                Membership::Unknown(e) => unknown = Some(e),
                clear => return clear,
            }
        }
        match unknown {
            Some(e) => Membership::Unknown(e),
            None if blocked => Membership::Blocked,
            None => Membership::None,
        }
    }

    async fn member_of(&self, http: &Client, token: &str, org: &str) -> Membership {
        #[derive(Deserialize)]
        struct Org {
            login: String,
        }
        #[derive(Deserialize)]
        struct Answer {
            state: String,
            organization: Org,
        }
        let response = match self.get(http, &format!("/user/memberships/orgs/{org}"), token).await {
            Ok(r) => r,
            Err(e) => return Membership::Unknown(e),
        };
        let status = response.status();
        let header = |name: &str| response.headers().get(name).and_then(|v| v.to_str().ok()).map(str::to_string);
        let limited = header("x-ratelimit-remaining").as_deref() == Some("0") || header("retry-after").is_some();
        match status {
            StatusCode::OK => match body(response).await {
                Ok(bytes) => match serde_json::from_slice::<Answer>(&bytes) {
                    Ok(a) if a.state == "active" && a.organization.login.eq_ignore_ascii_case(org) => Membership::Active,
                    // Invited but not joined yet ("pending"), or an answer nobody knows.
                    _ => Membership::None,
                },
                Err(e) => Membership::Unknown(e),
            },
            StatusCode::UNAUTHORIZED => Membership::BadToken,
            StatusCode::NOT_FOUND => Membership::None,
            StatusCode::FORBIDDEN if !limited => Membership::Blocked,
            // A redirect would mean the organisation was renamed: its old name may be someone else's soon.
            s if s.is_redirection() => Membership::None,
            _ => Membership::Unknown(format!("it answered {status}")),
        }
    }
}
