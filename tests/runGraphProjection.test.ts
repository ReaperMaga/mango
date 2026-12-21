import assert from 'node:assert/strict'
import test from 'node:test'
import { reactive, ref } from 'vue'
import type { ThreadStatus } from '../app/types/chat.ts'
import type { GraphLiveState } from '../app/types/runGraph.ts'
import { useRunGraphProjection } from '../app/composables/runGraphProjection.ts'
import { legacyBindings, observeLegacyDispatch, runningLegacyJobs, signalRunSave } from '../app/composables/runSignals.ts'
import { mockTeamReply } from '../app/utils/mockTeam.ts'
import { mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { addMessage, applyPlan, newOrchestration, nextJob, normalizeOrchestration, resume, startRun } from '../app/utils/orchestration.ts'
import { createControl, drive } from '../app/utils/orchestrationEngine.ts'
import { runOutcome } from '../app/utils/runFacts.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { focusNodes } from '../app/utils/runGraphTraversal.ts'
import { observeTurns } from '../app/utils/runObservations.ts'
import type { EngineDeps } from '../app/utils/orchestrationEngine.ts'
import { graphNodeId } from '../app/types/runGraph.ts'

const local = { freshness: 'local' as const, observedAt: null }

function seed() {
  const run = newOrchestration('/preview', { agent: 'claude', model: 'haiku', mode: 'auto' }, 1000)
  run.settings.planFirst = false
  run.settings.commit = false
  run.goal = 'Export accessible tables'
  startRun(run, 1000)
  return run
}

for (const kind of ['plan', 'task']) {
  test('legacy ' + kind + ' requires a live dispatch to this exact team chat, including during permission waits', () => {
    const saved = kind === 'plan' ? seed() : mockRunGraph('parallel')
    delete saved.format
    delete saved.attempts
    const run = reactive(normalizeOrchestration(JSON.parse(JSON.stringify(saved)))!)
    assert.equal(run.format, undefined)
    resume(run)
    if (kind === 'task') {
      const task = run.phases[0]!.tasks![0]!
      task.status = 'working'
      task.persona = 'writer'
    }
    const persona = kind === 'plan' ? run.personas[0]!.id : 'writer'
    const chat = reactive({ id: 'one', status: 'running' as ThreadStatus, team: { run: run.id, persona }, projectPath: run.projectPath })
    run.chats[persona] = chat.id
    const current = ref(chat)
    const view = useRunGraphProjection(() => run, ref(run.updatedAt), () => local, () => ({
      running: runningLegacyJobs(run, () => current.value),
      permissions: chat.status === 'waiting' ? [persona] : [],
    }))
    const id = view.value.graph.nodes.find(n => n.kind === kind && view.value.live.nodes.get(n.id)?.personaId === persona)!.id
    const state = () => view.value.live.nodes.get(id)!
    const active = () => focusNodes(view.value.graph, view.value.live, 'active')
    assert.deepEqual(active(), [])
    chat.status = 'waiting'
    assert.equal(state().status, 'ready')
    chat.status = 'running'
    const before = JSON.stringify(run)
    const release = observeLegacyDispatch(run, persona, chat)
    assert.deepEqual(active(), [id])
    chat.status = 'waiting'
    assert.equal(state().status, 'waiting')
    assert.equal(state().reason?.code, 'permission')
    assert.ok(focusNodes(view.value.graph, view.value.live, 'blocked').includes(id))
    chat.status = 'running'
    assert.deepEqual(active(), [id])
    current.value = { ...chat }
    assert.deepEqual(active(), [])
    current.value = chat
    chat.team.run = 'unrelated'
    assert.deepEqual(active(), [])
    chat.team.run = run.id
    chat.projectPath = '/elsewhere'
    assert.deepEqual(active(), [])
    chat.projectPath = run.projectPath
    release()
    assert.equal(state().status, 'ready')
    assert.equal(JSON.stringify(run), before)
  })
}

test('planning failure survives a restart and successful retry as history, outside blocked focus', async () => {
  let run = seed()
  let now = 1000
  const simulate = (fail: boolean) => drive(run, {
    control: createControl(), now: () => ++now, save() {},
    async runTurn(_id, prompt, _opts, _current, observer) {
      observer!.started('simulation')
      return fail ? { status: 'error', text: '', error: 'Offline' }
        : { status: 'done', text: mockTeamReply(prompt) ?? 'ok' }
    },
  })
  await simulate(true)
  run = normalizeOrchestration(JSON.parse(JSON.stringify(run)))!
  assert.equal(run.status, 'paused')
  const first = run.attempts![0]!
  assert.equal(first.status, 'failed')
  const paused = projectRun(run, { ...local, now })
  assert.ok(focusNodes(paused.graph, paused.live, 'blocked').includes(paused.live.attemptNodes.get(first.id)!))
  resume(run, ++now)
  await simulate(false)
  assert.equal(runOutcome(run), 'complete')
  assert.equal(nextJob(run).kind, 'done')
  const { graph, live } = projectRun(run, { ...local, now })
  assert.equal(live.nodes.get(live.attemptNodes.get(first.id)!)?.status, 'failed')
  assert.deepEqual(focusNodes(graph, live, 'blocked'), [])
})

test('clock updates on hundreds of reactive nodes skip projection and keep unchanged cards across saves', () => {
  const sample = mockRunGraph('large', 1_700_000_000_000, 36)
  sample.status = 'running'
  delete sample.archived
  delete sample.endedAt
  sample.runningSince = sample.updatedAt
  let reads = 0
  const phase = sample.phases[0]!
  const title = phase.title
  Object.defineProperty(phase, 'title', { get() { reads++; return title }, configurable: true })
  const run = reactive(sample)
  const clock = ref(run.updatedAt)
  const view = useRunGraphProjection(() => run, clock, () => local, () => ({}), () => run.updatedAt)
  const initial = view.value
  assert.ok(initial.graph.nodes.length > 600)
  assert.ok(reads > 0)
  const before = reads
  clock.value += 5000
  assert.equal(view.value.graph, initial.graph)
  assert.equal(view.value.timings.activeMs, initial.timings.activeMs! + 5000)
  assert.equal(reads, before)
  const row = run.attempts![0]!
  const id = initial.live.attemptNodes.get(row.id)!
  const prior = initial.live.nodes.get(id)!
  row.tokensIn!++
  // Neither streaming data nor the clock triggers a deep walk. Same-ms saves must still invalidate it.
  assert.equal(view.value.live.nodes.get(id), prior)
  signalRunSave(run)
  assert.equal(view.value.live.nodes.get(id)!.measurements!.tokens, prior.measurements!.tokens! + 1)
  assert.equal(view.value.graph, initial.graph)
  assert.ok(reads > before)
  const untouched = initial.live.attemptNodes.get(run.attempts![1]!.id)!
  assert.equal(view.value.live.nodes.get(untouched), initial.live.nodes.get(untouched))
})

test('remote clocks expire to the observation time and stop until the next confirmed snapshot', () => {
  const run = reactive(mockRunGraph('parallel'))
  const clock = ref(run.updatedAt)
  const source = ref<Pick<GraphLiveState, 'freshness' | 'observedAt'>>({ freshness: 'remote-current', observedAt: clock.value })
  const view = useRunGraphProjection(() => run, clock, () => source.value, () => ({}), () => run.updatedAt)
  const initial = view.value
  const id = focusNodes(initial.graph, initial.live, 'active')[0]!
  const elapsed = () => view.value.live.nodes.get(id)!.measurements!.wallMs!
  const start = elapsed()
  clock.value += 5000
  assert.equal(elapsed(), start + 5000)
  source.value.freshness = 'remote-stale'
  assert.equal(elapsed(), start)
  assert.equal(view.value.live.nodes.get(id)!.status, 'unknown')
  const stale = view.value
  clock.value += 5000
  assert.equal(view.value, stale)
  source.value = { freshness: 'remote-current', observedAt: clock.value }
  assert.equal(elapsed(), start + 10000)
  assert.equal(view.value.live.observedAt, clock.value)
})

test('a legacy turn stays bound to its dispatched job and phase when a message is queued during it (f-mxx6gjps8jcg)', () => {
  const saved = seed()
  applyPlan(saved, { phases: [{ title: 'Tables', goal: 'Render the tables' }, { title: 'Export', goal: 'Export them' }] }, 1100)
  delete saved.format
  delete saved.attempts
  const run = reactive(normalizeOrchestration(JSON.parse(JSON.stringify(saved)))!)
  assert.equal(run.format, undefined)
  resume(run)
  const job = nextJob(run)
  assert.deepEqual(job, { kind: 'build', phase: 0 })
  const lead = run.personas[0]!.id
  const chat = reactive({ id: 'lead-chat', status: 'running' as ThreadStatus, team: { run: run.id, persona: lead }, projectPath: run.projectPath })
  run.chats[lead] = chat.id
  const view = useRunGraphProjection(() => run, ref(run.updatedAt), () => local, () => ({
    running: runningLegacyJobs(run, () => chat),
    permissions: chat.status === 'waiting' ? [lead] : [],
  }))
  const build = graphNodeId('build', run.phases[0]!.id, null, null)
  const state = (id: string) => view.value.live.nodes.get(id)!
  const before = JSON.stringify(run)
  // Exactly the scope observeTurns gives the driver for this job; never prompt text.
  const release = observeLegacyDispatch(run, lead, chat, { kind: 'build', phase: run.phases[0]!.id })
  assert.deepEqual([...legacyBindings(run)], [[lead, { kind: 'build', phase: run.phases[0]!.id }]])
  assert.equal(state(build).status, 'running')
  assert.ok(addMessage(run, 'Also export CSV', {}, 1200))
  assert.equal(nextJob(run).kind, 'steer')
  signalRunSave(run)
  const steer = view.value.graph.nodes.find(n => n.kind === 'steer')!.id
  assert.equal(state(build).status, 'running', 'the dispatched build keeps its activity')
  assert.notEqual(state(steer).status, 'running', 'steering has not been dispatched')
  assert.deepEqual(focusNodes(view.value.graph, view.value.live, 'active'), [build])
  chat.status = 'waiting'
  assert.equal(state(build).status, 'waiting')
  assert.equal(state(build).reason?.code, 'permission')
  assert.notEqual(state(steer).status, 'waiting', 'the permission wait belongs to the build')
  chat.status = 'running'
  release()
  assert.notEqual(state(build).status, 'running')
  assert.deepEqual(focusNodes(view.value.graph, view.value.live, 'active'), [])
  // An older driver without a binding keeps the previous behaviour.
  const old = observeLegacyDispatch(run, lead, chat)
  assert.equal(state(steer).status, 'running')
  old()
  assert.ok(JSON.stringify(run) !== before, 'only the message changed the record')
  assert.equal(run.messages?.length, 1)
})

test('a settled attempt shows at once while workspace collection delays the save (f-mxx84m3l064j, f-mxx85mq87wdk)', async () => {
  const sample = mockRunGraph('parallel')
  const t0 = sample.phases[0]!.tasks!.find(x => x.status === 'working')!
  // This turn is the task's only attempt.
  sample.attempts = sample.attempts!.filter(a => a.task !== t0.id)
  const run = reactive(sample)
  const clock = ref(run.updatedAt)
  const saves: number[] = []
  let now = run.updatedAt
  const view = useRunGraphProjection(() => run, clock, () => local, () => ({}), () => now)
  const p = run.phases[0]!
  const t = p.tasks!.find(x => x.status === 'working')!
  let collected!: () => void
  const collection = new Promise<void>(resolve => { collected = resolve })
  let started!: () => void
  const dispatched = new Promise<void>(resolve => { started = resolve })
  let finish!: () => void
  const turnEnds = new Promise<void>(resolve => { finish = resolve })
  // The desktop driver: dispatch, the turn's end reported before collection, then collection, then the next save.
  const deps = { control: { stopping: false, pausing: false }, now: () => now, save: () => saves.push(now),
    runTurn: (async (_persona, _prompt, _opts, _current, observer) => {
      observer!.started('sample')
      started()
      await turnEnds
      observer!.ended('done')
      await collection
      return { status: 'done', text: 'ok' }
    }) as EngineDeps['runTurn'] } as unknown as EngineDeps
  const turn = observeTurns(run, deps, { kind: 'work', phase: p.id, task: t.id, dispatch: t.dispatch, revision: 0 })
  const pending = turn.run(t.persona, 'Do it')
  await dispatched
  const row = run.attempts!.at(-1)!
  const node = graphNodeId('task', p.id, t.id, null)
  assert.equal(view.value.live.attemptNodes.get(row.id), node)
  assert.equal(view.value.live.nodes.get(node)!.status, 'running')
  const relayout = view.value.graph
  const saved = saves.length
  now += 1000
  clock.value = now
  finish()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(row.status, 'finished')
  assert.equal(saves.length, saved, 'settling saves nothing extra')
  now += 15_000
  clock.value = now
  const settled = view.value.live.nodes.get(node)!
  assert.notEqual(settled.status, 'running', 'no longer running while collection is still under way')
  assert.deepEqual([settled.status, settled.reason?.code], ['waiting', 'integration'], 'its result is being taken in, not scheduled again')
  assert.equal(settled.measurements?.endedAt, row.endedAt)
  assert.equal(settled.measurements?.wallMs, row.endedAt! - row.startedAt)
  assert.ok(!focusNodes(view.value.graph, view.value.live, 'active').includes(node))
  assert.equal(view.value.graph, relayout, 'settlement changes live state only')
  collected()
  await pending
  assert.equal(saves.length, saved)
})
