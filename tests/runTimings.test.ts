import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyPlan, newOrchestration, normalizeOrchestration, pause, resume, startRun } from '../app/utils/orchestration.ts'
import { recordAttempt } from '../app/utils/runFacts.ts'
import { MAX_ATTEMPTS } from '../app/utils/runRecord.ts'
import type { RunAttempt } from '../app/types/orchestration.ts'
import { runTimings } from '../app/utils/runTimings.ts'

function run(...attempts: RunAttempt[]) {
  const o = newOrchestration('/shop', { agent: 'claude', model: 'default', effort: null, mode: 'ask' })
  startRun(o, 100)
  o.attempts = attempts
  return o
}

function row(id: string, kind: RunAttempt['kind'], startedAt: number, endedAt: number): RunAttempt {
  return { id, kind, startedAt, endedAt, status: 'finished', persona: id, tokensIn: 4, tokensOut: 1, costUsd: 0 }
}

test('wall, active, summed agent, occupied and overlapping time stay distinct', () => {
  const o = run(row('a0', 'plan', 100, 120), row('a1', 'work', 150, 200),
    row('a2', 'work', 160, 210), row('a3', 'integration', 210, 230),
    row('a4', 'review', 230, 270), row('a5', 'review', 230, 250),
    row('a6', 'fix', 270, 280), row('a7', 'check', 280, 290))
  o.activeMs = 20
  o.runningSince = 150
  const before = structuredClone(o)
  const t = runTimings(o, 300)
  assert.deepEqual(o, before)
  assert.deepEqual([t.wallMs, t.activeMs, t.agentMs, t.agentWallMs, t.parallelMs, t.peakAgents],
    [200, 170, 200, 140, 60, 2])
  assert.deepEqual(t.byKind, { plan: 20, work: 60, integration: 20, review: 40, fix: 10, check: 10 })
  assert.equal(t.firstImplementationMs, 50)
  assert.equal(t.firstImplementationNodeId, t.intervals[1]!.nodeId)
  assert.deepEqual([t.turns, t.tokens, t.costUsd], [7, 35, 0])
  assert.deepEqual([t.conflicts, t.duplicateChecksAvoided], [null, null])
})

test('observed waits merge overlaps without counting agent time or disclosing questions', () => {
  const o = run({ ...row('a0', 'idle', 150, 170), wait: 'decision' },
    { ...row('a1', 'ci', 170, 185), wait: 'ci' }, { ...row('a2', 'idle', 180, 190), wait: 'reservation' })
  o.decisions = [{ at: 140, id: 'q', revision: 1, kind: 'question', status: 'answered', question: 'private', answeredAt: 160 }]
  const t = runTimings(o, 200)
  assert.deepEqual(t.waits, { decision: 30, ci: 15, reservation: 10 })
  assert.equal(t.agentMs, null)
  assert.equal(t.turns, null)
  assert.ok(!JSON.stringify(t).includes('private'))
})

test('live clocks, projection ids and interrupted attempts never infer a finish', () => {
  const o = run({ id: 'a0', kind: 'build', startedAt: 110, status: 'running', persona: 'lead' })
  const live = runTimings(o, 130, { runId: o.id, edges: [], nodes: [
    { id: 'actual', kind: 'build', title: null, phaseId: null, attempt: { id: 'a0', round: null, revision: null, tryNumber: 1 } },
  ] })
  assert.equal(live.firstImplementationNodeId, 'actual')
  assert.deepEqual([live.agentMs, live.tokens, live.costUsd], [20, null, null])
  o.status = 'paused'
  assert.equal(runTimings(o, 200).agentMs, null)
  o.attempts![0]!.status = 'interrupted'
  assert.equal(runTimings(o, 300).history, 'partial')
  assert.equal(runTimings(o, 300).agentMs, null)
})

test('skew, missing history and retention gaps are not reported as zero or full coverage', () => {
  const o = run()
  delete o.attempts
  const legacy = runTimings(o, 90)
  assert.deepEqual([legacy.wallMs, legacy.activeMs, legacy.agentMs, legacy.turns, legacy.history],
    [null, null, null, null, 'unknown'])
  o.attempts = [row('a1', 'build', 120, 150)]
  o.attemptsTruncated = true
  const partial = runTimings(o, 180)
  assert.equal(partial.history, 'partial')
  assert.equal(partial.firstImplementationMs, null)
  assert.equal(partial.agentMs, null)
  assert.equal(partial.intervals[0]?.durationMs, 30)
  o.status = 'done'
  o.endedAt = 160
  o.activeMs = 50
  assert.equal(runTimings(o, 900).wallMs, 60)
})

function assertPartial(t: ReturnType<typeof runTimings>) {
  assert.equal(t.history, 'partial')
  for (const key of ['turns', 'agentMs', 'agentWallMs', 'parallelMs', 'peakAgents', 'tokens', 'costUsd',
    'firstImplementationMs', 'firstImplementationNodeId'] as const) assert.equal(t[key], null, key)
}

test('2,000 observed turns retain bounded intervals without claiming totals after eviction', () => {
  const o = run()
  for (let i = 0; i < 2000; i++) {
    const start = 100 + 1000 * i
    assert.ok(recordAttempt(o, { ...row('a' + i, 'work', start, start + 900), costUsd: 1 }))
  }
  assert.equal(o.attemptsTruncated, true)
  const t = runTimings(o, 2000100)
  assertPartial(t)
  assert.deepEqual([t.activeMs, t.wallMs], [2000000, 2000000])
  assert.equal(t.intervals.length, MAX_ATTEMPTS)
  assert.ok(t.intervals.every(i => i.durationMs === 900))
})

test('per-stage and wait totals stay unknown after truncation; retained decisions keep their own waits (f-mxx1ayut41aw)', () => {
  const o = run()
  o.decisions = [{ id: 'q', kind: 'closure', revision: 0, phase: 'p', question: 'Accept?', at: 150, status: 'answered', action: 'approve', answer: '', answeredAt: 450 }]
  // Its observed wait is the oldest row, so eviction drops it first.
  assert.ok(recordAttempt(o, { kind: 'decision', dispatch: 'q', phase: 'p', wait: 'decision', startedAt: 150, endedAt: 450, status: 'finished' }))
  for (let i = 0; i < 2000; i++) {
    const start = 1000 + 1000 * i
    const { id: _build, ...build } = row('b', 'build', start, start + 900)
    assert.ok(recordAttempt(o, build))
    // Evicted waits would understate the total the same way.
    const { id: _idle, persona: _p, tokensIn: _i, tokensOut: _o, costUsd: _c, ...idle } = row('w', 'idle', start, start + 50)
    if (i % 100 === 0) recordAttempt(o, { ...idle, phase: 'p', wait: 'capacity' })
  }
  const t = runTimings(o, 2_001_000)
  assert.equal(t.history, 'partial')
  assert.equal(t.byKind.build, undefined, 'a sum of the retained builds is not the run total')
  assert.deepEqual(Object.keys(t.byKind), [])
  assert.ok(o.attempts!.some(a => a.wait === 'capacity'), 'some waits are retained')
  assert.equal(t.waits.capacity, undefined)
  assert.deepEqual(t.waits, { decision: 300 })
  // Complete history still reports every category.
  const whole = run(row('x', 'build', 200, 1100), { ...row('y', 'idle', 300, 400), wait: 'capacity' })
  const full = runTimings(whole, 2000)
  assert.equal(full.history, 'complete')
  assert.equal(full.byKind.build, 900)
  assert.equal(full.waits.capacity, 100)
})

test('format-2 resumption preserves gaps evidenced by earlier events or saved worker output', () => {
  for (const events of [true, false]) {
    const old = run()
    delete old.attempts
    applyPlan(old, { phases: ['First', 'Second'].map(title => ({ title, goal: title })) }, 110)
    const p = old.phases[0]!
    p.status = 'done'
    if (events) old.events.push({ kind: 'built', at: 120, phase: 0 })
    else {
      old.events = []
      p.tasks = [{ id: 'one', title: 'work', brief: 'work', persona: old.personas[0]!.id, status: 'done', report: 'done' }]
    }
    pause(old, 'pause', 130)
    const o = normalizeOrchestration(JSON.parse(JSON.stringify(old)))!
    assert.equal(o.format, 2)
    resume(o, 150)
    if (!events) {
      assert.equal(o.phases[0]?.tasks?.[0]?.report, 'done')
      assert.ok(recordAttempt(o, { ...row('a0', 'build', 160, 170), phase: o.phases[1]!.id }))
    }
    for (const kind of ['check', 'wrap'] as const)
      assert.ok(recordAttempt(o, row('a' + (o.attemptSequence ?? 0), kind, 180, 190)))
    pause(o, 'pause', 200)
    const restored = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
    assertPartial(runTimings(restored, 220))
  }
})

test('explicit observation loss survives restore and invalid intervals invalidate totals', () => {
  const o = run(row('a0', 'plan', 120, 130))
  o.observationsPartial = true
  pause(o, 'pause', 140)
  assertPartial(runTimings(normalizeOrchestration(JSON.parse(JSON.stringify(o)))!, 200))
  const skew = run(row('a0', 'plan', 100, 120), row('a1', 'build', 150, 140))
  assertPartial(runTimings(skew, 180))
  assert.equal(runTimings(skew, 180).intervals.length, 1)
})

test('a later build cannot account for earlier work even with an observed plan', () => {
  const o = run(row('a0', 'plan', 100, 110), row('a1', 'build', 150, 160))
  applyPlan(o, { phases: [{ title: 'First', goal: 'First' }] }, 110)
  assert.equal(runTimings(o, 180).history, 'complete')
  o.events.push({ kind: 'built', at: 120, phase: 0 })
  assertPartial(runTimings(o, 180))
  o.events.pop()
  o.phases[0]!.tasks = [{ id: 'one', title: 'work', brief: 'work', persona: o.personas[0]!.id, status: 'done', report: 'done' }]
  assertPartial(runTimings(o, 180))
})

test('500 concurrent and adjacent observations retain attribution through clock and usage updates', () => {
  const o = run(...Array.from({ length: 500 }, (_, i) =>
    row('a' + i, 'work', 100 + Math.floor(i / 5), 101 + Math.floor(i / 5))))
  const before = runTimings(o, 200)
  o.attempts![0]!.tokensIn = 10
  const after = runTimings(o, 300)
  assert.deepEqual(after.intervals, before.intervals)
  assert.equal(new Set(after.intervals.map(i => i.nodeId)).size, 500)
  assert.deepEqual([after.agentMs, after.agentWallMs, after.parallelMs, after.peakAgents], [500, 100, 100, 5])
  assert.equal(after.tokens, 2506)
})

test('paused clocks stop while a pending approval can keep waiting', () => {
  const o = run()
  o.status = 'paused'
  delete o.runningSince
  o.activeMs = 20
  o.events.push({ kind: 'paused', at: 120 })
  assert.equal(runTimings(o, 180).wallMs, 20)
  o.decisions = [{ at: 115, id: 'd', kind: 'plan', revision: 1, question: 'Approve?', status: 'pending' }]
  o.waiting = true
  const t = runTimings(o, 180)
  assert.deepEqual([t.activeMs, t.wallMs, t.waits.decision], [20, 80, 65])
})
