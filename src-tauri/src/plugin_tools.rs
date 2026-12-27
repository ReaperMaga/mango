//! Tools that plugins give agents (`mango.agents.registerTools`): one MCP server on 127.0.0.1 for all of them, with the
//! transport and checks of Mango's own (`mcp_http`). A secret path stands for one chat and one plugin server.
//!
//! The tools run in the plugin, in the window holding the chat: a call becomes a `plugin-tools://call` event, and that
//! window answers with `plugin_tool_answer`: taken (`started`), still at it (`working`, a sign of life), or how it ended.
//! What a plugin registers and answers is checked here all the same: names, sizes, and that a picture is one.
//!
//! One request is one call, held no longer than the CLI's own limit allows (`agents_mcp::wait_for`, see there). The window is
//! told how long that is, so a tool can end in time and say what it did not get to.

use std::collections::HashMap;
use std::net::TcpListener;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::agents_mcp::{wait_for, CLIENT_TIMEOUT_SECS};
use crate::mcp_http::{self, cap, Words};

/// What the forward into a remote environment is called; the agent sees each plugin server's own name.
const FORWARD: &str = "mango-plugins";

const MAX_TOOLS: usize = 32;
/// Bytes. Claude Code cuts longer ones off.
const MAX_WORDS: usize = 2000;
const MAX_SCHEMA: usize = 16_000;
const MAX_ARGS: usize = 100_000;
/// Calls of one chat that may run at once: a CLI runs those that only read beside each other.
const MAX_RUNNING: usize = 8;

const MAX_BLOCKS: usize = 50;
/// All the text of one answer (bytes); the rest is cut off.
const MAX_TEXT: usize = 60_000;
/// One picture and all of an answer's, in base64. Models take no larger one.
const MAX_PICTURE: usize = 5_000_000;
const MAX_PICTURES: usize = 16_000_000;

/* ---------- what the frontend gives and gets ---------- */

/// `PluginToolServer` in ipc.ts.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolServer {
    name: String,
    title: String,
    instructions: String,
    tools: Vec<Tool>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tool {
    name: String,
    description: String,
    input: Value,
    read_only: bool,
}

/// `PluginToolsMcp` in ipc.ts.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginToolsMcp {
    url: String,
    name: String,
    read_only_tools: Vec<String>,
    timeout_sec: u64,
}

/// A call for the window holding the chat (`plugin-tools://call`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ToolCall {
    call_id: String,
    thread_id: String,
    server: String,
    tool: String,
    args: Value,
    /// How long the agent waits for the answer.
    wait_ms: u64,
}

fn check(server: &ToolServer) -> Result<(), String> {
    if let Some(problem) = crate::mcp::name_problem(&server.name) {
        return Err(format!("\"{}\" can't name a plugin's tools: {problem}", cap(&server.name, 80)));
    }
    if server.title.len() > 200 || server.instructions.len() > MAX_WORDS {
        return Err(format!("The title or the instructions of {} are too long (at most {MAX_WORDS} bytes).", server.name));
    }
    if server.tools.is_empty() || server.tools.len() > MAX_TOOLS {
        return Err(format!("{} needs 1 to {MAX_TOOLS} tools.", server.name));
    }
    for (i, t) in server.tools.iter().enumerate() {
        let plain = !t.name.is_empty() && t.name.len() <= 64 && t.name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
        if !plain || server.tools[..i].iter().any(|o| o.name == t.name) {
            return Err(format!("\"{}\" can't name a tool: use letters, digits, - and _, each name once.", cap(&t.name, 80)));
        }
        if t.description.trim().is_empty() || t.description.len() > MAX_WORDS {
            return Err(format!("{} needs a description of at most {MAX_WORDS} bytes.", t.name));
        }
        if t.input["type"] != "object" || t.input.to_string().len() > MAX_SCHEMA {
            return Err(format!("The input of {} has to be a JSON schema of type object, at most {MAX_SCHEMA} bytes.", t.name));
        }
    }
    Ok(())
}

/// The content of an answer, made anew from what is known of it, so that nothing else goes along.
fn checked(content: Vec<Value>) -> Result<Value, String> {
    if content.len() > MAX_BLOCKS {
        return Err(format!("The tool answered with {} parts; {MAX_BLOCKS} is the most.", content.len()));
    }
    let (mut room, mut pictures) = (MAX_TEXT, 0);
    let mut out = Vec::with_capacity(content.len());
    for block in &content {
        match block["type"].as_str() {
            Some("text") => {
                let text = block["text"].as_str().unwrap_or("");
                if room > 0 {
                    out.push(json!({ "type": "text", "text": cap(text, room) }));
                }
                room = room.saturating_sub(text.len());
            }
            Some("image") => {
                let data = block["data"].as_str().unwrap_or("");
                pictures += data.len();
                if data.len() > MAX_PICTURE || pictures > MAX_PICTURES {
                    return Err("The tool answered with pictures that are too large.".into());
                }
                let mime = base64::engine::general_purpose::STANDARD.decode(data).ok().and_then(|bytes| picture_mime(&bytes));
                let mime = mime.ok_or("The tool answered with a picture that is no PNG, JPEG, GIF or WebP.")?;
                out.push(json!({ "type": "image", "data": data, "mimeType": mime }));
            }
            _ => return Err("The tool answered with something that is neither text nor a picture.".into()),
        }
    }
    Ok(Value::Array(out))
}

fn picture_mime(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
        [0xff, 0xd8, 0xff, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        _ => None,
    }
}

/* ---------- the calls ---------- */

#[derive(Clone)]
pub(crate) struct Session {
    thread: String,
    server: Arc<ToolServer>,
    wait: Duration,
}

enum State {
    /// Sent to the windows; none has taken it yet.
    Asked,
    Working,
    Ended(Result<Value, String>),
}

struct Call {
    thread: String,
    state: State,
    /// When it was asked, or its window was last heard of.
    heard: Instant,
}

/// How long the hub waits for windows. Short ones in tests.
#[derive(Clone, Copy)]
pub(crate) struct Timing {
    accept: Duration,
    /// Without a word from the window (it sends one every 25 s; a hidden window's clock can be a minute late).
    silent: Duration,
}

impl Default for Timing {
    fn default() -> Self {
        Timing { accept: Duration::from_secs(5), silent: Duration::from_secs(120) }
    }
}

type Emit = Box<dyn Fn(&ToolCall) + Send + Sync>;

/// Everything but the HTTP side, testable without an app.
pub(crate) struct Hub {
    sessions: Mutex<HashMap<String, Session>>,
    calls: Mutex<HashMap<String, Call>>,
    changed: Condvar,
    emit: Emit,
    timing: Timing,
}

impl Hub {
    pub(crate) fn new(emit: Emit, timing: Timing) -> Self {
        Hub { sessions: Mutex::default(), calls: Mutex::default(), changed: Condvar::new(), emit, timing }
    }

    /// The same tools again give the same token: a CLI kept between turns goes on with it. Others give a new one, so that a
    /// kept CLI is started anew and asks for them.
    pub(crate) fn register(&self, thread: &str, client: &str, server: ToolServer) -> Result<String, String> {
        check(&server)?;
        let wait = wait_for(client);
        let mut sessions = self.sessions.lock().unwrap();
        sessions.retain(|_, s| s.thread != thread || s.server.name != server.name || (*s.server == server && s.wait == wait));
        if let Some((token, _)) = sessions.iter().find(|(_, s)| s.thread == thread && s.server.name == server.name) {
            return Ok(token.clone());
        }
        let token = mcp_http::token();
        sessions.insert(token.clone(), Session { thread: thread.into(), server: Arc::new(server), wait });
        Ok(token)
    }

    /// A window's word on a call. Err when the call is unknown or over: the window can stop working on it.
    pub(crate) fn answer(&self, id: &str, state: &str, content: Option<Vec<Value>>, error: Option<String>) -> Result<(), String> {
        let next = match state {
            "started" | "working" => State::Working,
            "done" => State::Ended(checked(content.unwrap_or_default())),
            "error" => State::Ended(Err(cap(error.as_deref().map(str::trim).filter(|e| !e.is_empty()).unwrap_or("The tool failed."), MAX_TEXT))),
            other => return Err(format!("Unknown state: {other}")),
        };
        let mut calls = self.calls.lock().unwrap();
        let call = calls.get_mut(id).ok_or("No such call: it is over, or was never made.")?;
        if matches!(call.state, State::Ended(_)) {
            return Err("That call is over already.".into());
        }
        // Two windows can hold a chat for a moment: the second one leaves it to the first.
        if state == "started" && !matches!(call.state, State::Asked) {
            return Err("Another window took that call.".into());
        }
        call.state = next;
        call.heard = Instant::now();
        drop(calls);
        self.changed.notify_all();
        Ok(())
    }

    fn call(&self, session: &Session, name: &str, args: &Value) -> Result<Value, String> {
        if !session.server.tools.iter().any(|t| t.name == name) {
            return Err(format!("Unknown tool: {}", cap(name, 80)));
        }
        if !args.is_object() || args.to_string().len() > MAX_ARGS {
            return Err(format!("The arguments have to be an object of at most {MAX_ARGS} bytes."));
        }
        let id = format!("tool-{}", uuid::Uuid::new_v4().simple());
        {
            let mut calls = self.calls.lock().unwrap();
            if calls.values().filter(|c| c.thread == session.thread).count() >= MAX_RUNNING {
                return Err(format!("{MAX_RUNNING} calls of this chat are running already: wait for one to end."));
            }
            calls.insert(id.clone(), Call { thread: session.thread.clone(), state: State::Asked, heard: Instant::now() });
        }
        (self.emit)(&ToolCall {
            call_id: id.clone(),
            thread_id: session.thread.clone(),
            server: session.server.name.clone(),
            tool: name.into(),
            args: args.clone(),
            wait_ms: session.wait.as_millis() as u64,
        });
        self.wait(&id, Instant::now() + session.wait)
    }

    fn wait(&self, id: &str, until: Instant) -> Result<Value, String> {
        let mut calls = self.calls.lock().unwrap();
        loop {
            let now = Instant::now();
            let call = calls.get(id).ok_or("The call was lost.")?;
            let (due, why) = match call.state {
                State::Ended(_) => (now, ""),
                State::Asked => (call.heard + self.timing.accept, "No Mango window took the call: the chat may have been closed, or Mango is not answering."),
                State::Working => (call.heard + self.timing.silent, "Mango lost track of the call: its window closed or stopped answering."),
            };
            if now >= due || now >= until {
                return match calls.remove(id).map(|c| c.state) {
                    Some(State::Ended(result)) => result,
                    _ if now >= due => Err(why.into()),
                    _ => Err("The tool did not finish in time, and was stopped.".into()),
                };
            }
            calls = self.changed.wait_timeout(calls, due.min(until) - now).unwrap().0;
        }
    }
}

struct PluginTools(Arc<Hub>);

impl mcp_http::Service for PluginTools {
    type Session = Session;
    fn session(&self, token: &str) -> Option<Session> {
        self.0.sessions.lock().unwrap().get(token).cloned()
    }
    fn info(&self, s: &Session) -> (Words, Words, Words) {
        (s.server.name.clone().into(), s.server.title.clone().into(), s.server.instructions.clone().into())
    }
    fn tools(&self, s: &Session) -> Value {
        let tool = |t: &Tool| json!({ "name": t.name, "description": t.description, "inputSchema": t.input, "annotations": { "readOnlyHint": t.read_only } });
        s.server.tools.iter().map(tool).collect()
    }
    fn call(&self, session: &Session, name: &str, args: &Value) -> Result<Value, String> {
        self.0.call(session, name, args)
    }
}

/* ---------- the server in the app ---------- */

#[derive(Default)]
pub struct PluginToolsState(Mutex<Option<(u16, Arc<Hub>)>>);

/// Starts the server on 127.0.0.1. Returns its port.
fn start(hub: Arc<Hub>) -> Result<u16, String> {
    let failed = |e: std::io::Error| format!("Could not start the plugins' tools: {e}");
    let listener = TcpListener::bind("127.0.0.1:0").map_err(failed)?;
    let port = listener.local_addr().map_err(failed)?.port();
    let serve = move || mcp_http::serve(Arc::new(PluginTools(hub)), listener, "plugin-tools");
    std::thread::Builder::new().name("plugin-tools".into()).spawn(serve).map_err(failed)?;
    Ok(port)
}

fn started(app: &AppHandle) -> Result<(u16, Arc<Hub>), String> {
    let state = app.state::<PluginToolsState>();
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(there) = inner.as_ref() {
        return Ok(there.clone());
    }
    let events = app.clone();
    let hub = Arc::new(Hub::new(Box::new(move |call| { let _ = events.emit("plugin-tools://call", call); }), Timing::default()));
    Ok(inner.insert((start(hub.clone())?, hub)).clone())
}

/// A plugin's tools for a run of `client` in the project at `project_path`: on this computer, or (`env://…`) inside its
/// environment through a reverse SSH forward.
#[tauri::command]
pub async fn plugin_tools_mcp(app: AppHandle, thread_id: String, client: String, project_path: String, server: ToolServer) -> Result<PluginToolsMcp, String> {
    if thread_id.is_empty() || thread_id.len() > 200 {
        return Err("Invalid chat id".into());
    }
    crate::git::blocking(move || {
        let name = server.name.clone();
        let read_only_tools = server.tools.iter().filter(|t| t.read_only).map(|t| t.name.clone()).collect();
        let (port, hub) = started(&app)?;
        let token = hub.register(&thread_id, &client, server)?;
        let port = crate::browser_remote::agent_port(&app, &project_path, FORWARD, port)?.unwrap_or(port);
        Ok(PluginToolsMcp { url: format!("http://127.0.0.1:{port}/mcp/{token}"), name, read_only_tools, timeout_sec: CLIENT_TIMEOUT_SECS })
    })
    .await
}

/// A window's word on a call it took: `state` is started, working, done (with `content`) or error (with `error`).
#[tauri::command]
pub async fn plugin_tool_answer(app: AppHandle, call_id: String, state: String, content: Option<Vec<Value>>, error: Option<String>) -> Result<(), String> {
    let hub = app.state::<PluginToolsState>().0.lock().map_err(|e| e.to_string())?.as_ref().map(|(_, h)| h.clone());
    hub.ok_or("The plugins' tools are not running.")?.answer(&call_id, &state, content, error)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp_http::{rpc, Service};

    const PNG: &str = "iVBORw0KGgpyZXN0";

    fn server(names: &[&str]) -> ToolServer {
        let tool = |n: &&str| json!({ "name": n, "description": "Does it.", "input": { "type": "object" }, "readOnly": n.starts_with("get") });
        serde_json::from_value(json!({ "name": "kit", "title": "Kit", "instructions": "Look here.", "tools": names.iter().map(tool).collect::<Vec<_>>() })).unwrap()
    }

    /// A hub whose window is `window`, on a thread of its own for each call.
    fn hub(window: impl Fn(&Hub, ToolCall) + Send + Sync + 'static) -> Arc<Hub> {
        let window = Arc::new(window);
        Arc::new_cyclic(|me: &std::sync::Weak<Hub>| {
            let me = me.clone();
            let emit = move |call: &ToolCall| {
                let (me, call, window) = (me.clone(), call.clone(), window.clone());
                std::thread::spawn(move || if let Some(hub) = me.upgrade() { window(&hub, call) });
            };
            Hub::new(Box::new(emit), Timing { accept: Duration::from_millis(150), silent: Duration::from_millis(300) })
        })
    }

    fn session(hub: &Arc<Hub>, wait_ms: u64) -> Session {
        let token = hub.register("t-1", "claude", server(&["get", "put"])).unwrap();
        Session { wait: Duration::from_millis(wait_ms), ..PluginTools(hub.clone()).session(&token).unwrap() }
    }

    #[test]
    fn the_same_tools_keep_their_token() {
        let hub = hub(|_, _| {});
        let service = PluginTools(hub.clone());
        let one = hub.register("t-1", "claude", server(&["get"])).unwrap();
        assert_eq!(hub.register("t-1", "claude", server(&["get"])).unwrap(), one);
        let other = hub.register("t-2", "claude", server(&["get"])).unwrap();
        assert_ne!(other, one, "each chat has its own");
        let second = ToolServer { name: "second".into(), ..server(&["get"]) };
        let second = hub.register("t-1", "claude", second).unwrap();
        let new = hub.register("t-1", "claude", server(&["get", "put"])).unwrap();
        assert!(service.session(&one).is_none() && service.session("made-up").is_none(), "other tools: the old address is gone");
        assert!([new, other, second].iter().all(|t| service.session(t).is_some()));
    }

    #[test]
    fn what_a_plugin_registers_is_checked() {
        assert_eq!(check(&server(&["get"])), Ok(()));
        for name in ["", "mango-x", "a b", "a__b"] {
            assert!(check(&ToolServer { name: name.into(), ..server(&["get"]) }).is_err(), "{name}");
        }
        for tools in [&[][..], &["a b"], &["a", "a"], &[""], &["x"; MAX_TOOLS + 1]] {
            assert!(check(&server(tools)).is_err(), "{tools:?}");
        }
        assert!(check(&ToolServer { instructions: "x".repeat(MAX_WORDS + 1), ..server(&["get"]) }).is_err());
        let mut odd = server(&["get"]);
        odd.tools[0].input = json!({ "type": "string" });
        assert!(check(&odd).is_err());
        odd.tools[0].input = json!({ "type": "object", "description": "x".repeat(MAX_SCHEMA) });
        assert!(check(&odd).is_err());
    }

    #[test]
    fn a_call_is_answered_by_the_window() {
        let hub = hub(|hub, call| {
            hub.answer(&call.call_id, "started", None, None).unwrap();
            assert!(hub.answer(&call.call_id, "started", None, None).unwrap_err().contains("Another window"));
            // Longer than a silent window may take, but not silent.
            for _ in 0..4 {
                std::thread::sleep(Duration::from_millis(100));
                hub.answer(&call.call_id, "working", None, None).unwrap();
            }
            let said = format!("{} {} {}", call.thread_id, call.tool, call.args["q"]);
            let content = vec![json!({ "type": "text", "text": said, "extra": 1 }), json!({ "type": "image", "data": PNG, "mimeType": "text/html" })];
            hub.answer(&call.call_id, "done", Some(content), None).unwrap();
        });
        let service = PluginTools(hub.clone());
        let s = session(&hub, 5000);
        let list = rpc(&service, &s, &json!({ "id": 1, "method": "tools/list" })).unwrap();
        assert_eq!(list["result"]["tools"][0]["annotations"]["readOnlyHint"], true);
        assert_eq!(list["result"]["tools"][1]["annotations"]["readOnlyHint"], false);
        let out = rpc(&service, &s, &json!({ "id": 2, "method": "tools/call", "params": { "name": "get", "arguments": { "q": 7 } } })).unwrap();
        assert_eq!(out["result"]["isError"], false);
        assert_eq!(out["result"]["content"], json!([{ "type": "text", "text": "t-1 get 7" }, { "type": "image", "data": PNG, "mimeType": "image/png" }]));
        assert!(hub.calls.lock().unwrap().is_empty());
    }

    #[test]
    fn every_call_ends() {
        let nobody = hub(|_, _| {});
        let failed = |hub: &Arc<Hub>, wait: u64| hub.call(&session(hub, wait), "get", &json!({})).unwrap_err();
        assert!(failed(&nobody, 5000).contains("No Mango window"));
        let quiet = hub(|hub, call| hub.answer(&call.call_id, "started", None, None).unwrap());
        assert!(failed(&quiet, 5000).contains("lost track"));
        assert!(failed(&quiet, 100).contains("in time"));
        let refused = hub(|hub, call| hub.answer(&call.call_id, "error", None, Some("The turn was stopped.".into())).unwrap());
        assert_eq!(failed(&refused, 5000), "The turn was stopped.");
        for h in [&nobody, &quiet, &refused] {
            assert!(h.calls.lock().unwrap().is_empty(), "nothing stays behind");
        }
        assert!(quiet.answer("tool-gone", "working", None, None).is_err(), "the window hears that it can stop");
    }

    #[test]
    fn too_much_is_refused() {
        let quiet = hub(|hub, call| { let _ = hub.answer(&call.call_id, "started", None, None); });
        let s = session(&quiet, 5000);
        assert!(quiet.call(&s, "other", &json!({})).unwrap_err().contains("Unknown tool"));
        assert!(quiet.call(&s, "get", &json!([])).is_err());
        assert!(quiet.call(&s, "get", &json!({ "q": "x".repeat(MAX_ARGS) })).is_err());
        std::thread::scope(|scope| {
            for _ in 0..MAX_RUNNING {
                scope.spawn(|| quiet.call(&s, "get", &json!({})));
            }
            std::thread::sleep(Duration::from_millis(80));
            assert!(quiet.call(&s, "get", &json!({})).unwrap_err().contains("running already"));
        });

        let text = |n: usize| json!({ "type": "text", "text": "x".repeat(n) });
        let cut = checked(vec![text(MAX_TEXT - 5), text(10), text(10)]).unwrap();
        assert_eq!(cut.as_array().unwrap().len(), 2);
        assert!(cut[1]["text"].as_str().unwrap().contains("cut off"));
        let picture = |data: String| json!({ "type": "image", "data": data });
        assert!(checked(vec![picture("aGVsbG8=".into())]).is_err(), "no picture");
        assert!(checked(vec![picture(format!("{PNG}{}", "A".repeat(MAX_PICTURE)))]).is_err());
        assert!(checked(vec![picture(format!("{PNG}{}", "A".repeat(MAX_PICTURE - 16))); 4]).is_err());
        assert!(checked(vec![json!({ "type": "audio", "data": PNG })]).is_err());
        assert!(checked(vec![text(1); MAX_BLOCKS + 1]).is_err());
    }

    /// The real server with one tool that shows a picture, for a CLI to be tried against (`scripts/try-agent.ts --mcp`).
    /// `cargo test plugin_tools::tests::real_server -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_server() {
        let file = std::env::var("MANGO_TOOL_PICTURE").expect("MANGO_TOOL_PICTURE: a picture to answer with");
        let data = base64::engine::general_purpose::STANDARD.encode(std::fs::read(file).unwrap());
        let hub = hub(move |hub, call| {
            println!("{call:?}");
            hub.answer(&call.call_id, "done", Some(vec![json!({ "type": "image", "data": data })]), None).unwrap();
        });
        let token = hub.register("t-1", "claude", server(&["get"])).unwrap();
        println!("http://127.0.0.1:{}/mcp/{token}", start(hub).unwrap());
        std::thread::sleep(Duration::from_secs(600));
    }
}
