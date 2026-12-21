import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newOrchestration, startRun } from '../app/utils/orchestration.ts'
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
  assert.equal(partial.agentMs, 30)
  o.status = 'done'
  o.endedAt = 160
  o.activeMs = 50
  assert.equal(runTimings(o, 900).wallMs, 60)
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
