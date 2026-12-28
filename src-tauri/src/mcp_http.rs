//! What Mango's own MCP servers share (`browser_mcp`, `agents_mcp`, `plugin_tools`): a small HTTP/1.1 server on
//! 127.0.0.1 speaking MCP's streamable HTTP transport with JSON responses only, and the JSON-RPC
//! around the tools.
//!
//! Every chat gets its own secret path (`/mcp/<token>`): a server looks the token up (`Service::session`)
//! and refuses everything else. Requests from web pages are refused (they carry `Origin`), as are
//! requests whose `Host` is not a loopback name (DNS rebinding).

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};

/// Text that is the server's own, or came from a plugin.
pub(crate) type Words = std::borrow::Cow<'static, str>;

/// One of Mango's MCP servers.
pub(crate) trait Service: Send + Sync + 'static {
    /// What a token stands for (a chat).
    type Session;
    /// The session behind a secret path, or None (the request gets a 404).
    fn session(&self, token: &str) -> Option<Self::Session>;
    /// The server's name, its title and its `instructions` for the agent.
    fn info(&self, session: &Self::Session) -> (Words, Words, Words);
    /// The `tools/list` answer.
    fn tools(&self, session: &Self::Session) -> Value;
    /// Run one tool: its content blocks, or an error text the agent reads (`isError`).
    fn call(&self, session: &Self::Session, name: &str, args: &Value) -> Result<Value, String>;
}

/// Accept connections until the listener goes, each on a thread of its own.
pub(crate) fn serve<S: Service>(service: Arc<S>, listener: TcpListener, thread: &str) {
    for conn in listener.incoming() {
        let Ok(stream) = conn else { continue };
        let service = service.clone();
        let _ = std::thread::Builder::new().name(format!("{thread}-conn")).spawn(move || {
            let _ = handle_conn(&*service, stream);
        });
    }
}

pub(crate) struct Request {
    pub method: String,
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
    }
}

const MAX_BODY: usize = 8 * 1024 * 1024;

fn read_line(r: &mut impl BufRead) -> std::io::Result<Option<String>> {
    let mut buf = Vec::new();
    let n = r.by_ref().take(16 * 1024).read_until(b'\n', &mut buf)?;
    if n == 0 {
        return Ok(None);
    }
    if !buf.ends_with(b"\n") {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "line too long"));
    }
    Ok(Some(String::from_utf8_lossy(&buf).trim_end_matches(['\r', '\n']).to_string()))
}

fn bad(msg: &str) -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::InvalidData, msg.to_string())
}

pub(crate) fn read_request(r: &mut impl BufRead) -> std::io::Result<Option<Request>> {
    let Some(first) = read_line(r)? else { return Ok(None) };
    let mut parts = first.split(' ');
    let (method, path) = (parts.next().unwrap_or("").to_string(), parts.next().unwrap_or("").to_string());
    let mut headers = Vec::new();
    loop {
        let line = read_line(r)?.ok_or_else(|| bad("eof in headers"))?;
        if line.is_empty() {
            break;
        }
        if headers.len() > 100 {
            return Err(bad("too many headers"));
        }
        if let Some((k, v)) = line.split_once(':') {
            headers.push((k.trim().to_string(), v.trim().to_string()));
        }
    }
    let mut req = Request { method, path, headers, body: Vec::new() };
    if req.header("transfer-encoding").is_some_and(|v| v.to_ascii_lowercase().contains("chunked")) {
        loop {
            let size_line = read_line(r)?.ok_or_else(|| bad("eof in chunk"))?;
            let size = usize::from_str_radix(size_line.split(';').next().unwrap_or("").trim(), 16).map_err(|_| bad("chunk size"))?;
            if size == 0 {
                // Trailers, up to the blank line.
                while read_line(r)?.is_some_and(|l| !l.is_empty()) {}
                break;
            }
            if req.body.len() + size > MAX_BODY {
                return Err(bad("body too large"));
            }
            let at = req.body.len();
            req.body.resize(at + size, 0);
            r.read_exact(&mut req.body[at..])?;
            read_line(r)?;
        }
    } else if let Some(len) = req.header("content-length") {
        let len: usize = len.parse().map_err(|_| bad("content-length"))?;
        if len > MAX_BODY {
            return Err(bad("body too large"));
        }
        req.body.resize(len, 0);
        r.read_exact(&mut req.body)?;
    }
    Ok(Some(req))
}

fn respond(w: &mut impl Write, status: &str, content_type: Option<&str>, body: &[u8]) -> std::io::Result<()> {
    let mut head = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nCache-Control: no-store\r\n", body.len());
    if let Some(ct) = content_type {
        head.push_str(&format!("Content-Type: {ct}\r\n"));
    }
    if status.starts_with("405") {
        head.push_str("Allow: POST\r\n");
    }
    head.push_str("\r\n");
    w.write_all(head.as_bytes())?;
    w.write_all(body)?;
    w.flush()
}

/// Only command-line clients on this computer (or inside a chat's environment, through a forward) may call.
pub(crate) fn check(req: &Request) -> Result<(), &'static str> {
    if req.header("origin").is_some() {
        return Err("web pages may not call this server");
    }
    let host = req.header("host").unwrap_or("");
    let name = match host.rsplit_once(':') {
        Some((h, p)) if p.bytes().all(|b| b.is_ascii_digit()) => h,
        _ => host,
    };
    if matches!(name, "127.0.0.1" | "localhost" | "[::1]") {
        Ok(())
    } else {
        Err("unexpected host")
    }
}

/// A connection's requests, one after another (keep-alive), until the client closes it.
pub(crate) fn handle_conn<S: Service>(service: &S, stream: TcpStream) -> std::io::Result<()> {
    // Longer than any tool call may take (`agents_mcp` waits a few minutes at most).
    stream.set_read_timeout(Some(Duration::from_secs(600)))?;
    let mut writer = stream.try_clone()?;
    let mut reader = BufReader::new(stream);
    while let Some(req) = read_request(&mut reader)? {
        if let Err(why) = check(&req) {
            respond(&mut writer, "403 Forbidden", Some("text/plain"), why.as_bytes())?;
            return Ok(());
        }
        let Some(token) = req.path.strip_prefix("/mcp/").map(|t| t.split(['?', '/']).next().unwrap_or("")) else {
            respond(&mut writer, "404 Not Found", None, b"")?;
            continue;
        };
        let Some(session) = service.session(token) else {
            respond(&mut writer, "404 Not Found", Some("text/plain"), b"unknown session")?;
            continue;
        };
        if req.method != "POST" {
            respond(&mut writer, "405 Method Not Allowed", None, b"")?;
            continue;
        }
        let parsed: Result<Value, _> = serde_json::from_slice(&req.body);
        let out = match parsed {
            Err(e) => Some(json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": format!("Parse error: {e}") } })),
            Ok(Value::Array(batch)) => {
                let replies: Vec<Value> = batch.iter().filter_map(|m| rpc(service, &session, m)).collect();
                (!replies.is_empty()).then_some(Value::Array(replies))
            }
            Ok(msg) => rpc(service, &session, &msg),
        };
        match out {
            Some(v) => respond(&mut writer, "200 OK", Some("application/json"), v.to_string().as_bytes())?,
            None => respond(&mut writer, "202 Accepted", None, b"")?,
        }
    }
    Ok(())
}

const PROTOCOLS: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/// One JSON-RPC message; `None` for notifications.
pub(crate) fn rpc<S: Service>(service: &S, session: &S::Session, msg: &Value) -> Option<Value> {
    let id = msg.get("id").cloned()?;
    let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
    let params = msg.get("params").cloned().unwrap_or(Value::Null);
    let result = match method {
        "initialize" => {
            let asked = params.get("protocolVersion").and_then(Value::as_str).unwrap_or("");
            let version = if PROTOCOLS.contains(&asked) { asked } else { PROTOCOLS[1] };
            let (name, title, instructions) = service.info(session);
            Ok(json!({
                "protocolVersion": version,
                "capabilities": { "tools": {} },
                "serverInfo": { "name": name, "title": title, "version": env!("CARGO_PKG_VERSION") },
                "instructions": instructions,
            }))
        }
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": service.tools(session) })),
        "tools/call" => {
            let name = params.get("name").and_then(Value::as_str).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            Ok(match service.call(session, name, &args) {
                Ok(content) => json!({ "content": content, "isError": false }),
                Err(e) => json!({ "content": [{ "type": "text", "text": e }], "isError": true }),
            })
        }
        _ => Err((-32601, format!("Method not found: {method}"))),
    };
    Some(match result {
        Ok(r) => json!({ "jsonrpc": "2.0", "id": id, "result": r }),
        Err((code, message)) => json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } }),
    })
}

/// Text content for a tool's answer.
pub(crate) fn text(s: impl Into<String>) -> Value {
    json!([{ "type": "text", "text": s.into() }])
}

/// `s` cut to at most `max` bytes (on a character boundary), saying so.
pub(crate) fn cap(s: &str, max: usize) -> String {
    if s.len() <= max {
        return s.to_string();
    }
    let mut end = max;
    while !s.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}\n… (cut off at {max} characters)", &s[..end])
}

/// A new secret for a chat's path.
pub(crate) fn token() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req(headers: &[(&str, &str)]) -> Request {
        Request {
            method: "POST".into(),
            path: "/mcp/x".into(),
            headers: headers.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect(),
            body: vec![],
        }
    }

    #[test]
    fn only_local_clients() {
        assert!(check(&req(&[("Host", "127.0.0.1:4000")])).is_ok());
        assert!(check(&req(&[("host", "localhost:4000")])).is_ok());
        assert!(check(&req(&[("Host", "127.0.0.1:4000"), ("Origin", "http://127.0.0.1:4000")])).is_err());
        assert!(check(&req(&[("Host", "evil.example:4000")])).is_err());
        assert!(check(&req(&[])).is_err());
    }

    #[test]
    fn reads_requests() {
        let raw = b"POST /mcp/abc HTTP/1.1\r\nHost: 127.0.0.1:1\r\nContent-Length: 2\r\n\r\n{}POST /mcp/abc HTTP/1.1\r\nHost: 127.0.0.1:1\r\nTransfer-Encoding: chunked\r\n\r\n3\r\n{\"a\r\n4\r\n\":1}\r\n0\r\n\r\n";
        let mut r = BufReader::new(&raw[..]);
        let a = read_request(&mut r).unwrap().unwrap();
        assert_eq!((a.method.as_str(), a.path.as_str(), a.body.as_slice()), ("POST", "/mcp/abc", &b"{}"[..]));
        let b = read_request(&mut r).unwrap().unwrap();
        assert_eq!(b.body, b"{\"a\":1}");
        assert!(read_request(&mut r).unwrap().is_none());
    }

    #[test]
    fn caps_long_text() {
        assert_eq!(cap("abc", 5), "abc");
        assert!(cap(&"é".repeat(10), 5).starts_with("éé"));
    }
}
