import type { AgentId, Attachment, CliAgentId, ContextUsage, QuestionAnswers } from '~/types/chat'
import { AGENTS } from '~/types/chat'
import type { AgentRun, SpawnFn, SpawnHandlers } from '~/agents/types'
import { screenFinder } from '~/agents/screen'
import { parseEnvPath } from '~/utils/envPath'
import { backend } from '@/remote'
import { useThreads } from '@/state/threads'
import { createTurn, rulesFor, takeUp, type ToolPreviews, type Turn } from '@/agents/turn'
import { deviceId, stopChatRun } from '@/agents/chatRun'
import type { FollowedRun } from '@/remote/chatRuns'
import type { EnvRemote } from '@/remote/types'
import { relayRun, type RelayCursor, type RelayOptions } from '~/agents/relay'
import { t as tr } from '@/i18n'
import { agentInput, inlineFor } from '@/attachments/input'
import { adapters } from './adapters'

/** Previews of a tool's pictures, made with the image manipulator (loaded only when a tool has pictures). */
const toolPreviews: ToolPreviews = (images, workdir) => import('@/attachments').then(m => m.toolPreviews(images, workdir))

/**
 * Runs agent turns for chats on the phone: a port of the desktop's `app/agents/index.ts`. The
 * adapters are the desktop's own (`~/agents/claude`, `~/agents/codex`, `~/agents/opencode`), unchanged; their CLI runs
 * in the chat's environment through `backend.spawnFor` (SSH, or the simulation in the web
 * preview). What a turn does to its chat is in `turn.ts`.
 *
 * The screenshot tool of an environment with a desktop is there too (`~/agents/screen.ts`).
 *
 * With a real environment the turn runs there by itself (`~/agents/relay.ts`, `~/chatRunner/`): the phone only follows
 * it, and goes on from where it stopped (`Thread.run`) after iOS ended the app, or where another device left it.
 *
 * Left out against the desktop, because a phone has none of it: the browser tools (MCP), pictures
 * tools produce (no attachment store). A chat started in a new worktree gets it from the store
 * (`_addWorktreeFor`) before its first turn runs here. Attachments go further than on the desktop: they are put into the environment
 * when picked (`@/attachments`), so every file reaches the agent, not only pictures.
 */

/** A live run, and how to hand it a message mid-turn. */
interface LiveRun { run: AgentRun; steer(text: string, attachments: Attachment[]): Promise<boolean> }

const findScreen = screenFinder()

/** Live runs by thread id (not persisted: a run dies with the app). */
const runs = new Map<string, LiveRun>()

export const isRunning = (threadId: string) => runs.has(threadId)

export function respondApproval(threadId: string, approvalId: string, allow: boolean) {
  runs.get(threadId)?.run.respondApproval(approvalId, allow)
}

export function answerQuestion(threadId: string, questionId: string, answers: QuestionAnswers | null) {
  runs.get(threadId)?.run.answerQuestion?.(questionId, answers)
}

export function interruptRun(threadId: string): boolean {
  const live = runs.get(threadId)
  live?.run.interrupt()
  return !!live
}

/**
 * Give the thread's running turn a message the user just sent (already in the chat).
 * False when there is no run to take it, or the run cannot: the caller sends it as the next turn.
 */
export function steerRun(threadId: string, text: string, attachments: Attachment[] = []): Promise<boolean> {
  return runs.get(threadId)?.steer(text, attachments) ?? Promise.resolve(false)
}

/** Stop one background task or sub-agent of the chat's run (the id of its task or of the call that started it). */
/**
 * How full the conversation `sessionId` is, read in `workdir` without a turn (the desktop's
 * `readAgentContext`). Null for agents that cannot say without one (Codex, OpenCode).
 */
export function readAgentContext(agent: AgentId, workdir: string, sessionId: string, model: string): Promise<ContextUsage | null> {
  const adapter = adapters[agent]
  return adapter?.readContext ? adapter.readContext(backend.spawnFor(agent, workdir), sessionId, model) : Promise.resolve(null)
}

export function stopTask(threadId: string, id: string) {
  runs.get(threadId)?.run.stopTask?.(id)
}

/** The end of a background command's output, or null when there is none to read. */
export function readTaskOutput(threadId: string, id: string): Promise<string | null> {
  return runs.get(threadId)?.run.taskOutput?.(id) ?? Promise.resolve(null)
}

/* ------------------------------------------------------------------ */
/* Files changed                                                       */
/* ------------------------------------------------------------------ */

const filesListeners = new Set<(path: string) => void>()

/**
 * Called with each folder (an `env://` path) a finished turn probably changed files in: the
 * desktop's `mango:files-changed` event. Returns how to stop listening.
 */
export function onFilesChanged(listener: (path: string) => void): () => void {
  filesListeners.add(listener)
  return () => { filesListeners.delete(listener) }
}

/**
 * `spawn`, with its runs' connection reported: a run in an environment that loses its connection
 * keeps working there and is attached again (`onConnection`), and the chat says so meanwhile.
 * The adapter's own handlers are called as they were.
 */
export function watched(spawn: SpawnFn, reconnecting: (on: boolean) => void): SpawnFn {
  return (args, h, env) => spawn(args, {
    onLine: line => h.onLine(line),
    ...(h.onStderr ? { onStderr: (line: string) => h.onStderr!(line) } : {}),
    onExit: (code) => {
      reconnecting(false)
      h.onExit?.(code)
    },
    onConnection: (state) => {
      reconnecting(state === 'lost')
      h.onConnection?.(state)
    },
  }, env)
}

/* ------------------------------------------------------------------ */
/* One turn                                                            */
/* ------------------------------------------------------------------ */

/**
 * Run one turn of chat `threadId` for a user message already in it. Resolves when the turn has
 * ended (and its end is in the chat). `attachments`: files sent with `text`, already inside the
 * environment. False: the turn goes on without this phone.
 */
export async function runAgentTurn(threadId: string, text: string, attachments: Attachment[] = [], handoff = false): Promise<boolean> {
  const store = useThreads.getState()
  const thread = store.byId(threadId)
  if (!thread) return false
  /** Where the agent works: the chat's own worktree, or the project folder. */
  const workdir = store.workdirFor(threadId) ?? thread.projectPath

  // The web preview's replies come from a simulated CLI: say so on the chat.
  store.edit(threadId, (d) => { d.simulated = !backend.real })

  const first = store._pushAgentMessage(threadId)
  if (!first) return false
  store._setStatus(threadId, 'running')

  let current: AgentRun | null = null
  const turn: Turn = createTurn(store, threadId, first, workdir, () => {
    if (current && runs.get(threadId)?.run === current) runs.delete(threadId)
  }, toolPreviews, (id, allow) => queueMicrotask(() => {
    if (current && runs.get(threadId)?.run === current) current.respondApproval(id, allow)
  }))

  try {
    const adapter = adapters[thread.agent]
    if (!adapter) throw new Error(`${AGENTS[thread.agent]?.name ?? thread.agent} runs only on the desktop, in projects on that computer.`)
    const { prompt, images } = agentInput(text, attachments, inlineFor)
    if (!prompt && !images.length) throw new Error('Nothing to send.')
    // Stop works while the environment is asked: the turn ends and its agent never starts.
    current = { respondApproval() {}, interrupt: () => turn.emit({ type: 'turn-end', status: 'stopped' }) }
    runs.set(threadId, { run: current, steer: async () => false })
    const env = parseEnvPath(workdir)
    const screen = env ? await findScreen(`${env.hostId}/${env.instance}`, () => backend.hasScreen(workdir)) : undefined
    if (turn.ended) return true
    const options = {
      cwd: turn.place.cwd,
      remote: !!turn.place.remote,
      prompt,
      images,
      // The attachments are in the agent user's home inside the environment: readable without a grant.
      readDirs: [],
      model: thread.model,
      mode: thread.mode,
      effort: thread.effort ?? null,
      sessionId: thread.sessionId ?? null,
      needContext: !(thread.context && thread.context.max > 0),
      ...(screen ? { mcpServers: [screen] } : {}),
    }
    const alone = env && backend.chatRuns
    if (alone) {
      const at = { hostId: env.hostId, instance: env.instance }
      const runId = newRunId()
      const device = await deviceId()
      store.edit(threadId, (d) => { d.run = { id: runId, by: device, seen: 0, at: 0, from: first.id, mode: thread.mode, ...(handoff ? { handoff: true as const } : {}) } })
      store.persist(threadId)
      // Kept before anything runs there: a run no chat knows of could be neither read nor stopped.
      await store.flush()
      if (turn.ended) return true
      // The lines are handed to the relay, which is made once it is known that the environment can run chats.
      const bridge = createBridge()
      const made = await alone.start(workdir, runId, thread.agent, bridge.handlers)
      if ('unavailable' in made) {
        store.edit(threadId, (d) => { delete d.run })
        if (turn.ended) return true
        store._pushPart(threadId, first.id, { type: 'notice', level: 'info', text: tr('chat.errors.notAlone', { reason: made.unavailable }) })
      } else if (turn.ended) {
        made.leave()
        void stopChatRun(at, runId).catch(() => {})
        return true
      } else {
        current = follows(threadId, turn, at, device, runId, made, bridge.attach, { seen: 0, at: 0 }, { agent: thread.agent as CliAgentId, options, rules: rulesFor(thread.projectPath) })
        return await over(turn, workdir)
      }
    }
    const run = adapter.run({
      ...options,
      spawn: watched(backend.spawnFor(thread.agent, workdir), on => useThreads.getState()._setReconnecting(threadId, on)),
      emit: turn.emit,
    })
    current = run
    // A run that failed while it started has already ended: there is nothing to keep.
    if (!turn.ended) {
      runs.set(threadId, {
        run,
        async steer(text, files) {
          if (!run.steer) return false
          const input = agentInput(text, files, inlineFor)
          if (!input.prompt && !input.images.length) return false
          if (runs.get(threadId)?.run !== run || !(await run.steer({ ...input, readDirs: [] }))) return false
          // The steered message is the last one in the chat: what the agent does next goes below it.
          if (runs.get(threadId)?.run === run) {
            useThreads.getState()._setIdle(threadId, false)
            turn.nextMessage()
          }
          return true
        },
      })
    }
  } catch (err) {
    turn.emit({ type: 'turn-end', status: 'error', error: err instanceof Error ? err.message : String(err) })
  }

  return over(turn, workdir)
}

/** Handlers for a process whose reader comes a moment later: what it says until then waits. */
function createBridge() {
  const early: ((h: SpawnHandlers) => void)[] = []
  let to: SpawnHandlers | null = null
  const pass = (deliver: (h: SpawnHandlers) => void) => { if (to) deliver(to); else early.push(deliver) }
  const handlers: SpawnHandlers = {
    onLine: line => pass(h => h.onLine(line)),
    onStderr: line => pass(h => h.onStderr?.(line)),
    onExit: code => pass(h => h.onExit?.(code)),
    onConnection: state => pass(h => h.onConnection?.(state)),
  }
  return { handlers, attach(h: SpawnHandlers) { to = h; for (const deliver of early.splice(0)) deliver(h) } }
}

const newRunId = () => `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`

/** Follow a chat's run in its environment: from its start (`begin`), or from where it was left. */
function follows(
  threadId: string, turn: Turn, env: EnvRemote, device: string, runId: string, made: FollowedRun,
  attach: (h: SpawnHandlers) => void, cursor: RelayCursor, begin?: RelayOptions['begin'],
): AgentRun {
  const store = useThreads.getState()
  let at = cursor
  const relay = relayRun({
    device,
    cursor,
    ...(begin ? { begin } : {}),
    async open(h) {
      // What is there already comes once this run is known as the chat's (`runs`).
      await Promise.resolve()
      attach({ ...h, onConnection: (state) => { if (!turn.ended) store._setReconnecting(threadId, state === 'lost'); h.onConnection?.(state) } })
      return made.transport
    },
    detach: () => made.leave(),
    stop: () => stopChatRun(env, runId),
    onCursor(c) {
      at = c
      const run = store.byId(threadId)?.run
      // In place: it changes with every line, and nothing shows it.
      if (run?.id === runId && c.seen > run.seen) Object.assign(run, c)
    },
    onSteerReady() {},
    onSteered: (i) => { if (i > (turn.main.seen ?? 0)) { store._setIdle(threadId, false); turn.nextMessage() } },
    onSettled: (id, allow) => turn.settled(id, allow),
    stillMine: async () => { const by = await backend.chatRuns!.holder(env, runId); return !by || by === device },
    onTaken: () => turn.leave(),
    saved: () => store.flush().then((ok) => { if (!ok) throw new Error('not saved') }),
    emit: (e, i, endedAt) => turn.emitLine(e, i, at.at, endedAt),
  })
  if (turn.ended) return relay
  runs.set(threadId, {
    run: relay,
    async steer(text, files) {
      const input = agentInput(text, files, inlineFor)
      if (!input.prompt && !input.images.length) return false
      return runs.get(threadId)?.run === relay && await relay.steer!({ ...input, readDirs: [] })
    },
  })
  return relay
}

/** Go on with a chat's run, taken for this phone (`made`, reading from `cursor`), to its end. False: it goes on without. */
export async function resumeAgentTurn(threadId: string, env: EnvRemote, device: string, made: FollowedRun, attach: (h: SpawnHandlers) => void, cursor: RelayCursor): Promise<boolean> {
  const store = useThreads.getState()
  const runId = store.byId(threadId)?.run?.id
  const again = takeUp(store, threadId)
  if (!runId || !again) { made.leave(); return false }
  const workdir = store.workdirFor(threadId) ?? store.byId(threadId)!.projectPath
  const first = store.byId(threadId)!.messages.find(m => m.id === again.main.msgIds[0])!
  const live = () => runs.get(threadId)?.run
  const turn = createTurn(store, threadId, first, workdir, () => { runs.delete(threadId) }, toolPreviews,
    (id, allow) => queueMicrotask(() => live()?.respondApproval(id, allow)), again,
    (id, answers) => queueMicrotask(() => live()?.answerQuestion?.(id, answers)))
  follows(threadId, turn, env, device, runId, made, attach, cursor)
  store._setReconnecting(threadId, false)
  return over(turn, workdir)
}

/** Lines for the run before its reader is there (`resumeAgentTurn`). */
export { createBridge }

async function over(turn: Turn, workdir: string): Promise<boolean> {
  await turn.finished
  // The agent probably changed files: let whoever shows them (the changes screen) catch up.
  for (const path of new Set([workdir, ...turn.moved])) {
    for (const listener of filesListeners) {
      try { listener(path) } catch { /* one listener's failure is not the run's */ }
    }
  }
  return !turn.left
}
