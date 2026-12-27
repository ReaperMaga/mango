//! How often something may be tried. In memory: a restart forgets it, which is a wait of seconds given away.

use std::collections::HashMap;
use std::net::{IpAddr, Ipv6Addr};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use axum::http::StatusCode;
use tokio::sync::Semaphore;

use super::secrets;
use crate::api::ApiError;

/// So many tries at once, and one more every so often.
#[derive(Clone, Copy)]
pub struct Rate {
    burst: f64,
    every: Duration,
}

const fn rate(burst: u32, every_s: u64) -> Rate {
    Rate { burst: burst as f64, every: Duration::from_secs(every_s) }
}

const LOGIN_ADDRESS: Rate = rate(10, 30);
const LOGIN_ACCOUNT: Rate = rate(20, 60);
/// What an address has for one account after everyone else used up [`LOGIN_ACCOUNT`]: whoever guesses at an account from
/// many places slows everyone down, but never keeps its owner out.
const LOGIN_OWN: Rate = rate(2, 300);
pub const SETUP: Rate = rate(10, 60);
pub const INVITE: Rate = rate(20, 30);
pub const DEVICE_START: Rate = rate(20, 15);
/// Wrong device codes, per person and per address.
pub const USER_CODE: Rate = rate(10, 60);
/// Wrong current passwords of someone signed in.
pub const OWN_PASSWORD: Rate = rate(10, 60);

/// Above this many counters, those that are full again are dropped, then the ones unused for longest.
const MAX_COUNTERS: usize = 20_000;

struct Bucket {
    left: f64,
    at: Instant,
    rate: Rate,
}

impl Bucket {
    fn fill(&mut self, now: Instant) {
        let earned = now.duration_since(self.at).as_secs_f64() / self.rate.every.as_secs_f64();
        self.left = (self.left + earned).min(self.rate.burst);
        self.at = now;
    }
}

/// How much more a /48 may try than one /64 in it.
const WIDER: u32 = 5;

/// The /48 an IPv6 address is in.
fn around(ip: IpAddr) -> Option<Ipv6Addr> {
    match ip {
        IpAddr::V6(v6) => {
            let s = v6.segments();
            Some(Ipv6Addr::new(s[0], s[1], s[2], 0, 0, 0, 0, 0))
        }
        IpAddr::V4(_) => None,
    }
}

/// Everything sign-in keeps in memory.
pub struct Auth {
    buckets: Mutex<HashMap<String, Bucket>>,
    /// Each password check takes 19 MiB: only so many at once.
    hashing: Semaphore,
    pub(crate) github: crate::github::Github,
}

impl Default for Auth {
    fn default() -> Self {
        Self { buckets: Mutex::default(), hashing: Semaphore::new(4), github: Default::default() }
    }
}

#[cfg(test)]
impl Auth {
    pub(crate) fn with_github(github: crate::github::Github) -> Self {
        Self { github, ..Self::default() }
    }
}

fn too_many(wait: Duration) -> ApiError {
    let s = wait.as_secs().max(1);
    let wait = if s < 90 { format!("{s} seconds") } else { format!("{} minutes", s.div_ceil(60)) };
    ApiError::new(StatusCode::TOO_MANY_REQUESTS, "too_many", format!("Too many tries. Wait {wait}, then try again."))
}

impl Auth {
    /// One try, or how long until the next is allowed.
    fn try_take(&self, key: &str, rate: Rate) -> Result<(), Duration> {
        let now = Instant::now();
        let mut buckets = self.buckets.lock().unwrap_or_else(|e| e.into_inner());
        if buckets.len() >= MAX_COUNTERS && !buckets.contains_key(key) {
            buckets.retain(|_, b| {
                b.fill(now);
                b.left < b.rate.burst
            });
            if buckets.len() >= MAX_COUNTERS {
                // `fill` moved every `at` to now, so what tells them apart is how much is left.
                let mut left: Vec<f64> = buckets.values().map(|b| b.left / b.rate.burst).collect();
                left.sort_by(f64::total_cmp);
                let keep_below = left[left.len() / 2];
                buckets.retain(|_, b| b.left / b.rate.burst < keep_below);
            }
        }
        let bucket = buckets.entry(key.to_string()).or_insert(Bucket { left: rate.burst, at: now, rate });
        bucket.fill(now);
        if bucket.left < 1.0 {
            return Err(rate.every.mul_f64(1.0 - bucket.left));
        }
        bucket.left -= 1.0;
        Ok(())
    }

    pub fn take(&self, what: &str, who: impl std::fmt::Display, rate: Rate) -> Result<(), ApiError> {
        self.try_take(&format!("{what} {who}"), rate).map_err(too_many)
    }

    /// The try was a right one after all.
    pub fn give_back(&self, what: &str, who: impl std::fmt::Display) {
        let mut buckets = self.buckets.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(b) = buckets.get_mut(&format!("{what} {who}")) {
            b.left = (b.left + 1.0).min(b.rate.burst);
        }
    }

    /// One try from an address, as [`super::Near`] has it. An IPv6 customer often holds 65536 of those networks, so the /48
    /// around it counts too, and has [`WIDER`] times as much.
    pub fn take_from(&self, what: &str, from: IpAddr, rate: Rate) -> Result<(), ApiError> {
        self.take(what, from, rate)?;
        match around(from) {
            Some(wide) => self.take(what, format!("{wide}/48"), Rate { burst: rate.burst * WIDER as f64, every: rate.every / WIDER }),
            None => Ok(()),
        }
    }

    pub fn give_back_from(&self, what: &str, from: IpAddr) {
        self.give_back(what, from);
        if let Some(wide) = around(from) {
            self.give_back(what, format!("{wide}/48"));
        }
    }

    /// One try at an account's password. Counts before the password is looked at, so many at once don't slip through.
    pub fn take_login(&self, handle: &str, from: IpAddr) -> Result<(), ApiError> {
        self.take_from("login", from, LOGIN_ADDRESS)?;
        if self.try_take(&format!("account {handle}"), LOGIN_ACCOUNT).is_err() {
            self.take_from(&format!("own {handle}"), from, LOGIN_OWN)?;
        }
        Ok(())
    }

    pub fn login_was_right(&self, handle: &str, from: IpAddr) {
        self.give_back_from("login", from);
        self.give_back("account", handle);
        self.give_back_from(&format!("own {handle}"), from);
    }

    pub async fn hash_password(&self, password: String) -> Result<String, String> {
        let _turn = self.hashing.acquire().await.map_err(|e| e.to_string())?;
        tokio::task::spawn_blocking(move || secrets::hash_password(&password)).await.map_err(|e| e.to_string())?
    }

    pub async fn check_password(&self, password: String, hash: Option<String>) -> Result<bool, String> {
        let _turn = self.hashing.acquire().await.map_err(|e| e.to_string())?;
        tokio::task::spawn_blocking(move || secrets::check_password(&password, hash.as_deref())).await.map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stranger_slows_an_account_down_but_never_locks_it() {
        let auth = Auth::default();
        let ip = |n: u8| IpAddr::from([203, 0, 113, n]);
        // One address runs dry by itself, whatever accounts it tries.
        for i in 0..10 {
            auth.take_login(&format!("someone{i}"), ip(1)).unwrap();
        }
        assert_eq!(auth.take_login("maria", ip(1)).unwrap_err().code, "too_many");
        // Many addresses use up an account's tries …
        for n in 10..40 {
            let _ = auth.take_login("maria", ip(n));
            let _ = auth.take_login("maria", ip(n));
            let _ = auth.take_login("maria", ip(n));
        }
        assert!(auth.take_login("maria", ip(39)).is_err());
        // … and its owner still gets in from anywhere else, as does everyone else.
        auth.take_login("maria", ip(200)).unwrap();
        auth.take_login("ben", ip(39)).unwrap();
    }

    #[test]
    fn many_networks_of_one_customer_count_together() {
        let auth = Auth::default();
        let ip = |customer: u16, n: u16| IpAddr::from([0x2001, 0xdb8, customer, n, 0, 0, 0, 0]);
        let let_in = (0..2000).filter(|n| auth.take_from("device", ip(1, n / 20), DEVICE_START).is_ok()).count();
        assert!((100..110).contains(&let_in), "{let_in}");
        auth.take_from("device", ip(2, 1), DEVICE_START).unwrap();
        // Guessing at one account from as many networks as they like.
        let guesses = (0..2000).filter(|n| auth.take_login("maria", ip(1, *n)).is_ok()).count();
        assert!(guesses < 40, "{guesses}");
        auth.take_login("maria", ip(2, 1)).unwrap();
        for _ in 0..100 {
            auth.take_login("ben", ip(3, 1)).unwrap();
            auth.login_was_right("ben", ip(3, 1));
        }
    }

    #[test]
    fn right_tries_do_not_count() {
        let auth = Auth::default();
        let ip = IpAddr::from([203, 0, 113, 1]);
        for _ in 0..100 {
            auth.take_login("maria", ip).unwrap();
            auth.login_was_right("maria", ip);
        }
    }

    #[test]
    fn the_counters_stay_bounded() {
        let auth = Auth::default();
        for i in 0..MAX_COUNTERS + 500 {
            let _ = auth.take("x", i, SETUP);
        }
        assert!(auth.buckets.lock().unwrap().len() <= MAX_COUNTERS);
        assert!(auth.take("x", "new", SETUP).is_ok());
    }
}
