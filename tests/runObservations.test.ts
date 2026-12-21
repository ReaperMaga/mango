import test from 'node:test'
import assert from 'node:assert/strict'
import { startCoordinator } from '../app/coordinator/coordinator.ts'
import { ENVIRONMENT, runEnvelope } from '../app/utils/sharedRuns.ts'
import { mockTeamReply } from '../app/utils/mockTeam.ts'
import { newOrchestration, newPersona, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'
import { createControl, drive, type EngineDeps } from '../app/utils/orchestrationEngine.ts'
import { observeAnswer, observeOperation, type TurnObserver } from '../app/utils/runObservations.ts'
import { IntegrationDeferred } from '../app/utils/workerWorktrees.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { runTimings } from '../app/utils/runTimings.ts'
import { sharedRunView } from '../app/utils/sharedRuns.ts'

const defaults = { agent: 'codex' as const, model: 'test-model', effort: null }
function run(team = false) {
  const o = newOrchestration('/project', defaults, 0)
  o.goal = 'Build a form'
  if (team) {
    o.personas.push(newPersona('worker', defaults, 'builder'), newPersona('reviewer', defaults))
    o.settings.reviewRounds = 2
  }
  startRun(o, 1)
  return o
}

function driver(runTurn: EngineDeps['runTurn']): EngineDeps {
  let time = 10
  return { control: createControl(), now: () => time++, save() {}, runTurn }
}

test('a reservation alone never starts a turn, even with late callbacks', async () => {
  for (const cancelled of [true, false]) {
    const o = run()
    let late: TurnObserver | undefined
    const deps = driver(async (_, prompt, opts, current, observer) => {
      late = observer
      assert.equal(o.attempts, undefined)
      deps.control.pause()
      return cancelled ? { status: 'stopped', text: '', notStarted: true } :
        { status: 'done', text: mockTeamReply(prompt)! }
    })
    await drive(o, deps)
    late!.started()
    assert.equal(o.attempts, undefined)
    assert.equal(!!o.observationsPartial, !cancelled)
  }
})

test('legacy drivers retain their original format and no telemetry', async () => {
  const o = run()
  delete o.format
  const deps = driver(async (_, prompt, opts, current, observer) => {
    observer!.started()
    deps.control.pause()
    return { status: 'done', text: mockTeamReply(prompt)! }
  })
  await drive(o, deps)
  assert.equal(o.status, 'paused')
  assert.equal(o.format, undefined)
  assert.equal(o.attempts, undefined)
  assert.equal(o.observationsPartial, undefined)
})

test('pausing preserves the actual turn, stopping interrupts it and a changed model supersedes it', async () => {
  for (const action of ['pause', 'stop', 'change', 'reject']) {
    const o = run()
    const deps = driver(async (_, prompt, opts, current, observer) => {
      observer!.started('original')
      observer!.started('duplicate')
      assert.equal(o.attempts?.length, 1)
      assert.equal(o.attempts![0]!.status, 'running')
      if (action === 'reject') throw new Error('test failure')
      if (action === 'pause') deps.control.pause()
      if (action === 'stop') deps.control.stop()
      if (action === 'change') o.personas[0]!.model = 'changed'
      observer!.ended('done', { input: 20, output: 4, costUsd: 0.1 })
      observer!.ended('error')
      return { status: 'done', text: mockTeamReply(prompt)! }
    })
    await drive(o, deps)
    const [row] = o.attempts!
    assert.equal(row!.model, 'original')
    assert.equal(row!.endedAt, row!.startedAt + 1)
    assert.equal(row!.status, action === 'pause' ? 'finished' : action === 'stop' ? 'interrupted' :
      action === 'change' ? 'superseded' : 'failed')
    assert.equal(row!.tokensIn, action === 'reject' ? undefined : 20)
    assert.equal(row!.tokensOut, action === 'reject' ? undefined : 4)
    assert.equal(row!.costUsd, action === 'reject' ? undefined : 0.1)
  }
})

test('recovery interrupts orphaned intervals without inventing their end time', async () => {
  const o = run()
  o.attempts = [{ id: 'a0', kind: 'integration', status: 'running', startedAt: 5 }]
  o.attemptSequence = 1
  const deps = driver(async (_, prompt, opts, current, observer) => {
    observer!.started()
    deps.control.pause()
    return { status: 'done', text: mockTeamReply(prompt)! }
  })
  await drive(o, deps)
  const restored = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.deepEqual(restored.attempts!.map(a => [a.id, a.status]), [['a0', 'interrupted'], ['a1', 'finished']])
  assert.equal(restored.attempts![0]!.endedAt, undefined)
})

test('a mock team records dispatch, review rounds, repair and check separately, without prompts', async () => {
  const o = run(true)
  let first = ''
  let turns = 0
  const deps = driver(async (_, prompt, opts, current, observer) => {
    observer!.started(defaults.model)
    const projection = projectRun(o, { freshness: 'local', now: o.attempts!.at(-1)!.startedAt, observedAt: null })
    const latest = o.attempts!.at(-1)!
    const node = projection.graph.attemptNodes!.get(latest.id)!
    assert.equal(projection.live.nodes.get(node)?.status, latest.kind === 'review' ? 'reviewing' : 'running', latest.kind)
    turns++
    if (turns === 1) {
      first = mockTeamReply(prompt)!
      return { status: 'done', text: 'invalid private answer' }
    }
    return { status: 'done', text: turns === 2 ? first : mockTeamReply(prompt) ?? 'ok' }
  })
  assert.equal((await drive(o, deps)).kind, 'done', o.note)
  const rows = o.attempts!
  assert.equal(rows.length, turns)
  assert.equal(new Set(rows.map(a => a.id)).size, turns)
  assert.deepEqual(rows.slice(0, 2).map(a => [a.kind, a.status]), [['plan', 'unverified'], ['repair', 'finished']])
  assert.equal(rows[1]!.dispatch, rows[0]!.id)
  const worker = rows.find(a => a.kind === 'work')!
  const task = o.phases.find(p => p.id === worker.phase)!.tasks!.find(t => t.id === worker.task)!
  assert.ok(task.dispatch)
  assert.equal(worker.dispatch, task.dispatch)
  assert.ok(rows.some(a => a.kind === 'review' && a.round === 1))
  assert.ok(rows.some(a => a.kind === 'fix' && a.round === 0))
  assert.ok(rows.some(a => a.kind === 'check'))
  assert.doesNotMatch(JSON.stringify(rows), /invalid private answer|Build a form/)
  const restored = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  const { graph, live, timings } = projectRun(restored, { freshness: 'local', now: null, observedAt: null })
  assert.equal(timings.intervals.length, turns)
  assert.equal(live.measurements?.agentMs, timings.agentMs)
  assert.equal(live.measurements?.turns, turns)
  assert.deepEqual(runTimings(restored, 500, graph), timings)
  for (const interval of timings.intervals) assert.ok(live.nodes.has(interval.nodeId), interval.kind)
  assert.equal(new Set(timings.intervals.map(t => t.nodeId)).size, turns)
  const [plan, repair] = timings.intervals
  assert.ok(graph.edges.some(e => e.from === plan!.nodeId && e.to === repair!.nodeId && e.kind === 'history'))
})

test('decision waits have no agent usage and a failed integration cannot look successful', async () => {
  const o = run()
  o.decisions = [{ id: 'd', kind: 'plan', revision: 1, question: 'Private?', at: 5, status: 'answered', answeredAt: 8 }]
  observeAnswer(o, 'd')
  const deps = driver(async () => { throw new Error() })
  await assert.rejects(observeOperation(o, deps, { kind: 'integration' }, async () => { throw new Error('conflict') }))
  await assert.rejects(observeOperation(o, deps, { kind: 'integration' }, async () => { throw new IntegrationDeferred('assignment changed') }))
  assert.deepEqual(o.attempts!.map(a => [a.kind, a.status, a.persona]), [
    ['decision', 'finished', undefined], ['integration', 'failed', undefined], ['integration', 'superseded', undefined],
  ])
  assert.doesNotMatch(JSON.stringify(o.attempts), /Private|conflict/)
})

test('the coordinator persists a confirmed turn and final usage without saving on token updates', async () => {
  const o = run()
  o.projectPath = 'env://@/project'
  let latest = { text: runEnvelope(JSON.stringify(o), ENVIRONMENT, o.format), rev: 1 }
  const saved = () => JSON.parse(latest.text).run as typeof o
  const handle = startCoordinator({
    runId: o.id, dir: '/project', host: '@', handoff: { v: 1, providers: {} }, log() {},
    store: {
      read: kind => kind === 'runs' ? latest : null,
      rev: kind => kind === 'runs' ? latest.rev : null,
      put(kind, id, base, rev, text) {
        if (kind === 'runs') latest = { rev, text }
        return 'ok'
      },
      alive() {}, takeControl: () => null,
    },
    spawnFor: () => async () => { throw new Error('No subprocesses in this test') },
    adapters: { codex: { id: 'codex', run(opts) {
      queueMicrotask(() => {
        assert.equal(saved().attempts?.at(-1)?.status, 'running')
        const remote = sharedRunView({ raw: saved(), driver: ENVIRONMENT }, true)!
        const view = projectRun(remote, { now: Date.now(), freshness: 'remote-current', observedAt: Date.now() })
        assert.equal(view.live.nodes.get(view.graph.nodes.find(n => n.kind === 'plan')!.id)?.status, 'running')
        const before = latest.rev
        for (let output = 1; output <= 200; output++) opts.emit({ type: 'usage', usage: { input: 50, output } })
        assert.equal(latest.rev, before)
        opts.emit({ type: 'text', id: 'reply', text: 'partial' })
        opts.emit({ type: 'turn-end', status: 'error', error: 'test failure' })
      })
      return { interrupt() {}, respondApproval() {} }
    } } },
  })
  assert.equal((await handle.done).end, 'paused')
  const [row] = saved().attempts!
  assert.equal(row!.status, 'failed')
  assert.equal(row!.tokensOut, 200)
  assert.equal(row!.model, defaults.model)
})
