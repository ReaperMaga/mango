/** Where a run's time went (`app/utils/runTimeline.ts`), as the desktop and the phone draw it. */
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Orchestration } from '../app/types/orchestration.ts'
import { graphScenarios, mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { runSteps, type Step } from '../app/utils/runSteps.ts'
import { coveredMs, runTimeline, stepTimes, type TimelineBar } from '../app/utils/runTimeline.ts'

const doer = (s: Step) => s.who ?? (['question', 'publish', 'close', 'checks'].includes(s.kind) ? null : 'lead')
function of(run: Orchestration, freshness: 'local' | 'remote-stale' = 'local', observedAt: number | null = null) {
  const projection = projectRun(run, { now: run.updatedAt, freshness, observedAt })
  const steps = runSteps(run, projection.graph, projection.live)
  return { projection, steps, line: runTimeline({ run, projection, steps }, doer) }
}

for (const scenario of graphScenarios) {
  test(`only measured work is drawn, inside the axis, in ${scenario}`, () => {
    const run = mockRunGraph(scenario)
    const before = JSON.stringify(run)
    const { projection, line } = of(run)
    const measured = projection.timings.intervals.filter(r => !r.wait && r.kind !== 'idle' && r.durationMs > 0)
    assert.ok(line.bars.length <= measured.length)
    for (const b of line.bars) {
      assert.ok(measured.some(r => r.startedAt === b.from && r.durationMs === b.ms && r.kind === b.kind), b.key)
      assert.ok(b.from >= line.range.from && b.from + b.ms <= line.range.from + line.range.total)
      assert.ok(line.people.includes(b.who))
    }
    assert.equal(new Set(line.bars.map(b => b.key)).size, line.bars.length)
    for (const p of line.phases) assert.ok(p.ms > 0 && p.from >= 0 && p.from < line.range.total)
    assert.deepEqual(line.people, run.personas.map(p => p.id).filter(id => line.people.includes(id)), 'in the team\'s order')
    assert.equal(JSON.stringify(run), before)
  })
}

test('the longest steps are the ones that decided the length, each once, the longest first', () => {
  const { line } = of(mockRunGraph('review-loop'))
  assert.ok(line.longest.length > 0 && line.longest.length <= 5)
  assert.equal(new Set(line.longest.map(x => x.step.id)).size, line.longest.length)
  for (const [i, x] of line.longest.entries()) {
    if (line.critical.size) assert.ok(line.critical.has(x.step.id))
    if (i) assert.ok(line.longest[i - 1]!.ms >= x.ms)
    assert.equal(x.ms, line.bars.filter(b => b.step?.id === x.step.id).reduce((n, b) => n + b.ms, 0))
  }
  assert.equal(line.basis !== null, line.critical.size > 0)
})

test('a run without measurements has no bars, no phases and an axis that divides by nothing', () => {
  const run = mockRunGraph('parallel')
  run.attempts = []
  run.attemptSequence = 0
  run.decisions = []
  const { line } = of(run)
  assert.deepEqual([line.bars, line.phases, line.people, line.longest, line.kinds], [[], [], [], [], []])
  assert.deepEqual(line.range, { from: 0, total: 1 })
  assert.equal(line.partial, false)
})

test('a partial history says so and gives no totals of what is missing', () => {
  const run = mockRunGraph('parallel')
  run.attemptsTruncated = true
  const { line } = of(run)
  assert.equal(line.partial, true)
  assert.deepEqual(line.kinds, [])
  assert.ok(!line.facts.some(f => ['agentWallMs', 'parallelMs', 'peakAgents', 'firstImplementationMs'].includes(f.key)))
})

test('a copy that may be behind says from when it is', () => {
  const run = mockRunGraph('parallel')
  assert.equal(of(run).line.stale, null)
  assert.deepEqual(of(run, 'remote-stale', run.updatedAt).line.stale, { at: run.updatedAt })
  assert.deepEqual(of(run, 'remote-stale', null).line.stale, { at: null })
})

test('numbers leave out what is nothing, and waits and kinds come longest first', () => {
  const { projection, steps } = of(mockRunGraph('parallel'))
  const run = mockRunGraph('parallel')
  const first = [...steps.of.keys()].find(id => steps.all.has(steps.of.get(id)!))!
  const timings = { ...projection.timings, wallMs: 90_000, activeMs: 999, agentWallMs: null, parallelMs: 0, peakAgents: 1, conflicts: 0,
    duplicateChecksAvoided: 2, firstImplementationMs: 5000, firstImplementationNodeId: first,
    waits: { ci: 10, decision: 30, resource: 0 }, byKind: { idle: 99, work: 5, review: 50 } }
  const line = runTimeline({ run, steps, projection: { live: projection.live, timings } }, doer)
  assert.deepEqual(line.facts, [
    { key: 'wallMs', value: 90_000, time: true },
    { key: 'firstImplementationMs', value: 5000, time: true, step: steps.of.get(first) },
    { key: 'duplicateChecksAvoided', value: 2, time: false },
  ])
  assert.deepEqual(line.waits.map(w => w.key), ['decision', 'ci'])
  assert.deepEqual(line.kinds.map(k => k.key), ['review', 'work'])
})

test('tries of a step are one entry, and time that ran at once counts once', () => {
  const step = (id: string) => ({ id }) as Step
  const bar = (id: string, from: number, ms: number): TimelineBar => ({ key: `${id}${from}`, node: id, step: step(id), kind: 'work', from, ms, who: 'a' })
  const bars = [bar('b', 20, 10), bar('a', 0, 10), bar('b', 5, 10), { ...bar('x', 100, 5), step: null }]
  assert.deepEqual(stepTimes(bars).map(x => [x.step.id, x.from, x.ms]), [['a', 0, 10], ['b', 5, 20]])
  assert.equal(coveredMs(bars), 15 + 10 + 5)
  assert.equal(coveredMs([bar('a', 0, 100), bar('b', 10, 10)]), 100)
  assert.equal(coveredMs([]), 0)
})
