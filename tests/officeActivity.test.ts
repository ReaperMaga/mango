import test from 'node:test'
import assert from 'node:assert/strict'
import { officeHandoff, officeActivity, lastOfficeSteps } from '../app/utils/officeActivity.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { runSteps } from '../app/utils/runSteps.ts'

test('a newly running review receives the completed fix once, across desks only', () => {
  const run = mockRunGraph('review-loop')
  const { graph, live } = projectRun(run, { now: run.updatedAt, freshness: 'local', observedAt: null })
  const steps = runSteps(run, graph, live)
  const review = [...steps.all.values()].find(s => s.kind === 'again' && s.state === 'run')!
  assert.deepEqual(officeHandoff(steps, new Set(), s => s.who), { from: 'lead', to: 'quality' })
  assert.equal(officeHandoff(steps, new Set([review.id]), s => s.who), null)
  assert.equal(officeHandoff(steps, new Set(), () => 'lead'), null)
  assert.equal(officeHandoff(steps, new Set(), () => null), null)
  review.state = 'wait'
  assert.equal(officeHandoff(steps, new Set(), s => s.who), null)
})

test('office activity follows log order, filters by persona and omits free-form text', () => {
  const events = [
    { at: 1, kind: 'assigned', persona: 'lead' },
    { at: 2, kind: 'task-done', persona: 'worker', text: 'private report' },
    { at: 2, kind: 'paused' },
  ] as const
  assert.deepEqual(officeActivity(events, null, 2).map(e => e.kind), ['paused', 'task-done'])
  const mine = officeActivity(events, 'worker')
  assert.equal(mine.length, 1)
  assert.equal(mine[0]!.kind, 'task-done')
  assert.ok(!('text' in mine[0]!))
  assert.deepEqual(officeActivity(events, 'reviewer'), [])
  assert.equal(events[0].kind, 'assigned')
})

test('the most recent step of a completed run is independent of map insertion order', () => {
  const run = mockRunGraph('historical')
  const { graph, live } = projectRun(run, { now: run.updatedAt, freshness: 'local', observedAt: null })
  const steps = runSteps(run, graph, live)
  const latest = () => lastOfficeSteps(steps, s => s.who).get('lead')
  assert.equal(latest()?.kind, 'goal')
  for (const step of steps.all.values()) step.endedAt = step.startedAt = null
  assert.equal(latest()?.kind, 'goal')
})

test('a paused, unstarted goal check does not displace the lead’s last work', () => {
  const run = mockRunGraph('historical')
  const { graph, live } = projectRun(run, { now: run.updatedAt, freshness: 'local', observedAt: null })
  const steps = runSteps(run, graph, live)
  for (const step of steps.all.values()) step.endedAt = step.startedAt = null
  steps.end!.state = 'rest'
  assert.equal(lastOfficeSteps(steps, s => s.who).get('lead')?.kind, 'fix')
})
