//! The key tokens are signed with: `oidc/key.pem` in the data folder, made when first needed. After [`rotate`] the old public
//! key stays published until every token it signed has run out.
//!
//! Read from the disk each time: it is asked for a few times an hour, and a key rotated on the command line counts at once.

use std::path::Path;
use std::sync::Mutex;

use jsonwebtoken::jwk::{Jwk, JwkSet, PublicKeyUse, ThumbprintHash};
use jsonwebtoken::{Algorithm, EncodingKey, Header};
use ring::rand::SystemRandom;
use ring::signature::{EcdsaKeyPair, ECDSA_P256_SHA256_FIXED_SIGNING};
use serde::{Deserialize, Serialize};

use crate::auth::now_ms;
use crate::files::{private_dir, write_private};

/// Far longer than a token lives.
const PUBLISHED_AFTER_MS: i64 = 24 * 60 * 60 * 1000;

/// Two requests at once must not each make a key.
static MAKING: Mutex<()> = Mutex::new(());

pub struct Signer {
    key: EncodingKey,
    jwk: Jwk,
}

#[derive(Serialize, Deserialize)]
struct Retired {
    jwk: Jwk,
    until: i64,
}

impl Signer {
    fn read(pem: &[u8]) -> Result<Self, String> {
        let bad = |e: jsonwebtoken::errors::Error| format!("The signing key can't be used: {e}");
        let key = EncodingKey::from_ec_pem(pem).map_err(bad)?;
        let mut jwk = Jwk::from_encoding_key(&key, Algorithm::ES256).map_err(bad)?;
        jwk.common.key_id = Some(jwk.thumbprint(ThumbprintHash::SHA256).map_err(bad)?);
        jwk.common.public_key_use = Some(PublicKeyUse::Signature);
        Ok(Self { key, jwk })
    }

    /// An access token (RFC 9068).
    pub fn sign(&self, claims: &serde_json::Value) -> Result<String, String> {
        let mut header = Header::new(Algorithm::ES256);
        header.typ = Some("at+jwt".into());
        header.kid = self.jwk.common.key_id.clone();
        jsonwebtoken::encode(&header, claims, &self.key).map_err(|e| format!("Could not sign a token: {e}"))
    }
}

fn make(data_dir: &Path) -> Result<Signer, String> {
    let dir = data_dir.join("oidc");
    private_dir(&dir)?;
    let der = EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &SystemRandom::new()).map_err(|_| "Could not make a signing key.")?;
    let pem = pem(der.as_ref());
    let signer = Signer::read(pem.as_bytes())?;
    write_private(&dir.join("key.pem"), pem.as_bytes())?;
    Ok(signer)
}

fn pem(der: &[u8]) -> String {
    use base64::Engine;
    let text = base64::engine::general_purpose::STANDARD.encode(der);
    let lines: Vec<&str> = (0..text.len()).step_by(64).map(|i| &text[i..text.len().min(i + 64)]).collect();
    format!("-----BEGIN PRIVATE KEY-----\n{}\n-----END PRIVATE KEY-----\n", lines.join("\n"))
}

/// The key in use.
pub fn signer(data_dir: &Path) -> Result<Signer, String> {
    let _one = MAKING.lock().unwrap_or_else(|e| e.into_inner());
    let file = data_dir.join("oidc/key.pem");
    match std::fs::read(&file) {
        Ok(pem) => Signer::read(&pem),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => make(data_dir),
        Err(e) => Err(format!("Could not read {}: {e}", file.display())),
    }
}

fn retired(data_dir: &Path) -> Vec<Retired> {
    let read = std::fs::read(data_dir.join("oidc/retired.json")).ok();
    let mut all: Vec<Retired> = read.and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    all.retain(|r| r.until > now_ms());
    all
}

/// Every public key a token may still be signed with.
pub fn published(data_dir: &Path) -> Result<JwkSet, String> {
    let mut keys = vec![signer(data_dir)?.jwk];
    for old in retired(data_dir) {
        if keys.iter().all(|k| k.common.key_id != old.jwk.common.key_id) {
            keys.push(old.jwk);
        }
    }
    Ok(JwkSet { keys })
}

/// Sign with a new key from now on. Lore's server fetches it when it meets the first token signed with it.
pub fn rotate(data_dir: &Path) -> Result<(), String> {
    let old = signer(data_dir)?;
    let mut all = retired(data_dir);
    all.push(Retired { jwk: old.jwk, until: now_ms() + PUBLISHED_AFTER_MS });
    let _one = MAKING.lock().unwrap_or_else(|e| e.into_inner());
    let text = serde_json::to_vec_pretty(&all).map_err(|e| e.to_string())?;
    write_private(&data_dir.join("oidc/retired.json"), &text)?;
    make(data_dir).map(|_| ())
}
