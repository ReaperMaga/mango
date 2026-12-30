import type { AgentAdapter, AgentEvent, ApprovalAsk, AgentQuestion, AgentRun, QuestionAnswers, AgentRunOptions, AgentTransport, AgentUsage, KeptProcess, PermissionMode, SpawnFn, SpawnHandlers, SteerInput, ToolImage, UsageWindow } from '~/agents/types'
import type { AgentCommand, AgentModel, DiffLine, ToolKind } from '~/types/chat'
import { elicitationForm, elicitationLink } from './questions.ts'
import { BROWSER_SERVER, codexMcp } from './mcp.ts'
import { codexContext, codexTurnUsage } from './context.ts'
import { isDaybreakError } from './codexErrors.ts'

/**
 * Codex adapter: drives `codex app-server` (JSON-RPC 2.0 over stdio, one JSON
 * object per line, no "jsonrpc" field on the wire).
 *
 * Usually one process per turn: spawn, `initialize`, `thread/start` (or `thread/resume`
 * with the thread id we emitted as the session id), `turn/start`, translate the
 * `item/*` notifications until the turn and any background work are done, then
 * clean up and close stdin so the server exits. On this computer the run's `keeper`
 * keeps the process between turns (same settings, session, model, effort and mode),
 * so the next turn just sends `turn/start` on the thread it has open; a new process
 * resumes the thread with `thread/resume`.
 *
 * Background work. Codex keeps a command running past `turn/completed` (a
 * "background terminal") and runs sub-agent threads on the same connection,
 * whose notifications carry the child `threadId`. When the main turn answers
 * but such work is still running, the run stays open and reports `answered`;
 * the terminal list (`thread/backgroundTerminals/list`, `experimentalApi` in
 * `initialize`) becomes `task-start`/`task-end` and its final output the tool
 * row; a child thread's notifications are buffered until its spawn call (or
 * `subAgentActivity`) maps it, then emitted scoped to that tool call with a
 * read-only sub-agent chat (`subagent-start`/`subagent-end`) and task. Codex
 * is started with `features.wake_on_agent_messages` so a finished sub-agent
 * wakes the main thread; the new main `turn/started` is reported as `resume`.
 * Stopping a task uses `thread/backgroundTerminals/terminate` or the child's
 * `turn/interrupt`; stopping the run stops terminals and child turns first
 * (`thread/backgroundTerminals/clean` too) before the server closes.
 *
 * Permission modes → Codex approval policy + sandbox (passed as `-c` flags to the
 * process and set on the thread for every turn, so changing the mode between turns
 * takes effect and config.toml cannot override it):
 *
 *   plan   approvalPolicy 'never'       sandbox 'read-only'
 *          Nothing can be written and nothing asks; a write attempt simply
 *          fails inside the sandbox and Codex reports it.
 *   ask    approvalPolicy 'untrusted'   sandbox 'workspace-write'
 *          Every file change and every command asks first (with codex-cli
 *          0.167 that includes plain reads such as `cat`). What is approved
 *          still runs inside the sandbox.
 *   edits  approvalPolicy 'on-request'  sandbox 'workspace-write'
 *          Edits inside the project apply automatically and commands run
 *          inside the sandbox without asking; a command that has to leave it
 *          (network, writing outside the project) asks first. Codex has no
 *          "edits free, every command asks" combination; this is the closest.
 *   auto   approvalPolicy 'never'       sandbox 'danger-full-access'
 *          Nothing asks and nothing is sandboxed: edits, network commands and
 *          writes outside the project all run on their own, like Claude Code's
 *          bypassPermissions. MCP tools run without asking too (`autoApproveMcp`):
 *          under 'never' Codex would otherwise refuse every tool not marked
 *          read-only.
 *
 * 'workspace-write' takes its details (network access, extra writable roots)
 * from the user's ~/.codex/config.toml; by default the network is off.
 *
 * Runs in plain Node with type stripping: type-only imports, erasable syntax.
 */

type Json = any


/** What one of Mango's browser tools does, for its row: `navigate http://localhost:3000`. */
function browserTarget(tool: string, input: any): string {
  let i = input ?? {}
  if (typeof i === 'string') { try { i = JSON.parse(i) ?? {} } catch { i = {} } }
  const s = (v: unknown) => (typeof v === 'string' ? v : '')
  const what = typeof i.ref === 'number' ? `[${i.ref}]` : s(i.selector)
  switch (tool) {
    case 'navigate': return `navigate ${s(i.url)}`.trim()
    case 'snapshot': return 'read the page'
    case 'click': return `click ${what}`.trim()
    case 'type': return `type ${JSON.stringify(s(i.text))}${what ? ` into ${what}` : ''}${i.submit ? ' and submit' : ''}`
    case 'press_key': return `press ${s(i.key)}`.trim()
    case 'scroll': return `scroll ${s(i.direction)}`.trim()
    case 'evaluate': { const x = s(i.script).replace(/\s+/g, ' '); return `evaluate ${x.length > 80 ? `${x.slice(0, 79)}…` : x}`.trim() }
    case 'console_logs': return 'read the console'
    case 'screenshot': return 'take a screenshot'
    case 'go': return s(i.action) || 'go'
    default: return tool.replace(/_/g, ' ')
  }
}

interface Policy { approvalPolicy: 'untrusted' | 'on-request' | 'never'; sandbox: 'read-only' | 'workspace-write' | 'danger-full-access' }

const POLICIES: Record<PermissionMode, Policy> = {
  plan: { approvalPolicy: 'never', sandbox: 'read-only' },
  ask: { approvalPolicy: 'untrusted', sandbox: 'workspace-write' },
  edits: { approvalPolicy: 'on-request', sandbox: 'workspace-write' },
  auto: { approvalPolicy: 'never', sandbox: 'danger-full-access' },
}

/** The Codex approval policy and sandbox one of Mango's permission modes maps onto. */
export function codexPolicy(mode: PermissionMode): Policy {
  return POLICIES[mode] ?? POLICIES.ask
}

/**
 * Full auto's MCP tools: with approval policy 'never' Codex refuses every MCP tool call it would
 * ask about (any tool not marked read-only, "MCP tool call requires approval, but approval policy
 * is never"), so in Full auto each server the run has (config.toml's and Mango's) approves its tools
 * itself. Thread config overrides, as dotted keys like `-c`; names Codex would not accept are left out.
 */
export function autoApproveMcp(names: Iterable<string>): Record<string, string> {
  const config: Record<string, string> = {}
  for (const name of names) {
    if (/^[\w-]+$/.test(name)) config[`mcp_servers.${name}.default_tools_approval_mode`] = 'approve'
  }
  return config
}

/**
 * The mode's policy as `-c` flags for the process too, not only on the thread and the turn: the
 * process-wide config is what Codex tells the model it runs under, so without these a model in
 * a mode that asks could still read `approval_policy = never` from config.toml and claim it can't.
 */
export function policyArgs(policy: Policy): string[] {
  // 0.178 rejects "untrusted" in process config but accepts it on the thread and turn.
  // Keep the process read-only until the server has taken the explicit thread policy.
  if (policy.approvalPolicy === 'untrusted') return ['-c', 'approval_policy="on-request"', '-c', 'sandbox_mode="read-only"']
  return [
    '-c', `approval_policy="${policy.approvalPolicy}"`,
    '-c', `sandbox_mode="${policy.sandbox}"`,
  ]
}

/** Notifications this adapter has no use for; the server skips sending them. */
const UNUSED_NOTIFICATIONS = [
  'account/rateLimits/updated',
  'mcpServer/startupStatus/updated',
  'remoteControl/status/changed',
  'turn/diff/updated',
  'skills/changed',
  'app/list/updated',
]

const OUTPUT_CAP = 20_000
const DIFF_LINE_CAP = 1500
const SIGN_IN_HINT = 'Codex is not signed in. Open Settings > Agents and sign in.'

/* ---------- small pure helpers ---------- */

function capTail(text: string): string {
  return text.length > OUTPUT_CAP ? `… earlier output cut\n${text.slice(-OUTPUT_CAP)}` : text
}

function relPath(path: string, cwd: string): string {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')
  let p = norm(path)
  let c = norm(cwd)
  if (/^[a-z]:\//i.test(c)) { p = p.toLowerCase(); c = c.toLowerCase() }
  if (!c) return path
  if (p === c) return '.'
  return p.startsWith(`${c}/`) ? norm(path).slice(c.length + 1) : path
}

/** One shell word → its literal text, or null when `text` is not exactly one quoted/bare word. */
function unquoteWord(text: string): string | null {
  const t = text.trim()
  if (t.length >= 2 && t.startsWith('\'') && t.endsWith('\'')) {
    const inner = t.slice(1, -1).replace(/'\\''|'"'"'/g, '\u0000')
    return inner.includes('\'') ? null : inner.replace(/\u0000/g, '\'')
  }
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    const inner = t.slice(1, -1)
    if (/(^|[^\\])(\\\\)*"/.test(inner)) return null
    return inner.replace(/\\(["\\$`!])/g, '$1')
  }
  return /[\s'"]/.test(t) ? null : t
}

/** `/bin/bash -lc 'npm test'` → `npm test`. Anything that is not a plain shell wrapper is returned unchanged. */
function unwrapCommand(command: string): string {
  const m = /^(?:\S*[\\/])?(?:bash|zsh|sh|dash)(?:\.exe)?\s+-l?c\s+([\s\S]+)$/.exec(command)
    ?? /^"?(?:[^"]*[\\/])?(?:pwsh|powershell)(?:\.exe)?"?\s+(?:-NoProfile\s+)?-Command\s+([\s\S]+)$/i.exec(command)
  if (!m) return command
  return unquoteWord(m[1]!) ?? command
}

/** A command line Codex runs through PowerShell (on Windows). */
const isPowerShell = (command: string) => /^"?(?:[^"]*[\\/])?(?:pwsh|powershell)(?:\.exe)?"?\s/i.test(command)

/**
 * An empty MCP form is how Codex asks to call an MCP tool: it marks those in `_meta` (`codex_approval_kind`).
 * Only one that names the server and the tool can be matched by a rule; any other form is the server's own.
 */
function mcpToolAsk(p: Json): ApprovalAsk {
  const meta = p?._meta ?? {}
  const tool = typeof meta.tool_name === 'string' ? meta.tool_name : typeof meta.toolName === 'string' ? meta.toolName : ''
  return meta.codex_approval_kind === 'mcp_tool_call' && typeof p.serverName === 'string' && p.serverName && tool
    ? { kind: 'mcp', server: p.serverName, tool }
    : { kind: 'other' }
}

/** Codex's per-file `diff` (unified diff for updates, bare content for added/deleted files) → DiffLine[]. */
function toDiffLines(diff: string, kind: string): DiffLine[] {
  const lines = diff.replace(/\r\n/g, '\n').split('\n')
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  const unified = lines.some(l => l.startsWith('@@'))
  const out: DiffLine[] = []
  if (!unified && (kind === 'add' || kind === 'delete')) {
    for (const text of lines) out.push({ kind: kind === 'add' ? 'add' : 'del', text })
  }
  else {
    let inHunk = false
    for (const l of lines) {
      if (l.startsWith('@@')) { inHunk = true; out.push({ kind: 'hunk', text: l }); continue }
      if (!inHunk && /^(diff |index |--- |\+\+\+ |new file|deleted file|similarity|rename )/.test(l)) continue
      if (l.startsWith('\\ ')) continue
      if (l.startsWith('+')) out.push({ kind: 'add', text: l.slice(1) })
      else if (l.startsWith('-')) out.push({ kind: 'del', text: l.slice(1) })
      else out.push({ kind: 'ctx', text: l.startsWith(' ') ? l.slice(1) : l })
    }
  }
  if (out.length > DIFF_LINE_CAP) {
    const more = out.length - DIFF_LINE_CAP
    out.length = DIFF_LINE_CAP
    out.push({ kind: 'hunk', text: `… ${more} more lines` })
  }
  return out
}

function diffSummary(diff: string, kind: string): string {
  let adds = 0
  let dels = 0
  // Counted on the full diff, not the capped DiffLine list.
  const lines = diff.replace(/\r\n/g, '\n').split('\n')
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  const unified = lines.some(l => l.startsWith('@@'))
  if (!unified && kind === 'add') adds = lines.length
  else if (!unified && kind === 'delete') dels = lines.length
  else {
    let inHunk = false
    for (const l of lines) {
      if (l.startsWith('@@')) { inHunk = true; continue }
      if (!inHunk && /^(--- |\+\+\+ )/.test(l)) continue
      if (l.startsWith('+')) adds++
      else if (l.startsWith('-')) dels++
    }
  }
  const parts: string[] = []
  if (adds || !dels) parts.push(`+${adds}`)
  if (dels) parts.push(`−${dels}`)
  return parts.join(' ')
}

/**
 * A stderr line worth quoting if the process dies: no colour codes, no tracing prefix.
 * Returns '' for continuation lines and for the config warnings Codex prints on every start.
 */
function cleanStderr(line: string): string {
  const plain = line.replace(/\u001B\[[0-9;]*[A-Za-z]/g, '')
  if (/^\s/.test(plain) || /^note:/i.test(plain)) return ''
  const text = plain.replace(/^\S+Z\s+(ERROR|WARN|INFO|DEBUG|TRACE)\s+[\w:]+:\s*/, '').trim()
  return /unrecognized configuration setting|until the project is trusted|^WARNING: proceeding/i.test(text) ? '' : text
}

function errorInfoKey(info: Json): string {
  if (typeof info === 'string') return info
  if (info && typeof info === 'object') return Object.keys(info)[0] ?? ''
  return ''
}

/** A Codex error (turn error, `error` notification or JSON-RPC error) → one short sentence naming the problem and the fix. */
function describeError(error: Json, model: string): string {
  const message = String((typeof error === 'string' ? error : error?.message) ?? '').trim()
  // Keep the access guidance at the end of a Daybreak refusal, even in a standalone chat.
  const limit = isDaybreakError(message) ? 1200 : 300
  const short = message.length > limit ? `${message.slice(0, limit)}…` : message
  const key = errorInfoKey(error?.codexErrorInfo)
  const has = (re: RegExp) => re.test(message)
  const modelName = model === 'default' ? 'The configured model' : `The model "${model}"`

  if (key === 'unauthorized' || has(/not (logged|signed) in|401 unauthorized|sign in again|login required|missing (bearer|api key)|authentication (required|token)/i)) return SIGN_IN_HINT
  if (key === 'usageLimitExceeded' || has(/usage limit/i)) return `Codex usage limit reached. ${short || 'Wait for it to reset, or upgrade the plan.'}`
  if (key === 'rateLimitExceeded' || has(/rate limit|429/i)) return 'Codex is rate limited. Wait a moment, then send the message again.'
  if (key === 'modelNotFound' || has(/model.{0,60}(not (found|supported|available)|does not exist)|unknown model|unsupported model/i)) return `${modelName} is not available for this Codex account. Pick another model. (${short})`
  if (key === 'contextWindowExceeded') return 'The conversation no longer fits the model\'s context window. Start a new thread.'
  if (key === 'serverOverloaded') return 'Codex servers are overloaded. Try again in a moment.'
  if (key === 'httpConnectionFailed' || key === 'responseStreamConnectionFailed' || key === 'responseStreamDisconnected' || key === 'responseTooManyFailedAttempts') {
    return `Could not reach Codex. Check the network connection and try again.${short ? ` (${short})` : ''}`
  }
  if (key === 'sandboxError') return `Codex could not set up its sandbox: ${short}`
  if (has(/config\.toml|failed to load configuration/i)) return `Codex could not load its configuration: ${short.replace(/^failed to load configuration:\s*/i, '')}. Fix that file and try again.`
  return short ? `Codex error: ${short}` : 'Codex failed without saying why. Try again.'
}

/* ---------- slash commands ---------- */

/**
 * Codex's own slash commands belong to its terminal UI; the app-server has requests for the
 * useful ones instead. A message `/name args` that names one of these (or a skill) is turned
 * into that request; any other text goes to Codex as written.
 */
const BUILTIN_COMMANDS: AgentCommand[] = [
  { name: 'review', description: 'Review the uncommitted changes, or what the instructions ask for', argumentHint: '[instructions]' },
  { name: 'compact', description: 'Summarize the conversation so far to free up context' },
  { name: 'init', description: 'Create an AGENTS.md with instructions for Codex' },
]

/** What Codex's own `/init` asks for, in short. */
const INIT_PROMPT = [
  'Generate a file named AGENTS.md that serves as a contributor guide for this repository.',
  'Look at the project first, then write a concise, well-structured document (200-400 words) with headings such as',
  'Project Structure, Build and Test Commands, Coding Style, Testing Guidelines, and Commit and Pull Request Guidelines.',
  'Use concrete commands and paths from this repository rather than generic advice.',
  'If an AGENTS.md already exists, improve it instead of replacing what is still right.',
].join(' ')

/** `/name rest` → name and rest; null when `prompt` is not a slash command. */
function parseSlash(prompt: string): { name: string; args: string } | null {
  const m = /^\/([\w.:-]+)(?:\s+([\s\S]*))?$/.exec(prompt.trim())
  return m ? { name: m[1]!, args: (m[2] ?? '').trim() } : null
}

/** The enabled skills for `cwd`, as `skills/list` reports them. */
async function readSkills(request: (method: string, params: Json) => Promise<Json>, cwd: string): Promise<Json[]> {
  const res: Json = await request('skills/list', { cwds: [cwd] })
  const entry = (res?.data ?? []).find((e: Json) => e?.cwd === cwd) ?? res?.data?.[0]
  return (entry?.skills ?? []).filter((s: Json) => s?.enabled !== false && typeof s?.name === 'string' && typeof s?.path === 'string')
}

/* ---------- the adapter ---------- */

/** `moved`: the change also renames the file. */
interface FileTool { id: string; diff: string; kind: string; moved?: boolean }
/** A server request waiting for the user: an approval (true/false) or questions (answers; null when dismissed). */
interface OpenApproval { rpcId: string | number; respond(value: boolean | QuestionAnswers | null): Json }

/** One thread's tool rows and streaming state (the main thread, or a sub-agent's). */
interface ThreadState {
  id: string
  scope?: string
  knownTools: Set<string>
  openTools: Set<string>
  textStreamed: Set<string>
  thinking: Map<string, { startedAt: number | null; streamed: boolean }>
  commandOutput: Map<string, string>
  fileTools: Map<string, Map<string, FileTool>>
  reviewRow: string | null
  turnId: string | null
  active: boolean
}

/** A sub-agent thread Codex runs beside the main one on the same connection. */
interface ChildThread {
  id: string
  ctx: ThreadState
  scopeId?: string
  parentScope?: string
  title: string
  prompt?: string
  announced: boolean
  buffer: Array<{ method: string; params: Json }>
  taskId?: string
  taskStarted: boolean
  taskEnded: boolean
}

/** A command Codex keeps in the background (`thread/backgroundTerminals/list`). */
interface TerminalTask {
  id: string
  processId: string
  toolId?: string
  title: string
  ended: boolean
  stopRequested: boolean
  missing: number
}


/**
 * The prompt as turn input: the text, then each attached image by path (`localImage`; Codex
 * reads the file itself). The sandbox can read the whole disk, so `readDirs` needs no grant.
 * A `remote` Codex (in a remote environment) cannot see this computer's disk: images go inline.
 */
function turnInput(options: SteerInput, remote = false): Json[] {
  const input: Json[] = []
  if (options.prompt.trim() || !options.images?.length) input.push({ type: 'text', text: options.prompt, text_elements: [] })
  for (const img of options.images ?? []) {
    input.push(remote ? { type: 'image', url: `data:${img.mime};base64,${img.data}` } : { type: 'localImage', path: img.path })
  }
  return input
}

interface CodexWaiting {
  resolve(result: Json): void
  reject(error: Json): void
  timer: ReturnType<typeof setTimeout>
}

/** A kept codex app-server: its JSON-RPC connection and the thread it holds open. */
interface CodexKept extends KeptProcess {
  nextId: number
  waiting: Map<number, CodexWaiting>
  threadId: string | null
  activeModel: string | null
  activeEffort: string | null
  exited: boolean
}

/** Before `spawn` hands back the real transport. */
const NO_TRANSPORT: AgentTransport = {
  async write() {},
  async closeStdin() {},
  async kill() {},
}

function settleWaiting(p: CodexKept, msg: Json) {
  if (typeof msg?.id !== 'number') return
  const w = p.waiting.get(msg.id)
  if (!w) return
  p.waiting.delete(msg.id)
  clearTimeout(w.timer)
  if (msg.error) w.reject(msg.error)
  else w.resolve(msg.result)
}

function clearWaiting(p: CodexKept, why: string) {
  for (const w of p.waiting.values()) {
    clearTimeout(w.timer)
    w.reject({ message: why })
  }
  p.waiting.clear()
}

/**
 * A line from an app-server kept between turns. Replies settle what was asked of it; a request or
 * notification while nobody is watching means it is doing work by itself.
 */
function codexWakes(p: CodexKept, line: string): boolean {
  let msg: Json
  try { msg = JSON.parse(line) } catch { return false }
  if (!msg || typeof msg !== 'object') return false
  if (typeof msg.method === 'string') return true
  settleWaiting(p, msg)
  return false
}

function run(options: AgentRunOptions): AgentRun {
  const { cwd } = options
  const model = options.model || 'default'
  const remote = !!options.remote
  const policy = codexPolicy(options.mode)
  /** How long the run waits for Codex to pick up a finished task in a new reply. */
  const RESUME_GRACE_MS = 2500
  // Mango's browser for this chat and the user's MCP servers, for this process (and its kept turns)
  // only. Their secrets travel in the environment, not in the arguments.
  const mcp = codexMcp(options.mcpServers ?? [], options.browserMcp)
  const slash = parseSlash(options.prompt)
  const builtin = slash && BUILTIN_COMMANDS.some(c => c.name === slash.name) ? slash.name : null
  const reviewModel = builtin === 'review' && model !== 'default' ? model : null
  /**
   * What a process was started with, and the conversation it holds: a later turn must share all of it.
   * Model, effort and mode are part of it too: the process's thread and policy belong to them.
   */
  const startup = JSON.stringify([cwd, policy, mcp.args, mcp.env, model, options.effort || null, options.appendSystemPrompt ?? '', remote ? 1 : 0, reviewModel])
  const processKey = (session: string | null) => JSON.stringify([startup, session])

  /** The app-server process of this run, or the one kept from the last. */
  let proc: CodexKept | null = null
  let ended = false
  let stopRequested = false
  let interruptSent = false
  let turnRequested = false
  /** Set while background tasks finish before the turn-end is reported. */
  let closing: { status: 'done' | 'error' | 'stopped'; error?: string } | null = null
  /** Codex started a turn while this one was closing: not a process to keep. */
  let wentOn = false
  let threadId: string | null = null
  let lastStderr = ''
  let lastError: Json = null
  /** The conversation's token totals just before this turn's first request. */
  let usageBase: { input: number; output: number } | null = null
  let stopTimer: ReturnType<typeof setTimeout> | null = null
  let settleTimer: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  /** Waiting after the main turn answered, on background work (or a turn it wakes). */
  let idle = false
  let finishedWhileIdle: string[] = []
  /** A task ended while the main turn was still being written: Codex may take it up in a reply. */
  let taskEndedDuringTurn = false
  /** A main turn ended and its terminal list is being read before answering or finishing. */
  let awaitingAnswer = false
  /** Invalidates a pending answer decision when a new main turn starts first. */
  let answerGeneration = 0
  /** The model and effort the next turn on this thread should use. */
  let activeModel: string | null = null
  let activeEffort: string | null = null

  const newThreadState = (id: string, scope?: string): ThreadState => ({
    id,
    ...(scope ? { scope } : {}),
    knownTools: new Set<string>(),
    openTools: new Set<string>(),
    textStreamed: new Set<string>(),
    thinking: new Map<string, { startedAt: number | null; streamed: boolean }>(),
    commandOutput: new Map<string, string>(),
    fileTools: new Map<string, Map<string, FileTool>>(),
    reviewRow: null,
    turnId: null,
    active: false,
  })
  const main = newThreadState('')
  const childThreads = new Map<string, ChildThread>()
  const childByScope = new Map<string, ChildThread>()
  const taskChildByTask = new Map<string, ChildThread>()
  const spawnedCalls = new Map<string, { prompt?: string; title?: string }>()
  const terminalTasks = new Map<string, TerminalTask>()
  const terminalByTool = new Map<string, TerminalTask>()
  const terminalOutputs = new Map<string, string>()
  const approvals = new Map<string, OpenApproval>()
  let refreshBusy = false

  const scoped = (scope: string | undefined) => (scope ? { agent: scope } : {})
  const liveTasks = () =>
    [...terminalTasks.values()].filter(t => !t.ended).length
    + [...childThreads.values()].filter(c => !!c.scopeId && !c.taskEnded).length

  const emit = (event: AgentEvent) => { if (!ended) options.emit(event) }

  /* ----- wire ----- */

  const send = (message: Json) => {
    const t = proc?.transport
    if (!proc || !t || proc.exited) return
    t.write(JSON.stringify(message)).catch(() => {})
  }

  const request = (method: string, params: Json, timeoutMs: number): Promise<Json> =>
    new Promise((resolve, reject) => {
      const p = proc
      if (!p) {
        reject({ message: 'Codex is not running.' })
        return
      }
      const id = p.nextId++
      const timer = setTimeout(() => {
        p.waiting.delete(id)
        reject({ message: `Codex did not answer ${method} within ${Math.round(timeoutMs / 1000)} s.` })
      }, timeoutMs)
      p.waiting.set(id, { resolve, reject, timer })
      send({ id, method, params })
    })

  const stopTimers = () => {
    if (stopTimer) { clearTimeout(stopTimer); stopTimer = null }
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = null }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
  }

  const shutdown = async (p: CodexKept) => {
    // Nothing will answer now: settle what is still asked (a steer in flight falls back to the next turn).
    clearWaiting(p, 'Codex closed.')
    if (p.exited || p.transport === NO_TRANSPORT) return
    const exited = new Promise<void>((resolve) => {
      p.handlers = { onLine() {}, onExit: () => resolve() }
    })
    // Closing stdin lets the server flush the session file and exit by itself.
    void p.transport.closeStdin().catch(() => {})
    await waitAtMost([exited], 2000)
    if (p.exited) return
    void p.transport.kill().catch(() => {})
    // A disconnected remote may never report an exit. Don't hold the queue forever.
    await waitAtMost([exited], 2000)
  }

  const allThreads = (): ThreadState[] => [main, ...[...childThreads.values()].map(c => c.ctx)]

  const finishNow = async (status: 'done' | 'error' | 'stopped', error?: string) => {
    if (ended) return
    for (const ctx of allThreads()) {
      for (const id of ctx.thinking.keys()) endThinking(ctx, id, null)
      for (const id of ctx.openTools) emit({ type: 'tool-end', id, status: 'error', summary: status === 'error' ? 'did not finish' : 'stopped', ...scoped(ctx.scope) })
      ctx.openTools.clear()
    }
    ended = true
    closing = null
    stopTimers()
    const p = proc
    const tid = threadId
    // Only a finished turn with nothing left running leaves an app-server worth keeping.
    const keep = p && status === 'done' && !wentOn && !!options.keeper && !remote && !!tid && !p.exited && liveTasks() === 0
    if (p && !keep) {
      // A manual stop can be followed by an immediate send. The old server owns the
      // thread until it exits, even after turn/completed and a successful closeStdin.
      const closed = shutdown(p)
      if (status === 'stopped') await closed
    }
    options.emit(status === 'error' ? { type: 'turn-end', status, error: error ?? 'Codex failed.' } : { type: 'turn-end', status })
    if (keep) {
      clearWaiting(p, 'Codex turn finished.')
      p.threadId = tid
      p.activeModel = activeModel
      p.activeEffort = activeEffort
      options.keeper!.keep(processKey(tid), p)
    }
  }

  const waitAtMost = (promises: Promise<unknown>[], ms: number) => new Promise<void>((resolve) => {
    let done = false
    const settle = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(settle, ms)
    ;(timer as { unref?: () => void }).unref?.()
    Promise.allSettled(promises).then(settle)
  })

  const endLiveTasks = () => {
    for (const task of terminalTasks.values()) if (!task.ended) endTerminalTask(task, 'stopped')
    for (const child of childThreads.values()) if (!child.taskEnded) endChildTask(child, 'stopped')
  }

  /** `stopTasks`: stop what runs in the background first (always, unless the turn ended `done` by itself). */
  const finish = (status: 'done' | 'error' | 'stopped', error?: string, stopTasks = status !== 'done') => {
    if (ended || closing) return
    awaitingAnswer = false
    for (const id of approvals.keys()) emit({ type: 'approval-cancelled', id })
    approvals.clear()
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = null }
    if (stopTimer) { clearTimeout(stopTimer); stopTimer = null }
    const reqs: Promise<unknown>[] = []
    if (threadId && proc && !proc.exited) {
      if (!stopTasks) {
        // Even with nothing listed (an older Codex without background terminals/list), leave no
        // background terminal behind when the server exits.
        reqs.push(request('thread/backgroundTerminals/clean', { threadId }, 2000).catch(() => {}))
      }
      else reqs.push(...stopAllTasks())
    }
    closing = { status, ...(error ? { error } : {}) }
    if (stopTasks) endLiveTasks()
    if (!reqs.length) return finishNow(status, error)
    void waitAtMost(reqs, 2000).then(() => {
      const c = closing
      closing = null
      if (c) finishNow(c.status, c.error)
    })
  }

  const fail = (error: Json) => finish(stopRequested ? 'stopped' : 'error', describeError(error, model))

  const scheduleSettle = () => {
    if (closing) return
    if (settleTimer) clearTimeout(settleTimer)
    settleTimer = setTimeout(() => {
      settleTimer = null
      if (!ended && !closing && idle && !liveTasks()) finish('done')
    }, RESUME_GRACE_MS)
  }

  function stopAllTasks(): Promise<unknown>[] {
    const reqs: Promise<unknown>[] = []
    if (!threadId || !proc || proc.exited) return reqs
    for (const task of terminalTasks.values()) {
      if (task.ended) continue
      task.stopRequested = true
      reqs.push(request('thread/backgroundTerminals/terminate', { threadId, processId: task.processId }, 3000).catch(() => {}))
    }
    reqs.push(request('thread/backgroundTerminals/clean', { threadId }, 2000).catch(() => {}))
    for (const child of childThreads.values()) {
      if (child.ctx.turnId) reqs.push(request('turn/interrupt', { threadId: child.id, turnId: child.ctx.turnId }, 3000).catch(() => {}))
    }
    return reqs
  }

  /* ----- background terminals ----- */

  function endTerminalTask(task: TerminalTask, status: 'done' | 'error' | 'stopped', summary?: string) {
    if (task.ended) return
    task.ended = true
    emit({ type: 'task-end', id: task.id, status, ...(summary ? { summary } : {}) })
    if (main.active) taskEndedDuringTurn = true
    if (idle || awaitingAnswer) {
      const how = status === 'done' ? 'finished' : status === 'error' ? 'failed' : 'was stopped'
      finishedWhileIdle.push(`Background command ${how}: ${task.title}`)
      if (idle && !liveTasks()) scheduleSettle()
    }
  }

  async function refreshTerminals() {
    if (ended || closing || !threadId || refreshBusy) return
    refreshBusy = true
    let data: Json[] = []
    try {
      let cursor: string | null = null
      for (let page = 0; page < 5; page++) {
        const res: Json = await request('thread/backgroundTerminals/list', { threadId, limit: 100, ...(cursor ? { cursor } : {}) }, 1500)
        data.push(...(Array.isArray(res?.data) ? res.data : []))
        cursor = typeof res?.nextCursor === 'string' && res.nextCursor ? res.nextCursor : null
        if (!cursor) break
      }
    } catch {
      refreshBusy = false
      return
    }
    refreshBusy = false
    if (ended || !threadId) return
    const seen = new Set<string>()
    for (const t of data) {
      const processId = String(t?.processId ?? '')
      if (!processId) continue
      seen.add(processId)
      let task = terminalTasks.get(processId)
      if (!task) {
        const toolId = String(t.itemId ?? '') || undefined
        const title = unwrapCommand(String(t.command ?? '')) || 'Background command'
        task = { id: processId, processId, ...(toolId ? { toolId } : {}), title, ended: false, stopRequested: false, missing: 0 }
        terminalTasks.set(processId, task)
        if (toolId && !terminalByTool.has(toolId)) terminalByTool.set(toolId, task)
        emit({ type: 'task-start', id: task.id, kind: 'command', title: task.title, ...(toolId ? { toolId } : {}) })
      }
      task.missing = 0
    }
    for (const task of terminalTasks.values()) {
      if (task.ended) continue
      if (seen.has(task.processId)) continue
      task.missing++
      if (task.missing >= 2) endTerminalTask(task, task.stopRequested ? 'stopped' : 'done')
    }
  }

  /* ----- tools ----- */

  const startTool = (ctx: ThreadState, id: string, tool: ToolKind, target: string, label?: string) => {
    if (ctx.knownTools.has(id)) return
    ctx.knownTools.add(id)
    ctx.openTools.add(id)
    emit({ type: 'tool-start', id, tool, target, ...(label ? { label } : {}), ...scoped(ctx.scope) })
  }

  const endTool = (ctx: ThreadState, id: string, status: 'ok' | 'error', rest: { exitCode?: number; final?: true; durationMs?: number; summary?: string; output?: string; diff?: DiffLine[]; images?: ToolImage[] } = {}) => {
    if (!ctx.openTools.delete(id)) return
    emit({ type: 'tool-end', id, status, ...rest, ...scoped(ctx.scope) })
  }

  const endThinking = (ctx: ThreadState, id: string, completedAt: number | null) => {
    const block = ctx.thinking.get(id)
    if (!block) return
    ctx.thinking.delete(id)
    if (!block.streamed) return
    const seconds = block.startedAt && completedAt ? Math.max(1, Math.round((completedAt - block.startedAt) / 1000)) : undefined
    emit(seconds === undefined ? { type: 'thinking-end', id, ...scoped(ctx.scope) } : { type: 'thinking-end', id, seconds, ...scoped(ctx.scope) })
  }

  const thinkingDelta = (ctx: ThreadState, id: string, text: string) => {
    if (!text) return
    let block = ctx.thinking.get(id)
    if (!block) { block = { startedAt: null, streamed: false }; ctx.thinking.set(id, block) }
    block.streamed = true
    emit({ type: 'thinking-delta', id, text, ...scoped(ctx.scope) })
  }

  /** How a command shows up: Codex tells us when a shell command is really just a file read or a search. */
  const classifyCommand = (item: Json): { tool: ToolKind; target: string } => {
    const actions: Json[] = Array.isArray(item.commandActions) ? item.commandActions : []
    if (actions.length && actions.every(a => a.type === 'read')) {
      return { tool: 'read', target: actions.map(a => relPath(String(a.path ?? a.name ?? ''), cwd)).join(', ') }
    }
    if (actions.length === 1 && actions[0].type === 'search') {
      const a = actions[0]
      const where = a.path ? ` in ${relPath(String(a.path), cwd)}` : ''
      return { tool: 'search', target: a.query ? `${a.query}${where}` : unwrapCommand(String(a.command ?? item.command ?? '')) }
    }
    if (actions.length === 1 && actions[0].type === 'listFiles') {
      const a = actions[0]
      return { tool: 'search', target: a.path ? relPath(String(a.path), cwd) : unwrapCommand(String(a.command ?? item.command ?? '')) }
    }
    return { tool: 'bash', target: unwrapCommand(String(item.command ?? '')) }
  }

  /** One tool row per file of a patch, keyed by path so streamed patch updates find their row again. */
  const syncFileChanges = (ctx: ThreadState, itemId: string, changes: Json[]) => {
    let tools = ctx.fileTools.get(itemId)
    if (!tools) { tools = new Map(); ctx.fileTools.set(itemId, tools) }
    for (const change of changes ?? []) {
      const path = String(change.path ?? '')
      const kind = String(change.kind?.type ?? '')
      const move = change.kind?.move_path ?? change.kind?.movePath
      const diff = String(change.diff ?? '')
      let tool = tools.get(path)
      if (!tool) {
        tool = { id: tools.size === 0 ? itemId : `${itemId}#${tools.size}`, diff: '', kind }
        tools.set(path, tool)
        const movedTo = kind === 'update' && move ? ` → ${relPath(String(move), cwd)}` : ''
        startTool(ctx, tool.id, kind === 'add' ? 'write' : 'edit', `${relPath(path, cwd)}${movedTo}`)
      }
      if (move) tool.moved = true
      tool.kind = kind
      if (diff !== tool.diff && ctx.openTools.has(tool.id)) {
        tool.diff = diff
        emit({ type: 'tool-update', id: tool.id, summary: diffSummary(diff, kind), diff: toDiffLines(diff, kind), ...scoped(ctx.scope) })
      }
    }
    return tools
  }

  const mcpOutput = (item: Json): string => {
    if (item.error?.message) return String(item.error.message)
    const content: Json[] = item.result?.content ?? item.contentItems ?? []
    return content.map(c => (typeof c?.text === 'string' ? c.text : c?.type ? `[${c.type}]` : '')).filter(Boolean).join('\n')
  }

  /** Images in an MCP result (`{type:'image', data, mimeType}`) or a dynamic tool's output (`inputImage` data URLs). */
  const toolImages = (item: Json): ToolImage[] => {
    const content: Json[] = item.result?.content ?? item.contentItems ?? []
    const out: ToolImage[] = []
    for (const c of content) {
      if (c?.type === 'image' && typeof c.data === 'string') out.push({ mime: String(c.mimeType ?? 'image/png'), data: c.data })
      const url = c?.type === 'inputImage' ? String(c.imageUrl ?? '') : ''
      const m = /^data:([^;,]+);base64,(.+)$/s.exec(url)
      if (m) out.push({ mime: m[1]!, data: m[2]! })
    }
    return out
  }

  const webTarget = (item: Json): string => {
    const a = item.action
    if (a?.type === 'openPage' && a.url) return String(a.url)
    if (a?.type === 'findInPage' && a.url) return a.pattern ? `${a.pattern} in ${a.url}` : String(a.url)
    return String(item.query || a?.query || a?.queries?.[0] || 'web search')
  }

  /* ----- sub-agents ----- */

  const summaryLine = (text: unknown, max = 80): string => {
    const line = String(text ?? '').split(/\r?\n/).map(s => s.trim()).find(Boolean) ?? ''
    return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
  }

  const pathTitle = (path: unknown): string => {
    const parts = String(path ?? '').split('/').filter(Boolean)
    const last = parts.at(-1) ?? ''
    return last && last !== 'root' ? last : ''
  }

  const ensureChildThread = (id: string): ChildThread => {
    let child = childThreads.get(id)
    if (!child) {
      child = {
        id,
        ctx: newThreadState(id),
        title: 'Sub-agent',
        announced: false,
        buffer: [],
        taskStarted: false,
        taskEnded: false,
      }
      childThreads.set(id, child)
    }
    return child
  }

  const bufferedPrompt = (buffer: Array<{ method: string; params: Json }>): string => {
    for (const { method, params } of buffer) {
      if (method !== 'item/started' && method !== 'item/completed') continue
      const item = params?.item ?? {}
      if (item.type !== 'userMessage') continue
      const content: Json[] = Array.isArray(item.content) ? item.content : []
      const text = content.map((c: Json) => (typeof c?.text === 'string' ? c.text : '')).join('\n').trim()
      if (text) return text
    }
    return ''
  }

  function mapChildThread(threadId: string, scopeId: string, parentCtx: ThreadState, titleHint?: string, promptHint?: string) {
    const child = ensureChildThread(threadId)
    if (child.scopeId) {
      if (titleHint && child.title === 'Sub-agent') child.title = titleHint
      if (promptHint && !child.prompt) child.prompt = promptHint
      return
    }
    const spawn = spawnedCalls.get(scopeId)
    const prompt = spawn?.prompt ?? promptHint ?? child.prompt ?? bufferedPrompt(child.buffer) ?? undefined
    const title = titleHint || spawn?.title || summaryLine(prompt, 60) || child.title || 'Sub-agent'
    child.scopeId = scopeId
    child.parentScope = parentCtx.scope
    child.title = title
    if (prompt) child.prompt = prompt
    child.ctx.scope = scopeId
    if (!child.announced) {
      child.announced = true
      childByScope.set(scopeId, child)
      emit({
        type: 'subagent-start',
        id: scopeId,
        ...(parentCtx.scope ? { parent: parentCtx.scope } : {}),
        title,
        ...(prompt ? { prompt } : {}),
        background: true,
      })
    }
    const buffered = child.buffer
    child.buffer = []
    for (const { method, params } of buffered) onThreadNotification(child.ctx, method, params)
  }

  function startChildTask(child: ChildThread, turnId: string) {
    const taskId = `${child.id}:${turnId}`
    if (child.taskStarted && !child.taskEnded && child.taskId === taskId) return
    child.taskId = taskId
    child.taskStarted = true
    child.taskEnded = false
    taskChildByTask.set(taskId, child)
    emit({ type: 'task-start', id: taskId, kind: 'agent', title: child.title || 'Sub-agent', ...(child.scopeId ? { toolId: child.scopeId } : {}) })
  }

  function endChildTask(child: ChildThread, status: 'done' | 'error' | 'stopped', summary?: string) {
    if (child.taskEnded) return
    const hadTask = child.taskStarted && !!child.taskId
    const taskId = child.taskId
    child.taskStarted = false
    child.taskEnded = true
    if (taskId) taskChildByTask.delete(taskId)
    if (hadTask && taskId) {
      emit({ type: 'task-end', id: taskId, status, ...(summary ? { summary } : {}) })
      if (main.active) taskEndedDuringTurn = true
      if (idle || awaitingAnswer) {
        const how = status === 'done' ? 'finished' : status === 'error' ? 'failed' : 'was stopped'
        finishedWhileIdle.push(`Sub-agent ${how}: ${child.title}`)
      }
    }
    if (child.scopeId) emit({ type: 'subagent-end', id: child.scopeId, status })
    if (idle && !liveTasks()) scheduleSettle()
  }

  const collabShape = (item: Json): { label: string; target: string } => {
    const tool = String(item.tool ?? '')
    const prompt = summaryLine(item.prompt)
    const receivers = (Array.isArray(item.receiverThreadIds) ? item.receiverThreadIds : [])
      .map((id: string) => childThreads.get(id)?.title || pathTitle(id) || id)
      .filter(Boolean)
      .join(', ')
    switch (tool) {
      case 'spawnAgent': return { label: 'Delegated', target: prompt || 'a sub-agent' }
      case 'sendInput':
      case 'sendMessage':
      case 'followupTask': return { label: 'Messaged', target: prompt || receivers || 'a sub-agent' }
      case 'wait': return { label: 'Waited for', target: receivers || 'agents' }
      case 'closeAgent': return { label: 'Stopped', target: receivers || 'a sub-agent' }
      case 'resumeAgent': return { label: 'Resumed', target: receivers || 'a sub-agent' }
      case 'interruptAgent': return { label: 'Interrupted', target: receivers || 'a sub-agent' }
      case 'listAgents': return { label: 'Listed', target: 'agents' }
      default: return { label: 'Used', target: prompt || receivers || tool || 'a sub-agent' }
    }
  }

  const onCollabStarted = (ctx: ThreadState, item: Json) => {
    const shape = collabShape(item)
    if (item.tool === 'spawnAgent') {
      const prompt = typeof item.prompt === 'string' ? item.prompt : undefined
      spawnedCalls.set(item.id, { ...(prompt ? { prompt } : {}), title: summaryLine(prompt, 60) || undefined })
    }
    startTool(ctx, item.id, 'other', shape.target, shape.label)
  }

  const onCollabCompleted = (ctx: ThreadState, item: Json) => {
    onCollabStarted(ctx, item)
    if (item.tool === 'spawnAgent') {
      const prompt = typeof item.prompt === 'string' ? item.prompt : undefined
      const receivers: string[] = Array.isArray(item.receiverThreadIds) ? item.receiverThreadIds.filter((id: unknown): id is string => typeof id === 'string') : []
      for (const rid of receivers) mapChildThread(rid, item.id, ctx, undefined, prompt)
      const failed = item.status === 'failed'
      const stopped = item.status === 'interrupted'
      endTool(ctx, item.id, failed ? 'error' : 'ok', {
        ...(failed ? { summary: 'failed' } : stopped ? { summary: 'stopped' } : receivers.length ? { summary: 'in background' } : {}),
      })
      return
    }
    if (item.tool === 'closeAgent') {
      for (const rid of Array.isArray(item.receiverThreadIds) ? item.receiverThreadIds : []) {
        const child = childThreads.get(rid)
        if (child?.taskStarted && !child.taskEnded) endChildTask(child, 'stopped')
      }
    }
    const failed = item.status === 'failed'
    const stopped = item.status === 'interrupted'
    endTool(ctx, item.id, failed || stopped ? 'error' : 'ok', failed ? { summary: 'failed' } : stopped ? { summary: 'stopped' } : {})
  }

  /* ----- items ----- */

  const onItemStarted = (ctx: ThreadState, item: Json, startedAt: number | null) => {
    switch (item.type) {
      case 'reasoning':
        ctx.thinking.set(item.id, { startedAt, streamed: false })
        break
      case 'commandExecution': {
        const { tool, target } = classifyCommand(item)
        startTool(ctx, item.id, tool, target)
        break
      }
      case 'fileChange':
        syncFileChanges(ctx, item.id, item.changes)
        break
      case 'webSearch':
        startTool(ctx, item.id, 'web', webTarget(item))
        break
      case 'mcpToolCall':
        if (item.server === BROWSER_SERVER) startTool(ctx, item.id, 'web', browserTarget(String(item.tool ?? ''), item.arguments), 'Browser')
        // Shown as Claude Code's are: "Used github · create_issue".
        else startTool(ctx, item.id, 'other', `${item.server} · ${item.tool}`, 'Used')
        break
      case 'dynamicToolCall':
        startTool(ctx, item.id, 'search', item.namespace ? `${item.namespace}.${item.tool}` : String(item.tool))
        break
      case 'collabAgentToolCall':
        onCollabStarted(ctx, item)
        break
      case 'imageView':
        startTool(ctx, item.id, 'read', relPath(String(item.path ?? ''), cwd))
        break
      case 'imageGeneration':
        startTool(ctx, item.id, 'other', 'an image', 'Generated')
        break
      case 'enteredReviewMode':
        ctx.reviewRow = item.id
        startTool(ctx, item.id, 'other', String(item.review || 'the changes'), 'Reviewed')
        break
      case 'contextCompaction':
        startTool(ctx, item.id, 'other', 'the conversation', 'Compacted')
        break
    }
  }

  const onItemCompleted = (ctx: ThreadState, item: Json, completedAt: number | null) => {
    switch (item.type) {
      case 'agentMessage':
      case 'plan':
        if (item.text || ctx.textStreamed.has(item.id)) emit({ type: 'text', id: item.id, text: String(item.text ?? ''), ...scoped(ctx.scope) })
        break
      case 'reasoning': {
        const block = ctx.thinking.get(item.id)
        if (!block?.streamed) {
          const summary: string[] = item.summary?.length ? item.summary : item.content ?? []
          thinkingDelta(ctx, item.id, summary.join('\n\n'))
        }
        endThinking(ctx, item.id, completedAt)
        break
      }
      case 'commandExecution': {
        onItemStarted(ctx, item, null)
        const { tool } = classifyCommand(item)
        const output = capTail(String(item.aggregatedOutput ?? ctx.commandOutput.get(item.id) ?? ''))
        const ok = item.status === 'completed' && (item.exitCode === 0 || item.exitCode == null)
        let summary: string | undefined
        const term = ctx === main ? terminalByTool.get(item.id) : undefined
        if (item.status === 'declined') summary = 'declined'
        else if (!ok && (term?.stopRequested || stopRequested)) summary = 'stopped'
        else if (!ok) summary = item.exitCode == null ? 'failed' : `exit ${item.exitCode}`
        else if (tool === 'read' && output) summary = `${output.replace(/\n$/, '').split('\n').length} lines`
        else if (typeof item.durationMs === 'number' && item.durationMs >= 1000) summary = `finished in ${(item.durationMs / 1000).toFixed(1)}s`
        if (term) {
          if (output) terminalOutputs.set(item.id, output)
          if (!term.ended) endTerminalTask(term, term.stopRequested ? 'stopped' : ok ? 'done' : 'error', summary)
        }
        ctx.commandOutput.delete(item.id)
        endTool(ctx, item.id, ok ? 'ok' : 'error', {
          ...(tool === 'bash' && Number.isSafeInteger(item.exitCode) && !term?.stopRequested && item.status !== 'declined'
            ? { exitCode: item.exitCode, final: true as const } : {}),
          ...(Number.isSafeInteger(item.durationMs) && item.durationMs >= 0 ? { durationMs: item.durationMs } : {}),
          ...(summary ? { summary } : {}), ...(output ? { output } : {}),
        })
        break
      }
      case 'fileChange': {
        const tools = syncFileChanges(ctx, item.id, item.changes)
        const ok = item.status === 'completed'
        for (const tool of tools.values()) {
          endTool(ctx, tool.id, ok ? 'ok' : 'error', {
            summary: ok ? diffSummary(tool.diff, tool.kind) : item.status === 'declined' ? 'declined' : 'failed',
            diff: toDiffLines(tool.diff, tool.kind),
          })
        }
        ctx.fileTools.delete(item.id)
        break
      }
      case 'webSearch':
        onItemStarted(ctx, item, null)
        if (ctx.openTools.has(item.id)) emit({ type: 'tool-update', id: item.id, target: webTarget(item), ...scoped(ctx.scope) })
        endTool(ctx, item.id, 'ok')
        break
      case 'mcpToolCall':
      case 'dynamicToolCall': {
        onItemStarted(ctx, item, null)
        const ok = item.status === 'completed' && !item.error && item.success !== false
        const output = capTail(mcpOutput(item))
        const images = toolImages(item)
        endTool(ctx, item.id, ok ? 'ok' : 'error', { ...(ok ? {} : { summary: 'failed' }), ...(output ? { output } : {}), ...(images.length ? { images } : {}) })
        break
      }
      case 'collabAgentToolCall':
        onCollabCompleted(ctx, item)
        break
      case 'subAgentActivity': {
        const agentThreadId = typeof item.agentThreadId === 'string' ? item.agentThreadId : ''
        if (!agentThreadId) break
        if (item.kind === 'started') {
          const callId = typeof item.id === 'string' ? item.id : agentThreadId
          const path = pathTitle(item.agentPath)
          const spawn = spawnedCalls.get(callId)
          const pending = childThreads.get(agentThreadId)
          const buffered = pending ? bufferedPrompt(pending.buffer) : ''
          const prompt = spawn?.prompt || buffered || undefined
          // Multi-agent v2 reports a spawn only as sub-agent activity: give it a parent row too.
          if (!ctx.knownTools.has(callId)) {
            startTool(ctx, callId, 'other', summaryLine(prompt) || path || 'a sub-agent', 'Delegated')
            mapChildThread(agentThreadId, callId, ctx, path || spawn?.title, prompt)
            endTool(ctx, callId, 'ok', { summary: 'in background' })
          }
          else mapChildThread(agentThreadId, callId, ctx, path || spawn?.title, prompt)
        }
        else if (item.kind === 'completed' || item.kind === 'interrupted') {
          const child = childThreads.get(agentThreadId)
          if (child) endChildTask(child, item.kind === 'completed' ? 'done' : 'stopped')
        }
        break
      }
      case 'imageView':
        onItemStarted(ctx, item, null)
        endTool(ctx, item.id, 'ok', item.path ? { images: [{ mime: '', path: String(item.path) }] } : {})
        break
      case 'exitedReviewMode':
        // The review row closes, and the findings are the answer.
        if (ctx.reviewRow) endTool(ctx, ctx.reviewRow, 'ok')
        if (item.review) emit({ type: 'text', id: item.id, text: String(item.review), ...scoped(ctx.scope) })
        break
      case 'contextCompaction':
        onItemStarted(ctx, item, null)
        endTool(ctx, item.id, 'ok')
        break
      case 'imageGeneration': {
        onItemStarted(ctx, item, null)
        const ok = item.status !== 'failed'
        const image: ToolImage | null = item.savedPath
          ? { mime: '', path: String(item.savedPath) }
          : typeof item.result === 'string' && item.result ? { mime: 'image/png', data: item.result } : null
        endTool(ctx, item.id, ok ? 'ok' : 'error', {
          ...(item.revisedPrompt ? { output: String(item.revisedPrompt) } : {}),
          ...(image ? { images: [image] } : {}),
          ...(ok ? {} : { summary: 'failed' }),
        })
        break
      }
    }
  }

  /* ----- server → client ----- */

  const onThreadNotification = (ctx: ThreadState, method: string, p: Json) => {
    const isMain = ctx === main
    const child = isMain ? null : childThreads.get(ctx.id) ?? null
    switch (method) {
      case 'thread/tokenUsage/updated': {
        if (!isMain) break
        const usage = codexContext(p.tokenUsage)
        if (usage) emit({ type: 'context', usage })
        const spent = codexTurnUsage(p.tokenUsage, usageBase)
        if (spent) { usageBase = spent.base; emit({ type: 'usage', usage: spent.usage }) }
        break
      }
      case 'thread/status/changed': {
        if (!isMain && child) {
          const type = p.status?.type
          if ((type === 'notLoaded' || type === 'systemError') && !child.taskEnded) {
            endChildTask(child, type === 'systemError' ? 'error' : 'stopped')
          }
        }
        break
      }
      case 'thread/closed': {
        if (!isMain && child && !child.taskEnded) endChildTask(child, 'stopped')
        break
      }
      case 'turn/started': {
        const turnId = p.turn?.id ? String(p.turn.id) : ''
        ctx.turnId = turnId || ctx.turnId
        ctx.active = true
        if (isMain) {
          answerGeneration++
          if (idle || awaitingAnswer) {
            const reason = finishedWhileIdle.join('\n') || 'A background task finished.'
            finishedWhileIdle = []
            idle = false
            awaitingAnswer = false
            if (settleTimer) { clearTimeout(settleTimer); settleTimer = null }
            emit({ type: 'resume', reason })
          }
          taskEndedDuringTurn = false
          turnRequested = true
          if (stopRequested && !interruptSent) sendInterrupt()
        }
        else if (child && turnId) {
          startChildTask(child, turnId)
        }
        break
      }
      case 'item/started':
        onItemStarted(ctx, p.item, p.startedAtMs ?? null)
        break
      case 'item/completed':
        onItemCompleted(ctx, p.item, p.completedAtMs ?? null)
        break
      case 'item/agentMessage/delta':
      case 'item/plan/delta':
        if (p.delta) { ctx.textStreamed.add(p.itemId); emit({ type: 'text-delta', id: p.itemId, text: p.delta, ...scoped(ctx.scope) }) }
        break
      case 'item/reasoning/summaryPartAdded':
        if (ctx.thinking.get(p.itemId)?.streamed) thinkingDelta(ctx, p.itemId, '\n\n')
        break
      case 'item/reasoning/summaryTextDelta':
      case 'item/reasoning/textDelta':
        thinkingDelta(ctx, p.itemId, p.delta)
        break
      case 'item/commandExecution/outputDelta': {
        if (!ctx.openTools.has(p.itemId) || !p.delta) break
        let output = (ctx.commandOutput.get(p.itemId) ?? '') + p.delta
        if (output.length > OUTPUT_CAP * 2) output = output.slice(-OUTPUT_CAP)
        ctx.commandOutput.set(p.itemId, output)
        emit({ type: 'tool-update', id: p.itemId, output: capTail(output), ...scoped(ctx.scope) })
        break
      }
      case 'item/fileChange/patchUpdated':
        syncFileChanges(ctx, p.itemId, p.changes)
        break
      case 'serverRequest/resolved': {
        // Settled without us (turn interrupted, or answered by another client).
        for (const [id, a] of approvals) {
          if (a.rpcId === p.requestId) { approvals.delete(id); emit({ type: 'approval-cancelled', id }) }
        }
        break
      }
      case 'error':
        if (isMain && !p.willRetry) lastError = p.error
        break
      case 'turn/completed': {
        const turn = p.turn ?? {}
        if (ctx.turnId && turn.id && turn.id !== ctx.turnId) break
        ctx.turnId = null
        ctx.active = false
        if (isMain) {
          turnRequested = false
          if (turn.status === 'failed' && !stopRequested) {
            finish('error', describeError(turn.error ?? lastError ?? 'The turn failed.', model))
            return
          }
          if (stopRequested || interruptSent || turn.status === 'interrupted') {
            finish('stopped')
            return
          }
          awaitingAnswer = true
          void decideAfterAnswer(++answerGeneration)
          return
        }
        if (child) {
          const status: 'done' | 'error' | 'stopped' =
            turn.status === 'completed' ? 'done'
            : turn.status === 'failed' ? 'error'
            : 'stopped'
          const summary = status === 'error' ? describeError(turn.error ?? 'The sub-agent failed.', model) : undefined
          endChildTask(child, status, summary)
        }
        break
      }
    }
  }

  async function decideAfterAnswer(generation: number) {
    if (ended || closing) return
    await refreshTerminals()
    if (ended || closing || generation !== answerGeneration) return
    awaitingAnswer = false
    if (main.active || main.turnId) return
    if (liveTasks()) {
      idle = true
      emit({ type: 'answered' })
      return
    }
    if (taskEndedDuringTurn || finishedWhileIdle.length) {
      // A task ended as this answer was being written: Codex may take it up next.
      taskEndedDuringTurn = false
      idle = true
      finishedWhileIdle = []
      scheduleSettle()
      return
    }
    finish('done')
  }

  const onNotification = (method: string, p: Json) => {
    // Once finishing, only the commands being stopped still report their final item.
    if (closing) {
      if (method === 'turn/started') wentOn = true
      if (method !== 'item/completed') return
    }
    if (method === 'thread/started') {
      const t = p?.thread ?? {}
      if (t.id && main.id && t.id !== main.id && !childThreads.has(String(t.id))) {
        // A fork/subagent thread may be announced; only threads we started a task for are shown.
        return
      }
      return
    }
    const incoming = typeof p?.threadId === 'string' && p.threadId
      ? p.threadId
      : typeof p?.thread?.id === 'string' ? p.thread.id : ''
    if (incoming && main.id && incoming !== main.id) {
      const child = ensureChildThread(incoming)
      if (!child.scopeId) {
        if (child.buffer.length < 2000) child.buffer.push({ method, params: p })
        return
      }
      onThreadNotification(child.ctx, method, p)
      return
    }
    onThreadNotification(main, method, p)
  }

  const askUser = (rpcId: string | number, title: string, command: string, reason: string, ask: ApprovalAsk, respond: (allow: boolean) => Json) => {
    const id = `approval-${rpcId}`
    approvals.set(id, { rpcId, respond })
    emit({ type: 'approval', id, title, command, reason, ask })
  }

  const askQuestions = (rpcId: string | number, questions: AgentQuestion[], respond: (answers: QuestionAnswers | null) => Json, from: { title?: string; message?: string } = {}) => {
    const id = `question-${rpcId}`
    approvals.set(id, { rpcId, respond: v => respond(Array.isArray(v) ? v : null) })
    emit({ type: 'question', id, questions, ...(from.title ? { title: from.title } : {}), ...(from.message ? { message: from.message } : {}) })
  }

  const ctxForThread = (id: unknown): ThreadState => {
    const key = typeof id === 'string' && id ? id : ''
    if (key && main.id && key !== main.id) return childThreads.get(key)?.ctx ?? main
    return main
  }

  const onServerRequest = (rpcId: string | number, method: string, p: Json) => {
    switch (method) {
      case 'item/commandExecution/requestApproval': {
        const net = p.networkApprovalContext
        const command = p.command ? unwrapCommand(String(p.command)) : net ? `${net.protocol ?? 'network'}://${net.host}` : ''
        const title = net && !p.command
          ? 'Codex wants network access'
          : p.kind === 'writeStdin' ? 'Codex wants to send input to a running command' : 'Codex wants to run a command'
        // Rules read POSIX shell only: a PowerShell line (Windows) is always asked about.
        const ask: ApprovalAsk = p.additionalPermissions || (net && p.command) ? { kind: 'permissions' } : net
          ? (/^https?$/i.test(String(net.protocol ?? 'https')) && typeof net.host === 'string' ? { kind: 'fetch', host: net.host } : { kind: 'other' })
          : p.command && p.kind !== 'writeStdin' && !isPowerShell(String(p.command))
            ? { kind: 'command', command, ...(typeof p.cwd === 'string' && p.cwd ? { cwd: p.cwd } : {}) }
            : { kind: 'other' }
        askUser(rpcId, title, command, String(p.reason ?? ''), ask, allow => ({ decision: allow ? 'accept' : 'decline' }))
        break
      }
      case 'item/fileChange/requestApproval': {
        const ctx = ctxForThread(p.threadId)
        const tools = ctx.fileTools.get(p.itemId)
        const files = tools ? [...tools.keys()].map(path => relPath(path, cwd)).join('\n') : ''
        const outside = p.grantRoot ? `Needs write access to ${p.grantRoot}. ` : ''
        // Deleting or moving files, or wider write access, is never left to a rule.
        const changes = tools ? [...tools.entries()] : []
        const plain = changes.length && !p.grantRoot && changes.every(([, t]) => (t.kind === 'add' || t.kind === 'update') && !t.moved)
        const ask: ApprovalAsk = plain ? { kind: 'write', files: changes.map(([path, t]) => ({ path, create: t.kind === 'add' })) } : { kind: 'other' }
        askUser(rpcId, 'Codex wants to edit files', files || 'files in this project', `${outside}${p.reason ?? ''}`.trim(), ask, allow => ({ decision: allow ? 'accept' : 'decline' }))
        break
      }
      case 'item/permissions/requestApproval': {
        const fs = p.permissions?.fileSystem
        const wanted = [
          p.permissions?.network?.enabled ? 'network access' : '',
          ...(fs?.write ?? []).map((path: string) => `write ${path}`),
          ...(fs?.read ?? []).map((path: string) => `read ${path}`),
        ].filter(Boolean).join('\n')
        askUser(rpcId, 'Codex wants more permissions', wanted || 'additional permissions', String(p.reason ?? ''), { kind: 'permissions' }, (allow) => {
          const granted: Json = {}
          if (allow && p.permissions?.network) granted.network = p.permissions.network
          if (allow && fs) granted.fileSystem = fs
          return { permissions: granted, scope: 'turn' }
        })
        break
      }
      case 'mcpServer/elicitation/request': {
        // An MCP server asks the user something. Codex also asks for MCP tool approval this way, as an empty form.
        const decline = { action: 'decline', content: null, _meta: null }
        const server = String(p.serverName ?? 'An MCP server')
        const ask = { title: `${server} asks`, message: String(p.message ?? '') }
        if (p.mode === 'url' && typeof p.url === 'string' && /^https?:\/\//i.test(p.url)) {
          askQuestions(rpcId, [elicitationLink(p.url)], a => (Array.isArray(a) ? { action: 'accept', content: null, _meta: null } : decline), ask)
          break
        }
        const form = p.mode === 'form' ? elicitationForm(p.requestedSchema) : null
        if (!form) send({ id: rpcId, result: decline })
        else if (!form.questions.length) {
          askUser(rpcId, `Codex wants to use the ${server} tools`, String(p.message ?? server), '', mcpToolAsk(p), allow => ({ action: allow ? 'accept' : 'decline', content: allow ? {} : null, _meta: null }))
        }
        else askQuestions(rpcId, form.questions, a => (Array.isArray(a) ? { action: 'accept', content: form.content(a), _meta: null } : decline), ask)
        break
      }
      case 'item/tool/requestUserInput': {
        // The agent's own questions (request_user_input). Answers go back by question id.
        const list: Json[] = Array.isArray(p.questions) ? p.questions : []
        const questions: AgentQuestion[] = list.map((q) => {
          const options = (Array.isArray(q?.options) ? q.options : [])
            .filter((o: Json) => typeof o?.label === 'string' && o.label)
            .map((o: Json) => ({ label: o.label as string, ...(typeof o.description === 'string' && o.description ? { description: o.description } : {}) }))
          return {
            question: String(q?.question ?? '').trim(),
            ...(typeof q?.header === 'string' && q.header ? { header: q.header } : {}),
            options,
            ...(q?.isOther || !options.length ? { freeText: true } : {}),
            ...(q?.isSecret ? { secret: true } : {}),
          }
        })
        if (!questions.length || questions.some(q => !q.question)) {
          send({ id: rpcId, result: { answers: {} } })
          break
        }
        askQuestions(rpcId, questions, a => ({
          answers: Array.isArray(a) ? Object.fromEntries(list.map((q, i) => [String(q.id), { answers: a[i] ?? [] }])) : {},
        }))
        break
      }
      default:
        send({ id: rpcId, error: { code: -32601, message: `Mango does not handle ${method}` } })
    }
  }

  const onLine = (line: string) => {
    if (ended) return
    const p = proc
    if (!p) return
    let msg: Json
    try { msg = JSON.parse(line) }
    catch { return }
    if (!msg || typeof msg !== 'object') return

    if (typeof msg.method === 'string') {
      if (msg.id !== undefined && msg.id !== null) onServerRequest(msg.id, msg.method, msg.params ?? {})
      else onNotification(msg.method, msg.params ?? {})
      return
    }
    settleWaiting(p, msg)
  }

  const onExit = (code: number | null) => {
    if (ended) return
    if (closing) {
      const c = closing
      closing = null
      return finishNow(c.status, c.error)
    }
    if (stopRequested) return finish('stopped')
    const detail = lastStderr || (lastError ? describeError(lastError, model) : '')
    const how = code === null ? 'was killed' : `exited with code ${code}`
    finish('error', !threadId && /config/i.test(detail)
      ? `Codex could not start: ${detail} Fix ~/.codex/config.toml and try again.`
      : `Codex stopped unexpectedly (${how}).${detail ? ` Last message: ${detail}` : ''}`)
  }

  const handlers: SpawnHandlers = {
    onLine,
    onStderr: (line) => { const text = cleanStderr(line); if (text) lastStderr = text },
    onExit,
  }

  /* ----- the turn ----- */

  function sendInterrupt() {
    if (interruptSent || ended || !threadId || !main.turnId) return
    interruptSent = true
    request('turn/interrupt', { threadId, turnId: main.turnId }, 10_000).catch(() => {})
    // The server answers with turn/completed (interrupted). If it does not, stop anyway.
    stopTimer = setTimeout(() => finish('stopped'), 5000)
  }

  const turnParams = (turnModel: string | null, turnEffort: string | null) => ({
    threadId,
    approvalPolicy: policy.approvalPolicy,
    approvalsReviewer: 'user',
    // Reasoning summaries are what the thinking block shows; without this Codex sends none.
    summary: 'auto',
    ...(turnModel ? { model: turnModel } : {}),
    ...(turnEffort ? { effort: turnEffort } : {}),
  })

  /** The turn's work on the open thread: a command's request, else `turn/start` with the prompt. */
  const startWork = async (turnModel: string | null, turnEffort: string | null): Promise<Json> => {
    turnRequested = true
    if (builtin === 'compact') {
      // Codex reports the compaction as a turn of its own (turn/started … turn/completed).
      await request('thread/compact/start', { threadId }, 60_000)
      return null
    }
    if (builtin === 'review') {
      const target = slash!.args ? { type: 'custom', instructions: slash!.args } : { type: 'uncommittedChanges' }
      return request('review/start', { threadId, target, delivery: 'inline' }, 60_000)
    }
    let input = turnInput(options, remote)
    if (builtin === 'init') input = turnInput({ ...options, prompt: INIT_PROMPT }, remote)
    else if (slash) {
      // A skill goes the way Codex's own UI sends it: "$name …" plus a skill item naming its file.
      const skill = await readSkills((m, p) => request(m, p, 10_000), cwd).then(list => list.find(s => s.name === slash.name), () => undefined)
      if (skill) {
        const text = `$${skill.name}${slash.args ? ` ${slash.args}` : ''}`
        input = [...turnInput({ ...options, prompt: text }, remote), { type: 'skill', name: skill.name, path: skill.path }]
      }
    }
    return request('turn/start', { ...turnParams(turnModel, turnEffort), input }, 60_000)
  }

  /** Start the turn on an open thread (a new or kept process). */
  const openTurn = async (turnModel: string | null, turnEffort: string | null) => {
    if (ended || !threadId) return
    emit({ type: 'session', sessionId: threadId })
    if (pollTimer) clearInterval(pollTimer)
    pollTimer = setInterval(() => { void refreshTerminals() }, 1000)
    ;(pollTimer as { unref?: () => void }).unref?.()
    if (stopRequested) return finish('stopped')
    const started = await startWork(turnModel, turnEffort)
    if (ended) return
    if (!main.turnId && started?.turn?.id) main.turnId = String(started.turn.id)
    if (stopRequested) sendInterrupt()
    else if (main.turnId && builtin !== 'compact' && builtin !== 'review') options.onSteerReady?.()
  }

  const startNew = async () => {
    const p = {
      transport: NO_TRANSPORT,
      handlers,
      readDirs: [],
      model,
      effort: options.effort || null,
      seen: new Set<string>(),
      costUsd: 0,
      wakes: () => false,
      nextId: 1,
      waiting: new Map<number, CodexWaiting>(),
      threadId: null,
      activeModel: null,
      activeEffort: null,
      exited: false,
    } as CodexKept
    p.wakes = line => codexWakes(p, line)
    proc = p
    try {
      // `-c` comes before the subcommand. Their secrets travel in the environment, not in the arguments.
      const t = await options.spawn([...policyArgs(policy), ...mcp.args, 'app-server'], {
        onLine: line => p.handlers.onLine(line),
        onStderr: line => p.handlers.onStderr?.(line),
        onExit: (code) => { p.exited = true; p.handlers.onExit?.(code) },
      }, Object.keys(mcp.env).length ? mcp.env : undefined)
      p.transport = t
    }
    catch (e: Json) {
      const why = String(e?.message ?? e ?? '').trim()
      return finish('error', `Could not start the Codex CLI${why ? ` (${why})` : ''}. Install it from Settings > Agents, or make sure "codex" is on your PATH.`)
    }
    if (ended) return shutdown(p)
    if (p.exited) return

    try {
      await request('initialize', {
        clientInfo: { name: 'mango', title: 'Mango', version: '0.1.0' },
        capabilities: { experimentalApi: true, requestAttestation: false, optOutNotificationMethods: UNUSED_NOTIFICATIONS },
      }, 30_000)
      send({ method: 'initialized' })
      if (stopRequested) return finish('stopped')

      // Asked alongside the thread so a missing sign-in is named as such instead of surfacing as a 401 mid-turn.
      request('account/read', { refreshToken: false }, 30_000)
        .then((r) => { if (r && r.account == null && r.requiresOpenaiAuth) finish('error', SIGN_IN_HINT) })
        .catch(() => {})

      // Full auto approves MCP tools itself: the servers in config.toml (read locally) and Mango's own.
      let mcpConfig: Record<string, string> = {}
      if (options.mode === 'auto') {
        const read = await request('config/read', { includeLayers: false, cwd }, 10_000).catch(() => null)
        const configured = read?.config?.mcp_servers
        mcpConfig = autoApproveMcp([
          ...(configured && typeof configured === 'object' ? Object.keys(configured) : []),
          ...(options.mcpServers ?? []).map(s => s.name),
          ...(options.browserMcp ? [options.browserMcp.name] : []),
        ])
      }
      if (ended) return
      const config: Record<string, Json> = {
        ...mcpConfig,
        // A finished sub-agent wakes the parent chat with its result in a new reply.
        'features.wake_on_agent_messages': true,
        // Codex reviews with its own review model unless told otherwise: use the chat's.
        ...(reviewModel ? { review_model: reviewModel } : {}),
      }
      const settings = {
        cwd,
        approvalPolicy: policy.approvalPolicy,
        approvalsReviewer: 'user',
        sandbox: policy.sandbox,
        ...(model && model !== 'default' ? { model } : {}),
        ...(options.appendSystemPrompt ? { developerInstructions: options.appendSystemPrompt } : {}),
        ...(Object.keys(config).length ? { config } : {}),
      }
      let opened: Json
      let turnModel = model && model !== 'default' ? model : null
      let turnEffort = options.effort || null
      if (options.sessionId) {
        // A resumed thread keeps the model and effort of its last turn. 'default' has to mean Codex's
        // configured model and effort again, so look those up (the answers are local) while the thread loads.
        const configured = turnModel && turnEffort
          ? null
          : Promise.all([
              request('config/read', { includeLayers: false, cwd }, 10_000).catch(() => null),
              request('model/list', {}, 10_000).catch(() => null),
            ]).then(([config, models]) => {
              const list: Json[] = models?.data ?? []
              const model = config?.config?.model ?? list.find(m => m.isDefault)?.model ?? null
              const effort = config?.config?.model_reasoning_effort
                ?? list.find(m => m.model === (turnModel ?? model))?.defaultReasoningEffort ?? null
              return { model, effort }
            })
        try {
          // A replaced idle server or a slow remote can still be releasing the writer.
          // Retry only an explicitly refused resume, never a turn that may have started.
          const resume = { threadId: options.sessionId, excludeTurns: true, ...settings }
          for (const delay of [0, 200, 500, 1000, 2000]) {
            if (delay) await new Promise(resolve => setTimeout(resolve, delay))
            if (ended || stopRequested) return
            try {
              opened = await request('thread/resume', resume, 90_000)
              break
            } catch (e: Json) {
              if (!/already has an active writer/i.test(e?.message ?? '')) throw e
            }
          }
          if (!opened) return finish('error', 'Another Codex process is still using this conversation. Wait for it to finish, then send your message again.')
          const defaults = await configured
          if (!turnModel && defaults?.model && defaults.model !== opened.model) turnModel = defaults.model
          if (!turnEffort && defaults?.effort) turnEffort = defaults.effort
        }
        catch (e: Json) {
          if (ended) return
          const why = String(e?.message ?? '').trim()
          if (/no rollout|not found|no such|does not exist|invalid thread/i.test(why)) {
            return finish(stopRequested ? 'stopped' : 'error', `Codex no longer has this conversation on disk (session ${options.sessionId}). Start a new thread to continue.`)
          }
          throw e
        }
      }
      else {
        opened = await request('thread/start', settings, 90_000)
      }
      if (ended) return
      threadId = String(opened.thread.id)
      main.id = threadId
      activeModel = turnModel
      activeEffort = turnEffort
      p.threadId = threadId
      p.activeModel = activeModel
      p.activeEffort = activeEffort
      await openTurn(turnModel, turnEffort)
    }
    catch (e: Json) {
      fail(e)
    }
  }

  if (builtin === 'compact' && !options.sessionId) {
    void finish('error', 'There is no conversation to compact yet.')
  } else {
    const kept = (remote ? null : options.keeper?.take(processKey(options.sessionId), (p) => {
      const c = p as CodexKept
      return !c.exited && !!c.threadId
    })) as CodexKept | null
    if (kept) {
      proc = kept
      kept.handlers = handlers
      threadId = kept.threadId
      activeModel = kept.activeModel
      activeEffort = kept.activeEffort
      main.id = threadId!
      if (stopRequested) void finish('stopped')
      else void openTurn(activeModel, activeEffort).catch(e => fail(e))
    } else {
      void startNew().catch(e => fail(e))
    }
  }

  return {
    async steer(input) {
      if (ended || stopRequested || !threadId) return false
      // A command runs as a turn of its own; a review or a compaction takes no messages.
      if (parseSlash(input.prompt) || builtin === 'review' || builtin === 'compact') return false
      if (!main.turnId) {
        // The main turn answered and only background work remains: start a new turn on the same thread.
        if (!idle) return false
        idle = false
        const reasons = finishedWhileIdle
        finishedWhileIdle = []
        if (settleTimer) { clearTimeout(settleTimer); settleTimer = null }
        taskEndedDuringTurn = false
        turnRequested = true
        try {
          const res = await request('turn/start', { ...turnParams(activeModel, activeEffort), input: turnInput(input, remote) }, 15_000)
          if (ended) return false
          if (res?.turn?.id) main.turnId = String(res.turn.id)
          return !stopRequested
        }
        catch {
          if (!ended && !main.turnId) {
            idle = true
            finishedWhileIdle = reasons
            if (!liveTasks()) scheduleSettle()
          }
          return false
        }
      }
      try {
        await request('turn/steer', { threadId, input: turnInput(input, remote), expectedTurnId: main.turnId }, 15_000)
        return !stopRequested
      }
      catch {
        return false
      }
    },
    respondApproval(id, allow) {
      const approval = approvals.get(id)
      if (!approval || ended) return
      approvals.delete(id)
      send({ id: approval.rpcId, result: approval.respond(allow) })
    },
    answerQuestion(id, answers) {
      const open = approvals.get(id)
      if (!open || ended) return
      approvals.delete(id)
      send({ id: open.rpcId, result: open.respond(answers) })
    },
    interrupt() {
      if (ended || stopRequested) return
      stopRequested = true
      if (threadId) {
        if (main.turnId) return sendInterrupt()
        if (idle || !turnRequested) return finish('stopped')
        return
      }
      // Nothing is running on Codex's side yet: just stop. (With turn/start on its way, the interrupt follows its answer.)
      if (!turnRequested) finish('stopped')
    },
    wrapUp() {
      // Only while the answer is in and the run merely waits on background work.
      if (ended || closing || stopRequested || !idle || main.active || main.turnId) return
      finish('done', undefined, true)
    },
    stopTask(id) {
      if (ended) return
      const term = terminalTasks.get(id) ?? [...terminalTasks.values()].find(t => t.toolId === id)
      if (term) {
        if (!threadId || term.ended) return
        term.stopRequested = true
        void request('thread/backgroundTerminals/terminate', { threadId, processId: term.processId }, 5000).catch(() => {})
        endTerminalTask(term, 'stopped')
        return
      }
      const child = taskChildByTask.get(id) ?? childByScope.get(id) ?? childThreads.get(id)
      if (!child) return
      const turnId = child.ctx.turnId
      if (!turnId) {
        if (child.taskStarted && !child.taskEnded) endChildTask(child, 'stopped')
        return
      }
      void request('turn/interrupt', { threadId: child.id, turnId }, 5000).catch(() => {})
    },
    async taskOutput(id) {
      const term = terminalTasks.get(id) ?? [...terminalTasks.values()].find(t => t.toolId === id)
      const toolId = term?.toolId ?? (terminalByTool.has(id) ? id : undefined)
      if (!toolId) return null
      const text = terminalOutputs.get(toolId) ?? (term ? main.commandOutput.get(toolId) : undefined) ?? main.commandOutput.get(toolId) ?? ''
      return text || null
    },
  }
}

type Request = (method: string, params?: Json) => Promise<Json>

/**
 * A short-lived app-server for questions that start no turn: `initialize`, then `work`
 * with a request function, then the server is killed. `what` names the question in errors.
 */
function askAppServer<T>(spawn: SpawnFn, what: string, work: (request: Request) => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    let transport: AgentTransport | null = null
    let done = false
    let nextId = 1
    const pending = new Map<number, (result: Json, error?: Json) => void>()
    const finish = (value: { ok: T } | null, why?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      transport?.kill().catch(() => {})
      if (value) resolve(value.ok)
      else reject(new Error(why ?? `Codex did not ${what}.`))
    }
    const timer = setTimeout(() => finish(null, `Codex took too long to ${what}.`), 30_000)
    const request: Request = (method, params) => new Promise<Json>((ok, fail) => {
      const id = nextId++
      pending.set(id, (result, error) => (error ? fail(new Error(String(error?.message ?? error))) : ok(result)))
      transport?.write(JSON.stringify(params === undefined ? { id, method } : { id, method, params })).catch(fail)
    })

    async function start() {
      await request('initialize', { clientInfo: { name: 'mango', title: 'Mango', version: '0.1.0' }, capabilities: { experimentalApi: true } })
      await transport?.write(JSON.stringify({ method: 'initialized' }))
      finish({ ok: await work(request) })
    }

    spawn(['app-server'], {
      onLine(line) {
        let m: Json
        try { m = JSON.parse(line) } catch { return }
        if (typeof m?.id !== 'number' || !pending.has(m.id) || m.method) return
        const settle = pending.get(m.id)!
        pending.delete(m.id)
        settle(m.result, m.error)
      },
      onExit: () => finish(null, `Codex exited before it could ${what}.`),
    }).then((t) => {
      transport = t
      if (done) { t.kill().catch(() => {}); return }
      start().catch(e => finish(null, e instanceof Error ? e.message : String(e)))
    }).catch(err => finish(null, err instanceof Error ? err.message : String(err)))
  })
}

/**
 * `model/list` entries → the picker's list: 'default' first, then the CLI's own order, which is the newest first.
 * `config`: what `config/read` says for the folder (null: it did not answer, so what runs by default stays unknown).
 */
export function codexModels(all: Json[], config: Json | null = null): AgentModel[] {
  // The effort set in the config holds for every model.
  const configured = config?.model_reasoning_effort
  const listed = (m: Json) => {
    const efforts: string[] = (m?.supportedReasoningEfforts ?? []).map((e: Json) => String(e?.reasoningEffort ?? e)).filter(Boolean)
    const own = m?.defaultReasoningEffort ?? undefined
    return { efforts, defaultEffort: configured ? (efforts.includes(configured) ? configured : undefined) : own }
  }
  const models = all.filter(m => typeof m?.model === 'string')
  const chosen = config?.model
  const usual = models.find(m => m.isDefault)
  const running = chosen ? models.find(m => m.model === chosen) : usual
  const name = running ? running.displayName ?? running.model : chosen
  // One the list does not have is offered the levels of Codex's usual model. Which it starts at, nobody says.
  const { efforts, defaultEffort } = listed(running ?? usual)
  return [
    {
      id: 'default',
      label: 'Default',
      hint: name ? `Codex's choice: ${name}` : 'Whatever Codex is configured to use',
      efforts,
      defaultEffort: running && defaultEffort,
      ...(config && running ? { runs: running.model } : {}),
    },
    // Hidden models are the ones Codex keeps out of its own picker (a new frontier model, say), not
    // ones this account cannot use: `includeHidden` asked for them, so offer them.
    ...models.map(m => ({ id: m.model, label: String(m.displayName ?? m.model), hint: m.description || undefined, ...listed(m) })),
  ]
}

/**
 * Codex's own model list (`model/list` on a short-lived app-server): every model the
 * signed-in account can use, including the ones Codex hides from its own picker, and the
 * reasoning efforts each accepts. The folder's config says which one runs by default. No turn is started.
 */
function listModels(spawn: SpawnFn, cwd: string): Promise<AgentModel[]> {
  return askAppServer(spawn, 'list its models', async (request) => {
    const config = request('config/read', { includeLayers: false, ...(cwd ? { cwd } : {}) }).then(r => r?.config ?? null, () => null)
    const all: Json[] = []
    let cursor: string | null = null
    for (let page = 0; page < 10; page++) {
      const res: Json = await request('model/list', { includeHidden: true, ...(cursor ? { cursor } : {}) })
      all.push(...(res?.data ?? []))
      cursor = res?.nextCursor ?? null
      if (!cursor) break
    }
    return codexModels(all, await config)
  })
}

/** A window's length in minutes → its id and name: 300 → 5-hour, 10080 → Weekly, 43200 → 30-day. */
function windowName(mins: number): { id: string; label: string } {
  if (mins === 300) return { id: 'five-hour', label: '5-hour' }
  if (mins === 10080) return { id: 'weekly', label: 'Weekly' }
  const label = mins % 1440 === 0 ? `${mins / 1440}-day` : mins % 60 === 0 ? `${mins / 60}-hour` : `${mins}-minute`
  return { id: `window:${mins}`, label }
}

/** `account/rateLimits/read` → windows, shortest first. Limits other than the main one carry their name. */
export function codexUsageWindows(res: Json): UsageWindow[] {
  const snapshots: Json[] = []
  if (res?.rateLimits) snapshots.push(res.rateLimits)
  for (const snap of Object.values(res?.rateLimitsByLimitId ?? {}) as Json[]) {
    if (snap && !snapshots.some(s => s.limitId === snap.limitId)) snapshots.push(snap)
  }
  const out: Array<UsageWindow & { mins: number }> = []
  snapshots.forEach((snap, i) => {
    const scope = i > 0 && snap.limitName ? String(snap.limitName) : null
    if (i > 0 && !scope) return // an unnamed extra limit would read as a duplicate
    for (const w of [snap.primary, snap.secondary]) {
      const mins = Number(w?.windowDurationMins)
      const used = Number(w?.usedPercent)
      if (!Number.isFinite(mins) || mins <= 0 || !Number.isFinite(used)) continue
      const name = windowName(mins)
      const id = scope ? `${name.id}:${scope.toLowerCase()}` : name.id
      if (out.some(x => x.id === id)) continue
      const resets = Number(w.resetsAt)
      out.push({
        id,
        label: scope ? `${name.label} · ${scope}` : name.label,
        percent: Math.min(100, Math.max(0, used)),
        resetsAt: Number.isFinite(resets) && resets > 0 ? resets * 1000 : null,
        mins,
      })
    }
  })
  return out.sort((a, b) => a.mins - b.mins).map(({ mins: _mins, ...w }) => w)
}

/**
 * The plan's usage limits (`account/rateLimits/read`): the windows Codex shows in
 * `/status`. A paid plan has a 5-hour and a weekly window; the free plan a 30-day one.
 */
function readUsage(spawn: SpawnFn): Promise<AgentUsage> {
  return askAppServer(spawn, 'report its usage', async (request) => {
    const account: Json = await request('account/read', {}).catch(() => null)
    if (account && !account.account && account.requiresOpenaiAuth) throw new Error(SIGN_IN_HINT)
    if (account?.account?.type === 'apiKey') {
      return { plan: null, windows: [], note: 'No plan limits: Codex is signed in with an API key, billed per token.' }
    }
    const res: Json = await request('account/rateLimits/read')
    const plan = account?.account?.planType ?? res?.rateLimits?.planType
    const windows = codexUsageWindows(res)
    return {
      plan: typeof plan === 'string' && plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : null,
      windows,
      note: windows.length ? undefined : 'Codex reported no limits for this plan.',
    }
  })
}

/** The Codex commands Mango can run (review, compact, init), then the skills enabled for `cwd`. */
function listCommands(spawn: SpawnFn, cwd: string): Promise<AgentCommand[]> {
  return askAppServer(spawn, 'list its skills', async (request) => {
    const skills = await readSkills(request, cwd).catch(() => [])
    const out = [...BUILTIN_COMMANDS]
    for (const s of skills) {
      if (out.some(c => c.name === s.name)) continue
      const description = String(s.interface?.shortDescription ?? s.shortDescription ?? s.description ?? '').trim()
      out.push({ name: String(s.name), ...(description ? { description } : {}), argumentHint: '[request]' })
    }
    return out
  })
}

export const codexAdapter: AgentAdapter = { id: 'codex', run, listModels, readUsage, listCommands }

export default codexAdapter
