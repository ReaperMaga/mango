import type { AgentAdapter, AgentEvent, AgentRun, AgentRunOptions, AgentTransport, AgentUsage, PermissionMode, SpawnFn, UsageWindow } from '~/agents/types'
import type { AgentCommand, AgentModel, DiffLine, ToolKind } from '~/types/chat'
import { opencodeMcp } from './mcp.ts'

/**
 * OpenCode adapter: drives `opencode acp`, the Agent Client Protocol (JSON-RPC 2.0 over stdio, one
 * object per line, "jsonrpc": "2.0" on every message).
 *
 * One process per turn, like Codex: spawn, `initialize`, `session/new` (or `session/resume`, else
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
 * model, absent on models that take none: `listModels` asks a session about each, and a run sets the
 * chat's level, or `default` when none is chosen (v2 keeps the last level on a session; v1 starts
 * every resume at the model's own).
 * Mango offers no fs or terminal methods to it. Cost is not reported: `usage_update` carries the
 * session's total, not the run's.
 *
 * Runs in plain Node with type stripping: type-only imports, erasable syntax.
 */

type Json = any

const OUTPUT_CAP = 20_000
const DIFF_LINE_CAP = 1500
const SIGN_IN_HINT = 'OpenCode has no credentials for this model. Run `opencode auth login` in a terminal (Settings > Agents), or pick a free model.'

/* ---------- permissions ---------- */

type Rule = 'allow' | 'ask' | 'deny'

/** What each mode asks of OpenCode: the `permission` of its config. Exported for the tests. */
export function opencodePermission(mode: PermissionMode, readDirs: string[] = [], browser?: { name: string; readOnlyTools: string[] }): Record<string, unknown> {
  const edit: Rule = mode === 'plan' ? 'deny' : mode === 'ask' ? 'ask' : 'allow'
  const bash: Rule = mode === 'auto' ? 'allow' : 'ask'
  const permission: Record<string, unknown> = { edit, bash }
  const dirs = readDirs.filter(d => d && !/[*?]/.test(d)).map(d => `${d.replace(/[\\/]+$/, '')}/*`)
  if (dirs.length) permission.external_directory = Object.fromEntries(dirs.map(d => [d, 'allow']))
  if (browser && mode !== 'auto') {
    // Last matching rule wins: the wildcard first, then the tools that only read the page.
    permission[`${browser.name}_*`] = 'ask'
    for (const tool of browser.readOnlyTools) permission[`${browser.name}_${tool}`] = 'allow'
  }
  return permission
}

/** The `OPENCODE_CONFIG_CONTENT` of a run. Exported for the tests. */
export function opencodeConfig(mode: PermissionMode, readDirs: string[] = [], browser?: { name: string; readOnlyTools: string[] }): string {
  const permission = opencodePermission(mode, readDirs, browser)
  const agentRules = { edit: permission.edit, bash: permission.bash }
  return JSON.stringify({ permission, agent: { build: { permission: agentRules }, plan: { permission: agentRules } } })
}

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
interface Tool { id: string; kind: string; started: boolean; target: string; description?: string; diffSeen: string; call: Json }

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

  let nextRpcId = 1
  const waiting = new Map<number, { resolve(result: Json): void; reject(error: Json): void; timer: ReturnType<typeof setTimeout> }>()
  const approvals = new Map<string, OpenApproval>()
  const tools = new Map<string, Tool>()
  const openTools = new Set<string>()
  const thinking = new Map<string, number>()
  const started = new Set<string>()
  let segment = 0
  let planCount = 0
  let lastContext: { used: number; max: number } | null = null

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
    const t = transport
    if (!t || exited) return
    t.closeStdin().catch(() => {})
    setTimeout(() => { if (!exited) t.kill().catch(() => {}) }, 2000)
  }

  const endThinking = (id: string) => {
    const startedAt = thinking.get(id)
    if (startedAt === undefined) return
    thinking.delete(id)
    emit({ type: 'thinking-end', id, seconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)) })
  }

  const finish = (status: 'done' | 'error' | 'stopped', error?: string) => {
    if (ended) return
    for (const [id, a] of approvals) {
      send({ id: a.rpcId, result: { outcome: { outcome: 'cancelled' } } })
      emit({ type: 'approval-cancelled', id })
    }
    approvals.clear()
    for (const id of [...thinking.keys()]) endThinking(id)
    for (const id of openTools) emit({ type: 'tool-end', id, status: 'error', summary: status === 'error' ? 'did not finish' : 'stopped' })
    openTools.clear()
    emit(status === 'error' ? { type: 'turn-end', status, error: error ?? 'OpenCode failed.' } : { type: 'turn-end', status })
    ended = true
    shutdown()
  }

  const fail = (error: Json) => finish(stopRequested ? 'stopped' : 'error', describeError(error, model))

  /* ----- tools ----- */

  const ensureStarted = (tool: Tool) => {
    if (tool.started) return
    tool.started = true
    openTools.add(tool.id)
    segment++
    const kind = toolKind(tool.kind, tool.call)
    const label = kind === 'other' ? (str(tool.call.name) || str(tool.call.title) || undefined) : undefined
    tool.description = commandDescription(tool.kind, tool.call)
    emit({ type: 'tool-start', id: tool.id, tool: kind, target: tool.target, ...(label ? { label } : {}), ...(tool.description ? { description: tool.description } : {}) })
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
    emit({ type: 'tool-update', id: tool.id, summary: diffSummary(lines), diff: lines })
  }

  const onToolCall = (u: Json) => {
    const id = str(u.toolCallId)
    if (!id) return
    let tool = tools.get(id)
    if (!tool) {
      tool = { id, kind: str(u.kind) || 'other', started: false, target: '', diffSeen: '', call: {} }
      tools.set(id, tool)
    }
    // Updates carry only what changed: merge onto what is known.
    const call = tool.call
    for (const k of ['name', 'title', 'kind', 'status', 'locations', 'rawInput', 'rawOutput']) if (u[k] !== undefined) call[k] = u[k]
    if (u.kind) tool.kind = str(u.kind)
    const target = toolTarget(tool.kind, call, cwd)
    if (!tool.started && informative(call, tool.kind)) {
      tool.target = target
      ensureStarted(tool)
    }
    else if (tool.started && target && target !== tool.target) {
      tool.target = target
      emit({ type: 'tool-update', id, target })
    }
    const description = tool.started ? commandDescription(tool.kind, call) : undefined
    if (description && description !== tool.description) {
      tool.description = description
      emit({ type: 'tool-update', id, description })
    }
    applyDiffs(tool, u.content)
    if (u.status === 'completed' || u.status === 'failed') {
      ensureStarted(tool)
      if (!openTools.has(id)) return
      openTools.delete(id)
      const output = capTail(contentText(u.content) || str(call.rawOutput?.output))
      const failed = u.status === 'failed'
      emit({ type: 'tool-end', id, status: failed ? 'error' : 'ok', ...(output ? { output } : {}), ...(failed && output ? { summary: output.split('\n')[0]!.slice(0, 160) } : {}) })
    }
    else if (u.status === 'in_progress' && tool.started) {
      const live = contentText(u.content)
      if (live) emit({ type: 'tool-update', id, output: capTail(live) })
    }
  }

  const onPlan = (entries: Json[]) => {
    const list = entries.filter(e => e && typeof e.content === 'string')
    if (!list.length) return
    const current = list.find(e => e.status === 'in_progress') ?? list.find(e => e.status === 'pending')
    const done = list.filter(e => e.status === 'completed').length
    const id = `plan-${++planCount}`
    segment++
    emit({ type: 'tool-start', id, tool: 'other', target: current?.content ?? `${list.length} steps`, label: 'Updated plan' })
    emit({ type: 'tool-end', id, status: 'ok', summary: `${done}/${list.length}`, output: list.map(e => `${e.status === 'completed' ? '[x]' : '[ ]'} ${e.content}`).join('\n') })
  }

  /* ----- session updates ----- */

  const onUpdate = (u: Json) => {
    if (replaying || !u) return
    switch (u.sessionUpdate) {
      case 'agent_message_chunk': {
        const text = str(u.content?.text)
        if (!text) return
        for (const id of [...thinking.keys()]) endThinking(id)
        const id = `${str(u.messageId) || 'msg'}:${segment}`
        started.add(id)
        emit({ type: 'text-delta', id, text })
        return
      }
      case 'agent_thought_chunk': {
        const text = str(u.content?.text)
        if (!text) return
        const id = `${str(u.messageId) || 'thought'}:${segment}`
        if (!thinking.has(id)) thinking.set(id, Date.now())
        emit({ type: 'thinking-delta', id, text })
        return
      }
      case 'tool_call':
      case 'tool_call_update':
        for (const id of [...thinking.keys()]) endThinking(id)
        onToolCall(u)
        return
      case 'plan':
        onPlan(Array.isArray(u.entries) ? u.entries : [])
        return
      case 'usage_update': {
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
    if (tool) {
      for (const k of ['name', 'title', 'kind', 'locations', 'rawInput']) if (call[k] !== undefined && !(k === 'locations' && !call[k].length)) tool.call[k] = call[k]
      applyDiffs(tool, call.content)
    }
    const kind = str(call.kind) || tool?.kind || 'other'
    const input: Json = call.rawInput ?? {}
    const title = kind === 'execute' ? 'Run command' : kind === 'edit' || kind === 'delete' || kind === 'move' ? 'Change files' : kind === 'read' ? 'Read outside the project' : kind === 'fetch' ? 'Fetch from the web' : 'Permission needed'
    const target = toolTarget(kind, { ...call, rawInput: { ...input, ...(tool?.call.rawInput ?? {}) } }, cwd)
    const command = target || str(call.title)
    const reason = kind === 'other' && str(call.title) && str(call.title) !== command ? str(call.title) : ''
    const id = `perm-${rpcId}`
    approvals.set(id, { rpcId, options })
    emit({ type: 'approval', id, title, command, reason, ...(tool?.started ? { toolId } : {}) })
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
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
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
      case 'end_turn': return finish('done')
      case 'cancelled': return finish('stopped')
      case 'refusal': return finish('error', 'The model refused to continue. Rephrase the request or pick another model.')
      case 'max_tokens': return finish('error', 'The model ran out of output tokens for this reply. Ask it to continue.')
      case 'max_turn_requests': return finish('error', 'OpenCode stopped after too many model requests in one turn. Ask it to continue.')
      default: return finish('done')
    }
  }

  const onLine = (line: string) => {
    let m: Json
    try { m = JSON.parse(line) } catch { return }
    if (!m || typeof m !== 'object') return
    if (m.method && m.id !== undefined) return onRequest(m)
    if (m.method) {
      if (m.method === 'session/update') onUpdate(m.params?.update)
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
      finish('error', lastStderr ? `OpenCode stopped: ${lastStderr}` : `OpenCode exited unexpectedly${code === null ? '' : ` (code ${code})`}.`)
    },
  }, { OPENCODE_CONFIG_CONTENT: opencodeConfig(mode, options.readDirs ?? [], options.browserMcp) })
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
      // A process that does not end the turn by itself is stopped.
      if (!stopTimer) stopTimer = setTimeout(() => { if (!ended) { finish('stopped'); transport?.kill().catch(() => {}) } }, 5000)
      // Not asked yet: the turn ends as soon as the session is known.
      if (!promptSent && !transport) finish('stopped')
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

/**
 * The models of the providers OpenCode is connected to (`opencode models`), each with the effort
 * levels it accepts. No turn runs, so no quota is spent. The list stands without efforts when the
 * session cannot answer: the composer then offers none for these models.
 */
function listModels(spawn: SpawnFn, cwd: string): Promise<AgentModel[]> {
  return modelsFromCli(spawn).then(async (models) => {
    if (!cwd) return models
    try { return await withEfforts(spawn, cwd, models) } catch { return models }
  })
}

/** The ids `opencode models` lists, default first. */
function modelsFromCli(spawn: SpawnFn): Promise<AgentModel[]> {
  return new Promise<AgentModel[]>((resolve, reject) => {
    const lines: string[] = []
    let err = ''
    let done = false
    const finish = (error?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      const models = parseModels(lines)
      if (models.length > 1) resolve(models)
      else reject(new Error(error ?? 'OpenCode listed no models. Connect a provider with `opencode auth login`.'))
    }
    const timer = setTimeout(() => { finish('OpenCode took too long to list its models.'); transport?.kill().catch(() => {}) }, 30_000)
    let transport: AgentTransport | null = null
    spawn(['models'], {
      onLine: l => lines.push(l),
      onStderr: (l) => { const c = cleanStderr(l); if (c) err = c },
      onExit: code => finish(code ? `OpenCode could not list its models${err ? `: ${err}` : '.'}` : undefined),
    }).then((t) => { transport = t; if (done) t.kill().catch(() => {}); else t.closeStdin().catch(() => {}) })
      .catch((e) => { finish(e instanceof Error ? e.message : String(e)) })
  })
}

/**
 * Fills each model's effort levels by asking one session to switch to it: they are the model's, not
 * the provider's (and absent on models that take none). The session is closed afterwards, so it is
 * not left in the user's session list.
 */
function withEfforts(spawn: SpawnFn, cwd: string, models: AgentModel[]): Promise<AgentModel[]> {
  return askAcp(spawn, 'read its effort levels', async (request) => {
    const res = await request('session/new', { cwd, mcpServers: [] })
    const sessionId = str(res?.sessionId)
    if (!sessionId) throw new Error('OpenCode did not start a session.')
    const found = new Map<string, string[]>()
    try {
      for (const m of models) {
        if (m.id === 'default') continue
        try {
          const answer = await request('session/set_config_option', { sessionId, configId: 'model', value: m.id })
          const levels = effortLevels(answer?.configOptions)
          if (levels.length) found.set(m.id, levels)
        } catch { /* a model that does not take its own id has nothing to say */ }
      }
    } finally {
      await request('session/close', { sessionId }).catch(() => {})
    }
    return models.map(m => (found.has(m.id) ? { ...m, efforts: found.get(m.id)! } : m))
  })
}

/** OpenCode Go's allowance and Console budgets come from the OpenCode account, not a Go API key. */
const USAGE_SIGN_IN = 'OpenCode Go usage and Console budgets come from your OpenCode account. Connect it in Settings > Agents (OpenCode) to see them here.'

/**
 * OpenCode's own usage limits (`experimental.usage.limits`): the OpenCode Go allowance (rolling, weekly,
 * monthly) and the Console workspace's budgets. Read through a private server (`--standalone`), so nothing
 * is left running and no project is touched.
 */
function readUsage(spawn: SpawnFn): Promise<AgentUsage> {
  return new Promise<AgentUsage>((resolve, reject) => {
    const lines: string[] = []
    let err = ''
    let done = false
    const finish = (error?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (error) return reject(new Error(error))
      let answer: Json
      try { answer = JSON.parse(lines.join('\n')) } catch { return reject(new Error('OpenCode did not answer with its usage limits.')) }
      // null: no OpenCode account is connected, so there is no workspace to read Go's allowance for.
      resolve(answer?.data ? usageFromLimits(answer.data) : { plan: null, windows: [], note: USAGE_SIGN_IN })
    }
    const timer = setTimeout(() => { finish('OpenCode took too long to read its usage limits.'); transport?.kill().catch(() => {}) }, 20_000)
    let transport: AgentTransport | null = null
    spawn(['api', 'experimental.usage.limits', '--standalone'], {
      onLine: l => lines.push(l),
      onStderr: (l) => { const c = cleanStderr(l); if (c) err = c },
      onExit: code => finish(code ? `OpenCode could not read its usage limits${err ? `: ${err}` : '.'}` : undefined),
    }).then((t) => { transport = t; if (done) t.kill().catch(() => {}); else t.closeStdin().catch(() => {}) })
      .catch((e) => { finish(e instanceof Error ? e.message : String(e)) })
  })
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
