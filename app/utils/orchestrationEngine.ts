/**
 * The Orchestrator's engine: drives a run from its record (`utils/orchestration.ts` holds the state machine) by
 * sending each job's prompt into the persona's chat, waiting for the turn, reading the reply and applying it.
 * Plain TypeScript, runnable in Node (`tests/orchestrationEngine.test.ts`): the store gives it the turns
 * (`EngineDeps.runTurn`), saving and the person's pause and stop (`Control`).
 *
 * How it goes:
 * - A loop asks `nextJob`, marks it begun (`beginJob`) and starts its turns, then waits for any turn to end,
 *   applies that one's result, saves, and asks again. `work` tasks and `review`s of one job run at the same time,
 *   each in its persona's chat; a `work` job with no task ids waits for the ones still going. One persona never
 *   has two turns at once (the in-flight turns are keyed by persona), and the lead waits for workers except for an
 *   optional read-only pass over completed reports.
 * - A reply that needs a tagged block (`replyTagOf`) and has none that reads is asked for once more in the same
 *   chat (`repairPrompt`); a second miss pauses the run with a note naming the persona and the block.
 * - A Codex Daybreak refusal pauses even a worker. For reviews only the user can opt into recording an
 *   incomplete verdict and continuing. The blocked turn is never delegated or repaired.
 * - A turn that ends in `error` or `stopped` pauses the run with a note: nothing is retried by itself, so nothing
 *   spends quota in a loop. The exception is a worker's failed task: `failTask` records it with the error and the
 *   lead handles it during build or fix integration (the state machine's own path; a worker's error is usually its
 *   task or its CLI, and the lead, often on another agent, can still finish the phase). A task is never sent twice
 *   by the engine, so this spends nothing extra. A stopped turn always pauses: someone stopped it on purpose.
 * - After a problem, a pause or a stop nothing new starts. Pause and problems let the turns still going end and
 *   apply their results, then the run pauses. Stop discards the results of the turns in flight (the store
 *   interrupts them), puts their tasks back to pending and pauses the run as stopped.
 * - Everything is bounded by the record's caps: every turn advances the record, or pauses it.
 * - With `settings.freshPhases` a persona's first job in each phase (and the lead's check and wrap-up) starts a new
 *   conversation: `runTurn` is told (`fresh`), and the record notes which part of the run each conversation belongs to
 *   (`o.talks`) as the job starts, so a resume in the same phase goes on in the same one.
 * - The person's messages (`o.messages`) need nothing of the engine: `nextJob` asks the lead about the waiting ones (a
 *   `steer` job) once the turns in flight are over, and a revised plan is applied like any other result (`applySteer`).
 * - Explicit workflow requirements override the best-effort defaults below. Before each job and issue close
 *   orchestrationWorkflow checks the saved evidence against the checkout and GitHub, pausing on failure.
 * - Planning on GitHub (`o.tracker`, with `deps.tracker`): between jobs, while nothing is in flight, the engine writes the
 *   plan's issues (once, from the record: `phase.issue`, `tracker.issue`), comments on and closes the issues of finished
 *   phases, and reads the next phase's issue before its first job (`utils/orchestrationTracker.ts`). After a revised plan
 *   it writes the changed phases' issues again (`issueStale`), closes the dropped ones (`tracker.dropped`) and rewrites
 *   the run's (`tracker.stale`). Failing to write
 *   the plan pauses the run (`trackerFailed`; an unattended one tries again, `runUnattended.ts`); a failed comment, close or read is kept in `tracker.problem` and the work
 *   goes on (a close is tried again after the next job). When the run is done its issue gets the summary and closes; a
 *   run that pauses or fails by itself says so on its issue once.
 */

import type { Attachment } from '../types/chat.ts'
import { managed, needsRepository, pinRepository, policyPrompt, preparePolicy, runRepository } from './executionPolicy.ts'
import { checkedCheckout, verifyIssue, workflowFor, WorkflowInterrupted, type Workflow } from './orchestrationWorkflow.ts'
import type { Evidence, Orchestration, OrchestrationNote, Phase, PhaseTask, ReportScreenshot, RunAttempt } from '../types/orchestration.ts'
import { ask, awaitingPlan, recordEvidence, taskQuestion } from './runDecisions.ts'
import { recordId, validateWorkflow } from './runWorkflow.ts'
import { assignmentProvenance } from './runAssignments.ts'
import { checkSuperseded, completionRevision } from './runFacts.ts'
import { attemptScope, interruptAttempts, observeOperation, observeTurns, type TurnObserver } from './runObservations.ts'
import { IntegrationDeferred, integrationGuard, WorkspaceDeferred } from './workerWorktrees.ts'
import { cancellableSleep } from './runCi.ts'
import { isLimitError, settleNow, unblock, waitLonger } from './runUnattended.ts'
import { isDaybreakError } from '../agents/codexErrors.ts'
import { enforcesReadOnly } from './runCapabilities.ts'
import {
  recordIncomplete, restoreCompletion, resume, settleInterruptedRecheck, applyBuild, applyCheck, applyFix, applyPlan, applyReview, applySteer, applyTaskReport, applyTasks, applyWrap, beginJob, canFinalize,
  canDelegateFeedback, earlyReviewPrompt, parallelWork, waitingMessages, normalizeIssueRef, addMessage, explicitBlock, reviewForRound, closePhase, fail, failTask, finishRun, incompleteReview, isFixHandoff, leadOf, nextJob, noteStoppedWork, noteTalk, parseCheck, parsePlan, parseReview, parseSteer, parseTasks,
  pause, personaOf, reviewersOf, phaseScreenshot, promptFor, proseOf, repairPrompt, replyTagOf, startsFresh, startsTalk, talkKey, taggedJson, unconfirmed, type Job, type ReplyTag,
} from './orchestration.ts'
import {
  applyPhaseIssue, creationMarker, droppedComment, hasSourceIssue, needsPublish, pausedComment, phaseDoneComment, phaseIssue, phaseToRead, phasesToClose,
  phasesToRewrite, readPhaseIssue, runDoneComment, runIssue, type TrackerDeps,
} from './orchestrationTracker.ts'

/**
 * The runs this window is driving now (the store adds and removes them). Their chats count as busy, so their project
 * cannot move to another window meanwhile (`threads.isBusyChat`).
 */
export const drivenRuns = new Set<string>()

/** How long after an issue was sent to GitHub its absence there proves that it was not made. */
const LOOKUP_MS = 60_000

/**
 * A job's turn that answered while background work it started still runs (a command it put in the background, a
 * sub-agent) stays open for it: a build or a test run ends, and the agent takes it up by itself. Nobody is there to
 * stop what never ends, so, counted from the answer:
 * - Work that all looks endless (a dev or preview server, a watcher: `utils/backgroundWork.ts`) is stopped after
 *   `JOB_BACKGROUND_GRACE_MS`. It proves nothing, so the reply stands as it is.
 * - Anything else gets one reminder after `JOB_BACKGROUND_REMIND_MS` (the agent knows which is which: stop what it does
 *   not need, wait for what its report needs, then report again), and whatever still runs `JOB_BACKGROUND_LIMIT_MS`
 *   after its first answer is stopped, the reply marked unverified for the lead (`TurnResult.stoppedWork`).
 * Stopping is `AgentRun.wrapUp`. The desktop (`threads.runJob`) and the coordinator both hold to it through `watchBackground`.
 */
export const JOB_BACKGROUND_GRACE_MS = 5000
export const JOB_BACKGROUND_REMIND_MS = 5 * 60_000
export const JOB_BACKGROUND_LIMIT_MS = 30 * 60_000

const minutes = (ms: number) => {
  const n = Math.max(1, Math.round(ms / 60_000))
  return `${n} minute${n === 1 ? '' : 's'}`
}
const listed = (titles: string[]) => titles.length ? titles.map(t => `\`${t.replace(/`/g, "'").slice(0, 120)}\``).join(', ') : 'background work'

/** The one reminder the agent gets, as a message in its turn. `leftMs`: until whatever still runs is stopped. */
export function backgroundReminder(titles: string[], leftMs: number): string {
  return [
    `Mango: nobody is watching this job, and background work you started is still running: ${listed(titles)}.`,
    'Stop what you no longer need (dev servers, watchers, previews). If your report depends on something still running, wait for it to finish.',
    `Then give your complete final report again. Anything still running in ${minutes(leftMs)} will be stopped.`,
  ].join(' ')
}

/** What the persona's chat says when its background work was stopped: `endless` right after the reply, else at the limit. */
export function backgroundStoppedNotice(titles: string[], why: 'endless' | 'limit', limitMs = JOB_BACKGROUND_LIMIT_MS): string {
  return why === 'endless'
    ? `Stopped what was left running in the background after the reply (${listed(titles)}): a server or watcher never ends by itself, and the run goes on.`
    : `Background work was still running ${minutes(limitMs)} after the reply (${listed(titles)}), so it was stopped and the run went on with the reply. What it was to show is unverified.`
}

/** The line added to a report whose background work was stopped at the limit, so the lead (and whoever reads it) knows. */
export function backgroundStoppedNote(titles: string[], limitMs = JOB_BACKGROUND_LIMIT_MS): string {
  return `Mango: background work was still running ${minutes(limitMs)} after this reply and was stopped (${listed(titles)}). Whatever it was to build, test or show is unverified.`
}

export interface BackgroundWatch {
  /** The agent answered, and background work keeps the turn open (`answered`). */
  answered(): void
  /** The agent works again (`resume`, or a message went into its turn). */
  resumed(): void
  /** The turn ended: no timer is left. */
  end(): void
}

export interface BackgroundWatchHooks {
  /** Whether everything still running looks endless (`allEndless`). */
  endless(): boolean
  /** Send the reminder into the turn; whether it went in. */
  remind(leftMs: number): boolean | Promise<boolean>
  /** Stop what runs and end the turn (`AgentRun.wrapUp`), saying why. */
  wrapUp(why: 'endless' | 'limit'): void
}

/** The bounded wait above, for one job's turn. Plain timers, no state outside the turn. */
export function watchBackground(hooks: BackgroundWatchHooks, times: { graceMs?: number; remindMs?: number; limitMs?: number } = {}): BackgroundWatch {
  const graceMs = times.graceMs ?? JOB_BACKGROUND_GRACE_MS
  const remindMs = times.remindMs ?? JOB_BACKGROUND_REMIND_MS
  const limitMs = times.limitMs ?? JOB_BACKGROUND_LIMIT_MS
  let idle = false
  let reminded = false
  let overdue = false
  let over = false
  let firstAt = 0
  let graceTimer: ReturnType<typeof setTimeout> | undefined
  let remindTimer: ReturnType<typeof setTimeout> | undefined
  let limitTimer: ReturnType<typeof setTimeout> | undefined
  const clear = () => {
    clearTimeout(graceTimer)
    clearTimeout(remindTimer)
    clearTimeout(limitTimer)
  }
  const wrapUp = (why: 'endless' | 'limit') => {
    if (over) return
    over = true
    clear()
    hooks.wrapUp(why)
  }
  const endless = () => { try { return hooks.endless() } catch { return false } }
  return {
    answered() {
      if (over) return
      idle = true
      if (overdue) return wrapUp(endless() ? 'endless' : 'limit')
      if (!firstAt) {
        firstAt = Date.now()
        limitTimer = setTimeout(() => { if (idle) wrapUp(endless() ? 'endless' : 'limit'); else overdue = true }, limitMs)
      }
      // A server or watcher alone: a moment for the task list to settle (its task can show just after the answer), then stop it.
      clearTimeout(graceTimer)
      graceTimer = setTimeout(() => { if (idle && endless()) wrapUp('endless') }, graceMs)
      clearTimeout(remindTimer)
      if (reminded) return
      remindTimer = setTimeout(async () => {
        if (!idle || reminded || over) return
        if (endless()) return wrapUp('endless')
        reminded = true
        // Working again from the moment it is asked; its next answer may come before the ask resolves.
        idle = false
        let took = false
        try { took = await hooks.remind(Math.max(0, firstAt + limitMs - Date.now())) } catch { /* the limit still holds */ }
        if (!took && !over) idle = true
      }, remindMs)
    },
    resumed() {
      idle = false
      clearTimeout(graceTimer)
      clearTimeout(remindTimer)
    },
    end() {
      over = true
      clear()
    },
  }
}

/** A turn of an unattended run with no sign of life for this long is stopped; longer while a command or background work runs. */
export const SILENT_MS = 20 * 60_000
export const SILENT_BUSY_MS = 60 * 60_000
export const SILENT_ERROR = 'The agent gave no sign of life and was stopped'

/**
 * Stops a turn that hangs, so the run can repair it. `state`: when the agent last did anything, whether it runs a command
 * or waits for background work (`busy`), or waits for the person (`paused`: not counted). Time is counted in checks,
 * so a computer that slept does not make every turn look dead when it wakes.
 */
export function watchSilence(hooks: { state(): { at: number; busy?: boolean; paused?: boolean }; stop(): void },
  times: { everyMs?: number; silentMs?: number; busyMs?: number } = {}): { end(): void } {
  const everyMs = times.everyMs ?? 30_000
  let last = -1
  let quiet = 0
  const timer = setInterval(() => {
    const s = hooks.state()
    if (s.at !== last || s.paused) {
      last = s.at
      quiet = 0
      return
    }
    quiet += everyMs
    if (quiet < (s.busy ? times.busyMs ?? SILENT_BUSY_MS : times.silentMs ?? SILENT_MS)) return
    clearInterval(timer)
    hooks.stop()
  }, everyMs)
  ;(timer as { unref?: () => void }).unref?.()
  return { end: () => clearInterval(timer) }
}

/** How one turn in a persona's chat went. */
export interface TurnResult {
  /** The driver refused launch before the agent received the prompt. */
  notStarted?: boolean
  /** Supplied only by an observing driver, never parsed from agent output. */
  checks?: { criterion: string; command: string; exit: number; summary: string; observation?: Evidence['observation'] }[]
  status: 'done' | 'error' | 'stopped'
  /** The reply: what the agent wrote after its last step (tool call), or all it wrote when nothing came after one. */
  text: string
  /** Everything the agent wrote in the turn, when it differs: blocks written before a last step are looked for there. */
  full?: string
  /** For `error`: why, in the agent's (or Mango's) words. */
  error?: string
  /** Background work still running at the limit and stopped (`watchBackground`): what it was. Its result is unverified. */
  stoppedWork?: string[]
}

/** The person's pause and stop, as the engine sees them. */
export interface Control {
  readonly pausing: boolean
  readonly stopping: boolean
  pause(): void
  stop(): void
  /** Resolves at the next `pause()` or `stop()`. */
  changed(): Promise<void>
}

export function createControl(): Control {
  let pausing = false
  let stopping = false
  let waiters: Array<() => void> = []
  const wake = () => {
    const w = waiters
    waiters = []
    for (const f of w) f()
  }
  return {
    get pausing() { return pausing },
    get stopping() { return stopping },
    pause() { pausing = true; wake() },
    stop() { stopping = true; wake() },
    changed: () => new Promise<void>(resolve => waiters.push(resolve)),
  }
}

export interface EngineDeps {
  /**
   * One turn in the persona's chat with `prompt`; resolves when it is over. May reject (taken as an error). `fresh`: the
   * chat starts a new conversation first (`settings.freshPhases`), for `part` of the run (`talkKey`: -1 the plan, a
   * phase's index, `AFTER_PHASES` the check and wrap-up). Check `current` again after
   * workspace or chat waits, immediately before starting the agent.
   */
  runTurn(personaId: string, prompt: string, opts?: { fresh?: boolean; part?: number; attachments?: Attachment[]; readOnly?: boolean; phase?: Phase; task?: PhaseTask }, current?: () => boolean, observer?: TurnObserver): Promise<TurnResult>
  checkpoint?(): Promise<void>
  integrate?(phase: Phase, task: PhaseTask, observe?: (execute: () => Promise<void>) => Promise<void>): Promise<void>
  /** The record changed: save it (debounced by the store). */
  save(): void
  control: Control
  now?(): number
  /** The wait before a job is sent again (`runUnattended.ts`); tests give a fake one. */
  sleep?(ms: number): Promise<void>
  /** GitHub's issues, for a run that plans there (`o.tracker`); without it the run ignores its tracker. */
  tracker?: TrackerDeps
  /** The project's GitHub repository (`owner/repo`), for a run asked to deliver there once it was already going. */
  connect?(): Promise<string | null>
  /**
   * Execute a checked workflow action on the project's machine. A mutation comes with `authorize`: call it again right before
   * changing anything after any wait of the driver's own (it throws when the run, its owner or the authorized revision changed).
   */
  workflow?: Workflow
  /**
   * Whether this process still drives the run (the window's ownership, a coordinator's lock), read synchronously by every
   * mutation's authorization. Process-local: never saved and never sent. Absent: ownership is left to `checkpoint`.
   */
  owns?: () => boolean
  push?: (repo: string) => Promise<void>
  /** Save a private copy before another phase can overwrite the source. */
  saveScreenshot?: (path: string) => Promise<Attachment>
}

/** How a `drive` ended. `paused` by `engine`: a problem (its note is on the run); by `person`: Pause. */
export type DriveEnd =
  | { kind: 'done' }
  | { kind: 'paused'; by: 'person' | 'engine' }
  | { kind: 'stopped' }
  | { kind: 'failed' }

/** "Decide for me" settled what stopped the run (`runUnattended.ts`): it goes on after `wait` ms. */
interface Unblocked { kind: 'unblocked'; wait: number; why?: string }

interface Problem { note: string; code: OrchestrationNote; fail?: boolean }

/** One persona's part of a job: its turn(s). `before`: the task as it was ahead of `beginJob`, for a worker launch. */
interface Unit { persona: string; job: Exclude<Job, { kind: 'close' | 'done' | 'hold' }>; task?: string; earlyReview?: boolean; before?: Launch }

/**
 * What `beginJob` changes on one task of a worker batch, kept in memory only for this drive. A launch proven never to
 * have reached its agent puts exactly these back (`releaseLaunch`), so the saved run no longer shows a dispatch,
 * start time or reserved slot for work that never began, and Resume revalidates the task like any pending one.
 */
interface Launch {
  task: Pick<PhaseTask, 'status' | 'dispatch' | 'startedAt' | 'persona' | 'isolated' | 'assigned'>
  phase: Pick<Phase, 'status' | 'startedAt'>
  /** The dispatch `beginJob` gave this launch: the only one its callbacks may release or touch. */
  dispatch?: string
}

const LAUNCH_FIELDS = ['status', 'dispatch', 'startedAt', 'persona', 'isolated', 'assigned'] as const

/** The tasks of a work job before `beginJob`; call `launched` right after it. */
function launchesOf(o: Orchestration, job: Extract<Job, { kind: 'work' }>) {
  const p = o.phases[job.phase]
  const before = new Map<string, Launch>()
  for (const t of p?.tasks ?? []) {
    if (!job.tasks.includes(t.id)) continue
    // Pinia hands us reactive proxies, which structuredClone cannot copy.
    const task = Object.fromEntries(LAUNCH_FIELDS.map(k => [k, k === 'assigned' && t.assigned ? { ...t.assigned } : t[k]])) as Launch['task']
    before.set(t.id, { task, phase: { status: p!.status, startedAt: p!.startedAt } })
  }
  return {
    launched(id: string) {
      const b = before.get(id)
      if (b) b.dispatch = p?.tasks?.find(t => t.id === id)?.dispatch
      return b
    },
  }
}

/**
 * Put a worker launch back as it was before `beginJob`, only when the engine can prove it never started: the driver
 * refused it (or the checkpoint before it failed) before the agent received the prompt, no attempt was recorded for
 * its dispatch, and the task holds nothing but what `beginJob` gave it (no worktree, report, changes or integration).
 * Anything else is uncertain and keeps its dispatch, so the scheduler keeps treating it as started.
 * A batch's members are released one by one; the phase goes back to pending once none of its tasks has begun.
 */
function releaseLaunch(o: Orchestration, phase: Phase | undefined, task: PhaseTask | undefined, b: Launch | undefined) {
  if (!o.format || !phase || !task || !b?.dispatch || !phase.tasks?.includes(task)) return false
  if (task.status !== 'working' || task.dispatch !== b.dispatch || task.workspace || task.report !== undefined ||
    task.endedAt !== undefined || task.changes || task.integration || task.resolvedTree) return false
  if (o.attempts?.some(a => a.dispatch === b.dispatch)) return false
  for (const k of LAUNCH_FIELDS) {
    const value = b.task[k]
    if (value === undefined) delete task[k]
    else Object.assign(task, { [k]: structuredClone(value) })
  }
  const untouched = (t: PhaseTask) => t.status === 'pending' && t.startedAt === undefined && !t.dispatch && !t.workspace
  if (b.phase.status === 'pending' && b.phase.startedAt === undefined && (phase.status === 'working' || phase.status === 'fixing') &&
    phase.summary === undefined && !phase.rounds.length && phase.tasks.every(untouched)) {
    phase.status = 'pending'
    delete phase.startedAt
  }
  return true
}

/** Snapshot only the inputs that authorize this turn. Saving a heartbeat, collecting
 * a diff or receiving a parallel review must not invalidate another persona's job. */
function turnGuard(o: Orchestration, id: string, job?: Job, taskId?: string) {
  const owner = personaOf(o, id)
  const phase = job && 'phase' in job ? o.phases[job.phase] : undefined
  const task = phase?.tasks?.find(t => t.id === taskId)
  const phases = phase ? [phase] : o.phases.slice()
  const round = job && 'round' in job ? job.round : undefined
  const prior = round !== undefined && round > 0 ? phase?.rounds[round - 1] : undefined
  const stamp = () => JSON.stringify([
    o.goal, o.plan?.revision, o.plan?.approved, o.plan?.request, o.settings.planFirst, o.settings.reviewRounds, o.runningSince,
    owner?.role, owner?.agent, owner?.model, owner?.effort, owner?.strictness,
    phases.map(p => [p.id, p.revision, p.revisionRequested, p.status, p.goal, p.checks, p.summary]),
    job?.kind === 'assign' || job?.kind === 'plan' ? [o.workerGroups, o.workflow] : undefined,
    job?.kind === 'assign' && phase ? [phase.assignment, assignmentProvenance({ ...o, messages: [] }, phase),
      phase.tasks?.map(t => [t.id, t.status, t.dispatch, t.issue, t.integration, t.workspace?.result])] : undefined,
    task?.dispatch, task?.assigned, task?.brief, task?.writes, prior?.fixed,
    job?.kind === 'fix' && phase?.rounds[job.round]?.fixed,
    job?.kind === 'check' || job?.kind === 'wrap'
      ? [o.checks, o.lastCheck, o.summary, o.recheckRequested, completionRevision(o)] : undefined,
  ])
  const initial = stamp()
  const messages = waitingMessages(o)
  return () => {
    if (o.status !== 'running' || !owner || personaOf(o, id) !== owner || initial !== stamp()) return false
    if (job && 'phase' in job) {
      if (!phase || phase !== o.phases[job.phase]) return false
      if (round !== undefined && round > 0 && phase.rounds[round - 1] !== prior) return false
      if (taskId && (!task || !phase.tasks?.includes(task) || task.id !== taskId ||
        task.persona !== id || task.status !== 'working')) return false
      if (job.kind === 'review' && (phase.rounds.length < job.round || phase.rounds.length > job.round + 1 ||
        phase.rounds[job.round]?.reviews.some(v => v.persona === id))) return false
    } else if (phases.length !== o.phases.length || phases.some((p, i) => o.phases[i] !== p)) return false
    if (job?.kind === 'check') return nextJob({ ...o, messages: [] }).kind === 'check'
    // A follow-up question during wrap may retain the summary. applyWrap defers publication.
    if (job?.kind === 'wrap') return !o.decisions?.some(d => d.status === 'pending') && (o.lastCheck === 'complete' || unconfirmed(o))
    if (job?.kind === 'plan' || job?.kind === 'steer') {
      const waiting = waitingMessages(o)
      return nextJob(o).kind === job.kind && messages.every(id => waiting.includes(id))
    }
    if (job?.kind === 'assign' && phase && o.settings.planFirst && o.plan?.refresh) {
      return !o.plan.request && o.plan.refresh[0] === phase.id
    }
    return !awaitingPlan(o) && !o.plan?.request
  }
}

type Outcome = { apply: () => void; notStarted?: true; released?: true } | { problem: Problem }

/** The note the engine writes on a run, in English (`noteCode` carries it for the interface to translate). */
export function noteText(code: OrchestrationNote, name: (persona: string | undefined) => string): string {
  const who = name(code.persona)
  switch (code.code) {
    case 'closed': return 'Mango closed while the team was working. Resume to go on.'
    case 'stopped': return 'Stopped. Resume to go on from where it was.'
    case 'daybreak': return `Codex blocked a turn for ${who} due to possible cybersecurity risk. See the Daybreak guidance in the chat before resuming.`
    case 'turnError': return `${who}'s turn failed${code.detail ? `: ${code.detail.replace(/\.$/, '')}` : ''}. Resume to send the job again.`
    case 'turnStopped': return `${who}'s turn was stopped in its chat. Resume to send the job again.`
    case 'unreadable': return `${who} replied twice without a readable ${code.tag ?? 'result'} block. Look at its chat, then resume to ask again.`
    case 'noLead': return 'The team has no lead to give the next job to.'
    case 'coordinatorGone': return 'The coordinator in the environment is no longer running (the server may have restarted). Resume to start it again.'
    case 'workflow': return code.detail || 'Workflow verification failed.'
    case 'pushFailed': return `Could not push to GitHub: ${code.detail}. Resume to try again.`
    case 'trackerFailed': return `Could not write the plan's issues on GitHub${code.detail ? `: ${code.detail.replace(/\.$/, '')}` : ''}. Resume to try again.`
  }
}

/**
 * Runs `o` (status `running`) until it is done, paused (a problem, Pause or Stop) or failed, and says which.
 * The record is changed in place and `save` is called after every change.
 */
export async function drive(o: Orchestration, given: EngineDeps): Promise<DriveEnd> {
  delete o.unattended?.retryAt
  delete o.unattended?.waiting
  let turns = 0
  const deps: EngineDeps = { ...given, runTurn: (...args) => { turns++; return given.runTurn(...args) } }
  /** Times in a row it went on without a wait or a turn: settling that settles nothing must not spin. */
  let idle = 0
  for (;;) {
    const before = turns
    let end: DriveEnd | Unblocked
    try {
      end = await driveOnce(o, deps)
    } catch (e) {
      // Never the end of an unattended run, unless the person or another driver took it.
      const ctl = deps.control
      if (!o.settings.unattended || ctl.pausing || ctl.stopping || deps.owns && !deps.owns() || o.status !== 'running' && o.status !== 'paused') throw e
      if (o.status === 'paused') resume(o, deps.now?.() ?? Date.now())
      end = { kind: 'unblocked', wait: waitLonger(o), why: 'Mango hit an error: ' + errorText(e) }
    }
    if (end.kind !== 'unblocked') return end
    idle = end.wait || turns > before ? 0 : idle + 1
    if (idle > IDLE_ROUNDS) {
      idle = 0
      end.wait = waitLonger(o)
    }
    if (!end.wait) continue
    // Pause, Stop, a message or another driver ends the wait at once; the loop then does what that asks for.
    const ctl = deps.control
    const had = waitingMessages(o).length
    const over = () => ctl.pausing || ctl.stopping || waitingMessages(o).length > had || !!deps.owns && !deps.owns()
    o.unattended!.retryAt = (deps.now?.() ?? Date.now()) + end.wait
    if (end.why) o.unattended!.waiting = end.why.slice(0, 500)
    deps.save()
    await (deps.sleep ?? cancellableSleep(over))(end.wait)
    delete o.unattended?.retryAt
    delete o.unattended?.waiting
    deps.save()
  }
}

/** More than a run has phases to close one after another. */
const IDLE_ROUNDS = 30

/** One stretch of `drive`, up to where it ends or "Decide for me" has to settle something. */
async function driveOnce(o: Orchestration, deps: EngineDeps): Promise<DriveEnd | Unblocked> {
  const now = () => deps.now?.() ?? Date.now()
  interruptAttempts(o)
  if (o.recheckInFlight) settleInterruptedRecheck(o, now())
  preparePolicy(o)
  const ctl = deps.control
  const name = (id: string | undefined) => personaOf(o, id)?.name || 'A team member'
  const problemOf = (code: OrchestrationNote, failed = false): Problem => ({ note: noteText(code, name), code, ...(failed ? { fail: true } : {}) })
  /** Turns in flight, by persona. */
  const inflight = new Map<string, Promise<void>>()
  /** Personas whose turn in flight is a read-only early review: advice that never writes the checkout. */
  const advisory = new Set<string>()
  let problem: Problem | null = null
  let hold = ''
  if (o.workflow && (!validateWorkflow(o.workflow) || o.workflow.readOnly && (o.settings.commit || o.tracker))) {
    problem = problemOf({ code: 'turnError', detail: 'Invalid workflow or incompatible publication settings.' })
  }
  const publishable = () => !o.policy?.dropped && !awaitingPlan(o) && !o.workflow?.readOnly && !(managed(o) && waitingMessages(o).length)
  const pushDue = () => publishable() && !managed(o) && o.tracker?.pushPending && o.outcome?.kind !== 'incomplete' &&
    !waitingMessages(o).length && !o.decisions?.some(d => d.status === 'pending') && (o.summary === undefined || canFinalize(o))

  // An accepted check covers exactly the closed revisions it saw. A superseded
  // claim cannot buy another check or authorize publication on Resume.
  function stillChecked() {
    if (!checkSuperseded(o)) return true
    restoreCompletion(o, now())
    deps.save()
    return false
  }

  let landed = 0
  const launch = (unit: Unit) => {
    const current = turnGuard(o, unit.persona, unit.job, unit.task)
    const job = unit.job
    const phase = 'phase' in job ? o.phases[job.phase] : undefined
    const turn = observeTurns(o, deps, {
      kind: unit.earlyReview ? 'earlyReview' : job.kind,
      ...attemptScope(phase, phase?.tasks?.find(t => t.id === unit.task)),
      ...(job.kind === 'plan' && o.settings.planFirst ? { revision: (o.plan?.revision ?? 0) + 1 } : {}),
      ...(job.kind === 'check' ? { revision: o.checks + 1 } : {}),
      ...(job.kind === 'check' || job.kind === 'wrap' ? { cycle: o.completionCycle } : {}),
      ...(job.kind === 'steer' ? { dispatch: job.messages[0] } : {}),
      round: 'round' in job ? job.round : undefined,
    })
    if (inflight.has(unit.persona)) throw new Error('A team member already has a turn in progress.')
    if (unit.earlyReview && enforcesReadOnly(personaOf(o, unit.persona))) advisory.add(unit.persona)
    const done = runUnit(o, unit, deps, problemOf, current, turn).then(
      (out) => {
        inflight.delete(unit.persona)
        landed++
        // Stopped: whatever came back is dropped.
        if (ctl.stopping || o.status !== 'running') return turn.invalidate('interrupted')
        // A worker launch put back as never started: nothing of it is left to apply or to compare.
        if ('released' in out && out.released) return deps.save()
        if (!stillChecked() || !current()) {
          turn.invalidate('superseded')
          problem ??= problemOf({ code: 'turnError', persona: unit.persona,
            detail: 'The run changed during this turn. Its reply was discarded. Review the changes before resuming.' })
          return
        }
        if ('problem' in out) {
          turn.invalidate('failed')
          // A run shows the first error, but remember every blocked reviewer for an opt-in on Resume.
          if (problem && unit.job.kind === 'review' && out.problem.code.code === 'daybreak') {
            (problem.code.blockedReviewers ??= []).push(unit.persona)
          }
          problem ??= out.problem
          return
        }
        if (unit.job.kind === 'assign' && waitingMessages(o).length) {
          turn.invalidate('superseded')
          deps.save()
          return
        }
        if (unit.job.kind === 'check' && waitingMessages(o).length && !out.notStarted) {
          // A check displaced by steering still spent a turn. Save that fact
          // without accepting its verdict or repairing its output.
          turn.invalidate('superseded')
          // Scheduling must survive eviction of optional attempt history, including in v1.
          o.checks++
          o.lastCheck = 'superseded'
          delete o.recheckRequested
          delete o.recheckInFlight
          recordIncomplete(o, now())
          deps.save()
          return
        }
        out.apply()
        settleNow(o, now(), !ctl.pausing)
        // A job landed: closes and rewrites that failed are worth another try.
        closeTried.clear()
        rewriteTried.clear()
        droppedTried = false
        staleTried = false
        deps.save()
      },
      (e) => {
        inflight.delete(unit.persona)
        if (!ctl.stopping) problem ??= problemOf({ code: 'turnError', persona: unit.persona, detail: errorText(e) })
      },
    ).finally(() => {
      advisory.delete(unit.persona)
      if (job.kind === 'check' && o.recheckInFlight) {
        settleInterruptedRecheck(o, now())
        deps.save()
      }
    })
    inflight.set(unit.persona, done)
  }

  function dispatch(job: Extract<Job, { kind: 'work' }>) {
    const tasks = o.phases[job.phase]!.tasks!
    const batch = launchesOf(o, job)
    beginJob(o, job, now())
    deps.save()
    for (const id of job.tasks) {
      const t = tasks.find(t => t.id === id)!
      if (t.status === 'working') launch({ persona: t.persona, job, task: id, before: batch.launched(id) })
    }
  }

  function spareCapacity() {
    if (!inflight.size || problem || ctl.pausing || ctl.stopping || o.status !== 'running' ||
        awaitingPlan(o) || waitingMessages(o).length || o.plan?.request) return
    const i = o.phases.findIndex(p => p.status !== 'done')
    const p = o.phases[i]
    if (!p?.tasks?.some(t => t.status === 'working') || p.summary !== undefined || p.revisionRequested) return
    const extra = parallelWork(o)
    if (extra) dispatch(extra)
    const lead = leadOf(o)
    if (!o.format || !o.settings.earlyReview || p.earlyReview || !lead || !enforcesReadOnly(lead) ||
        inflight.has(lead.id) || !p.tasks.some(t => t.status === 'done' && t.report) ||
        p.tasks.some(t => t.handoff || t.fix) || o.decisions?.some(d => d.status === 'pending')) return
    p.earlyReview = { at: now() }
    deps.save()
    launch({ persona: lead.id, job: { kind: 'work', phase: i, tasks: [] }, earlyReview: true })
  }

  /**
   * A build or fix of the current phase may start while every other turn is a worker of a later phase in its own
   * worktree (approved overlap, `parallelWork`): those never touch this checkout and integrate only once their phase
   * is current. Any other lead turn waits for all of them.
   */
  const besideFutureWork = (job: Job) => (job.kind === 'build' || job.kind === 'fix') && !inflight.has(leadOf(o)?.id ?? '') &&
    [...inflight.keys()].every(id => !advisory.has(id) && o.phases.slice(job.phase + 1).some(p =>
      p.tasks?.some(t => t.persona === id && t.isolated && t.status === 'working')))

  /** Verify every refill. Only an already prepared phase may dispatch beside other turns. */
  const startJobs = async () => {
    for (let guard = 0; guard < 64; guard++) {
      // GitHub goes first (the plan's issues, a finished phase's, the next phase's to read): the loop syncs, then comes back.
      if (pushDue() || trackerDue()) return
      const job = nextJob(o)
      if (managed(o)) {
        if (inflight.size && (job.kind !== 'work' || !job.tasks.length || !(o.phases[job.phase]?.delivery || o.phases[job.phase]?.undelivered))) return
        const policy = o.policy
        // A replacement proposal is read-only. Checkout, issue updates and
        // all managed work must wait for approval of the refreshed revision.
        if (job.kind !== 'hold' && !(job.kind === 'assign' && o.settings.planFirst)) {
          observingPhase = 'phase' in job ? o.phases[job.phase] : undefined
          observingJob = job
          try { await gate.beforeJob(job) } finally { observingPhase = undefined; observingJob = undefined }
        }
        if (problem || ctl.pausing || ctl.stopping || o.status !== 'running' || !stillChecked()) return
        const current = nextJob(o)
        if (policy !== o.policy || job.kind !== current.kind || job.kind === 'work' &&
          (current.kind !== 'work' || current.phase !== job.phase || current.tasks.join() !== job.tasks.join())) continue
      }
      switch (job.kind) {
        case 'hold': {
          if (inflight.size) return
          recordIncomplete(o, now())
          const p = o.phases[job.phase]
          if (p && !o.decisions?.some(d => d.status === 'pending' && d.phase === p.id && d.kind === 'question')) {
            const blocked = p.tasks?.some(t => t.status === 'pending')
            ask(o, { kind: blocked ? 'dependency' : 'closure', revision: p.revision ?? 0, phase: p.id, question: job.reason }, now())
          }
          hold = job.reason
          return
        }
        case 'done':
          if (managed(o) && gh && o.tracker) {
            await finishTracker()
            if (o.tracker?.problem || (!hasSourceIssue(o) && !o.tracker?.issueClosed)) throw new Error(o.tracker?.problem || 'Run issue is still open.')
            if (ctl.stopping || ctl.pausing || nextJob(o).kind !== 'done') return
          }
          // A saved wrap-up whose push succeeded or was switched off while paused.
          finishRun(o, now())
          deps.save()
          return
        case 'close':
          closePhase(o, job.phase, now())
          deps.save()
          continue
        case 'work': {
          const tasks = o.phases[job.phase]?.tasks ?? []
          if (tasks.some(t => t.key) && job.tasks.length) {
            // A failed prerequisite can need the lead while it is reading reports.
            if (inflight.has(leadOf(o)?.id ?? '') && tasks.some(t => t.handoff && job.tasks.includes(t.id))) return
            dispatch(job)
            return
          }
          // A task for someone no longer in the team goes to the lead as a failed one.
          const orphans = job.tasks.filter(id => !personaOf(o, tasks.find(t => t.id === id)?.persona))
          for (const id of orphans) failTask(o, job.phase, id, 'Nobody in the team could take this task.', now())
          if (orphans.length) { deps.save(); continue }
          const ids = job.tasks.filter(id => !inflight.has(tasks.find(t => t.id === id)!.persona))
          if (!ids.length) {
            // Tasks marked working with no turn behind them (cannot happen after `resume`): start them again.
            if (!inflight.size && tasks.some(t => t.status === 'working')) {
              for (const t of tasks) if (t.status === 'working') t.status = 'pending'
              continue
            }
            return
          }
          const sub = { ...job, tasks: ids }
          const batch = launchesOf(o, sub)
          beginJob(o, sub, now())
          deps.save()
          for (const id of ids) launch({ persona: tasks.find(t => t.id === id)!.persona, job: sub, task: id, before: batch.launched(id) })
          return
        }
        case 'review': {
          const who = job.personas.filter(p => !inflight.has(p) && personaOf(o, p))
          if (!who.length) return
          beginJob(o, job, now())
          deps.save()
          for (const p of who) launch({ persona: p, job: { ...job, personas: who } })
          return
        }
        default: {
          if (inflight.size && !besideFutureWork(job)) return
          const lead = leadOf(o)
          if (!lead) { problem ??= problemOf({ code: 'noLead' }, true); return }
          beginJob(o, job, now())
          deps.save()
          launch({ persona: lead.id, job })
          return
        }
      }
    }
  }

  // ---- GitHub (see the top of the file). Nothing here is kept beyond this drive but what was tried.
  let observingPhase: Phase | undefined
  let observingJob: Job | undefined
  const { tracker } = deps
  function observePublication<T>(operation: RunAttempt['operation'], execute: () => Promise<T>, number?: number) {
    if (managed(o) && waitingMessages(o).length) throw new WorkflowInterrupted('Publication paused for feedback.')
    const phase = observingPhase ?? (number ? o.phases.find(p => p.issue?.number === number ||
      p.tasks?.some(t => t.issue?.number === number)) : o.phases.find(p => p.id === o.tracker?.creating?.phase))
    return observeOperation(o, deps, { kind: 'publication', operation, ...attemptScope(phase) }, execute)
  }
  const gh: TrackerDeps | null = tracker ? {
    ...(tracker.find ? { find: (marker: string) => tracker.find!(marker) } : {}),
    read: n => tracker.read(n),
    create: (...args) => observePublication('create', () => tracker.create(...args)),
    comment: (n, body) => observePublication('comment', () => tracker.comment(n, body), n),
    close: (n, dropped) => observePublication('close', () => tracker.close(n, dropped), n),
    edit: (n, ...args) => observePublication('edit', () => tracker.edit(n, ...args), n),
  } : null
  // The authorization goes through unchanged: the observation never decides whether a mutation may happen.
  const workflow: Workflow | undefined = deps.workflow && ((repo, action, authorize) => {
    const execute = () => authorize ? deps.workflow!(repo, action, authorize) : deps.workflow!(repo, action)
    if (action.kind === 'checks') {
      const phase = observingPhase ?? o.phases.find(p => p.delivery?.head === action.head)
      // These are observations only. The workflow independently validates the
      // complete response and is the sole writer of the CI receipt.
      return observeOperation(o, deps, { kind: 'ci', ...attemptScope(phase) }, execute, value => {
        if (phase?.delivery?.head !== action.head) return 'superseded'
        const data = value as { check_runs?: unknown; total_count?: unknown } | null
        const runs = data?.check_runs
        if (!Array.isArray(runs) || !runs.length || runs.length !== data?.total_count ||
          !runs.every(x => x?.head_sha === action.head)) return 'unverified'
        if (runs.some(x => x.status === 'completed' && x.conclusion === 'failure')) return 'failed'
        return runs.every(x => x.status === 'completed' && x.conclusion === 'success') ? 'finished' : 'unverified'
      })
    }
    if (action.kind === 'verify' && !action.dirty) {
      const before = observingJob?.kind
      const round = observingJob && 'round' in observingJob ? observingJob.round :
        observingPhase?.rounds.filter(r => r.fixed !== undefined).length
      return observeOperation(o, deps, { kind: 'verification', ...attemptScope(observingPhase), round,
        before: before === 'review' || before === 'close' || before === 'build' || before === 'fix' ? before : undefined }, execute)
    }
    if (action.kind === 'publish' || action.kind === 'open' || action.kind === 'merge') return observePublication(action.kind, execute)
    return execute()
  })
  const gate = workflowFor(o, workflow, gh, deps.save, () => ctl.stopping || ctl.pausing || !!deps.owns && !deps.owns() ||
    !!observingPhase && waitingMessages(o).length > 0 ||
    o.status !== 'running' || o.planned && !o.plan?.request && awaitingPlan(o) ||
    !!o.decisions?.some(d => d.status === 'pending' && d.kind === 'publication'), deps.checkpoint, { now, ...(deps.sleep ? { sleep: deps.sleep } : {}) })
  /** Phases whose issue was read in this drive, and whose close was tried since the last job landed. */
  const read = new Set<string>()
  const closeTried = new Set<string>()
  /** Phases (ids) whose issue rewrite was tried since the last job landed; the same for the dropped issues and the run's. */
  const rewriteTried = new Set<string>()
  let droppedTried = false
  let staleTried = false
  let bodyChecked = false
  const trackerDue = () => publishable() && !!gh && !!o.tracker && !inflight.size && (
    needsPublish(o)
    || phasesToRewrite(o).some(i => !rewriteTried.has(o.phases[i]!.id))
    || (!droppedTried && !!o.tracker?.dropped?.length)
    || (!staleTried && !!o.tracker?.stale && !!o.tracker.issue && !o.tracker.issueClosed)
    || phasesToClose(o).some(i => !closeTried.has(o.phases[i]!.id))
    || (() => { const i = phaseToRead(o); return i !== null && !read.has(o.phases[i]!.id) })()
    || (!bodyChecked && !!o.tracker?.issue && !o.tracker.issueClosed))
  const said = (e: unknown) => errorText(e).replace(/\s+/g, ' ').slice(0, 300)
  const wrote = () => { if (o.tracker?.problem) delete o.tracker.problem }
  const trouble = (what: string, e: unknown) => {
    if (o.tracker) o.tracker.problem = `${what}: ${said(e)}`
    if (managed(o)) throw new Error(o.tracker?.problem)
  }

  // A transport failure may happen after GitHub accepted the write. Never guess whether to repeat it.
  const askPublication = (why?: string) => {
    const intent = o.tracker!.creating!
    const question = [
      why, 'Check GitHub for "' + intent.title + '". Enter the issue number to reconnect it.',
      'Only if no issue was created, type retry to create it.',
    ].filter(Boolean).join(' ')
    // Mango looks for it itself (`reconcileCreation`).
    if (o.settings.unattended && gh?.find) return question
    ask(o, { kind: 'publication', revision: intent.at, phase: intent.phase, question }, now())
    return question
  }
  async function createIssue(input: ReturnType<typeof runIssue>, phase?: Phase) {
    const t = o.tracker!
    const destination = phase ?? t
    if (!o.format) {
      destination.issue = await gh!.create(input.title, input.body, input.labels)
      return
    }
    const token = recordId('issue')
    t.creating = { token, title: input.title, at: now(), ...(phase ? { phase: phase.id } : {}) }
    deps.save()
    await deps.checkpoint?.()
    if (!publishable() || ctl.stopping || ctl.pausing) {
      delete t.creating
      deps.save()
      return
    }
    const issue = await gh!.create(input.title, input.body + '\n' + creationMarker(token), input.labels)
    destination.issue = issue
    delete t.creating
    deps.save()
    await deps.checkpoint?.()
  }
  async function reconcileCreation() {
    const t = o.tracker!
    const intent = t.creating!
    if (!intent.candidate && gh?.find && o.settings.unattended) {
      // Nobody is there to look: the marker in its body tells which issue it was. A failed read is tried again later.
      const found = await gh.find(creationMarker(intent.token))
      if (found) intent.candidate = found.number
      else if (now() - intent.at < LOOKUP_MS) return 'Waiting to see whether GitHub made the issue “' + intent.title + '”.'
      else {
        delete t.creating
        deps.save()
        return ''
      }
    }
    if (!intent.candidate || !gh) return askPublication()
    try {
      const result = await gh.read(intent.candidate)
      const ref = normalizeIssueRef(result)
      const phase = intent.phase ? o.phases.find(p => p.id === intent.phase) : undefined
      const destination = intent.task ? phase?.tasks?.find(x => x.id === intent.task && !x.issue) : intent.phase ? phase : t
      if (!ref || ref.number !== intent.candidate || !result.body.includes(creationMarker(intent.token)) || !destination) {
        delete intent.candidate
        return askPublication('The issue does not match this run.')
      }
      destination.issue = ref
      delete t.creating
      deps.save()
      await deps.checkpoint?.()
      return ''
    } catch (e) {
      delete intent.candidate
      if (t.creating) return askPublication('The issue could not be verified.')
      throw e
    }
  }

  /** Writes the plan's missing issues, then the run's. A failure is the run's problem (it pauses). */
  const publish = async (): Promise<boolean> => {
    let added = false
    for (const [i, p] of o.phases.entries()) {
      if (p.issue) continue
      if (!publishable() || ctl.stopping || ctl.pausing) return false
      try {
        await createIssue(phaseIssue(o, i), p)
        if (!p.issue) return false
      } catch (e) {
        if (o.tracker?.creating) askPublication()
        problem ??= problemOf({ code: 'trackerFailed', detail: said(e) })
        return false
      }
      added = true
      wrote()
      deps.save()
    }
    const t = o.tracker!
    if (hasSourceIssue(o)) return true
    if (!t.issue) {
      try {
        await createIssue(runIssue(o))
        if (!t.issue) return false
      } catch (e) {
        if (o.tracker?.creating) askPublication()
        problem ??= problemOf({ code: 'trackerFailed', detail: said(e) })
        return false
      }
      bodyChecked = true
      wrote()
      deps.save()
    } else if (added) await rewriteRunIssue()
    return true
  }

  /** The run's issue lists every phase (after a check added some, or once per drive in case a write was cut off). */
  const rewriteRunIssue = async () => {
    const t = o.tracker!
    if (!t.issue || t.issueClosed) return
    bodyChecked = true
    staleTried = true
    try {
      await gh!.edit(t.issue.number, runIssue(o).body)
      delete t.stale
      wrote()
    } catch (e) { trouble(`Could not update issue #${t.issue.number}`, e) }
    deps.save()
  }

  /** Phases whose title or goal a revised plan changed: their issues say so before anything reads them. */
  const rewritePhaseIssues = async () => {
    for (const i of phasesToRewrite(o)) {
      const p = o.phases[i]!
      if (rewriteTried.has(p.id)) continue
      rewriteTried.add(p.id)
      const { title, body } = phaseIssue(o, i)
      try {
        await gh!.edit(p.issue!.number, body, title)
        delete p.issueStale
        wrote()
      } catch (e) { trouble(`Could not update issue #${p.issue!.number}`, e) }
      deps.save()
    }
  }

  /** A lost response after comment creation must not result in two summaries when the run resumes. */
  async function commentAndClose(number: number, body: string, dropped = false) {
    const t = o.tracker!
    let intent = t.closing?.find(x => x.number === number)
    const reconcile = !!intent
    if (o.format && !intent) {
      intent = { number, token: recordId('close') }
      if ((t.closing?.length ?? 0) >= 64) throw new Error('Review pending issue updates first.')
      ;(t.closing ??= []).push(intent)
      deps.save()
    }
    if (o.format) await deps.checkpoint?.()
    const check = () => {
      if (!publishable() || ctl.stopping || ctl.pausing || number === t.issue?.number && (!stillChecked() || !canFinalize(o))) throw new Error('Issue closure paused.')
    }
    check()
    const marker = intent ? `\n<!-- mango-close-${intent.token} -->` : ''
    if (!commented.has(number)) {
      const alreadyPosted = reconcile && (await gh!.read(number)).comments.some(c => c.body.replaceAll('\r', '').includes(marker))
      if (!alreadyPosted) {
        check()
        try { await gh!.comment(number, body + marker) }
        catch (e) {
          // A definitive HTTP rejection can be tried again even if issue reads are unavailable.
          // Keep the marker on an interrupted request, where the write may already have reached GitHub.
          if (t.closing && /^HTTP [45]\d\d\b/.test(said(e))) {
            t.closing = t.closing.filter(x => x.number !== number)
            if (!t.closing.length) delete t.closing
          }
          throw e
        }
      }
      commented.add(number)
    }
    check()
    await gh!.close(number, dropped)
    if (t.closing) {
      t.closing = t.closing.filter(x => x.number !== number)
      if (!t.closing.length) delete t.closing
    }
  }

  /** Issues of phases a revised plan dropped: a comment saying so, then closed as not planned. */
  const closeDropped = async () => {
    const t = o.tracker!
    droppedTried = true
    for (const issue of [...(t.dropped ?? [])]) {
      try {
        await commentAndClose(issue.number, droppedComment(o), true)
        t.dropped = (t.dropped ?? []).filter(x => x.number !== issue.number)
        if (!t.dropped.length) delete t.dropped
        wrote()
      } catch (e) { trouble(`Could not close issue #${issue.number}`, e) }
      deps.save()
    }
  }

  /** A finished phase's issue: its summary as a comment, then closed. Kept for later when it fails. */
  const closePhaseIssues = async () => {
    for (const i of phasesToClose(o)) {
      const p = o.phases[i]!
      if (closeTried.has(p.id)) continue
      closeTried.add(p.id)
      try {
        // A crash can leave a completed phase awaiting its issue close.
        if (managed(o)) {
          observingPhase = p
          try { await gate.verifyCompleted(p) } finally { observingPhase = undefined }
        }
        if (o.policy?.taskIssues) {
          for (const task of p.tasks ?? []) {
            if (task.issueClosed) continue
            if (!task.issue) throw new Error('Missing issue for ' + task.title)
            await deps.checkpoint?.()
            if (!publishable() || ctl.stopping || ctl.pausing) throw new WorkflowInterrupted('Issue closure paused.')
            await gh!.close(task.issue.number)
            task.issueClosed = true
            deps.save()
          }
        }
        await commentAndClose(p.issue!.number, phaseDoneComment(o, i))
        p.issueClosed = true
        wrote()
      } catch (e) { trouble(`Could not close issue #${p.issue!.number}`, e) }
      deps.save()
    }
  }
  /** Comments written in this drive whose close failed: not written twice while the drive lasts. */
  const commented = new Set<number>()

  /** The next phase's issue, read once before its first job: edits, a close (skip) and the people's notes. */
  const readNext = async () => {
    for (let guard = 0; guard <= o.phases.length; guard++) {
      const i = phaseToRead(o)
      if (i === null || read.has(o.phases[i]!.id)) return
      const p = o.phases[i]!
      read.add(p.id)
      try {
        const issue = await gh!.read(p.issue!.number)
        if (managed(o)) verifyIssue(o, p, issue)
        applyPhaseIssue(o, i, readPhaseIssue(p, issue), now())
      } catch (e) {
        trouble(`Could not read issue #${p.issue!.number}`, e)
        if (p.assignment) throw new Error(o.tracker!.problem)
      }
      deps.save()
    }
  }

  const sync = async () => {
    if (!publishable() || ctl.stopping || ctl.pausing) return
    if (needsPublish(o) && !(await publish())) return
    if (!publishable() || ctl.stopping || ctl.pausing) return
    await rewritePhaseIssues()
    if (!droppedTried && o.tracker?.dropped?.length) await closeDropped()
    if (!bodyChecked || (o.tracker?.stale && !staleTried)) await rewriteRunIssue()
    await closePhaseIssues()
    await readNext()
  }

  for (;;) {
    if (ctl.stopping || o.status !== 'running') break
    if (!problem && !ctl.pausing) {
      try {
        if (managed(o)) {
          if (needsRepository(o) && !runRepository(o) && deps.connect) {
            const repo = await deps.connect()
            if (repo) pinRepository(o, repo)
            deps.save()
          }
          if ((o.tracker && !gh) || (needsRepository(o) && !runRepository(o))) throw new Error('Connect this run to its GitHub repository and resume.')
          if (o.policy?.repo && o.policy.repo.toLowerCase() !== runRepository(o)?.toLowerCase()) throw new Error('Expected GitHub repository ' + o.policy.repo + '.')
          if (o.phases.some(p => p.status !== 'pending' && !p.delivery && !p.undelivered)) throw new Error('Work started without verified workflow evidence. Start a new run to deliver it safely.')
        }
        // Push before closing the corresponding issues. A failure leaves the completed work
        // and the pending push in the record, so Resume retries only the Git operation.
        if (o.tracker?.creating && !inflight.size && publishable()) {
          hold = await reconcileCreation()
          if (hold) break
          continue
        }
        const current = o.phases.find(p => p.status !== 'done')
        // Only a task that explicitly asked for advice may spend one of the opted-in extra turns.
        // Mark the attempt durably first. Failed or interrupted advice stays in the person's inbox.
        const questions = (o.decisions ?? []).filter(d => d.phase === current?.id && d.kind === 'question')
        const consult = questions.find(d => d.status === 'pending' && d.adviser && d.attempted === undefined &&
          !current?.tasks?.some(t => t.persona === d.adviser && t.isolated && t.status !== 'done'))
        if (!inflight.size && !awaitingPlan(o) && current && consult?.adviser && !o.messages?.some(m => !m.answered && !m.recipient) &&
          questions.filter(d => d.attempted !== undefined).length < Math.min(4, o.settings.extraTurns ?? 0)) {
          const owner = consult.adviser
          const currentQuestion = turnGuard(o, owner)
          const canAdvise = () => currentQuestion() && !waitingMessages(o).length &&
            consult.status === 'pending' && !!o.decisions?.includes(consult) && consult.adviser === owner
          consult.attempted = now()
          deps.save()
          try {
            await deps.checkpoint?.()
            if (ctl.stopping || ctl.pausing || !canAdvise()) break
            const advice = observeTurns(o, deps, { kind: 'decision', ...attemptScope(current), task: consult.task, dispatch: consult.id })
            const response = await advice.run(owner, [
              policyPrompt(o, current),
              'A teammate needs one short advisory answer. Do not edit files, delegate, or make product decisions. If unsure, reply NEEDS_USER.',
              current.title, consult.question,
            ].join('\n\n'), { phase: current, readOnly: !!o.workflow?.readOnly }, canAdvise)
            if (!ctl.stopping && !canAdvise()) advice.invalidate('superseded')
            if (!ctl.stopping && canAdvise() && response.status === 'done' &&
              response.text.trim() && !response.text.includes('NEEDS_USER')) {
              consult.answer = 'Advisory response from ' + owner + ': ' + response.text.trim().slice(0, 3600)
              consult.action = 'answer'
              consult.answeredAt = now()
              consult.status = 'answered'
            } else if (response.status !== 'done' && !(response.notStarted && ctl.pausing && response.status === 'stopped')) {
              problem = problemOf({ code: response.status === 'stopped' ? 'turnStopped' : 'turnError', persona: owner, detail: response.error })
            }
            deps.save()
          } catch (e) {
            problem = problemOf({ code: 'turnError', persona: owner, detail: said(e) })
          }
          continue
        }
        const pending = current?.tasks?.find(t => t.status === 'done' && t.isolated && t.integration !== 'integrated')
        // The serialized workspace driver can integrate while every other turn is in its own tree or only reads.
        const isolatedOnly = inflight.size > 0 && [...inflight.keys()].every(id => advisory.has(id) ||
          o.phases.some(p => p.tasks?.some(t => t.status === 'working' && t.persona === id && t.isolated)))
        // A resumed phase reads its tracked issue first: the person may have closed it or changed what it asks for.
        if (current && pending && (!inflight.size || isolatedOnly) && !awaitingPlan(o) && !waitingMessages(o).length && !trackerDue()) {
          try {
            if (!deps.integrate) throw new Error('This driver cannot integrate isolated work.')
            pending.integration = 'integrating'
            const due = integrationGuard(o, current, pending)
            deps.save()
            await deps.checkpoint?.()
            if (ctl.stopping || ctl.pausing || !!deps.owns && !deps.owns() || !due()) throw new IntegrationDeferred('the run changed')
            await deps.integrate(current, pending, execute =>
              observeOperation(o, deps, { kind: 'integration', ...attemptScope(current, pending) }, execute))
            pending.integration = 'integrated'
            deps.save()
            await deps.checkpoint?.()
          } catch (e) {
            if (e instanceof IntegrationDeferred) {
              if (pending.integration === 'integrating') delete pending.integration
              deps.save()
              if (!ctl.pausing && !ctl.stopping && waitingMessages(o).length) continue
              break
            }
            pending.integration = 'conflict'
            problem = problemOf({ code: 'turnError', persona: pending.persona, detail: said(e) })
          }
          continue
        }
        if (pushDue() && o.tracker && !inflight.size) {
          try {
            if (!o.tracker.repo || !deps.push) throw new Error('No GitHub push destination is available.')
            await deps.checkpoint?.()
            if (!stillChecked() || !pushDue() || ctl.stopping || ctl.pausing) continue
            const repo = o.tracker.repo
            const phase = o.summary === undefined ? o.phases.findLast(p => p.status === 'done' && !p.skipped) : undefined
            await observeOperation(o, deps, { kind: 'publication', operation: 'publish', ...attemptScope(phase),
              cycle: phase ? undefined : o.completionCycle }, () => deps.push!(repo))
            delete o.tracker.pushPending
            deps.save()
          } catch (e) {
            problem = problemOf({ code: 'pushFailed', detail: said(e).replace(/\.$/, '') })
          }
          continue
        }
        if (trackerDue()) {
          await sync()
          continue
        }
        const before = landed
        await startJobs()
        // A worker can finish while the workflow awaits GitHub. Recompute before sleeping.
        if (before !== landed) continue
        spareCapacity()
      } catch (e) {
        if (!(ctl.pausing && e instanceof WorkflowInterrupted)) problem = problemOf({ code: 'workflow', detail: said(e) })
        // A task issue GitHub may have accepted: the person says which one it was before anything else is written.
        if (o.tracker?.creating && !(e instanceof WorkflowInterrupted)) askPublication()
      }
      if ((pushDue() || trackerDue()) && !problem && !inflight.size) continue
    }
    if (!inflight.size) break
    await Promise.race([...inflight.values(), ctl.changed()])
  }

  // Whatever is still in flight ends first (Stop interrupted it), so a resume never meets a turn still going.
  if (inflight.size) await Promise.allSettled([...inflight.values()])
  if (ctl.stopping) {
    // Their turns were interrupted: they start again with Resume.
    for (const p of o.phases) for (const t of p.tasks ?? []) if (t.status === 'working') t.status = 'pending'
    if (o.status === 'running') {
      const code: OrchestrationNote = { code: 'stopped' }
      pause(o, noteText(code, name), now(), true, code)
    }
    deps.save()
    return { kind: 'stopped' }
  }
  if (o.status === 'done') {
    if (gh && o.tracker && !o.policy?.dropped && !managed(o)) await finishTracker()
    return { kind: 'done' }
  }
  if (o.status !== 'running') return o.status === 'failed' ? { kind: 'failed' } : { kind: 'paused', by: 'person' }
  const p = problem as Problem | null
  if (p?.fail) {
    fail(o, p.note, now(), p.code)
    deps.save()
    await sayPaused()
    return { kind: 'failed' }
  }
  // Synchronous from the pause to the resume: nobody sees a run that settles it itself as paused or waiting.
  const settled = (): Unblocked | null => {
    // Another driver has it, or the person paused it: theirs.
    if (ctl.pausing || ctl.stopping || deps.owns && !deps.owns()) return null
    const why = o.noteCode?.detail ?? o.note?.replace(/ Resume (?:to|after) [^.]*\.$/, '')
    const wait = unblock(o, now())
    if (wait === null) return null
    resume(o, now())
    // The activity says once that Mango went on and why, not that the run paused and resumed.
    const resumed = o.events.findLastIndex(e => e.kind === 'resumed')
    if (resumed >= 0) o.events.splice(resumed, 1)
    const paused = o.events.findLast(e => e.kind === 'paused')
    if (paused) paused.kind = 'repaired'
    deps.save()
    return { kind: 'unblocked', wait, ...(why ? { why } : {}) }
  }
  if (p) {
    pause(o, p.note, now(), false, p.code)
    const on = settled()
    if (on) return on
    deps.save()
    await sayPaused()
    return { kind: 'paused', by: 'engine' }
  }
  /** The run is done: the finished phases' issues close, and the run's gets the summary and closes. */
  async function finishTracker() {
    closeTried.clear()
    await closePhaseIssues()
    const t = o.tracker!
    if (!t.issue || t.issueClosed) return
    try {
      await commentAndClose(t.issue.number, runDoneComment(o))
      t.issueClosed = true
      wrote()
    } catch (e) { trouble(`Could not close issue #${t.issue.number}`, e) }
    deps.save()
  }

  /** It paused or failed by itself: one comment on the run's issue (the issues stay open). */
  async function sayPaused() {
    const t = o.tracker
    if (!publishable() || !gh || !t?.issue || t.issueClosed || t.creating) return
    try {
      await gh.comment(t.issue.number, pausedComment(o))
    } catch { /* the note is in Mango; GitHub may be what failed */ }
  }

  // Paused by the person, or (defensively) nothing left that could start.
  if (hold && !ctl.pausing && o.outcome?.kind !== 'incomplete' && o.decisions?.some(d => d.status === 'pending')) o.waiting = true
  else delete o.waiting
  pause(o, hold || undefined, now())
  const on = settled()
  if (on) return on
  deps.save()
  return { kind: 'paused', by: !ctl.pausing && o.outcome?.kind === 'incomplete' ? 'engine' : 'person' }
}

/** One persona's turn for its part of a job, the repair ask when its block did not read, and what to apply. */
async function runUnit(o: Orchestration, unit: Unit, deps: EngineDeps, problemOf: (c: OrchestrationNote) => Problem, current: () => boolean, turn: ReturnType<typeof observeTurns>): Promise<Outcome> {
  const persona = personaOf(o, unit.persona)
  if (!persona) return { problem: problemOf({ code: 'noLead' }) }
  const { job } = unit
  const displaced = () => (job.kind === 'check' || job.kind === 'assign') && waitingMessages(o).length > 0
  const canStart = () => !deps.control.stopping && !deps.control.pausing && current() && !displaced()
  const now = () => deps.now?.() ?? Date.now()
  const interrupted = (r: TurnResult, repair = false): Outcome => {
    if (r.notStarted && r.status === 'stopped') {
      if (early && phase?.earlyReview === early) delete phase.earlyReview
      if (!repair && current() && o.talks) {
        if (previousTalk === undefined) delete o.talks[unit.persona]
        else o.talks[unit.persona] = previousTalk
      }
      // Pause, Stop or a changed run before the agent received the prompt: the launch is undone, the rest stays.
      const released = !repair && releaseLaunch(o, phase, task, unit.before)
      deps.save()
      if (released && (deps.control.pausing || deps.control.stopping)) return { notStarted: true, released: true, apply() {} }
      if (deps.control.pausing || displaced()) {
        // Only this launch's own dispatch: a stale callback never touches a later one.
        return { notStarted: true, apply() { if (task && task.dispatch === unit.before?.dispatch && task.status === 'working') task.status = 'pending' } }
      }
    }
    if (r.status === 'stopped') return { problem: problemOf({ code: 'turnStopped', persona: unit.persona }) }
    if (persona.agent === 'codex' && isDaybreakError(r.error)) {
      if (job.kind === 'review' && (o.settings.unattended || o.settings.continueBlockedReviews && !managed(o))) {
        return { apply: () => incompleteReview(o, job.phase, job.round, unit.persona, now()) }
      }
      return { problem: problemOf({ code: 'daybreak', persona: unit.persona }) }
    }
    // A usage limit is nobody's failure: the worker's task waits for it with the run instead of going to the lead.
    if (job.kind === 'work' && unit.task && !(o.settings.unattended && isLimitError(r.error))) {
      const why = r.error?.trim() || 'the agent stopped unexpectedly'
      return { apply: () => failTask(o, job.phase, unit.task!, `The worker's turn failed: ${why}`, now()) }
    }
    return { problem: problemOf({ code: 'turnError', persona: unit.persona, ...(r.error?.trim() ? { detail: r.error.trim() } : {}) }) }
  }

  // A new conversation for this part of the run (`freshPhases`); noted as the job starts, so a resume goes on in it.
  const fresh = startsFresh(o, job, unit.persona)
  const previousTalk = o.talks?.[unit.persona]
  const anew = startsTalk(o, job, unit.persona)
  noteTalk(o, job, unit.persona)
  deps.save()
  const phase = 'phase' in job ? o.phases[job.phase] : undefined
  const task = phase?.tasks?.find(t => t.id === unit.task)
  const early = unit.earlyReview && phase?.earlyReview
  if (unit.earlyReview && phase && job.kind === 'work') {
    const prompt = earlyReviewPrompt(o, job.phase)
    await deps.checkpoint?.()
    if (!canStart()) return interrupted({ status: 'stopped', text: '', notStarted: true })
    const result = await turn.run(persona.id, prompt, { readOnly: true, ...(fresh ? { fresh, part: job.phase } : {}) }, canStart)
    if (result.status !== 'done') return interrupted(result)
    if (result.stoppedWork?.length) return { problem: problemOf({ code: 'turnError', persona: persona.id, detail: backgroundStoppedNote(result.stoppedWork) }) }
    return { apply() { if (phase.earlyReview) phase.earlyReview.notes = result.text.trim().slice(0, 4000) } }
  }
  // With Plan first nothing edits before the current revision is approved: steering and repairs included.
  const readOnly = o.workflow?.readOnly || !!o.settings.planFirst &&
    (job.kind === 'plan' || job.kind === 'assign' || awaitingPlan(o) || !!o.plan?.request)
  const selected = o.messages?.filter(m => (m.recipient === unit.persona || m.recipient === 'team') &&
    !m.delivered?.includes(unit.persona)) ?? []
  const taskName = (id: string) => o.phases.flatMap(p => p.tasks ?? []).find(t => t.id === id)?.title
  // Only current, team-produced captures can be handed on. A tool cannot choose file paths or private uploads.
  const captures = (phase?.evidence ?? []).filter(e => e.source === 'agent' && e.file && !e.stale).slice(-10)
  const leadMessages = 'messages' in job ? o.messages?.filter(m => job.messages?.includes(m.id)) ?? [] : []
  const decisions = o.decisions?.filter(d => d.status === 'answered' && !d.deliveredAt && (task && d.task === task.id ||
    job.kind === 'plan' && d.id === o.plan?.request || job.kind === 'build' && d.id === phase?.revisionRequested ||
    d.kind === 'plan' && d.action === 'approve' && d.revision === o.plan?.approved && persona.role === 'lead' && job.kind !== 'plan' ||
    d.kind === 'closure' && (d.action === 'approve' || d.action === 'accept') && persona.role === 'lead' && job.kind !== 'plan')) ?? []
  const attachments = [...selected, ...leadMessages, ...decisions].flatMap(m => m.attachments ?? [])
  const opts = {
    ...(fresh ? { fresh, part: talkKey(job) ?? undefined } : {}),
    ...(readOnly ? { readOnly } : {}), ...(phase && o.format ? { phase, task } : {}),
    ...(attachments.length ? { attachments } : {}),
  }
  const prompt = [
    promptFor(o, job, persona, { ...(unit.task ? { task: unit.task } : {}), fresh: anew }),
    ...selected.map(m => (m.sender ? 'Teammate advice from ' + m.sender : 'User message') +
      (m.task ? ' regarding ' + (taskName(m.task) ?? m.task) : '') + ': ' + m.text),
    ...decisions.map(d => d.question + '\n' + d.action + ': ' + d.answer),
    phase && o.format && (task || job.kind === 'build') ? 'Optional handoff: one fenced mango-message block with recipient (id) and text delivers advice on their next task. Team ids: ' +
      o.personas.map(p => p.name + ' (' + p.id + ')').join(', ') +
      (captures.length ? '. Optional artifacts array of evidence IDs from ' + JSON.stringify(captures.map(e => [e.id, e.summary.slice(0, 100)])) : '') +
      (task && o.settings.extraTurns ? '. For an advisory question, include recipient in mango-question. Omit recipient for the user.' : '') : '',
    phase?.criteria?.length ? 'Acceptance criteria: ' + JSON.stringify(phase.criteria) : '',
    readOnly ? 'Read only. Do not edit files, commit or publish. Return your result in this conversation.' : '',
  ].filter(Boolean).join('\n\n')
  const manual = job.kind === 'check' && o.recheckRequested
  if (manual) o.recheckInFlight = true
  try {
    if ((o.format || manual) && deps.checkpoint) await deps.checkpoint()
  } catch (error) {
    // No dispatch was possible. Keep the person's authorization for Resume.
    if (manual) delete o.recheckInFlight
    if (releaseLaunch(o, phase, task, unit.before)) deps.save()
    throw error
  }
  if (!canStart()) {
    if (manual) delete o.recheckInFlight
    return interrupted({ status: 'stopped', text: '', notStarted: true })
  }
  let r: TurnResult
  try {
    r = await turn.run(unit.persona, prompt, Object.keys(opts).length ? opts : undefined, canStart)
  } catch (error) {
    // The task's folder was refused before the agent received anything: the launch never started.
    if (!(error instanceof WorkspaceDeferred)) throw error
    turn.invalidate(deps.control.stopping || deps.control.pausing ? 'interrupted' : 'superseded')
    r = { status: 'stopped', text: '', notStarted: true }
  }
  if (manual && r.notStarted) delete o.recheckInFlight
  const delivered = () => {
    for (const d of decisions) d.deliveredAt = now()
    for (const m of selected) {
      ;(m.delivered ??= []).push(unit.persona)
      if (m.recipient !== 'team' || m.delivered.length === o.personas.length) m.answered = now()
    }
  }
  if (r.status !== 'done') return interrupted(r)
  if (!current() || displaced()) return { apply() {} }

  // Background work stopped at the limit: the log says so, and a report carries the note for the lead.
  const stopped = [...(r.stoppedWork ?? [])]
  const noteStopped = () => { if (stopped.length) noteStoppedWork(o, job, unit.persona, stopped, now()) }
  const requiresFinishedTurn = managed(o) || job.kind === 'check' || job.kind === 'review' || job.kind === 'wrap'
  if (stopped.length && requiresFinishedTurn) return { problem: problemOf({ code: 'workflow', detail: backgroundStoppedNote(stopped) }) }
  const tag = replyTagOf(job)
  if (!tag) {
    const text = (job.kind === 'fix' || job.kind === 'build' && o.format) && r.full && isFixHandoff(r.full) ? r.full : r.text || r.full || ''
    if (job.kind === 'build' && o.format && phase && isFixHandoff(text) && !canDelegateFeedback(o, phase)) {
      return { problem: problemOf({ code: 'turnError', persona: unit.persona, detail: 'The lead must finish integration without another feedback handoff.' }) }
    }
    if (job.kind === 'fix' && o.phases[job.phase]?.rounds[job.round]?.delegated && isFixHandoff(text)) {
      return { problem: problemOf({ code: 'turnError', persona: unit.persona, detail: 'The lead tried to delegate twice in one review round instead of integrating the fixes.' }) }
    }
    let validation: string | undefined
    if (o.policy?.validation && (job.kind === 'build' || (job.kind === 'fix' && !isFixHandoff(text)))) {
      const result = taggedJson(text, 'mango-validation')
      if (result?.passed !== true || typeof result.evidence !== 'string' || !result.evidence.trim()) {
        return { problem: problemOf({ code: 'workflow', detail: 'The required validation failed or has no evidence. Check the lead’s report before resuming.' }) }
      }
      validation = result.evidence.trim().slice(0, 1000)
    }
    // First, so the cap on a report's length never cuts it off.
    const report = stopped.length ? `${backgroundStoppedNote(stopped)}\n\n${text}` : text
    let screenshot: ReportScreenshot | undefined
    if (!deps.control.stopping && (job.kind === 'work' || job.kind === 'build' || (job.kind === 'fix' && !isFixHandoff(text)))) {
      const request = phaseScreenshot(text)
      if (request) {
        screenshot = { caption: request.caption }
        try { screenshot.file = await deps.saveScreenshot?.(request.path) } catch { /* the text still stands */ }
      }
    }
    // Without a review, sign-off or a completion hold can intervene before
    // beforeJob(close) ever sees the lead's commit. Pin it with the build
    // reply, while the integration marker still identifies its author.
    const build = job.kind === 'build' && !isFixHandoff(text) ? phase?.delivery : undefined
    let builtHead: string | undefined
    if (build && phase && managed(o) && o.settings.commit && deps.workflow &&
        (!o.settings.reviewRounds || !reviewersOf(o).length)) {
      const start = build.head ?? build.start
      const branch = build.branch
      const run = deps.workflow
      const repo = runRepository(o)
      const checkout = checkedCheckout(await run(repo, { kind: 'inspect' }))
      if (!current() || deps.control.stopping || deps.owns?.() === false) return { apply() {} }
      if (checkout.branch !== branch || checkout.dirty || checkout.head === start && !build.head) {
        return { problem: problemOf({ code: 'workflow', detail: 'Verify the implementation commit on the phase branch before continuing.' }) }
      }
      const head = checkout.head
      if (head !== start) await observeOperation(o, deps, { kind: 'verification', ...attemptScope(phase), before: 'close', round: 0 },
        () => run(repo, { kind: 'verify', branch, start, head }))
      if (!current() || deps.control.stopping || deps.owns?.() === false) return { apply() {} }
      if (build !== phase.delivery || build.branch !== branch || (build.head ?? build.start) !== start ||
          build.integrating !== 'build' || repo !== runRepository(o)) {
        return { problem: problemOf({ code: 'workflow', detail: 'The phase changed while checking the implementation commit.' }) }
      }
      builtHead = head
    }
    return { apply: () => {
      if (build && builtHead) {
        build.head = builtHead
        build.round = 0
        delete build.ciPassedHead
      }
      delivered()
      noteStopped()
      if (o.format && phase && task && job.kind === 'work') {
        const question = explicitBlock(text, 'mango-question')
        if (question && taskQuestion(o, phase, task, question, now())) return
        if (question) {
          failTask(o, job.phase, task.id, 'Invalid question or phase question limit reached. The lead must resolve this work.', now())
          return
        }
      }
      if (o.format && phase) {
        const handoff = explicitBlock(text, 'mango-message')
        const refs = handoff?.artifacts ?? []
        if (handoff && (task || job.kind === 'build') && typeof handoff.recipient === 'string' &&
          typeof handoff.text === 'string' && handoff.text.length <= 4000 &&
          Array.isArray(refs) && refs.length <= 10 && new Set(refs).size === refs.length &&
          refs.every(id => captures.some(e => e.id === id && !e.stale)) &&
          handoff.recipient !== unit.persona && personaOf(o, handoff.recipient)) {
          addMessage(o, handoff.text, { sender: unit.persona, recipient: handoff.recipient, task: unit.task,
            attachments: captures.flatMap(e => refs.includes(e.id) && e.file ? [e.file] : []) }, now())
        }
      }
      const delivery = 'phase' in job ? o.phases[job.phase]?.delivery : undefined
      if (validation && delivery) delivery.validation = validation
      applyProse(o, job, unit, report, now(), screenshot)
      if (o.format && phase && !((job.kind === 'fix' || job.kind === 'build') && isFixHandoff(text))) {
        const evidence = { actor: unit.persona, task: unit.task, at: now(), round: job.kind === 'fix' ? job.round + 1 : 0 }
        recordEvidence(phase, { ...evidence, source: 'agent', summary: proseOf(report) || 'Unverified' })
        if (screenshot) recordEvidence(phase, { ...evidence, source: 'agent', summary: screenshot.caption || 'Screenshot', file: screenshot.file })
        if (!stopped.length && (job.kind === 'build' || job.kind === 'fix')) for (const c of r.checks ?? []) {
          recordEvidence(phase, { ...evidence, ...c, criterion: c.criterion || undefined, source: 'tool' })
        }
      }
    } }
  }
  const validated = () => {
    const v = parse(o, tag, r)
    if (v && job.kind === 'review') return reviewForRound(o, job.phase, job.round, unit.persona, v as NonNullable<ReturnType<typeof parseReview>>)
    return v
  }
  let parsed = validated()
  if (parsed === null) {
    turn.invalidate('unverified')
    const canRepair = () => canStart() && !o.decisions?.some(d => d.status === 'pending')
    if (job.kind === 'check' && o.recheckRequested) {
      // The person authorized one check. An unreadable reply cannot purchase a repair turn.
      return { apply: () => settleInterruptedRecheck(o, now()) }
    }
    if (!canRepair()) return interrupted({ status: 'stopped', text: '', notStarted: true }, true)
    const review = job.kind === 'review' && phase ? { phase, round: job.round, persona: unit.persona } : undefined
    r = await turn.run(unit.persona, [policyPrompt(o, phase), repairPrompt(tag, !!o.tracker, o, review)].filter(Boolean).join('\n\n') +
      (tag === 'mango-tasks' ? '\nUse unique keys, acyclic dependencies and safe relative paths.' : ''),
      readOnly ? { readOnly } : undefined, canRepair)
    if (displaced() && (r.status === 'done' || r.notStarted)) return { apply() {} }
    if (r.status !== 'done') return interrupted(r, true)
    stopped.push(...(r.stoppedWork ?? []))
    if (stopped.length && requiresFinishedTurn) return { problem: problemOf({ code: 'workflow', detail: backgroundStoppedNote(stopped) }) }
    parsed = validated()
    if (parsed === null) return { problem: problemOf({ code: 'unreadable', persona: unit.persona, tag }) }
  }
  const value = parsed
  const answer = proseOf(r.text || r.full || '')
  return { apply: () => { delivered(); noteStopped(); applyTagged(o, job, unit, value, answer, now()) } }
}

type Parsed = NonNullable<ReturnType<typeof parsePlan> | ReturnType<typeof parseTasks> | ReturnType<typeof parseReview> | ReturnType<typeof parseCheck> | ReturnType<typeof parseSteer>>

function parse(o: Orchestration, tag: ReplyTag, r: TurnResult): Parsed | null {
  for (const text of [r.text, r.full]) {
    if (!text) continue
    const v = tag === 'mango-plan' ? parsePlan(text, o)
      : tag === 'mango-tasks' ? parseTasks(text, o)
        : tag === 'mango-review' ? parseReview(text, managed(o))
          : tag === 'mango-check' ? parseCheck(text)
            : tag === 'mango-steer' ? parseSteer(text)
              : null
    if (v !== null) return v
  }
  return null
}

function applyTagged(o: Orchestration, job: Job, unit: Unit, v: Parsed, answer: string, now: number) {
  switch (job.kind) {
    case 'plan': applyPlan(o, v as NonNullable<ReturnType<typeof parsePlan>>, now, job.messages?.length ? { messages: job.messages, answer } : undefined); break
    case 'steer': applySteer(o, job, v as NonNullable<ReturnType<typeof parseSteer>>, answer, now); break
    case 'assign': applyTasks(o, job.phase, v as NonNullable<ReturnType<typeof parseTasks>>, now); break
    case 'review': applyReview(o, job.phase, job.round, unit.persona, v as NonNullable<ReturnType<typeof parseReview>>, now); break
    case 'check': {
      applyCheck(o, v as NonNullable<ReturnType<typeof parseCheck>>, now, answer)
      break
    }
    default: break
  }
}

function applyProse(o: Orchestration, job: Job, unit: Unit, text: string, now: number, screenshot?: ReportScreenshot) {
  switch (job.kind) {
    case 'work': if (unit.task) applyTaskReport(o, job.phase, unit.task, text, now, screenshot); break
    case 'build': applyBuild(o, job.phase, text, now); break
    case 'fix': applyFix(o, job.phase, job.round, text, now); break
    case 'wrap': applyWrap(o, text, now); break
    default: break
  }
  if (screenshot && (job.kind === 'build' || job.kind === 'fix')) {
    const phase = o.phases[job.phase]!
    if (screenshot.file || !phase.screenshot?.file) phase.screenshot = { ...screenshot, round: job.kind === 'fix' ? job.round + 1 : 0 }
  }
}

function errorText(e: unknown): string {
  const text = e instanceof Error ? e.message : typeof e === 'string' ? e : String(e)
  return text.trim() || 'unknown error'
}
