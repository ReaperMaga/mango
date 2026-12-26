//! Adding the record at Cloudflare, with a token the person made for it. The token stays in this process's memory: it is never
//! written, logged or part of an error.

use std::net::IpAddr;
use std::time::Duration;

use reqwest::header::{HeaderValue, AUTHORIZATION};
use reqwest::{Client, Method, StatusCode};
use serde::Deserialize;
use serde_json::{json, Value};

const TIMEOUT: Duration = Duration::from_secs(15);

/// Where someone sees and deletes their tokens.
pub const TOKENS: &str = "https://dash.cloudflare.com/profile/api-tokens";

/// Cloudflare's page for a new token, with the permissions filled in. It can't fill in the zone or when the token runs out.
pub fn token_link() -> String {
    let permissions = r#"[{"key":"zone","type":"read"},{"key":"dns","type":"edit"}]"#;
    let query = url::form_urlencoded::Serializer::new(String::new())
        .extend_pairs([("permissionGroupKeys", permissions), ("accountId", "*"), ("zoneId", "all"), ("name", "Mango Server setup")])
        .finish();
    // Its page reads `+` as a plus.
    format!("{TOKENS}?{}", query.replace('+', "%20"))
}

/// Something typed that can be a token at all, so nothing else is ever sent.
pub fn looks_like_token(text: &str) -> bool {
    (20..=200).contains(&text.len()) && text.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Zone {
    pub id: String,
    pub name: String,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Record {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub content: String,
    #[serde(default)]
    pub proxied: bool,
}

/// What it takes for a name to lead here.
#[derive(Debug, PartialEq)]
pub enum Change {
    /// It does already.
    None,
    Add,
    /// These say something else, and have to go or change.
    Replace(Vec<Record>),
}

fn kind(address: IpAddr) -> &'static str {
    if address.is_ipv4() { "A" } else { "AAAA" }
}

/// `records`: everything the name has. Only what decides where it leads is looked at, never its mail or text records.
pub fn change(records: &[Record], address: IpAddr) -> Change {
    let leading: Vec<Record> = records.iter().filter(|r| matches!(r.kind.as_str(), "A" | "AAAA" | "CNAME")).cloned().collect();
    match &leading[..] {
        [] => Change::Add,
        [r] if r.kind == kind(address) && r.content.parse() == Ok(address) && !r.proxied => Change::None,
        _ => Change::Replace(leading),
    }
}

/// When the token stops working, as Cloudflare says it.
#[derive(Debug, PartialEq)]
pub enum Expiry {
    On(String),
    Never,
    Unknown,
}

pub struct Cloudflare {
    api: String,
    http: Client,
    bearer: HeaderValue,
}

impl Cloudflare {
    pub fn new(api: String, http: Client, token: &str) -> Result<Self, String> {
        let mut bearer = HeaderValue::from_str(&format!("Bearer {token}")).map_err(|_| "That is not a Cloudflare token.".to_string())?;
        bearer.set_sensitive(true);
        Ok(Self { api, http, bearer })
    }

    async fn ask(&self, method: Method, path: &str, body: Option<Value>) -> Result<Value, String> {
        #[derive(Deserialize)]
        struct Answer {
            success: bool,
            #[serde(default)]
            errors: Vec<Problem>,
            #[serde(default)]
            result: Value,
        }
        #[derive(Deserialize)]
        struct Problem {
            #[serde(default)]
            code: u32,
            message: String,
        }
        let mut request = self.http.request(method, format!("{}{path}", self.api)).header(AUTHORIZATION, self.bearer.clone()).timeout(TIMEOUT);
        if let Some(body) = body {
            request = request.json(&body);
        }
        let response = request.send().await.map_err(|e| format!("Cloudflare could not be asked: {}", e.without_url()))?;
        let status = response.status();
        let answer = response.json::<Answer>().await.map_err(|_| format!("Cloudflare answered {status}."))?;
        if answer.success && status.is_success() {
            return Ok(answer.result);
        }
        // 6003: it could not even be a token ("Invalid request headers").
        if matches!(status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) || answer.errors.iter().any(|p| p.code == 6003) {
            return Err("Cloudflare does not take this token: it may have run out, or lacks the permission to edit DNS for this domain.".into());
        }
        let said: String = answer.errors.first().map(|p| p.message.chars().filter(|c| !c.is_control()).take(200).collect()).unwrap_or_default();
        Err(if said.is_empty() { format!("Cloudflare answered {status}.") } else { format!("Cloudflare says: {said}") })
    }

    /// The zone `domain` is in, as far as the token can see: `mango.example.com` is in `example.com`'s.
    pub async fn zone(&self, domain: &str) -> Result<Option<Zone>, String> {
        let mut name = domain;
        while name.contains('.') {
            let found = self.ask(Method::GET, &format!("/zones?name={name}"), None).await?;
            let zones: Vec<Zone> = serde_json::from_value(found).map_err(|_| "Cloudflare's list of domains could not be read.")?;
            if let Some(zone) = zones.into_iter().find(|z| z.name == name && is_id(&z.id)) {
                return Ok(Some(zone));
            }
            name = name.split_once('.').map_or("", |(_, rest)| rest);
        }
        Ok(None)
    }

    pub async fn records(&self, zone: &Zone, domain: &str) -> Result<Vec<Record>, String> {
        let found = self.ask(Method::GET, &format!("/zones/{}/dns_records?name={domain}", zone.id), None).await?;
        serde_json::from_value(found).map_err(|_| "Cloudflare's list of records could not be read.".into())
    }

    /// Make `domain` lead to `address`, past Cloudflare's own proxy: it would keep the certificate and Lore from working.
    /// Of what is there, only the records in `old` are touched.
    pub async fn point(&self, zone: &Zone, domain: &str, address: IpAddr, old: &[Record]) -> Result<(), String> {
        let record = json!({ "type": kind(address), "name": domain, "content": address.to_string(), "ttl": 1, "proxied": false });
        if old.is_empty() {
            return self.ask(Method::POST, &format!("/zones/{}/dns_records", zone.id), Some(record)).await.map(|_| ());
        }
        // In one go at Cloudflare, so the name is never left with nothing.
        let kept = old.iter().find(|r| r.kind == kind(address));
        let deletes: Vec<Value> = old.iter().filter(|r| Some(&r.id) != kept.map(|k| &k.id)).map(|r| json!({ "id": r.id })).collect();
        let mut body = json!({ "deletes": deletes });
        match kept {
            Some(k) => {
                let mut patch = record;
                patch["id"] = json!(k.id);
                body["patches"] = json!([patch]);
            }
            None => body["posts"] = json!([record]),
        }
        self.ask(Method::POST, &format!("/zones/{}/dns_records/batch", zone.id), Some(body)).await.map(|_| ())
    }

    pub async fn expiry(&self) -> Expiry {
        match self.ask(Method::GET, "/user/tokens/verify", None).await {
            Ok(token) => match token["expires_on"].as_str() {
                Some(day) if day.len() >= 10 && day.bytes().take(10).all(|b| b.is_ascii_digit() || b == b'-') => Expiry::On(day[..10].to_string()),
                Some(_) => Expiry::Unknown,
                None => Expiry::Never,
            },
            Err(_) => Expiry::Unknown,
        }
    }
}

/// It becomes part of a path.
fn is_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric())
}
