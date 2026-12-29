import type { EnvRemote } from '~/types/ipc'
import type { Orchestration, RunOutcome } from '~/types/orchestration'
import type { SliceRun } from '~/types/slices'
import { fromShared, insideEnv, toShared } from './envShared.ts'
import { normalizeOrchestration } from './orchestration.ts'
import { runOutcome, type RunResult } from './runFacts.ts'
import { holdsSliceTip, openSliceEnvelope, sliceEnvelope, sliceTip, type SharedSlices } from '../slices/shared.ts'

/**
 * The rules for a remote project's Orchestrator runs kept in its environment (`utils/remoteRuns.ts` does the I/O,
 * `chats_remote.rs` the files). Plain TypeScript, no Vue: `tests/sharedRuns.test.ts` runs it in Node.
 *
 * WHO DRIVES A RUN. One engine drives a run (`drive`, started by `stores/orchestrator.ts`), on one computer.
 * - A run is written into the environment in an envelope that names the computer driving it (`driver`, a random id
 *   each computer keeps, `computerId`), or null when none is. While it drives, that computer saves the run after every
 *   step and at least every `RUN_BEAT_MS` besides (a heartbeat), so its revision keeps moving.
 * - Another computer that reads a copy saying `running`, driven by someone else, whose revision this computer saw move
 *   less than `RUN_STALE_MS` ago, shows it as running elsewhere (`drivenElsewhere`): no Start, Resume, Pause, Stop or
 *   edits there, and it never saves or sends it.
 * - Past that bound the other computer is taken as gone: the copy loads paused (as a local run does after a restart,
 *   `stalePaused`) and Resume here takes it over. If the other computer comes back still driving it, its next save is
 *   refused as stale, it reads the newer copy, sees another driver, and stops driving (`lostTo`).
 * - A run that is paused, done, failed or a draft can be taken up by whoever opens it: last writer wins by revision, as
 *   with chats. A copy this computer drives always wins over what it reads (it is sent again instead).
 * - A run its environment's coordinator drives (`ENVIRONMENT`) is never taken by the bound: only once its coordinator
 *   is gone (`.alive`), and the environment itself refuses a desktop's save while it is alive (`busy`, `RUN_PUT` in
 *   `chats_remote.rs`). No computer sends a copy it only shows (`putDecision`), nor one behind the copy there (tips).
 * RUNS OF SLICES (`slices/shared.ts`) follow the same rules in a simpler way: only a coordinator ever drives one of a remote
 * project, so a copy is held by it or by nobody, and of two copies the one with the higher `seq` counts.
 * Freshness is measured on this computer's clock (when it saw the revision change), so clocks that disagree between
 * computers do no harm; a revision seen for the first time counts from its own time (the writer's clock).
 */

/**
 * The driver a run's envelope names while a coordinator inside its environment drives it (`app/coordinator/`), a
 * value no computer has. For every computer that run is driven elsewhere (`drivenElsewhere`); whether the coordinator is
 * still there is checked alongside its revision in `runs_remote_list`.
 */
export const ENVIRONMENT = 'environment'

/** The copy says the environment's coordinator drives it. */
export const drivenByEnvironment = (meta: RunMeta | undefined): boolean => !!meta && meta.running && meta.driver === ENVIRONMENT

/** Without a new revision for this long, a run another computer drives is taken as abandoned. */
export const RUN_STALE_MS = 10 * 60_000
/** A computer driving a remote project's run sends it at least this often, even when nothing changed. */
export const RUN_BEAT_MS = 2 * 60_000

/** What the environment keeps for a run. */
export interface RunEnvelope {
  mango: 'orchestration' | 'orchestration-v2'
  v: 1 | 2
  /** The computer driving it when it was saved, or null. */
  driver: string | null
  run: Orchestration
}

/** A run read from the environment: the record as stored (not normalized yet) and who drove it. */
export interface SharedRun {
  raw: Record<string, unknown>
  driver: string | null
}

/** The envelope for `json` (the run as `JSON.stringify` wrote it), in the shared form for environment `e`. */
export function wrapRun(json: string, driver: string | null, e: EnvRemote): string {
  const format = JSON.parse(json).format
  return toShared(runEnvelope(json, driver, format), e)
}

/** Older desktops only check the discriminator. A version number by itself would let them rewrite new runs. */
export function runEnvelope(json: string, driver: string | null, format?: number): string {
  if (format !== undefined && format !== 2) throw new Error('Update Mango to edit this run.')
  return `{"mango":"${format ? 'orchestration-v2' : 'orchestration'}","v":${format ?? 1},"driver":${JSON.stringify(driver)},"run":${json}}`
}

export function supportedEnvelope(env: Record<string, unknown> | null) {
  if (!env || !env.run || typeof env.run !== 'object') return false
  const format = (env.run as Record<string, unknown>).format
  return env.mango === 'orchestration-v2' && env.v === 2 && format === 2 ||
    env.mango === 'orchestration' && (env.v === 1 || env.v === undefined) && (format === undefined || format === 2)
}

/** A run from the environment, if it is one and belongs there (never a folder on this computer). Never throws. */
export function unwrapRun(text: string, e: EnvRemote): SharedRun | null {
  try {
    const env = JSON.parse(fromShared(text, e)) as Record<string, unknown>
    if (!supportedEnvelope(env)) return null
    const raw = env.run as Record<string, unknown>
    if (typeof raw.id !== 'string' || !raw.id || !insideEnv(raw.projectPath, e)) return null
    const driver = typeof env.driver === 'string' && env.driver.trim() && env.driver.length <= 64 ? env.driver : null
    return { raw, driver }
  } catch {
    return null
  }
}

/** The same for a run of slices. `held`: a coordinator has it. */
export const wrapSlices = (json: string, held: boolean, e: EnvRemote): string => toShared(sliceEnvelope(json, held), e)

/** A run of slices from the environment, if the text is one and belongs there. Never throws. */
export function unwrapSlices(text: string, e: EnvRemote): SharedSlices | null {
  try {
    const shared = openSliceEnvelope(JSON.parse(fromShared(text, e)))
    return shared && insideEnv(shared.run.projectPath, e) ? shared : null
  } catch {
    return null
  }
}

/**
 * What becomes of a copy of a run of slices that was read from the environment, beside the one here:
 * - `take`: it replaces the one here;
 * - `keep`: the one here goes on from it and nobody else has the run: it is sent again.
 */
export const copyDecision = (local: Pick<SliceRun, 'seq' | 'events'> | null, copy: Pick<SliceRun, 'seq' | 'events'>, held: boolean): 'take' | 'keep' =>
  !held && local && local.seq > copy.seq && holdsSliceTip(local, sliceTip(copy)) ? 'keep' : 'take'

export { holdsSliceTip, sliceTip }

/** When this computer saw a run's revision last change. */
export interface Seen { rev: number; at: number }

/** The sighting after a listing said `rev` at `now`: unchanged when the revision is, else now (first time: the revision's own time). */
export function nextSeen(prev: Seen | undefined, rev: number, now: number): Seen {
  if (!prev) return { rev, at: Math.min(rev, now) }
  return prev.rev === rev ? prev : { rev, at: now }
}

/** What this computer remembers of a run's copy in the environment. */
export interface RunMeta {
  /** Who drove it when it was last read or written. */
  driver: string | null
  /** It said `running` then. */
  running: boolean
}

/**
 * Another computer drives the run, and was heard from recently enough. A run the environment's coordinator drives
 * stays driven there however long its revision rests (a worker's task can take longer than the bound, and the
 * coordinator can be busy on a long turn). Only a confirmed loss of its heartbeat and processes releases it.
 */
export function drivenElsewhere(meta: RunMeta | undefined, seen: Seen | undefined, me: string, now: number, coordinatorGone = false): boolean {
  if (!meta || !meta.running || !meta.driver || meta.driver === me) return false
  return meta.driver === ENVIRONMENT ? !coordinatorGone : !!seen && now - seen.at < RUN_STALE_MS
}

/** Normalize interrupted turns without adding a local event to the remote history. The driver
 * stays in the sync metadata so that only an explicit Resume can replace the coordinator's copy. */
export function sharedRunView(shared: SharedRun, elsewhere: boolean): Orchestration | null {
  const o = normalizeOrchestration(shared.raw)
  if (!o) return null
  if (elsewhere) return asRunningElsewhere(o, shared.raw)
  if (shared.driver === ENVIRONMENT && shared.raw.status === 'running') coordinatorGone(o)
  return o
}

/**
 * A copy its coordinator was driving when it went away (`normalized` is already paused by `normalizeOrchestration`).
 * It is interrupted, not finished: no decision it slept on wakes it (`waiting` goes, so an answer only saves), and
 * nothing resumes it but the person's Resume. A stated outcome (an incomplete run's reasons) stays as recorded.
 */
export function coordinatorGone(normalized: Orchestration): Orchestration {
  delete normalized.waiting
  normalized.noteCode = { code: 'coordinatorGone' }
  normalized.note = 'The coordinator in the environment is no longer running. Resume to start it again.'
  return normalized
}

/** How a mirrored run reads to the person, from its record alone: what the desktop's history, the phone's team screen
 * and Mission Control show. Display only, never a scheduling input (`nextJob` decides that from the same record). */
export interface SharedOutcome {
  result: RunResult
  /** Why it is incomplete or unverified, when the driver recorded it. */
  reason?: RunOutcome['reason']
  detail?: string
  /** The copy shows a run another computer (or the coordinator) drives: its live state is as of its last save. */
  remote: boolean
  /** Some saved observations were unreadable or cut short: timings and attempts are partial, never invented. */
  partial: boolean
}

export function sharedOutcome(o: Orchestration, driver: string | null = null): SharedOutcome {
  const result = runOutcome(o)
  const out: SharedOutcome = { result, remote: o.status === 'running' && !!driver, partial: !!(o.observationsPartial || o.attemptsTruncated) }
  // An interruption or stop can overlay an incomplete gate. The person still needs its reason.
  if (o.outcome && (o.outcome.kind === result || o.status === 'paused' && o.outcome.kind === 'incomplete') && result !== 'complete') {
    if (o.outcome.reason) out.reason = o.outcome.reason
    if (o.outcome.detail) out.detail = o.outcome.detail
  }
  return out
}

/** The result counts as finished work: only a verified completion, with or without accepted exceptions. */
export const finishedResult = (r: RunResult): boolean => r === 'complete' || r === 'exceptions'

/*
 * HISTORY TIPS. A revision number says which copy a computer last saw, not that the copy it holds is that one: after a
 * restart its saved copy can be older than the revision it remembers (a copy driven elsewhere used to be shown but never
 * saved here). Every run's events only grow (the newest `MAX_EVENTS` kept), so the newest event of a copy (its tip)
 * names it: a copy that does not hold the tip of the copy it would replace is behind it, and must never be written over
 * it. The coordinator keeps the tip of the last copy it saved (`<id>.tip`) and refuses to drive a copy that lacks it.
 */

/** The run's newest event as a key, or undefined when it has none (a draft). */
export function historyTip(o: Pick<Orchestration, 'events'>): string | undefined {
  const e = o.events?.at(-1)
  return e ? eventKey(e) : undefined
}

function eventKey(e: Orchestration['events'][number]): string {
  return JSON.stringify([e.at, e.kind, e.phase ?? null, e.persona ?? null, e.text ?? ''])
}

/** The copy holds the event `tip` names (no tip: nothing to hold). */
export function holdsTip(o: Pick<Orchestration, 'events'>, tip: string | null | undefined): boolean {
  if (!tip) return true
  return (o.events ?? []).some(e => eventKey(e) === tip)
}

/**
 * Whether this computer may send its copy of a run to the environment now:
 * - `send`: it drives the run, hands it to the environment's coordinator, or nobody else drives it and its copy holds
 *   the tip of the copy there as last seen;
 * - `foreign`: another computer (or the coordinator) drives the copy there; this one is only shown here (a copy loaded
 *   paused after a restart, or one whose coordinator looked gone), and writing it would end that driver's work;
 * - `behind`: the copy here lacks events the copy there has: it is older, and the copy there must be read instead.
 */
export function putDecision<R = Pick<Orchestration, 'events'>>(o: R, a: {
  driving: boolean
  handing: boolean
  meta: RunMeta | undefined
  tip: string | undefined
  me: string
}, holds = holdsTip as (o: R, tip: string | null | undefined) => boolean): 'send' | 'foreign' | 'behind' {
  if (a.driving) return 'send'
  if (!holds(o, a.tip)) return 'behind'
  if (a.handing) return 'send'
  if (a.meta?.running && a.meta.driver && a.meta.driver !== a.me) return 'foreign'
  return 'send'
}

/** Whether to fetch a run's copy from the environment: new, newer than the one last seen, or the copy here lacks its tip. */
export function needsFetch<R = Pick<Orchestration, 'events'>>(local: R | null, rev: number, known: number | undefined, tip: string | undefined,
  holds = holdsTip as (o: R, tip: string | null | undefined) => boolean): boolean {
  return !local || rev > (known ?? 0) || !holds(local, tip)
}

/** This computer drives the run, and the environment's copy says another computer took it over since. */
export const lostTo = (copy: SharedRun, me: string): boolean => copy.raw.status === 'running' && !!copy.driver && copy.driver !== me

/**
 * The run as shown while another computer drives it: `normalized` is the record after `normalizeOrchestration`, which
 * pauses anything saved as running (right for a run this computer was driving when it closed); here it is put back
 * the way the driving computer has it, with no "Mango closed" note.
 */
export function asRunningElsewhere(normalized: Orchestration, raw: Record<string, unknown>): Orchestration {
  const o: Orchestration = { ...normalized, status: 'running' }
  if (raw.waiting === true && o.format) o.waiting = true
  if (typeof raw.note !== 'string' || !raw.note.trim()) { delete o.note; delete o.noteCode }
  if (typeof raw.runningSince === 'number' && Number.isFinite(raw.runningSince)) o.runningSince = raw.runningSince
  if (typeof raw.activeMs === 'number' && Number.isFinite(raw.activeMs) && raw.activeMs >= 0) o.activeMs = raw.activeMs
  return o
}

