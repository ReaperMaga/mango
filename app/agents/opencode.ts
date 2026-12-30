import type { AgentAdapter, AgentEvent, AgentMcpServer, ApprovalAsk, AgentRun, AgentRunOptions, AgentTransport, AgentUsage, PermissionMode, SpawnFn, ToolImage, UsageWindow } from '~/agents/types'
import type { AgentCommand, AgentModel, DiffLine, ToolKind } from '~/types/chat'
import { opencodeMcp } from './mcp.ts'
import { readableModel } from '../utils/modelNames.ts'
import { byRelease } from '../utils/modelOrder.ts'

/**
 * OpenCode adapter: drives `opencode acp`, the Agent Client Protocol (JSON-RPC 2.0 over stdio, one
 * object per line, "jsonrpc": "2.0" on every message).
 *
 * One process per turn: spawn, `initialize`, `session/new` (or `session/resume`, else
 * `session/load`, with the session id we emitted), `session/set_mode`, a model through
 * `session/set_config_option`, `session/prompt`, translate `session/update` notifications until the
 * prompt answers with a `stopReason`, then close stdin so the process exits. Nothing is kept between turns.
 *
 * Proven against both release lines in use (they differ in small ways, all handled here):
 *   opencode 1.19.6 (npm `opencode-ai`) and 2.4.6 (npm `@opencode/cli`), on Linux.
 *   - the tool's input keys differ (`filePath` / `path`), so targets are read from `locations` first;
 *   - v1 asks `fs/write_text_file` of the client even when it did not offer it, and writes the file
 *     itself when that is refused (answered "method not found", which it tolerates);
 *   - v1 goes on after a refused request, v2 ends the turn `cancelled`;
 *   - v2 may leave `session/set_model` out (config options work on both) and its tool calls carry `name`.
 *
 * Permission modes. OpenCode allows everything unless told otherwise, and a project's `opencode.json`
 * (or the user's global one) may say `allow` for anything. Mango imposes the rules per run through
 * `OPENCODE_CONFIG_CONTENT`, which OpenCode merges after every file, project and global. A project's
 * `agent.build.permission` would still loosen a top-level `permission`, so the same rules are set
 * on the `build` and `plan` agents too (checked on both versions: without that, a project allowing
 * edits wrote without asking). Requests that come back through `session/request_permission` are
 * answered once (allow once / reject), never "always": that would write a rule into the user's config.
 *
 *   plan   `plan` agent (`session/set_mode`), edit deny, bash ask
 *          Edits are refused by the plan agent. A shell command still asks, so nothing writes unless
 *          the user says so.
 *   ask    `build` agent, edit ask, bash ask
 *   edits  `build` agent, edit allow, bash ask
 *   auto   `build` agent, edit allow, bash allow
 *          Still asks when something leaves the project folder (`external_directory`, OpenCode's default
 *          on v1): only `readDirs` (attachments) are allowed. Mango's browser tools ask like Claude's
 *          do, except the ones that only read the page, in every mode but auto.
 *
 * The model is set with `session/set_config_option` (`provider/model` as `opencode models` lists
 * it, OpenCode Go's `opencode-go/<model>` included); both versions answer an unknown one with an error.
 * OpenCode has no per-run system prompt, so `appendSystemPrompt` is sent as a first block of the prompt.
 * Reasoning effort is a config option too (`effort`, ACP's `thought_level`), and the levels are per
 * model, absent on models that take none: `listModels` reads them with the models, and a run sets the
 * chat's level, or `default` when none is chosen (v2 keeps the last level on a session; v1 starts
 * every resume at the model's own).
 * Mango offers no fs or terminal methods to it. Cost is not reported: `usage_update` carries the
 * session's total, not the run's.
 *
 * Background work. OpenCode may answer `session/prompt` while a sub-agent or a command started with
 * `background: true` still runs; it later wakes the same session with a reply of its own, and the
 * process stays open for it. The adapter asks for child-session updates (`subagents` and
 * `_meta["opencode/child-session-updates"]` in `initialize`): `opencode/session/child_update`
 * notifications become read-only sub-agent chats (`subagent-start`/`subagent-end`, their content
 * tagged `agent`) and background tasks (`task-start`/`task-end`). A background shell is recognized
 * from the completed `execute` call's `rawOutput.metadata` (`status: "running"`, `shellID`), and its
 * end is the next root reply (the shell itself has no completion notification). While background work
 * is left the run reports `answered`; root activity after that reports `resume`. OpenCode sends no
 * terminal event for a resumed reply, so the run finishes after a quiet period (`SETTLE_MS`) with no
 * running tasks. OpenCode's ACP server has no method to kill a background shell or child by id:
 * stopping one cancels the session, and at process exit the listener ends what is left.
 *
 * Runs in plain Node with type stripping: type-only imports, erasable syntax.
 */

type Json = any

const OUTPUT_CAP = 20_000
const DIFF_LINE_CAP = 1500
const SIGN_IN_HINT = 'OpenCode has no credentials for this model. Run `opencode auth login` in a terminal (Settings > Agents), or pick a free model.'

/* ---------- permissions ---------- */

type Rule = 'allow' | 'ask' | 'deny'

/** An MCP server whose tools wait for the user, but those that only read. */
type ToolRules = { name: string; readOnlyTools: string[] }

/** What each mode asks of OpenCode: the `permission` of its config. Exported for the tests. */
export function opencodePermission(mode: PermissionMode, readDirs: string[] = [], browser?: ToolRules, servers: ToolRules[] = []): Record<string, unknown> {
  const edit: Rule = mode === 'plan' ? 'deny' : mode === 'ask' ? 'ask' : 'allow'
  const bash: Rule = mode === 'auto' ? 'allow' : 'ask'
  const permission: Record<string, unknown> = { edit, bash }
  const dirs = readDirs.filter(d => d && !/[*?]/.test(d)).map(d => `${d.replace(/[\\/]+$/, '')}/*`)
  if (dirs.length) permission.external_directory = Object.fromEntries(dirs.map(d => [d, 'allow']))
  if (mode !== 'auto') {
    for (const server of [...(browser ? [browser] : []), ...servers]) {
      // Last matching rule wins: the wildcard first, then the tools that only read.
      permission[`${server.name}_*`] = 'ask'
      for (const tool of server.readOnlyTools) permission[`${server.name}_${tool}`] = 'allow'
    }
  }
  return permission
}

/** The `OPENCODE_CONFIG_CONTENT` of a run. Exported for the tests. */
export function opencodeConfig(mode: PermissionMode, readDirs: string[] = [], browser?: ToolRules, servers: ToolRules[] = []): string {
  const permission = opencodePermission(mode, readDirs, browser, servers)
  const agentRules = { edit: permission.edit, bash: permission.bash }
  return JSON.stringify({ permission, agent: { build: { permission: agentRules }, plan: { permission: agentRules } } })
}

const askingServers = (servers: AgentMcpServer[]) => servers.flatMap(s => (s.transport === 'http' && s.asks ? [{ name: s.name, readOnlyTools: s.readOnlyTools ?? [] }] : []))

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

const str = (v: unknown) => (typeof v === 'string' ? v : '')

/**
 * A line diff of two texts as hunks with three lines of context. ACP hands over the old and the new
 * text of a file, not a patch. Long texts are compared by their changed middle only.
 */
export function lineDiff(oldText: string | null | undefined, newText: string | null | undefined): DiffLine[] {
  const split = (s: string) => { const l = s.replace(/\r\n/g, '\n').split('\n'); if (l.length && l[l.length - 1] === '') l.pop(); return l }
  const a = split(oldText ?? '')
  const b = split(newText ?? '')
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const ma = a.slice(head, a.length - tail)
  const mb = b.slice(head, b.length - tail)
  // Edit script of the middle: LCS table when it is small, else the whole middle replaced.
  type Op = { k: 'ctx' | 'add' | 'del'; t: string }
  const ops: Op[] = []
  if (ma.length * mb.length <= 4_000_000) {
    const w = mb.length + 1
    const table = new Uint32Array((ma.length + 1) * w)
    for (let i = ma.length - 1; i >= 0; i--) {
      for (let j = mb.length - 1; j >= 0; j--) {
        table[i * w + j] = ma[i] === mb[j] ? table[(i + 1) * w + j + 1]! + 1 : Math.max(table[(i + 1) * w + j]!, table[i * w + j + 1]!)
      }
    }
    let i = 0
    let j = 0
    while (i < ma.length && j < mb.length) {
      if (ma[i] === mb[j]) { ops.push({ k: 'ctx', t: ma[i]! }); i++; j++ }
      else if (table[(i + 1) * w + j]! >= table[i * w + j + 1]!) ops.push({ k: 'del', t: ma[i++]! })
      else ops.push({ k: 'add', t: mb[j++]! })
    }
    while (i < ma.length) ops.push({ k: 'del', t: ma[i++]! })
    while (j < mb.length) ops.push({ k: 'add', t: mb[j++]! })
  }
  else {
    for (const t of ma) ops.push({ k: 'del', t })
    for (const t of mb) ops.push({ k: 'add', t })
  }
  const all: Op[] = [
    ...a.slice(0, head).map(t => ({ k: 'ctx' as const, t })),
    ...ops,
    ...a.slice(a.length - tail).map(t => ({ k: 'ctx' as const, t })),
  ]
  const CONTEXT = 3
  const out: DiffLine[] = []
  let oldNo = 1
  let newNo = 1
  const starts: Array<{ oldNo: number; newNo: number }> = all.map((o) => {
    const at = { oldNo, newNo }
    if (o.k !== 'add') oldNo++
    if (o.k !== 'del') newNo++
    return at
  })
  const changed = all.map(o => o.k !== 'ctx')
  let i = 0
  while (i < all.length) {
    if (!changed[i]) { i++; continue }
    let from = i
    while (from > 0 && i - from < CONTEXT && !changed[from - 1]) from--
    let to = i
    let lastChange = i
    while (to < all.length && (changed[to] || to - lastChange <= CONTEXT)) { if (changed[to]) lastChange = to; to++ }
    to = Math.min(all.length, lastChange + 1 + CONTEXT)
    const slice = all.slice(from, to)
    const oldN = slice.filter(o => o.k !== 'add').length
    const newN = slice.filter(o => o.k !== 'del').length
    out.push({ kind: 'hunk', text: `@@ -${oldN ? starts[from]!.oldNo : starts[from]!.oldNo - 1},${oldN} +${newN ? starts[from]!.newNo : starts[from]!.newNo - 1},${newN} @@` })
    for (const o of slice) out.push({ kind: o.k, text: o.t })
    i = to
  }
  if (out.length > DIFF_LINE_CAP) {
    const more = out.length - DIFF_LINE_CAP
    out.length = DIFF_LINE_CAP
    out.push({ kind: 'hunk', text: `… ${more} more lines` })
  }
  return out
}

function diffSummary(diff: DiffLine[]): string {
  const adds = diff.filter(l => l.kind === 'add').length
  const dels = diff.filter(l => l.kind === 'del').length
  const parts: string[] = []
  if (adds || !dels) parts.push(`+${adds}`)
  if (dels) parts.push(`−${dels}`)
  return parts.join(' ')
}

/** The text of a tool call's content blocks (diffs left out). */
function contentText(content: Json): string {
  if (!Array.isArray(content)) return ''
  return content
    .map((c: Json) => (c?.type === 'content' && c.content?.type === 'text' ? str(c.content.text) : ''))
    .filter(Boolean)
    .join('\n')
}

/** The pictures in a tool call's content: an MCP server's screenshot, an image file OpenCode read. */
function contentImages(content: Json): ToolImage[] {
  if (!Array.isArray(content)) return []
  return content.flatMap((c: Json): ToolImage[] => {
    const img = c?.type === 'content' ? c.content : null
    return img?.type === 'image' && typeof img.data === 'string' && str(img.mimeType).startsWith('image/') ? [{ mime: img.mimeType, data: img.data }] : []
  })
}

/** The file diffs in a tool call's content (`{type:'diff', path, oldText, newText}`). */
function contentDiffs(content: Json): Array<{ path: string; oldText: string | null; newText: string }> {
  if (!Array.isArray(content)) return []
  return content
    .filter((c: Json) => c?.type === 'diff' && typeof c.path === 'string')
    .map((c: Json) => ({ path: c.path, oldText: typeof c.oldText === 'string' ? c.oldText : null, newText: str(c.newText) }))
}

/** What a tool row says it works on, from what the update carries. */
function toolTarget(kind: string, call: Json, cwd: string): string {
  const input: Json = call.rawInput ?? {}
  const loc = str(call.locations?.[0]?.path)
  const file = str(input.filePath) || str(input.path) || str(input.filepath) || loc
  switch (kind) {
    case 'execute': return str(input.command) || str(call.title)
    case 'read': case 'edit': case 'delete': case 'move': return file ? relPath(file, cwd) : str(call.title)
    case 'search': return str(input.pattern) || str(input.query) || str(call.title)
    case 'fetch': return str(input.url) || str(call.title)
    default: {
      const first = ['description', 'command', 'query', 'url', 'prompt', 'path'].map(k => str(input[k])).find(Boolean) ?? ''
      return first.length > 120 ? `${first.slice(0, 119)}…` : first
    }
  }
}

/**
 * What a permission request asks for, for the approval rules. Only what it names for certain: a command,
 * the files of an edit, a page's host. Deleting and moving, and anything else, is never left to a rule.
 */
function permissionAsk(kind: string, call: Json): ApprovalAsk {
  const input: Json = call.rawInput ?? {}
  switch (kind) {
    case 'execute': {
      const command = str(input.command)
      return command ? { kind: 'command', command, ...(str(input.workdir) ? { cwd: str(input.workdir) } : {}) } : { kind: 'other' }
    }
    case 'edit': {
      const paths = [...new Set([
        str(input.filePath) || str(input.filepath) || str(input.path),
        ...(Array.isArray(call.locations) ? call.locations.map((l: Json) => str(l?.path)) : []),
      ].filter(Boolean))]
      // A patch may add, change or delete several files: only a plain edit or write of known files.
      if (!paths.length || 'patch' in input || 'patchText' in input) return { kind: 'other' }
      const create = 'content' in input && !('oldString' in input) && !('edits' in input)
      return { kind: 'write', files: paths.map(path => ({ path, create })) }
    }
    case 'read': {
      const path = str(input.filePath) || str(input.path) || str(call.locations?.[0]?.path)
      return { kind: 'read', paths: path ? [path] : [] }
    }
    case 'fetch': {
      const url = str(input.url)
      let host = ''
      try { host = url ? new URL(url).hostname : '' } catch { /* not a URL */ }
      return host ? { kind: 'fetch', host, url } : { kind: 'other' }
    }
    default:
      return { kind: 'other' }
  }
}

function toolKind(kind: string, call: Json): ToolKind {
  switch (kind) {
    case 'read': return 'read'
    case 'edit': {
      const input: Json = call.rawInput ?? {}
      // A write has the whole content and nothing to replace.
      return 'content' in input && !('oldString' in input) && !('edits' in input) && !('patch' in input) ? 'write' : 'edit'
    }
    case 'delete': case 'move': return 'edit'
    case 'search': return 'search'
    case 'execute': return 'bash'
    case 'fetch': return 'web'
    default: return 'other'
  }
}

/** A message from OpenCode (JSON-RPC error, stop reason) → one sentence a person can act on. */
function describeError(error: Json, model: string): string {
  const raw = str(typeof error === 'string' ? error : error?.message).trim()
  const message = raw.replace(/^Invalid params:\s*/i, '')
  const short = message.length > 300 ? `${message.slice(0, 300)}…` : message
  const modelName = model === 'default' ? 'The configured model' : `The model "${model}"`
  if (/model not found|unknown model|not (a )?valid model/i.test(message)) return `${modelName} is not available in OpenCode. Pick another model. (${short})`
  if (/api key|credential|unauthori[sz]ed|not (logged|signed) in|auth(entication)? (required|failed)|\b401\b|\b403\b/i.test(message)) return SIGN_IN_HINT
  if (/rate limit|\b429\b|quota|usage limit/i.test(message)) return `OpenCode's provider is rate limiting or out of quota. ${short}`
  if (/context (length|window)|too many tokens|maximum context/i.test(message)) return 'The conversation no longer fits the model\'s context window. Start a new thread.'
  if (/session.{0,30}not found|resource not found/i.test(message)) return 'OpenCode no longer has this conversation (its session was deleted). Start a new thread.'
  return short ? `OpenCode error: ${short}` : 'OpenCode failed without saying why. Try again.'
}

/** A stderr line worth quoting if the process dies: no colour codes, no stack frames. */
function cleanStderr(line: string): string {
  const plain = line.replace(/\u001B\[[0-9;]*[A-Za-z]/g, '').trim()
  if (!plain || /^(at |\d+ \||\^|\{|\}|\])/.test(plain) || /^\s/.test(line) || plain.length > 400) return ''
  return plain
}

/* ---------- the adapter ---------- */

interface OpenApproval { rpcId: string | number; options: Json[] }
interface Tool { id: string; kind: string; started: boolean; target: string; description?: string; diffSeen: string; call: Json; scope?: string }

/** A sub-agent call in the parent session (`subagent`/`task`), matched to the child session it starts. */
interface SubagentCall {
  toolId: string
  parentScope?: string
  title: string
  agentType?: string
  prompt?: string
  sessionId?: string
  boundChildId?: string
}

/** A child session OpenCode streams through `opencode/session/child_update`. */
interface ChildSession {
  id: string
  parentId: string
  depth: number
  title: string
  scopeId?: string
  parentScope?: string
  status: 'created' | 'running' | 'completed' | 'interrupted' | 'failed'
  error?: string
  announced: boolean
  taskStarted: boolean
  taskEnded: boolean
  ended: boolean
  taskSeq: number
  taskId?: string
  pending: Json[]
}

/** A command OpenCode moved to the background (`shell` with `background: true`). */
interface CommandTask { id: string; toolId: string; title: string; ended: boolean }

/**
 * How long the run waits after its last event once only background work (or a resumed reply) is
 * left. OpenCode sends no terminal event for a reply it wakes itself for, and takes a moment to
 * start one (a finished child wakes the parent, then the model answers); this matches Claude Code's
 * wake grace.
 */
const SETTLE_MS = 5000

function run(options: AgentRunOptions): AgentRun {
  const { cwd, model } = options
  const mode: PermissionMode = options.mode in { plan: 1, ask: 1, edits: 1, auto: 1 } ? options.mode : 'ask'
  const mcp = opencodeMcp(options.mcpServers ?? [], options.browserMcp)

  let transport: AgentTransport | null = null
  let ended = false
  let exited = false
  let stopRequested = false
  let sessionId: string | null = null
  /** The session's config options as the last answer listed them (model, and effort where the model has one). */
  let sessionOptions: Json[] = []
  let promptSent = false
  let replaying = false
  let lastStderr = ''
  let refused = false
  let stopTimer: ReturnType<typeof setTimeout> | null = null
  let settleTimer: ReturnType<typeof setTimeout> | null = null
  /** The foreground `session/prompt` has answered. Background work may keep the run open after it. */
  let promptDone = false
  /** Waiting on background work (or a turn it woke): `resume` starts the next reply when it wakes OpenCode. */
  let idle = false
  let finishedWhileIdle: string[] = []
  let lastTaskEndedAt = 0
  let childEndedWhileIdle = false
  let requestStartedAt = 0

  let nextRpcId = 1
  const waiting = new Map<number, { resolve(result: Json): void; reject(error: Json): void; timer: ReturnType<typeof setTimeout> }>()
  const approvals = new Map<string, OpenApproval>()
  const tools = new Map<string, Tool>()
  const subagentCalls = new Map<string, SubagentCall>()
  const childSessions = new Map<string, ChildSession>()
  const subagentByScope = new Map<string, ChildSession>()
  const commandTasks = new Map<string, CommandTask>()
  const childByTask = new Map<string, ChildSession>()

  const openTools = new Set<string>()
  const thinking = new Map<string, number>()
  const started = new Set<string>()
  let segment = 0
  let planCount = 0
  let lastContext: { used: number; max: number } | null = null

  const scoped = (scope: string | undefined) => (scope ? { agent: scope } : {})
  const runningTasks = () =>
    [...childSessions.values()].filter(c => c.taskStarted && !c.taskEnded).length
    + [...commandTasks.values()].filter(t => !t.ended).length

  const emit = (event: AgentEvent) => { if (!ended) options.emit(event) }

  /* ----- wire ----- */

  const send = (message: Json) => {
    if (!transport || exited) return
    transport.write(JSON.stringify({ jsonrpc: '2.0', ...message })).catch(() => {})
  }

  const request = (method: string, params: Json, timeoutMs: number): Promise<Json> =>
    new Promise((resolve, reject) => {
      const id = nextRpcId++
      const timer = setTimeout(() => {
        waiting.delete(id)
        reject({ message: `OpenCode did not answer ${method} within ${Math.round(timeoutMs / 1000)} s.` })
      }, timeoutMs)
      // A request that waits for a whole turn must not keep a process (or a test run) alive by itself.
      ;(timer as { unref?: () => void }).unref?.()
      waiting.set(id, { resolve, reject, timer })
      send({ id, method, params })
    })

  const shutdown = () => {
    for (const w of waiting.values()) { clearTimeout(w.timer); w.reject({ message: 'OpenCode closed.' }) }
    waiting.clear()
    if (stopTimer) clearTimeout(stopTimer)
    if (settleTimer) clearTimeout(settleTimer)
    const t = transport
    if (!t || exited) return
    t.closeStdin().catch(() => {})
    setTimeout(() => { if (!exited) t.kill().catch(() => {}) }, 2000)
  }

  const endThinking = (id: string, scope?: string) => {
    const startedAt = thinking.get(id)
    if (startedAt === undefined) return
    thinking.delete(id)
    emit({ type: 'thinking-end', id, seconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)), ...scoped(scope) })
  }

  /** End the run soon once no background work is left; a new root event or task pushes it back. */
  const scheduleSettle = () => {
    if (settleTimer) clearTimeout(settleTimer)
    settleTimer = setTimeout(() => {
      settleTimer = null
      if (ended || !promptDone) return
      if (runningTasks()) {
        // The resumed reply is over, but another task is still running: wait for its wake.
        if (!idle) {
          idle = true
          emit({ type: 'answered' })
        }
        return
      }
      finish('done')
    }, SETTLE_MS)
  }

  /** OpenCode started working in the root session again after its answer: it picked up background work. */
  function onRootActivity() {
    if (idle) {
      // A shell command has no completion update of its own: the turn it wakes is where it ended.
      if (!childEndedWhileIdle) {
        const shell = [...commandTasks.values()].find(t => !t.ended)
        if (shell) endCommandTask(shell, 'done')
      }
      childEndedWhileIdle = false
      const reason = finishedWhileIdle.join('\n') || 'A background task finished.'
      finishedWhileIdle = []
      idle = false
      emit({ type: 'resume', reason })
    }
    if (promptDone) scheduleSettle()
  }

  const finish = (status: 'done' | 'error' | 'stopped', error?: string) => {
    if (ended) return
    for (const [id, a] of approvals) {
      send({ id: a.rpcId, result: { outcome: { outcome: 'cancelled' } } })
      emit({ type: 'approval-cancelled', id })
    }
    approvals.clear()
    const how = status === 'error' ? 'error' : 'stopped'
    for (const child of childSessions.values()) {
      if (!child.taskStarted || child.taskEnded) continue
      child.status = how === 'error' ? 'failed' : 'interrupted'
      syncChildTask(child)
    }
    for (const task of commandTasks.values()) if (!task.ended) endCommandTask(task, how)
    for (const id of [...thinking.keys()]) endThinking(id)
    for (const id of openTools) {
      const tool = tools.get(id)
      emit({ type: 'tool-end', id, status: 'error', summary: status === 'error' ? 'did not finish' : 'stopped', ...scoped(tool?.scope) })
    }
    openTools.clear()
    emit(status === 'error' ? { type: 'turn-end', status, error: error ?? 'OpenCode failed.' } : { type: 'turn-end', status })
    ended = true
    shutdown()
  }

  const fail = (error: Json) => finish(stopRequested ? 'stopped' : 'error', describeError(error, model))

  /* ----- tools ----- */

  const isSubagentTool = (tool: Tool): boolean => {
    const name = str(tool.call.name).toLowerCase()
    if (name === 'subagent' || name === 'task') return true
    const input = tool.call.rawInput
    if (!input || typeof input !== 'object') return false
    return !!(str(input.agent) || str(input.subagent_type)) && !!(str(input.prompt) || str(input.message))
  }

  const ensureStarted = (tool: Tool) => {
    if (tool.started) return
    tool.started = true
    openTools.add(tool.id)
    segment++
    const kind = toolKind(tool.kind, tool.call)
    const subagent = isSubagentTool(tool)
    const label = subagent ? 'Delegated' : kind === 'other' ? (str(tool.call.name) || str(tool.call.title) || undefined) : undefined
    tool.description = commandDescription(tool.kind, tool.call)
    emit({ type: 'tool-start', id: tool.id, tool: kind, target: tool.target, ...(label ? { label } : {}), ...(tool.description ? { description: tool.description } : {}), ...scoped(tool.scope) })
  }

  /** A command's own words for what it does (OpenCode's bash tool takes a `description`). */
  const commandDescription = (kind: string, call: Json) =>
    kind === 'execute' ? str(call.rawInput?.description).trim().replace(/\s+/g, ' ') || undefined : undefined

  /** Whether a call has said enough to be shown: where it works, or that it is running. */
  const informative = (call: Json, kind: string) =>
    kind === 'execute'
      ? !!str(call.rawInput?.command) || call.status !== 'pending'
      : (call.locations?.length ?? 0) > 0 || Object.keys(call.rawInput ?? {}).length > 0 || call.status !== 'pending'

  const applyDiffs = (tool: Tool, content: Json) => {
    const diffs = contentDiffs(content)
    if (!diffs.length) return
    const d = diffs[0]!
    const key = `${d.path}\u0000${d.oldText?.length ?? -1}\u0000${d.newText.length}`
    if (key === tool.diffSeen) return
    tool.diffSeen = key
    const lines = lineDiff(d.oldText, d.newText)
    ensureStarted(tool)
    emit({ type: 'tool-update', id: tool.id, summary: diffSummary(lines), diff: lines, ...scoped(tool.scope) })
  }

  /* ----- background tasks and sub-agents ----- */

  function trackSubagentCall(tool: Tool) {
    if (!isSubagentTool(tool)) return
    const input = tool.call.rawInput ?? {}
    if (!Object.keys(input).length) return
    const agentType = str(input.agent) || str(input.subagent_type) || undefined
    const prompt = str(input.prompt) || str(input.message) || undefined
    const rawTitle = str(input.description) || str(tool.call.title) || agentType || 'Sub-agent'
    const title = rawTitle.length > 120 ? `${rawTitle.slice(0, 119)}…` : rawTitle
    const sessionId = str(input.sessionID) || str(input.task_id) || undefined
    const existing = subagentCalls.get(tool.id)
    if (existing) {
      existing.title = title
      if (agentType) existing.agentType = agentType
      if (prompt) existing.prompt = prompt
      if (sessionId) existing.sessionId = sessionId
    } else {
      subagentCalls.set(tool.id, { toolId: tool.id, parentScope: tool.scope, title, agentType, prompt, sessionId })
    }
    // A follow-up call names the child session it continues; bind it only if it is still unbound.
    if (sessionId) {
      const child = childSessions.get(sessionId)
      if (child && !child.scopeId) {
        const call = subagentCalls.get(tool.id)!
        bindChildToCall(child, call, tool.scope)
      }
    }
    for (const child of childSessions.values()) if (!child.scopeId) tryBindChild(child)
  }

  function newChild(id: string, parentId: string, title: string, depth: number): ChildSession {
    const child: ChildSession = {
      id, parentId, depth, title: title || 'Sub-agent', status: 'created',
      announced: false, taskStarted: false, taskEnded: false, ended: false, taskSeq: 0, pending: [],
    }
    childSessions.set(id, child)
    return child
  }

  function bindChildToCall(child: ChildSession, call: SubagentCall, parentScope?: string) {
    if (child.scopeId) return
    call.boundChildId = child.id
    child.scopeId = call.toolId
    child.parentScope = parentScope
    if (!child.title) child.title = call.title
    if (!child.announced) {
      child.announced = true
      subagentByScope.set(call.toolId, child)
      emit({
        type: 'subagent-start',
        id: call.toolId,
        ...(parentScope ? { parent: parentScope } : {}),
        title: child.title || call.title || 'Sub-agent',
        ...(call.agentType ? { agentType: call.agentType } : {}),
        ...(call.prompt ? { prompt: call.prompt } : {}),
        background: true,
      })
    }
    const pending = child.pending
    child.pending = []
    for (const u of pending) processChildUpdate(child, u)
    for (const other of childSessions.values()) {
      if (!other.scopeId && other.parentId === child.id && tryBindChild(other) && other.scopeId) syncChildTask(other)
    }
    syncChildTask(child)
  }

  function bindChildFallback(child: ChildSession, parentScope?: string) {
    if (child.scopeId) return
    child.scopeId = child.id
    child.parentScope = parentScope
    if (!child.announced) {
      child.announced = true
      subagentByScope.set(child.id, child)
      emit({ type: 'subagent-start', id: child.id, ...(parentScope ? { parent: parentScope } : {}), title: child.title || 'Sub-agent', background: true })
    }
    const pending = child.pending
    child.pending = []
    for (const u of pending) processChildUpdate(child, u)
    for (const other of childSessions.values()) {
      if (!other.scopeId && other.parentId === child.id && tryBindChild(other) && other.scopeId) syncChildTask(other)
    }
    syncChildTask(child)
  }

  function tryBindChild(child: ChildSession): boolean {
    if (child.scopeId) return false
    let parentScope: string | undefined
    if (child.parentId && child.parentId !== sessionId) {
      const parent = childSessions.get(child.parentId)
      if (!parent?.scopeId) return false
      parentScope = parent.scopeId
    }
    const candidates = [...subagentCalls.values()]
      .filter(c => !c.boundChildId && !c.sessionId && (c.parentScope ?? undefined) === (parentScope ?? undefined))
    const norm = (s: string) => s.trim().toLowerCase()
    const call = candidates.find(c => norm(c.title) === norm(child.title)) ?? candidates[0]
    if (call) {
      bindChildToCall(child, call, parentScope)
      return true
    }
    if (child.status !== 'created') {
      bindChildFallback(child, parentScope)
      return true
    }
    return false
  }

  function processChildUpdate(child: ChildSession, u: Json) {
    if (child.scopeId) onUpdate(u, child.scopeId, true)
  }

  function syncChildTask(child: ChildSession) {
    if (!child.scopeId) return
    if (child.status === 'running') {
      if (child.taskEnded) { child.taskStarted = false; child.taskEnded = false; child.ended = false }
      if (!child.taskStarted) {
        child.taskSeq++
        child.taskId = child.taskSeq === 1 ? child.id : `${child.id}:${child.taskSeq}`
        child.taskStarted = true
        child.taskEnded = false
        childByTask.set(child.taskId, child)
        emit({ type: 'task-start', id: child.taskId, kind: 'agent', title: child.title || 'Sub-agent', toolId: child.scopeId })
      }
      return
    }
    if (child.status !== 'completed' && child.status !== 'interrupted' && child.status !== 'failed') return
    if (child.taskEnded) return
    const outcome: 'done' | 'error' | 'stopped' = child.status === 'completed' ? 'done' : child.status === 'failed' ? 'error' : 'stopped'
    child.taskEnded = true
    child.ended = true
    if (child.taskStarted && child.taskId) {
      child.taskStarted = false
      emit({ type: 'task-end', id: child.taskId, status: outcome, ...(outcome === 'error' && child.error ? { summary: child.error } : {}) })
      lastTaskEndedAt = Date.now()
      if (idle) {
        childEndedWhileIdle = true
        const how = outcome === 'done' ? 'finished' : outcome === 'error' ? 'failed' : 'was stopped'
        finishedWhileIdle.push(`Sub-agent ${how}: ${child.title}`)
      }
    }
    if (child.announced) emit({ type: 'subagent-end', id: child.scopeId, status: outcome })
    if (promptDone && !runningTasks()) scheduleSettle()
  }

  function startCommandTask(shellId: string, tool: Tool) {
    if (commandTasks.has(shellId)) return
    const title = tool.description || tool.target || 'Background command'
    const task: CommandTask = { id: shellId, toolId: tool.id, title, ended: false }
    commandTasks.set(shellId, task)
    emit({ type: 'task-start', id: shellId, kind: 'command', title, toolId: tool.id })
  }

  function endCommandTask(task: CommandTask, status: 'done' | 'error' | 'stopped', summary?: string) {
    if (task.ended) return
    task.ended = true
    emit({ type: 'task-end', id: task.id, status, ...(summary ? { summary } : {}) })
    lastTaskEndedAt = Date.now()
    if (idle) {
      const how = status === 'done' ? 'finished' : status === 'error' ? 'failed' : 'was stopped'
      finishedWhileIdle.push(`Background command ${how}: ${task.title}`)
    }
    if (promptDone && !runningTasks()) scheduleSettle()
  }

  function linkChildFromTool(tool: Tool, text: string) {
    if (!isSubagentTool(tool)) return
    const meta = tool.call.rawOutput?.metadata
    const rawId = str(meta?.sessionID) || str(meta?.sessionId) || str(meta?.task_id)
    const fromText = /sessionID\s*[:=]\s*(ses_[A-Za-z0-9]+)/i.exec(text)?.[1] ?? ''
    const id = rawId || fromText
    if (!id) return
    const call = subagentCalls.get(tool.id)
    let child = childSessions.get(id)
    if (!child) child = newChild(id, sessionId ?? '', call?.title || tool.target || 'Sub-agent', tool.scope ? 2 : 1)
    if (call && !call.boundChildId && !child.scopeId) bindChildToCall(child, call, tool.scope)
    if (child.status !== 'created') syncChildTask(child)
  }

  function onChildUpdate(p: Json) {
    if (ended || !p) return
    const id = str(p.childSessionId)
    if (!id) return
    const root = str(p.rootSessionId)
    if (root && sessionId && root !== sessionId) return
    const parentId = str(p.parentSessionId)
    const title = str(p.title)
    let child = childSessions.get(id)
    if (!child) child = newChild(id, parentId, title || 'Sub-agent', Number(p.depth) || 1)
    if (title) child.title = title
    if (p.type === 'status') {
      const status = str(p.status)
      if (status !== 'created' && status !== 'running' && status !== 'completed' && status !== 'interrupted' && status !== 'failed') return
      child.status = status
      if (p.error !== undefined) child.error = typeof p.error === 'string' ? p.error : str(p.error?.message) || str(p.error?.type) || undefined
      if (!child.scopeId) tryBindChild(child)
      if (child.scopeId) syncChildTask(child)
      return
    }
    if (p.type === 'update') {
      const u = p.update
      if (!u) return
      if (child.scopeId) processChildUpdate(child, u)
      else {
        child.pending.push(u)
        if (child.pending.length > 1000) child.pending.shift()
        if (tryBindChild(child)) syncChildTask(child)
      }
    }
  }

  const onToolCall = (u: Json, scope?: string) => {
    const id = str(u.toolCallId)
    if (!id) return
    let tool = tools.get(id)
    if (!tool) {
      tool = { id, kind: str(u.kind) || 'other', started: false, target: '', diffSeen: '', call: {}, ...(scope ? { scope } : {}) }
      tools.set(id, tool)
    }
    // Updates carry only what changed: merge onto what is known.
    const call = tool.call
    for (const k of ['name', 'title', 'kind', 'status', 'locations', 'rawInput', 'rawOutput']) if (u[k] !== undefined) call[k] = u[k]
    if (u.kind) tool.kind = str(u.kind)
    trackSubagentCall(tool)
    const target = toolTarget(tool.kind, call, cwd)
    if (!tool.started && informative(call, tool.kind)) {
      tool.target = target
      ensureStarted(tool)
    }
    else if (tool.started && target && target !== tool.target) {
      tool.target = target
      emit({ type: 'tool-update', id, target, ...scoped(tool.scope) })
    }
    const description = tool.started ? commandDescription(tool.kind, call) : undefined
    if (description && description !== tool.description) {
      tool.description = description
      emit({ type: 'tool-update', id, description, ...scoped(tool.scope) })
    }
    applyDiffs(tool, u.content)
    if (u.status === 'completed' || u.status === 'failed') {
      ensureStarted(tool)
      if (!openTools.has(id)) return
      openTools.delete(id)
      const text = contentText(u.content)
      const images = contentImages(u.content)
      const output = capTail(text || str(call.rawOutput?.output))
      const failed = u.status === 'failed'
      const meta = call.rawOutput?.metadata
      if (meta?.status === 'running' && typeof meta.shellID === 'string' && tool.kind === 'execute') startCommandTask(meta.shellID, tool)
      if (isSubagentTool(tool)) linkChildFromTool(tool, text)
      const background = meta?.status === 'running' && (tool.kind === 'execute' || isSubagentTool(tool))
      const summary = failed && output ? output.split('\n')[0]!.slice(0, 160) : background ? 'in background' : undefined
      emit({ type: 'tool-end', id, status: failed ? 'error' : 'ok',
        ...(tool.kind === 'execute' && !background && Number.isSafeInteger(meta?.exit) ? { exitCode: meta.exit, final: true as const } : {}),
        ...(output ? { output } : {}), ...(summary ? { summary } : {}), ...(images.length ? { images } : {}), ...scoped(tool.scope) })
    }
    else if (u.status === 'in_progress' && tool.started) {
      const live = contentText(u.content)
      if (live) emit({ type: 'tool-update', id, output: capTail(live), ...scoped(tool.scope) })
    }
  }

  const onPlan = (entries: Json[], scope?: string) => {
    const list = entries.filter(e => e && typeof e.content === 'string')
    if (!list.length) return
    const current = list.find(e => e.status === 'in_progress') ?? list.find(e => e.status === 'pending')
    const done = list.filter(e => e.status === 'completed').length
    const id = `plan-${++planCount}`
    segment++
    emit({ type: 'tool-start', id, tool: 'other', target: current?.content ?? `${list.length} steps`, label: 'Updated plan', ...scoped(scope) })
    emit({ type: 'tool-end', id, status: 'ok', summary: `${done}/${list.length}`, output: list.map(e => `${e.status === 'completed' ? '[x]' : '[ ]'} ${e.content}`).join('\n'), ...scoped(scope) })
  }

  /* ----- session updates ----- */

  const isRootActivity = (u: Json) => {
    switch (u.sessionUpdate) {
      case 'agent_message_chunk':
      case 'agent_thought_chunk':
      case 'tool_call':
      case 'tool_call_update':
      case 'plan':
        return true
      default:
        return false
    }
  }

  const onUpdate = (u: Json, scope?: string, child = false) => {
    if (replaying || !u) return
    if (!scope && promptDone && isRootActivity(u)) onRootActivity()
    const tag = scope ? `${scope}:` : ''
    switch (u.sessionUpdate) {
      case 'agent_message_chunk': {
        const text = str(u.content?.text)
        if (!text) return
        for (const id of [...thinking.keys()]) endThinking(id, scope)
        const id = `${tag}${str(u.messageId) || 'msg'}:${segment}`
        started.add(id)
        emit({ type: 'text-delta', id, text, ...scoped(scope) })
        return
      }
      case 'agent_thought_chunk': {
        const text = str(u.content?.text)
        if (!text) return
        const id = `${tag}${str(u.messageId) || 'thought'}:${segment}`
        if (!thinking.has(id)) thinking.set(id, Date.now())
        emit({ type: 'thinking-delta', id, text, ...scoped(scope) })
        return
      }
      case 'tool_call':
      case 'tool_call_update':
        for (const id of [...thinking.keys()]) endThinking(id, scope)
        onToolCall(u, scope)
        return
      case 'plan':
        onPlan(Array.isArray(u.entries) ? u.entries : [], scope)
        return
      case 'usage_update': {
        if (child || scope) return
        const used = Number(u.used)
        const max = Number(u.size)
        if (Number.isFinite(used) && used >= 0) {
          lastContext = { used: Math.round(used), max: Number.isFinite(max) && max > 0 ? Math.round(max) : 0 }
          emit({ type: 'context', usage: { ...lastContext, at: Date.now() } })
        }
        return
      }
      default:
        // available_commands_update, session_info_update, current_mode_update, config_option_update, user_message_chunk: nothing to show.
    }
  }

  /* ----- requests from OpenCode ----- */

  const onPermission = (rpcId: string | number, params: Json) => {
    const call: Json = params?.toolCall ?? {}
    const options: Json[] = Array.isArray(params?.options) ? params.options : []
    const toolId = str(call.toolCallId)
    const tool = tools.get(toolId)
    // An ACP permission can carry only the diff while the original call has the write or patch input.
    const input = { ...tool?.call.rawInput, ...call.rawInput }
    const request = { ...call, rawInput: input, locations: call.locations?.length ? call.locations : tool?.call.locations }
    if (tool) {
      for (const k of ['name', 'title', 'kind', 'locations', 'rawInput']) if (call[k] !== undefined && !(k === 'locations' && !call[k].length)) tool.call[k] = call[k]
      applyDiffs(tool, call.content)
    }
    const kind = str(call.kind) || tool?.kind || 'other'
    const title = kind === 'execute' ? 'Run command' : kind === 'edit' || kind === 'delete' || kind === 'move' ? 'Change files' : kind === 'read' ? 'Read outside the project' : kind === 'fetch' ? 'Fetch from the web' : 'Permission needed'
    const target = toolTarget(kind, request, cwd)
    const command = target || str(call.title)
    const reason = kind === 'other' && str(call.title) && str(call.title) !== command ? str(call.title) : ''
    const id = `perm-${rpcId}`
    approvals.set(id, { rpcId, options })
    const ask = permissionAsk(kind, request)
    emit({ type: 'approval', id, title, command, reason, ask, ...(tool?.started ? { toolId } : {}) })
  }

  const onRequest = (m: Json) => {
    if (m.method === 'session/request_permission') return onPermission(m.id, m.params)
    // Mango offers no fs or terminal methods (v1 asks for fs/write_text_file anyway and copes with this answer).
    send({ id: m.id, error: { code: -32601, message: `Method not found: ${m.method}` } })
  }

  const respondApproval = (id: string, allow: boolean) => {
    const a = approvals.get(id)
    if (!a) return
    approvals.delete(id)
    // Once, never "always": that would write a rule into the user's own OpenCode config.
    const option = a.options.find(o => o?.kind === (allow ? 'allow_once' : 'reject_once'))
    if (!allow) refused = true
    send({ id: a.rpcId, result: { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } } })
  }

  /* ----- the turn ----- */

  const promptBlocks = (): Json[] => {
    const blocks: Json[] = []
    // OpenCode has no per-run system prompt: what plugins append goes first in the message.
    if (options.appendSystemPrompt?.trim()) blocks.push({ type: 'text', text: options.appendSystemPrompt.trim() })
    if (options.prompt.trim() || !options.images?.length) blocks.push({ type: 'text', text: options.prompt })
    return blocks
  }

  const start = async () => {
    const init = await request('initialize', {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        subagents: {},
        _meta: { 'opencode/child-session-updates': true },
      },
      clientInfo: { name: 'mango', title: 'Mango', version: '0.1.0' },
    }, 30_000)
    const caps: Json = init?.agentCapabilities ?? {}
    const params = { cwd, mcpServers: mcp }
    if (options.sessionId) {
      sessionId = options.sessionId
      const method = caps.sessionCapabilities?.resume ? 'session/resume' : caps.loadSession ? 'session/load' : null
      if (!method) throw { message: 'This OpenCode cannot resume a conversation. Update OpenCode.' }
      // session/load replays the history as updates before it answers: those are not new.
      replaying = method === 'session/load'
      try { sessionOptions = (await request(method, { sessionId, ...params }, 60_000))?.configOptions ?? [] }
      // v1 answers an unknown session with "Internal error: OpenCode service failure", v2 with "not found".
      catch (e: any) { throw { message: `session not found (${str(e?.message)})` } }
      finally { replaying = false }
    }
    else {
      const res = await request('session/new', params, 60_000)
      sessionId = str(res?.sessionId)
      sessionOptions = res?.configOptions ?? []
      if (!sessionId) throw { message: 'OpenCode did not start a session.' }
    }
    emit({ type: 'session', sessionId })
    if (stopRequested) return finish('stopped')

    // The mode is set on every turn, so leaving plan mode takes effect too.
    await request('session/set_mode', { sessionId, modeId: mode === 'plan' ? 'plan' : 'build' }, 15_000)
    if (model !== 'default') {
      const res = await request('session/set_config_option', { sessionId, configId: 'model', value: model }, 15_000)
      sessionOptions = res?.configOptions ?? sessionOptions
      const current = sessionOptions.find((o: Json) => o?.id === 'model')?.currentValue
      if (current !== undefined && current !== model) throw { message: `model not found: ${model}` }
    }
    // The levels are the model's, and a resumed session keeps the last one set: no level in the chat
    // means the model's own again, which is what OpenCode calls `default`. A new session starts there
    // by itself, so it is only asked when the chat has a level.
    const effort = effortOption(sessionOptions)
    if (effort) {
      const levels = (effort.options ?? []).map((o: Json) => str(o?.value)).filter(Boolean)
      const chosen = options.effort && levels.includes(options.effort) ? options.effort : null
      const wanted = chosen ?? (options.sessionId ? 'default' : null)
      if (wanted && levels.includes(wanted) && effort.currentValue !== wanted) {
        try { await request('session/set_config_option', { sessionId, configId: str(effort.id) || 'effort', value: wanted }, 15_000) }
        // Putting the model's own level back is never worth ending a turn over; a level the chat asked
        // for and this OpenCode would not take is.
        catch (e: any) { if (chosen) throw { message: `OpenCode did not take the effort level "${chosen}": ${str(e?.message)}` } }
      }
    }
    if (stopRequested) return finish('stopped')

    const blocks = promptBlocks()
    if (options.images?.length) {
      if (caps.promptCapabilities?.image === false) blocks.push({ type: 'text', text: options.images.map(i => `(image not sent: ${i.name})`).join('\n') })
      else for (const img of options.images) blocks.push({ type: 'image', data: img.data, mimeType: img.mime })
    }
    promptSent = true
    requestStartedAt = Date.now()
    const result = await request('session/prompt', { sessionId, prompt: blocks }, 24 * 3600_000)
    const u = result?.usage
    if (u && Number.isFinite(Number(u.inputTokens))) {
      emit({
        type: 'usage',
        usage: { input: Number(u.inputTokens) + (Number(u.cachedReadTokens) || 0) + (Number(u.cachedWriteTokens) || 0), output: (Number(u.outputTokens) || 0) + (Number(u.thoughtTokens) || 0) },
      })
    }
    // A turn the user stopped is stopped, whatever OpenCode called it (v1 answers a cancel with end_turn when idle).
    if (stopRequested) return finish('stopped')
    switch (result?.stopReason) {
      case 'cancelled': return finish('stopped')
      case 'refusal': return finish('error', 'The model refused to continue. Rephrase the request or pick another model.')
      case 'max_tokens': return finish('error', 'The model ran out of output tokens for this reply. Ask it to continue.')
      case 'max_turn_requests': return finish('error', 'OpenCode stopped after too many model requests in one turn. Ask it to continue.')
      default:
        promptDone = true
        if (runningTasks()) {
          idle = true
          emit({ type: 'answered' })
        }
        else if (lastTaskEndedAt >= requestStartedAt) {
          // A task finished as this answer was being written: OpenCode may pick it up next.
          idle = true
          finishedWhileIdle = []
          scheduleSettle()
        }
        else return finish('done')
    }
  }

  const onLine = (line: string) => {
    let m: Json
    try { m = JSON.parse(line) } catch { return }
    if (!m || typeof m !== 'object') return
    if (m.method && m.id !== undefined) return onRequest(m)
    if (m.method) {
      if (m.method === 'opencode/session/child_update') onChildUpdate(m.params)
      else if (m.method === 'session/update') onUpdate(m.params?.update)
      return
    }
    if (typeof m.id === 'number' && waiting.has(m.id)) {
      const w = waiting.get(m.id)!
      waiting.delete(m.id)
      clearTimeout(w.timer)
      if (m.error) w.reject(m.error)
      else w.resolve(m.result)
    }
  }

  options.spawn(['acp'], {
    onLine,
    onStderr(line) { const c = cleanStderr(line); if (c) lastStderr = c },
    onExit(code) {
      exited = true
      if (ended) return
      for (const w of waiting.values()) clearTimeout(w.timer)
      waiting.clear()
      if (stopRequested) return finish('stopped')
      if (promptDone && code === 0) return finish('done')
      finish('error', lastStderr ? `OpenCode stopped: ${lastStderr}` : `OpenCode exited unexpectedly${code === null ? '' : ` (code ${code})`}.`)
    },
  }, { OPENCODE_CONFIG_CONTENT: opencodeConfig(mode, options.readDirs ?? [], options.browserMcp, askingServers(options.mcpServers ?? [])) })
    .then((t) => {
      transport = t
      if (stopRequested || ended) { t.kill().catch(() => {}); finish('stopped'); return }
      start().catch(fail)
    })
    .catch(err => finish('error', `Could not start OpenCode: ${err instanceof Error ? err.message : String(err)}`))

  return {
    respondApproval,
    interrupt() {
      if (ended) return
      stopRequested = true
      // Settle what is asked, then ask OpenCode to stop; the prompt then answers `cancelled`.
      for (const [id, a] of approvals) {
        send({ id: a.rpcId, result: { outcome: { outcome: 'cancelled' } } })
        emit({ type: 'approval-cancelled', id })
      }
      approvals.clear()
      if (sessionId && promptSent) send({ method: 'session/cancel', params: { sessionId } })
      if (promptDone) return finish('stopped')
      // A process that does not end the turn by itself is stopped.
      if (!stopTimer) stopTimer = setTimeout(() => { if (!ended) { finish('stopped'); transport?.kill().catch(() => {}) } }, 5000)
      // Not asked yet: the turn ends as soon as the session is known.
      if (!promptSent && !transport) finish('stopped')
    },
    wrapUp() {
      // Only while the answer is in and the run merely waits on background work. Ending the process (which
      // `finish` does) ends what is left of it: OpenCode has no stop per task.
      if (ended || stopRequested || !promptDone || !idle) return
      finish('done')
    },
    stopTask(id) {
      if (ended) return
      const child = childByTask.get(id) ?? subagentByScope.get(id)
      if (child) {
        send({ method: 'session/cancel', params: { sessionId: sessionId ?? child.id } })
        if (child.status !== 'completed' && child.status !== 'interrupted' && child.status !== 'failed') {
          child.status = 'interrupted'
          syncChildTask(child)
        }
        return
      }
      const shell = commandTasks.get(id)
      if (shell) {
        send({ method: 'session/cancel', params: { sessionId: sessionId ?? '' } })
        endCommandTask(shell, 'stopped')
      }
    },
    async taskOutput(id) {
      const tool = [...commandTasks.values()].find(t => t.id === id)?.toolId
      if (!tool) return null
      const call = tools.get(tool)?.call
      return str(call?.rawOutput?.output) || null
    },
  }
}

/* ---------- models, commands ---------- */

/** One short-lived `opencode acp` for a request that costs nothing: `work` gets a request function. */
function askAcp<T>(spawn: SpawnFn, what: string, work: (request: (method: string, params: Json) => Promise<Json>, updates: { commands: Promise<AgentCommand[]> }) => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let transport: AgentTransport | null = null
    let nextId = 1
    let done = false
    const pending = new Map<number, (result: Json, error: Json) => void>()
    let gotCommands!: (c: AgentCommand[]) => void
    const commands = new Promise<AgentCommand[]>((r) => { gotCommands = r })
    const finish = (value: { ok: T } | null, why?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      transport?.closeStdin().catch(() => {})
      const t = transport
      setTimeout(() => t?.kill().catch(() => {}), 1500)
      if (value) resolve(value.ok)
      else reject(new Error(why ?? `OpenCode did not ${what}.`))
    }
    const timer = setTimeout(() => finish(null, `OpenCode took too long to ${what}.`), 30_000)
    const request = (method: string, params: Json) => new Promise<Json>((ok, fail) => {
      const id = nextId++
      pending.set(id, (result, error) => (error ? fail(new Error(str(error?.message) || 'OpenCode failed.')) : ok(result)))
      transport?.write(JSON.stringify({ jsonrpc: '2.0', id, method, params })).catch(fail)
    })
    spawn(['acp'], {
      onLine(line) {
        let m: Json
        try { m = JSON.parse(line) } catch { return }
        if (m?.method === 'session/update' && m.params?.update?.sessionUpdate === 'available_commands_update') {
          gotCommands((m.params.update.availableCommands ?? []).filter((c: Json) => typeof c?.name === 'string').map((c: Json): AgentCommand => ({
            name: c.name,
            ...(str(c.description) ? { description: str(c.description) } : {}),
            ...(str(c.input?.hint) ? { argumentHint: str(c.input.hint) } : {}),
          })))
          return
        }
        if (m?.method && m.id !== undefined) { transport?.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } })).catch(() => {}); return }
        if (typeof m?.id !== 'number' || !pending.has(m.id)) return
        const settle = pending.get(m.id)!
        pending.delete(m.id)
        settle(m.result, m.error)
      },
      onExit: () => finish(null, `OpenCode exited before it could ${what}.`),
    }).then(async (t) => {
      transport = t
      if (done) { t.kill().catch(() => {}); return }
      await request('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'mango', title: 'Mango', version: '0.1.0' } })
      finish({ ok: await work(request, { commands }) })
    }).catch(err => finish(null, err instanceof Error ? err.message : String(err)))
  })
}

/** The session config option that holds reasoning effort (OpenCode's `effort`, ACP's `thought_level`). */
function effortOption(configOptions: Json[] | undefined): Json | undefined {
  return (configOptions ?? []).find((o: Json) => o?.category === 'thought_level' || o?.id === 'effort')
}

/**
 * The effort levels a session's config options offer, lowest first. `default` is left out: it means
 * the model's own level, which the chat picks by choosing none.
 */
export function effortLevels(configOptions: Json[] | undefined): string[] {
  const options = (effortOption(configOptions)?.options ?? []) as Json[]
  return options.map((o: Json) => str(o?.value)).filter((v: string) => v && v !== 'default')
}

/** `provider/model` lines of `opencode models`, the CLI's own ids (OpenCode Go's `opencode-go/…` too once connected). */
export function parseModels(lines: string[]): AgentModel[] {
  const models: AgentModel[] = [{ id: 'default', label: 'Default', hint: 'Whatever OpenCode is configured to use' }]
  for (const raw of lines) {
    const id = raw.replace(/\u001B\[[0-9;]*[A-Za-z]/g, '').trim()
    if (!/^[\w.-]+\/\S+$/.test(id) || models.some(m => m.id === id)) continue
    models.push({ id, label: id })
  }
  return models
}

/** What `opencode api model.list` says about a model, by its `provider/model` id. */
type ModelFacts = Map<string, { name: string; efforts: string[]; released?: number }>

/** The answer of `model.list`. A provider's settings are in it too, its key included: nothing else of it is kept or shown. */
function modelFacts(answer: Json): ModelFacts {
  const facts: ModelFacts = new Map()
  for (const m of Array.isArray(answer?.data) ? answer.data : []) {
    if (!str(m?.id) || !str(m?.providerID)) continue
    const released = Number(m.time?.released)
    facts.set(`${m.providerID}/${m.id}`, {
      name: str(m.name),
      efforts: (Array.isArray(m.variants) ? m.variants : []).map((v: Json) => str(v?.id)).filter((v: string) => v && v !== 'default'),
      ...(released > 0 ? { released } : {}),
    })
  }
  return facts
}

/**
 * The models of the providers OpenCode is connected to (`opencode models`), each with its name and the effort levels it
 * accepts, the newest first inside each provider, and the one a new session in `cwd` runs. No turn runs, so no quota is
 * spent.
 *
 * Names, levels and release dates come from `model.list`, all in one answer. OpenCode 1.x has no `api` command, and its
 * service leaves models out while it is still loading a folder: a session is asked for the levels that are missing. That
 * session also says what runs by default: the API's `model.default` names another model until the folder is loaded, and
 * nothing in its answer tells.
 */
async function listModels(spawn: SpawnFn, cwd: string): Promise<AgentModel[]> {
  // By itself: a command that finds no service running starts one, and several at once would all try.
  const models = await modelsFromCli(spawn)
  const missing = (facts: ModelFacts) => models.map(m => m.id).filter(id => id !== 'default' && !facts.has(id))
  const first = factsFromApi(spawn, cwd)
  let all: Promise<ModelFacts> | undefined
  /** Asked again when some are missing: once a session was opened in the folder, the service has had its time. */
  const facts = () => (all ??= first.then(async known => (known.size && missing(known).length ? new Map([...known, ...await factsFromApi(spawn, cwd)]) : known)))
  const nothing: Session = { runs: '', efforts: new Map() }
  const session = cwd ? await askSession(spawn, cwd, async () => missing(await facts())).catch(() => nothing) : nothing
  return orderModels(models, await facts(), session)
}

/** What a session adds to the list: the model it runs by itself, and the effort levels of those it was asked about. */
interface Session { runs: string; efforts: Map<string, string[]> }

function orderModels([own, ...models]: AgentModel[], facts: ModelFacts, session: Session): AgentModel[] {
  const providers = new Map<string, Array<{ model: AgentModel; label: string; released?: number }>>()
  for (const { id } of models) {
    const fact = facts.get(id)
    const label = fact?.name || readableModel(id)
    const efforts = fact?.efforts ?? session.efforts.get(id) ?? []
    const provider = id.slice(0, id.indexOf('/'))
    const group = providers.get(provider) ?? []
    providers.set(provider, group)
    group.push({ model: { id, label, ...(efforts.length ? { efforts } : {}) }, label, released: fact?.released })
  }
  const list = [...providers.values()].flatMap(group => group.sort(byRelease).map(x => x.model))
  const running = list.find(m => m.id === session.runs)
  return [
    { ...own!, ...(running ? { hint: `OpenCode's choice: ${running.label}`, ...(running.efforts ? { efforts: running.efforts } : {}), runs: running.id } : {}) },
    ...list,
  ]
}

/** What a command printed until it ended, or by `limitMs`. */
interface Printed { lines: string[]; code: number | null; err: string; slow: boolean }

/** Runs a command that prints an answer and ends. Rejects only when it cannot be started. */
function printed(spawn: SpawnFn, args: string[], limitMs: number): Promise<Printed> {
  return new Promise<Printed>((resolve, reject) => {
    const lines: string[] = []
    let err = ''
    let done = false
    let transport: AgentTransport | null = null
    const finish = (code: number | null, slow = false) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve({ lines, code, err, slow })
    }
    const timer = setTimeout(() => { finish(null, true); transport?.kill().catch(() => {}) }, limitMs)
    spawn(args, {
      onLine: l => lines.push(l),
      onStderr: (l) => { const c = cleanStderr(l); if (c) err = c },
      onExit: code => finish(code),
    }).then((t) => { transport = t; if (done) t.kill().catch(() => {}); else t.closeStdin().catch(() => {}) })
      .catch((e) => { clearTimeout(timer); reject(e instanceof Error ? e : new Error(String(e))) })
  })
}

/** The ids `opencode models` lists, default first. */
async function modelsFromCli(spawn: SpawnFn): Promise<AgentModel[]> {
  const { lines, code, err, slow } = await printed(spawn, ['models'], 30_000)
  const models = parseModels(lines)
  if (models.length > 1) return models
  if (slow) throw new Error('OpenCode took too long to list its models.')
  if (code) throw new Error(`OpenCode could not list its models${err ? `: ${err}` : '.'}`)
  throw new Error('OpenCode listed no models. Connect a provider with `opencode auth login`.')
}

/** The models as OpenCode's service knows them in `cwd` (without one: in the user's home). Empty when it does not say. */
async function factsFromApi(spawn: SpawnFn, cwd: string): Promise<ModelFacts> {
  try {
    const { lines } = await printed(spawn, ['api', 'model.list', ...(cwd ? ['--param', `location[directory]=${cwd}`] : [])], 10_000)
    return modelFacts(JSON.parse(lines.join('\n')))
  } catch {
    return new Map()
  }
}

/**
 * One session in `cwd`: the model it starts with, and the effort levels of each of `ids` by switching to it. They are
 * the model's, not the provider's (and absent on models that take none). The session is closed afterwards, so it is
 * not left in the user's session list.
 */
function askSession(spawn: SpawnFn, cwd: string, ids: () => Promise<string[]>): Promise<Session> {
  return askAcp(spawn, 'read its effort levels', async (request) => {
    const res = await request('session/new', { cwd, mcpServers: [] })
    const sessionId = str(res?.sessionId)
    if (!sessionId) throw new Error('OpenCode did not start a session.')
    const efforts = new Map<string, string[]>()
    try {
      for (const id of await ids()) {
        try {
          const answer = await request('session/set_config_option', { sessionId, configId: 'model', value: id })
          efforts.set(id, effortLevels(answer?.configOptions))
        } catch { /* a model that does not take its own id has nothing to say */ }
      }
    } finally {
      await request('session/close', { sessionId }).catch(() => {})
    }
    return { runs: str((res.configOptions ?? []).find((o: Json) => o?.id === 'model')?.currentValue), efforts }
  })
}

/** OpenCode Go's allowance and Console budgets come from the OpenCode account, not a Go API key. */
const USAGE_SIGN_IN = 'OpenCode Go usage and Console budgets come from your OpenCode account.'
const CONSOLE_URL = 'https://opencode.ai/console'

/** Where OpenCode's usage console lives: the workspace's own link when it gives one, else its console. */
function consoleUrl(data: Json): string {
  const raw = str(data?.workspace?.usageURL)
  try {
    const u = new URL(raw)
    if (u.protocol === 'https:' || u.protocol === 'http:') return raw
  } catch { /* not a link */ }
  return CONSOLE_URL
}

/**
 * OpenCode's own usage limits (`experimental.usage.limits`): the OpenCode Go allowance (rolling, weekly,
 * monthly) and the Console workspace's budgets. Read through a private server (`--standalone`), so nothing
 * is left running and no project is touched.
 */
async function readUsage(spawn: SpawnFn): Promise<AgentUsage> {
  const { lines, code, err, slow } = await printed(spawn, ['api', 'experimental.usage.limits', '--standalone'], 20_000)
  if (slow) throw new Error('OpenCode took too long to read its usage limits.')
  if (code) throw new Error(`OpenCode could not read its usage limits${err ? `: ${err}` : '.'}`)
  let answer: Json
  try { answer = JSON.parse(lines.join('\n')) } catch { throw new Error('OpenCode did not answer with its usage limits.') }
  // null: no OpenCode account is connected, so there is no workspace to read Go's allowance for.
  return answer?.data ? usageFromLimits(answer.data) : { plan: null, windows: [], note: USAGE_SIGN_IN, connect: true, url: CONSOLE_URL }
}

/**
 * OpenCode's `UsageLimits.Info` as Mango's windows: Go's three meters, then any Console budgets (as a
 * percentage of the money allowed). Exported for the tests; unknown values are left out, never guessed.
 */
export function usageFromLimits(data: Json): AgentUsage {
  const windows: UsageWindow[] = []
  const meter = (id: string, label: string, m: Json) => {
    if (typeof m?.percent !== 'number' || !Number.isFinite(m.percent)) return
    windows.push({ id, label, percent: Math.max(0, Math.min(100, m.percent)), resetsAt: typeof m.resetsAt === 'number' ? m.resetsAt : null })
  }
  meter('rolling', 'Rolling', data?.go?.rolling)
  meter('weekly', 'Weekly', data?.go?.weekly)
  meter('monthly', 'Monthly', data?.go?.monthly)
  const budgets: Json[] = (Array.isArray(data?.budgets) ? data.budgets : []).filter((b: Json) => Number.isFinite(Number(b?.limit)) && Number(b.limit) > 0)
  for (const b of budgets) {
    const spent = Number.isFinite(Number(b.spent)) ? Number(b.spent) : 0
    const model = Array.isArray(b.models) && b.models.length === 1 ? str(b.models[0]?.name) : ''
    windows.push({
      id: `budget:${str(b.id) || windows.length}`,
      label: model ? `Budget · ${model}` : 'Budget',
      percent: Math.max(0, Math.min(100, (spent / Number(b.limit)) * 100)),
      resetsAt: typeof b.resetsAt === 'number' ? b.resetsAt : null,
    })
  }
  return {
    plan: null,
    windows,
    url: consoleUrl(data),
    ...(budgets.length ? { note: `Console budgets: ${budgets.map((b: Json) => `$${(Number.isFinite(Number(b.spent)) ? Number(b.spent) : 0).toFixed(2)} of $${Number(b.limit).toFixed(2)}`).join(', ')}.` } : {}),
  }
}

/** OpenCode's commands and skills for `cwd`: a session is opened, read from and closed again. */
function listCommands(spawn: SpawnFn, cwd: string): Promise<AgentCommand[]> {
  return askAcp(spawn, 'list its commands', async (request, updates) => {
    const res = await request('session/new', { cwd, mcpServers: [] })
    const sessionId = str(res?.sessionId)
    const found = await Promise.race([updates.commands, new Promise<AgentCommand[]>(r => setTimeout(() => r([]), 3000))])
    // Not left behind in the user's session list.
    if (sessionId) await request('session/close', { sessionId }).catch(() => {})
    return found
  })
}

export const opencodeAdapter: AgentAdapter = { id: 'opencode', run, listModels, readUsage, listCommands }

export default opencodeAdapter
