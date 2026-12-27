/**
 * The coordinator: drives one remote project's Orchestrator run inside its environment, so the team keeps working with
 * Mango closed. It is one more computer in the sync model (`utils/sharedRuns.ts`): it reads the run from the shared
 * folder, names itself the driver `environment`, drives it with the same engine (`drive`), and writes the run and its
 * team's chats back there directly on disk (`shared.ts`), where desktops and the phone read them as they always do.
 *
 * - Turns run through the real adapters, as plain child processes in the project folder, in Full auto. An approval that
 *   still comes is denied and a question dismissed (`turn.ts`). No browser tools, no `mango-agents`, no user MCP servers;
 *   the screenshot tool (`mango-screen`) when the environment has a desktop.
 * - Saving: the run after every step of the engine and at least every `beatMs`; each chat during its turn at most every
 *   `chatSaveMs` and at its end. A save refused because another computer saved the run since means it was taken over
 *   (Resume elsewhere): the coordinator stops at once and writes nothing more (that copy stands). A chat saved by
 *   someone else meanwhile is overwritten: while a coordinator drives, its team's chats are read-only everywhere else.
 * - Control: `<runId>.control` in the coordinator's folder is read about every second: `pause` lets the turns in flight
 *   end (the engine's Pause), `stop` interrupts them (Stop); the file is removed once acted on. `terminate()` (SIGTERM)
 *   is a Stop. `<runId>.alive` is touched every `aliveMs` while it runs and removed at the end.
 * - The person's messages: `<runId>.inbox/` is read with the control file (and once at the start, for any left by a
 *   coordinator that ended): each is added to the run (`addMessage`, the desktop's id kept), and one marked `steer` is
 *   handed to the lead's turn going now when it can take it (`AgentRun.steer`), as on the desktop.
 * - Every way out saves a truthful status first (done, paused, failed, or stopped), except when the run was taken over.
 * - One coordinator per run: it claims the run (`claim`, its pid in `<runId>.owner`) before reading it, and while it
 *   holds that the environment refuses every desktop's save of the run (`RUN_PUT` in `chats_remote.rs`).
 * - Never backwards: every save keeps the newest event of the copy saved (`<id>.tip`). A coordinator handed a copy that
 *   lacks it (an older copy written over the newer one) does not drive it: it puts back the newest checkpoint that holds
 *   the tip, paused, with the person's messages from the older copy, or, with none left, pauses that copy with a note
 *   and forgets the tip, so a Resume after reading it goes on from it.
 *
 * No Node APIs here (the store and the CLIs come in from `main.ts`), so the browser preview runs it too (`preview.ts`).
 * Tested with fake adapters and a temporary home (`tests/coordinator.test.ts`); `main.ts` is the program.
 */

import type { AgentAdapter, AgentRun, SpawnFn } from '../agents/types.ts'
import { screenServer } from '../agents/screen.ts'
import type { Message, Thread } from '../types/chat.ts'
import { cliOf, isProvider } from '../types/chat.ts'
import type { Orchestration, Persona } from '../types/orchestration.ts'
import {
  addMessage, AFTER_PHASES, jobInput, leadOf, liveMessagePrompt, normalizeOrchestration, pause as pauseRun, personaOf,
  resume as resumeRun, startRun, systemPromptFor, titleOf, waitingMessages,
} from '../utils/orchestration.ts'
import { JOB_BACKGROUND_LIMIT_MS, backgroundReminder, backgroundStoppedNotice, createControl, drive, noteText, SILENT_ERROR, watchBackground, watchSilence, type DriveEnd, type TurnResult } from '../utils/orchestrationEngine.ts'
import { finalReply, failureOf } from '../utils/callAgent.ts'
import type { TrackerDeps } from '../utils/orchestrationTracker.ts'
import type { Handoff, HandoffProvider } from './providers.ts'
import { revisions, type CoordinatorStore } from './store.ts'
import { allEndless } from '../utils/backgroundWork.ts'
import { msgId, startTurn } from './turn.ts'
import { ghTracker, type GhExec } from './tracker.ts'
import { workspaceSession, type WorkspaceDriver } from '../utils/workerWorktrees.ts'
import { interruptAttempts, observeAnswer } from '../utils/runObservations.ts'
import { applyInboxAction, observedChecks, validInboxFiles, type InboxPayload } from '../utils/runInbox.ts'
import { enforcesReadOnly } from '../utils/runCapabilities.ts'
import { matchingEvidence, observedResults, reusableEvidence, reusedResults, reuseNote, verifyCommands } from '../utils/runEvidence.ts'
import { attachmentNote } from '../utils/attachments/shared.ts'
import { historyTip, holdsTip, lostTo, runEnvelope, supportedEnvelope } from '../utils/sharedRuns.ts'
import type { EngineDeps } from '../utils/orchestrationEngine.ts'

/** The driver a run driven in its environment names (no computer has it). */
export const ENVIRONMENT = 'environment'

export interface CoordinatorOptions {
  runId: string
  /** The project's folder inside the instance. */
  dir: string
  /** What stands for this environment in shared files (`@`, as `utils/envShared.ts` writes `env://@`). */
  host: string
  /** Where the run, the chats and the coordinator's own files are (`diskStore` in the environment). */
  store: CoordinatorStore
  handoff: Handoff
  adapters: Partial<Record<'claude' | 'codex' | 'opencode', AgentAdapter>>
  /** How a CLI is started (`bin` is the CLI's name); `provider`: a provider persona's environment. */
  spawnFor(bin: 'claude' | 'codex' | 'opencode', provider?: HandoffProvider, workdir?: string): SpawnFn
  /** Whether the environment has the screenshot tool (`agents/screen.ts`); asked for each turn. */
  hasScreen?(): boolean
  workspace?: WorkspaceDriver
  /** `gh` inside the environment, for a run that plans on GitHub. */
  gh?: GhExec
  /** The project's GitHub repository there, from its remote (`EngineDeps.connect`). */
  connect?: () => Promise<string | null>
  workflow?: import('../utils/orchestrationWorkflow.ts').Workflow
  /** The ordinary push; `authorize` is called right before the push itself, after the push's own reads, and throws to refuse. */
  push?: (repo: string, authorize: () => void) => Promise<void>
  log(line: string): void
  now?(): number
  /** The engine's waits (`EngineDeps.sleep`); tests give a short one. */
  sleep?(ms: number): Promise<void>
  controlPollMs?: number
  aliveMs?: number
  beatMs?: number
  chatSaveMs?: number
  /** When a turn with no sign of life is stopped (`watchSilence`). */
  silence?: { everyMs?: number; silentMs?: number; busyMs?: number }
  /** When a turn left waiting on background work stops a server, reminds its agent, and stops the rest (`watchBackground`). */
  backgroundGraceMs?: number
  backgroundRemindMs?: number
  backgroundLimitMs?: number
}

/** How the coordinator ended: exit code 0 after a truthful save, 2 when there was nothing it could drive. */
export interface CoordinatorEnd {
  code: number
  /** `done`, `paused`, `failed`, `stopped`, `lost` (taken over elsewhere), `unreadable`, `not-running`. */
  end: string
}

export interface CoordinatorHandle {
  done: Promise<CoordinatorEnd>
  /** SIGTERM: stop the turns now, save, end. */
  terminate(): void
}

const FRESH_PHASE = (n: number, title: string) => `New conversation for phase ${n}: ${title}. The agent no longer sees the messages above; they stay here for you.`
const FRESH_AFTER = 'New conversation for the final check and summary. The agent no longer sees the messages above; they stay here for you.'
/** A turn refused before its agent started: nothing ran, so nothing of it needs undoing or reading. */
const NOT_STARTED = { status: 'stopped', text: '', notStarted: true } as TurnResult

export function startCoordinator(opts: CoordinatorOptions): CoordinatorHandle {
  const control = createControl()
  const active = new Set<AgentRun>()
  let terminated = false
  const stopNow = () => {
    control.stop()
    for (const r of active) { try { r.interrupt() } catch { /* ends anyway */ } }
  }
  const done = run(opts, control, active, stopNow, () => terminated).catch((e) => {
    opts.log(`The coordinator failed: ${e instanceof Error ? e.message : String(e)}`)
    return { code: 1, end: 'failed' }
  }).finally(() => opts.store.release?.())
  return {
    done,
    terminate() {
      if (terminated) return
      terminated = true
      opts.log('Asked to end: stopping the team.')
      stopNow()
    },
  }
}

async function run(opts: CoordinatorOptions, control: ReturnType<typeof createControl>, active: Set<AgentRun>, stopNow: () => void, terminated: () => boolean): Promise<CoordinatorEnd> {
  const now = () => opts.now?.() ?? Date.now()
  const log = opts.log
  const folders = opts.store
  const nextRev = revisions(now)
  const prefix = opts.host.startsWith('env://') ? opts.host : `env://${opts.host || '@'}`
  const dir = opts.dir.replace(/\/+$/, '') || '/'

  if (folders.claim && !folders.claim()) {
    log(`Another coordinator drives the run ${opts.runId}: nothing to do.`)
    return { code: 2, end: 'owned' }
  }

  // ---- The run, as the envelope holds it.
  const read = folders.read('runs', opts.runId)
  let raw: Record<string, unknown> | null = null
  let driver: string | null = null
  try {
    const env = read ? JSON.parse(read.text) : null
    if (supportedEnvelope(env)) {
      raw = env.run
      driver = typeof env.driver === 'string' && env.driver.trim() ? env.driver : null
    }
  } catch { /* unreadable */ }
  const loaded = raw ? normalizeOrchestration(raw) : null
  if (!raw || !loaded || loaded.id !== opts.runId) {
    log(`The run ${opts.runId} cannot be read: nothing to drive.`)
    return { code: 2, end: 'unreadable' }
  }
  if (loaded.projectPath !== `${prefix}${dir}`) {
    log(`The run ${opts.runId} belongs to another folder: nothing to drive.`)
    return { code: 2, end: 'unreadable' }
  }
  // Running and driven by another computer (a delayed start after that computer took it over): theirs, untouched.
  if (lostTo({ raw, driver }, ENVIRONMENT)) {
    log(`Another computer drives the run ${opts.runId}: nothing to do.`)
    return { code: 2, end: 'owned' }
  }
  const tip = folders.readTip?.() ?? null
  if (!holdsTip(loaded, tip)) return behind(opts, loaded, read!.rev, tip!, nextRev)
  const o: Orchestration = loaded
  if (o.format === 2 && (o.settings.planFirst && !enforcesReadOnly(leadOf(o)) ||
    o.workflow?.readOnly && o.personas.some(p => !enforcesReadOnly(p)))) {
    log('This coordinator requires Codex for read-only turns.')
    return { code: 2, end: 'unreadable' }
  }
  // `normalizeOrchestration` pauses a run saved as running (right after a crash); here the desktop asked for it to run.
  if (raw.status === 'running') {
    o.status = 'running'
    if (typeof raw.note !== 'string' || !raw.note.trim()) { delete o.note; delete o.noteCode }
    o.runningSince = now()
  } else if (o.status === 'paused' || o.status === 'failed') resumeRun(o, now())
  else if (o.status === 'draft') startRun(o, now())
  else {
    log(`The run ${opts.runId} is ${o.status}: nothing to drive.`)
    return { code: 0, end: 'not-running' }
  }
  interruptAttempts(o)
  let runRev = read!.rev
  let lost = false
  let savedOk = false
  let waiting = false
  let wake: (() => void) | undefined
  /** An accepted answer or message whose save was refused (busy): the run wakes once that save went through. */
  let owedWake = false

  // A silent takeover need not be accompanied by a control or inbox message.
  // Never claim again here. Only the original driver can authorize a command.
  function stillOwned(checkRevision = false): boolean {
    if (lost) return false
    if (folders.owns?.() !== false && (!checkRevision || folders.rev('runs', o.id) === runRev)) return true
    lost = true
    log('Run ownership changed. Stopping this coordinator.')
    stopNow()
    wake?.()
    return false
  }

  /** Saves the run with driver `environment`; a refusal means another computer took it over. */
  const saveRun = () => {
    if (!stillOwned()) return
    savedOk = false
    const rev = nextRev(runRev)
    if (o.format) o.revision = (o.revision ?? 0) + 1
    // Keep driver ownership while sleeping on a decision. A real pause or stop releases it.
    const record = o.waiting && o.outcome?.kind !== 'incomplete' && o.status === 'paused' && !control.pausing && !control.stopping ? { ...o, status: 'running' } : o
    const data = runEnvelope(JSON.stringify(record), ENVIRONMENT, o.format)
    let answer
    try {
      answer = folders.put('runs', o.id, runRev, rev, data)
    } catch (e) {
      log(`Could not save the run: ${e instanceof Error ? e.message : String(e)}`)
      return
    }
    if (answer === 'ok') {
      runRev = rev
      savedOk = true
      folders.writeTip?.(historyTip(record) ?? null)
      if (owedWake) { owedWake = false; if (waiting) wake?.() }
      return
    }
    if (answer === 'busy') { log('The run is being saved elsewhere this moment: saved with the next step.'); return }
    lost = true
    log(answer === 'gone' ? 'The run was deleted elsewhere: stopping.' : 'Another computer saved the run since: it is theirs now; stopping.')
    stopNow()
  }

  // ---- The team's chats.
  const chats = new Map<string, Thread>()
  const chatRev = new Map<string, number>()
  const chatTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const goneChats = new Set<string>()
  const saveChat = (t: Thread) => {
    const timer = chatTimers.get(t.id)
    if (timer) { clearTimeout(timer); chatTimers.delete(t.id) }
    // Taken over: the new driver's copies of the team's chats stand. Ownership and the run's revision are read again
    // before every write (a delayed save, a retry, the last ones at the end), not only the flag a run save left.
    if (goneChats.has(t.id)) return
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!stillOwned(true)) return
      const base = chatRev.get(t.id) ?? 0
      const rev = nextRev(base)
      let answer
      try {
        answer = folders.put('chats', t.id, base, rev, JSON.stringify(t))
      } catch (e) {
        log(`Could not save a chat: ${e instanceof Error ? e.message : String(e)}`)
        return
      }
      if (answer === 'ok') { chatRev.set(t.id, rev); return }
      if (answer === 'gone') { goneChats.add(t.id); return }
      // Someone wrote in it meanwhile: while the coordinator drives, its copy is the one that counts.
      chatRev.set(t.id, folders.rev('chats', t.id) ?? rev)
    }
  }
  const saveChatSoon = (t: Thread) => {
    if (lost || chatTimers.has(t.id)) return
    chatTimers.set(t.id, setTimeout(() => { chatTimers.delete(t.id); saveChat(t) }, opts.chatSaveMs ?? 3000))
  }

  const chatFor = (p: Persona): Thread => {
    const id = o.chats[p.id]
    let t = id ? chats.get(id) : undefined
    if (!t && id && !goneChats.has(id)) {
      const saved = folders.read('chats', id)
      try {
        const v = saved ? JSON.parse(saved.text) as Thread : null
        if (v && v.id === id && Array.isArray(v.messages)) {
          t = v
          chatRev.set(id, saved!.rev)
        }
      } catch { /* a new one below */ }
    }
    if (!t) {
      const at = now()
      t = {
        id: `t-${at.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        projectPath: o.projectPath,
        title: p.name || 'Team member',
        agent: p.agent, model: p.model, mode: 'auto', effort: p.effort ?? null,
        status: 'working', messages: [], createdAt: at, updatedAt: at, seen: true, branch: null,
        team: { run: o.id, persona: p.id },
      }
      o.chats[p.id] = t.id
      saveRun()
    }
    // It follows its persona, as on the desktop (`syncTeamChat`); another agent starts a conversation of its own.
    if (t.agent !== p.agent) { t.agent = p.agent; t.sessionId = null; t.context = undefined }
    Object.assign(t, { title: p.name || t.title, model: p.model, effort: p.effort ?? null, mode: 'auto' })
    if (t.status === 'running' || t.status === 'queued' || t.status === 'waiting') t.status = 'working'
    chats.set(t.id, t)
    return t
  }

  /** Saved, still ours, and the control file and inbox read: the engine checks Pause, Stop and messages right after. */
  const checkpoint = async () => {
    saveRun()
    if (!savedOk || lost) throw new Error('This coordinator could not save the run.')
    readControl()
    if (lost) throw new Error('This coordinator could not save the run.')
  }
  /**
   * A mutation's authorization as this coordinator gives it to a driver: the control file and the inbox are read first (a
   * Pause, Stop, the person's message or an answered decision left meanwhile), then ownership, then the run's own guard.
   * Synchronous, like every read of the store here, and called again by a driver right before it changes anything.
   */
  const reauthorize = (authorize: () => void) => () => {
    readControl()
    if (!stillOwned(true)) throw new Error('Another computer drives this run now.')
    authorize()
  }
  const workspaceDriver = opts.workspace ?? (async () => { throw new Error('No workspace driver.') })
  const workspace = workspaceSession(o, async (request, authorize) => {
    if (lost) throw new Error('Another computer drives this run now.')
    if (!authorize) return workspaceDriver(request)
    const guard = reauthorize(authorize)
    guard()
    return workspaceDriver(request, guard)
  }, checkpoint, () => lost || control.stopping || control.pausing)
  const runTurn: EngineDeps['runTurn'] = async (personaId, prompt, topts = {}, current, observer): Promise<TurnResult> => {
    const p = personaOf(o, personaId)
    if (!p) return { status: 'error', text: '', error: 'This persona is no longer in the team', notStarted: true }
    if (lost || control.stopping) return NOT_STARTED
    const cli = cliOf(p.agent)
    const adapter = opts.adapters[cli]
    // Refused before any agent received the prompt: `notStarted`, so a manual recheck keeps the person's authorization.
    if (!adapter) return { status: 'error', text: '', error: `${cli} cannot run here`, notStarted: true }
    const provider = isProvider(p.agent) ? opts.handoff.providers[p.agent] : undefined
    if (isProvider(p.agent) && !provider) return { status: 'error', text: '', error: `No key for ${p.agent} was handed to the environment`, notStarted: true }
    if (topts.readOnly && !enforcesReadOnly({ agent: cli })) return { status: 'error', text: '', error: 'Read-only turns require Codex.', notStarted: true }
    const worktree = await workspace.before(topts.phase, topts.task)
    // Checks that already passed on exactly this content (`utils/runEvidence.ts`): the job is told, never made to rerun.
    const phase = topts.phase
    const offered = o.format && phase && !topts.task?.isolated ? reusableEvidence(phase) : []
    const matching = offered.length && !lost && !control.stopping ? matchingEvidence(offered, await workspace.verify(phase!, verifyCommands(offered))) : []
    const reuse = reuseNote(matching, id => personaOf(o, id)?.name || id, p.role === 'reviewer')
    readControl()
    const refused = () => lost || control.stopping || control.pausing || !!current && !current()
    if (refused()) return NOT_STARTED
    const t = chatFor(p)
    // Making the chat can save the run (its mapping), and that save can find the run taken over.
    if (refused()) return NOT_STARTED
    const previous = t.worktree
    t.worktree = worktree ? prefix + worktree.path : undefined
    t.branch = worktree?.branch ?? null
    if (topts.readOnly) t.mode = 'plan'
    if (topts.fresh || (previous ?? null) !== (t.worktree ?? null)) {
      t.sessionId = null
      t.context = undefined
      delete t.carry
      delete t.history
      const phase = topts.part !== undefined && topts.part >= 0 && topts.part < AFTER_PHASES ? o.phases[topts.part] : undefined
      if (topts.fresh) t.messages.push({ id: msgId(), role: 'agent', parts: [{ type: 'notice', level: 'info', text: phase ? FRESH_PHASE(topts.part! + 1, phase.title) : FRESH_AFTER }], createdAt: now() })
    }
    const text = [jobInput(o, p, reuse ? prompt + '\n\n' + reuse : prompt, !t.sessionId).prompt, attachmentNote(topts.attachments ?? [])].filter(Boolean).join('\n\n')
    const job: Message = { id: msgId(), role: 'user', parts: [{ type: 'text', text }], createdAt: now(), fromAgent: true }
    t.messages.push(job)
    const askedAt = t.messages.length - 1
    t.updatedAt = now()
    saveChat(t)
    let spawnFor: SpawnFn
    try {
      spawnFor = opts.spawnFor(cli, provider, worktree?.path)
    } catch (e) {
      return { status: 'error', text: '', error: e instanceof Error ? e.message : String(e), notStarted: true }
    }
    // Whether a CLI process may have started for this turn. The prompt reaches an agent only through one, so a turn that
    // failed when every start was refused (its provider's environment could not be prepared) demonstrably never ran. A
    // start still pending or one that answered stays uncertain.
    let starts = 0
    let refusedStarts = 0
    const spawn: SpawnFn = async (...args) => {
      starts++
      try {
        return await spawnFor(...args)
      } catch (e) {
        refusedStarts++
        throw e
      }
    }
    readControl()
    if (refused()) return NOT_STARTED
    const sys = systemPromptFor(o, p)
    let agentRun: AgentRun | null = null
    let steerable = false
    const turn = startTurn(t, {
      changed: () => saveChatSoon(t),
      approval: id => agentRun?.respondApproval(id, false),
      question: id => agentRun?.answerQuestion?.(id, null),
    }, now)
    // The agent answered and only background work keeps the turn open: bounded, since nobody here can stop it.
    const running = new Map<string, { title: string; command?: string }>()
    const commands = new Map<string, string>()
    const titles = () => [...running.values()].map(x => x.title)
    let stoppedWork: string[] | undefined
    // A hanging turn of an unattended run is stopped, and the run repairs it.
    let alive = 0
    let silent = false
    const tools = new Set<string>()
    const limitMs = opts.backgroundLimitMs ?? JOB_BACKGROUND_LIMIT_MS
    const watch = watchBackground({
      endless: () => allEndless([...running.values()].map(x => [x.command, x.title])),
      async remind(leftMs) {
        if (turn.ended || !agentRun?.steer) return false
        const reminder = backgroundReminder(titles(), leftMs)
        const undo = turn.steered(reminder)
        const took = await agentRun.steer({ prompt: reminder, images: [], readDirs: [] }).catch(() => false)
        if (!took) undo()
        log(`${p.name || p.id}: background work still running after the reply; ${took ? 'reminded' : 'could not remind'} the agent.`)
        return took
      },
      wrapUp(why) {
        if (turn.ended || !agentRun?.wrapUp) return
        const what = titles()
        // A server or watcher proves nothing: only work stopped at the limit leaves the reply unverified.
        if (why === 'limit') stoppedWork = what
        turn.messages.at(-1)?.parts.push({ type: 'notice', level: 'info', text: backgroundStoppedNotice(what, why, limitMs) })
        log(`${p.name || p.id}: ${why === 'endless' ? 'a server or watcher was left running after the reply' : 'background work still running at the limit'}; stopping it.`)
        agentRun.wrapUp()
      },
    }, { graceMs: opts.backgroundGraceMs, remindMs: opts.backgroundRemindMs, limitMs })
    const emit: typeof turn.emit = (e) => {
      const mine = !('agent' in e && e.agent)
      alive++
      if (e.type === 'tool-start') tools.add(e.id)
      else if (e.type === 'tool-end') tools.delete(e.id)
      if (mine && e.type === 'tool-start' && e.target) commands.set(e.id, e.target)
      else if (mine && e.type === 'tool-update' && e.target) commands.set(e.id, e.target)
      else if (mine && e.type === 'task-start') running.set(e.id, { title: e.title, ...(e.toolId && commands.has(e.toolId) ? { command: commands.get(e.toolId) } : {}) })
      else if (mine && e.type === 'task-end') running.delete(e.id)
      else if (e.type === 'answered') watch.answered()
      else if (e.type === 'resume') watch.resumed()
      else if (e.type === 'turn-end') watch.end()
      turn.emit(e)
    }
    log(`${p.name || p.id}: starting turn`)
    try {
      agentRun = adapter.run({
        cwd: worktree?.path ?? dir, prompt: text, images: [], readDirs: [], model: p.model, mode: topts.readOnly ? 'plan' : 'auto', effort: p.effort ?? null,
        sessionId: t.sessionId ?? null, needContext: !(t.context && t.context.max > 0),
        ...(sys ? { appendSystemPrompt: cli === 'claude' ? sys.replace(/\s*\n\s*/g, ' ') : sys } : {}),
        ...(provider ? { provider: provider.name } : {}),
        ...(!topts.readOnly && opts.hasScreen?.() ? { mcpServers: [screenServer()] } : {}),
        spawn,
        onSteerReady: () => { steerable = true },
        emit,
      })
      active.add(agentRun)
      observer?.started(p.model)
      const mine = agentRun
      live.set(personaId, async (message) => {
        if (!steerable || turn.ended || !mine.steer) return false
        const undo = turn.steered(message)
        const took = await mine.steer({ prompt: message, images: [], readDirs: [] }).catch(() => false)
        if (!took) undo()
        return took
      })
      if (control.stopping) agentRun.interrupt()
    } catch (e) {
      emit({ type: 'turn-end', status: 'error', error: e instanceof Error ? e.message : String(e) })
    }
    const silence = o.settings.unattended ? watchSilence({
      state: () => ({ at: alive, busy: tools.size + running.size > 0 }),
      stop() { if (!turn.ended) { silent = true; agentRun?.interrupt() } },
    }, opts.silence) : undefined
    const ended = await turn.finished
    silence?.end()
    const how = silent && ended.status !== 'done' ? { ...ended, status: 'error' as const, error: SILENT_ERROR } : ended
    observer?.ended(how.status, turn.messages.at(-1)?.usage)
    watch.end()
    live.delete(personaId)
    if (agentRun) active.delete(agentRun)
    saveChat(t)
    // The last turn can finish between inbox polls. Pick up follow-ups before the engine wraps up.
    readControl()
    log(`${p.name || p.id}: ${how.status}`)
    const end = t.messages.findIndex((m, i) => i > askedAt && m.role === 'agent' && !!m.outcome)
    const mine = end >= 0 ? t.messages.slice(0, end + 1) : t.messages
    if (how.status === 'error') {
      return { status: 'error', text: '', error: failureOf(mine, askedAt) ?? how.error ?? 'The agent stopped unexpectedly', ...(starts === refusedStarts ? { notStarted: true } : {}) }
    }
    if (how.status !== 'done') return { status: 'stopped', text: '' }
    const reply = finalReply(mine, askedAt)
    const full = mine.slice(askedAt + 1).filter(m => m.role === 'agent').flatMap(m => m.parts)
      .flatMap(x => (x.type === 'text' && x.text.trim() ? [x.text.trim()] : [])).join('\n\n')
    const observed = !stoppedWork && o.format ? observedChecks(topts.phase, mine.slice(askedAt),
      cli === 'claude' ? { dir: worktree?.path ?? dir, before: mine.slice(0, askedAt) } : undefined) : []
    const ids = !control.stopping ? await workspace.after(topts.phase, topts.task, verifyCommands(observed, matching)) : undefined
    const checks = !stoppedWork && o.format ? [...observedResults(observed, ids), ...reusedResults(matching, mine.slice(askedAt + 1), ids)] : []
    return { status: 'done', text: reply, checks, ...(full && full !== reply ? { full } : {}), ...(stoppedWork ? { stoppedWork } : {}) }
  }

  // ---- The person's messages (see the top of the file).
  /** By persona: hands a message to its turn going now; resolves whether the turn took it. */
  const live = new Map<string, (message: string) => Promise<boolean>>()
  const takeInbox = () => {
    for (const raw of folders.takeMessages?.() ?? []) {
      const m = inboxMessage(raw)
      if (!m || o.messages?.some(x => x.id === m.id) || o.receipts?.some(x => x.id === m.id)) continue
      const payload = m.payload
      if (payload && payload.kind !== 'message') {
        let accepted = false
        try { accepted = applyInboxAction(o, payload, m.id) } catch { log('Ignored an invalid decision or review.') }
        if (accepted && payload.kind === 'answer') observeAnswer(o, payload.id)
        o.receipts = [...(o.receipts ?? []).slice(-63), { id: m.id, accepted }]
        o.updatedAt = now()
        saveRun()
        if (lost) return
        if (accepted && waiting && payload.kind !== 'plan') wakeAfterSave()
        continue
      }
      const files = validInboxFiles(payload?.attachments, true)
      if (!files || payload?.recipient !== undefined && typeof payload.recipient !== 'string' ||
        payload?.task !== undefined && typeof payload.task !== 'string') continue
      const added = addMessage(o, m.text, { goal: m.goal, id: m.id, recipient: payload?.recipient, task: payload?.task,
        ...(payload?.attachments ? { attachments: files } : {}) }, now())
      if (!added) continue
      log(m.goal ? 'The person changed the goal.' : 'A message from the person for the team.')
      saveRun()
      if (lost) return
      if (waiting && !added.recipient && !o.decisions?.some(d => d.kind === 'plan' && d.status === 'pending')) wakeAfterSave()
      const lead = leadOf(o)
      const hand = m.steer && lead && !added.recipient && !files.length ? live.get(lead.id) : undefined
      if (hand) {
        void hand(liveMessagePrompt(added)).then((took) => {
          if (!took) return
          added.steered = now()
          saveRun()
        }, () => {})
      }
    }
  }
  /** Wakes the sleeping run now when its save went through, else once a retried save does (`owedWake`). */
  function wakeAfterSave() {
    if (savedOk) wake?.()
    else owedWake = true
  }
  // ---- Alive, control, heartbeat.
  folders.alive(true)
  const alive = setInterval(() => { if (!lost) folders.alive(true) }, opts.aliveMs ?? 30_000)
  function readControl() {
    // Taken over: the inbox and the control file are the new driver's to read.
    if (!stillOwned(true)) { wake?.(); return }
    if (control.stopping || control.pausing) wake?.()
    // An accepted decision is in memory only until its save goes through: retried with every read, not the heartbeat.
    if (owedWake) saveRun()
    if (lost) { wake?.(); return }
    takeInbox()
    if (lost) { wake?.(); return }
    const word = folders.takeControl()
    if (word === null) return
    if (word === 'stop') { log('Asked to stop.'); stopNow() } else if (word === 'pause') { log('Asked to pause: the turns going finish first.'); control.pause() }
    wake?.()
  }
  const poll = setInterval(readControl, opts.controlPollMs ?? 1000)
  const beat = setInterval(saveRun, opts.beatMs ?? 120_000)

  // Nothing outside the run's record is written once another computer drives it: GitHub, the push, workflow actions.
  const mine = <A extends unknown[], R>(fn: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
    if (lost) throw new Error('Another computer drives this run now.')
    return fn(...args)
  }
  const gh = opts.gh && mine(opts.gh)
  // The engine checked before its awaited save; the push's own reads take time too. A Stop, Pause, lost ownership, the
  // person's waiting message or decision, or a changed destination read meanwhile refuses it right before the command.
  const pushTo = opts.push
  const push = pushTo && (async (repo: string) => {
    const authorize = () => {
      readControl()
      if (!stillOwned(true)) throw new Error('Another computer drives this run now.')
      if (control.stopping || control.pausing) throw new Error('The run was paused or stopped before the push.')
      if (o.status !== 'running' || !o.tracker?.pushPending || o.tracker.repo !== repo || waitingMessages(o).length ||
        o.decisions?.some(d => d.status === 'pending')) throw new Error('The run changed before the push.')
    }
    authorize()
    return pushTo(repo, authorize)
  })
  const execute = opts.workflow
  const workflow: EngineDeps['workflow'] = execute && (async (repo, action, authorize) => {
    if (lost) throw new Error('Another computer drives this run now.')
    if (!authorize) return execute(repo, action)
    const guard = reauthorize(authorize)
    guard()
    return execute(repo, action, guard)
  })
  // The repository is read at each call: the person may ask for issues and pull requests while the run is on its way.
  const at = () => ghTracker(o.tracker?.repo, gh!)
  const tracker: TrackerDeps | undefined = gh && {
    create: async (...a) => at().create(...a), comment: async (...a) => at().comment(...a), close: async (...a) => at().close(...a),
    edit: async (...a) => at().edit(...a), read: async n => at().read(n), find: async marker => at().find!(marker),
  }

  log(`Driving “${titleOf(o) || o.id}” in ${dir}.`)
  saveRun()
  let end: DriveEnd | null = null
  try {
    for (;;) {
      // A Pause or Stop left before this start, or while it slept on a decision, is read before anything runs: a
      // recovered push or issue close needs no turn, so the engine's first step can be one.
      readControl()
      if (lost) break
      end = await drive(o, {
        control, save: saveRun, runTurn, now, push, workflow, tracker, connect: opts.connect, checkpoint, integrate: workspace.integrate, owns: () => !lost, sleep: opts.sleep,
        saveScreenshot: folders.saveScreenshot?.bind(folders, dir),
      })
      if (!o.waiting || o.outcome?.kind === 'incomplete' || control.pausing || control.stopping || lost || !savedOk) break
      waiting = true
      await new Promise<void>(resolve => { wake = resolve })
      waiting = false
      wake = undefined
      owedWake = false
      if (lost) break
      if (control.stopping) {
        // Stopped while waiting on the person: a stop, not a pause. The decision stays theirs to answer, and nothing
        // wakes the run by itself any more (`waiting` goes); Resume starts a new coordinator.
        delete o.waiting
        const code = { code: 'stopped' as const }
        pauseRun(o, noteText(code, () => ''), now(), true, code)
        end = { kind: 'stopped' }
        break
      }
      if (control.pausing || (o as Orchestration).status === 'draft') break
      resumeRun(o, now())
    }
  } catch (e) {
    log(`The engine stopped on an error: ${e instanceof Error ? e.message : String(e)}`)
  } finally {
    clearInterval(alive)
    clearInterval(poll)
    clearInterval(beat)
    for (const t of chats.values()) saveChat(t)
    interruptAttempts(o)
    // Never left saying running with nobody driving it.
    delete o.waiting
    if (o.status === 'running') pauseRun(o, end ? undefined : 'The coordinator in the environment stopped on an error. Resume to go on.', now(),
      // A desktop that sees it starts an unattended run again by itself (`reopens`).
      false, !end && o.settings.unattended ? { code: 'coordinatorGone' } : undefined)
    // The server going down is nobody's Stop: an unattended run goes on once a desktop sees it (`reopens`).
    if (terminated() && o.settings.unattended && o.status === 'paused' && o.noteCode?.code === 'stopped') {
      o.noteCode = { code: 'coordinatorGone' }
      o.note = noteText(o.noteCode, () => '')
    }
    saveRun()
    folders.alive(false)
  }
  if (lost) return { code: 0, end: 'lost' }
  const word = !end ? 'failed' : end.kind === 'paused' ? 'paused' : end.kind
  log(`Ended: ${word}.`)
  return { code: 0, end: word }
}

/**
 * The copy handed over lacks the newest event of the copy this run's coordinator saved last (`tip`): an older copy was
 * written over the newer one. Nothing is driven. The newest checkpoint that holds the tip is put back, paused, with any
 * message of the person's the older copy has and it lacks; with none, the older copy is paused with a note and the tip
 * forgotten, so the person decides. Either way the copy replaced is kept as a checkpoint.
 */
function behind(opts: CoordinatorOptions, stale: Orchestration, base: number, tip: string, nextRev: (base: number) => number): CoordinatorEnd {
  const folders = opts.store
  const now = opts.now?.() ?? Date.now()
  let newer: Orchestration | null = null
  for (const text of folders.checkpoints?.() ?? []) {
    try {
      const env = JSON.parse(text)
      const o = supportedEnvelope(env) ? normalizeOrchestration(env.run) : null
      if (o && o.id === stale.id && o.projectPath === stale.projectPath && holdsTip(o, tip)) { newer = o; break }
    } catch { /* an unreadable checkpoint is passed over */ }
  }
  const o = newer ?? stale
  if (newer) {
    const have = new Set((o.messages ?? []).map(m => m.id))
    const missed = (stale.messages ?? []).filter(m => !have.has(m.id))
    if (missed.length) o.messages = [...(o.messages ?? []), ...missed]
  }
  delete o.waiting
  interruptAttempts(o)
  pauseRun(o, newer
    ? 'An older copy of this run had replaced the newer one. Mango put the newer one back: check it, then Resume.'
    : 'This copy of the run is older than the one the coordinator in the environment saved last, which is gone. Check it, then Resume to go on from it.', now)
  o.updatedAt = now
  if (o.format) o.revision = Math.max(o.revision ?? 0, stale.revision ?? 0) + 1
  opts.log(newer
    ? `The copy of ${stale.id} handed over is older than the one saved last: the newest checkpoint holding its work is back, paused.`
    : `The copy of ${stale.id} handed over is older than the one saved last, and no checkpoint holds that one: paused.`)
  const answer = folders.put('runs', o.id, base, nextRev(base), runEnvelope(JSON.stringify(o), null, o.format), true)
  if (answer === 'ok') folders.writeTip?.(newer ? historyTip(o) ?? null : null)
  return { code: 2, end: 'behind' }
}

/** A message from the inbox, checked (`coordinator_message` wrote it); null for anything else. */
export function inboxMessage(v: unknown): { id: string; text: string; goal: boolean; steer: boolean; payload?: InboxPayload } | null {
  if (!v || typeof v !== 'object') return null
  const m = v as Record<string, unknown>
  const id = typeof m.id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(m.id) ? m.id : ''
  const text = typeof m.text === 'string' ? m.text.trim() : ''
  if (!id || !text) return null
  if (text.length > 20000 || m.payload !== undefined && (!m.payload || typeof m.payload !== 'object')) return null
  return { id, text, goal: m.goal === true, steer: m.steer === true, ...(m.payload ? { payload: m.payload as InboxPayload } : {}) }
}
