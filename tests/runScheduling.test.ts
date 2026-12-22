/**
 * Worker placement (`utils/runTasks.ts` `placements`): which ready tasks start first, on whom, and who holds what a
 * waiting task needs. Pure: no engine, no turns.
 *
 *   node --test tests/runScheduling.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration, Workflow } from '../app/types/orchestration.ts'
import { applyPlan, applyTasks, newOrchestration, parseTasks, startRun } from '../app/utils/orchestration.ts'
import { setWorkerGroups, WORKFLOWS } from '../app/utils/runWorkflow.ts'
import { placements } from '../app/utils/runTasks.ts'
import { enforcesReadOnly, readOnlyRun } from '../app/utils/runCapabilities.ts'

type Spec = { key: string; writes?: string[]; dependsOn?: string[]; resources?: string[] }

function run(specs: Spec[], opts: { workers?: number; agent?: 'codex' | 'claude'; workspace?: 'shared' | 'isolated'; workflow?: Workflow } = {}): Orchestration {
  const model = { agent: opts.agent ?? 'codex' as const, model: 'default' }
  const o = newOrchestration('/app', model)
  o.goal = 'Goal'
  if (opts.workflow) o.workflow = opts.workflow
  assert.ok(setWorkerGroups(o, [{ ...model, id: 'g', count: opts.workers ?? 2 }]))
  o.settings.workspace = opts.workspace ?? 'shared'
  startRun(o)
  applyPlan(o, { phases: [{ title: 'Phase', goal: 'Goal' }] })
  const tasks = parseTasks('```mango-tasks\n' + JSON.stringify({ tasks: specs.map(s => ({ title: s.key, brief: s.key, ...s })) }) + '\n```', o)
  assert.ok(tasks, 'valid split')
  applyTasks(o, 0, tasks!)
  assert.equal(o.phases[0]!.tasks?.length, specs.length)
  return o
}
const keyOf = (o: Orchestration, id: string) => o.phases[0]!.tasks!.find(t => t.id === id)!.key
const started = (o: Orchestration) => [...placements(o, o.phases[0]!, o.phases[0]!.tasks!).reservations.keys()].map(id => keyOf(o, id))
const task = (o: Orchestration, key: string) => o.phases[0]!.tasks!.find(t => t.key === key)!

test('without measurements the longest chain of dependents starts first, then the lead\'s order', () => {
  const o = run([
    { key: 'leaf', writes: ['leaf.ts'] },
    { key: 'root', writes: ['root.ts'] },
    { key: 'mid', writes: ['mid.ts'], dependsOn: ['root'] },
    { key: 'end', writes: ['end.ts'], dependsOn: ['mid'] },
  ], { workers: 1 })
  assert.deepEqual(started(o), ['root'])
})

test('measured durations rank by the time still depending on a task, not by the count of steps', () => {
  // `long` has one dependent that took 50 minutes when it ran before; `short` has two quick ones.
  const o = run([
    { key: 'short', writes: ['s.ts'] },
    { key: 's1', writes: ['s1.ts'], dependsOn: ['short'] },
    { key: 's2', writes: ['s2.ts'], dependsOn: ['s1'] },
    { key: 'long', writes: ['l.ts'] },
    { key: 'l1', writes: ['l1.ts'], dependsOn: ['long'] },
  ], { workers: 1 })
  const min = 60_000
  const measured = (key: string, ms: number) => { const t = task(o, key); t.startedAt = 1; t.endedAt = 1 + ms }
  measured('s1', 2 * min)
  measured('s2', 2 * min)
  measured('l1', 50 * min)
  assert.deepEqual(started(o), ['long'])
  // Without the measurements the deeper chain goes first, as before.
  for (const t of o.phases[0]!.tasks!) { delete t.startedAt; delete t.endedAt }
  assert.deepEqual(started(o), ['short'])
})

test('a waiting task names the task holding its files or its resource', () => {
  const o = run([
    { key: 'a', writes: ['src/app.ts'], resources: ['port:3000'] },
    { key: 'b', writes: ['src/app.ts'] },
    { key: 'c', writes: ['c.ts'], resources: ['port:3000'] },
  ], { workers: 3 })
  const a = task(o, 'a')
  a.status = 'working'
  a.persona = o.personas.find(p => p.role === 'worker')!.id
  const { holders, waits } = placements(o, o.phases[0]!, o.phases[0]!.tasks!)
  assert.equal(waits.get(task(o, 'b').id), 'waitFiles')
  assert.equal(waits.get(task(o, 'c').id), 'waitResource')
  assert.equal(holders.get(task(o, 'b').id), a.id)
  assert.equal(holders.get(task(o, 'c').id), a.id)
})

test('a task without declared writes stays exclusive in a shared folder and is not starved', () => {
  const o = run([
    { key: 'unknown' },
    { key: 'x', writes: ['x.ts'] },
    { key: 'y', writes: ['y.ts'] },
  ], { workers: 2 })
  // Two known writers fill both slots before the unknown one, which needs the folder to itself.
  assert.deepEqual(started(o).sort(), ['x', 'y'])
  for (const key of ['x', 'y']) { task(o, key).status = 'done' }
  assert.deepEqual(started(o), ['unknown'])
  // And it never runs beside anything else.
  task(o, 'x').status = 'working'
  assert.deepEqual(started(o), [])
})

test('enforced read-only investigation runs together without file reservations; anything else does not', () => {
  const flow = structuredClone(WORKFLOWS.find(w => w.readOnly)!)
  const specs = [{ key: 'one' }, { key: 'two' }, { key: 'three', resources: ['db:test'] }, { key: 'four', resources: ['db:test'] }]
  const enforced = run(specs, { workers: 4, workflow: flow })
  assert.ok(readOnlyRun(enforced))
  assert.equal(started(enforced).length, 3, 'shared resources still serialize')
  assert.ok(started(enforced).includes('one') && started(enforced).includes('two'))
  // The same split without enforcement: unknown writes, one at a time.
  const asked = run(specs, { workers: 4, workflow: flow, agent: 'claude' })
  assert.equal(readOnlyRun(asked), false)
  assert.equal(started(asked).length, 1)
  // An ordinary workflow with missing writes is not read-only either, even on Codex.
  const plain = run(specs, { workers: 4 })
  assert.equal(readOnlyRun(plain), false)
  assert.equal(started(plain).length, 1)
  assert.equal(enforcesReadOnly(undefined), false)
})

test('familiarity, then load, picks the worker; one task per worker at a time', () => {
  const o = run([
    { key: 'base', writes: ['base.ts'] },
    { key: 'follow', writes: ['follow.ts'], dependsOn: ['base'] },
    { key: 'other', writes: ['other.ts'] },
  ], { workers: 3 })
  const [w1, w2, w3] = o.personas.filter(p => p.role === 'worker')
  const base = task(o, 'base')
  Object.assign(base, { status: 'done', persona: w2!.id, startedAt: 1, endedAt: 2 })
  // w1 already finished two tasks elsewhere, w3 none.
  o.phases[0]!.tasks!.push(
    { id: 'k-old1', key: 'old1', title: 'old1', brief: 'old1', status: 'done', persona: w1!.id, startedAt: 1, endedAt: 2, writes: ['o1.ts'] },
    { id: 'k-old2', key: 'old2', title: 'old2', brief: 'old2', status: 'done', persona: w1!.id, startedAt: 1, endedAt: 2, writes: ['o2.ts'] },
  )
  const { reservations } = placements(o, o.phases[0]!, o.phases[0]!.tasks!)
  assert.equal(reservations.get(task(o, 'follow').id)?.persona, w2!.id, 'the author of its prerequisite')
  assert.equal(reservations.get(task(o, 'other').id)?.persona, w3!.id, 'the least loaded free worker')
  assert.equal(new Set([...reservations.values()].map(r => r.persona)).size, reservations.size)
})
