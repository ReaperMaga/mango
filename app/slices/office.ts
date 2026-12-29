/**
 * A run of slices as an office: who sits at which desk, and who hands something over. Plain data for the desktop's Office,
 * made from the record and from where everybody sat a moment ago, so that nobody changes desks while they work.
 */

import type { SliceRun } from '../types/slices.ts'
import { inWork } from './record.ts'
import { rowOf, type Dot, type SliceRow } from './view.ts'

/** The planner's desk, also for the look at the whole. */
export const PLANNER = 'planner'

export interface Desk {
  /** `planner`, `builder-1`, `reviewer-1`: a builder and the reviewer beside it have the same number. */
  id: string
  role: 'lead' | 'worker' | 'reviewer'
  dot: Dot
  /** What it is at. Missing: nothing. */
  row?: SliceRow
  /** The planner's work. */
  does?: 'plan' | 'last'
}

/** Which slice each builder's desk has: the ones there keep theirs, new ones take the first free one. */
export function seatsOf(run: SliceRun, before: readonly (string | null)[] = []): (string | null)[] {
  const working = run.slices.filter(s => inWork(s) || (s.state === 'waiting' && s.now)).map(s => s.id)
  const seats = Array.from({ length: Math.max(run.settings.atOnce, working.length) }, (_, i) => (working.includes(before[i] ?? '') ? before[i]! : null))
  for (const id of working) if (!seats.includes(id)) seats[seats.indexOf(null)] = id
  return seats
}

export function desksOf(run: SliceRun, seats: readonly (string | null)[], asking: readonly string[] = []): Desk[] {
  const rows = seats.map(id => { const s = run.slices.find(x => x.id === id); return s && rowOf(run, s, asking) })
  const reviewing = (row: SliceRow | undefined) => !!row && run.slices.find(s => s.id === row.id)?.state === 'reviewing'
  const planning = run.status === 'running' && (run.now?.doing === 'plan' || run.now?.doing === 'last') ? run.now.doing : undefined
  return [
    { id: PLANNER, role: 'lead', dot: planning ? asking.includes(planning) ? 'waiting' : 'running' : 'idle', ...(planning ? { does: planning } : {}) },
    // While its change is read, its builder waits.
    ...rows.map((row, i): Desk => ({ id: `builder-${i + 1}`, role: 'worker', dot: row && !reviewing(row) ? row.dot : 'idle', ...(row ? { row } : {}) })),
    ...rows.map((row, i): Desk => ({ id: `reviewer-${i + 1}`, role: 'reviewer', ...(row && reviewing(row) ? { row, dot: row.dot } : { dot: 'idle' as const }) })),
  ]
}

/** A change that went to its reviewer, or came back from there, since `before`. */
export function handoffOf(before: readonly Desk[], after: readonly Desk[]): { from: string; to: string } | null {
  for (const desk of after) {
    if (desk.role !== 'reviewer') continue
    const builder = desk.id.replace('reviewer', 'builder')
    const [was, is] = [before.find(d => d.id === desk.id), desk]
    // Only while the slice stays at this pair of desks: one that landed, or is new here, was not handed over.
    if (!was || !!was.row === !!is.row || before.find(d => d.id === builder)?.row?.id !== after.find(d => d.id === builder)?.row?.id) continue
    return is.row ? { from: builder, to: desk.id } : { from: desk.id, to: builder }
  }
  return null
}
