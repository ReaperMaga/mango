//! Local files in the built-in browser.
//!
//! The browser webviews load only http(s) pages, never `file://`. To show an HTML page, picture,
//! PDF or text file the user opened, a tiny read-only HTTP server serves its folder on 127.0.0.1,
//! on an ephemeral port, under a secret token in the path. It stops when the browser tab that
//! asked for it closes. Paths are confined to that folder (links resolved too), and a link to a
//! folder serves its `index.html` when it has one.

use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

/// A running local site. Dropping it stops its accept loop shortly after.
#[derive(Debug)]
pub struct Site {
    stop: Arc<AtomicBool>,
}

impl Drop for Site {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

/// Serve `file` from the project at `project` (a local path), over a loopback HTTP server bound
/// to an ephemeral port. Returns the URL to load. `file` is relative to `project`, or an
/// absolute local path for a file outside it. Files the browser can display open as the entry.
pub fn open(project: &str, file: &str) -> Result<(Site, String), String> {
    if crate::envs::parse_env_path(project).is_some() {
        return Err("Local files in a remote project cannot open in the browser yet.".into());
    }
    let (root, entry) = resolve_entry(project, file)?;
    let token = uuid::Uuid::new_v4().simple().to_string();
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| format!("Could not start the local file server: {e}"))?;
    let port = listener.local_addr().map_err(|e| format!("Could not start the local file server: {e}"))?.port();
    listener.set_nonblocking(true).map_err(|e| format!("Could not start the local file server: {e}"))?;
    let stop = Arc::new(AtomicBool::new(false));
    let site = Site { stop: Arc::clone(&stop) };
    let serve_root = root.clone();
    let serve_token = token.clone();
    thread::Builder::new()
        .name("mango-local-site".into())
        .spawn(move || accept_loop(listener, serve_root, serve_token, stop))
        .map_err(|e| format!("Could not start the local file server: {e}"))?;
    let rel = entry.to_string_lossy().replace('\\', "/");
    let encoded = rel
        .split('/')
        .filter(|s| !s.is_empty())
        .map(encode_segment)
        .collect::<Vec<_>>()
        .join("/");
    Ok((site, format!("http://127.0.0.1:{port}/{token}/{encoded}")))
}

/// Files the built-in browser can show as the page itself.
fn is_browser_file(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| {
            matches!(
                e.to_ascii_lowercase().as_str(),
                "html"
                    | "htm"
                    | "xhtml"
                    | "svg"
                    | "png"
                    | "apng"
                    | "jpg"
                    | "jpeg"
                    | "jfif"
                    | "gif"
                    | "webp"
                    | "avif"
                    | "bmp"
                    | "ico"
                    | "cur"
                    | "pdf"
                    | "txt"
                    | "md"
                    | "mp4"
                    | "webm"
                    | "mp3"
                    | "wav"
                    | "ogg"
            )
        })
}

fn resolve_entry(project: &str, file: &str) -> Result<(PathBuf, PathBuf), String> {
    let raw = Path::new(file);
    let (root, target) = if raw.is_absolute() {
        let target = fs::canonicalize(raw).map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => format!("{file} no longer exists"),
            _ => format!("Could not open {file}: {e}"),
        })?;
        let root = target.parent().ok_or_else(|| format!("{file} has no folder to serve."))?.to_path_buf();
        (root, target)
    } else {
        crate::files::resolve(project, file).map_err(|e| format!("Could not open {file}: {e}"))?
    };
    let meta = fs::metadata(&target).map_err(|e| format!("Could not read {file}: {e}"))?;
    if !meta.is_file() {
        return Err(format!("{file} is not a file."));
    }
    if !is_browser_file(&target) {
        return Err("Only web pages, pictures, PDFs, text and media files open in the browser.".into());
    }
    // Serving the root of a drive would expose the whole filesystem over the local server.
    if root.parent().is_none() {
        return Err("An HTML file in the root of a drive cannot be opened in the browser.".into());
    }
    let entry = target.strip_prefix(&root).map_err(|_| format!("{file} is not inside the folder being shown."))?.to_path_buf();
    Ok((root, entry))
}

fn accept_loop(listener: TcpListener, root: PathBuf, token: String, stop: Arc<AtomicBool>) {
    while !stop.load(Ordering::Relaxed) {
        match listener.accept() {
            Ok((stream, _)) => {
                let root = root.clone();
                let token = token.clone();
                thread::spawn(move || {
                    let _ = handle(stream, &root, &token);
                });
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => thread::sleep(Duration::from_millis(20)),
            Err(_) => break,
        }
    }
}

fn handle(mut stream: TcpStream, root: &Path, token: &str) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    stream.set_write_timeout(Some(Duration::from_secs(10)))?;
    let mut buf = Vec::with_capacity(1024);
    let mut chunk = [0u8; 1024];
    loop {
        let n = stream.read(&mut chunk)?;
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&chunk[..n]);
        if buf.windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
        if buf.len() > 64 * 1024 {
            return respond(&mut stream, 431, "Request Header Fields Too Large", "text/plain; charset=utf-8", b"Request too large.");
        }
    }
    let head = String::from_utf8_lossy(&buf);
    let line = head.lines().next().unwrap_or("");
    let mut parts = line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");
    let head_only = method == "HEAD";
    if method != "GET" && !head_only {
        return respond(&mut stream, 405, "Method Not Allowed", "text/plain; charset=utf-8", b"Method not allowed.");
    }
    let Some(segments) = decode_target(target) else {
        return not_found(&mut stream, head_only);
    };
    // The token rides in the address, so a relative link keeps it. Once the page has loaded, a
    // cookie lets root-relative links (`/style.css`) reach the same folder too.
    let rel = if segments.first().map(String::as_str) == Some(token) {
        &segments[1..]
    } else if has_cookie(&head, token) {
        &segments[..]
    } else {
        return not_found(&mut stream, head_only);
    };
    if rel.is_empty() {
        return not_found(&mut stream, head_only);
    }
    let mut path = root.to_path_buf();
    for segment in rel {
        path.push(segment);
    }
    let Ok(resolved) = fs::canonicalize(&path) else {
        return not_found(&mut stream, head_only);
    };
    if !resolved.starts_with(root) {
        return not_found(&mut stream, head_only);
    }
    let file = if resolved.is_dir() {
        let Ok(index) = fs::canonicalize(resolved.join("index.html")) else {
            return not_found(&mut stream, head_only);
        };
        if !index.starts_with(root) || !index.is_file() {
            return not_found(&mut stream, head_only);
        }
        index
    } else {
        resolved
    };
    if !file.is_file() {
        return not_found(&mut stream, head_only);
    }
    let Ok(body) = fs::read(&file) else {
        return not_found(&mut stream, head_only);
    };
    let mime = mime_of(&file);
    let head = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nSet-Cookie: mango_local_site={token}; Path=/; HttpOnly; SameSite=Strict\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes())?;
    if !head_only {
        stream.write_all(&body)?;
    }
    stream.flush()
}

fn not_found(stream: &mut TcpStream, head_only: bool) -> std::io::Result<()> {
    if head_only {
        return respond(stream, 404, "Not Found", "text/plain; charset=utf-8", b"");
    }
    respond(stream, 404, "Not Found", "text/plain; charset=utf-8", b"Not found.")
}

fn has_cookie(head: &str, token: &str) -> bool {
    let want = format!("mango_local_site={token}");
    head.lines().skip(1).any(|line| {
        let Some((name, value)) = line.split_once(':') else { return false };
        name.trim().eq_ignore_ascii_case("cookie") && value.split(';').any(|c| c.trim() == want)
    })
}

fn respond(stream: &mut TcpStream, code: u16, reason: &str, mime: &str, body: &[u8]) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 {code} {reason}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes())?;
    stream.write_all(body)?;
    stream.flush()
}

fn decode_target(target: &str) -> Option<Vec<String>> {
    let raw = target.split(['?', '#']).next()?;
    if !raw.starts_with('/') {
        return None;
    }
    let mut out = Vec::new();
    for part in raw.split('/') {
        if part.is_empty() {
            continue;
        }
        let decoded = percent_decode(part)?;
        let text = String::from_utf8(decoded).ok()?;
        if text.is_empty() || text == "." || text == ".." || text.contains(['/', '\\', '\0']) {
            return None;
        }
        out.push(text);
    }
    Some(out)
}

fn percent_decode(s: &str) -> Option<Vec<u8>> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            out.push(hex(bytes[i + 1])? * 16 + hex(bytes[i + 2])?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    Some(out)
}

fn hex(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn encode_segment(s: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::new();
    for byte in s.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(byte as char);
        } else {
            out.push('%');
            out.push(HEX[(byte >> 4) as usize] as char);
            out.push(HEX[(byte & 0x0f) as usize] as char);
        }
    }
    out
}

fn mime_of(path: &Path) -> &'static str {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "html" | "htm" | "xhtml" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" | "cjs" => "text/javascript; charset=utf-8",
        "json" | "map" => "application/json; charset=utf-8",
        "txt" | "md" => "text/plain; charset=utf-8",
        "xml" => "application/xml; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "apng" => "image/apng",
        "jpg" | "jpeg" | "jfif" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" | "cur" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "wasm" => "application/wasm",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mango-local-site-{name}-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn get(url: &str) -> String {
        get_with(url, None)
    }

    fn get_with(url: &str, cookie: Option<&str>) -> String {
        let rest = url.strip_prefix("http://").unwrap();
        let cut = rest.find('/').unwrap();
        let (host, path) = rest.split_at(cut);
        let mut stream = TcpStream::connect(host).unwrap();
        let cookie = cookie.map(|c| format!("Cookie: {c}\r\n")).unwrap_or_default();
        write!(stream, "GET {path} HTTP/1.1\r\nHost: {host}\r\n{cookie}Connection: close\r\n\r\n").unwrap();
        let mut out = String::new();
        stream.read_to_string(&mut out).unwrap();
        out
    }

    #[test]
    fn serves_the_html_and_its_assets_confined_to_the_folder() {
        let dir = temp_dir("assets");
        let site = dir.join("site");
        fs::create_dir_all(site.join("assets")).unwrap();
        fs::write(site.join("page.html"), "<h1>Hello</h1><link rel=\"stylesheet\" href=\"assets/app.css\">").unwrap();
        fs::write(site.join("assets/app.css"), "h1 { color: red; }").unwrap();
        fs::write(dir.join("secret.txt"), "nope").unwrap();
        let root = dir.to_string_lossy().into_owned();
        let (_server, url) = open(&root, "site/page.html").unwrap();
        let page = get(&url);
        assert!(page.contains("200 OK"));
        assert!(page.contains("Content-Type: text/html; charset=utf-8"));
        assert!(page.contains("<h1>Hello</h1>"));
        let css = get(&url.replace("page.html", "assets/app.css"));
        assert!(css.contains("Content-Type: text/css; charset=utf-8"));
        assert!(css.contains("h1 { color: red; }"));
        // A root-relative asset works once the page's cookie is set.
        let token = url.split('/').nth(3).unwrap();
        let cookie = format!("mango_local_site={token}");
        let rest = url.strip_prefix("http://").unwrap();
        let origin = format!("http://{}", &rest[..rest.find('/').unwrap()]);
        let rooted = get_with(&format!("{origin}/site/assets/app.css"), Some(&cookie));
        assert!(rooted.contains("200 OK"));
        assert!(rooted.contains("h1 { color: red; }"));
        // A different token is refused, and so is a way out of the served folder.
        let wrong = get(&url.replace(token, "wrong"));
        assert!(wrong.contains("404 Not Found"));
        let escape = get(&url.replace("page.html", "..%2Fsecret.txt"));
        assert!(escape.contains("404 Not Found"));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn opens_only_browser_files_and_absolute_outside_ones() {
        let dir = temp_dir("outside");
        let project = dir.join("project");
        fs::create_dir_all(&project).unwrap();
        fs::write(project.join("archive.zip"), "zip").unwrap();
        fs::write(project.join("notes.txt"), "notes").unwrap();
        fs::write(project.join("index.html"), "<p>Inside</p>").unwrap();
        fs::write(project.join("shot.png"), "png-bytes").unwrap();
        let other = dir.join("elsewhere");
        fs::create_dir_all(&other).unwrap();
        let page = other.join("outside.html");
        fs::write(&page, "<p>Outside</p>").unwrap();
        let p = project.to_string_lossy().into_owned();
        assert!(open(&p, "archive.zip").unwrap_err().contains("Only web pages"));
        let (_notes_site, notes) = open(&p, "notes.txt").unwrap();
        assert!(get(&notes).contains("Content-Type: text/plain; charset=utf-8"));
        let (_site, picture) = open(&p, "shot.png").unwrap();
        let shown = get(&picture);
        assert!(shown.contains("Content-Type: image/png"));
        assert!(shown.contains("png-bytes"));
        let (_site, url) = open(&p, page.to_str().unwrap()).unwrap();
        assert!(url.ends_with("/outside.html"));
        assert!(get(&url).contains("<p>Outside</p>"));
        assert!(open("env://host/instance/home/p", "index.html").unwrap_err().contains("remote project"));
        fs::remove_dir_all(&dir).ok();
    }
}
