import type { Orchestration, RunAttempt } from '../types/orchestration.ts'
import { graphNodeId, type GraphMeasurements, type GraphNodeKind, type RunGraph } from '../types/runGraph.ts'

export interface TimingInterval {
  readonly nodeId: string
  readonly kind: RunAttempt['kind']
  readonly wait: NonNullable<RunAttempt['wait']> | null
  readonly startedAt: number
  readonly durationMs: number
}

export interface RunTimings extends GraphMeasurements {
  /** Coverage of the observed attempts, independent of the run's active clock. */
  readonly history: 'unknown' | 'partial' | 'complete'
  readonly agentWallMs: number | null
  readonly parallelMs: number | null
  readonly peakAgents: number | null
  /** Wall delay until the first observed implementation job, including any pauses. */
  readonly firstImplementationMs: number | null
  readonly firstImplementationNodeId: string | null
  readonly intervals: readonly TimingInterval[]
  /** Union within each category. Different categories may overlap. */
  readonly byKind: Readonly<Partial<Record<RunAttempt['kind'], number>>>
  readonly waits: Readonly<Partial<Record<NonNullable<RunAttempt['wait']>, number>>>
}

const agentKinds = new Set<RunAttempt['kind']>([
  'plan', 'steer', 'assign', 'work', 'build', 'review', 'fix', 'check', 'wrap', 'earlyReview', 'repair',
])

export function agentTurn(a: RunAttempt) {
  return agentKinds.has(a.kind) || a.kind === 'decision' && !!a.persona && !a.wait
}

export function decisionNodeId(d: NonNullable<Orchestration['decisions']>[number]) {
  return d.kind === 'plan' ? graphNodeId('approval', null, null, JSON.stringify([d.revision, null, null]))
    : graphNodeId('decision', d.phase ?? null, d.id, null)
}

export function attemptNodeId(a: RunAttempt) {
  const kind: GraphNodeKind = a.kind === 'work' ? 'task' : a.kind === 'check' ? 'completion' :
    a.kind === 'wrap' ? 'summary' : a.kind === 'review' && a.round ? 'recheck' :
    a.kind === 'idle' ? a.task ? 'task' : 'phase' : a.kind
  const entity = a.task ?? (['review', 'earlyReview', 'recheck'].includes(kind) ? a.persona : undefined)
  return graphNodeId(kind, a.phase ?? null, entity ?? null, a.id)
}

function time(t: number | undefined): t is number {
  return t !== undefined && Number.isSafeInteger(t) && t >= 0
}

// Format 2 predates attempt recording. A new sequence starting at zero on
// resume says nothing about work already represented in the saved run.
const eventTurns = new Map<string, RunAttempt['kind']>([
  ['planned', 'plan'], ['task-done', 'work'], ['built', 'build'], ['reviewed', 'review'],
  ['fixed', 'fix'], ['checked', 'check'], ['steered', 'steer'],
])

function missingTurns(o: Orchestration, attempts: RunAttempt[]) {
  const starts = new Map<RunAttempt['kind'], number[]>()
  const built = new Set<string>()
  const worked = new Set<string>()
  for (const a of attempts) {
    if (!agentTurn(a)) continue
    if (!starts.has(a.kind)) starts.set(a.kind, [])
    starts.get(a.kind)!.push(a.startedAt)
    if (a.kind === 'build' && a.phase) built.add(a.phase)
    if (a.kind === 'work' && a.task) worked.add(a.task)
  }
  if (o.planned && !starts.has('plan') || o.checks > (starts.get('check')?.length ?? 0)) return true
  for (const p of o.phases) {
    if (!p.skipped && (p.summary !== undefined || p.status === 'done') && !built.has(p.id)) return true
    if (p.tasks?.some(t => t.status === 'done' && !worked.has(t.id))) return true
  }
  // The event log is capped. Every retained result needs at least one
  // distinct matching turn started by that time, even across a restart.
  const counts = new Map<RunAttempt['kind'], number>()
  for (const e of o.events) {
    const kind = eventTurns.get(e.kind)
    if (!kind) continue
    const index = counts.get(kind) ?? 0
    const start = starts.get(kind)?.[index]
    if (start === undefined || start > e.at) return true
    counts.set(kind, index + 1)
  }
  return false
}

// Half-open intervals. At a handoff, the closing job leaves before the next starts.
function coverage(rows: TimingInterval[]) {
  const points = rows.flatMap(r => r.durationMs ? [
    { at: r.startedAt, delta: 1 }, { at: r.startedAt + r.durationMs, delta: -1 },
  ] : []).sort((a, b) => a.at - b.at || a.delta - b.delta)
  let wall = 0, parallel = 0, peak = 0, count = 0, previous = 0
  for (const { at, delta } of points) {
    if (count) wall += at - previous
    if (count > 1) parallel += at - previous
    count += delta
    peak = Math.max(peak, count)
    previous = at
  }
  return { wall, parallel, peak }
}

function durations<K extends string>(rows: TimingInterval[], key: (r: TimingInterval) => K | null) {
  const groups = new Map<K, TimingInterval[]>()
  for (const row of rows) {
    const k = key(row)
    if (!k) continue
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(row)
  }
  const result: Partial<Record<K, number>> = {}
  for (const [k, group] of groups) result[k] = coverage(group).wall
  return result
}

/** Pure display data. Pass the last confirmed clock instead of ticking a stale mirror.
 * If available, use the projection's exact IDs (including grouped historical attempts). */
export function runTimings(o: Orchestration, now: number, graph?: RunGraph, attemptNodes?: ReadonlyMap<string, string>): RunTimings {
  const startedAt = time(o.startedAt) ? o.startedAt : null
  const endedAt = time(o.endedAt) ? o.endedAt : null
  const running = o.status === 'running'
  const stop = o.events.findLast(e => ['paused', 'stopped', 'failed', 'resumed', 'started'].includes(e.kind))
  const stoppedAt = stop && ['paused', 'stopped', 'failed'].includes(stop.kind) ? stop.at : undefined
  const end = endedAt ?? (running || o.waiting ? now : o.status === 'done' ? undefined : stoppedAt)
  const wallMs = startedAt !== null && time(end) && end >= startedAt ? end - startedAt : null
  const since = o.runningSince
  const current = !running || o.waiting ? 0 : time(since) && time(now) && now >= since ? now - since : null
  const active = time(o.activeMs) && current !== null ? o.activeMs + current : null
  const activeMs = startedAt !== null && active !== null && (wallMs === null || active <= wallMs) &&
    (active > 0 || running || wallMs === 0) ? active : null

  const ids = new Map(graph?.runId === o.id ? attemptNodes : undefined)
  if (graph?.runId === o.id) for (const n of graph.nodes) if (n.attempt) ids.set(n.attempt.id, n.id)
  const stages = new Map(o.phases.map(p => [p.id, p.stage]))
  const intervals: TimingInterval[] = [], agents: TimingInterval[] = []
  const attempts = o.attempts ?? []
  let partial = !!(o.attemptsTruncated || o.observationsPartial || (o.attemptSequence ?? attempts.length) !== attempts.length ||
    attempts.length && missingTurns(o, attempts))
  let first: TimingInterval | undefined
  let turns = 0, tokens = 0, cost = 0, hasTokens = true, hasCost = true
  for (const a of attempts) {
    const agent = agentTurn(a)
    if (agent) {
      turns++
      if (time(a.tokensIn) && time(a.tokensOut)) tokens += a.tokensIn + a.tokensOut
      else hasTokens = false
      if (a.costUsd !== undefined && Number.isFinite(a.costUsd) && a.costUsd >= 0) cost += a.costUsd
      else hasCost = false
    }
    const until = a.status === 'running' ? running ? now : undefined : a.endedAt
    if (!time(a.startedAt) || !time(until) || until < a.startedAt ||
      startedAt !== null && a.startedAt < startedAt || endedAt !== null && until > endedAt && a.kind !== 'publication') {
      partial = true
      continue
    }
    const row = { nodeId: ids.get(a.id) ?? attemptNodeId(a), kind: a.kind, wait: a.wait ?? null,
      startedAt: a.startedAt, durationMs: until - a.startedAt }
    intervals.push(row)
    if (!agent) continue
    agents.push(row)
    const stage = a.phase && stages.get(a.phase)
    if (!o.workflow?.readOnly && (a.kind === 'work' || a.kind === 'build') &&
      (!stage || ['implement', 'fix', 'refactor', 'refine'].includes(stage)) &&
      (!first || row.startedAt < first.startedAt)) first = row
  }

  // Question-to-answer latency includes paused time. Cancelled questions have no reliable end.
  const answered = new Set(attempts.filter(a => a.kind === 'decision' && a.wait === 'decision').map(a => a.dispatch))
  const asked: TimingInterval[] = []
  for (const d of o.decisions ?? []) {
    const until = d.status === 'answered' ? d.answeredAt :
      d.status === 'pending' && (running || o.waiting) ? now : undefined
    if (!time(d.at) || !time(until) || until < d.at) continue
    const row = { nodeId: decisionNodeId(d), kind: 'decision' as const, wait: 'decision' as const, startedAt: d.at, durationMs: until - d.at }
    asked.push(row)
    if (!answered.has(d.id)) intervals.push(row)
  }

  const busy = !partial && agents.length ? coverage(agents) : null
  return {
    startedAt, endedAt, wallMs, activeMs, intervals,
    history: partial ? 'partial' : attempts.length ? 'complete' : 'unknown',
    agentMs: busy ? agents.reduce((sum, a) => sum + a.durationMs, 0) : null,
    agentWallMs: busy?.wall ?? null, parallelMs: busy?.parallel ?? null, peakAgents: busy?.peak ?? null,
    firstImplementationMs: first && startedAt !== null && !partial ? first.startedAt - startedAt : null,
    firstImplementationNodeId: partial ? null : first?.nodeId ?? null,
    // Evicted or unrecorded attempts would understate a total. Only the retained
    // decision records still give their own question-to-answer waits.
    byKind: partial ? {} : durations(intervals, r => r.kind),
    waits: durations(partial ? asked : intervals, r => r.wait),
    turns: busy ? turns : null, tokens: busy && hasTokens && time(tokens) ? tokens : null,
    costUsd: busy && hasCost && Number.isFinite(cost) ? cost : null,
    conflicts: null, duplicateChecksAvoided: null,
  }
}
