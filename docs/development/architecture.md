# Architecture

Mango is two halves joined by one typed contract:

- **Backend**: Rust + Tauri 2, in `src-tauri/`. It starts processes (agent CLIs, shells, git, `cm`), reads the file system and owns the native window.
- **Frontend**: Nuxt 4 as a single-page app (`ssr: false`), Vue 3 with `<script setup lang="ts">` and Pinia, in `app/`. It owns all UI state and the agent protocols.

Styling is plain CSS with design tokens (`app/assets/css/tokens.css`); there is no utility framework. The design system is described in `DESIGN.md`, the product context in `PRODUCT.md`, and contributor rules in `AGENTS.md`.

## Layout

```
app/
  agents/            claude.ts, codex.ts: CLI protocol -> AgentEvents. index.ts: runs turns, bridges to Rust
  assets/css/        tokens.css (the only source of colour/type/space/radius/motion), base.css
  components/        AppTitlebar, AppSidebar, AppWorkspace, ChatArea, CommandPalette
    chat/            ChatPane, ChatMessage, ChatTool, ChatApproval, ChatComposer, ChatWorking
    git/             GitPanel (sidebar Changes view), GitDiffPane + GitDiff (main-pane diffs), GitBranchPopup
    settings/        SettingsView and its sections (Agents, Terminal, Appearance, General)
    terminal/        TerminalPanel, TerminalView (xterm.js)
    ui/              UiButton, IconButton, UiMenu, UiDialog, UiField, RipenessDot, MangoMark
  composables/       useBackend.ts (typed IPC + browser mock), mockGit.ts, useShortcuts.ts
  stores/            workspace.ts (projects, layout, prefs), threads.ts (chats, tabs, panes), git.ts
  types/             ipc.ts (the frontend <-> Rust contract), chat.ts (threads, messages, statuses)
  utils/             mockAgent.ts, demoThreads.ts, diffTabs.ts, time.ts, paths.ts
src-tauri/src/
  agent_proc.rs      starts agent CLIs, forwards stdio line by line as events
  auth.rs            agent sign-in status / sign-out
  setup.rs           Get started: what is installed, and the per-OS installer recipes it runs in a PTY
  vcs.rs             the git_* commands: detects git or Unity VCS per folder and dispatches
  git.rs             everything the Changes view and branch popup need (shells out to git)
  plastic.rs         the same for Unity Version Control workspaces (shells out to cm, XML output)
  pty.rs, shells.rs  the terminals' commands (crates/mango-envs keeps them); discovery of installed shells
  mango_server.rs    this computer's side of a Mango Server: signing in, the token in the keychain, the shared environments
  projects.rs        open / create / clone, recent projects
scripts/try-agent.ts run an adapter against the real CLI
crates/mango-envs/   the environments' backend, without Tauri: the desktop's commands and Mango Server call it
server/              Mango Server, a separate program people may host; server/dashboard/ is its interface
```

## The IPC contract

`app/types/ipc.ts` is the single contract between the frontend and Rust. It lists every command (`Commands`: name, arguments, result) and every event (`Events`).

- **Commands** cover projects (`open_project`, `create_project`, `git_clone`, `recent_projects`, …), agents (`detect_agents`, `agent_spawn`, `agent_write`, `agent_kill`, `agent_auth_status`, `agent_logout`), terminals (`pty_spawn`, `pty_write`, `pty_resize`, `pty_kill`, `terminal_profiles`) and source control (`git_status`, `git_diff`, `git_stage`, `git_commit`, `git_push`, `git_branch_list`, `git_merge`, …).
- **Events** stream from Rust to the frontend: `pty://data` and `pty://exit`, `clone://progress`, and `agent://stdout`, `agent://stderr`, `agent://exit`.

Components never call Tauri's `invoke` directly; they go through `call()` and `on()` in `app/composables/useBackend.ts`. When Mango runs in a plain browser (`pnpm dev`), the same functions answer from an in-memory mock (`useBackend.ts`, `mockGit.ts`), so the UI works without a backend.

Adding a backend command takes four things:

1. The Rust command, registered in `src-tauri/src/lib.rs`. Commands are `async`, do blocking work off the UI thread, and return `Result<T, String>` with a message a person can act on. Structs use `#[serde(rename_all = "camelCase")]`.
2. Its entry in `Commands` (or `Events`) in `ipc.ts`.
3. A mock in `useBackend.ts` or `mockGit.ts`, so `pnpm dev` keeps working.
4. The caller.

## Agent adapters

An adapter (`app/agents/claude.ts`, `app/agents/codex.ts`, `app/agents/opencode.ts`) turns one CLI's protocol into a stream of `AgentEvent`s (`app/agents/types.ts`): session ids, text and thinking deltas, tool starts and updates, diffs, approval requests, sub-agents (`subagent-start`/`subagent-end`, with their own content events tagged `agent`), background tasks (`task-start`/`task-update`/`task-end`), and exactly one `turn-end` per run.

- **Claude Code** runs as `claude` with `--output-format stream-json --input-format stream-json`, permission prompts over stdio, `--permission-mode` from the chat's mode, and `--resume` with the stored session id. Its `initialize` request asks for `forwardSubagentText`, so sub-agents' messages (tagged `parent_tool_use_id`) arrive whole. While background tasks run, the run stays open after `result`: Claude Code answers a finished task with a turn of its own, which the adapter reports as `resume`.
- **Codex** runs as `codex app-server` (JSON-RPC over stdio). On this computer the run's `keeper` keeps the process between turns when the session, model, effort, mode and settings stay the same: the next turn only sends `turn/start` on the thread it has open. A new process does `initialize`, `thread/start` or `thread/resume`, `turn/start`, then the `item/*` notifications until `turn/completed`. The permission mode becomes Codex's approval policy and sandbox. While a background terminal or sub-agent thread is still running after `turn/completed`, the run stays open and reports `answered`. Background terminals come from `thread/backgroundTerminals/list` (`task-start`/`task-end`; output from the command item; `thread/backgroundTerminals/terminate` stops one). Sub-agent threads stream their notifications on the same connection, tagged by their own `threadId`: they are buffered until the parent's `collabAgentToolCall` or `subAgentActivity` maps them to a spawn call, then emitted scoped to it (`subagent-start`/`subagent-end`) with a task. `features.wake_on_agent_messages` in the thread config lets a finished child wake the parent: the new main `turn/started` is reported as `resume`. Finishing stops remaining terminals and child turns (`thread/backgroundTerminals/clean`, `turn/interrupt`) before the server closes.
- **OpenCode** runs as `opencode acp` (ACP JSON-RPC over stdio), one process per turn: `initialize`, `session/new` or `session/resume`/`session/load`, `session/set_mode`, a model or effort through `session/set_config_option`, then `session/prompt`. Its `initialize` capabilities opt into `subagents` and `_meta["opencode/child-session-updates"]`; `opencode/session/child_update` notifications map child sessions to the parent's `subagent`/`task` call (by title, or the returned `metadata.sessionID`) and become sub-agent events tagged `agent`, `subagent-start`/`subagent-end` and tasks. A shell command whose completed result has `rawOutput.metadata.status === "running"` (`shellID`) becomes a background command task. If `session/prompt` answers while background work is still running, the process stays open and the adapter reports `answered`; root `session/update`s after that report `resume`. OpenCode sends no terminal event for the reply it wakes itself for, so the run ends after a quiet period with no running tasks. Its protocol has no per-task kill; `stopTask` cancels the session.

The Rust side (`agent_proc.rs`) knows nothing about these protocols: it starts the CLI (only known agent binaries), forwards stdout and stderr line by line as events, and writes to stdin. `app/agents/index.ts` picks the adapter for a chat, bridges it to Rust, and turns the events into message parts on the thread.

Adapters must stay runnable in plain Node (that is how `scripts/try-agent.ts` drives them): they import only types from the app, use no Vue, Pinia or Tauri APIs, and use erasable TypeScript only.

## State

- **Chats** (`stores/threads.ts`): threads, tabs and panes, persisted to the webview's local storage. Loading tolerates data written by older builds. While a run is active it owns the chat's status (see [statuses](../guide/chats#statuses)).
- **Workspace** (`stores/workspace.ts`): open projects, layout, preferences.
- **Git** (`stores/git.ts`): all source control state, refreshed after every action, since git is slow and external.

## Source control backends

`vcs.rs` implements every `git_*` command once: it works out whether a folder is a git work tree or a Unity VCS workspace and hands the call to `git.rs` or `plastic.rs`, which return the same shapes. The frontend describes the differences (words like "Commit" vs "Check in", and which actions exist) in `app/utils/vcs.ts`.

Safety rules in the backend:

- Ref names from the UI go through `safe_ref` (git) or `safe_branch` (Unity VCS) before reaching the tool.
- File names are literal (`GIT_LITERAL_PATHSPECS=1`), and `GIT_TERMINAL_PROMPT=0` so nothing waits on a prompt nobody sees. `cm` runs with `--noinput`.
- Discard and delete destroy work: the UI asks first, and the backend refuses unsafe cases.

## Mango Server

A self-hosted program with a dashboard: the shared list of environments, a Lore server and the Planner's boards. The desktop works fully without it.

It shares code with the desktop instead of repeating it. `crates/mango-envs` holds everything about environments and takes a `Shell` (where data is kept, how events go out), which the desktop implements with Tauri and the server with a WebSocket. The dashboard is a second Nuxt app over the same `app/` folder: the same components and stores, with a few files replaced by its `shims/` (the backend bridge, for one). So a command in `ipc.ts` whose name starts with `env_` answers the same in both, and a component used in an environment's page must not assume the desktop.

[Mango Server](./mango-server) is the contract: who may call what, how devices sign in, and which keys go where.

## Cross-platform notes

- Every spawned process goes through `crate::bin::hide_console`, or Windows flashes a console window.
- Paths may use `\`: the frontend uses `utils/paths.ts`, never `split('/')`.
- No HTML5 drag and drop (the webview takes it over on Windows); reordering uses pointer events.
- Menus and popups are teleported to `<body>` with fixed positioning so no ancestor can clip them.
