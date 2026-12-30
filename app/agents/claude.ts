import type { AgentCommand, AgentModel, DiffLine, ToolKind } from '~/types/chat'
import type { AgentAdapter, AgentEvent, ApprovalAsk, AgentQuestion, AgentRun, QuestionAnswers, AgentRunOptions, AgentTransport, AgentUsage, ContextUsage, KeptProcess, PermissionMode, SpawnFn, SpawnHandlers, SteerInput, TaskKind, ToolImage, TranscriptTail, TurnUsage, UsageWindow } from '~/agents/types'
import { elicitationForm, elicitationLink } from './questions.ts'
import { BROWSER_SERVER, claudeMcp } from './mcp.ts'
import { addClaudeUsage, claudeCacheTtl, claudeContext, claudeRequestTokens } from './context.ts'
import { movedFrom, resumedFolder } from './workdir.ts'
import { modelTitle } from '../utils/modelNames.ts'
import { byVersion } from '../utils/modelOrder.ts'

/**
 * Claude Code adapter.
 *
 * Protocol: `claude -p` with stream-json on both stdin and stdout, the same
 * wire format the Agent SDK uses. A process takes one turn after another while the
 * run's `keeper` holds it in between; a new one (a chat's first turn, changed settings,
 * no keeper) carries the conversation on with `--resume <session id>`.
 *
 *   stdin   {"type":"user","message":{…}}                        the prompt (image blocks, then text)
 *           {"type":"control_response",…}                        answers to permission requests
 *           {"type":"control_request","request":{"subtype":"interrupt"}}
 *   stdout  system/init, stream_event (partial deltas), assistant, user (tool results),
 *           control_request (can_use_tool), result
 *
 * Sub-agents (the Agent tool): their messages come with `parent_tool_use_id` set to the call
 * that started them (text and thinking too, since `initialize` asks for `forwardSubagentText`).
 * They are emitted with `agent` set, and the app gives each sub-agent a chat of its own.
 *
 * Background tasks (a command with `run_in_background`, a command that outlived its timeout, a
 * sub-agent nobody waits for) are reported as system/task_started, task_updated, task_progress
 * and task_notification. Claude Code answers each finished task by itself, with a turn of its
 * own, so the run stays open after `result` until no background task is left.
 *
 * Worktrees: the EnterWorktree tool moves the session into a git worktree (its result's
 * `tool_use_result` carries `worktreePath` and `worktreeBranch`), ExitWorktree moves it back.
 * Either is reported as a `workdir` event. Claude Code relocates the session's transcript to the
 * new folder's project, yet `--resume` still finds it from the old one and restores the
 * session's folder: the `cwd` of system/init then differs from the one we spawned in, which is
 * reported as `workdir` too. That `cwd` also follows the Bash tool's `cd`, so only a worktree
 * counts (`resumedFolder` in workdir.ts), never a plain folder of the project.
 *
 * Permission modes: plan → plan, ask → default, edits → acceptEdits,
 * auto → bypassPermissions. With `--permission-prompt-tool stdio` the CLI asks
 * us before any tool call its mode does not already allow.
 */

const MODES: Record<PermissionMode, string> = {
  plan: 'plan',
  ask: 'default',
  edits: 'acceptEdits',
  auto: 'bypassPermissions',
}

const MAX_OUTPUT = 20_000

interface ToolShape { tool: ToolKind; label?: string; target: string; description?: string; summary?: string; diff?: DiffLine[]; background?: boolean }

const rel = (path: unknown, cwd: string): string => {
  const p = typeof path === 'string' ? path : ''
  const base = cwd.replace(/[\\/]+$/, '')
  if (p.startsWith(`${base}/`) || p.startsWith(`${base}\\`)) return p.slice(base.length + 1)
  return p
}

const lines = (s: unknown): string[] => (typeof s === 'string' && s.length ? s.replace(/\n$/, '').split('\n') : [])

function editDiff(oldText: unknown, newText: unknown): DiffLine[] {
  return [
    ...lines(oldText).map(text => ({ kind: 'del' as const, text })),
    ...lines(newText).map(text => ({ kind: 'add' as const, text })),
  ]
}

const counts = (diff: DiffLine[]) => {
  const add = diff.filter(l => l.kind === 'add').length
  const del = diff.filter(l => l.kind === 'del').length
  return `+${add} −${del}`
}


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

/** How a Claude Code tool call is shown: which row, which target, and a diff when the input implies one. */
function describeTool(name: string, input: any, cwd: string): ToolShape {
  const i = input ?? {}
  switch (name) {
    case 'Read':
      return { tool: 'read', target: rel(i.file_path, cwd) }
    case 'Write': {
      const diff = lines(i.content).slice(0, 400).map(text => ({ kind: 'add' as const, text }))
      return { tool: 'write', target: rel(i.file_path, cwd), summary: i.content != null ? `+${lines(i.content).length}` : undefined, diff }
    }
    case 'Edit': {
      const diff = editDiff(i.old_string, i.new_string)
      return { tool: 'edit', target: rel(i.file_path, cwd), summary: diff.length ? counts(diff) : undefined, diff }
    }
    case 'MultiEdit': {
      const diff: DiffLine[] = []
      for (const e of Array.isArray(i.edits) ? i.edits : []) {
        if (diff.length) diff.push({ kind: 'hunk', text: '' })
        diff.push(...editDiff(e.old_string, e.new_string))
      }
      return { tool: 'edit', target: rel(i.file_path, cwd), summary: diff.length ? counts(diff) : undefined, diff }
    }
    case 'NotebookEdit':
      return { tool: 'edit', target: rel(i.notebook_path, cwd) }
    case 'Bash': {
      // The call's own words for what the command does ("Run the store tests"), the row's label when given.
      const description = typeof i.description === 'string' ? i.description.trim().replace(/\s+/g, ' ') : ''
      return { tool: 'bash', target: String(i.command ?? ''), ...(description ? { description } : {}),
        ...(i.run_in_background === true ? { background: true } : {}) }
    }
    case 'BashOutput':
      return { tool: 'bash', label: 'Checked', target: `output of ${i.bash_id ?? 'background command'}` }
    case 'KillShell':
      return { tool: 'bash', label: 'Stopped', target: String(i.shell_id ?? 'background command') }
    case 'Grep':
      return { tool: 'search', target: [i.pattern, i.path ? `in ${rel(i.path, cwd)}` : '', i.glob ?? ''].filter(Boolean).join(' ') }
    case 'Glob':
      return { tool: 'search', label: 'Listed', target: String(i.pattern ?? '') }
    case 'LS':
      return { tool: 'search', label: 'Listed', target: rel(i.path, cwd) }
    case 'WebFetch':
      return { tool: 'web', target: String(i.url ?? '') }
    case 'WebSearch':
      return { tool: 'web', label: 'Searched the web for', target: String(i.query ?? '') }
    case 'Task':
    case 'Agent':
      return { tool: 'other', label: 'Delegated', target: String(i.description ?? i.subagent_type ?? 'a sub-task') }
    case 'TodoWrite': {
      const todos: any[] = Array.isArray(i.todos) ? i.todos : []
      const current = todos.find(t => t.status === 'in_progress') ?? todos.find(t => t.status === 'pending')
      const done = todos.filter(t => t.status === 'completed').length
      return { tool: 'other', label: 'Updated plan', target: current?.content ?? `${todos.length} steps`, summary: todos.length ? `${done}/${todos.length}` : undefined }
    }
    case 'AskUserQuestion': {
      const qs = parseQuestions(i)
      return { tool: 'other', label: 'Asked', target: qs.map(q => q.header || q.question).join(', ') || 'a question' }
    }
    case 'ExitPlanMode':
      return { tool: 'other', label: 'Proposed', target: 'a plan' }
    case 'Skill':
      return { tool: 'other', label: 'Used skill', target: String(i.skill ?? i.command ?? '') }
    default: {
      // MCP tools are named mcp__server__tool.
      const mcp = /^mcp__(.+?)__(.+)$/.exec(name)
      if (mcp?.[1] === BROWSER_SERVER) return { tool: 'web', label: 'Browser', target: browserTarget(mcp[2]!, i) }
      const first = Object.values(i).find(v => typeof v === 'string') as string | undefined
      return { tool: 'other', label: 'Used', target: mcp ? `${mcp[1]} · ${mcp[2]}` : name, summary: first && first.length < 60 ? first : undefined }
    }
  }
}

/** AskUserQuestion's input as questions to show; anything malformed is left out. */
function parseQuestions(input: any): AgentQuestion[] {
  const list: any[] = Array.isArray(input?.questions) ? input.questions : []
  return list.flatMap((q) => {
    const question = typeof q?.question === 'string' ? q.question.trim() : ''
    const options = (Array.isArray(q?.options) ? q.options : [])
      .map((o: any) => ({ label: typeof o?.label === 'string' ? o.label : '', description: typeof o?.description === 'string' ? o.description : undefined }))
      .filter((o: { label: string }) => o.label)
    if (!question || !options.length) return []
    return [{ question, header: typeof q.header === 'string' && q.header ? q.header : undefined, options, multiSelect: q.multiSelect === true, freeText: true }]
  })
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.map(c => (c?.type === 'text' ? c.text : c?.type === 'image' ? '[image]' : '')).filter(Boolean).join('\n')
  }
  return ''
}

/**
 * Image blocks in a tool result: screenshots from MCP tools, image files Read, and the like. Most come
 * as the API's blocks (`source.data`); a plugin's tool may hand back MCP's own (`data`, `mimeType`).
 */
function resultImages(content: unknown): ToolImage[] {
  if (!Array.isArray(content)) return []
  return content.flatMap((c): ToolImage[] => {
    if (c?.type !== 'image') return []
    if (c.source?.type === 'base64' && typeof c.source.data === 'string') return [{ mime: String(c.source.media_type ?? 'image/png'), data: c.source.data }]
    if (typeof c.data === 'string' && typeof c.mimeType === 'string' && c.mimeType.startsWith('image/')) return [{ mime: c.mimeType, data: c.data }]
    return []
  })
}

const clip = (s: string) => (s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}\n… output truncated` : s)

const isAgentTool = (name: string | undefined) => name === 'Agent' || name === 'Task'

/**
 * A sub-agent's report, from the structured result: its own words, without the frame Claude Code
 * wraps around them for the model (the hand-back note, the tools-used tag, the usage block).
 */
function agentReport(extra: any): string | undefined {
  const content: any[] = Array.isArray(extra?.content) ? extra.content : []
  const text = content
    .map(c => (c?.type === 'text' && typeof c.text === 'string' ? c.text : ''))
    .join('\n')
    .replace(/<tools-used-before-summary>[\s\S]*?<\/tools-used-before-summary>\s*/g, '')
    .trim()
  return text || undefined
}

/** Claude Code's task types → what Mango shows. */
function taskKind(type: unknown): TaskKind {
  const t = String(type ?? '')
  if (/bash|shell/.test(t)) return 'command'
  if (/agent|teammate/.test(t)) return 'agent'
  return 'other'
}

/** A task's end state (`task_notification` status, or `task_updated` patch status), null while it runs. */
function taskEnd(status: unknown): 'done' | 'error' | 'stopped' | null {
  switch (status) {
    case 'completed': return 'done'
    case 'failed': return 'error'
    case 'killed':
    case 'stopped':
    case 'cancelled': return 'stopped'
    default: return null
  }
}

/** How long the run waits for Claude Code to answer a background task that finished after it answered. */
const RESUME_GRACE_MS = 5000

/** Claude Code's structured patch (Edit/Write results) → diff lines with real context. */
function patchDiff(patch: unknown): DiffLine[] | undefined {
  if (!Array.isArray(patch) || !patch.length) return undefined
  const out: DiffLine[] = []
  for (const hunk of patch) {
    out.push({ kind: 'hunk', text: `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@` })
    for (const l of Array.isArray(hunk.lines) ? hunk.lines : []) {
      const s = String(l)
      out.push({ kind: s[0] === '+' ? 'add' : s[0] === '-' ? 'del' : 'ctx', text: s.slice(1) })
    }
  }
  return out
}

/** `provider`: the name of the provider Claude Code ran against, whose key and balance the errors are about. */
export function friendlyError(raw: string, provider?: string): string {
  const s = raw.trim()
  if (provider) {
    const first = s.split('\n')[0]
    if (/\/login|not logged in|invalid api key|authentication_error|oauth token|unauthori[sz]ed|\b401\b|invalid.{0,20}(key|token)/i.test(s)) return `${provider} did not accept the key. Check it in Settings > Agents.`
    if (/insufficient.{0,10}balance|\b402\b|payment required|arrears/i.test(s)) return `${provider} says the balance is used up: top it up, then send again. ${first}`
    if (/usage limit|rate limit|limit reached|quota|\b429\b/i.test(s)) return `${provider} hit a usage limit. ${first}`
  }
  if (/\/login|not logged in|invalid api key|authentication_error|oauth token/i.test(s)) return 'Claude Code is not signed in. Open Settings > Agents and sign in.'
  if (/usage limit|rate limit|limit reached/i.test(s)) return `Claude Code hit a usage limit. ${s.split('\n')[0]}`
  if (/no conversation found/i.test(s)) return 'The earlier conversation could not be resumed. Send the message again to start a fresh one.'
  return s.split('\n').slice(0, 3).join(' ') || 'Claude Code stopped unexpectedly.'
}

/** The host of a URL, or '' when it has none. */
const hostIn = (url: unknown) => {
  try { return new URL(String(url ?? '')).hostname } catch { return '' }
}

type ApprovalShape = { title: string; command: string; reason: string; ask: ApprovalAsk }

function approvalFor(toolName: string, input: any, cwd: string): ApprovalShape {
  const i = input ?? {}
  switch (toolName) {
    case 'Bash':
      return { title: 'Claude Code wants to run a command', command: String(i.command ?? ''), reason: String(i.description ?? ''), ask: { kind: 'command', command: String(i.command ?? '') } }
    case 'Write':
      return { title: 'Claude Code wants to create a file', command: rel(i.file_path, cwd), reason: '', ask: { kind: 'write', files: [{ path: String(i.file_path ?? ''), create: true }] } }
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit': {
      const path = String(i.file_path ?? i.notebook_path ?? '')
      return { title: 'Claude Code wants to edit a file', command: rel(path, cwd), reason: '', ask: { kind: 'write', files: [{ path, create: false }] } }
    }
    case 'Read':
      return { title: 'Claude Code wants to read a file outside the project', command: rel(i.file_path, cwd), reason: '', ask: { kind: 'read', paths: [String(i.file_path ?? '')] } }
    case 'Grep':
    case 'Glob':
    case 'LS':
      return { title: 'Claude Code wants to search outside the project', command: [i.pattern, rel(i.path, cwd)].filter(Boolean).join(' in '), reason: '', ask: { kind: 'read', paths: [String(i.path ?? '')] } }
    case 'WebFetch':
      return { title: 'Claude Code wants to fetch a page', command: String(i.url ?? ''), reason: '', ask: { kind: 'fetch', host: hostIn(i.url), url: String(i.url ?? '') } }
    case 'WebSearch':
      return { title: 'Claude Code wants to search the web', command: String(i.query ?? ''), reason: '', ask: { kind: 'search', query: String(i.query ?? '') } }
    case 'ExitPlanMode':
      return { title: 'Claude Code has a plan and wants to start', command: String(i.plan ?? ''), reason: 'Allow to let it carry out the plan.', ask: { kind: 'plan' } }
    default: {
      const d = describeTool(toolName, i, cwd)
      const mcp = /^mcp__(.+?)__(.+)$/.exec(toolName)
      const ask: ApprovalAsk = mcp ? { kind: 'mcp', server: mcp[1]!, tool: mcp[2]! } : { kind: 'other' }
      if (d.label === 'Browser') return { title: 'Claude Code wants to use the browser', command: d.target || toolName, reason: '', ask }
      return { title: `Claude Code wants to use ${d.target || toolName}`, command: JSON.stringify(i, null, 2).slice(0, 1200), reason: '', ask }
    }
  }
}

/** A message that is a slash command (`/compact`, `/review 12`, a skill): the CLI runs it itself. */
const isSlash = (prompt: string) => /^\/[\w.:-]+(\s|$)/.test(prompt.trim())

/** Replaces the conversation with a summary. */
const isCompact = (prompt: string) => /^\/compact(\s|$)/.test(prompt.trim())

/** The prompt as message content: attached images first, then the text (an empty text block is refused). */
function userContent(options: SteerInput): unknown[] {
  const content: unknown[] = (options.images ?? []).map(img => ({
    type: 'image',
    source: { type: 'base64', media_type: img.mime, data: img.data },
  }))
  if (options.prompt.trim() || !content.length) content.push({ type: 'text', text: options.prompt })
  return content
}

/** What a request failed on that has nothing to do with the process: the next one may well go through. */
const PASSING_ERRORS = new Set(['server_error', 'overloaded', 'rate_limit'])

/** A command that changes the session's own settings: it must not reach further than its turn. */
const changesSession = (prompt: string) => isSlash(prompt) && HIDDEN_COMMANDS.has(prompt.trim().slice(1).split(/\s/)[0]!)

/** An output line that belongs to a turn: a process between turns that prints one started it by itself. */
function startsTurn(line: string): boolean {
  let m: any
  try { m = JSON.parse(line) } catch { return false }
  return ['assistant', 'user', 'stream_event', 'control_request', 'result'].includes(m?.type) || (m?.type === 'system' && m.subtype === 'init')
}

/** A command Claude Code ran without the model, and what it said. */
const LOCAL_COMMAND = /^<(command-name|local-command-)/

/** What comes after a process's last message is short bookkeeping; the larger read is for a transcript that surprises. */
const TAIL_BYTES = [256 * 1024, 16 * 1024 * 1024]

/**
 * The transcript's last message and when it was written, null when these lines hold none. Not a message: Claude Code's
 * bookkeeping, what it adds around one (`isMeta`), sub-agents', and a command it ran without the model, which
 * a process writes down but does not print.
 */
export function lastMessage(lines: string[]): { uuid: string; at: number } | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    let m: any
    try { m = JSON.parse(lines[i]!) } catch { continue }
    if ((m?.type !== 'user' && m?.type !== 'assistant') || typeof m.uuid !== 'string' || m.isMeta || m.isSidechain) continue
    const content = m.message?.content
    if (typeof content === 'string' && LOCAL_COMMAND.test(content)) continue
    return { uuid: m.uuid, at: Date.parse(m.timestamp) || 0 }
  }
  return null
}

/**
 * Whether the session went on without a process kept for it (`claude --resume` in a terminal): the last
 * message in its transcript is not one the process printed. A transcript without any message counts too,
 * there is no telling what it holds. One that is missing or cannot be read does not: a new process would
 * have to resume from that same file, while this one has the conversation.
 */
async function missedMessages(p: KeptProcess, read: (maxBytes: number) => Promise<TranscriptTail | null>): Promise<boolean> {
  for (const maxBytes of TAIL_BYTES) {
    const tail = await read(maxBytes).catch(() => null)
    if (!tail) return false
    const last = lastMessage(tail.lines)
    if (last) return !p.seen.has(last.uuid)
    if (tail.whole) break
  }
  return true
}

/** How long a kept process may take to be ready before a new one is started instead. */
const WAKE_MS = 3000

/** What a turn wants of the process it goes to. */
interface Wanted { mode: string; model: string; effort: string | null; readDirs: string[] }

/**
 * Whether a process can be asked to go on at another model or effort. Not back to what Claude Code would pick
 * by itself: what a running process is given then is not what a new one starts with.
 */
const canSwitch = (p: KeptProcess, model: string, effort: string | null) =>
  (p.model === model || model !== 'default') && (p.effort === effort || effort !== null)

/**
 * Make a kept process ready for a turn. The session may have left the mode it was started in (a plan
 * that was approved, a plan mode the agent entered), so it is always put back. Another model or effort counts
 * only once the process says it runs at it: an effort it does not know is accepted, and ignored. The same goes
 * for the folders the turn reads from, always sent with the earlier ones: a new list takes the place of the last.
 * False: use another process (also when `missed` says the session went on without this one).
 */
function wake(p: KeptProcess, to: Wanted, missed: () => Promise<boolean>): Promise<boolean> {
  return new Promise((resolve) => {
    const asked = new Map<string, (answer: any) => void>()
    let over = false
    const done = (ok: boolean) => {
      if (over) return
      over = true
      clearTimeout(timer)
      p.handlers = { onLine: () => {} }
      resolve(ok)
    }
    const timer = setTimeout(() => done(false), WAKE_MS)
    p.handlers = {
      onLine(line) {
        let m: any
        try { m = JSON.parse(line) } catch { return }
        // Its note that the model was set, as the user's own `/model` leaves one. Anything else like a turn is one.
        if (m?.type === 'user' && m.isReplay && asked.size && LOCAL_COMMAND.test(String(m.message?.content))) return
        if (startsTurn(line)) return done(false)
        if (m?.type !== 'control_response') return
        const answer = asked.get(m.response?.request_id)
        // Refused: nothing more is asked.
        if (answer && m.response.subtype !== 'success') done(false)
        else answer?.(m.response.response ?? {})
      },
      onExit: () => done(false),
    }
    /** The process's answer; a refusal, or none, ends it all. */
    const ask = (request: Record<string, unknown>) => new Promise<any>((answered) => {
      const id = `mango-wake-${asked.size}`
      asked.set(id, answered)
      p.transport.write(JSON.stringify({ type: 'control_request', request_id: id, request })).catch(() => done(false))
    })
    void (async () => {
      if (((await ask({ subtype: 'set_permission_mode', mode: to.mode })).mode ?? to.mode) !== to.mode) return done(false)
      if (p.model !== to.model || p.effort !== to.effort) {
        const named = p.model === to.model ? null : (await ask({ subtype: 'set_model', model: to.model })).model ?? ''
        if (p.effort !== to.effort) await ask({ subtype: 'apply_flag_settings', settings: { effortLevel: to.effort } })
        const { applied } = await ask({ subtype: 'get_settings' })
        if (named !== null && (!named || applied?.model !== named)) return done(false)
        if (to.effort !== null && applied?.effort !== to.effort) return done(false)
        p.model = to.model
        p.effort = to.effort
      }
      const dirs = [...new Set([...p.readDirs, ...to.readDirs])]
      if (dirs.length > p.readDirs.length) {
        await ask({ subtype: 'apply_flag_settings', settings: { permissions: { additionalDirectories: dirs } } })
        const granted = (await ask({ subtype: 'get_settings' })).effective?.permissions?.additionalDirectories
        if (!Array.isArray(granted) || !dirs.every(d => granted.includes(d))) return done(false)
        p.readDirs = dirs
      }
      // Last, as close to the prompt as can be.
      done(!(await missed()))
    })()
  })
}

function run(options: AgentRunOptions): AgentRun {
  const { cwd, emit } = options
  /** The folder the session works in now: `cwd` until it enters (or leaves) a worktree. */
  let workdir = cwd
  const moveTo = (path: string, branch: string | null) => {
    if (!path || !movedFrom(workdir, path)) return
    workdir = path
    emit({ type: 'workdir', path, branch })
  }
  let transport: AgentTransport | null = null
  /** The CLI process of this run, for the keeper once the turn is over. */
  let proc: KeptProcess | null = null
  /**
   * The process's running cost total from before this run: a kept process counts on, and one that resumes
   * takes over what its session had spent. Null until the CLI said (`askSpent`).
   */
  let spentBefore: number | null = options.sessionId ? null : 0
  /** The model has answered something: the running total may hold part of this run. */
  let spending = false
  let sessionId = options.sessionId
  let ended = false
  let interrupted = false
  /** What this run has used, summed over its results. */
  let runUsage: TurnUsage | null = null
  let lastStderr = ''
  let seq = 0
  let killTimer: ReturnType<typeof setTimeout> | undefined
  /**
   * User messages written to stdin, and how many the CLI has taken in (it echoes each one with
   * `isReplay` when it reads it). A message sent mid-turn ("steering") is read at the next step;
   * one that arrives as the turn finishes becomes a follow-up turn, so the run lasts until it is answered.
   */
  let sentMessages = 0
  let readMessages = 0

  /** Streaming state of the assistant message being received. */
  let messageId = ''
  const blocks = new Map<number, { kind: 'text' | 'thinking' | 'tool'; id: string; json: string; name: string; started: number }>()
  const streamedMessages = new Set<string>()
  /** Every tool call, the main conversation's and the sub-agents' (`scope`: the sub-agent it belongs to). */
  const tools = new Map<string, { name: string; shape: ToolShape; scope?: string }>()
  /**
   * Control requests waiting for the user (tool approvals, questions, MCP forms): what to answer
   * for a decision, and what to answer when the run is stopped first.
   */
  const pendingApprovals = new Map<string, { reply(value: boolean | QuestionAnswers | null): unknown; stopped: unknown }>()

  /** Sub-agents by the id of the Agent call that started them. */
  const subagents = new Map<string, { ended: boolean; background: boolean; taskId?: string }>()
  /** Claude Code's tasks by task id. `shown`: reported as a background task. */
  const tasks = new Map<string, { toolId?: string; kind: TaskKind; title: string; shown: boolean; ended: boolean; endedAt?: number }>()
  const runningTasks = () => [...tasks.values()].filter(t => t.shown && !t.ended).length

  /**
   * After `result` the run may stay open for background tasks: `idle` until Claude Code starts
   * another turn by itself (`resume`, with the finished tasks as the reason) or the user steers.
   */
  let idle = false
  let finishedWhileIdle: string[] = []
  /** When the newest model request started: a task that ends after it may still get an answer. */
  let requestStartedAt = 0
  let settleTimer: ReturnType<typeof setTimeout> | undefined

  /** Control requests this adapter sent and waits on (`get_task_output`). */
  const requests = new Map<string, (response: any) => void>()
  /**
   * The turn is over and the run ends as soon as the context window has been read: nothing
   * new goes in meanwhile (a message sent now becomes the next turn).
   */
  let closing = false
  /** Claude Code started another turn while the run was closing: not a process to keep. */
  let wentOn = false
  /** The turn was stopped, or failed on a passing error, and the CLI is done with it. */
  let cutShort = false
  /** What the last answer says its request failed on. */
  let failedOn: unknown
  let exited = false

  const end = (status: 'done' | 'error' | 'stopped', error?: string) => {
    if (ended) return
    ended = true
    clearTimeout(killTimer)
    clearTimeout(settleTimer)
    for (const id of pendingApprovals.keys()) emit({ type: 'approval-cancelled', id })
    pendingApprovals.clear()
    for (const resolve of requests.values()) resolve(null)
    requests.clear()
    emit({ type: 'turn-end', status, error })
    // Only a turn the CLI is done with, in the folder it was started for, leaves a process worth keeping.
    const worthKeeping = (cutShort || (status === 'done' && closing)) && !exited && !wentOn && !runningTasks()
      && !movedFrom(cwd, workdir) && !changesSession(options.prompt)
    if (worthKeeping && options.keeper && proc && sessionId) options.keeper.keep(processKey(sessionId), proc)
    else transport?.closeStdin().catch(() => {})
  }

  const send = (obj: unknown) => transport?.write(JSON.stringify(obj)).catch(() => {})

  /** The user decided on a pending control request: an approval (true/false) or answers (null: dismissed). */
  const decide = (id: string, value: boolean | QuestionAnswers | null) => {
    const pending = pendingApprovals.get(id)
    if (!pending) return
    pendingApprovals.delete(id)
    send({ type: 'control_response', response: { subtype: 'success', request_id: id, response: pending.reply(value) } })
  }

  const scoped = (scope: string | undefined) => (scope ? { agent: scope } : {})

  /** Nothing is left running: end now, or give Claude Code a moment to answer a task that just finished. */
  const settle = () => {
    clearTimeout(settleTimer)
    settleTimer = setTimeout(() => { if (idle && !runningTasks()) finishTurn() }, RESUME_GRACE_MS)
  }

  /** Claude Code started a turn: after `result`, that is it answering a finished background task. */
  const onTurnActivity = () => {
    requestStartedAt = Date.now()
    if (closing) wentOn = true
    if (!idle) return
    idle = false
    clearTimeout(settleTimer)
    const reason = finishedWhileIdle.join('\n') || 'A background task finished.'
    finishedWhileIdle = []
    emit({ type: 'resume', reason })
  }

  const startTool = (id: string, name: string, input: any, scope?: string) => {
    if (isAgentTool(name) && input && !subagents.has(id)) {
      // Known before the tool row: the row's own events may come first, but the sub-agent's chat needs its prompt.
      const background = input.run_in_background === true
      subagents.set(id, { ended: false, background })
    }
    const shape = describeTool(name, input, cwd)
    const before = tools.get(id)
    const known = !!before
    // The full `assistant` message repeats what the stream already delivered.
    if (before && JSON.stringify(before.shape) === JSON.stringify(shape)) return
    tools.set(id, { name, shape, scope })
    if (!known) emit({ type: 'tool-start', id, tool: shape.tool, label: shape.label, target: shape.target, ...(shape.description ? { description: shape.description } : {}), ...scoped(scope) })
    if (known || shape.summary || shape.diff?.length) {
      emit({ type: 'tool-update', id, target: shape.target, ...(shape.description ? { description: shape.description } : {}), summary: shape.summary, diff: shape.diff?.length ? shape.diff : undefined, ...scoped(scope) })
    }
    if (isAgentTool(name) && input) startSubagent(id, input, scope)
  }

  const announced = new Set<string>()
  function startSubagent(id: string, input: any, scope?: string) {
    if (announced.has(id)) return
    announced.add(id)
    emit({
      type: 'subagent-start',
      id,
      ...(scope ? { parent: scope } : {}),
      title: String(input.description || input.subagent_type || 'Sub-agent'),
      agentType: typeof input.subagent_type === 'string' ? input.subagent_type : undefined,
      prompt: typeof input.prompt === 'string' ? input.prompt : undefined,
      background: subagents.get(id)?.background,
    })
  }

  function endSubagent(id: string, status: 'done' | 'error' | 'stopped') {
    const sub = subagents.get(id)
    if (!sub || sub.ended || !announced.has(id)) return
    sub.ended = true
    emit({ type: 'subagent-end', id, status })
  }

  function onStreamEvent(e: any) {
    switch (e.type) {
      case 'message_start': {
        onTurnActivity()
        // Every request carries the whole conversation: its prompt size is the context in use now.
        const used = claudeRequestTokens(e.message?.usage)
        if (used !== null) {
          const at = Date.now()
          emit({ type: 'context', usage: { used, max: 0, at } })
          const ttlMs = claudeCacheTtl(e.message?.usage)
          emit({ type: 'cache', at, ...(ttlMs ? { ttlMs } : {}) })
        }
        messageId = e.message?.id ?? `m${++seq}`
        streamedMessages.add(messageId)
        blocks.clear()
        break
      }
      case 'content_block_start': {
        const b = e.content_block ?? {}
        if (b.type === 'text') {
          blocks.set(e.index, { kind: 'text', id: `${messageId}:${e.index}`, json: '', name: '', started: Date.now() })
          if (b.text) emit({ type: 'text-delta', id: `${messageId}:${e.index}`, text: b.text })
        } else if (b.type === 'thinking') {
          const id = `${messageId}:${e.index}`
          blocks.set(e.index, { kind: 'thinking', id, json: '', name: '', started: Date.now() })
          emit({ type: 'thinking-delta', id, text: b.thinking ?? '' })
        } else if (b.type === 'tool_use') {
          blocks.set(e.index, { kind: 'tool', id: b.id, json: '', name: b.name, started: Date.now() })
          startTool(b.id, b.name, undefined)
        }
        break
      }
      case 'content_block_delta': {
        const blk = blocks.get(e.index)
        const d = e.delta ?? {}
        if (!blk) break
        if (d.type === 'text_delta' && d.text) emit({ type: 'text-delta', id: blk.id, text: d.text })
        else if (d.type === 'thinking_delta' && d.thinking) emit({ type: 'thinking-delta', id: blk.id, text: d.thinking })
        else if (d.type === 'input_json_delta') blk.json += d.partial_json ?? ''
        break
      }
      case 'content_block_stop': {
        const blk = blocks.get(e.index)
        if (!blk) break
        if (blk.kind === 'thinking') emit({ type: 'thinking-end', id: blk.id, seconds: Math.round((Date.now() - blk.started) / 1000) })
        else if (blk.kind === 'tool') {
          let input: any
          try { input = blk.json ? JSON.parse(blk.json) : {} } catch { input = undefined }
          if (input !== undefined) startTool(blk.id, blk.name, input)
        }
        break
      }
    }
  }

  /** Full assistant message. With partial streaming on it mostly repeats what the deltas built. */
  function onAssistant(m: any) {
    const msg = m.message ?? {}
    failedOn = m.error
    const streamed = streamedMessages.has(msg.id)
    if (!streamed) onTurnActivity()
    const content: any[] = Array.isArray(msg.content) ? msg.content : []
    content.forEach((b, i) => {
      if (b.type === 'tool_use') startTool(b.id, b.name, b.input)
      else if (!streamed && b.type === 'text' && b.text) emit({ type: 'text', id: `${msg.id ?? `m${++seq}`}:a${i}`, text: b.text })
    })
    if (msg.error || m.error) lastStderr = String(msg.error ?? m.error)
  }

  /** A message of a sub-agent: what it says and thinks, and its tool calls and their results. Never partial. */
  function onSubagentMessage(m: any, scope: string) {
    if (m.type === 'user') return onToolResults(m)
    if (m.type !== 'assistant') return
    const msg = m.message ?? {}
    const content: any[] = Array.isArray(msg.content) ? msg.content : []
    content.forEach((b, i) => {
      // Each line carries its own uuid; the message id repeats across the blocks of one message.
      const id = `${scope}:${m.uuid ?? msg.id ?? ++seq}:${i}`
      if (b.type === 'tool_use') startTool(b.id, b.name, b.input, scope)
      else if (b.type === 'text' && b.text) emit({ type: 'text', id, text: b.text, agent: scope })
      else if (b.type === 'thinking' && b.thinking) {
        emit({ type: 'thinking-delta', id, text: b.thinking, agent: scope })
        emit({ type: 'thinking-end', id, agent: scope })
      }
    })
  }

  /** Tool results come back as a user message. */
  function onUser(m: any) {
    if (m.isReplay) { readMessages++; return }
    onToolResults(m)
  }

  function onToolResults(m: any) {
    const content: any[] = Array.isArray(m.message?.content) ? m.message.content : []
    for (const b of content) {
      if (b.type !== 'tool_result') continue
      const t = tools.get(b.tool_use_id)
      const text = resultText(b.content)
      const isError = b.is_error === true
      const extra = m.tool_use_result ?? m.toolUseResult
      const diff = patchDiff(extra?.structuredPatch) ?? (t?.shape.diff?.length ? t.shape.diff : undefined)
      let summary = t?.shape.summary
      let output: string | undefined
      if (t?.shape.tool === 'bash' || isError) output = clip(text)
      else if (isAgentTool(t?.name)) output = clip(agentReport(extra) ?? text) || undefined
      else if (t?.shape.tool === 'search' || t?.shape.tool === 'other' || t?.shape.tool === 'web') output = text ? clip(text) : undefined
      const images = resultImages(b.content)
      if (isError) summary = 'failed'
      else if (t?.shape.tool === 'bash' && (t.shape.background || /running in background with ID/i.test(text))) summary = 'in background'
      else if (t?.shape.tool === 'read' && images.length) summary = images.length === 1 ? 'image' : `${images.length} images`
      else if (t?.shape.tool === 'read') {
        const n = typeof extra?.file?.numLines === 'number' ? extra.file.numLines : (text ? text.split('\n').length : 0)
        summary = n ? `${n} lines` : undefined
      } else if (diff && t?.shape.tool === 'edit') summary = counts(diff)
      else if (diff && t?.shape.tool === 'write') summary = `+${diff.filter(l => l.kind === 'add').length}`
      const sub = subagents.get(b.tool_use_id)
      if (sub && !isError && (sub.background || extra?.status === 'async_launched')) summary = 'in background'
      // Bash has no exit field. A nonzero exit is always an error result whose envelope names it ("Exit code 1"), so a
      // plain foreground success is exit 0 (checked on 17,000 results of Claude Code 2.1, 2026-12-22). The exceptions
      // name themselves: a code read as an answer (grep's 1), and a test run whose failure a pipe or chain hid.
      // Never read a code from stdout, assistant prose or a background launch.
      const failure = isError && typeof extra === 'string' &&
        !/\b(?:interrupted|cancelled|canceled|timed? out|timeout|background)\b/i.test(extra)
        ? /^Error: Exit code ([1-9]\d{0,8})(?:\r?\n|$)/.exec(extra) : null
      const succeeded = !isError && extra?.interrupted === false && typeof extra.stdout === 'string' &&
        [extra.exitCode, extra.exit_code, extra.returnCodeInterpretation, extra.exitMeaning, extra.hiddenRunFailure, extra.timedOutAfterMs].every(x => x === undefined)
      const code = failure ? Number(failure[1]) : succeeded ? 0 : extra?.exitCode ?? extra?.exit_code
      const exited = t?.name === 'Bash' && !interrupted && !t.shape.background && content.length === 1 && summary !== 'in background' &&
        !extra?.interrupted && !extra?.backgroundTaskId && !extra?.background_task_id && !extra?.timedOut && !extra?.timed_out &&
        !extra?.partial && !extra?.signal && !extra?.cancelled && !extra?.canceled &&
        (extra?.status === undefined || extra.status === 'completed' || extra.status === 'exited') &&
        Number.isSafeInteger(code) && (!isError || code !== 0) &&
        (extra.exitCode === undefined || extra.exitCode === code) && (extra.exit_code === undefined || extra.exit_code === code)
      emit({ type: 'tool-end', id: b.tool_use_id, status: isError || exited && code !== 0 ? 'error' : 'ok', summary, output, diff,
        ...(exited ? { exitCode: code, final: true as const } : {}), ...(images.length ? { images } : {}), ...scoped(t?.scope) })
      // The main session changed folders. A sub-agent's switch moves only that sub-agent.
      if (!isError && !t?.scope && extra && typeof extra === 'object') worktreeMove(t?.name, extra)
      // A sub-agent that was waited for is done when its result is in; one in the background reports later.
      if (sub && (isError || !(sub.background || extra?.status === 'async_launched'))) {
        endSubagent(b.tool_use_id, isError ? (interrupted ? 'stopped' : 'error') : 'done')
      }
    }
  }

  /** EnterWorktree / ExitWorktree finished: their structured result says where the session is now. */
  function worktreeMove(name: string | undefined, extra: any) {
    const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
    if (name === 'EnterWorktree') {
      const path = str(extra.worktreePath)
      if (path) moveTo(path, str(extra.worktreeBranch))
    } else if (name === 'ExitWorktree') {
      const path = str(extra.restoredCwd) ?? str(extra.originalCwd)
      if (path) moveTo(path, null)
    }
  }

  /* ---------- background tasks ---------- */

  function showTask(id: string) {
    const task = tasks.get(id)
    if (ended || !task || task.shown || task.ended) return
    task.shown = true
    const tool = task.toolId ? tools.get(task.toolId) : undefined
    if (tool?.name === 'Bash') tool.shape.background = true
    emit({ type: 'task-start', id, kind: task.kind, title: task.title, ...(task.toolId ? { toolId: task.toolId } : {}) })
  }

  function finishTask(id: string, status: 'done' | 'error' | 'stopped', summary?: string) {
    const task = tasks.get(id)
    if (ended || !task || task.ended) return
    task.ended = true
    task.endedAt = Date.now()
    if (task.toolId) {
      const sub = subagents.get(task.toolId)
      if (sub?.background) endSubagent(task.toolId, status)
    }
    if (!task.shown) return
    emit({ type: 'task-end', id, status, ...(summary ? { summary } : {}) })
    if (!idle) return
    const what = task.kind === 'agent' ? 'Sub-agent' : task.kind === 'command' ? 'Background command' : 'Background task'
    const how = status === 'done' ? 'finished' : status === 'error' ? 'failed' : 'was stopped'
    finishedWhileIdle.push(`${what} ${how}: ${task.title}`)
    if (!runningTasks()) settle()
  }

  function onSystem(m: any) {
    switch (m.subtype) {
      case 'init':
        if (m.session_id) { sessionId = m.session_id; emit({ type: 'session', sessionId: m.session_id }) }
        // A resumed session that had moved into a worktree goes on there, wherever it was started.
        // Its `cwd` also follows a `cd` of its shell: a plain folder inside the project is no worktree.
        if (options.sessionId && typeof m.cwd === 'string') {
          const folder = resumedFolder(workdir, m.cwd)
          if (folder) moveTo(folder, null)
        }
        onTurnActivity()
        break
      case 'compact_boundary':
        // One the CLI makes by itself mid-turn is part of that turn.
        if (m.compact_metadata?.trigger === 'manual') emit({ type: 'compacted' })
        break
      case 'task_started': {
        const id = typeof m.task_id === 'string' ? m.task_id : ''
        // Ambient tasks are Claude Code's own housekeeping, not something the agent started.
        if (!id || m.ambient || tasks.get(id)?.shown) break
        const toolId = typeof m.tool_use_id === 'string' ? m.tool_use_id : undefined
        tasks.set(id, { toolId, kind: taskKind(m.task_type), title: String(m.description || 'Background task'), shown: false, ended: false })
        const sub = toolId ? subagents.get(toolId) : undefined
        if (sub) { sub.taskId = id; if (m.is_backgrounded) sub.background = true }
        if (m.is_backgrounded) showTask(id)
        break
      }
      case 'task_updated': {
        const id = typeof m.task_id === 'string' ? m.task_id : ''
        const task = tasks.get(id)
        const patch = m.patch ?? {}
        if (!task) break
        if (typeof patch.description === 'string' && patch.description && patch.description !== task.title) {
          task.title = patch.description
          if (task.shown && !task.ended) emit({ type: 'task-update', id, title: task.title })
        }
        if (patch.is_backgrounded === true) {
          // A command that outlived its timeout, or a sub-agent sent to the background.
          const sub = task.toolId ? subagents.get(task.toolId) : undefined
          if (sub) sub.background = true
          showTask(id)
        }
        // The notification right behind this says how it ended; this covers a task that never sends one.
        const done = taskEnd(patch.status)
        if (done) setTimeout(() => finishTask(id, done, typeof patch.error === 'string' ? patch.error : undefined), 500)
        break
      }
      case 'task_progress': {
        const task = tasks.get(m.task_id)
        if (!task?.shown || task.ended) break
        const activity = typeof m.summary === 'string' && m.summary ? m.summary : typeof m.last_tool_name === 'string' ? `Using ${m.last_tool_name}` : undefined
        if (activity) emit({ type: 'task-update', id: m.task_id, activity })
        break
      }
      case 'task_notification': {
        const id = typeof m.task_id === 'string' ? m.task_id : ''
        const done = taskEnd(m.status) ?? 'done'
        if (tasks.has(id)) finishTask(id, done, typeof m.summary === 'string' ? m.summary : undefined)
        else if (typeof m.tool_use_id === 'string') endSubagent(m.tool_use_id, done)
        break
      }
      case 'background_tasks_changed': {
        // The full list of what runs in the background. It can come just before the task's own
        // task_started (which names the tool call), so a task known only from here shows a moment later.
        for (const t of Array.isArray(m.tasks) ? m.tasks : []) {
          const id = typeof t?.task_id === 'string' ? t.task_id : ''
          if (!id) continue
          if (tasks.has(id)) { showTask(id); continue }
          const kind = taskKind(t.task_type)
          const title = String(t.description || 'Background task')
          setTimeout(() => {
            if (!tasks.has(id)) tasks.set(id, { kind, title, shown: false, ended: false })
            showTask(id)
          }, 300)
        }
        break
      }
    }
  }

  function onControlRequest(m: any) {
    const req = m.request ?? {}
    const requestId: string = m.request_id
    if (req.subtype === 'can_use_tool') {
      if (req.tool_name === 'AskUserQuestion') {
        const questions = parseQuestions(req.input)
        if (!questions.length) {
          send({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response: { behavior: 'deny', message: 'The question had no options to show. Ask it in plain text instead.' } } })
          return
        }
        // Kept with the approvals: an interrupted or ended run settles both the same way.
        pendingApprovals.set(requestId, {
          // Claude Code reads the answers from the tool's input: question text to answer, several joined with ", ".
          reply: answers => (Array.isArray(answers)
            ? { behavior: 'allow', updatedInput: { ...req.input, answers: Object.fromEntries(questions.map((q, i) => [q.question, (answers[i] ?? []).join(', ')])) } }
            : { behavior: 'deny', message: 'The user dismissed the question without answering. Go on without it, or ask in plain text.' }),
          stopped: { behavior: 'deny', message: 'The user stopped the run.' },
        })
        emit({ type: 'question', id: requestId, questions, ...(req.tool_use_id ? { toolId: req.tool_use_id } : {}) })
        return
      }
      pendingApprovals.set(requestId, {
        reply: allow => (allow === true
          ? { behavior: 'allow', updatedInput: req.input }
          : { behavior: 'deny', message: 'The user denied this request.' }),
        stopped: { behavior: 'deny', message: 'The user stopped the run.' },
      })
      emit({ type: 'approval', id: requestId, toolId: req.tool_use_id, ...approvalFor(req.tool_name, req.input, cwd) })
      return
    }
    if (req.subtype === 'elicitation') {
      onElicitation(requestId, req)
      return
    }
    send({ type: 'control_response', response: { subtype: 'error', request_id: requestId, error: `Unsupported control request: ${req.subtype}` } })
  }

  /**
   * An MCP server asks the user something (MCP elicitation), through Claude Code: a form becomes
   * questions, a link one question to confirm, an empty form an approval.
   */
  function onElicitation(requestId: string, req: any) {
    const server = String(req.display_name || req.mcp_server_name || 'An MCP server')
    const message = typeof req.message === 'string' ? req.message : ''
    const decline = { action: 'decline' }
    const respond = (response: unknown) => send({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response } })
    const title = `${server} asks`
    if (req.mode === 'url' && typeof req.url === 'string' && /^https?:\/\//i.test(req.url)) {
      pendingApprovals.set(requestId, { reply: a => (Array.isArray(a) ? { action: 'accept' } : decline), stopped: { action: 'cancel' } })
      emit({ type: 'question', id: requestId, title, message, questions: [elicitationLink(req.url)] })
      return
    }
    const form = req.mode === 'url' ? null : elicitationForm(req.requested_schema, req.property_order)
    if (!form) { respond(decline); return }
    if (!form.questions.length) {
      pendingApprovals.set(requestId, { reply: allow => (allow === true ? { action: 'accept', content: {} } : decline), stopped: { action: 'cancel' } })
      emit({ type: 'approval', id: requestId, title, command: message || server, reason: '', ask: { kind: 'other' } })
      return
    }
    pendingApprovals.set(requestId, {
      reply: a => (Array.isArray(a) ? { action: 'accept', content: form.content(a) } : decline),
      stopped: { action: 'cancel' },
    })
    emit({ type: 'question', id: requestId, title, message, questions: form.questions })
  }

  /** Ask Claude Code something outside the conversation; resolves with its answer, or null. */
  function controlRequest(request: Record<string, unknown>, timeoutMs = 5000): Promise<any> {
    if (ended || !transport) return Promise.resolve(null)
    const id = `mango-${request.subtype}-${++seq}`
    return new Promise((resolve) => {
      const timer = setTimeout(() => { requests.delete(id); resolve(null) }, timeoutMs)
      requests.set(id, (response) => { clearTimeout(timer); resolve(response) })
      send({ type: 'control_request', request_id: id, request })
    })
  }

  /** What `/context` shows, read without a turn; the reading goes out as a `context` event. */
  const readContext = () => controlRequest({ subtype: 'get_context_usage' }, 5000).then((r) => {
    const usage = r && claudeContext(r)
    if (usage && !ended) emit({ type: 'context', usage })
  })

  /** The turn finished while the CLI still runs: read the context window, then end. */
  const finishTurn = () => {
    if (ended || closing) return
    closing = true
    void readContext().finally(() => end('done'))
  }

  const stopTaskById = (taskId: string) =>
    send({ type: 'control_request', request_id: `mango-stop-${++seq}`, request: { subtype: 'stop_task', task_id: taskId } })

  function onLine(line: string) {
    if (ended) return
    let m: any
    try { m = JSON.parse(line) } catch { return }
    if (m.type === 'control_response') {
      const id = m.response?.request_id
      const resolve = requests.get(id)
      if (resolve) { requests.delete(id); resolve(m.response?.subtype === 'success' ? (m.response.response ?? {}) : null) }
      return
    }
    if (m.type === 'assistant' || m.type === 'result' || (m.type === 'stream_event' && m.event?.type === 'message_delta')) spending = true
    if (proc && (m.type === 'user' || m.type === 'assistant') && typeof m.uuid === 'string') proc.seen.add(m.uuid)
    // Sub-agent internals: whole messages whose parent is the Agent call that started the sub-agent.
    if (m.parent_tool_use_id) {
      if (announced.has(m.parent_tool_use_id)) onSubagentMessage(m, m.parent_tool_use_id)
      return
    }
    switch (m.type) {
      case 'system': onSystem(m); break
      case 'stream_event': onStreamEvent(m.event ?? {}); break
      case 'assistant': onAssistant(m); break
      case 'user': onUser(m); break
      case 'control_request': onControlRequest(m); break
      case 'control_cancel_request': {
        // Claude Code gave up waiting (the request timed out, or another client answered it).
        const id = typeof m.request_id === 'string' ? m.request_id : ''
        if (pendingApprovals.delete(id)) emit({ type: 'approval-cancelled', id })
        break
      }
      case 'result': {
        if (m.session_id) { sessionId = m.session_id; emit({ type: 'session', sessionId: m.session_id }) }
        // The CLI's total covers every turn its process took: this run's part is what came on top.
        // Against another provider Claude Code's cost is a guess from Anthropic's prices: none rather than a wrong one.
        const total = options.provider ? undefined : m.total_cost_usd
        if (proc && typeof total === 'number') proc.costUsd = total
        // Where it started is not known: no cost rather than the whole session's.
        const cost = typeof total === 'number' && spentBefore !== null ? Math.max(0, total - spentBefore) : undefined
        const spent = addClaudeUsage(runUsage, { ...m, total_cost_usd: cost })
        if (spent && spent !== runUsage) { runUsage = spent; emit({ type: 'usage', usage: spent }) }
        // A message it has not read yet would be answered next, unseen.
        cutShort = (interrupted || (!!m.is_error && PASSING_ERRORS.has(String(failedOn)))) && readMessages >= sentMessages && !isSlash(options.prompt)
        if (interrupted) end('stopped')
        // A steering message came too late for this answer: the CLI answers it next, in the same process.
        else if (readMessages < sentMessages && !m.is_error && (!m.subtype || m.subtype === 'success')) break
        else if (m.is_error || (m.subtype && m.subtype !== 'success')) {
          const raw = typeof m.result === 'string' && m.result ? m.result : Array.isArray(m.errors) ? m.errors.join('\n') : String(m.subtype ?? '')
          end('error', friendlyError(raw, options.provider))
        } else if (runningTasks()) {
          // Background work goes on, and Claude Code will answer it: stay open.
          idle = true
          emit({ type: 'answered' })
          void readContext()
        } else if ([...tasks.values()].some(t => t.shown && (t.endedAt ?? 0) >= requestStartedAt)) {
          // A task finished while this answer was being written: Claude Code may take it up next.
          idle = true
          finishedWhileIdle = []
          settle()
        } else finishTurn()
        break
      }
    }
  }

  const args = [
    '-p',
    '--output-format', 'stream-json',
    '--input-format', 'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--replay-user-messages',
    '--permission-prompt-tool', 'stdio',
    '--permission-mode', MODES[options.mode] ?? 'default',
  ]
  const model = options.model || 'default'
  const effort = options.effort || null
  // Mango's browser for this chat (tools that only read the page run without asking) and the user's
  // MCP servers, for this session only. Their secrets travel in the environment, not in `args`.
  const mcp = claudeMcp(options.mcpServers ?? [], options.browserMcp)
  args.push(...mcp.args)
  if (options.appendSystemPrompt) args.push('--append-system-prompt', options.appendSystemPrompt)
  /**
   * What a process was started with, and the conversation it holds: a later turn must share all of it. Not the
   * model and the effort, which a process can be asked to change (`canSwitch`), nor the folders it can read (`wake`).
   */
  const processKey = (session: string | null) => JSON.stringify([options.provider ?? '', cwd, args, mcp.env, session])
  const readDirs = options.readDirs ?? []
  const startArgs = [
    ...args,
    ...(model !== 'default' ? ['--model', model] : []),
    ...(effort ? ['--effort', effort] : []),
    ...(options.sessionId ? ['--resume', options.sessionId] : []),
    // Attachments live outside the project: let Claude Code read them without asking.
    ...readDirs.flatMap(dir => ['--add-dir', dir]),
  ]

  const handlers: SpawnHandlers = {
    onLine,
    onStderr: (l) => { if (l.trim()) lastStderr = l },
    onExit: (code) => {
      exited = true
      if (ended) return
      if (interrupted) end('stopped')
      else if (closing) end('done')
      else if (idle && code === 0) end('done')
      else end('error', friendlyError(lastStderr || `Claude Code exited with code ${code ?? 'unknown'} before finishing.`, options.provider))
    },
  }

  /**
   * What the session a new process resumes had spent. Asked along with the prompt, so nothing waits for it
   * (the CLI looks up the plan's limits first, over the network): the total is the one from before this run
   * only while the model has answered nothing.
   */
  const askSpent = () => {
    requests.set('mango-spent', (r) => {
      const total = r?.session?.total_cost_usd
      if (!spending && typeof total === 'number') spentBefore = total
    })
    send({ type: 'control_request', request_id: 'mango-spent', request: { subtype: 'get_usage', skip_behaviors: true } })
  }

  const sendPrompt = () => {
    // A slash command is not echoed back when the CLI reads it: counting it would wait forever.
    if (!isSlash(options.prompt)) sentMessages++
    send({ type: 'user', message: { role: 'user', content: userContent(options) } })
    if (!ended && !interrupted && !isCompact(options.prompt)) options.onSteerReady?.()
  }

  const start = () => {
    // Its output goes through `handlers`, which the keeper and then the next run put their own in.
    const p = { handlers, readDirs, model, effort, seen: new Set<string>(), costUsd: 0, wakes: startsTurn }
    options.spawn(startArgs, {
      onLine: line => p.handlers.onLine(line),
      onStderr: line => p.handlers.onStderr?.(line),
      onExit: code => p.handlers.onExit?.(code),
    }, Object.keys(mcp.env).length ? mcp.env : undefined).then((t) => {
      transport = t
      if (ended) { t.kill().catch(() => {}); return }
      proc = Object.assign(p, { transport: t })
      // Ask for sub-agents' text and thinking, not only their tool calls. A CLI that does not know
      // the option ignores it (and the answer is not waited for).
      send({ type: 'control_request', request_id: 'mango-init', request: { subtype: 'initialize', forwardSubagentText: true } })
      if (options.sessionId && !options.provider) askSpent()
      // Asked before the prompt: an idle CLI answers at once, so the window is known from the
      // first request of a turn that may run for a long time (mid-turn, it waits for the answer).
      if (options.needContext) void readContext()
      sendPrompt()
    }).catch((err) => {
      end('error', err instanceof Error ? err.message : String(err))
    })
  }

  let grantedDirs = new Set(readDirs)
  const kept = options.keeper?.take(processKey(options.sessionId), p => canSwitch(p, model, effort))
  if (!kept) start()
  else {
    const { readTranscript, sessionId: session } = options
    const missed = async () => !!readTranscript && !!session && missedMessages(kept, maxBytes => readTranscript(session, maxBytes))
    void wake(kept, { mode: MODES[options.mode] ?? 'default', model, effort, readDirs }, missed).then((awake) => {
      if (!awake || ended || interrupted) kept.transport.kill().catch(() => {})
      if (ended) return
      if (interrupted) return end('stopped')
      if (!awake) return start()
      kept.handlers = handlers
      proc = kept
      transport = kept.transport
      spentBefore = kept.costUsd
      grantedDirs = new Set(kept.readDirs)
      if (options.needContext) void readContext()
      sendPrompt()
    })
  }

  return {
    async steer(input) {
      // A message reading files from a folder not opened yet waits for the next turn, which opens it.
      if (ended || closing || interrupted || !transport || (input.readDirs ?? []).some(d => !grantedDirs.has(d))) return false
      // A command runs as a turn of its own, not in the middle of this one; nothing is read while the conversation is compacted.
      if (isSlash(input.prompt) || isCompact(options.prompt)) return false
      // Waiting on background tasks: the message starts the next turn, which the caller already shows as one.
      if (idle) { idle = false; finishedWhileIdle = []; clearTimeout(settleTimer) }
      sentMessages++
      await send({ type: 'user', message: { role: 'user', content: userContent(input) } })
      return true
    },
    respondApproval(id, allow) {
      decide(id, allow)
    },
    answerQuestion(id, answers) {
      decide(id, answers)
    },
    interrupt() {
      // A run that is closing has finished its turn: it ends in a moment by itself.
      if (ended || closing || interrupted) return
      interrupted = true
      for (const [id, pending] of pendingApprovals) {
        send({ type: 'control_response', response: { subtype: 'success', request_id: id, response: pending.stopped } })
      }
      // Stop means everything: the commands and sub-agents left running in the background too.
      for (const [id, task] of tasks) if (task.shown && !task.ended) stopTaskById(id)
      if (idle) {
        // No turn to interrupt: the run was only waiting on those tasks.
        end('stopped')
        const t = transport
        setTimeout(() => t?.kill().catch(() => {}), 5000)
        return
      }
      send({ type: 'control_request', request_id: `interrupt-${Date.now()}`, request: { subtype: 'interrupt' } })
      // If the CLI does not wind down by itself, stop it.
      killTimer = setTimeout(() => {
        transport?.kill().catch(() => {})
        end('stopped')
      }, 4000)
    },
    wrapUp() {
      // Only while the answer is in and the run merely waits on background work.
      if (ended || closing || interrupted || !idle) return
      for (const [id, task] of tasks) {
        if (!task.shown || task.ended) continue
        stopTaskById(id)
        finishTask(id, 'stopped')
      }
      end('done')
      // The answer stands: whatever Claude Code would say about the stopped tasks is not waited for.
      const t = transport
      setTimeout(() => t?.kill().catch(() => {}), 5000)
    },
    stopTask(id) {
      if (ended) return
      const taskId = tasks.has(id) ? id : subagents.get(id)?.taskId
      if (taskId) stopTaskById(taskId)
    },
    async taskOutput(id) {
      const r = await controlRequest({ subtype: 'get_task_output', task_id: id })
      if (!r) return null
      const text = [r.output, r.content, r.text, r.tail].find(v => typeof v === 'string')
      return typeof text === 'string' ? text : null
    },
  }
}

/**
 * The effort Claude Code runs a model at when none is chosen, from its `get_settings` answer:
 * the per-model setting (keyed by the resolved model id), else the global one, else what it
 * reports as applied for the model it would start with. Unknown for any other model.
 */
function defaultEffortFor(resolved: string | undefined, settings: any, efforts: string[]): string | undefined {
  if (!resolved || !efforts.length) return undefined
  const level = settings?.effective?.modelSettings?.[resolved]?.effortLevel
    ?? settings?.effective?.effortLevel
    ?? (settings?.applied?.model === resolved ? settings.applied.effort : undefined)
  return typeof level === 'string' && efforts.includes(level) ? level : undefined
}

/** The id a listed model runs as: an alias (`opus`) says which one it stands for now. */
const resolvedId = (m: any): string => String(m.resolvedModel ?? m.value)

/** A version Claude Code lists by its full id. The others are aliases, each the latest of its family. */
const isPinned = (m: any) => m.value.startsWith('claude-')

/**
 * Claude Code's `initialize` models and `get_settings` answer (null: none) as the picker's list: "Default", the aliases as
 * the CLI orders them, then the pinned versions, the newest first. `efforts`: the default levels that were asked for, by id.
 *
 * The CLI describes "Default" by the account's own model, also where the project's settings name another: `applied.model`
 * is the one that really runs. When that is unknown or not listed, `runs` stays out.
 */
export function claudeModels(list: any[], settings: any, efforts = new Map<string, string>()): AgentModel[] {
  const all = list.filter(x => typeof x?.value === 'string')
  const listed = (x: any): AgentModel => {
    const levels: string[] = x.supportsEffort && Array.isArray(x.supportedEffortLevels) ? x.supportedEffortLevels.map(String) : []
    const defaultEffort = defaultEffortFor(resolvedId(x), settings, levels) ?? efforts.get(x.value)
    return { id: x.value, label: String(x.displayName ?? x.value), hint: x.description || undefined, efforts: levels, defaultEffort }
  }
  const aliases = all.filter(x => x.value !== 'default' && !isPinned(x))
  const pinned = all.filter(isPinned)
  const models = [...aliases.map(listed), ...pinned.map(listed).sort(byVersion)]
  const own = all.find(x => x.value === 'default')
  if (!own) return models
  const applied = settings?.applied?.model
  const running = applied ? [...aliases, ...pinned].find(x => resolvedId(x) === applied) : undefined
  const { label, hint, efforts: levels, defaultEffort } = listed(running ?? own)
  const about = !applied || applied === resolvedId(own) ? own.description
    : running ? [label, hint].filter(Boolean).join(' · ') : modelTitle(String(applied))
  return [
    { id: 'default', label: 'Default', hint: about ? `Claude Code's choice: ${about}` : undefined, efforts: levels, defaultEffort, ...(running ? { runs: running.value } : {}) },
    ...models,
  ]
}

/** How long the CLI may stay silent when asked for a default effort: it answers in milliseconds, or not at all. */
const EFFORT_WAIT_MS = 1000

/**
 * Claude Code's own model list: the `initialize` control request answers with every
 * model the account can use and the effort levels each accepts, and `get_settings`
 * with the model that runs by default and its effort. No prompt is sent.
 *
 * The effort the other aliases run at by default is known once the process is switched to each. Pinned
 * versions are left out: the CLI checks those with the API first, a second for each.
 */
function listModels(spawn: SpawnFn): Promise<AgentModel[]> {
  return new Promise((resolve, reject) => {
    let transport: AgentTransport | null = null
    let done = false
    let list: any[] | null = null
    let settings: any = null
    let silence: ReturnType<typeof setTimeout> | undefined
    const efforts = new Map<string, string>()
    const waiting = new Map<string, (answer: any) => void>()
    /** What is known by now is the list: one without defaults beats none (an older CLI may not answer get_settings). */
    const finish = (why?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      clearTimeout(silence)
      transport?.kill().catch(() => {})
      if (list) resolve(claudeModels(list, settings, efforts))
      else reject(new Error(why ?? 'Claude Code did not list its models.'))
    }
    const timer = setTimeout(() => finish('Claude Code took too long to list its models.'), 30_000)
    let written: Promise<unknown> = Promise.resolve()
    /** The answer to one control request, null when the CLI refuses it. */
    const ask = (request: Record<string, unknown>) => new Promise<any>((answer) => {
      const id = `mango-models-${waiting.size}`
      waiting.set(id, answer)
      written = written.then(() => transport?.write(JSON.stringify({ type: 'control_request', request_id: id, request }))).catch(() => {})
    })

    async function askEfforts() {
      const unknown = list!.filter(x => typeof x?.value === 'string' && x.value !== 'default' && !isPinned(x) && x.supportsEffort
        && !defaultEffortFor(resolvedId(x), settings, x.supportedEffortLevels ?? []))
      for (const x of unknown) {
        clearTimeout(silence)
        silence = setTimeout(() => finish(), EFFORT_WAIT_MS)
        // One after the other: settings asked for together with the switch still tell of the model before it.
        if (!await ask({ subtype: 'set_model', model: x.value })) return
        const applied = (await ask({ subtype: 'get_settings' }))?.applied
        if (applied?.model === resolvedId(x) && x.supportedEffortLevels?.includes(applied.effort)) efforts.set(x.value, applied.effort)
      }
    }

    spawn(['-p', '--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose'], {
      onLine(line) {
        let m: any
        try { m = JSON.parse(line) } catch { return }
        if (m?.type !== 'control_response') return
        waiting.get(m.response?.request_id)?.(m.response.subtype === 'success' ? (m.response.response ?? {}) : null)
      },
      onExit: () => finish('Claude Code exited before listing its models.'),
    }).then(async (t) => {
      transport = t
      if (done) { t.kill().catch(() => {}); return }
      const models = ask({ subtype: 'initialize' }).then((r) => {
        if (Array.isArray(r?.models)) list = r.models
        else finish()
      })
      const current = ask({ subtype: 'get_settings' }).then((r) => { settings = r })
      await Promise.all([models, current])
      // A CLI too old to say what it runs is not asked for more.
      if (!done && settings?.applied?.model) await askEfforts()
      finish()
    }).catch(err => finish(err instanceof Error ? err.message : String(err)))
  })
}

/**
 * Commands Mango does not offer: the composer's own chips set model and effort, `/clear` is
 * Mango's (a new conversation in the same chat), and the rest only change the terminal UI
 * or are internal plumbing.
 */
const HIDDEN_COMMANDS = new Set([
  'clear', 'model', 'effort', 'fast', 'color', 'focus', 'heapdump', 'config', 'rename', 'exit',
  'workflow-launch-exec',
])

/** A command's description, without the "(user)" source tag or "(plugin)" prefix Claude Code adds. */
const commandDescription = (raw: unknown) =>
  typeof raw === 'string'
    ? raw.replace(/\s*\((user|project|plugin|bundled|dynamic workflow)\)\s*$/i, '').replace(/^\([\w.:-]+\)\s*/, '').trim()
    : ''

/**
 * The slash commands Claude Code runs in this project: its built-ins that work without the
 * terminal UI, the user's and the project's commands, and skills. Read from the `initialize`
 * answer; no prompt is sent.
 */
function listCommands(spawn: SpawnFn): Promise<AgentCommand[]> {
  return new Promise((resolve, reject) => {
    let transport: AgentTransport | null = null
    let done = false
    const finish = (commands: AgentCommand[] | null, why?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      transport?.kill().catch(() => {})
      if (commands) resolve(commands)
      else reject(new Error(why ?? 'Claude Code did not list its commands.'))
    }
    const timer = setTimeout(() => finish(null, 'Claude Code took too long to list its commands.'), 30_000)
    spawn(['-p', '--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose'], {
      onLine(line) {
        let m: any
        try { m = JSON.parse(line) } catch { return }
        if (m?.type !== 'control_response' || m.response?.request_id !== 'mango-commands') return
        const list = m.response?.response?.commands
        if (!Array.isArray(list)) return finish(null)
        const out: AgentCommand[] = []
        for (const c of list) {
          const name = typeof c?.name === 'string' ? c.name : ''
          const description = commandDescription(c.description)
          if (!name || name.startsWith('_') || HIDDEN_COMMANDS.has(name) || /^\(removed\)|^renamed to/i.test(description)) continue
          if (out.some(o => o.name === name)) continue
          out.push({
            name,
            ...(description ? { description } : {}),
            ...(typeof c.argumentHint === 'string' && c.argumentHint ? { argumentHint: c.argumentHint } : {}),
            ...(Array.isArray(c.aliases) && c.aliases.length ? { aliases: c.aliases.map(String) } : {}),
          })
        }
        finish(out)
      },
      onExit: () => finish(null, 'Claude Code exited before listing its commands.'),
    }).then((t) => {
      transport = t
      if (done) { t.kill().catch(() => {}); return }
      t.write(JSON.stringify({ type: 'control_request', request_id: 'mango-commands', request: { subtype: 'initialize' } })).catch(() => {})
    }).catch(err => finish(null, err instanceof Error ? err.message : String(err)))
  })
}

/** "max" → "Max", "team_premium" → "Team premium". */
const planName = (raw: unknown): string | null =>
  typeof raw === 'string' && raw ? raw.charAt(0).toUpperCase() + raw.slice(1).replace(/_/g, ' ') : null

const resetTime = (raw: unknown): number | null => {
  const t = typeof raw === 'string' ? Date.parse(raw) : Number.NaN
  return Number.isFinite(t) ? t : null
}

const clampPercent = (n: unknown): number | null =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null

/** The `rate_limits` of a `get_usage` answer → windows, 5-hour first. */
export function claudeUsageWindows(limits: any): UsageWindow[] {
  const out: UsageWindow[] = []
  const add = (id: string, label: string, percent: unknown, resets: unknown) => {
    const p = clampPercent(percent)
    if (p !== null && !out.some(w => w.id === id)) out.push({ id, label, percent: p, resetsAt: resetTime(resets) })
  }
  // Newer CLIs list every limit that applies to the plan, with per-model weekly limits named.
  if (Array.isArray(limits?.limits)) {
    for (const l of limits.limits) {
      const model = l?.scope?.model?.display_name
      if (l?.kind === 'session') add('five-hour', '5-hour', l.percent, l.resets_at)
      else if (l?.kind === 'weekly_all') add('weekly', 'Weekly', l.percent, l.resets_at)
      else if (l?.group === 'weekly' && typeof model === 'string' && model) add(`weekly:${model.toLowerCase()}`, `Weekly · ${model}`, l.percent, l.resets_at)
    }
  }
  // The fixed fields every version sends; they fill in whatever the list did not cover.
  const fixed: Array<[string, string, string]> = [
    ['five_hour', 'five-hour', '5-hour'],
    ['seven_day', 'weekly', 'Weekly'],
    ['seven_day_opus', 'weekly:opus', 'Weekly · Opus'],
    ['seven_day_sonnet', 'weekly:sonnet', 'Weekly · Sonnet'],
  ]
  for (const [key, id, label] of fixed) {
    const w = limits?.[key]
    if (w) add(id, label, w.utilization, w.resets_at)
  }
  const rank = (w: UsageWindow) => (w.id === 'five-hour' ? 0 : w.id === 'weekly' ? 1 : 2)
  return out.sort((a, b) => rank(a) - rank(b))
}

/**
 * The plan's usage limits: the `get_usage` control request answers with what `/usage`
 * shows (the 5-hour session, the week, per-model weekly limits). No prompt is sent.
 */
function readUsage(spawn: SpawnFn): Promise<AgentUsage> {
  return new Promise((resolve, reject) => {
    let transport: AgentTransport | null = null
    let done = false
    const finish = (usage: AgentUsage | null, why?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      transport?.kill().catch(() => {})
      if (usage) resolve(usage)
      else reject(new Error(why ?? 'Claude Code did not report its usage.'))
    }
    const timer = setTimeout(() => finish(null, 'Claude Code took too long to report its usage.'), 30_000)
    spawn(['-p', '--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose'], {
      onLine(line) {
        let m: any
        try { m = JSON.parse(line) } catch { return }
        if (m?.type !== 'control_response' || m.response?.request_id !== 'mango-usage') return
        if (m.response.subtype !== 'success') {
          const unsupported = m.response.error_code === 'unsupported_request' || /unsupported/i.test(String(m.response.error ?? ''))
          return finish(null, unsupported ? 'This version of Claude Code cannot report usage. Update it to see its limits.' : String(m.response.error || 'Claude Code did not report its usage.'))
        }
        const r = m.response.response ?? {}
        const plan = planName(r.subscription_type)
        const windows = r.rate_limits_available === false ? [] : claudeUsageWindows(r.rate_limits)
        finish({
          plan,
          windows,
          note: windows.length ? undefined : plan ? 'Claude Code reported no limits for this plan.' : 'No plan limits: Claude Code is not signed in with a Claude subscription (an API key is billed per token).',
        })
      },
      onExit: () => finish(null, 'Claude Code exited before reporting its usage.'),
    }).then((t) => {
      transport = t
      if (done) { t.kill().catch(() => {}); return }
      t.write(JSON.stringify({ type: 'control_request', request_id: 'mango-usage', request: { subtype: 'get_usage' } })).catch(() => {})
    }).catch(err => finish(null, err instanceof Error ? err.message : String(err)))
  })
}

/**
 * What `/context` shows for a conversation, without a turn: Claude Code resumes the session,
 * answers `get_context_usage` and is stopped. No message is sent, so nothing is added to the
 * conversation (Claude Code may note its own bookkeeping in the session file).
 */
function readContext(spawn: SpawnFn, sessionId: string, model: string): Promise<ContextUsage> {
  return new Promise((resolve, reject) => {
    let transport: AgentTransport | null = null
    let done = false
    const finish = (usage: ContextUsage | null, why?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      transport?.kill().catch(() => {})
      if (usage) resolve(usage)
      else reject(new Error(why ?? 'Claude Code did not report the context window.'))
    }
    const timer = setTimeout(() => finish(null, 'Claude Code took too long to report the context window.'), 30_000)
    const args = ['-p', '--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose', '--resume', sessionId]
    if (model && model !== 'default') args.push('--model', model)
    spawn(args, {
      onLine(line) {
        let m: any
        try { m = JSON.parse(line) } catch { return }
        if (m?.type !== 'control_response' || m.response?.request_id !== 'mango-context') return
        if (m.response.subtype !== 'success') return finish(null, String(m.response.error || 'Claude Code did not report the context window.'))
        finish(claudeContext(m.response.response), 'Claude Code reported no context window.')
      },
      onExit: () => finish(null, 'Claude Code exited before reporting the context window.'),
    }).then((t) => {
      transport = t
      if (done) { t.kill().catch(() => {}); return }
      t.write(JSON.stringify({ type: 'control_request', request_id: 'mango-context', request: { subtype: 'get_context_usage' } })).catch(() => {})
    }).catch(err => finish(null, err instanceof Error ? err.message : String(err)))
  })
}

export const claudeAdapter: AgentAdapter = { id: 'claude', run, listModels, readUsage, readContext, listCommands }
export default claudeAdapter
