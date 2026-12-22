import assert from 'node:assert/strict'
import test from 'node:test'
import { mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { nextJob } from '../app/utils/orchestration.ts'
import { assignmentProvenance, assignmentValidity } from '../app/utils/runAssignments.ts'
import { projectRun } from '../app/utils/runGraph.ts'

function liveRun(count: number, files: number) {
  const o = mockRunGraph('large')
  o.status = 'running'
  o.runningSince = o.updatedAt
  delete o.archived
  delete o.outcome
  delete o.endedAt
  delete o.summary
  delete o.checkedRevision
  delete o.lastCheck
  delete o.checkHistory
  o.checks = 0
  const p = o.phases.pop()!
  while (o.phases.length < count - 1) {
    const id = 'added-' + o.phases.length
    o.phases.push({ id, title: id, goal: id, status: 'done', rounds: [] })
  }
  for (const phase of o.phases) {
    phase.changes = { base: 'a', current: 'b', patch: '',
      files: Array.from({ length: files }, (_, i) => 'src/' + phase.id + '/file-' + i + '.ts') }
  }
  o.phases.push(p)
  p.status = 'working'
  p.rounds = []
  delete p.summary
  delete p.endedAt
  p.tasks = p.tasks!.map(({ id, key, title, brief, writes, dependsOn }) =>
    ({ id, key, title, brief, writes, dependsOn, persona: '', status: 'pending' }))
  o.attempts = o.attempts?.filter(a => a.phase !== p.id && a.kind !== 'check')
  p.assignment = assignmentProvenance(o, p)
  assert.equal(nextJob(o).kind, 'work')
  return { o, p }
}

// Opt in to reporting timings. Deterministic work bounds below are the CI gate.
if (process.env.MANGO_ASSIGNMENT_BENCH) {
  for (const count of [12, 15]) for (const files of [150, 400]) {
    const { o } = liveRun(count, files)
    const input = { now: o.updatedAt, observedAt: o.updatedAt, freshness: 'local' as const }
    let previous = projectRun(o, input)
    function mean(fn: () => void) {
      for (let i = 0; i < 5; i++) fn()
      const start = performance.now()
      for (let i = 0; i < 30; i++) fn()
      return ((performance.now() - start) / 30).toFixed(3)
    }
    const job = mean(() => nextJob(o))
    const graph = mean(() => {
      input.now = input.observedAt = ++o.updatedAt
      previous = projectRun(o, input, previous)
    })
    console.log({ count, files, job, graph })
  }
}

test('eight tasks validate each historical file once per capture, including after a warm read', () => {
  for (const phases of [12, 15]) for (const files of [150, 400]) {
    const { o, p } = liveRun(phases, files)
    let reads = 0
    for (const prior of o.phases.slice(0, -1)) {
      const changes = prior.changes!
      changes.files = new Proxy(changes.files, {
        get(target, key, receiver) {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads++
          return Reflect.get(target, key, receiver)
        },
      })
    }
    for (let i = 0; i < 2; i++) {
      reads = 0
      assert.equal(assignmentValidity(o, p).valid.length, 8)
      assert.equal(reads, (phases - 1) * files)
    }
    reads = 0
    projectRun(o, { now: o.updatedAt, observedAt: null, freshness: 'local' })
    assert.equal(reads, (phases - 1) * files, 'one scheduler validation per live projection')
    o.phases[0]!.changes!.files[files - 1] = p.tasks![0]!.writes![0]!
    assert.equal(nextJob(o).kind, 'assign')
  }
})
