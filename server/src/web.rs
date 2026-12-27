//! The dashboard, out of the binary: no path from a request ever reaches the disk.

use std::collections::HashMap;
use std::sync::LazyLock;

use axum::extract::Request;
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use base64::Engine;

use crate::api::ApiError;

pub struct File {
    path: &'static str,
    bytes: &'static [u8],
    gzip: Option<&'static [u8]>,
}

include!(concat!(env!("OUT_DIR"), "/dashboard.rs"));

const PLACEHOLDER: &str = "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>Mango Cloud</title>\
<p>Mango Cloud is running, but this build has no dashboard. Run <code>pnpm --dir server/dashboard build</code> and build the server again.</p></html>";

static BY_PATH: LazyLock<HashMap<&'static str, &'static File>> = LazyLock::new(|| FILES.iter().map(|f| (f.path, f)).collect());

/// The page's policy: scripts from this server only, and the page's own inline ones named by their hash.
static POLICY: LazyLock<HeaderValue> = LazyLock::new(|| {
    let page = BY_PATH.get("index.html").map_or("", |f| std::str::from_utf8(f.bytes).unwrap_or(""));
    HeaderValue::from_str(&policy(page)).expect("a policy is plain text")
});

fn policy(page: &str) -> String {
    let hashes: String = inline_scripts(page).iter().map(|s| format!(" '{}'", sha256(s))).collect();
    // Styles may be inline: the terminal and Vue's `:style` set them, and they run nothing.
    // The asset pages open models, pictures and sounds in the browser: decoders for them are WebAssembly (which `wasm-unsafe-eval` allows,
    // and no `eval`), one of which reads itself from a `data:` address, and what was downloaded or decoded is read and played from
    // `blob:` addresses of the page's own.
    format!(
        "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'{hashes}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; \
         connect-src 'self' blob: data:; media-src 'self' blob:; manifest-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'self' https://github.com; frame-ancestors 'none'"
    )
}

fn sha256(text: &str) -> String {
    let sum = ring::digest::digest(&ring::digest::SHA256, text.as_bytes());
    format!("sha256-{}", base64::engine::general_purpose::STANDARD.encode(sum))
}

/// The text of every `<script>` without a `src`.
fn inline_scripts(page: &str) -> Vec<&str> {
    let mut found = Vec::new();
    let mut rest = page;
    while let Some(at) = rest.find("<script") {
        let Some(open) = rest[at..].find('>') else { break };
        let (tag, after) = rest[at..].split_at(open + 1);
        let Some(end) = after.find("</script") else { break };
        if !tag.contains(" src=") && end > 0 {
            found.push(&after[..end]);
        }
        rest = &after[end..];
    }
    found
}

fn content_type(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" | "map" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "ico" => "image/x-icon",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "wasm" => "application/wasm",
        "webmanifest" => "application/manifest+json",
        "txt" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

/// Whether the browser takes gzip.
pub(crate) fn takes_gzip(headers: &HeaderMap) -> bool {
    headers.get(header::ACCEPT_ENCODING).and_then(|v| v.to_str().ok()).is_some_and(|v| {
        v.split(',').any(|e| {
            let mut parts = e.split(';').map(str::trim);
            parts.next() == Some("gzip") && !parts.any(|q| matches!(q, "q=0" | "q=0.0" | "q=0.00" | "q=0.000"))
        })
    })
}

/// Everything no other route answers: a file of the dashboard, or its page, whose own router reads the address.
pub async fn serve(request: Request) -> Response {
    let path = request.uri().path().trim_start_matches('/');
    let first = path.split('/').next().unwrap_or("");
    // The dashboard has a page at /planner; what is below it is the Planner's own.
    if matches!(first, "api" | "oidc" | ".well-known") || path.starts_with("planner/") {
        return crate::http::not_found();
    }
    if !matches!(*request.method(), Method::GET | Method::HEAD) {
        return ApiError::new(StatusCode::METHOD_NOT_ALLOWED, "method", "This address can only be read.").into_response();
    }
    let gzip = takes_gzip(request.headers());
    if let Some(file) = BY_PATH.get(path).filter(|_| path != "index.html") {
        // Nuxt names these after their content; the rest may change with the next version.
        let cache = if path.starts_with("_nuxt/") && !path.starts_with("_nuxt/builds/") { "public, max-age=31536000, immutable" } else { "no-cache" };
        return answer(file.bytes, file.gzip, content_type(path), cache, gzip);
    }
    // A missing script must not be answered with a page. Below /lore are repositories and below /assets files, whose names may have a dot.
    if first == "_nuxt" || (!matches!(first, "lore" | "assets") && path.rsplit('/').next().is_some_and(|name| name.contains('.'))) {
        return crate::http::not_found();
    }
    match BY_PATH.get("index.html") {
        Some(page) => answer(page.bytes, page.gzip, "text/html; charset=utf-8", "no-cache", gzip),
        None => answer(PLACEHOLDER.as_bytes(), None, "text/html; charset=utf-8", "no-cache", gzip),
    }
}

fn answer(bytes: &'static [u8], packed: Option<&'static [u8]>, kind: &'static str, cache: &'static str, gzip: bool) -> Response {
    let packed = packed.filter(|_| gzip);
    let mut response = packed.unwrap_or(bytes).into_response();
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(kind));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    headers.insert(header::VARY, HeaderValue::from_static("Accept-Encoding"));
    headers.insert(header::CONTENT_SECURITY_POLICY, POLICY.clone());
    if packed.is_some() {
        headers.insert(header::CONTENT_ENCODING, HeaderValue::from_static("gzip"));
    }
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inline_scripts_are_named_by_hash_and_nothing_else_may_run() {
        let page = r#"<script src="/a.js"></script><script>alert(1)</script><script type="module" src="/b.js" crossorigin></script><script type="importmap">{}</script>"#;
        assert_eq!(inline_scripts(page), ["alert(1)", "{}"]);
        let p = policy(page);
        // From `printf 'alert(1)' | openssl dgst -sha256 -binary | base64`.
        assert!(p.contains("'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI='"), "{p}");
        assert!(!p.split(';').any(|d| d.contains("script-src") && (d.contains("'unsafe-inline'") || d.contains("'unsafe-eval'"))));
        assert!(p.contains("connect-src 'self' blob: data:; media-src 'self' blob:;"), "{p}");
    }

    #[test]
    fn gzip_only_when_taken() {
        let with = |v: &'static str| HeaderMap::from_iter([(header::ACCEPT_ENCODING, HeaderValue::from_static(v))]);
        assert!(takes_gzip(&with("br, gzip;q=0.8")));
        assert!(!takes_gzip(&with("gzip;q=0")));
        assert!(!takes_gzip(&HeaderMap::new()));
    }

    #[tokio::test]
    async fn a_missing_file_is_no_page_but_a_repository_with_a_dot_is_one() {
        let ask = |path: &str| serve(Request::builder().uri(path).body(axum::body::Body::empty()).unwrap());
        assert_eq!(ask("/lore/tools/asset.check").await.status(), StatusCode::OK);
        assert_eq!(ask("/assets/col_1/crate.glb").await.status(), StatusCode::OK);
        assert_eq!(ask("/people").await.status(), StatusCode::OK);
        assert_eq!(ask("/gone.js").await.status(), StatusCode::NOT_FOUND);
        assert_eq!(ask("/_nuxt/gone.js").await.status(), StatusCode::NOT_FOUND);
    }
}
