//! Tokens, codes and passwords. Randomness is the system's, by `ring`; the database never holds a secret itself.

use std::sync::LazyLock;
use std::time::{SystemTime, UNIX_EPOCH};

use argon2::password_hash::{PasswordHasher, PasswordVerifier};
use argon2::Argon2;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use ring::rand::{SecureRandom, SystemRandom};

/// Consonants without look-alikes, as RFC 8628 suggests: no vowels, so no words either.
const CODE_LETTERS: &[u8; 20] = b"BCDFGHJKLMNPQRSTVWXZ";

pub fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0; N];
    SystemRandom::new().fill(&mut bytes).expect("the system gives random bytes");
    bytes
}

/// A secret of 32 random bytes, after a prefix that says what it is.
pub fn token(prefix: &str) -> String {
    format!("{prefix}{}", URL_SAFE_NO_PAD.encode(random::<32>()))
}

/// What the database keeps of a token. They are random, so one fast hash is enough.
pub fn hash(token: &str) -> String {
    URL_SAFE_NO_PAD.encode(ring::digest::digest(&ring::digest::SHA256, token.as_bytes()))
}

/// `per_`, `dev_` or what else is said, and 12 hex characters.
pub fn id(prefix: &str) -> String {
    random::<6>().iter().fold(prefix.to_string(), |s, b| s + &format!("{b:02x}"))
}

/// A code people type: groups of four letters.
pub fn code(groups: usize) -> String {
    let mut letters = String::new();
    while letters.len() < groups * 4 {
        // 240 is the largest multiple of 20 a byte holds: every letter is as likely.
        letters.extend(random::<16>().iter().filter(|b| **b < 240).map(|b| CODE_LETTERS[(*b % 20) as usize] as char));
    }
    let groups: Vec<&str> = (0..groups).map(|i| &letters[i * 4..i * 4 + 4]).collect();
    groups.join("-")
}

/// A typed code as [`code`] writes it: any case, with or without its dashes and spaces.
pub fn read_code(typed: &str) -> String {
    let letters: Vec<char> = typed.chars().filter(char::is_ascii_alphanumeric).take(64).map(|c| c.to_ascii_uppercase()).collect();
    letters.chunks(4).map(|c| c.iter().collect::<String>()).collect::<Vec<_>>().join("-")
}

/// Argon2id with the library's own costs (19 MiB, 2 rounds), as a PHC string.
pub fn hash_password(password: &str) -> Result<String, String> {
    Argon2::default().hash_password(password.as_bytes()).map(|h| h.to_string()).map_err(|e| format!("Could not hash a password: {e}"))
}

/// Whether the password fits. Without a hash (nobody has that handle) it takes as long and says no.
pub fn check_password(password: &str, hash: Option<&str>) -> bool {
    static NOBODY: LazyLock<String> = LazyLock::new(|| hash_password(&token("")).unwrap_or_default());
    let fits = Argon2::default().verify_password(password.as_bytes(), hash.unwrap_or(&NOBODY)).is_ok();
    fits && hash.is_some()
}
