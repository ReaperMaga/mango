/**
 * Where a run's time went, worked out for the views that draw it: the desktop's `OrchestratorTimeline.vue` and the
 * phone's `run/RunTimeline.tsx`. Only measured intervals become bars. No words here: keys and milliseconds the views name
 * and format. Plain TypeScript, runnable in Node.
 */

import type { Orchestration, RunAttempt } from '../types/orchestration.ts'
import type { RunProjection } from './runGraph.ts'
import type { RunSteps, Step } from './runSteps.ts'

export interface TimelineBar {
  key: string
  /** The projection node it was measured at. */
  node: string
  /** The step the interval was part of; null when the graph has none for it. */
  step: Step | null
  kind: RunAttempt['kind']
  from: number
  ms: number
  /** The persona who worked. */
  who: string
}
/** One step in a list of times: every interval of it added up. */
export interface TimelineStep { step: Step; from: number; ms: number }
/** A phase on the axis, from the run's first bar. */
export interface TimelinePhase { id: string; from: number; ms: number }
export interface TimelineAmount<K extends string> { key: K; ms: number }

export type TimelineFactKey =
  | 'wallMs' | 'activeMs' | 'agentWallMs' | 'parallelMs' | 'peakAgents' | 'firstImplementationMs' | 'conflicts' | 'duplicateChecksAvoided'
export interface TimelineFact {
  key: TimelineFactKey
  value: number
  /** A duration in milliseconds, not a count. */
  time: boolean
  /** The step it is about. */
  step?: string
}

export interface RunTimeline {
  bars: TimelineBar[]
  /** The first bar's start, and how long until the last one's end. */
  range: { from: number; total: number }
  /** The members with bars, in the team's order. */
  people: string[]
  phases: TimelinePhase[]
  /** The steps that decided how long the run took. */
  critical: Set<string>
  /** What that is worked out from; null when nothing is known. */
  basis: 'durations' | 'dependencies' | null
  /** The longest of those, at most five. All steps when none is known to have decided it. */
  longest: TimelineStep[]
  waits: TimelineAmount<NonNullable<RunAttempt['wait']>>[]
  /** At most eight. */
  kinds: TimelineAmount<RunAttempt['kind']>[]
  facts: TimelineFact[]
  /** Part of the history was not recorded. */
  partial: boolean
  /** A copy that may be behind. `at`: when it was read, null when that is unknown. */
  stale: { at: number | null } | null
}

/** Step by step, in the order they began. */
export function stepTimes(bars: readonly TimelineBar[]): TimelineStep[] {
  const rows = new Map<string, TimelineStep>()
  for (const b of bars) {
    if (!b.step) continue
    const row = rows.get(b.step.id)
    if (!row) { rows.set(b.step.id, { step: b.step, from: b.from, ms: b.ms }); continue }
    row.ms += b.ms
    row.from = Math.min(row.from, b.from)
  }
  return [...rows.values()].sort((a, b) => a.from - b.from)
}

/** The time some bars cover: what ran at once counts once. */
export function coveredMs(bars: readonly TimelineBar[]): number {
  let ms = 0
  let end = -Infinity
  for (const b of [...bars].sort((x, y) => x.from - y.from)) {
    ms += Math.max(0, b.from + b.ms - Math.max(end, b.from))
    end = Math.max(end, b.from + b.ms)
  }
  return ms
}

function ranked<K extends string>(source: Readonly<Partial<Record<K, number>>>): TimelineAmount<K>[] {
  return (Object.entries(source) as [K, number][]).filter(([, ms]) => Number.isFinite(ms) && ms > 0)
    .sort((a, b) => b[1] - a[1]).map(([key, ms]) => ({ key, ms }))
}

export interface TimelineSource {
  run: Orchestration
  projection: Pick<RunProjection, 'timings' | 'live'>
  steps: RunSteps
}

/** `doer`: who does a step nobody is named for (`runStepWords`). */
export function runTimeline({ run, projection: { timings, live }, steps }: TimelineSource, doer: (step: Step) => string | null): RunTimeline {
  const bars: TimelineBar[] = []
  for (const [i, r] of timings.intervals.entries()) {
    // Work, not waiting: each interval belongs to the step it was part of.
    if (r.wait || r.kind === 'idle' || r.durationMs <= 0) continue
    const step = steps.all.get(steps.of.get(r.nodeId) ?? '') ?? null
    const who = live.nodes.get(r.nodeId)?.personaId ?? (step && doer(step))
    if (who) bars.push({ key: `${r.nodeId}:${i}`, node: r.nodeId, step, kind: r.kind, from: r.startedAt, ms: r.durationMs, who })
  }
  const from = bars.reduce((n, b) => Math.min(n, b.from), Infinity)
  const to = bars.reduce((n, b) => Math.max(n, b.from + b.ms), -Infinity)
  const range = bars.length ? { from, total: Math.max(1, to - from) } : { from: 0, total: 1 }

  const phases = run.phases.flatMap((p, i, all): TimelinePhase[] => {
    if (!p.startedAt || !bars.length) return []
    const next = p.endedAt ?? all[i + 1]?.startedAt ?? range.from + range.total
    // Only where steps were recorded: an older phase would lie on the edge, under the first one.
    const start = Math.max(0, p.startedAt - range.from)
    const ms = next - range.from - start
    return ms > 0 && start < range.total ? [{ id: p.id, from: start, ms }] : []
  })

  const path = live.criticalPath
  const critical = new Set((path?.nodeIds ?? []).flatMap(id => steps.of.get(id) ?? []))
  const counted = bars.filter(b => b.step && (!critical.size || critical.has(b.step.id)))
  const longest = stepTimes(counted).sort((a, b) => b.ms - a.ms).slice(0, 5)

  const first = (timings.firstImplementationNodeId && steps.of.get(timings.firstImplementationNodeId)) || undefined
  const time = (key: TimelineFactKey, ms: number | null, step?: string): TimelineFact[] =>
    (ms !== null && ms >= 1000 ? [{ key, value: ms, time: true, ...(step ? { step } : {}) }] : [])
  const count = (key: TimelineFactKey, n: number | null, least = 1): TimelineFact[] =>
    ((n ?? 0) >= least ? [{ key, value: n!, time: false }] : [])

  return {
    bars, range, phases, critical, longest,
    people: run.personas.filter(p => bars.some(b => b.who === p.id)).map(p => p.id),
    basis: path?.nodeIds.length ? (path.basis === 'durations' ? 'durations' : 'dependencies') : null,
    waits: ranked(timings.waits),
    kinds: ranked(timings.byKind).filter(r => r.key !== 'idle').slice(0, 8),
    facts: [
      ...time('wallMs', timings.wallMs),
      ...time('activeMs', timings.activeMs),
      ...time('agentWallMs', timings.agentWallMs),
      ...time('parallelMs', timings.parallelMs),
      ...count('peakAgents', timings.peakAgents, 2),
      ...time('firstImplementationMs', timings.firstImplementationMs, first),
      ...count('conflicts', timings.conflicts),
      ...count('duplicateChecksAvoided', timings.duplicateChecksAvoided),
    ],
    partial: timings.history === 'partial',
    stale: live.freshness === 'remote-stale' ? { at: live.observedAt || null } : null,
  }
}
