import { watch } from 'vue'
import type { AgentCommand, AgentId, AgentModel, Attachment, CliAgentId, Message, Part, QuestionAnswers, Thread } from '~/types/chat'
import { AGENTS, awaitsUser, cliOf, isProvider } from '~/types/chat'
import type { AgentAdapter, AgentEvent, AgentMcpServer, AgentRun, AgentRunOptions, AgentTransport, ApprovalAsk, AgentUsage, ContextUsage, SpawnFn, SpawnHandlers, ToolImage, TurnUsage } from '~/agents/types'
import type { useThreads } from '~/stores/threads'
import type { EnvRemote } from '~/types/ipc'
import { call, isTauri, on } from '~/composables/useBackend'
import { runMockAgent } from '~/utils/mockAgent'
import { formatTokens, mergeCache, mergeContext } from '~/agents/context'
import { cacheOwner } from '~/utils/idleCompaction'
import { KeptProcesses, type KeptFor } from '~/agents/keeper'
import { forAgent, forRemoteAgent, makeThumb, type DroppedAttachment } from '~/utils/attachments'
import { envPath, parseEnvPath } from '~/utils/envPath'
import { mcpServersForRun } from '~/utils/mcpServers'
import { screenFinder } from '~/agents/screen'
import { resolveIn, worktreeCommands } from '~/agents/workdir'
import { t } from '~/i18n'
import { pluginToolsFor } from '~/plugin-host/agentToolCalls'
import { emitAgentEvent, pluginMcpFor, pluginSystemPrompt } from '~/plugin-host/registry'
import type { RuleDecision } from '~/utils/approvalRules'
import { inspectAsk } from '~/utils/approvalInspect'
import { relayRun, type RelayCursor, type RelayRun } from '~/agents/relay'
import { startChatRun, stillHeld, stopChatRun } from '~/agents/chatRun'
import { computerId } from '~/utils/remoteRuns'
import { flushHistory } from '~/utils/chatHistory'
import { enforcesReadOnly } from '~/utils/runCapabilities'
import { useWorkspace } from '~/stores/workspace'
import { canDelegate } from '~/utils/chatOrchestrator'
import { useAgentCalls } from '~/stores/agentCalls'
import { useProviders } from '~/stores/providers'
import { useOrchestrator } from '~/stores/orchestrator'
import { useSlices } from '~/stores/slices'

/**
 * Runs agent turns for threads: picks the adapter, bridges its CLI process to
 * the Rust backend, and turns AgentEvents into message parts on the thread.
 */
type Store = ReturnType<typeof useThreads>

const adapters: Record<CliAgentId, () => Promise<AgentAdapter>> = {
  claude: () => import('~/agents/claude').then(m => m.claudeAdapter),
  codex: () => import('~/agents/codex').then(m => m.codexAdapter),
  opencode: () => import('~/agents/opencode').then(m => m.opencodeAdapter),
}
/** The adapter of the CLI an agent runs: a provider's is Claude Code's. */
const adapterFor = (agent: AgentId) => adapters[cliOf(agent)]()

/** Rules follow the mode the CLI actually started in. Picker changes only apply next turn. */
export function approvalMode(thread: Thread) {
  return runs.get(thread.id)?.mode ?? thread.mode
}

/** Resolve whole-file writes and redirects against the file system, including in an environment.
 * A missing answer or a link leaves the request for the user. Recheck when settling a waiting card. */
async function inspectApproval(store: Store, threadId: string, ask: ApprovalAsk, folder?: string): Promise<{ ask: ApprovalAsk; decision: RuleDecision | null }> {
  const thread = store.byId(threadId)
  if (!thread) return { ask: { kind: 'other' }, decision: null }
  const root = folder ?? store.workdirFor(threadId) ?? thread.projectPath
  return inspectAsk(ask, {
    mode: approvalMode(thread),
    sets: useWorkspace().rulesFor(thread.projectPath),
    cwd: placeOf(root).cwd,
    inside: paths => call('fs_inside', { root, paths }),
  })
}

export async function ruleDecision(store: Store, threadId: string, ask: ApprovalAsk) {
  return (await inspectApproval(store, threadId, ask)).decision
}

interface LiveRun { mode: Thread['mode']; run: AgentRun; relay?: RelayRun }

/** Live runs by thread id (not persisted: a run dies with the app). */
const runs = new Map<string, LiveRun>()
/** Turns still getting ready to start their CLI, by thread id: stopping one, or a newer one, takes it out. */
const starting = new Map<string, symbol>()

/** CLI processes waiting for their chat's next message. */
const kept = new KeptProcesses()
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => kept.killAll())

/**
 * End the CLI processes kept for chats between turns, before something they must not outlive (their
 * folder going away, a sign-out, an update). A chat's next message starts a new one.
 */
export const releaseAgents = (which: (p: KeptFor) => boolean) => kept.release(which)

/** What tells whether a chat went on without the process kept for it: its last reply. */
const lastReply = (t: Thread) => t.messages.findLast(m => m.role === 'agent')?.id ?? ''

export const isRunning = (threadId: string) => runs.has(threadId)

export function respondApproval(threadId: string, approvalId: string, allow: boolean) {
  runs.get(threadId)?.run.respondApproval(approvalId, allow)
}

export function answerQuestion(threadId: string, questionId: string, answers: QuestionAnswers | null) {
  runs.get(threadId)?.run.answerQuestion?.(questionId, answers)
}

export function interruptRun(threadId: string): boolean {
  const live = runs.get(threadId)
  if (!live) starting.delete(threadId)
  live?.run.interrupt()
  return !!live
}

/** Whether the chat's turn runs in its environment by itself: it goes on without this window. */
export const runsAlone = (threadId: string) => !!runs.get(threadId)?.relay

/** Stop following a turn that runs by itself; it goes on, and any device takes it up again (`Thread.run`). */
export function leaveRun(threadId: string) {
  runs.get(threadId)?.relay?.leave()
}

/** End a run that has answered and only waits on background work: that work stops, the turn ends done (`AgentRun.wrapUp`). */
export function wrapUpRun(threadId: string) {
  runs.get(threadId)?.run.wrapUp?.()
}

/** How the simulated agent (browser preview) answers for its own background tasks. */
export const simulatedTasks = new Map<string, { stop(id: string): void; output(id: string): Promise<string | null> }>()

/** Stop one background task or sub-agent of the chat's run (the id of its task or of the call that started it). */
export function stopTask(threadId: string, id: string) {
  const run = runs.get(threadId)?.run
  if (run) run.stopTask?.(id)
  else simulatedTasks.get(threadId)?.stop(id)
}

/** The end of a background command's output, or null when there is none to read. */
export function readTaskOutput(threadId: string, id: string): Promise<string | null> {
  const run = runs.get(threadId)?.run
  if (run) return run.taskOutput?.(id) ?? Promise.resolve(null)
  return simulatedTasks.get(threadId)?.output(id) ?? Promise.resolve(null)
}

/* ------------------------------------------------------------------ */
/* Process bridge: one set of global listeners, dispatched by process id */
/* ------------------------------------------------------------------ */

const handlers = new Map<string, SpawnHandlers>()
/** Output that arrived before `agent_spawn` returned the id to register under. */
const backlog = new Map<string, Array<(h: SpawnHandlers) => void>>()
/** How long an ended process waits to be registered. Every window hears of every process: one of another window never is, and what it printed may hold a secret. */
const UNCLAIMED_MS = 60_000
let listening: Promise<void> | null = null

function dispatch(id: string, deliver: (h: SpawnHandlers) => void) {
  const h = handlers.get(id)
  if (h) deliver(h)
  else {
    if (!backlog.has(id)) backlog.set(id, [])
    backlog.get(id)!.push(deliver)
  }
}

export function ensureListening() {
  listening ??= Promise.all([
    on('agent://stdout', e => dispatch(e.id, h => h.onLine(e.line))),
    on('agent://stderr', e => dispatch(e.id, h => h.onStderr?.(e.line))),
    on('agent://exit', (e) => {
      dispatch(e.id, (h) => { h.onExit?.(e.code); handlers.delete(e.id) })
      if (backlog.has(e.id)) setTimeout(() => backlog.delete(e.id), UNCLAIMED_MS)
    }),
    on('agent://connection', e => dispatch(e.id, h => h.onConnection?.(e.state))),
  ]).then(() => {})
  return listening
}

/**
 * Where the agent's CLI runs for a project: `cwd` is the folder the adapter sees. A remote
 * project (`env://…`) runs inside its instance, in the folder there.
 */
function placeOf(projectPath: string) {
  const loc = parseEnvPath(projectPath)
  return loc
    ? { cwd: loc.dir, remote: { hostId: loc.hostId, instance: loc.instance } }
    : { cwd: projectPath, remote: null }
}

/**
 * `onConnection`: a remote run lost its connection or has it back (the run goes on meanwhile);
 * the runner shows it, whether or not the adapter cares.
 */
function spawnFor(agent: AgentId, projectPath: string, onConnection?: (state: 'lost' | 'back') => void): SpawnFn {
  return spawnAt(agent, placeOf(projectPath), onConnection)
}

/** `spawnFor` with the place given: an empty `cwd` is the agent's home, here or in `remote`. */
function spawnAt(agent: AgentId, { cwd, remote }: { cwd: string; remote: EnvRemote | null }, onConnection?: (state: 'lost' | 'back') => void): SpawnFn {
  return async (args, given, env) => {
    await ensureListening()
    return follow(await call('agent_spawn', { agent, args, cwd, env: env ?? null, ...(remote ? { remote } : {}) }), given, onConnection)
  }
}

/** Hand the events of process `id` to `given`, those that came already first. */
function follow(id: string, given: SpawnHandlers, onConnection?: (state: 'lost' | 'back') => void): AgentTransport {
  const h: SpawnHandlers = onConnection
    ? {
        onLine: line => given.onLine(line),
        onStderr: line => given.onStderr?.(line),
        onExit: code => given.onExit?.(code),
        onConnection: (state) => { given.onConnection?.(state); onConnection(state) },
      }
    : given
  handlers.set(id, h)
  for (const deliver of backlog.get(id) ?? []) deliver(h)
  backlog.delete(id)
  return {
    write: line => call('agent_write', { id, data: `${line}\n` }),
    closeStdin: () => call('agent_close_stdin', { id }),
    kill: () => call('agent_kill', { id }),
  }
}

/**
 * The models the agent's CLI offers where `cwd` runs (no turn is run): a remote project asks the CLI
 * inside its environment, which may be signed in to another account or plan than this computer's.
 * Null in the browser preview, which has no CLI, and when the adapter cannot list them.
 */
export async function listAgentModels(agent: AgentId, cwd: string): Promise<AgentModel[] | null> {
  // A provider's models are its own (`AGENTS`): Claude Code would list Anthropic's.
  if (!isTauri() || isProvider(agent)) return null
  const adapter = await adapterFor(agent)
  return adapter.listModels ? adapter.listModels(spawnFor(agent, cwd), placeOf(cwd).cwd) : null
}

/**
 * The slash commands the agent's CLI offers in the project at `cwd` (no turn is run).
 * Null in the browser preview, which has no CLI, and when the adapter has no list.
 */
export async function listAgentCommands(agent: AgentId, cwd: string): Promise<AgentCommand[] | null> {
  if (!isTauri()) return null
  const adapter = await adapterFor(agent)
  return adapter.listCommands ? adapter.listCommands(spawnFor(agent, cwd), placeOf(cwd).cwd) : null
}

/**
 * The plan's usage limits as the agent's CLI reports them (no turn is run; the CLI starts
 * in the home folder). With `remote`, the CLI inside that environment answers: it may be signed
 * in to another account or plan than this computer's. Rejects with a readable message when the
 * CLI cannot answer.
 */
export async function readAgentUsage(agent: AgentId, remote: EnvRemote | null = null): Promise<AgentUsage> {
  // Claude Code would describe the Anthropic account, not the provider's: `stores/usage` asks the provider.
  if (isProvider(agent)) throw new Error(t('chat.errors.usage', { agent: AGENTS[agent].name }))
  const adapter = await adapterFor(agent)
  if (!adapter.readUsage) throw new Error(t('chat.errors.usage', { agent }))
  // No folder: the agent's home, here or in the environment (`agent_spawn`).
  return adapter.readUsage(spawnAt(agent, { cwd: '', remote }))
}

/**
 * How full the conversation `sessionId` is, read in `workdir` (where its runs happen) without a
 * turn. Null in the browser preview and for agents that cannot say without one (Codex).
 */
export async function readAgentContext(agent: AgentId, workdir: string, sessionId: string, model: string): Promise<ContextUsage | null> {
  if (!isTauri()) return null
  const adapter = await adapterFor(agent)
  return adapter.readContext ? adapter.readContext(spawnFor(agent, workdir), sessionId, model) : null
}

/* ------------------------------------------------------------------ */
/* Images tools produce                                                */
/* ------------------------------------------------------------------ */

const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
/** More than this per tool call is noise in the chat. */
const MAX_TOOL_IMAGES = 8

/**
 * Keeps the images a tool produced: the bytes go to the attachment store (so the chat
 * history holds only a path and a small preview), then they appear on the tool's row.
 */
async function keepToolImages(store: Store, threadId: string, part: Extract<Part, { type: 'tool' }>, images: ToolImage[], workdir: string) {
  const { remote } = placeOf(workdir)
  for (const img of images) {
    if ((part.images?.length ?? 0) >= MAX_TOOL_IMAGES) return
    try {
      let info, data: string
      let environmentImage: string | undefined
      if (remote && img.path && !img.data) {
        const picture = await call('chat_image', { base: workdir, path: img.path })
        data = picture.data
        environmentImage = img.path
        info = await call('attachment_save', { name: `image-${Date.now().toString(36)}.${IMAGE_EXT[picture.mime] ?? 'png'}`, data })
      } else if (img.data) {
        const name = `image-${Date.now().toString(36)}.${IMAGE_EXT[img.mime] ?? 'png'}`
        info = await call('attachment_save', { name, data: img.data })
        data = img.data
      } else if (img.path) {
        info = await call('attachment_import', { path: img.path })
        data = await call('attachment_read', { path: info.path })
      } else continue
      const thumb = await makeThumb(info.mime, data)
      if (remote && !environmentImage) {
        environmentImage = await call('attachment_put_remote', { ...remote, path: info.path }).catch(() => undefined)
      }
      ;(part.images ??= []).push({ ...info, thumb, environmentImage })
      store.persist(threadId)
    } catch { /* an image that can't be kept is left out; the row still says what happened */ }
  }
}

/* ------------------------------------------------------------------ */
/* One turn                                                            */
/* ------------------------------------------------------------------ */

/**
 * Where a run writes: the chat's own agent messages, or a sub-agent's chat. A message the user
 * steers in mid-turn sits after the current one, and what the agent does from then on goes into
 * a new one below it; rows started earlier (a command still running) keep updating where they are.
 */
interface Target {
  threadId: string
  msgs: Message[]
  msg: Message
  ended?: boolean
  /** A run in an environment, followed again: the last of its lines this chat had. */
  seen?: number
}

function findIn<T extends Part['type']>(target: Target, type: T, id: string) {
  for (let i = target.msgs.length - 1; i >= 0; i--) {
    const part = target.msgs[i]!.parts.find(p => p.type === type && 'id' in p && p.id === id)
    if (part) return part as Extract<Part, { type: T }>
  }
  return undefined
}

/** A tool row by id, in the chat or any of its sub-agents' chats. */
function findTool(targets: Iterable<Target>, id: string) {
  for (const t of targets) {
    const part = findIn(t, 'tool', id)
    if (part) return part
  }
  return undefined
}

/** Close what a run left open in a chat: running rows fail, open approvals are cancelled. */
function settleParts(msgs: Message[], status: 'done' | 'error' | 'stopped') {
  for (const p of msgs.flatMap(m => m.parts)) {
    if (p.type === 'tool' && p.status === 'running') { p.status = 'error'; p.summary = status === 'stopped' ? 'stopped' : 'did not finish' }
    if ((p.type === 'approval' || p.type === 'question') && p.state === 'pending') p.state = 'cancelled'
    if (p.type === 'thinking' && p.seconds === 0) p.seconds = 1
  }
}

/** What a chat says once it was compacted (shown through `noticeText`). */
function compactedNote(idle: boolean, before = 0, after = 0) {
  const when = idle ? 'Compacted during a break' : 'Compacted'
  return before && after && after < before ? `${when}: ${formatTokens(before)} to ${formatTokens(after)} tokens.` : `${when}.`
}

/**
 * Whether the chat's Claude Code session was used since its last reply in Mango (in a terminal, say), or
 * cannot be read: Mango must not compact it by itself then.
 */
export async function sessionMovedOn(thread: Thread): Promise<boolean> {
  const asked = thread.messages.findLast(m => m.role === 'user')
  const reply = thread.messages.at(-1)
  if (!thread.sessionId || !asked || !reply) return true
  const ended = Math.max(reply.createdAt, asked.createdAt + (reply.elapsedMs ?? 0))
  try {
    const tail = await call('agent_transcript', { sessionId: thread.sessionId, maxBytes: 256 * 1024 })
    const { lastMessage } = await import('~/agents/claude')
    const last = tail && lastMessage(tail.lines)
    return !last || last.at > ended + 5000
  } catch {
    return true
  }
}

const TASK_END_SUMMARY = { done: 'finished', error: 'failed', stopped: 'stopped' } as const

/**
 * What a run gets for a message and its attachments. A `remote` run (the CLI is in a remote
 * environment) cannot read this computer's disk: pictures go inline, and every other file (or a
 * picture too large to send inline) is put into the environment first and named by its path
 * there. One that could not be put there stays behind and is listed in `dropped`.
 */
async function agentInput(text: string, files: Attachment[], remote: EnvRemote | null) {
  const read = (path: string) => call('attachment_read', { path })
  if (!files.length) return { prompt: text, images: [], readDirs: [] as string[], dropped: [] as DroppedAttachment[] }
  if (!remote) return { ...(await forAgent(text, files, read)), dropped: [] as DroppedAttachment[] }
  const put = (path: string) => call('attachment_put_remote', { ...remote, path })
  return { ...(await forRemoteAgent(text, files, read, put)), readDirs: [] as string[] }
}

/**
 * Mango's browser tools for a run in `threadId` (they belong to its top-level chat, whose
 * browser tab the agent drives). Undefined when they cannot be had: the run goes on without.
 */
async function browserToolsFor(store: Store, threadId: string) {
  const root = store.rootOf(threadId) ?? store.byId(threadId)
  if (!root) return undefined
  try {
    // A remote project's URL works inside its environment (the backend forwards it there).
    const mcp = await call('browser_mcp', { threadId: root.id, projectPath: root.projectPath })
    return mcp?.url && mcp.name ? { url: mcp.url, name: mcp.name, readOnlyTools: mcp.readOnlyTools ?? [] } : undefined
  } catch {
    return undefined
  }
}

/**
 * Mango's `mango-agents` server for a run of `thread` (its agent may ask other agents), when the user chose it
 * (Settings > Agents): only for a top-level chat that was not itself called, never for sub-agents. A remote project's
 * run reaches it inside its environment through a reverse SSH forward (as the browser tools do). Undefined otherwise,
 * or when it cannot be had: the run goes on without.
 */
async function agentsToolsFor(thread: Thread): Promise<AgentMcpServer | undefined> {
  const { agentCalls: agents, chatOrchestrator } = useWorkspace()
  const orchestrator = chatOrchestrator !== 'off' && canDelegate(thread)
  if ((!agents && !orchestrator) || thread.parentId || thread.callOf) return undefined
  try {
    const mcp = await call('agents_mcp', { agents, orchestrator, threadId: thread.id, client: cliOf(thread.agent), projectPath: thread.projectPath })
    if (!mcp?.url || !mcp.name) return undefined
    // Calls arrive as events this window answers.
    await useAgentCalls().listen()
    return { name: mcp.name, transport: 'http', url: mcp.url, headers: {}, timeoutSec: mcp.timeoutSec, readOnlyTools: mcp.readOnlyTools ?? [] }
  } catch {
    return undefined
  }
}

/**
 * The MCP servers the user added that apply to a run of `agent` in `projectPath` (a worktree's
 * chat counts as its project's). Read fresh each turn, so a change in Settings reaches the next
 * message. A list that can't be read leaves them out: the run goes on without.
 */
async function userMcpFor(agent: AgentId, projectPath: string) {
  try {
    return mcpServersForRun(await call('mcp_servers'), cliOf(agent), projectPath)
  } catch {
    return []
  }
}

const findScreen = screenFinder()

/**
 * The screenshot tool for a run in the remote environment of `projectPath`, when it has a desktop (`agents/screen.ts`).
 * Undefined on this computer.
 */
async function screenToolFor(projectPath: string): Promise<AgentMcpServer | undefined> {
  const env = parseEnvPath(projectPath)
  return env ? findScreen(`${env.hostId}/${env.instance}`, () => call('screen_tool', { projectPath })) : undefined
}

/** What a turn that runs by itself needs beside its message, or how to go on with one. */
export interface AloneOptions {
  carried?: number
  handoff?: true
  /** Go on with the chat's run (`Thread.run`), attached to as process `id`, whose output starts at `cursor`. */
  resume?: { id: string; cursor: RelayCursor }
}

/** The run's messages in a chat: from its first one on, the agent's. */
function targetOf(store: Store, threadId: string, from: string | undefined, seen: number): Target | null {
  const t = store.byId(threadId)
  if (!t) return null
  const start = from ? t.messages.findIndex(m => m.id === from) : t.messages.findIndex(m => m.role === 'agent')
  const msgs: Message[] = start < 0 ? [] : t.messages.slice(start).filter(m => m.role === 'agent')
  if (!msgs.length) {
    const made = store._pushAgentMessage(threadId)
    if (!made) return null
    msgs.push(made)
  }
  return { threadId, msgs, msg: msgs.at(-1)!, seen }
}

/** The sub-agents' chats a run was still filling, by the tool call that started each. */
function subsOf(store: Store, main: Target, runId: string): Map<string, Target> {
  const out = new Map<string, Target>()
  const walk = (target: Target) => {
    for (const p of target.msgs.flatMap(m => m.parts)) {
      if (p.type !== 'tool' || !p.id || !p.childId || out.has(p.id)) continue
      const child = store.byId(p.childId)
      const sub = child?.run?.id === runId && targetOf(store, child.id, undefined, child.run.seen)
      if (!sub) continue
      child.status = 'running'
      out.set(p.id, sub)
      walk(sub)
    }
  }
  walk(main)
  return out
}

/**
 * Run one turn to its end. `attachments`: files sent with `text`, already in the attachment store.
 * `idle`: Mango compacts the chat by itself, in a message that says so.
 * In a remote project the turn runs in the environment by itself (`agents/relay.ts`): `alone` says more about it.
 * False when it was stopped before its agent started (that one never saw the prompt), or goes on without this window.
 */
export async function runAgentTurn(store: Store, threadId: string, text: string, attachments: Attachment[] = [], idle = false, alone: AloneOptions = {}): Promise<boolean> {
  const thread = store.byId(threadId)
  if (!thread) return false
  /** Where the agent works: the chat's own worktree, or the project folder. */
  const workdir = store.workdirFor(threadId) ?? thread.projectPath

  // The browser preview has no backend to run CLIs: simulate, and say so.
  if (!isTauri()) {
    thread.simulated = true
    if (!store._dispatchJob(threadId)) return false
    await runMockAgent(store, threadId, text.trim() || attachments.map(a => a.name).join(', '))
    return true
  }
  thread.simulated = false

  const { resume } = alone
  const replied = lastReply(thread)
  const again = resume && thread.run ? targetOf(store, threadId, thread.run.from, thread.run.seen) : null
  const first = again ? again.msgs[0]! : store._pushAgentMessage(threadId)
  if (!first) return false
  if (idle) first.idle = true
  store._setStatus(threadId, 'running')
  const turn = Symbol(threadId)
  if (!resume) starting.set(threadId, turn)
  /** Stopped (and maybe sent again) while this got ready: the chat is not this turn's any more. */
  const standDown = () => {
    const t = store.byId(threadId)
    const at = t?.messages.findIndex(m => m.id === first.id && !m.parts.length) ?? -1
    if (at >= 0) t!.messages.splice(at, 1)
    if (t?.run?.from === first.id) delete t.run
    store.persist(threadId)
    return false
  }

  const main: Target = again ?? { threadId, msgs: [first], msg: first }
  let runUsage: TurnUsage | null = null
  /** A compaction whose note still lacks what it came down to. */
  let compaction: { before: number; note: Extract<Part, { type: 'notice' }> } | null = null
  const place = placeOf(workdir)
  /** Sub-agents' chats, by the id of the tool call that started each. */
  const subs = again ? subsOf(store, main, thread.run!.id) : new Map<string, Target>()
  const targetFor = (agent: string | undefined) => (agent ? subs.get(agent) : main)
  const push = <P extends Part>(target: Target, part: P) => store._pushPart(target.threadId, target.msg, part) as P
  const pendingApprovals = () => main.msgs.some(m => m.parts.some(awaitsUser))
  /** Requests settled or withdrawn while their rules were still being checked. */
  const withdrawn = new Set<string>()
  /** The folder the agent works in now (it may move into a worktree mid-turn): the rules' paths are checked against it. */
  let ruleFolder = workdir

  /** Show an approval: a card that waits for the user, or the line of what the rules decided. */
  const showApproval = (e: Extract<AgentEvent, { type: 'approval' }>, decided: RuleDecision | null = null) => {
    const shown = findIn(main, 'approval', e.id)
    if (shown) {
      // Said again to a window that came back. An answer given here may not have arrived.
      if (shown.state === 'allowed' || shown.state === 'denied') { if (!decided) runs.get(threadId)?.run.respondApproval(e.id, shown.state === 'allowed') }
      else { shown.state = 'pending'; store._setStatus(threadId, 'waiting') }
      return
    }
    const part: Part = {
      type: 'approval', id: e.id, title: e.title, command: e.command, reason: e.reason, ask: e.ask,
      state: decided ? (decided.action === 'allow' ? 'allowed' : 'denied') : 'pending',
      ...(decided ? { rules: decided.rules } : {}),
    }
    // Sit right under the tool row the request is about, not after later rows.
    const owner = (e.toolId && main.msgs.find(m => m.parts.some(p => p.type === 'tool' && p.id === e.toolId))) || main.msg
    const at = e.toolId ? owner.parts.findIndex(p => p.type === 'tool' && p.id === e.toolId) : -1
    if (at >= 0) owner.parts.splice(at + 1, 0, part)
    else push(main, part)
    if (!decided) store._setStatus(threadId, 'waiting')
    else store.persist(threadId)
  }

  /** End a sub-agent's chat: how it went shows as its status and on its last message. */
  const endSub = (target: Target, status: 'done' | 'error' | 'stopped') => {
    if (target.ended) return
    target.ended = true
    settleParts(target.msgs, status)
    if (status === 'stopped') push(target, { type: 'notice', level: 'info', text: 'Stopped.' })
    for (const m of target.msgs) {
      const t = store.byId(target.threadId)
      if (!m.parts.length && t?.messages.includes(m)) t.messages.splice(t.messages.indexOf(m), 1)
    }
    delete store.byId(target.threadId)?.run
    // A finished sub-agent has nothing pending: it is settled, unlike a chat, which only the user settles.
    store._setStatus(target.threadId, status === 'error' ? 'error' : 'done', status)
  }

  /** Folders the agent moved into during this turn: their files changed too. */
  const moved = new Set<string>()
  /** Worktrees the agent added or removed with git in its shell, still being looked up. */
  const following: Promise<unknown>[] = []
  /**
   * A shell command of the main session ran `git worktree add` (or `remove`): the chat follows the
   * worktree it made, as it does EnterWorktree. Its folders are resolved where the command ran.
   */
  const followWorktrees = (command: string) => {
    const ranIn = store.workdirFor(threadId) ?? workdir
    const cwd = place.remote ? parseEnvPath(ranIn)?.dir ?? place.cwd : ranIn
    const inProject = (dir: string | null) => dir && place.remote ? envPath({ ...place.remote, dir }) : dir
    const found = worktreeCommands(command).map((cmd) => {
      const base = cmd.dir ? resolveIn(cwd, cmd.dir) : cwd
      return { cmd, at: inProject(base ? resolveIn(base, cmd.path) : null) }
    })
    if (!found.length) return
    following.push(store._followAgentWorktrees(threadId, found, ranIn).then((to) => {
      if (!to) return
      moved.add(to)
      // Check subsequent requests against the worktree Git confirmed for this chat.
      if (store.workdirFor(threadId) === to) ruleFolder = to
    }, () => {}))
  }
  let finish!: () => void
  let over = false
  /** The run goes on without this window: nothing of the turn's end happens here. */
  let left = false
  const finished = new Promise<void>(resolve => (finish = () => { over = true; resolve() }))

  // The phone applies the same events in `mobile/src/agents/turn.ts`, and the Orchestrator's coordinator in an
  // environment in `app/coordinator/turn.ts`: a change to a case here goes there too.
  const emit = (e: AgentEvent) => {
    // Plugins see every event as it arrives (`chat.onAgentEvent`); one that throws is skipped.
    emitAgentEvent(threadId, e)
    const t = store.byId(threadId)
    if (!t) return
    const unattended = store._jobAlive(threadId)
    switch (e.type) {
      case 'session':
        t.sessionId = e.sessionId
        break
      case 'context':
        t.context = mergeContext(t.context, e.usage)
        if (compaction && e.usage.max > 0) {
          compaction.note.text = compactedNote(idle, compaction.before, e.usage.used)
          compaction = null
        }
        // Live readings come with every request; the full one at the end of a turn is worth saving.
        if (e.usage.max > 0) store.persist(threadId)
        break
      case 'cache':
        t.cache = mergeCache(t.cache, e, cacheOwner(t))
        break
      case 'compacted':
        // The next message goes out with another conversation than the cached one.
        delete t.cache
        compaction = { before: t.context?.used ?? 0, note: push(main, { type: 'notice', level: 'info', text: compactedNote(idle) }) as Extract<Part, { type: 'notice' }> }
        break
      case 'workdir': {
        // The agent moved its session (Claude Code's EnterWorktree / ExitWorktree): later turns,
        // Changes, Files and the sidebar follow it. A remote run reports the folder inside its instance.
        const folder = place.remote ? envPath({ ...place.remote, dir: e.path }) : e.path
        moved.add(folder)
        ruleFolder = folder
        void store.moveToWorktree(threadId, folder, e.branch ?? null)
        break
      }
      case 'text-delta': {
        const to = targetFor(e.agent)
        if (!to) break
        const part = findIn(to, 'text', e.id) ?? push(to, { type: 'text', id: e.id, text: '' })
        part.text += e.text
        break
      }
      case 'text': {
        const to = targetFor(e.agent)
        if (!to) break
        const part = findIn(to, 'text', e.id) ?? push(to, { type: 'text', id: e.id, text: '' })
        part.text = e.text
        break
      }
      case 'thinking-delta': {
        const to = targetFor(e.agent)
        if (!to) break
        const part = findIn(to, 'thinking', e.id) ?? push(to, { type: 'thinking', id: e.id, text: '', seconds: 0 })
        part.text += e.text
        break
      }
      case 'thinking-end': {
        const to = targetFor(e.agent)
        const part = to && findIn(to, 'thinking', e.id)
        if (!to || !part) break
        part.seconds = Math.max(e.seconds ?? 0, part.text ? 1 : 0)
        // A thinking block with no visible text and no measurable time is noise.
        if (!part.text && part.seconds < 1) {
          const owner = to.msgs.find(m => m.parts.includes(part))
          owner?.parts.splice(owner.parts.indexOf(part), 1)
        }
        break
      }
      case 'tool-start': {
        const to = targetFor(e.agent)
        if (to && !findIn(to, 'tool', e.id)) push(to, { type: 'tool', id: e.id, tool: e.tool, label: e.label, target: e.target, ...(e.description ? { description: e.description } : {}), status: 'running' })
        break
      }
      case 'tool-update': {
        const to = targetFor(e.agent)
        const part = to && findIn(to, 'tool', e.id)
        if (!part) break
        if (e.target !== undefined) part.target = e.target
        if (e.description) part.description = e.description
        if (e.summary !== undefined) part.summary = e.summary
        if (e.output !== undefined) part.output = e.output
        if (e.diff !== undefined) part.diff = e.diff
        if (e.images?.length) void keepToolImages(store, to.threadId, part, e.images, workdir)
        break
      }
      case 'tool-end': {
        const to = targetFor(e.agent)
        const part = to && findIn(to, 'tool', e.id)
        if (!part) break
        part.status = e.status
        if (e.exitCode !== undefined) part.exitCode = e.exitCode
        if (e.final) part.final = true
        if (e.durationMs !== undefined) part.durationMs = e.durationMs
        if (e.summary !== undefined) part.summary = e.summary
        if (e.output !== undefined) part.output = e.output
        if (e.diff !== undefined) part.diff = e.diff
        if (e.images?.length) void keepToolImages(store, to.threadId, part, e.images, workdir)
        // `gh pr create` and the like: the new pull request or issue belongs to this chat.
        store._linkCreated(to.threadId, part)
        // `git worktree add` in the main session's shell: the chat goes where its agent went.
        if (!e.agent && e.status === 'ok' && part.tool === 'bash') followWorktrees(part.target)
        // Output as it comes: saved with the rest of the stream (the end of the turn saves at once).
        store._touch(to.threadId)
        break
      }
      case 'subagent-start': {
        if (subs.has(e.id)) break
        const parent = targetFor(e.parent) ?? main
        const child = store._createSubagent(parent.threadId, { toolId: e.id, title: e.title, agentType: e.agentType, prompt: e.prompt })
        const first = child && store._pushAgentMessage(child.id)
        if (!child || !first) break
        subs.set(e.id, { threadId: child.id, msgs: [first], msg: first })
        if (t.run) child.run = { id: t.run.id, seen: t.run.seen, at: t.run.at }
        // The parent's "Delegated" row opens the sub-agent's chat.
        const row = findIn(parent, 'tool', e.id)
        if (row) row.childId = child.id
        break
      }
      case 'subagent-end': {
        const sub = subs.get(e.id)
        if (sub) endSub(sub, e.status)
        break
      }
      case 'task-start':
        store._taskStart(threadId, { id: e.id, kind: e.kind, title: e.title, ...(e.toolId ? { toolId: e.toolId } : {}) })
        break
      case 'task-update':
        store._taskUpdate(threadId, e.id, { ...(e.title ? { title: e.title } : {}), ...(e.activity ? { activity: e.activity } : {}) })
        break
      case 'task-end': {
        store._taskEnd(threadId, e.id, e.status, e.summary)
        // The row that started it said "in background"; now it says how that went.
        const toolId = store.live[threadId]?.tasks.find(x => x.id === e.id)?.toolId
        const row = toolId ? findTool([main, ...subs.values()], toolId) : undefined
        if (row && row.status === 'ok') row.summary = TASK_END_SUMMARY[e.status]
        if (row && e.status === 'error') row.status = 'error'
        break
      }
      case 'answered':
        store._setIdle(threadId, true)
        break
      case 'resume': {
        // The agent picks up again by itself: a reply of its own, saying what it reacts to.
        store._setIdle(threadId, false)
        const next = store._pushAgentMessage(threadId)
        if (!next) break
        main.msgs.push(next)
        main.msg = next
        push(main, { type: 'notice', level: 'info', text: e.reason })
        break
      }
      case 'approval': {
        // The user's approval rules may answer it: then the chat never waits, and its line names the rules.
        const event = e
        // A turn that runs by itself has looked at them there (this computer may have newer ones), or says it again.
        if (event.decided || findIn(main, 'approval', event.id)) { showApproval(event, event.decided ?? null); break }
        const folder = ruleFolder
        void inspectApproval(store, threadId, event.ask, folder).then(({ ask, decision: decided }) => {
          if (over || withdrawn.delete(event.id)) return
          // In Full auto what still asks is refused when nobody is there; the other modes were chosen to ask.
          if (unattended && !decided && t.mode === 'auto') {
            showApproval({ ...event, ask }, { action: 'deny', rules: [] })
            return runs.get(threadId)?.run.respondApproval(event.id, false)
          }
          if (folder !== ruleFolder) return showApproval({ ...event, ask: { kind: 'other' } })
          showApproval({ ...event, ask }, decided)
          if (decided) runs.get(threadId)?.run.respondApproval(event.id, decided.action === 'allow')
        })
        break
      }
      case 'question': {
        const shown = findIn(main, 'question', e.id)
        if (shown) {
          // As an approval said again; a secret answer was not kept, so that one is asked again.
          const secret = e.questions.some(q => q.secret)
          if (shown.state === 'dismissed') runs.get(threadId)?.run.answerQuestion?.(e.id, null)
          else if (shown.state === 'answered' && shown.answers && !secret) runs.get(threadId)?.run.answerQuestion?.(e.id, shown.answers)
          else { shown.state = 'pending'; store._setStatus(threadId, 'waiting') }
          break
        }
        const part: Part = { type: 'question', id: e.id, questions: e.questions, ...(e.title ? { title: e.title } : {}), ...(e.message ? { message: e.message } : {}), state: unattended ? 'dismissed' : 'pending' }
        push(main, part)
        // Nobody is there to answer ("Decide for me"): the agent decides, as in an environment.
        if (unattended) { store.persist(threadId); runs.get(threadId)?.run.answerQuestion?.(e.id, null) }
        else store._setStatus(threadId, 'waiting')
        break
      }
      case 'approval-cancelled': {
        const part = findIn(main, 'approval', e.id) ?? findIn(main, 'question', e.id)
        if (!part) withdrawn.add(e.id)
        if (part?.state === 'pending') part.state = 'cancelled'
        if (!pendingApprovals() && t.status === 'waiting') store._setStatus(threadId, 'running')
        break
      }
      case 'usage':
        runUsage = e.usage
        break
      case 'turn-end': {
        settleParts(main.msgs, e.status)
        // Sub-agents end with the run that started them.
        for (const sub of subs.values()) endSub(sub, e.status === 'error' ? 'error' : 'stopped')
        if (e.status === 'error') {
          push(main, { type: 'notice', level: 'error', text: e.error || 'The agent stopped unexpectedly.' })
          // A conversation the CLI can no longer resume would fail forever: start fresh next time.
          if (/no longer has this conversation|could not be resumed/i.test(e.error ?? '')) t.sessionId = null
        }
        if (e.status === 'stopped') push(main, { type: 'notice', level: 'info', text: 'Stopped.' })
        // An agent message with nothing in it (stopped before any output) would render as a gap.
        for (const m of main.msgs) if (!m.parts.length && t.messages.includes(m)) t.messages.splice(t.messages.indexOf(m), 1)
        // What the turn spent goes on its last reply, beside how long it took.
        const lastReply = t.messages[t.messages.length - 1]
        if (runUsage && lastReply?.role === 'agent') lastReply.usage = { ...runUsage }
        runs.delete(threadId)
        delete t.run
        // A stopped or failed turn never got to ask for the window: ask now, while the chat is open.
        if (e.status !== 'done' && t.sessionId && t.context && !(t.context.max > 0)) void store.readContext(threadId)
        // Answering never settles a chat: it stays Working until the user marks it settled.
        store._setStatus(threadId, e.status === 'error' ? 'error' : 'working', e.status)
        finish()
        break
      }
    }
    // New output from the main conversation means it is no longer only waiting on background work.
    if ((e.type === 'text-delta' || e.type === 'tool-start') && !e.agent && store.live[threadId]?.idle) store._setIdle(threadId, false)
    const to = 'agent' in e && e.agent ? subs.get(e.agent) : undefined
    if (to) store._touch(to.threadId)
    store._touch(threadId)
  }

  /** Tell the user which files stayed behind (they could not be put into the remote environment). */
  const noteDropped = (dropped: DroppedAttachment[]) => {
    if (!dropped.length) return
    const names = dropped.map(d => d.attachment.name).join(', ')
    push(main, {
      type: 'notice',
      level: 'error',
      text: `Not sent: ${names}. ${dropped[0]!.error}`,
    })
  }

  /** The agent took a message sent while it works: what it does next goes below that one. */
  const steered = () => {
    store._setIdle(threadId, false)
    const next = store._pushAgentMessage(threadId)
    if (next) { main.msgs.push(next); main.msg = next }
  }

  /** Follow the chat's run in its environment (`Thread.run`), from its start (`begin`) or from where it was left. */
  const follows = (remote: EnvRemote, id: string, cursor: RelayCursor, begin?: Parameters<typeof relayRun>[0]['begin']) => {
    const runId = thread.run!.id
    const chat = () => { const t = store.byId(threadId); return t?.run?.id === runId ? t : null }
    let at = cursor
    /** Whether line `i` is new to the chat it belongs to. */
    const fresh = (e: AgentEvent, i: number) => {
      const sub = subs.get(('agent' in e && e.agent) || (e.type === 'subagent-end' ? e.id : ''))
      if (!sub) return i > (main.seen ?? 0)
      if (i <= (sub.seen ?? 0)) return false
      const child = store.byId(sub.threadId)
      if (child) child.run = { id: runId, ...at }
      return true
    }
    const relay = relayRun({
      device: computerId(),
      cursor,
      begin,
      async open(h) {
        // What is there already comes once this run is known as the chat's (`runs`).
        await Promise.resolve()
        return follow(id, h, (state) => { if (!over) store._setReconnecting(threadId, state === 'lost') })
      },
      detach: () => { void call('chat_run_leave', { id }).catch(() => {}); handlers.delete(id) },
      stop: () => stopChatRun(remote, runId),
      onCursor(c) {
        at = c
        const t = chat()
        if (t && c.seen > t.run!.seen) Object.assign(t.run!, c)
      },
      onSteerReady: () => { if (runs.get(threadId)?.run === relay) void store._onSteerReady(threadId, steerer(relay)) },
      onSteered: (i) => { if (i > (main.seen ?? 0)) steered() },
      onSettled(ask, allow) {
        const part = findIn(main, 'approval', ask) ?? findIn(main, 'question', ask)
        if (part?.state !== 'pending') return
        part.state = part.type === 'approval' ? (allow ? 'allowed' : 'denied') : (allow ? 'answered' : 'dismissed')
        if (!pendingApprovals() && store.byId(threadId)?.status === 'waiting') store._setStatus(threadId, 'running')
      },
      stillMine: () => stillHeld(remote, runId),
      onTaken: () => leave(),
      saved: () => flushHistory().then((ok) => { if (!ok) throw new Error('not saved') }),
      emit(e, i, endedAt) {
        // The end is always said, also by the connection when nothing was read any more.
        if (e.type !== 'turn-end' && !fresh(e, i)) return
        emit(e)
        const last = e.type === 'turn-end' && store.byId(threadId)?.messages.at(-1)
        // It ended while nobody was reading.
        if (last && endedAt && last.elapsedMs) last.elapsedMs = Math.max(0, last.elapsedMs - Math.max(0, Date.now() - endedAt))
      },
    })
    const leave = () => {
      if (over) return
      left = true
      runs.delete(threadId)
      for (const sub of subs.values()) { const child = store.byId(sub.threadId); if (child && !sub.ended) child.status = 'working' }
      store._runLeft(threadId)
      finish()
    }
    // The rules it started with are this computer's: what the person allows for good meanwhile holds there too.
    if (begin) void finished.then(watch(() => useWorkspace().rulesFor(thread.projectPath), rules => relay.setRules(rules), { deep: true }))
    runs.set(threadId, { mode: thread.run!.mode ?? thread.mode, run: relay, relay: { ...relay, leave: () => { relay.leave(); leave() } } })
    if (resume) store._setReconnecting(threadId, false)
  }

  const steerer = (run: AgentRun) => async (text: string, files: Attachment[]) => {
    if (!run.steer) return false
    const { dropped, ...input } = await agentInput(text, files, place.remote)
    // A message with nothing that can go along waits for the next turn, which says why.
    if (place.remote && !input.prompt.trim() && !input.images.length) return false
    if (runs.get(threadId)?.run !== run || !(await run.steer(input))) return false
    if (runs.get(threadId)?.run === run) {
      // A turn that runs by itself says so in its output (`onSteered`).
      if (!runs.get(threadId)?.relay) steered()
      noteDropped(dropped)
    }
    return true
  }

  if (resume && place.remote && thread.run) {
    follows(place.remote, resume.id, resume.cursor)
  } else try {
    // A provider runs in a remote project only when the user allows it there (its key then goes over SSH's stdin).
    if (isProvider(thread.agent) && place.remote) {
      const providers = useProviders()
      await providers.load()
      if (!providers.canRunIn(thread.agent, thread.projectPath)) throw new Error(t('chat.errors.providerRemote', { agent: AGENTS[thread.agent].name }))
    }
    const { dropped, ...input } = await agentInput(text, attachments, place.remote)
    noteDropped(dropped)
    if (place.remote && !input.prompt.trim() && !input.images.length) {
      throw new Error(`Nothing to send: the attached files could not be put into the remote environment. ${dropped[0]?.error ?? ''}`.trim())
    }
    const teamRun = thread.team ? useOrchestrator().byId(thread.team.run) : null
    const readOnly = !!teamRun && (teamRun.workflow?.readOnly || teamRun.settings.planFirst && thread.team?.persona !== 'casting' &&
      (!teamRun.plan || teamRun.plan.approved !== teamRun.plan.revision))
    if (readOnly && !enforcesReadOnly(thread)) throw new Error('Choose Codex for read-only execution.')
    const runContext = { threadId, agent: thread.agent, projectPath: (store.rootOf(threadId) ?? thread).projectPath, workdir }
    const [browserMcp, userMcp, agentsMcp, screenMcp, toolsMcp] = readOnly ? [null, [], null, null, []] as const : await Promise.all([
      browserToolsFor(store, threadId),
      userMcpFor(thread.agent, runContext.projectPath),
      agentsToolsFor(thread),
      screenToolFor(workdir),
      pluginToolsFor(runContext),
    ])
    // Plugins' servers come after the user's (a name the user has, or the browser's, stays theirs). Their
    // env values and headers are secrets like the user's: the adapters put them in the CLI's environment.
    // A remote project gets none: like the user's global servers, they would start in the wrong place. Plugins' tools run
    // here, and are reached from there as Mango's own are.
    const pluginMcp = place.remote || readOnly ? [] : pluginMcpFor(thread.agent, [...userMcp.map(s => s.name), ...(browserMcp ? [browserMcp.name] : []), ...(agentsMcp ? [agentsMcp.name] : [])])
    // `mango-…` names are Mango's own: no user server can take this one's.
    const pluginTools = toolsMcp.filter(s => !userMcp.some(u => u.name.toLowerCase() === s.name.toLowerCase()))
    const mcpServers = [...(agentsMcp ? [agentsMcp] : []), ...(screenMcp ? [screenMcp] : []), ...userMcp, ...pluginMcp, ...pluginTools]
    const pluginPrompt = readOnly ? '' : pluginSystemPrompt(runContext)
    // An Orchestrator persona's standing instructions come first. Both adapters key a kept process on this text
    // (Claude's `processKey`, Codex's `startup`), so a persona edited while its run was paused never runs on the old one.
    // On Claude Code's command line it is one line: a CLI installed as a Windows batch file refuses line breaks.
    const team = useOrchestrator().teamSystemPrompt(threadId) || useSlices().systemPrompt(threadId)
    const teamPrompt = cliOf(thread.agent) === 'claude' ? team.replace(/\s*\n\s*/g, ' ') : team
    const appendSystemPrompt = [teamPrompt, pluginPrompt].filter(Boolean).join(cliOf(thread.agent) === 'claude' ? ' ' : '\n\n')
    if (starting.get(threadId) !== turn) return standDown()
    if (!store._dispatchJob(threadId)) return standDown()
    const options: Omit<AgentRunOptions, 'spawn' | 'emit' | 'onSteerReady' | 'keeper' | 'readTranscript'> = {
      cwd: place.cwd,
      remote: !!place.remote,
      ...input,
      model: thread.model,
      mode: readOnly ? 'plan' : thread.mode,
      effort: thread.effort ?? null,
      sessionId: thread.sessionId ?? null,
      needContext: !(thread.context && thread.context.max > 0),
      ...(browserMcp ? { browserMcp } : {}),
      ...(mcpServers.length ? { mcpServers } : {}),
      ...(appendSystemPrompt ? { appendSystemPrompt } : {}),
      ...(isProvider(thread.agent) ? { provider: AGENTS[thread.agent].name } : {}),
    }
    // A run with a team is driven from this window, and a compaction nobody asked for leaves nothing behind.
    if (place.remote && !thread.team && !idle) {
      const runId = crypto.randomUUID()
      const mode = options.mode
      thread.run = {
        id: runId, by: computerId(), seen: 0, at: 0, from: first.id, mode,
        ...(alone.carried ? { carried: alone.carried } : {}), ...(alone.handoff ? { handoff: true as const } : {}),
      }
      store.persist(threadId)
      // On disk before anything runs there: a run no chat knows of could be neither read nor stopped.
      await flushHistory()
      // First: what it says before this window listens would be lost.
      await ensureListening()
      const made = await startChatRun(place.remote, runId, thread.agent, place.cwd)
      if (starting.get(threadId) !== turn) {
        if (made.id) { void call('chat_run_leave', { id: made.id }).catch(() => {}); void stopChatRun(place.remote, runId).catch(() => {}) }
        return standDown()
      }
      if (made.id) {
        follows(place.remote, made.id, { seen: 0, at: 0 }, {
          agent: cliOf(thread.agent), options, rules: useWorkspace().rulesFor(thread.projectPath),
          ...(isProvider(thread.agent) ? { provider: thread.agent } : {}),
        })
      } else {
        delete thread.run
        push(main, { type: 'notice', level: 'info', text: t('chat.errors.notAlone', { reason: made.unavailable ?? '' }) })
      }
    }
    if (!runs.get(threadId)?.relay) {
      const adapter = await adapterFor(thread.agent)
      if (starting.get(threadId) !== turn) return standDown()
      const run = adapter.run({
        ...options,
        ...(place.remote
          ? {}
          : {
              keeper: kept.keeperFor({ chat: threadId, agent: thread.agent, folder: workdir }, replied, () => {
                const t = store.byId(threadId)
                return t ? lastReply(t) : null
              }),
              readTranscript: (sessionId: string, maxBytes: number) => call('agent_transcript', { sessionId, maxBytes }),
            }),
        // Through a drop the run goes on in its environment: the chat says it is reconnecting, and stays Working.
        spawn: spawnFor(thread.agent, workdir, (state) => { if (!over) store._setReconnecting(threadId, state === 'lost') }),
        onSteerReady() {
          if (runs.get(threadId)?.run === run) store._onSteerReady(threadId, steerer(run))
        },
        emit,
      })
      runs.set(threadId, { mode: thread.mode, run })
    }
  } catch (err) {
    if (starting.get(threadId) !== turn) return standDown()
    emit({ type: 'turn-end', status: 'error', error: err instanceof Error ? err.message : String(err) })
  }

  if (!resume) starting.delete(threadId)
  await finished
  await Promise.all(following)
  // The agent probably changed files: let whoever shows them (the changes panel) catch up.
  for (const path of new Set([workdir, ...moved])) window.dispatchEvent(new CustomEvent('mango:files-changed', { detail: { path } }))
  return !left
}

export type { Thread }
