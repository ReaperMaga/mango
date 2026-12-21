import test from 'node:test'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'
import { startCoordinator } from '../app/coordinator/coordinator.ts'
import { ENVIRONMENT, runEnvelope } from '../app/utils/sharedRuns.ts'
import { mockRepository } from '../app/utils/mockWorkflow.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { addMessage, applyPlan, applyTasks, newOrchestration, newPersona, nextJob, normalizeOrchestration, resume, startRun } from '../app/utils/orchestration.ts'
import { createControl, drive, type EngineDeps } from '../app/utils/orchestrationEngine.ts'
import { observeAnswer, observeOperation, type TurnObserver } from '../app/utils/runObservations.ts'
import { IntegrationDeferred, previewWorkspace, workspaceSession } from '../app/utils/workerWorktrees.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { runTimings } from '../app/utils/runTimings.ts'
import { sharedRunView } from '../app/utils/sharedRuns.ts'

const defaults = { agent: 'codex' as const, model: 'test-model', effort: null }
function run(team = false, goal = 'Build a form') {
  const o = newOrchestration('/project', defaults, 0)
  o.goal = goal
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
    const node = projection.live.attemptNodes.get(latest.id)!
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
  assert.deepEqual(runTimings(restored, 500, graph, live.attemptNodes), timings)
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

test('the coordinator rereads cancellation after adapter preparation, before entry', async () => {
  const o = run()
  o.projectPath = 'env://@/project'
  let latest = { text: runEnvelope(JSON.stringify(o), ENVIRONMENT, o.format), rev: 1 }
  let prepared = false
  let calls = 0
  const handle = startCoordinator({
    runId: o.id, dir: '/project', host: '@', handoff: { v: 1, providers: {} }, log() {},
    store: {
      read: kind => kind === 'runs' ? latest : null,
      rev: kind => kind === 'runs' ? latest.rev : null,
      put(kind, id, base, rev, text) {
        if (kind === 'runs') latest = { rev, text }
        return 'ok'
      },
      alive() {}, takeControl: () => prepared ? 'stop' : null,
    },
    spawnFor() {
      prepared = true
      return async () => { throw Error('unexpected subprocess') }
    },
    adapters: { codex: { id: 'codex', run() { calls++; throw Error('unexpected dispatch') } } },
  })
  await handle.done
  assert.ok(prepared)
  assert.equal(calls, 0)
  assert.equal(JSON.parse(latest.text).run.attempts, undefined)
})

function github(): NonNullable<EngineDeps['tracker']> {
  const issues = new Map<number, { title: string; body: string; number: number; url: string; state: 'open' | 'closed'; comments: [] }>()
  return {
    async create(title, body) {
      const number = issues.size + 1
      const url = 'https://github.com/team/app/issues/' + number
      issues.set(number, { number, url, title, body, state: 'open', comments: [] })
      return { number, url }
    },
    async comment() {},
    async close(n) { issues.get(n)!.state = 'closed' },
    async edit(n, body) { issues.get(n)!.body = body },
    async read(n) { return structuredClone(issues.get(n)!) },
  }
}

test('managed verification records the same round as the upcoming independent review', async () => {
  const o = run(true, 'Build a form. Create GitHub Issues before committing changes. Commit and push all completed changes. Always create Pull Requests.')
  o.tracker!.repo = 'team/app'
  const git = mockRepository()
  const deps = driver(async (_, prompt, opts, current, observer) => {
    observer!.started()
    const job = mockJobOf(prompt)
    const text = mockTeamReply(prompt)!
    if (job === 'build' || job === 'fix' && !text.includes('mango-fixes')) git.commit()
    return { status: 'done', text }
  })
  deps.tracker = github()
  let verifying = 0
  deps.workflow = (repo, action) => git.run(repo ?? null, action)
  deps.save = () => {
    const row = o.attempts?.at(-1)
    if (row?.kind !== 'verification' || row.status !== 'running') return
    const { graph, live } = projectRun(o, { freshness: 'local', now: row.startedAt, observedAt: null })
    const gate = live.attemptNodes.get(row.id)!
    assert.equal(live.nodes.get(gate)?.status, 'verifying')
    const reviewers = graph.nodes.filter(n => n.phaseId === row.phase && n.attempt?.round === row.round &&
      (n.kind === 'review' || n.kind === 'recheck'))
    assert.ok(reviewers.length)
    for (const n of reviewers) {
      assert.equal(live.nodes.get(n.id)?.status, 'queued')
      assert.deepEqual(live.nodes.get(n.id)?.reason, { code: 'prerequisite', nodeId: gate })
      assert.ok(graph.edges.some(e => e.from === gate && e.to === n.id))
    }
    verifying++
  }
  assert.equal((await drive(o, deps)).kind, 'done', o.note)
  assert.ok(verifying >= 2)
  const { graph, live } = projectRun(o, { freshness: 'local', now: null, observedAt: null })
  for (const phase of o.phases) {
    const rows = o.attempts!.filter(a => a.phase === phase.id)
    assert.deepEqual(rows.filter(a => a.kind === 'verification').map(a => a.round), [0, 1])
    assert.deepEqual(rows.filter(a => a.kind === 'review').map(a => a.round), [0, 1])
    for (const row of rows.filter(a => a.kind === 'verification')) {
      const gate = live.attemptNodes.get(row.id)!
      const reviewer = rows.find(a => a.kind === 'review' && a.round === row.round)!
      assert.equal(row.revision, reviewer.revision)
      assert.ok(graph.edges.some(e => e.from === gate && e.to === live.attemptNodes.get(reviewer.id)))
      assert.ok(graph.edges.some(e => e.to === gate && graph.nodes.some(n => n.id === e.from && n.kind === 'commit')))
    }
  }
})

test('ordinary GitHub pushes belong to each phase, then the run after wrap', async () => {
  const o = run()
  o.tracker = { kind: 'github', repo: 'team/app', push: true }
  o.settings.commit = true
  const deps = driver(async (_, prompt, opts, current, observer) => {
    observer!.started()
    return { status: 'done', text: mockJobOf(prompt) === 'check' ? '{"complete":true}' : mockTeamReply(prompt)! }
  })
  deps.tracker = github()
  deps.push = async () => {}
  assert.equal((await drive(o, deps)).kind, 'done', o.note)
  assert.ok(o.phases.length > 1)
  const pushes = o.attempts!.filter(a => a.operation === 'publish')
  assert.deepEqual(pushes.map(a => [a.phase, a.revision]), [
    ...o.phases.map(p => [p.id, p.revision ?? 0]), [undefined, undefined],
  ])
  const wrap = o.attempts!.find(a => a.kind === 'wrap')!
  assert.ok(pushes.at(-2)!.endedAt! < wrap.startedAt)
  assert.ok(pushes.at(-1)!.startedAt > wrap.endedAt!)
  const { graph, live } = projectRun(o, { freshness: 'local', now: null, observedAt: null })
  for (const push of pushes) {
    const id = live.attemptNodes.get(push.id)!
    const node = graph.nodes.find(n => n.id === id)!
    assert.equal(node.phaseId, push.phase ?? null)
    assert.equal(node.attempt, null)
    assert.equal(live.nodes.get(id)?.status, 'finished')
    if (!push.phase) {
      assert.ok(graph.edges.some(e => e.from === live.attemptNodes.get(wrap.id) && e.to === id))
      continue
    }
    const issue = o.attempts!.find(a => a.phase === push.phase && (a.operation === 'comment' || a.operation === 'close'))!
    assert.ok(graph.edges.some(e => e.from === id && e.to === live.attemptNodes.get(issue.id)))
  }
})

test('a revised goal keeps the original check and summary across normalization without lending them to the new cycle', async () => {
  const o = run()
  const deps = driver(async (_, prompt, opts, current, observer) => {
    observer!.started()
    return { status: 'done', text: mockTeamReply(prompt)! }
  })
  assert.equal((await drive(o, deps)).kind, 'done')
  const before = projectRun(o, { freshness: 'local', now: null, observedAt: null })
  addMessage(o, 'Add keyboard support', { goal: true }, 200)
  const restored = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  resume(restored, 201)
  assert.equal(nextJob(restored).kind, 'steer')
  assert.ok(o.checkHistory?.length)
  const duplicate = normalizeOrchestration(JSON.parse(JSON.stringify({
    ...o, checkHistory: [...o.checkHistory, o.checkHistory.at(-1)],
  })))!
  assert.equal(duplicate.observationsPartial, true)
  assert.equal(duplicate.checkHistory, undefined)
  resume(duplicate, 201)
  assert.equal(nextJob(duplicate).kind, 'steer')
  const { graph, live } = projectRun(restored, { freshness: 'local', now: 210, observedAt: null })
  for (const row of o.attempts!.filter(a => a.kind === 'check' || a.kind === 'wrap')) {
    const old = before.live.attemptNodes.get(row.id)!
    assert.equal(live.attemptNodes.get(row.id), old)
    assert.equal(live.nodes.get(old)?.measurements?.wallMs, row.endedAt! - row.startedAt)
    const fresh = graph.nodes.find(n => n.kind === (row.kind === 'check' ? 'completion' : 'summary') && n.id !== old)!
    assert.equal(live.nodes.get(fresh.id)?.measurements, null)
  }
})

test('dependent work follows integration, excluding preparation and Pause or Stop before entry', async () => {
  for (const interrupt of ['stop', 'pause', null] as const) {
    const o = run(true)
    o.settings.workspace = 'isolated'
    applyPlan(o, { phases: [{ title: 'Form', goal: o.goal }] })
    applyTasks(o, 0, [
      { id: 'widget', key: 'widget', persona: '', title: 'Widget', brief: 'Add focus', writes: ['widget.ts'] },
      { id: 'use', key: 'use', persona: '', title: 'Use', brief: 'Use it', writes: ['app.ts'], dependsOn: ['widget'] },
    ])
    let now = 0
    let requests = 0
    let guarded = false
    const control = createControl()
    const workspace = workspaceSession(o, async request => {
      if (request.op === 'integrate') {
        requests++
        await Promise.resolve()
        now += 7
      } else now += 50
      return previewWorkspace('/project', request)
    }, async () => {
      now += 100
      if (!guarded && o.phases.some(p => p.tasks?.some(t => t.integration === 'integrating'))) {
        guarded = true
        const { live } = projectRun(o, { freshness: 'local', now, observedAt: null })
        assert.ok(!Array.from(live.nodes.values()).some(s => s.status === 'integrating'))
        if (interrupt) control[interrupt]()
      }
    }, () => control.stopping || control.pausing)
    await drive(o, {
      control, save() {}, now: () => now, integrate: workspace.integrate,
      async runTurn(_, prompt, opts, current, observer) {
        await workspace.before(opts?.phase, opts?.task)
        observer!.started()
        const text = mockTeamReply(prompt)!
        observer!.ended('done')
        await workspace.after(opts?.phase, opts?.task)
        return { status: 'done', text }
      },
    })
    assert.ok(guarded, o.note)
    const rows = o.attempts!.filter(a => a.kind === 'integration')
    assert.equal(rows.length, requests)
    assert.equal(requests === 0, !!interrupt)
    for (const row of rows) assert.equal(row.endedAt! - row.startedAt, 7)
    if (interrupt) continue
    const { graph, live } = projectRun(o, { freshness: 'local', now, observedAt: null })
    const chain = o.attempts!.filter(a => (a.task === 'widget' || a.task === 'use') && (a.kind === 'integration' || a.kind === 'work'))
    assert.deepEqual(chain.map(a => [a.task, a.kind]), [
      ['widget', 'work'], ['widget', 'integration'], ['use', 'work'], ['use', 'integration'],
    ])
    const ids = chain.map(a => live.attemptNodes.get(a.id))
    assert.equal(new Set(ids).size, 4)
    for (let i = 1; i < ids.length; i++) {
      assert.ok(graph.edges.some(e => e.kind === 'dependency' && e.from === ids[i - 1] && e.to === ids[i]))
      assert.ok(!graph.edges.some(e => e.from === ids[i] && e.to === ids[i - 1]))
    }
  }
})

test('desktop cancellation during autosave or adapter preparation never starts an attempt', async () => {
  // Load the store's actual actions without Nuxt. Supply only the services this path needs.
  const source = readFileSync(new URL('../app/stores/threads.ts', import.meta.url), 'utf8')
  const actions = stripTypeScriptTypes(source).replace(/^import .*$/gm, '').replace(/^export /gm, '')
  for (const stage of ['autosave', 'adapter', 'started']) {
    const o = run()
    const chat = { id: 'chat', status: 'working', messages: [] as object[] }
    const prepared = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    let entries = 0
    const delay = async () => { prepared.resolve(); await release.promise }
    const store = runInNewContext(actions + '\nuseThreads', {
      defineStore: (_: string, value: any) => value.actions, PROVIDER_IDS: [],
      useWorkspace: () => ({ editorAutoSave: true }), useForge: () => ({ providerOf() {} }),
      isHandoff: () => false, isAsk: () => false,
      createPrPrompt() {}, createReleasePrompt() {}, handoffPrompt() {},
      watchBackground: () => ({ end() {} }), emitTurnEnd() {}, interruptRun: () => false,
      async runAgentTurn(threads: any, id: string) {
        chat.status = 'running'
        await delay()
        if (!threads._dispatchJob(id)) return false
        entries++
        chat.messages.push({ role: 'agent', outcome: 'stopped' })
        return true
      },
    })
    Object.assign(store, {
      threads: [chat], live: {}, byId: () => chat, persist() {}, _clearLive() {}, childrenOf: () => [],
      _drivenAway: () => false, _appendUser() { chat.messages.push({ id: 'job', role: 'user' }) },
      _saveFilesOf: () => stage === 'autosave' ? delay() : undefined, _sendFollowUps() {},
    })
    let now = 0
    const deps = driver(async (_, prompt, opts, current, observer) => store.runJob(chat.id, prompt, {
      cancelled: () => !current!(), onDispatch: () => observer!.started(),
    }))
    deps.now = () => now
    const done = drive(o, deps)
    await prepared.promise
    now += 5000
    assert.equal(o.attempts, undefined)
    if (stage !== 'started') deps.control.pause()
    release.resolve()
    await done
    assert.equal(entries, stage === 'started' ? 1 : 0)
    assert.deepEqual(o.attempts?.map(a => a.startedAt) ?? [], stage === 'started' ? [5000] : [])
  }
})
