//! The `mango://` deep link. Opening `mango://join/…` brings Mango up and sends `envs://join { link }` to
//! the webview (see [`setup_deep_link`]); joining itself is `mango_envs::join`.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use mango_envs::token;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

/// A link opened before the page could listen, kept until the page has loaded.
#[derive(Default)]
pub struct JoinLinkState {
    pending: Mutex<Option<String>>,
    loaded: AtomicBool,
}

/// The event payload of `envs://join`.
#[derive(Clone, Serialize)]
struct JoinEvent {
    link: String,
}

/// The first `mango://join/…` link among `urls`; anything else is ignored.
fn join_link<I: IntoIterator<Item = String>>(urls: I) -> Option<String> {
    urls.into_iter().map(|u| u.trim().to_string()).find(|u| {
        u.len() > token::SCHEME_PREFIX.len()
            && u.len() <= 4096
            && u.get(..token::SCHEME_PREFIX.len()).is_some_and(|p| p.eq_ignore_ascii_case(token::SCHEME_PREFIX))
    })
}

pub fn focus_main(app: &AppHandle) {
    let _ = crate::windows::focus(app, "main");
}

/// A link arrived (at start-up, from a second instance, or from the OS on macOS).
fn opened(app: &AppHandle, urls: Vec<String>) {
    let Some(link) = join_link(urls) else { return };
    focus_main(app);
    let state = app.state::<JoinLinkState>();
    if !state.loaded.load(Ordering::SeqCst) {
        // The page may not be listening yet: [`page_loaded`] sends it again.
        *state.pending.lock().unwrap_or_else(|e| e.into_inner()) = Some(link.clone());
    }
    let _ = app.emit("envs://join", JoinEvent { link });
}

/// Wire the deep link up (call from `setup`, after the deep-link plugin is registered).
pub fn setup_deep_link(app: &AppHandle) {
    use tauri_plugin_deep_link::DeepLinkExt;
    let dl = app.deep_link();
    // The installers register the scheme on Windows and macOS. Linux AppImages need it done at
    // run time, and dev builds on Windows too (which then take mango:// links until the next install).
    #[cfg(any(target_os = "linux", all(windows, debug_assertions)))]
    if let Err(e) = dl.register_all() {
        eprintln!("mango: could not register the mango:// link handler: {e}");
    }
    let handle = app.clone();
    dl.on_open_url(move |event| opened(&handle, event.urls().into_iter().map(|u| u.to_string()).collect()));
    // Started by a link (Windows and Linux pass it as the argument; the plugin read it already).
    if let Ok(Some(urls)) = dl.get_current() {
        opened(app, urls.into_iter().map(|u| u.to_string()).collect());
    }
}

/// The main page finished loading: hand it a link that came in before it could listen.
/// The page sets up its listeners while it starts, so the link goes out a few times over
/// the next seconds; the page treats the same link arriving again as one.
pub fn page_loaded(app: &AppHandle) {
    let state = app.state::<JoinLinkState>();
    state.loaded.store(true, Ordering::SeqCst);
    let Some(link) = state.pending.lock().unwrap_or_else(|e| e.into_inner()).clone() else { return };
    let app = app.clone();
    std::thread::spawn(move || {
        for wait in [300u64, 1200, 3000] {
            std::thread::sleep(Duration::from_millis(wait));
            let _ = app.emit("envs://join", JoinEvent { link: link.clone() });
        }
        let state = app.state::<JoinLinkState>();
        let mut pending = state.pending.lock().unwrap_or_else(|e| e.into_inner());
        if pending.as_deref() == Some(link.as_str()) {
            *pending = None;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deep_links() {
        let l = format!("{}abc", token::SCHEME_PREFIX);
        assert_eq!(join_link(vec!["mango://settings".into(), l.clone()]), Some(l.clone()));
        assert_eq!(join_link(vec![format!(" {l} ")]), Some(l));
        assert_eq!(join_link(vec!["MANGO://JOIN/abc".into()]).as_deref(), Some("MANGO://JOIN/abc"));
        assert_eq!(join_link(vec!["mango://join/".into(), "https://x".into(), "mango://joinx".into()]), None);
        assert_eq!(join_link(vec![format!("{}{}", token::SCHEME_PREFIX, "a".repeat(5000))]), None);
    }
}
