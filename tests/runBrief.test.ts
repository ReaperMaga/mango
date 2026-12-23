import test from 'node:test'
import assert from 'node:assert/strict'
import { demoOrchestration, statsOf } from '../app/utils/orchestration.ts'
import { runBrief } from '../app/utils/runBrief.ts'

test('the report uses the same progress as the run and finds the next pending phase', () => {
  const run = demoOrchestration('/app')
  const stats = statsOf(run, [])
  const brief = runBrief(run, stats)
  assert.equal(brief.percent, Math.round(stats.progress * 100))
  assert.equal(brief.next, run.phases[3])
  assert.equal(brief.latest, run.phases[1])
})

test('parallel work, pending work and completion are separate', () => {
  const run = demoOrchestration('/app')
  const phase = run.phases[2]!
  const other = run.phases[3]!
  const task = phase.tasks![0]!
  task.status = 'working'
  other.tasks = [
    { ...task, id: 'parallel', status: 'working' },
    { ...task, id: 'todo', status: 'pending' },
    { ...task, id: 'conflict', status: 'done', integration: 'conflict', endedAt: Date.now() },
  ]
  const brief = runBrief(run, statsOf(run, []))
  assert.deepEqual(brief.active.map(t => t.id), [task.id, 'parallel'])
  assert.equal(brief.next?.id, 'todo')
  assert.notEqual(brief.latest?.id, 'conflict')
  task.status = 'done'
  task.endedAt = Date.now()
  assert.equal(runBrief(run, statsOf(run, [])).latest, task)
  run.status = 'paused'
  const paused = runBrief(run, statsOf(run, []))
  assert.deepEqual(paused.active, [])
  assert.equal(paused.next, undefined)
})

test('a stale done flag never yields a false 100 percent', () => {
  const run = demoOrchestration('/app')
  run.status = 'done'
  assert.equal(runBrief(run, statsOf(run, [])).percent, null)
})
