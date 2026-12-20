import type { EnvRemote } from '~/types/ipc'
import type { Orchestration } from '~/types/orchestration'
import { fromShared, insideEnv, toShared } from './envShared.ts'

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
 * Freshness is measured on this computer's clock (when it saw the revision change), so clocks that disagree between
 * computers do no harm; a revision seen for the first time counts from its own time (the writer's clock).
 */

/**
 * The driver a run's envelope names while a coordinator inside its environment drives it (`app/coordinator/`), a
 * value no computer has. For every computer that run is driven elsewhere (`drivenElsewhere`); whether the coordinator is
 * still there is told by its `.alive` file (`coordinator_alive`), and the bound below applies as well.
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

/** Another computer drives the run, and was heard from recently enough. */
export function drivenElsewhere(meta: RunMeta | undefined, seen: Seen | undefined, me: string, now: number): boolean {
  return !!meta && meta.running && !!meta.driver && meta.driver !== me && !!seen && now - seen.at < RUN_STALE_MS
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
  if (typeof raw.note !== 'string' || !raw.note.trim()) { delete o.note; delete o.noteCode }
  if (typeof raw.runningSince === 'number' && Number.isFinite(raw.runningSince)) o.runningSince = raw.runningSince
  if (typeof raw.activeMs === 'number' && Number.isFinite(raw.activeMs) && raw.activeMs >= 0) o.activeMs = raw.activeMs
  return o
}

