//! `mango-agents`: an MCP server that lets the agent of a chat ask another agent (another CLI or
//! provider, any model) something, and get its reply. Same transport and checks as the browser's
//! (`mcp_http`: 127.0.0.1 only, one secret path per chat, `Origin` and `Host` checked).
//!
//! The backend cannot run agents: the frontend does. A tool call becomes an `agents://call` event
//! (every window hears it; the one that holds the chat takes it) and the window reports back with
//! `agent_call_answer`: taken (`started`), what the other agent is doing (`working`, also a heartbeat),
//! and how it ended. Nothing from a tool call reaches a command line here: the frontend checks the
//! agent and model against what can run, and starts the run itself.
//!
//! Timeouts. An agent's turn can take many minutes, and each CLI's MCP client gives up on a request at
//! its own limit: Claude Code after 60 s unless the server's `timeout` (or MCP_TOOL_TIMEOUT) says more,
//! Codex after `tool_timeout_sec` (60 s by default), OpenCode's `execution` timeout is 12 h but its HTTP
//! client stops at 300 s. So no request is held open longer than a bound safely under the limit of the
//! client it was handed to (`wait_for`): a call still running then answers "still working" with its id,
//! and `wait_agent` waits again the same way, as often as needed. Mango raises the clients' own limits
//! where it can (`timeoutSec`, written by `agents/mcp.ts`) so fewer of those round trips are needed, but
//! the bound never depends on that having worked for more than the defaults allow.

use std::collections::HashMap;
use std::net::TcpListener;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::mcp_http::{self, text, Words};

pub const SERVER_NAME: &str = "mango-agents";
/// Tools that change nothing and spend nothing: they may run without asking.
const READ_ONLY: [&str; 2] = ["list_agents", "wait_agent"];
/// A prompt longer than this is refused (bytes).
const MAX_PROMPT: usize = 100_000;
/// A reply longer than this is cut (bytes).
const MAX_REPLY: usize = 60_000;
/// Calls of one chat that may run at once.
const MAX_RUNNING: usize = 3;
/// Calls that ended and were never collected are forgotten after this long.
const KEEP_ENDED: Duration = Duration::from_secs(30 * 60);
/// A reply that was handed out stays this long, so an answer lost on its way (a remote run's SSH connection
/// dropped while it went back) can be asked for again with `wait_agent`.
const KEEP_GIVEN: Duration = Duration::from_secs(10 * 60);
/// The limit Mango sets on the clients it can (seconds): well above `wait_for`.
pub(crate) const CLIENT_TIMEOUT_SECS: u64 = 600;

/// How long one request may wait for its answer (`plugin_tools`' too), by the CLI that calls. Each is safely under
/// that client's own limit with Mango's `CLIENT_TIMEOUT_SECS` set, and under its HTTP client's
/// fixed cap (300 s for Claude Code's and OpenCode's fetch). Any other client gets 50 s, under the
/// 60 s that Claude Code and Codex use by default.
pub(crate) fn wait_for(client: &str) -> Duration {
    match client {
        "claude" | "codex" | "opencode" => Duration::from_secs(240),
        _ => Duration::from_secs(50),
    }
}

/* ---------- what the frontend gets ---------- */

/// What a run is handed (`AgentsMcp` in ipc.ts).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentsMcp {
    pub url: String,
    pub name: String,
    pub read_only_tools: Vec<String>,
    /// The tool timeout to set for this server where the client lets us (seconds).
    pub timeout_sec: u64,
}

/// A tool call for the window holding the chat (`agents://call`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CallRequest {
    pub call_id: String,
    pub thread_id: String,
    /// list, ask, orchestrator_create or orchestrator_status.
    pub op: &'static str,
    pub agent: Option<String>,
    pub model: Option<String>,
    pub prompt: Option<String>,
    pub title: Option<String>,
}

/* ---------- the calls ---------- */

#[derive(Clone)]
pub(crate) struct Session {
    agents: bool,
    orchestrator: bool,
    thread: String,
    wait: Duration,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum End {
    Done,
    Error,
    Stopped,
}

#[derive(Debug, Clone)]
enum State {
    /// Sent to the windows; none has taken it yet.
    Asked,
    Working,
    Ended { how: End, text: String },
}

struct Call {
    thread: String,
    /// "ask" or "list".
    op: &'static str,
    state: State,
    /// "Codex (gpt-5.5)": who was asked, as the window says.
    label: String,
    activity: Option<String>,
    asked: Instant,
    heard: Instant,
    ended: Option<Instant>,
    /// When its reply (or failure) was handed to the agent.
    given: Option<Instant>,
}

/// How long the hub waits for windows. Short ones in tests.
#[derive(Clone, Copy)]
pub(crate) struct Timing {
    /// For a window to take a call.
    pub accept: Duration,
    /// For a window to answer `list_agents`.
    pub list: Duration,
    /// Without a word from the window (it sends one at least every 30 s), the call is lost.
    pub silent: Duration,
}

impl Default for Timing {
    fn default() -> Self {
        Timing { accept: Duration::from_secs(5), list: Duration::from_secs(20), silent: Duration::from_secs(120) }
    }
}

type Emit = Box<dyn Fn(&CallRequest) + Send + Sync>;

/// The sessions and calls of the server: everything but the HTTP side, testable without an app.
pub(crate) struct Hub {
    sessions: Mutex<HashMap<String, Session>>,
    calls: Mutex<HashMap<String, Call>>,
    changed: Condvar,
    emit: Emit,
    timing: Timing,
}

/// What a waiting request saw.
enum Seen {
    Ended(End, String),
    Running(Option<String>),
    Gone,
}

impl Hub {
    pub(crate) fn new(emit: Emit, timing: Timing) -> Self {
        Hub { sessions: Mutex::new(HashMap::new()), calls: Mutex::new(HashMap::new()), changed: Condvar::new(), emit, timing }
    }

    /// Reuse a token while the chat has the same capabilities.
    pub(crate) fn register(&self, thread: &str, client: &str, agents: bool, orchestrator: bool) -> String {
        let mut sessions = self.sessions.lock().unwrap();
        // A kept CLI must rediscover its tools when the user changes permissions.
        sessions.retain(|_, s| s.thread != thread || (s.agents == agents && s.orchestrator == orchestrator));
        let existing = sessions.iter().find(|(_, s)| s.thread == thread).map(|(t, _)| t.clone());
        let tok = existing.unwrap_or_else(mcp_http::token);
        sessions.insert(tok.clone(), Session { agents, orchestrator, thread: thread.to_string(), wait: wait_for(client) });
        tok
    }

    fn session(&self, token: &str) -> Option<Session> {
        self.sessions.lock().unwrap().get(token).cloned()
    }

    /// A window's word on a call. Err when the call is unknown (or already over).
    pub(crate) fn answer(&self, call_id: &str, state: &str, text: Option<String>, activity: Option<String>, label: Option<String>) -> Result<(), String> {
        let mut calls = self.calls.lock().unwrap();
        let call = calls.get_mut(call_id).ok_or("No such call: it ended or was never made.")?;
        if matches!(call.state, State::Ended { .. }) {
            return Err("That call is over already.".into());
        }
        call.heard = Instant::now();
        if let Some(l) = label.filter(|l| !l.trim().is_empty()) {
            call.label = mcp_http::cap(l.trim(), 200);
        }
        if let Some(a) = activity {
            call.activity = (!a.trim().is_empty()).then(|| mcp_http::cap(a.trim(), 300));
        }
        let end = |how| State::Ended { how, text: mcp_http::cap(text.as_deref().unwrap_or("").trim(), MAX_REPLY) };
        call.state = match state {
            "started" | "working" => State::Working,
            "done" => end(End::Done),
            "error" => end(End::Error),
            "stopped" => end(End::Stopped),
            other => return Err(format!("Unknown state: {other}")),
        };
        if matches!(call.state, State::Ended { .. }) {
            call.ended = Some(Instant::now());
        }
        drop(calls);
        self.changed.notify_all();
        Ok(())
    }

    /// A new call of `thread`, sent to the windows.
    fn start(&self, thread: &str, op: &'static str, args: &Value) -> Result<String, String> {
        let s = |k: &str| args.get(k).and_then(Value::as_str).map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
        let id = format!("call-{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);
        {
            let mut calls = self.calls.lock().unwrap();
            calls.retain(|_, c| match c.given {
                Some(at) => at.elapsed() < KEEP_GIVEN,
                None => c.ended.is_none_or(|at| at.elapsed() < KEEP_ENDED),
            });
            if op == "ask" {
                let running = calls.values().filter(|c| c.thread == thread && !matches!(c.state, State::Ended { .. })).count();
                if running >= MAX_RUNNING {
                    return Err(format!("{MAX_RUNNING} calls of this chat are running already: wait for one with wait_agent first."));
                }
            }
            let now = Instant::now();
            calls.insert(id.clone(), Call {
                thread: thread.to_string(),
                op,
                state: State::Asked,
                label: s("agent").unwrap_or_else(|| "The other agent".into()),
                activity: None,
                asked: now,
                heard: now,
                ended: None,
                given: None,
            });
        }
        (self.emit)(&CallRequest {
            call_id: id.clone(),
            thread_id: thread.to_string(),
            op,
            agent: s("agent"),
            model: s("model"),
            prompt: s("prompt"),
            title: s("title"),
        });
        Ok(id)
    }

    /// Wait until the call ends or `until`, whichever is first. A call nobody took within `accept`,
    /// or whose window went quiet, ends with an error here.
    fn wait_until(&self, id: &str, until: Instant) -> Seen {
        let mut calls = self.calls.lock().unwrap();
        loop {
            let Some(call) = calls.get_mut(id) else { return Seen::Gone };
            let now = Instant::now();
            match &call.state {
                State::Ended { how, text } => return Seen::Ended(*how, text.clone()),
                State::Asked if now >= call.asked + self.timing.accept => {
                    call.state = State::Ended {
                        how: End::Error,
                        text: "No Mango window took the call: the chat may have been closed, or Mango is not answering.".into(),
                    };
                    call.ended = Some(now);
                    continue;
                }
                State::Working if now >= call.heard + self.timing.silent => {
                    call.state = State::Ended {
                        how: End::Error,
                        text: "Mango lost track of the call (its window closed or stopped answering). The called chat may still have the reply.".into(),
                    };
                    call.ended = Some(now);
                    continue;
                }
                _ => {}
            }
            if now >= until {
                return Seen::Running(call.activity.clone());
            }
            let next = match call.state {
                State::Asked => (call.asked + self.timing.accept).min(until),
                _ => (call.heard + self.timing.silent).min(until),
            };
            let (guard, _) = self.changed.wait_timeout(calls, next.saturating_duration_since(now)).unwrap();
            calls = guard;
        }
    }

    fn label(&self, id: &str) -> String {
        self.calls.lock().unwrap().get(id).map(|c| c.label.clone()).unwrap_or_else(|| "The other agent".into())
    }

    fn forget(&self, id: &str) {
        self.calls.lock().unwrap().remove(id);
    }

    /// Note that the call's end was handed out; true when it had been already.
    fn give(&self, id: &str) -> bool {
        let mut calls = self.calls.lock().unwrap();
        let Some(call) = calls.get_mut(id) else { return false };
        let before = call.given.is_some();
        call.given = Some(Instant::now());
        before
    }

    /// The call `wait_agent` without an id means: this chat's oldest call whose end was not handed out yet,
    /// else the one handed out last (its answer may have been lost on the way).
    fn pick(&self, thread: &str) -> Option<String> {
        let calls = self.calls.lock().unwrap();
        let mine = || calls.iter().filter(|(_, c)| c.thread == thread && c.op == "ask");
        mine().filter(|(_, c)| c.given.is_none()).min_by_key(|(_, c)| c.asked).map(|(id, _)| id.clone())
            .or_else(|| mine().max_by_key(|(_, c)| c.given).map(|(id, _)| id.clone()))
    }

    /// What a request says after waiting: the reply, an error, or "still working".
    fn outcome(&self, id: &str, seen: Seen) -> Result<String, String> {
        let label = self.label(id);
        match seen {
            Seen::Ended(how, text) => {
                // Kept a while after it is handed out: a remote run's answer can be lost when its connection drops.
                let again = if self.give(id) { "(This reply was handed out before; it is given again in case it did not arrive.)\n\n" } else { "" };
                let said = match how {
                    End::Done if text.is_empty() => Ok(format!("{label} finished without a written reply.")),
                    End::Done => Ok(format!("{label} replied:\n\n{text}")),
                    End::Stopped => Err(format!("The call was stopped before {label} replied.")),
                    End::Error => Err(if text.is_empty() { format!("{label} failed without saying why.") } else { text }),
                };
                said.map(|t| format!("{again}{t}")).map_err(|e| format!("{again}{e}"))
            }
            Seen::Running(activity) => {
                let doing = activity.map(|a| format!(" Latest step: {a}.")).unwrap_or_default();
                Ok(format!(
                    "{label} is still working on it.{doing}\nCall wait_agent with id \"{id}\" to wait for its reply (call it again while it works). You may do other work in between."
                ))
            }
            Seen::Gone => Err(unknown(id)),
        }
    }

    fn list(&self, session: &Session) -> Result<Value, String> {
        self.quick(session, "list", &json!({}))
    }

    fn quick(&self, session: &Session, op: &'static str, args: &Value) -> Result<Value, String> {
        let id = self.start(&session.thread, op, args)?;
        let seen = self.wait_until(&id, Instant::now() + self.timing.list);
        match seen {
            Seen::Ended(End::Done, list) => {
                self.forget(&id);
                Ok(text(list))
            }
            Seen::Running(_) => {
                self.forget(&id);
                Err("Mango did not answer the request in time.".into())
            }
            other => self.outcome(&id, other).map(text),
        }
    }

    fn ask(&self, session: &Session, args: &Value) -> Result<Value, String> {
        let prompt = args.get("prompt").and_then(Value::as_str).unwrap_or("").trim();
        if prompt.is_empty() {
            return Err("Give the prompt: what the other agent should do or answer.".into());
        }
        if prompt.len() > MAX_PROMPT {
            return Err(format!("The prompt is too long ({} characters; at most {MAX_PROMPT}). Point to files instead of pasting them: the other agent sees the same folder.", prompt.len()));
        }
        let agent = args.get("agent").and_then(Value::as_str).unwrap_or("").trim();
        if agent.is_empty() || agent.len() > 64 {
            return Err("Say which agent to ask (an id from list_agents).".into());
        }
        for k in ["model", "title"] {
            if args.get(k).and_then(Value::as_str).is_some_and(|v| v.len() > 200) {
                return Err(format!("{k} is too long."));
            }
        }
        let id = self.start(&session.thread, "ask", args)?;
        let seen = self.wait_until(&id, Instant::now() + session.wait);
        self.outcome(&id, seen).map(text)
    }

    fn wait(&self, session: &Session, args: &Value) -> Result<Value, String> {
        let given = args.get("id").and_then(Value::as_str).unwrap_or("").trim().to_string();
        // No id (it was lost with a broken answer): this chat's call that is still to collect.
        let id = if given.is_empty() {
            self.pick(&session.thread).ok_or("This chat has no call to wait for: none is running, and no reply is left to collect.")?
        } else {
            given
        };
        // Only this chat's calls: another chat's id is as unknown as a made-up one.
        let mine = self.calls.lock().unwrap().get(&id).is_some_and(|c| c.thread == session.thread);
        if !mine {
            return Err(unknown(&id));
        }
        let seen = self.wait_until(&id, Instant::now() + session.wait);
        self.outcome(&id, seen).map(text)
    }
}

fn unknown(id: &str) -> String {
    format!("There is no call with id \"{id}\" in this chat: the id is wrong, or its reply was handed out a while ago. Use the id an ask_agent answer named, or call wait_agent without an id.")
}

/* ---------- MCP ---------- */

const INSTRUCTIONS: &str = "Mango, the app the user runs you in, can ask other coding agents for you: another \
CLI (Claude Code, Codex, OpenCode) or another model provider, with any of their models. Use it for a second opinion \
(a review of a plan or a change, a risky migration, a bug you are stuck on) or to hand off a self-contained piece of \
work to an agent better suited to it. The other agent works in the same folder and sees the same files, but knows \
nothing of this conversation: write a prompt that stands on its own. list_agents says which agents can be called now. \
ask_agent waits for the reply; a long task answers \"still working\" with an id, and wait_agent waits again. If a \
call broke off with a connection error, the other agent goes on: call wait_agent without an id to collect it. Each \
call starts a chat of its own in Mango, which the user can open, and spends that agent's account.";

const ORCHESTRATOR: &str = "When asked for an Orchestrator, use orchestrator_create for the native Mango Orchestrator in this project. Never substitute subagents. The user reviews the draft before starting. Check progress and the final reply with orchestrator_status.";

fn tools() -> Value {
    let read_only = json!({ "readOnlyHint": true });
    json!([
        { "name": "list_agents", "title": "Agents you can ask", "annotations": read_only,
          "description": "The agents Mango can run for you right now (installed and signed in, or a provider with a key), with their ids and models. Use an id and a model from here with ask_agent.",
          "inputSchema": { "type": "object", "properties": {} } },
        { "name": "ask_agent", "title": "Ask another agent",
          "description": "Ask another agent (another CLI or model provider) to do or answer something, and get its final reply. It runs in a new chat in Mango, in the same folder as you, with the same permission mode: it can read (and, if allowed, change) the same files. It knows nothing of this conversation: your prompt is all it gets, so say what you want, where to look and what to report. Waits for the reply up to a few minutes; if the agent is still working then, the answer says so and gives an id for wait_agent.",
          "inputSchema": { "type": "object", "properties": {
              "agent": { "type": "string", "description": "The agent's id from list_agents, e.g. codex or claude." },
              "model": { "type": "string", "description": "One of that agent's models from list_agents. Left out: its default." },
              "prompt": { "type": "string", "description": "Everything the other agent needs to know: the task or question, the files involved, what to report back." },
              "title": { "type": "string", "description": "A short title for the chat Mango shows (a few words)." }
          }, "required": ["agent", "prompt"] } },
        { "name": "wait_agent", "title": "Wait for an agent's reply", "annotations": read_only,
          "description": "Wait again for the reply of an ask_agent call that was still working (by the id its answer gave). Returns the reply, or says the agent is still working and what it is doing now: then call wait_agent again. Without an id it takes this chat's call that is left to collect, e.g. after an ask_agent or wait_agent call failed with a connection error (the other agent keeps working meanwhile).",
          "inputSchema": { "type": "object", "properties": {
              "id": { "type": "string", "description": "The call's id from ask_agent's answer. Leave it out when you do not have it." }
          } } }
    ])
}

struct Agents {
    hub: Arc<Hub>,
}

impl mcp_http::Service for Agents {
    type Session = Session;
    fn session(&self, token: &str) -> Option<Session> {
        self.hub.session(token)
    }
    fn info(&self, session: &Self::Session) -> (Words, Words, Words) {
        static BOTH: std::sync::LazyLock<String> =
            std::sync::LazyLock::new(|| format!("{ORCHESTRATOR}\n{INSTRUCTIONS}"));
        let instructions = match (session.agents, session.orchestrator) {
            (true, true) => BOTH.as_str(),
            (false, true) => ORCHESTRATOR,
            _ => INSTRUCTIONS,
        };
        (SERVER_NAME.into(), "Mango agents".into(), instructions.into())
    }
    fn tools(&self, session: &Self::Session) -> Value {
        let mut list = if session.agents { tools() } else { json!([]) };
        if session.orchestrator {
            list.as_array_mut().unwrap().extend([
                json!({ "name": "orchestrator_create", "description": ORCHESTRATOR,
                    "inputSchema": { "type": "object", "additionalProperties": false,
                        "properties": { "prompt": { "type": "string", "description": "A self-contained goal with relevant context from this chat.", "maxLength": 12000 } },
                        "required": ["prompt"] } }),
                json!({ "name": "orchestrator_status", "description": "Read the state, progress and result of this chat's Mango Orchestrator run.",
                    "annotations": { "readOnlyHint": true }, "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false } }),
            ]);
        }
        list
    }
    fn call(&self, session: &Session, name: &str, args: &Value) -> Result<Value, String> {
        match name {
            "orchestrator_create" if session.orchestrator => {
                let goal = args.get("prompt").and_then(Value::as_str).unwrap_or("").trim();
                if goal.is_empty() || goal.chars().count() > 12000 {
                    return Err("Give a goal of up to 12000 characters.".into());
                }
                self.hub.quick(session, "orchestrator_create", &json!({ "prompt": goal }))
            }
            "orchestrator_status" if session.orchestrator => self.hub.quick(session, "orchestrator_status", &json!({})),
            _ if !session.agents => Err("Tool unavailable in this chat.".into()),
            "list_agents" => self.hub.list(session),
            "ask_agent" => self.hub.ask(session, args),
            "wait_agent" => self.hub.wait(session, args),
            _ => Err(format!("Unknown tool: {name}")),
        }
    }
}

/* ---------- the server in the app ---------- */

#[derive(Default)]
pub struct AgentsMcpState {
    inner: Mutex<Option<(u16, Arc<Hub>)>>,
}

/// Start the server on 127.0.0.1 (once), with `hub`. Returns its port.
pub(crate) fn start(hub: Arc<Hub>) -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("Could not start the agents server: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    std::thread::Builder::new()
        .name("agents-mcp".into())
        .spawn(move || mcp_http::serve(Arc::new(Agents { hub }), listener, "agents-mcp"))
        .map_err(|e| e.to_string())?;
    Ok(port)
}

fn started(app: &AppHandle) -> Result<(u16, Arc<Hub>), String> {
    let state = app.state::<AgentsMcpState>();
    let mut inner = state.inner.lock().map_err(|e| e.to_string())?;
    if let Some((port, hub)) = inner.as_ref() {
        return Ok((*port, hub.clone()));
    }
    let events = app.clone();
    let hub = Arc::new(Hub::new(Box::new(move |req| { let _ = events.emit("agents://call", req); }), Timing::default()));
    let port = start(hub.clone())?;
    *inner = Some((port, hub.clone()));
    Ok((port, hub))
}

/// The chat's `mango-agents` server, for a run of `client` (the CLI: claude, codex, opencode) in the project at
/// `project_path`: on this computer, or (`env://…`) inside its environment through a reverse SSH forward.
#[tauri::command]
pub async fn agents_mcp(app: AppHandle, thread_id: String, client: String, project_path: String, agents: bool, orchestrator: bool) -> Result<AgentsMcp, String> {
    if thread_id.is_empty() || thread_id.len() > 200 {
        return Err("Invalid chat id".into());
    }
    crate::git::blocking(move || {
        let (port, hub) = started(&app)?;
        let token = hub.register(&thread_id, &client, agents, orchestrator);
        // A run in a remote environment calls through a forward into the environment, as the browser tools do.
        // Its requests arrive from that forward with the loopback `Host` of the port inside, which `mcp_http::check` admits.
        let base = match crate::browser_remote::agent_port(&app, &project_path, SERVER_NAME, port)? {
            Some(inside) => format!("http://127.0.0.1:{inside}"),
            None => format!("http://127.0.0.1:{port}"),
        };
        Ok(AgentsMcp {
            url: format!("{base}/mcp/{token}"),
            name: SERVER_NAME.into(),
            read_only_tools: READ_ONLY.iter().filter(|_| agents).copied()
                .chain(orchestrator.then_some("orchestrator_status")).map(String::from).collect(),
            timeout_sec: CLIENT_TIMEOUT_SECS,
        })
    })
    .await
}

/// A window's word on a call it took (`agents://call`): `state` is started, working, done, error or stopped.
#[tauri::command]
pub async fn agent_call_answer(
    app: AppHandle,
    call_id: String,
    state: String,
    text: Option<String>,
    activity: Option<String>,
    label: Option<String>,
) -> Result<(), String> {
    let hub = app.state::<AgentsMcpState>().inner.lock().map_err(|e| e.to_string())?.as_ref().map(|(_, h)| h.clone());
    let hub = hub.ok_or("The agents server is not running.")?;
    hub.answer(&call_id, &state, text, activity, label)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpStream;
    use std::sync::Weak;

    fn quick() -> Timing {
        Timing { accept: Duration::from_millis(300), list: Duration::from_millis(500), silent: Duration::from_secs(5) }
    }

    /// A hub whose windows are `frontend`, run on a thread of its own for each request.
    fn hub_with(frontend: impl Fn(Arc<Hub>, CallRequest) + Send + Sync + 'static) -> Arc<Hub> {
        hub_timed(frontend, quick())
    }

    fn hub_timed(frontend: impl Fn(Arc<Hub>, CallRequest) + Send + Sync + 'static, timing: Timing) -> Arc<Hub> {
        let frontend = Arc::new(frontend);
        Arc::new_cyclic(|me: &Weak<Hub>| {
            let me = me.clone();
            Hub::new(
                Box::new(move |req| {
                    let (me, req, frontend) = (me.clone(), req.clone(), frontend.clone());
                    std::thread::spawn(move || {
                        if let Some(hub) = me.upgrade() {
                            frontend(hub, req)
                        }
                    });
                }),
                timing,
            )
        })
    }

    fn session(wait_ms: u64) -> Session {
        Session { agents: true, orchestrator: false, thread: "t-1".into(), wait: Duration::from_millis(wait_ms) }
    }

    fn content(v: &Value) -> String {
        v[0]["text"].as_str().unwrap().to_string()
    }

    /// A frontend that answers after `delay` with a reply naming the prompt.
    fn answers_after(delay: Duration) -> impl Fn(Arc<Hub>, CallRequest) + Send + Sync {
        move |hub, req| {
            if req.op == "list" {
                hub.answer(&req.call_id, "done", Some("codex: Codex (models: default)".into()), None, None).unwrap();
                return;
            }
            hub.answer(&req.call_id, "started", None, None, Some("Codex (gpt-5.5)".into())).unwrap();
            hub.answer(&req.call_id, "working", None, Some("Read src/lib.rs".into()), None).unwrap();
            std::thread::sleep(delay);
            let _ = hub.answer(&req.call_id, "done", Some(format!("Looked at: {}", req.prompt.unwrap_or_default())), None, None);
        }
    }

    #[test]
    fn a_call_answered_by_the_window() {
        let hub = hub_with(answers_after(Duration::from_millis(50)));
        let out = hub.ask(&session(2000), &json!({ "agent": "codex", "prompt": "is this safe?" })).unwrap();
        assert_eq!(content(&out), "Codex (gpt-5.5) replied:\n\nLooked at: is this safe?");
        // Collected: kept only as handed out (for a while, in case the answer was lost), and it no longer counts as running.
        assert!(hub.calls.lock().unwrap().values().all(|c| c.given.is_some() && matches!(c.state, State::Ended { .. })));
        assert!(content(&hub.list(&session(10)).unwrap()).starts_with("codex"));
    }

    #[test]
    fn a_long_call_is_collected_with_wait_agent() {
        let hub = hub_with(answers_after(Duration::from_millis(600)));
        let s = session(150);
        let first = content(&hub.ask(&s, &json!({ "agent": "codex", "prompt": "migrate" })).unwrap());
        assert!(first.contains("still working"), "{first}");
        assert!(first.contains("Latest step: Read src/lib.rs."), "{first}");
        let id = first.split('"').nth(1).unwrap().to_string();
        assert!(id.starts_with("call-"));
        // Waits again the same way until the reply is there.
        let mut reply = String::new();
        for _ in 0..20 {
            reply = content(&hub.wait(&s, &json!({ "id": id })).unwrap());
            if !reply.contains("still working") {
                break;
            }
        }
        assert!(reply.ends_with("Looked at: migrate"), "{reply}");
        // Given again on request (an answer can be lost when a remote run's connection drops), saying so.
        let again = content(&hub.wait(&s, &json!({ "id": id })).unwrap());
        assert!(again.starts_with("(This reply was handed out before") && again.ends_with("Looked at: migrate"), "{again}");
    }

    #[test]
    fn unknown_ids_and_other_chats_calls() {
        let hub = hub_with(answers_after(Duration::from_millis(400)));
        assert!(hub.wait(&session(10), &json!({ "id": "call-nope" })).unwrap_err().contains("no call with id"));
        let first = content(&hub.ask(&session(50), &json!({ "agent": "codex", "prompt": "x" })).unwrap());
        let id = first.split('"').nth(1).unwrap().to_string();
        let other = Session { agents: true, orchestrator: false, thread: "t-2".into(), wait: Duration::from_millis(10) };
        assert!(hub.wait(&other, &json!({ "id": id })).is_err());
    }

    /// A remote run's request breaks off when its SSH connection drops: the call goes on, and `wait_agent`
    /// without an id collects it (the agent never saw the id), or hands a lost reply out again.
    #[test]
    fn a_call_cut_off_is_collected_without_its_id() {
        let hub = hub_with(answers_after(Duration::from_millis(300)));
        let s = session(2000);
        assert!(hub.wait(&s, &json!({})).unwrap_err().contains("no call to wait for"));
        // The request that started it is gone (as if its connection dropped): only the call is left.
        let id = hub.start("t-1", "ask", &json!({ "agent": "codex", "prompt": "cut off" })).unwrap();
        let reply = content(&hub.wait(&s, &json!({})).unwrap());
        assert!(reply.ends_with("Looked at: cut off"), "{reply}");
        // That answer may be lost too: asking again without an id gives it once more.
        let again = content(&hub.wait(&s, &json!({})).unwrap());
        assert!(again.contains("handed out before") && again.ends_with("Looked at: cut off"), "{again}");
        // Another chat never gets it.
        let other = Session { agents: true, orchestrator: false, thread: "t-2".into(), wait: Duration::from_millis(10) };
        assert!(hub.wait(&other, &json!({})).is_err());
        assert!(hub.wait(&other, &json!({ "id": id })).is_err());
    }

    #[test]
    fn no_window_errors_and_stops_and_limits() {
        let silent = hub_with(|_, _| {});
        let e = silent.ask(&session(2000), &json!({ "agent": "codex", "prompt": "x" })).unwrap_err();
        assert!(e.contains("No Mango window"), "{e}");
        assert!(silent.ask(&session(10), &json!({ "agent": "codex", "prompt": "  " })).is_err());
        assert!(silent.ask(&session(10), &json!({ "agent": "codex", "prompt": "x".repeat(MAX_PROMPT + 1) })).is_err());

        let stopped = hub_with(|hub, req| {
            hub.answer(&req.call_id, "started", None, None, None).unwrap();
            hub.answer(&req.call_id, "stopped", None, None, None).unwrap();
        });
        assert!(stopped.ask(&session(2000), &json!({ "agent": "codex", "prompt": "x" })).unwrap_err().contains("stopped"));

        let failed = hub_with(|hub, req| hub.answer(&req.call_id, "error", Some("Codex is not signed in.".into()), None, None).unwrap());
        assert_eq!(failed.ask(&session(2000), &json!({ "agent": "codex", "prompt": "x" })).unwrap_err(), "Codex is not signed in.");

        let slow = hub_with(answers_after(Duration::from_secs(3)));
        for _ in 0..MAX_RUNNING {
            assert!(content(&slow.ask(&session(30), &json!({ "agent": "codex", "prompt": "x" })).unwrap()).contains("still working"));
        }
        assert!(slow.ask(&session(30), &json!({ "agent": "codex", "prompt": "x" })).unwrap_err().contains("running already"));
    }

    fn post(port: u16, path: &str, headers: &[(&str, &str)], body: &str) -> (u16, String) {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let mut head = format!("POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n", body.len());
        for (k, v) in headers {
            head.push_str(&format!("{k}: {v}\r\n"));
        }
        s.write_all(format!("{head}\r\n{body}").as_bytes()).unwrap();
        let mut r = BufReader::new(s);
        let mut status = String::new();
        r.read_line(&mut status).unwrap();
        let code: u16 = status.split(' ').nth(1).unwrap().parse().unwrap();
        let mut len = 0;
        loop {
            let mut line = String::new();
            r.read_line(&mut line).unwrap();
            if line.trim().is_empty() {
                break;
            }
            if let Some(v) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                len = v.trim().parse().unwrap();
            }
        }
        let mut buf = vec![0; len];
        r.read_exact(&mut buf).unwrap();
        (code, String::from_utf8(buf).unwrap())
    }

    #[test]
    fn http_round_trip_with_checks() {
        let hub = hub_with(answers_after(Duration::from_millis(20)));
        let token = hub.register("t-1", "claude", true, false);
        assert_eq!(hub.register("t-1", "claude", true, false), token, "one token per chat");
        let port = start(hub.clone()).unwrap();
        let path = format!("/mcp/{token}");

        let (code, body) = post(port, &path, &[], r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}"#);
        assert_eq!(code, 200);
        let v: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(v["result"]["serverInfo"]["name"], SERVER_NAME);
        assert!(v["result"]["instructions"].as_str().unwrap().contains("knows"));

        let (_, body) = post(port, &path, &[], r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#);
        let v: Value = serde_json::from_str(&body).unwrap();
        let names: Vec<&str> = v["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(names, ["list_agents", "ask_agent", "wait_agent"]);

        let call = r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"ask_agent","arguments":{"agent":"codex","prompt":"hello"}}}"#;
        let (_, body) = post(port, &path, &[], call);
        let v: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(v["result"]["isError"], false);
        assert!(v["result"]["content"][0]["text"].as_str().unwrap().ends_with("Looked at: hello"));

        // A notification gets no body.
        assert_eq!(post(port, &path, &[], r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#).0, 202);
        // Wrong secret, a web page, another host.
        assert_eq!(post(port, "/mcp/not-the-token", &[], call).0, 404);
        assert_eq!(post(port, &path, &[("Origin", "http://127.0.0.1")], call).0, 403);
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.write_all(format!("POST {path} HTTP/1.1\r\nHost: evil.example\r\nContent-Length: 2\r\n\r\n{{}}").as_bytes()).unwrap();
        let mut first = String::new();
        BufReader::new(s).read_line(&mut first).unwrap();
        assert!(first.contains("403"), "{first}");
    }

    /// Claude Code against the real server: a reply that takes longer than its default 60 s HTTP limit arrives
    /// in one `ask_agent` call, because the server's `timeout` (as `agents/mcp.ts` writes it) lifts that limit.
    /// Spends one tiny Haiku turn. `cargo test real_claude_waits -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_claude_waits_past_its_default_limit() {
        let hub = hub_timed(answers_after(Duration::from_secs(75)), Timing::default());
        let token = hub.register("t-1", "claude", true, false);
        let port = start(hub).unwrap();
        let config = json!({ "mcpServers": { SERVER_NAME: { "type": "http", "url": format!("http://127.0.0.1:{port}/mcp/{token}"), "timeout": CLIENT_TIMEOUT_SECS * 1000 } } });
        let dir = std::env::temp_dir().join(format!("mango-agents-mcp-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut cmd = std::process::Command::new(crate::bin::find("claude").expect("claude on PATH"));
        crate::bin::hide_console(&mut cmd);
        let out = cmd
            .current_dir(&dir)
            .args(["-p", "--model", "haiku", "--strict-mcp-config", "--mcp-config", &config.to_string()])
            .arg("--allowedTools=mcp__mango-agents__ask_agent")
            .arg("Call the ask_agent tool once with agent \"codex\" and prompt \"ping\". Then reply with only the text it returned.")
            .output()
            .unwrap();
        let said = String::from_utf8_lossy(&out.stdout);
        println!("{:?}\n{said}\n{}", out.status, String::from_utf8_lossy(&out.stderr));
        assert!(said.contains("Looked at: ping"), "{said}");
    }

    #[test]
    fn orchestrator_permissions_are_independent() {
        use crate::mcp_http::Service;
        let hub = hub_with(answers_after(Duration::ZERO));
        let service = Agents { hub: hub.clone() };
        let old = hub.register("t-1", "claude", true, false);
        assert!(service.call(&hub.session(&old).unwrap(), "orchestrator_create", &json!({ "prompt": "go" })).is_err());
        let next = hub.register("t-1", "claude", false, true);
        assert!(hub.session(&old).is_none());
        let s = hub.session(&next).unwrap();
        assert_eq!(service.tools(&s).as_array().unwrap().len(), 2);
        assert!(service.call(&s, "ask_agent", &json!({ "agent": "codex", "prompt": "go" })).is_err());
        assert!(service.call(&s, "orchestrator_create", &json!({ "prompt": " " })).is_err());
        assert!(service.call(&s, "orchestrator_create", &json!({ "prompt": "go" })).is_ok());
    }

    #[test]
    fn tool_list_is_valid() {
        let t = tools();
        let all = t.as_array().unwrap();
        for ro in READ_ONLY {
            assert!(all.iter().any(|x| x["name"] == ro && x["annotations"]["readOnlyHint"] == true));
        }
        assert!(all.iter().all(|x| x["inputSchema"]["type"] == "object"));
        assert!(wait_for("codex") < Duration::from_secs(CLIENT_TIMEOUT_SECS) && wait_for("other") < Duration::from_secs(60));
    }
}
