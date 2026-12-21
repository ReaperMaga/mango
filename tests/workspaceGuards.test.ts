/**
 * The worker workspace session (`utils/workerWorktrees.ts`) against the engine: nothing changes the checkout once the
 * run was paused, stopped, taken over, steered or re-dispatched while an integration waited on its own save.
 *
 *   node --test tests/workspaceGuards.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration, Phase, PhaseTask } from '../app/types/orchestration.ts'
import { addMessage, applyPlan, applyTasks, newOrchestration, normalizeOrchestration, parseTasks, resume, startRun } from '../app/utils/orchestration.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'
import { createControl, drive, type Control, type EngineDeps } from '../app/utils/orchestrationEngine.ts'
import { mockTeamReply } from '../app/utils/mockTeam.ts'
import { IntegrationDeferred, previewWorkspace, workspaceSession, type WorkspaceRequest } from '../app/utils/workerWorktrees.ts'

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
