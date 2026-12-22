/**
 * The worker workspace session (`utils/workerWorktrees.ts`) against the engine: nothing changes the checkout once the
 * run was paused, stopped, taken over, steered or re-dispatched while an integration waited on its own save.
 *
 *   node --test tests/workspaceGuards.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration, Phase, PhaseTask } from '../app/types/orchestration.ts'
import { addMessage, applyPlan, applyTaskReport, applyTasks, newOrchestration, normalizeOrchestration, beginJob, parseTasks, resume, startRun } from '../app/utils/orchestration.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'
import { createControl, drive, type Control, type EngineDeps } from '../app/utils/orchestrationEngine.ts'
import { mockTeamReply } from '../app/utils/mockTeam.ts'
import { IntegrationDeferred, WorkspaceDeferred, previewWorkspace, workspaceSession, type WorkspaceRequest } from '../app/utils/workerWorktrees.ts'

const model = { agent: 'codex' as const, model: 'default' }
const block = (tag: string, value: unknown) => '```mango-' + tag + '\n' + JSON.stringify(value) + '\n```'

/** One phase, two isolated tasks for two workers. */
function planned(): Orchestration {
  const o = newOrchestration('/app', model)
  o.goal = 'Improve sign-in'
  assert.ok(setWorkerGroups(o, [{ ...model, count: 2, id: 'group' }]))
  o.settings.workspace = 'isolated'
  startRun(o)
  applyPlan(o, { phases: [{ title: 'Phase', goal: 'Goal' }] })
  const tasks = ['a', 'b'].map(key => ({ key, title: key, brief: 'Do ' + key, writes: [key], dependsOn: [] }))
  applyTasks(o, 0, parseTasks(block('tasks', { tasks }), o)!)
  return o
}

/**
 * The engine with the session wired as both drivers wire it. `inner` runs at the session's own checkpoint inside an
 * integration (the engine's checkpoint before it is the first while a task is integrating).
 */
function wired(o: Orchestration, inner?: (o: Orchestration, control: Control, task: PhaseTask) => void) {
  const control = createControl()
  const ops: WorkspaceRequest[] = []
  const deferred: Error[] = []
  const state = { lost: false, saves: 0 }
  let inIntegration = 0
  let fired = false
  const checkpoint = async () => {
    state.saves++
    const task = o.phases.flatMap(p => p.tasks ?? []).find(t => t.integration === 'integrating')
    if (!task) { inIntegration = 0; return }
    // The engine's own checkpoint comes first; the session's is the second.
    if (++inIntegration === 2 && inner && !fired) { fired = true; inner(o, control, task) }
    await new Promise(r => setTimeout(r, 1))
  }
  const session = workspaceSession(o, async (r) => { ops.push(r); return previewWorkspace('/app', r) }, checkpoint,
    () => state.lost || control.stopping || control.pausing)
  const deps: EngineDeps = {
    control, checkpoint, save() {},
    integrate: (phase: Phase, task: PhaseTask) => session.integrate(phase, task).catch((e: Error) => { deferred.push(e); throw e }),
    async runTurn(_, prompt, opts) {
      await session.before(opts?.phase, opts?.task)
      const result = { status: 'done' as const, text: mockTeamReply(prompt)! }
      await session.after(opts?.phase, opts?.task)
      return result
    },
  }
  const integrated = () => ops.filter(r => r.op === 'integrate').map(r => r.task)
  return { control, deps, ops, deferred, state, integrated }
}

test('workspace opening captures the dispatch before the queue and the initial snapshot', async () => {
  for (const change of ['queued', 'snapshot']) {
    const o = planned()
    const phase = o.phases[0]!
    const task = phase.tasks![0]!
    task.status = 'working'
    task.dispatch = 'first'
    task.isolated = true
    const ops: string[] = []
    const session = workspaceSession(o, async request => {
      ops.push(request.op)
      if (request.op === 'snapshot' && change === 'snapshot') task.dispatch = 'replacement'
      return previewWorkspace('/app', request)
    }, async () => {})
    const pending = session.before(phase, task)
    if (change === 'queued') task.dispatch = 'replacement'
    await assert.rejects(pending, WorkspaceDeferred)
    assert.ok(!ops.includes('open'))
    assert.equal(task.workspace, undefined)
  }
})

test('without interference the session integrates each isolated task once and the run finishes', async () => {
  const o = planned()
  const w = wired(o)
  assert.equal((await drive(o, w.deps)).kind, 'done')
  assert.equal(w.integrated().length, 2)
  assert.deepEqual(w.deferred, [])
})

const cases: Record<string, (o: Orchestration, control: Control, task: PhaseTask, lost: () => void) => void> = {
  pause: (_, control) => control.pause(),
  stop: (_, control) => control.stop(),
  'pause and a steering message': (o, control) => { control.pause(); assert.ok(addMessage(o, 'Use the guest account')) },
  'a steering message': o => { assert.ok(addMessage(o, 'Use the guest account')) },
  'ownership lost': (_, __, ___, lost) => lost(),
  're-dispatched task': (_, __, task) => { task.dispatch = 'another-dispatch' },
  'changed write scope': (_, __, task) => { task.writes = ['new.ts'] },
  'changed persona': (o, __, task) => { task.persona = o.personas.find(p => p.role === 'worker' && p.id !== task.persona)!.id },
  'changed plan': o => { o.plan = { revision: 6, approved: 6, history: [] } },
  'task no longer integrating': (_, __, task) => { task.integration = 'conflict' },
}

for (const [name, interfere] of Object.entries(cases)) {
  test(`${name} at the session's own checkpoint: the checkout is not changed`, async () => {
    const o = planned()
    let w: ReturnType<typeof wired>
    w = wired(o, (o, control, task) => interfere(o, control, task, () => { w.state.lost = true }))
    const turn = w.deps.runTurn
    w.deps.runTurn = async (...args) => {
      if (o.messages?.some(m => !m.answered)) assert.deepEqual(w.integrated(), [], 'steer before mutating the checkout')
      return turn(...args)
    }
    const end = await drive(o, w.deps)
    if (name === 'a steering message') {
      assert.equal(w.deferred.length, 1)
      assert.ok(o.messages?.every(m => m.answered))
      assert.equal(end.kind, 'done')
      assert.equal(w.integrated().length, 2)
      return
    }
    if (name.startsWith('pause')) {
      assert.deepEqual(end, { kind: 'paused', by: 'person' })
      assert.equal(o.noteCode, undefined)
      assert.ok(o.phases[0]!.tasks!.every(t => t.integration !== 'conflict'))
    }
    assert.deepEqual(w.integrated(), [], 'no integrate request reached the workspace driver')
    assert.equal(w.deferred.length, 1)
    assert.ok(w.deferred[0] instanceof IntegrationDeferred, String(w.deferred[0]))
    assert.notEqual(o.status, 'done')
    const tasks = o.phases[0]!.tasks!
    assert.ok(tasks.every(t => t.integration !== 'integrated'))
    // The worker's result stays where it was, for the next try.
    assert.ok(tasks.some(t => t.status === 'done' && t.workspace?.result === 'preview'))
  })
}

test('a deferred integration is tried again on Resume, once, after the steering message', async () => {
  const o = planned()
  const first = wired(o, (o, control) => { control.pause(); assert.ok(addMessage(o, 'Use the guest account')) })
  await drive(o, first.deps)
  assert.deepEqual(first.integrated(), [])
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  resume(saved)
  const again = wired(saved)
  assert.equal((await drive(saved, again.deps)).kind, 'done')
  assert.equal(again.integrated().length, 2)
  assert.deepEqual([...new Set(again.integrated())].length, 2, 'each task integrated once')
  assert.ok(saved.messages!.every(m => m.answered !== undefined))
})

test('a message for the team does not cancel a worker turn already under way', async () => {
  const o = planned()
  const w = wired(o)
  const runTurn = w.deps.runTurn
  let added = false
  w.deps.runTurn = async (persona, prompt, opts, current) => {
    const result = await runTurn(persona, prompt, opts, current)
    if (opts?.task?.key === 'a' && !added) {
      // The person writes while worker a is in its turn.
      added = !!addMessage(o, 'Also keep the old button')
      assert.ok(added)
    }
    return result
  }
  await drive(o, w.deps)
  assert.ok(added)
  const a = o.phases[0]!.tasks!.find(t => t.key === 'a')!
  assert.equal(a.status, 'done', 'the reply of the turn under way was applied')
  assert.ok(a.report)
})

/**
 * A driver that waits (its own queue, a lock, a save) before it changes a folder, as both real drivers do. `interfere`
 * runs inside that wait, between the request and the driver's own call of `authorize`.
 */
function delayed(o: Orchestration, op: 'open' | 'integrate', interfere?: (o: Orchestration, control: Control, task: PhaseTask, lose: () => void) => void) {
  const control = createControl()
  const requested: WorkspaceRequest[] = []
  const performed: WorkspaceRequest[] = []
  const refused: Error[] = []
  const state = { owns: true, fired: false, authorized: 0, task: '' }
  const session = workspaceSession(o, async (r, authorize) => {
    requested.push(r)
    if (r.op === 'open' || r.op === 'integrate') {
      assert.equal(typeof authorize, 'function', 'a mutation carries its authorization')
      await new Promise(res => setTimeout(res, 1))
      const task = o.phases.flatMap(p => p.tasks ?? []).find(t => t.id === r.task)!
      if (r.op === op && interfere && !state.fired) {
        state.fired = true
        state.task = task.id
        interfere(o, control, task, () => { state.owns = false })
      }
      try { authorize!() } catch (e) { refused.push(e as Error); throw e }
      state.authorized++
      performed.push(r)
    }
    return previewWorkspace('/app', r)
  }, async () => {}, () => !state.owns || control.stopping || control.pausing)
  const deps: EngineDeps = {
    control, save() {}, checkpoint: async () => {}, owns: () => state.owns,
    integrate: (phase, task, observe) => session.integrate(phase, task, observe),
    async runTurn(_, prompt, opts, current) {
      await session.before(opts?.phase, opts?.task)
      if (current && !current()) return { status: 'stopped', text: '', notStarted: true }
      const result = { status: 'done' as const, text: mockTeamReply(prompt)! }
      await session.after(opts?.phase, opts?.task)
      return result
    },
  }
  const ops = (list: WorkspaceRequest[], kind: string) => list.filter(r => r.op === kind).map(r => r.task)
  return { control, deps, requested, performed, refused, state, ops }
}

test('positive control: a waiting driver authorizes every open and integration again and the run finishes', async () => {
  for (const op of ['open', 'integrate'] as const) {
    const o = planned()
    const w = delayed(o, op)
    assert.equal((await drive(o, w.deps)).kind, 'done')
    assert.equal(w.ops(w.performed, 'open').length, 2)
    assert.equal(w.ops(w.performed, 'integrate').length, 2)
    assert.equal(w.state.authorized, 4)
    assert.deepEqual(w.refused, [])
  }
})

const waits: Record<string, (o: Orchestration, control: Control, task: PhaseTask, lose: () => void) => void> = {
  pause: (_, control) => control.pause(),
  stop: (_, control) => control.stop(),
  'ownership lost': (_, __, ___, lose) => lose(),
  're-dispatched task': (_, __, task) => { task.dispatch = 'another-dispatch' },
  'changed plan': o => { o.plan = { revision: 9, approved: 9, history: [] } },
  'changed policy': o => { o.policy = { ...(o.policy ?? {}), original: 'Changed' } as Orchestration['policy'] },
}

for (const op of ['open', 'integrate'] as const) {
  for (const [name, interfere] of Object.entries(waits)) {
    test(`${name} while the driver waits on ${op}: the folder is not changed and nothing claims it was`, async () => {
      const o = planned()
      const w = delayed(o, op, interfere)
      const end = await drive(o, w.deps)
      assert.ok(w.state.fired)
      assert.notEqual(end.kind, 'done')
      assert.equal(w.refused.length, 1)
      const tasks = o.phases[0]!.tasks!
      if (op === 'open') {
        // The refused request opened nothing; the other worker's launch is its own.
        const of = (list: WorkspaceRequest[]) => w.ops(list, 'open').filter(t => t === w.state.task).length
        assert.equal(of(w.performed), of(w.requested) - 1)
        assert.ok(tasks.every(t => t.integration !== 'integrated'))
      } else {
        assert.deepEqual(w.ops(w.performed, 'integrate'), [])
        assert.ok(w.refused[0] instanceof IntegrationDeferred, String(w.refused[0]))
        assert.ok(tasks.every(t => t.integration !== 'integrated' && t.integration !== 'conflict'))
        assert.ok(!o.attempts?.some(a => a.kind === 'integration' && a.status === 'finished'), 'no integration receipt')
        assert.ok(tasks.some(t => t.status === 'done' && t.workspace?.result === 'preview'), 'the worker result stays')
      }
      if (name === 'pause') assert.deepEqual(end, { kind: 'paused', by: 'person' })
      if (name === 'stop') assert.equal(end.kind, 'stopped')
    })
  }
}

test('a refused open is a launch that never started: Resume opens it again and finishes once', async () => {
  for (const name of ['pause', 'stop', 'ownership lost']) {
    const o = planned()
    const w = delayed(o, 'open', waits[name])
    await drive(o, w.deps)
    const task = o.phases[0]!.tasks!.find(t => t.id === w.state.task)!
    if (name !== 'ownership lost') {
      // Pause and Stop put the launch back: no dispatch, folder or attempt for work that never began.
      assert.equal(task.status, 'pending', name)
      assert.equal(task.workspace, undefined)
      assert.ok(!o.attempts?.some(a => a.task === task.id && a.dispatch && a.dispatch === task.dispatch))
    }
    const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
    resume(saved)
    const again = delayed(saved, 'open')
    assert.equal((await drive(saved, again.deps)).kind, 'done', `${name}: ${saved.note}`)
    assert.equal(new Set(again.ops(again.performed, 'integrate')).size, 2)
    assert.equal(again.ops(again.performed, 'integrate').length, 2, 'each task integrated once')
  }
})

test('a revised phase goal never integrates worker results made for the old requirements', async () => {
  const o = planned()
  const w = wired(o, o => { assert.ok(addMessage(o, 'Investigation only: change no files', { goal: true })) })
  const turn = w.deps.runTurn
  const steered: string[] = []
  w.deps.runTurn = async (persona, prompt, opts, current) => {
    if (/^The person who set the goal sent the team/m.test(prompt)) {
      steered.push(prompt)
      return { status: 'done', text: 'Revised.\n\n' + block('steer', { change: true, phases: [{ title: 'Phase', goal: 'Investigate only, change no files' }] }) }
    }
    return turn(persona, prompt, opts, current)
  }
  await drive(o, w.deps)
  assert.equal(steered.length, 1)
  const p = o.phases[0]!
  assert.equal(p.goal, 'Investigate only, change no files')
  assert.deepEqual(w.integrated(), [], 'no stale patch reached the checkout')
  for (const t of p.tasks!) {
    assert.notEqual(t.integration, 'integrated')
    assert.match(t.report ?? '', /requirements changed/)
  }
  // The lead reconciled them in its build turn: the run went on without them.
  assert.equal(o.status, 'done')
})

test('a reply dispatched under an older phase revision fails to the lead instead of integrating', () => {
  for (const isolated of [true, false]) {
    const o = planned()
    const p = o.phases[0]!
    const task = p.tasks![0]!
    task.isolated = isolated
    beginJob(o, { kind: 'work', phase: 0, tasks: [task.id] })
    assert.equal(task.revision, p.revision ?? 0)
    p.revision = (p.revision ?? 0) + 1
    applyTaskReport(o, 0, task.id, 'Changed a.ts')
    if (isolated) {
      assert.equal(task.status, 'failed')
      assert.equal(task.integration, undefined)
      assert.match(task.report!, /requirements changed[\s\S]*Changed a\.ts/)
    } else assert.equal(task.status, 'done')
    const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
    assert.equal(saved.phases[0]!.tasks![0]!.revision, task.revision)
  }
})
