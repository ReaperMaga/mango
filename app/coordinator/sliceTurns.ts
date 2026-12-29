/**
 * The agents' side of the coordinator of a run of slices (`sliceCoordinator.ts`): the chat of each part, and a turn in it with a
 * real adapter as a child process, in Full auto. Nobody sits in front of it: an approval that still comes is denied, a question
 * dismissed, background work and silence are bounded, and a turn ends even when its CLI does not.
 *
 * No Node APIs here: the CLIs and the store come in from outside.
 */

import type { AgentAdapter, AgentEvent, AgentRun, AgentTransport, SpawnFn } from '../agents/types.ts'
import { screenServer } from '../agents/screen.ts'
import type { TurnJob, TurnOutcome } from '../slices/contract.ts'
import { failureOf as kindOf } from '../slices/failures.ts'
import { touch } from '../slices/record.ts'
import type { Message, Thread } from '../types/chat.ts'
import { cliOf, isProvider } from '../types/chat.ts'
import type { SliceRun } from '../types/slices.ts'
import { attachmentNote } from '../utils/attachments/shared.ts'
import { allEndless } from '../utils/backgroundWork.ts'
import { failureOf } from '../utils/callAgent.ts'
import { SILENT_ERROR, backgroundReminder, backgroundStoppedNotice, watchBackground, watchSilence } from '../utils/turnWatch.ts'
import type { Handoff, HandoffProvider } from './providers.ts'
import { revisions, type SliceStore } from './store.ts'
import { msgId, settleParts, startTurn } from './turn.ts'

export type Cli = 'claude' | 'codex' | 'opencode'

export interface TurnOptions {
  handoff: Handoff
  adapters: Partial<Record<Cli, AgentAdapter>>
  /**
   * How a CLI is started in `folder`; `provider`: a provider's environment. `kill` has to end everything it started, and
   * `onExit` has to come: a turn is over once its CLI is gone.
   */
  spawnFor(cli: Cli, provider: HandoffProvider | undefined, folder: string): SpawnFn
  /** Whether the environment has the screenshot tool (`agents/screen.ts`). Asked for each turn. */
  hasScreen?(): boolean
  /** How often a chat is saved during a turn, at most. */
  chatSaveMs?: number
  /** `watchSilence` and `watchBackground`. */
  silence?: { everyMs?: number; silentMs?: number; busyMs?: number }
  background?: { graceMs?: number; remindMs?: number; limitMs?: number }
  ending?: Partial<Ending>
}

/** A turn that is cut off: how long its agent may take to react, then its CLI to end, and how long a CLI may take after a turn. */
interface Ending { react: number; die: number; exit: number }
/** Together less than the engine waits for its steps after a stop. */
const ENDING: Ending = { react: 2500, die: 1500, exit: 5000 }
/**
 * An OpenCode agent's commands run in OpenCode's service and not under the CLI that was started, so ending the CLI does not
 * end them. Only the interrupt does (`session/cancel`), and the CLI is left the time to pass it on.
 */
const ENDING_OPENCODE: Ending = { react: 4000, die: 500, exit: 5000 }
/** What is left of a turn after its background work was stopped. */
const WRAP_MS = 10_000

export interface TurnWorld {
  run: SliceRun
  /** What stands before a path of the environment (`env://@`). */
  prefix: string
  store: SliceStore
  /** Asks the disk whether the run is still this coordinator's, right before something is written. */
  ours(): boolean
  /** The record changed. */
  save(): void
  now(): number
  log(line: string): void
}

/** A CLI that was started for a turn. */
interface Started { transport?: AgentTransport; heard: boolean; code?: number | null; gone: Promise<void> }

const FRESH = 'New conversation. The agent no longer sees the messages above; they stay here for you.'
/** The CLI cannot go on with a session: it is gone, or something else still holds it. */
const FORGOTTEN = /no longer has this conversation|could not be resumed|still using this conversation/i

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e)) || 'Something went wrong.'
const later = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/** What the agent wrote after its last tool call, or all it wrote when nothing came after one. Never cut: a plan is long. */
function replyOf(messages: Message[]): string {
  const parts = messages.filter(m => m.role === 'agent').flatMap(m => m.parts)
  const texts = (from: number) => parts.slice(from).flatMap(p => p.type === 'text' && p.text.trim() ? [p.text.trim()] : []).join('\n\n')
  return texts(parts.findLastIndex(p => p.type === 'tool' || p.type === 'approval' || p.type === 'question') + 1) || texts(0)
}

export function sliceTurns(world: TurnWorld, options: TurnOptions) {
  const { run, store, now, log } = world

  /* ---------- chats ---------- */

  const chats = new Map<string, Thread>()
  const revs = new Map<string, number>()
  const nextRev = revisions(now)
  /** Chats with something in them that is not saved yet. */
  const unsaved = new Set<string>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  let refused = false

  /** False: it has to be tried again. */
  function saveChat(t: Thread): boolean {
    clearTimeout(timers.get(t.id))
    timers.delete(t.id)
    // Deleted elsewhere: the next turn makes a new one.
    if (chats.get(t.id) !== t) return true
    unsaved.add(t.id)
    // While a coordinator has the run its copy counts: one that was written meanwhile is replaced.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!world.ours()) return false
      const base = revs.get(t.id) ?? 0
      const rev = nextRev(base)
      try {
        const answer = store.put('chats', t.id, base, rev, JSON.stringify(t))
        if (answer === 'ok' || answer === 'gone') {
          unsaved.delete(t.id)
          if (answer === 'ok') revs.set(t.id, rev)
          else chats.delete(t.id)
          if (refused) log('Chats are saved again.')
          refused = false
          return true
        }
        revs.set(t.id, store.rev('chats', t.id) ?? rev)
      } catch (e) {
        if (!refused) log(`A chat could not be saved, tried again: ${messageOf(e)}`)
        refused = true
        break
      }
    }
    saveSoon(t)
    return false
  }

  function saveSoon(t: Thread): void {
    unsaved.add(t.id)
    if (!timers.has(t.id)) timers.set(t.id, setTimeout(() => saveChat(t), options.chatSaveMs ?? 3000))
  }

  function readChat(id: string | undefined): Thread | undefined {
    const saved = id ? store.read('chats', id) : null
    if (!saved) return undefined
    try {
      const t = JSON.parse(saved.text) as Thread
      if (!t || t.id !== id || !Array.isArray(t.messages) || t.team?.run !== run.id) return undefined
      // The coordinator that wrote it ended in the middle of a turn.
      if (t.status === 'running') settleParts(t.messages, 'stopped')
      revs.set(t.id, saved.rev)
      return t
    } catch { return undefined }
  }

  /** The chat of a part, in line with the job. A new one when there is none, or somebody deleted it. */
  function chatFor(job: TurnJob): Thread {
    const id = run.chats[job.who]
    // Deleted while nobody wrote in it.
    if (id && chats.has(id) && store.rev('chats', id) === null && !store.read('chats', id) && !unsaved.has(id)) chats.delete(id)
    let t = (id && chats.get(id)) || readChat(id)
    if (!t) {
      const at = now()
      t = {
        id: `t-${at.toString(36)}${Math.random().toString(36).slice(2, 8)}`, projectPath: run.projectPath, title: job.title,
        agent: job.choice.agent, model: job.choice.model, effort: job.choice.effort, mode: 'auto', status: 'working', messages: [],
        createdAt: at, updatedAt: at, seen: true, branch: job.folder.branch, team: { run: run.id, persona: job.who },
      }
      run.chats[job.who] = t.id
      touch(run, at)
      world.save()
    }
    chats.set(t.id, t)
    return t
  }

  /* ---------- turns ---------- */

  /** By part: hands words to the turn going on there. */
  const live = new Map<string, (text: string) => Promise<boolean>>()

  async function turn(job: TurnJob, signal: AbortSignal): Promise<TurnOutcome> {
    if (signal.aborted) return { status: 'stopped', text: '', notStarted: true }
    const { agent } = job.choice
    const cli = cliOf(agent)
    const adapter = options.adapters[cli]
    if (!adapter) return { status: 'error', text: '', error: `${cli} is not installed in the environment.`, notStarted: true }
    const provider = isProvider(agent) ? options.handoff.providers[agent] : undefined
    if (isProvider(agent) && !provider) return { status: 'error', text: '', error: `No key for ${agent} was handed to the environment.`, notStarted: true }

    const t = chatFor(job)
    const from = t.messages.length
    const began = now()
    let result = await converse(t, job, adapter, provider, signal, job.fresh)
    if (result.forgotten && !signal.aborted) {
      log(`${job.who}: its conversation cannot go on, so a new one starts.`)
      t.messages.length = from
      result = await converse(t, job, adapter, provider, signal, true)
    }
    const { outcome } = result
    log(`${job.who}: turn of ${agent} ${outcome.status}${outcome.status === 'error' ? ` (${kindOf(outcome.error ?? '')})` : ''}, ${Math.round((now() - began) / 1000)} s`)
    return outcome
  }

  /** One turn. `forgotten`: the CLI did not find the conversation it was to go on with. */
  async function converse(t: Thread, job: TurnJob, adapter: AgentAdapter, provider: HandoffProvider | undefined, signal: AbortSignal, fresh: boolean): Promise<{ outcome: TurnOutcome; forgotten: boolean }> {
    const { agent, model, effort } = job.choice
    const cli = cliOf(agent)
    const ending = { ...(cli === 'opencode' ? ENDING_OPENCODE : ENDING), ...options.ending }
    const place = world.prefix + job.folder.path
    if (fresh || t.agent !== agent || t.worktree !== place || !t.sessionId) {
      t.sessionId = null
      for (const key of ['context', 'cache', 'carry', 'history'] as const) delete t[key]
      if (t.messages.length) t.messages.push({ id: msgId(), role: 'agent', parts: [{ type: 'notice', level: 'info', text: FRESH }], createdAt: now() })
    }
    Object.assign(t, { title: job.title, agent, model, effort, mode: 'auto', worktree: place, branch: job.folder.branch })
    const resumes = !!t.sessionId
    const prompt = [job.prompt, attachmentNote(job.attachments)].filter(Boolean).join('\n\n')
    t.messages.push({ id: msgId(), role: 'user', parts: [{ type: 'text', text: prompt }], createdAt: now(), fromAgent: true })
    const asked = t.messages.length
    t.updatedAt = now()

    let agentRun: AgentRun | undefined
    let steerable = false
    const shown = startTurn(t, {
      changed: () => saveSoon(t),
      approval: id => agentRun?.respondApproval(id, false),
      question: id => agentRun?.answerQuestion?.(id, null),
    }, now)
    saveChat(t)

    /* What the turn is doing, for those who watch it. */
    let signs = 0
    const tools = new Set<string>()
    const commands = new Map<string, string>()
    const tasks = new Map<string, { title: string; command?: string }>()
    const emit = (e: AgentEvent): void => {
      signs++
      if (e.type === 'tool-start') tools.add(e.id)
      else if (e.type === 'tool-end') tools.delete(e.id)
      if (!('agent' in e && e.agent)) {
        if ((e.type === 'tool-start' || e.type === 'tool-update') && e.target) commands.set(e.id, e.target)
        else if (e.type === 'task-start') tasks.set(e.id, { title: e.title, command: e.toolId ? commands.get(e.toolId) : undefined })
        else if (e.type === 'task-end') tasks.delete(e.id)
      }
      if (e.type === 'answered') watch.answered()
      else if (e.type === 'resume') watch.resumed()
      else if (e.type === 'turn-end') {
        watch.end()
        // How a CLI ends that is being ended says nothing.
        if (wrapped && e.status === 'stopped') return shown.emit({ type: 'turn-end', status: 'done' })
        if (cut === 'signal' && e.status === 'error') return shown.emit({ type: 'turn-end', status: 'stopped' })
        if (cut === 'silent' && e.status !== 'done') return shown.emit({ type: 'turn-end', status: 'error', error: SILENT_ERROR })
      }
      shown.emit(e)
    }

    /* Ending it. */
    let cut: 'signal' | 'silent' | undefined
    let cutAt = 0
    /** Its reply was there, and what it left running is being stopped. */
    let wrapped = false
    const deadlines: ReturnType<typeof setTimeout>[] = []
    const after = (ms: number, work: () => void) => { deadlines.push(setTimeout(work, ms)) }
    const kill = () => { for (const p of started) if (p.code === undefined) p.transport?.kill().catch(() => {}) }
    function cutOff(why: 'signal' | 'silent'): void {
      if (cut || shown.ended) return
      cut = why
      cutAt = Date.now()
      try { agentRun?.interrupt() } catch { /* it is ended below */ }
      after(ending.react, kill)
      after(ending.react + ending.die, () => emit({ type: 'turn-end', status: 'stopped' }))
    }

    const titles = () => [...tasks.values()].map(x => x.title)
    const watch = watchBackground({
      endless: () => allEndless([...tasks.values()].map(x => [x.command, x.title])),
      async remind(leftMs) {
        const took = await hand(backgroundReminder(titles(), leftMs))
        log(`${job.who}: background work goes on after the reply; the agent was ${took ? '' : 'not '}reminded.`)
        return took
      },
      wrapUp(why) {
        if (shown.ended) return
        log(`${job.who}: background work that was left running is stopped.`)
        shown.messages.at(-1)?.parts.push({ type: 'notice', level: 'info', text: backgroundStoppedNotice(titles(), why, options.background?.limitMs) })
        after(WRAP_MS, () => emit({ type: 'turn-end', status: 'done' }))
        wrapped = true
        // OpenCode's `wrapUp` only ends the CLI (`ENDING_OPENCODE`).
        if (cli === 'opencode') agentRun?.interrupt()
        else if (agentRun?.wrapUp) agentRun.wrapUp()
        else emit({ type: 'turn-end', status: 'done' })
      },
    }, options.background)

    async function hand(text: string): Promise<boolean> {
      if (!steerable || shown.ended || cut || !agentRun?.steer) return false
      const undo = shown.steered(text)
      const took = await agentRun.steer({ prompt: text, images: [], readDirs: [] }).catch(() => false)
      if (!took) undo()
      return took
    }

    const started: Started[] = []
    let starts = 0
    const spawn: SpawnFn = async (args, handlers, env) => {
      starts++
      const start = options.spawnFor(cli, provider, job.folder.path)
      let exited = (): void => {}
      const p: Started = { heard: false, gone: new Promise(resolve => { exited = resolve }) }
      // Something in Mango that stumbles over what a CLI says ends the turn, not the coordinator.
      const safely = (work: () => void) => {
        try { work() } catch (e) {
          log(`${job.who}: the output of ${cli} could not be read: ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
          emit({ type: 'turn-end', status: 'error', error: 'Mango could not read what the agent sent.' })
        }
      }
      p.transport = await start(args, {
        onLine: (line) => { p.heard = true; safely(() => handlers.onLine(line)) },
        onStderr: line => safely(() => handlers.onStderr?.(line)),
        onExit: (code) => { p.code = code; exited(); safely(() => handlers.onExit?.(code)) },
      }, env)
      started.push(p)
      return p.transport
    }

    const onAbort = () => cutOff('signal')
    log(`${job.who}: turn of ${agent} starts`)
    try {
      agentRun = adapter.run({
        cwd: job.folder.path, prompt, images: [], readDirs: [], model, mode: 'auto', effort,
        sessionId: t.sessionId ?? null, needContext: !(t.context && t.context.max > 0),
        ...(job.system ? { appendSystemPrompt: cli === 'claude' ? job.system.replace(/\s*\n\s*/g, ' ') : job.system } : {}),
        ...(provider ? { provider: provider.name } : {}),
        ...(options.hasScreen?.() ? { mcpServers: [screenServer()] } : {}),
        spawn, emit,
        onSteerReady: () => { steerable = true },
      })
    } catch (e) {
      emit({ type: 'turn-end', status: 'error', error: messageOf(e) })
    }
    live.set(job.who, hand)
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
    const silence = watchSilence({ state: () => ({ at: signs, busy: tools.size + tasks.size > 0 }), stop: () => cutOff('silent') }, options.silence)

    const ended = await shown.finished
    silence.end()
    watch.end()
    signal.removeEventListener('abort', onAbort)
    for (const d of deadlines) clearTimeout(d)
    if (live.get(job.who) === hand) live.delete(job.who)
    saveChat(t)
    const since = Date.now() - cutAt
    await gone(started, cut ? ending.react - since : ending.exit, cut ? Math.max(100, ending.react + ending.die + 300 - since) : ending.die + 500, kill)

    const messages = t.messages.slice(asked)
    if (ended.status === 'done') return { outcome: { status: 'done', text: replyOf(messages) }, forgotten: false }
    if (ended.status === 'stopped') return { outcome: { status: 'stopped', text: '' }, forgotten: false }
    const error = failureOf(t.messages, asked - 1) ?? ended.error ?? 'The agent stopped unexpectedly.'
    const forgotten = resumes && FORGOTTEN.test(error)
    // The prompt reaches an agent only through a CLI that runs.
    const never = starts > 0 && (!started.length || started.every(p => !p.heard && p.code === 127))
    return { outcome: { status: 'error', text: '', error, ...(never ? { notStarted: true as const } : {}) }, forgotten }
  }

  /** A CLI must not work in the copy any more after its turn, nor hold the conversation. One that stays for `ms` is ended, and has `die` for it. */
  async function gone(started: Started[], ms: number, die: number, kill: () => void): Promise<void> {
    if (started.every(p => p.code !== undefined)) return
    const all = Promise.all(started.map(p => p.gone))
    if (ms > 0) await Promise.race([all, later(ms)])
    if (started.every(p => p.code !== undefined)) return
    kill()
    await Promise.race([all, later(die)])
  }

  return {
    turn,
    steer: async (who: string, text: string): Promise<boolean> => await live.get(who)?.(text) ?? false,
    /** Writes every chat that has something new. False: some could not be. */
    saveAll(): boolean {
      let all = true
      for (const id of [...unsaved]) {
        const t = chats.get(id)
        if (t && !saveChat(t)) all = false
      }
      return all
    },
    /** Nothing is written any more. */
    close(): void {
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
      unsaved.clear()
      chats.clear()
    },
  }
}
