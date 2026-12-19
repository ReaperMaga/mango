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
 *   has two turns at once (the in-flight turns are keyed by persona), and the lead's own jobs start only when
 *   nothing else is in flight.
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
 * - Planning on GitHub (`o.tracker`, with `deps.tracker`): between jobs, while nothing is in flight, the engine writes the
 *   plan's issues (once, from the record: `phase.issue`, `tracker.issue`), comments on and closes the issues of finished
 *   phases, and reads the next phase's issue before its first job (`utils/orchestrationTracker.ts`). After a revised plan
 *   it writes the changed phases' issues again (`issueStale`), closes the dropped ones (`tracker.dropped`) and rewrites
 *   the run's (`tracker.stale`). Failing to write
 *   the plan pauses the run (`trackerFailed`); a failed comment, close or read is kept in `tracker.problem` and the work
 *   goes on (a close is tried again after the next job). When the run is done its issue gets the summary and closes; a
 *   run that pauses or fails by itself says so on its issue once.
 */

import type { Attachment } from '../types/chat.ts'
import type { Orchestration, OrchestrationNote, ReportScreenshot } from '../types/orchestration.ts'
import { isDaybreakError } from '../agents/codexErrors.ts'
import {
  applyBuild, applyCheck, applyFix, applyPlan, applyReview, applySteer, applyTaskReport, applyTasks, applyWrap, beginJob,
  closePhase, fail, failTask, finishRun, incompleteReview, isFixHandoff, leadOf, nextJob, noteStoppedWork, noteTalk, parseCheck, parsePlan, parseReview, parseSteer, parseTasks,
  pause, personaOf, phaseScreenshot, promptFor, proseOf, repairPrompt, replyTagOf, startsFresh, startsTalk, talkKey, type Job, type ReplyTag,
} from './orchestration.ts'
import {
  applyPhaseIssue, droppedComment, needsPublish, pausedComment, phaseDoneComment, phaseIssue, phaseToRead, phasesToClose,
  phasesToRewrite, readPhaseIssue, runDoneComment, runIssue, type TrackerDeps,
} from './orchestrationTracker.ts'

/**
 * The runs this window is driving now (the store adds and removes them). Their chats count as busy, so their project
 * cannot move to another window meanwhile (`threads.isBusyChat`).
 */
export const drivenRuns = new Set<string>()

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

/** How one turn in a persona's chat went. */
export interface TurnResult {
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
   * phase's index, `AFTER_PHASES` the check and wrap-up).
   */
  runTurn(personaId: string, prompt: string, opts?: { fresh?: boolean; part?: number }): Promise<TurnResult>
  /** The record changed: save it (debounced by the store). */
  save(): void
  control: Control
  now?(): number
  /** GitHub's issues, for a run that plans there (`o.tracker`); without it the run ignores its tracker. */
  tracker?: TrackerDeps
  /** Push the current branch to the run's verified origin. */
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

interface Problem { note: string; code: OrchestrationNote; fail?: boolean }

/** One persona's part of a job: its turn(s). */
interface Unit { persona: string; job: Job; task?: string }

type Outcome = { apply: () => void } | { problem: Problem }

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
    case 'pushFailed': return `Could not push to GitHub: ${code.detail}. Resume to try again.`
    case 'trackerFailed': return `Could not write the plan's issues on GitHub${code.detail ? `: ${code.detail.replace(/\.$/, '')}` : ''}. Resume to try again.`
  }
}

/**
 * Runs `o` (status `running`) until it is done, paused (a problem, Pause or Stop) or failed, and says which.
 * The record is changed in place and `save` is called after every change.
 */
export async function drive(o: Orchestration, deps: EngineDeps): Promise<DriveEnd> {
  const now = () => deps.now?.() ?? Date.now()
  const ctl = deps.control
  const name = (id: string | undefined) => personaOf(o, id)?.name || 'A team member'
  const problemOf = (code: OrchestrationNote, failed = false): Problem => ({ note: noteText(code, name), code, ...(failed ? { fail: true } : {}) })
  /** Turns in flight, by persona. */
  const inflight = new Map<string, Promise<void>>()
  let problem: Problem | null = null

  const launch = (unit: Unit) => {
    const done = runUnit(o, unit, deps, problemOf).then(
      (out) => {
        // Stopped: whatever came back is dropped.
        if (ctl.stopping) return
        if ('problem' in out) {
          // A run shows the first error, but remember every blocked reviewer for an opt-in on Resume.
          if (problem && unit.job.kind === 'review' && out.problem.code.code === 'daybreak') {
            (problem.code.blockedReviewers ??= []).push(unit.persona)
          }
          problem ??= out.problem
          return
        }
        out.apply()
        // A job landed: closes and rewrites that failed are worth another try.
        closeTried.clear()
        rewriteTried.clear()
        droppedTried = false
        staleTried = false
        deps.save()
      },
      (e) => { if (!ctl.stopping) problem ??= problemOf({ code: 'turnError', persona: unit.persona, detail: errorText(e) }) },
    ).finally(() => { inflight.delete(unit.persona) })
    inflight.set(unit.persona, done)
  }

  /** Starts what the next job allows now (nothing while the lead's own job, or anything it waits for, runs). */
  const startJobs = () => {
    for (let guard = 0; guard < 64; guard++) {
      // GitHub goes first (the plan's issues, a finished phase's, the next phase's to read): the loop syncs, then comes back.
      if (o.tracker?.pushPending || trackerDue()) return
      const job = nextJob(o)
      switch (job.kind) {
        case 'done':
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
          const sub: Job = { ...job, tasks: ids }
          beginJob(o, sub, now())
          deps.save()
          for (const id of ids) launch({ persona: tasks.find(t => t.id === id)!.persona, job: sub, task: id })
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
          if (inflight.size) return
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
  const gh = o.tracker && deps.tracker ? deps.tracker : null
  /** Phases (ids) whose issue was read in this drive, and whose close was tried since the last job landed. */
  const read = new Set<string>()
  const closeTried = new Set<string>()
  /** Phases (ids) whose issue rewrite was tried since the last job landed; the same for the dropped issues and the run's. */
  const rewriteTried = new Set<string>()
  let droppedTried = false
  let staleTried = false
  let bodyChecked = false
  const trackerDue = () => !!gh && !inflight.size && (
    needsPublish(o)
    || phasesToRewrite(o).some(i => !rewriteTried.has(o.phases[i]!.id))
    || (!droppedTried && !!o.tracker?.dropped?.length)
    || (!staleTried && !!o.tracker?.stale && !!o.tracker.issue && !o.tracker.issueClosed)
    || phasesToClose(o).some(i => !closeTried.has(o.phases[i]!.id))
    || (() => { const i = phaseToRead(o); return i !== null && !read.has(o.phases[i]!.id) })()
    || (!bodyChecked && !!o.tracker?.issue && !o.tracker.issueClosed))
  const said = (e: unknown) => errorText(e).replace(/\s+/g, ' ').slice(0, 300)
  const wrote = () => { if (o.tracker?.problem) delete o.tracker.problem }
  const trouble = (what: string, e: unknown) => { if (o.tracker) o.tracker.problem = `${what}: ${said(e)}` }

  /** Writes the plan's missing issues, then the run's. A failure is the run's problem (it pauses). */
  const publish = async (): Promise<boolean> => {
    let added = false
    for (const [i, p] of o.phases.entries()) {
      if (p.issue) continue
      const { title, body, labels } = phaseIssue(o, i)
      try {
        p.issue = await gh!.create(title, body, labels)
      } catch (e) {
        problem ??= problemOf({ code: 'trackerFailed', detail: said(e) })
        return false
      }
      added = true
      wrote()
      deps.save()
    }
    const t = o.tracker!
    const { title, body, labels } = runIssue(o)
    if (!t.issue) {
      try {
        t.issue = await gh!.create(title, body, labels)
      } catch (e) {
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

  /** Issues of phases a revised plan dropped: a comment saying so, then closed as not planned. */
  const closeDropped = async () => {
    const t = o.tracker!
    droppedTried = true
    for (const issue of [...(t.dropped ?? [])]) {
      try {
        if (!commented.has(`drop-${issue.number}`)) {
          await gh!.comment(issue.number, droppedComment(o))
          commented.add(`drop-${issue.number}`)
        }
        await gh!.close(issue.number, true)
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
        if (!commented.has(p.id)) {
          await gh!.comment(p.issue!.number, phaseDoneComment(o, i))
          commented.add(p.id)
        }
        await gh!.close(p.issue!.number)
        p.issueClosed = true
        wrote()
      } catch (e) { trouble(`Could not close issue #${p.issue!.number}`, e) }
      deps.save()
    }
  }
  /** Comments written in this drive whose close failed: not written twice while the drive lasts. */
  const commented = new Set<string>()

  /** The next phase's issue, read once before its first job: edits, a close (skip) and the people's notes. */
  const readNext = async () => {
    for (let guard = 0; guard <= o.phases.length; guard++) {
      const i = phaseToRead(o)
      if (i === null || read.has(o.phases[i]!.id)) return
      const p = o.phases[i]!
      read.add(p.id)
      try {
        applyPhaseIssue(o, i, readPhaseIssue(p, await gh!.read(p.issue!.number)), now())
      } catch (e) { trouble(`Could not read issue #${p.issue!.number} (the phase goes on as planned)`, e) }
      deps.save()
    }
  }

  const sync = async () => {
    if (needsPublish(o) && !(await publish())) return
    await rewritePhaseIssues()
    if (!droppedTried && o.tracker?.dropped?.length) await closeDropped()
    if (!bodyChecked || (o.tracker?.stale && !staleTried)) await rewriteRunIssue()
    await closePhaseIssues()
    await readNext()
  }

  for (;;) {
    if (ctl.stopping || o.status !== 'running') break
    if (!problem && !ctl.pausing) {
      // Push before closing the corresponding issues. A failure leaves the completed work
      // and the pending push in the record, so Resume retries only the Git operation.
      if (o.tracker?.pushPending && !inflight.size) {
        try {
          if (!o.tracker.repo || !deps.push) throw new Error('No GitHub push destination is available.')
          await deps.push(o.tracker.repo)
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
      startJobs()
      if ((o.tracker?.pushPending || trackerDue()) && !problem && !inflight.size) continue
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
    if (gh) await finishTracker()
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
  if (p) {
    pause(o, p.note, now(), false, p.code)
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
      await gh!.comment(t.issue.number, runDoneComment(o))
      await gh!.close(t.issue.number)
      t.issueClosed = true
      wrote()
    } catch (e) { trouble(`Could not close issue #${t.issue.number}`, e) }
    deps.save()
  }

  /** It paused or failed by itself: one comment on the run's issue (the issues stay open). */
  async function sayPaused() {
    const t = o.tracker
    if (!gh || !t?.issue || t.issueClosed) return
    try {
      await gh.comment(t.issue.number, pausedComment(o))
    } catch { /* the note is in Mango; GitHub may be what failed */ }
  }

  // Paused by the person, or (defensively) nothing left that could start.
  pause(o, undefined, now())
  deps.save()
  return { kind: 'paused', by: 'person' }
}

/** One persona's turn for its part of a job, the repair ask when its block did not read, and what to apply. */
async function runUnit(o: Orchestration, unit: Unit, deps: EngineDeps, problemOf: (c: OrchestrationNote) => Problem): Promise<Outcome> {
  const persona = personaOf(o, unit.persona)
  if (!persona) return { problem: problemOf({ code: 'noLead' }) }
  const { job } = unit
  const now = () => deps.now?.() ?? Date.now()
  const interrupted = (r: TurnResult): Outcome => {
    if (r.status === 'stopped') return { problem: problemOf({ code: 'turnStopped', persona: unit.persona }) }
    if (persona.agent === 'codex' && isDaybreakError(r.error)) {
      if (job.kind === 'review' && o.settings.continueBlockedReviews) {
        return { apply: () => incompleteReview(o, job.phase, job.round, unit.persona, now()) }
      }
      return { problem: problemOf({ code: 'daybreak', persona: unit.persona }) }
    }
    if (job.kind === 'work' && unit.task) {
      const why = r.error?.trim() || 'the agent stopped unexpectedly'
      return { apply: () => failTask(o, job.phase, unit.task!, `The worker's turn failed: ${why}`, now()) }
    }
    return { problem: problemOf({ code: 'turnError', persona: unit.persona, ...(r.error?.trim() ? { detail: r.error.trim() } : {}) }) }
  }

  // A new conversation for this part of the run (`freshPhases`); noted as the job starts, so a resume goes on in it.
  const fresh = startsFresh(o, job, unit.persona)
  const anew = startsTalk(o, job, unit.persona)
  noteTalk(o, job, unit.persona)
  deps.save()
  let r = await deps.runTurn(unit.persona, promptFor(o, job, persona, { ...(unit.task ? { task: unit.task } : {}), fresh: anew }), fresh ? { fresh, part: talkKey(job) ?? undefined } : undefined)
  if (r.status !== 'done') return interrupted(r)

  // Background work stopped at the limit: the log says so, and a report carries the note for the lead.
  const stopped = [...(r.stoppedWork ?? [])]
  const noteStopped = () => { if (stopped.length) noteStoppedWork(o, job, unit.persona, stopped, now()) }
  const tag = replyTagOf(job)
  if (!tag) {
    const text = job.kind === 'fix' && r.full && isFixHandoff(r.full) ? r.full : r.text || r.full || ''
    if (job.kind === 'fix' && o.phases[job.phase]?.rounds[job.round]?.delegated && isFixHandoff(text)) {
      return { problem: problemOf({ code: 'turnError', persona: unit.persona, detail: 'The lead tried to delegate twice in one review round instead of integrating the fixes.' }) }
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
    return { apply: () => {
      noteStopped()
      applyProse(o, job, unit, report, now(), screenshot)
    } }
  }
  let parsed = parse(o, tag, r)
  if (parsed === null) {
    if (deps.control.stopping) return interrupted({ status: 'stopped', text: '' })
    r = await deps.runTurn(unit.persona, repairPrompt(tag, !!o.tracker))
    if (r.status !== 'done') return interrupted(r)
    stopped.push(...(r.stoppedWork ?? []))
    parsed = parse(o, tag, r)
    if (parsed === null) return { problem: problemOf({ code: 'unreadable', persona: unit.persona, tag }) }
  }
  const value = parsed
  const answer = proseOf(r.text || r.full || '')
  return { apply: () => { noteStopped(); applyTagged(o, job, unit, value, answer, now()) } }
}

type Parsed = NonNullable<ReturnType<typeof parsePlan> | ReturnType<typeof parseTasks> | ReturnType<typeof parseReview> | ReturnType<typeof parseCheck> | ReturnType<typeof parseSteer>>

function parse(o: Orchestration, tag: ReplyTag, r: TurnResult): Parsed | null {
  for (const text of [r.text, r.full]) {
    if (!text) continue
    const v = tag === 'mango-plan' ? parsePlan(text)
      : tag === 'mango-tasks' ? parseTasks(text, o)
        : tag === 'mango-review' ? parseReview(text)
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
    case 'check': applyCheck(o, v as NonNullable<ReturnType<typeof parseCheck>>, now); break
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
