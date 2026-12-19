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
 * - A turn that ends in `error` or `stopped` pauses the run with a note: nothing is retried by itself, so nothing
 *   spends quota in a loop. The exception is a worker's failed task: `failTask` records it with the error and the
 *   lead does or finishes it in the phase's build (the state machine's own path; a worker's error is usually its
 *   task or its CLI, and the lead, often on another agent, can still finish the phase). A task is never sent twice
 *   by the engine, so this spends nothing extra. A stopped turn always pauses: someone stopped it on purpose.
 * - After a problem, a pause or a stop nothing new starts. Pause and problems let the turns still going end and
 *   apply their results, then the run pauses. Stop discards the results of the turns in flight (the store
 *   interrupts them), puts their tasks back to pending and pauses the run as stopped.
 * - Everything is bounded by the record's caps: every turn advances the record, or pauses it.
 */

import type { Orchestration, OrchestrationNote } from '../types/orchestration.ts'
import {
  applyBuild, applyCheck, applyFix, applyPlan, applyReview, applyTaskReport, applyTasks, applyWrap, beginJob, closePhase,
  fail, failTask, leadOf, nextJob, parseCheck, parsePlan, parseReview, parseTasks, pause, personaOf, promptFor, repairPrompt,
  replyTagOf, type Job, type ReplyTag,
} from './orchestration.ts'

/**
 * The runs this window is driving now (the store adds and removes them). Their chats count as busy, so their project
 * cannot move to another window meanwhile (`threads.isBusyChat`).
 */
export const drivenRuns = new Set<string>()

/** How one turn in a persona's chat went. */
export interface TurnResult {
  status: 'done' | 'error' | 'stopped'
  /** The reply: what the agent wrote after its last step (tool call), or all it wrote when nothing came after one. */
  text: string
  /** Everything the agent wrote in the turn, when it differs: blocks written before a last step are looked for there. */
  full?: string
  /** For `error`: why, in the agent's (or Mango's) words. */
  error?: string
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
  /** One turn in the persona's chat with `prompt`; resolves when it is over. May reject (taken as an error). */
  runTurn(personaId: string, prompt: string): Promise<TurnResult>
  /** The record changed: save it (debounced by the store). */
  save(): void
  control: Control
  now?(): number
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
    case 'turnError': return `${who}'s turn failed${code.detail ? `: ${code.detail.replace(/\.$/, '')}` : ''}. Resume to send the job again.`
    case 'turnStopped': return `${who}'s turn was stopped in its chat. Resume to send the job again.`
    case 'unreadable': return `${who} replied twice without a readable ${code.tag ?? 'result'} block. Look at its chat, then resume to ask again.`
    case 'noLead': return 'The team has no lead to give the next job to.'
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
        if ('problem' in out) { problem ??= out.problem; return }
        out.apply()
        deps.save()
      },
      (e) => { if (!ctl.stopping) problem ??= problemOf({ code: 'turnError', persona: unit.persona, detail: errorText(e) }) },
    ).finally(() => { inflight.delete(unit.persona) })
    inflight.set(unit.persona, done)
  }

  /** Starts what the next job allows now (nothing while the lead's own job, or anything it waits for, runs). */
  const startJobs = () => {
    for (let guard = 0; guard < 64; guard++) {
      const job = nextJob(o)
      switch (job.kind) {
        case 'done':
          return
        case 'close':
          closePhase(o, job.phase, now())
          deps.save()
          continue
        case 'work': {
          const tasks = o.phases[job.phase]?.tasks ?? []
          // A task for someone no longer in the team goes to the lead's build, as a failed one.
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

  for (;;) {
    if (ctl.stopping || o.status !== 'running') break
    if (!problem && !ctl.pausing) startJobs()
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
  if (o.status === 'done') return { kind: 'done' }
  if (o.status !== 'running') return o.status === 'failed' ? { kind: 'failed' } : { kind: 'paused', by: 'person' }
  const p = problem as Problem | null
  if (p?.fail) {
    fail(o, p.note, now(), p.code)
    deps.save()
    return { kind: 'failed' }
  }
  if (p) {
    pause(o, p.note, now(), false, p.code)
    deps.save()
    return { kind: 'paused', by: 'engine' }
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
  const turnProblem = (r: TurnResult): Problem => r.status === 'stopped'
    ? problemOf({ code: 'turnStopped', persona: unit.persona })
    : problemOf({ code: 'turnError', persona: unit.persona, ...(r.error?.trim() ? { detail: r.error.trim() } : {}) })

  let r = await deps.runTurn(unit.persona, promptFor(o, job, persona, unit.task ? { task: unit.task } : {}))
  if (r.status !== 'done') {
    // A worker's task that failed goes to the lead's build instead (see the top of the file).
    if (job.kind === 'work' && unit.task && r.status === 'error') {
      const why = r.error?.trim() || 'the agent stopped unexpectedly'
      return { apply: () => failTask(o, job.phase, unit.task!, `The worker's turn failed: ${why}`, now()) }
    }
    return { problem: turnProblem(r) }
  }

  const tag = replyTagOf(job)
  if (!tag) return { apply: () => applyProse(o, job, unit, r.text || r.full || '', now()) }
  let parsed = parse(o, tag, r)
  if (parsed === null) {
    if (deps.control.stopping) return { problem: turnProblem({ status: 'stopped', text: '' }) }
    r = await deps.runTurn(unit.persona, repairPrompt(tag))
    if (r.status !== 'done') return { problem: turnProblem(r) }
    parsed = parse(o, tag, r)
    if (parsed === null) return { problem: problemOf({ code: 'unreadable', persona: unit.persona, tag }) }
  }
  const value = parsed
  return { apply: () => applyTagged(o, job, unit, value, now()) }
}

type Parsed = NonNullable<ReturnType<typeof parsePlan> | ReturnType<typeof parseTasks> | ReturnType<typeof parseReview> | ReturnType<typeof parseCheck>>

function parse(o: Orchestration, tag: ReplyTag, r: TurnResult): Parsed | null {
  for (const text of [r.text, r.full]) {
    if (!text) continue
    const v = tag === 'mango-plan' ? parsePlan(text)
      : tag === 'mango-tasks' ? parseTasks(text, o)
        : tag === 'mango-review' ? parseReview(text)
          : tag === 'mango-check' ? parseCheck(text)
            : null
    if (v !== null) return v
  }
  return null
}

function applyTagged(o: Orchestration, job: Job, unit: Unit, v: Parsed, now: number) {
  switch (job.kind) {
    case 'plan': applyPlan(o, v as NonNullable<ReturnType<typeof parsePlan>>, now); break
    case 'assign': applyTasks(o, job.phase, v as NonNullable<ReturnType<typeof parseTasks>>, now); break
    case 'review': applyReview(o, job.phase, job.round, unit.persona, v as NonNullable<ReturnType<typeof parseReview>>, now); break
    case 'check': applyCheck(o, v as NonNullable<ReturnType<typeof parseCheck>>, now); break
    default: break
  }
}

function applyProse(o: Orchestration, job: Job, unit: Unit, text: string, now: number) {
  switch (job.kind) {
    case 'work': if (unit.task) applyTaskReport(o, job.phase, unit.task, text, now); break
    case 'build': applyBuild(o, job.phase, text, now); break
    case 'fix': applyFix(o, job.phase, job.round, text, now); break
    case 'wrap': applyWrap(o, text, now); break
    default: break
  }
}

function errorText(e: unknown): string {
  const text = e instanceof Error ? e.message : typeof e === 'string' ? e : String(e)
  return text.trim() || 'unknown error'
}
