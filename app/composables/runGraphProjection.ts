import { computed, toRaw, type Ref } from 'vue'
import type { Orchestration } from '../types/orchestration.ts'
import type { GraphNodeState } from '../types/runGraph.ts'
import { projectRun, type RunLiveInput, type RunProjection } from '../utils/runGraph.ts'
import { criticalPath } from '../utils/runGraphTraversal.ts'
import { runTimings } from '../utils/runTimings.ts'
import { legacyBindings, runRevision } from './runSignals.ts'

type Source = Pick<RunLiveInput, 'freshness' | 'observedAt'>
type Activity = Pick<RunLiveInput, 'running' | 'permissions'>

function equalFields(a: object | null, b: object | null) {
  if (a === b) return true
  if (!a || !b) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(k => Reflect.get(a, k) === Reflect.get(b, k))
}

// Keep memoized cards across saves. Labels, measurements and reasons must all agree.
function sameState(a: GraphNodeState, b: GraphNodeState) {
  return a.status === b.status && a.personaId === b.personaId && a.model === b.model &&
    a.operation === b.operation && a.replaced === b.replaced &&
    equalFields(a.reason, b.reason) && equalFields(a.measurements, b.measurements)
}

function reuseStates(next: RunProjection, prior?: RunProjection): RunProjection {
  if (next.graph !== prior?.graph) return next
  const nodes = new Map(next.live.nodes)
  for (const [id, state] of nodes) {
    const old = prior.live.nodes.get(id)
    if (old && sameState(state, old)) nodes.set(id, old)
  }
  return { ...next, live: { ...next.live, nodes } }
}

// A tick advances only known open intervals. An interrupted attempt without an end has no clock.
function advance(run: Orchestration, base: RunProjection, now: number): RunProjection {
  const { graph, live } = base
  const timings = runTimings(run, now, graph, live.attemptNodes)
  const nodes = new Map(live.nodes)
  let changed = false
  for (const [id, state] of nodes) {
    const m = state.measurements
    if (!m || m.endedAt !== null || m.startedAt === null || m.wallMs === null || now < m.startedAt) continue
    nodes.set(id, { ...state, measurements: { ...m, wallMs: now - m.startedAt } })
    changed = true
  }
  const timed = { ...live, nodes: changed ? nodes : live.nodes, measurements: timings }
  if (changed && live.criticalPath?.basis === 'durations') timed.criticalPath = criticalPath(graph, timed)
  return { graph, live: timed, timings }
}

/**
 * The driver closes an attempt in place (`runObservations`) and saves only after collecting its worktree, which can
 * take seconds over SSH. Depend on the status and end of the rows still open, through the reactive record, so the
 * graph shows the settlement at once without another save. Closed rows and token counts are not tracked.
 */
function settlements(run: Orchestration) {
  const rows = toRaw(run).attempts
  if (!rows?.length) return
  const live = run.attempts
  if (!live) return
  for (let i = 0; i < rows.length; i++) {
    if (rows[i]!.status !== 'running') continue
    const row = live[i]
    if (!row) continue
    void row.status
    void row.endedAt
  }
}

/** Track record replacement, local save signals (including same-ms saves) and confirmed activity.
 * Read the record itself without thousands of Vue dependencies. Remote freshness may expire on a
 * tick, but a poll at the same freshness doesn't require walking the graph again. */
export function useRunGraphProjection(read: () => Orchestration, clock: Ref<number>,
  source: () => Source, activity: () => Activity, now = Date.now) {
  const origin = computed(source)
  const freshness = computed(() => origin.value.freshness)
  const frozenAt = computed(() => freshness.value === 'remote-stale' ? origin.value.observedAt : null)
  const snapshot = computed<{ projection: RunProjection; at: number }>(previous => {
    const run = read()
    runRevision(run)
    void run.updatedAt
    void run.status
    void run.waiting
    settlements(run)
    const at = now()
    const prior = previous?.projection
    const projection = projectRun(toRaw(run), {
      ...activity(), dispatched: legacyBindings(run), now: run.archived ? null : at, freshness: freshness.value, observedAt: frozenAt.value,
    }, prior)
    return { at, projection: reuseStates(projection, prior) }
  })
  return computed(() => {
    const { projection, at } = snapshot.value
    const run = read()
    const ticking = !run.archived && (run.status === 'running' || run.waiting) &&
      (freshness.value === 'local' || freshness.value === 'remote-current')
    const view = ticking && clock.value > at ? advance(toRaw(run), projection, clock.value) : projection
    const { observedAt } = origin.value
    return observedAt === view.live.observedAt ? view : { ...view, live: { ...view.live, observedAt } }
  })
}
