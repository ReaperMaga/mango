//! What never changes under its key, kept while it is asked for. In two halves: a full one becomes the old one, and the old
//! one goes. So it never holds more than it may, and what is in use survives.

use std::collections::HashMap;
use std::hash::Hash;
use std::sync::Mutex;

pub struct Cache<K, V> {
    /// Of one half, in bytes, about.
    room: usize,
    halves: Mutex<Halves<K, V>>,
}

struct Halves<K, V> {
    new: HashMap<K, (V, usize)>,
    old: HashMap<K, (V, usize)>,
    used: usize,
}

impl<K: Hash + Eq + Clone, V: Clone> Cache<K, V> {
    pub fn new(bytes: usize) -> Self {
        Self { room: bytes / 2, halves: Mutex::new(Halves { new: HashMap::new(), old: HashMap::new(), used: 0 }) }
    }

    pub fn get(&self, key: &K) -> Option<V> {
        let mut h = self.halves.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((v, _)) = h.new.get(key) {
            return Some(v.clone());
        }
        let (v, size) = h.old.remove(key)?;
        self.add(&mut h, key.clone(), v.clone(), size);
        Some(v)
    }

    pub fn put(&self, key: K, value: V, size: usize) {
        self.add(&mut self.halves.lock().unwrap_or_else(|e| e.into_inner()), key, value, size);
    }

    fn add(&self, h: &mut Halves<K, V>, key: K, value: V, size: usize) {
        if size > self.room {
            return;
        }
        if h.used + size > self.room {
            h.old = std::mem::take(&mut h.new);
            h.used = 0;
        }
        h.used += size;
        if let Some((_, before)) = h.new.insert(key, (value, size)) {
            h.used -= before;
        }
    }

    pub fn clear(&self) {
        let mut h = self.halves.lock().unwrap_or_else(|e| e.into_inner());
        (h.new, h.old, h.used) = (HashMap::new(), HashMap::new(), 0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_stays_small_and_keeps_what_is_used() {
        let cache = Cache::new(200);
        cache.put(0, 0, 10);
        for n in 1..1000 {
            cache.put(n, n, 10);
            assert_eq!(cache.get(&0), Some(0), "after {n}");
            let h = cache.halves.lock().unwrap();
            assert!(h.new.len() + h.old.len() <= 20 && h.used <= 100);
        }
        assert_eq!((cache.get(&1), cache.get(&999)), (None, Some(999)));
        cache.put(5, 5, 101);
        assert_eq!(cache.get(&5), None);
        cache.clear();
        assert_eq!(cache.get(&0), None);
    }
}
