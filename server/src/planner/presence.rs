//! Who has the Planner open, and where. Only in memory: a restart begins with nobody, and the streams that come back fill it.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use axum::body::Bytes;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::sync::watch;
use tokio::time::Instant;

use crate::auth::now_ms;

/// How many windows are listed at most. More are not, and work as usual.
pub const MAX_PRESENT: usize = 1000;

/// What someone has open: a collection, or one item in it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct At {
    pub collection_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub item_id: Option<String>,
}

/// A person and their window's id. The person is part of it, so nobody can touch someone else's by naming its client id.
type Key = (String, String);

/// One open stream that named its client.
struct Window {
    /// Which of the streams with this key: a reconnect may come before the old one ended.
    stream: u64,
    device: Option<String>,
    at: Option<At>,
    since: i64,
    /// The last sign of life.
    seen: Instant,
    listed: bool,
}

#[derive(Default)]
struct Room {
    windows: HashMap<Key, Window>,
    streams: u64,
    listed: usize,
    /// The list as JSON, until something changes.
    list: Option<Bytes>,
}

#[derive(Default)]
struct Shared {
    room: Mutex<Room>,
    /// Word that the list changed. Only the latest list counts, so nobody can fall behind as with the writes.
    changed: watch::Sender<()>,
}

#[derive(Clone, Default)]
pub struct Presence(Arc<Shared>);

/// A stream's place in the list, until it is dropped.
pub struct Here {
    presence: Presence,
    key: Key,
    stream: u64,
}

impl Presence {
    fn room(&self) -> MutexGuard<'_, Room> {
        self.0.room.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Do something to the list, and tell the streams if that changed it.
    fn change(&self, f: impl FnOnce(&mut Room) -> bool) {
        let mut room = self.room();
        if f(&mut room) {
            room.list = None;
            self.0.changed.send_replace(());
        }
    }

    /// List a stream that opened, in place of an older one of the same person and client.
    pub fn join(&self, person: &str, client: String, device: Option<String>) -> Here {
        let key = (person.to_string(), client);
        let mut stream = 0;
        self.change(|room| {
            room.streams += 1;
            stream = room.streams;
            let window = Window { stream, device, at: None, since: now_ms(), seen: Instant::now(), listed: false };
            let was = room.windows.insert(key.clone(), window).is_some_and(|old| old.listed);
            room.listed -= usize::from(was);
            room.show(&key) || was
        });
        Here { presence: self.clone(), key, stream }
    }

    /// Where a window is, and that it is alive. Without an open stream it does nothing.
    pub fn put(&self, person: &str, client: String, at: Option<At>) {
        let key = (person.to_string(), client);
        self.change(|room| {
            let Some(window) = room.windows.get_mut(&key) else { return false };
            window.seen = Instant::now();
            let moved = window.at != at;
            window.at = at;
            let listed = window.listed;
            room.show(&key) || (moved && listed)
        });
    }
}

impl Room {
    /// Whether that changed the list.
    fn show(&mut self, key: &Key) -> bool {
        let Some(window) = self.windows.get_mut(key).filter(|w| !w.listed && self.listed < MAX_PRESENT) else { return false };
        window.listed = true;
        self.listed += 1;
        true
    }

    fn hide(&mut self, key: &Key) -> bool {
        let Some(window) = self.windows.get_mut(key).filter(|w| w.listed) else { return false };
        window.listed = false;
        self.listed -= 1;
        true
    }
}

impl Here {
    /// Hears of every change from now on.
    pub fn changes(&self) -> watch::Receiver<()> {
        self.presence.0.changed.subscribe()
    }

    /// The `presence` event's data: everyone listed, always in the same order.
    pub fn list(&self) -> Bytes {
        let mut room = self.presence.room();
        if let Some(list) = &room.list {
            return list.clone();
        }
        let mut present: Vec<_> = room.windows.iter().filter(|(_, w)| w.listed).collect();
        present.sort_unstable_by_key(|((person, client), w)| (person, w.since, client));
        let present: Vec<_> = present
            .into_iter()
            .map(|((person, client), w)| {
                let mut one = json!({ "client": client, "person": person, "at": w.at, "since": w.since });
                if let Some(device) = &w.device {
                    one["device"] = json!(device);
                }
                one
            })
            .collect();
        let list = Bytes::from(json!({ "present": present }).to_string());
        room.list = Some(list.clone());
        list
    }

    /// Take the window off the list whenever it gave no sign of life for `quiet`. Never returns: run it beside the stream, which
    /// may be stuck in sending to that very window.
    pub async fn hush(&self, quiet: Duration) {
        loop {
            let now = Instant::now();
            let mut next = now + quiet;
            self.presence.change(|room| match room.windows.get(&self.key).filter(|w| w.stream == self.stream) {
                Some(window) if window.seen + quiet > now => {
                    next = window.seen + quiet;
                    false
                }
                Some(_) => room.hide(&self.key),
                None => false,
            });
            tokio::time::sleep_until(next).await;
        }
    }
}

impl Drop for Here {
    fn drop(&mut self) {
        self.presence.change(|room| {
            if room.windows.get(&self.key).is_none_or(|w| w.stream != self.stream) {
                return false;
            }
            let listed = room.hide(&self.key);
            room.windows.remove(&self.key);
            listed
        });
    }
}
