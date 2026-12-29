/**
 * How a run of slices is kept in its project's environment (`~/.local/share/mango/runs/<id>.json`), the same for everyone who
 * reads or writes it there: the desktop (`utils/remoteRuns.ts`), the phone and the coordinator (`coordinator/`). The
 * folders, revisions, locks and checkpoints are those of the older runs (`utils/sharedRuns.ts`, `chats_remote.rs`).
 *
 * WHO DRIVES IT. A remote project's run is only ever driven by a coordinator in its environment. From the moment it is handed
 * over until that coordinator ends, the envelope names `environment`, and nobody else writes the run or its chats: also
 * while it is `waiting`, for the coordinator stays there for the person's answer. What the person does reaches it through
 * its inbox (`ActionPayload`), Pause and Stop through its control file. When it ends it writes the run once more without a
 * driver, and from then on whoever changes the run first hands it over again.
 */

import type { SliceRun } from '../types/slices.ts'
import { LIMITS } from './contract.ts'
import { restoreRun } from './record.ts'

/** What the envelope names while a coordinator has the run (the value of `ENVIRONMENT` in `utils/sharedRuns.ts`). */
export const COORDINATOR = 'environment'

export interface SharedSlices {
  run: SliceRun
  /** A coordinator had it when it was saved. */
  held: boolean
}

/**
 * The text to save for `json`, the run as `JSON.stringify` wrote it. `chats_remote.rs` and `coordinator/shared.ts` look for
 * the driver in the first 200 characters, so the order of the keys is part of the format.
 */
export const sliceEnvelope = (json: string, held: boolean): string =>
  `{"mango":"orchestration-v3","v":3,"driver":${held ? `"${COORDINATOR}"` : 'null'},"run":${json}}`

/** Whether a parsed envelope holds a run of slices. Older builds of Mango know neither the name nor the number and leave it alone. */
export function isSliceEnvelope(value: unknown): value is { driver?: unknown; run: Record<string, unknown> } {
  const v = value as { mango?: unknown; v?: unknown; run?: { format?: unknown } | null } | null
  return !!v && typeof v === 'object' && v.mango === 'orchestration-v3' && v.v === 3 && !!v.run && typeof v.run === 'object' && v.run.format === 3
}

/** The run in a parsed envelope, checked field by field (`restoreRun`). Null: it is none, or cannot be read. Never throws. */
export function openSliceEnvelope(value: unknown): SharedSlices | null {
  if (!isSliceEnvelope(value)) return null
  const run = restoreRun(value.run)
  // Only a run at work or waiting for the person has a coordinator, whatever an envelope says.
  return run && { run, held: value.driver === COORDINATOR && (run.status === 'running' || run.status === 'waiting') }
}

/**
 * The run as it reads once its coordinator is gone without saying so (it was killed, the environment was restarted): what
 * it was working on is over, so it is paused and Resume starts a new one. One that only waited for the person still does.
 */
export const goneWhile = (status: SliceRun['status']): boolean => status === 'running'

/**
 * Names a copy: how often it was changed, and the newest thing that happened in it. A copy that does not hold the other's is
 * behind, or went on from an older one (a draft typed on offline that somebody started elsewhere meanwhile), and must never be
 * written over it. The coordinator keeps the one it saved last beside the run (`<id>.tip`).
 */
export function sliceTip(run: Pick<SliceRun, 'seq' | 'events'>): string {
  const last = run.events.at(-1)
  return [run.seq, ...(last ? [last.at, last.kind, ...(last.slice ? [last.slice] : [])] : [])].join(' ')
}
export function holdsSliceTip(run: Pick<SliceRun, 'seq' | 'events'>, tip: string | null | undefined): boolean {
  const [seq = '', at, kind, slice] = (tip ?? '').split(' ')
  if (!/^\d{1,15}$/.test(seq)) return true
  if (run.seq < Number(seq)) return false
  return !kind || run.events.some(e => e.at === Number(at) && e.kind === kind && e.slice === slice)
    // Only the newest are kept.
    || (run.events.length >= LIMITS.events && run.events[0]!.at >= Number(at))
}
