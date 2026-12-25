import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import { MAX_TEAM, newOrchestration, reviewersOf, workersOf } from '../app/utils/orchestration.ts'
import {
  addRunPersona, applyRunDefaults, changeRunPersona, moveReviewer, moveRunPersona, patchRun, removeRunPersona, setRunDefaults, setRunPush, setRunTracker,
  slotGroups, withoutWorker, withWorker, withWorkerOn, workerSlots,
} from '../app/utils/runDraft.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'

const D = { agent: 'claude' as const, model: 'opus', effort: 'high' }
const draft = (path = 'env://h/dev/home/agent/shop') => newOrchestration(path, { ...D, mode: 'auto' }, 1000)
const ids = () => { let n = 0; return () => `group-${++n}` }
const none = () => { throw new Error('the run has defaults') }
const names = (o: Orchestration) => reviewersOf(o).map(p => p.name)

test('a draft takes a title, a goal and settings; a goal drops the policy read from the old one', () => {
  const o = draft()
  o.policy = {} as Orchestration['policy']
  assert.equal(patchRun(o, { title: 'x'.repeat(300), goal: 'Build it', settings: { reviewRounds: 99, unattended: true, planFirst: true, commit: false } }, 2000), true)
  assert.equal(o.title.length, 200)
  assert.equal(o.goal, 'Build it')
  assert.equal(o.policy, undefined)
  assert.ok(o.settings.reviewRounds < 99)
  assert.equal(o.settings.unattended, true)
  assert.equal(o.settings.planFirst, true)
  assert.equal(o.settings.commit, false)
  assert.equal(o.updatedAt, 2000)
  patchRun(o, { settings: { unattended: false } })
  assert.equal(o.settings.unattended, undefined)
})

test('what is chosen before the start stays as it is on a paused run, and a running one takes only a title', () => {
  const o = draft()
  o.goal = 'Build it'
  o.status = 'paused'
  patchRun(o, { goal: 'Something else', settings: { workspace: 'isolated', planFirst: true, requireTests: true } })
  assert.equal(o.goal, 'Build it')
  assert.equal(o.settings.workspace, 'shared')
  assert.notEqual(o.settings.planFirst, true)
  assert.equal(o.settings.requireTests, true)
  o.status = 'running'
  assert.equal(patchRun(o, { settings: { requireTests: false } }), false)
  assert.equal(o.settings.requireTests, true)
  assert.equal(patchRun(o, { title: 'Named' }), true)
})

test('only a remote project runs in its environment', () => {
  const here = draft('/home/me/shop')
  patchRun(here, { settings: { where: 'environment' } })
  assert.equal(here.settings.where, 'here')
  const there = draft()
  patchRun(there, { settings: { where: 'environment' } })
  assert.equal(there.settings.where, 'environment')
})

test('pushing needs the plan on GitHub and commits, and goes when commits do', () => {
  const o = draft()
  assert.equal(setRunPush(o, true), false)
  assert.equal(setRunTracker(o, true), true)
  assert.equal(setRunPush(o, true), true)
  assert.equal(o.tracker?.push, true)
  patchRun(o, { settings: { commit: false } })
  assert.equal(o.tracker?.push, undefined)
  assert.equal(setRunPush(o, true), false)
  setRunTracker(o, false)
  assert.equal(o.tracker, undefined)
})

test('reviewers are added on the defaults, up to the limit, and never a second lead', () => {
  const o = draft()
  setRunDefaults(o, { agent: 'codex', model: 'gpt-5.5', effort: 'medium' })
  const p = addRunPersona(o, 'reviewer', 'security', none)!
  assert.deepEqual([p.agent, p.model, p.effort, p.template, p.strictness], ['codex', 'gpt-5.5', 'medium', 'security', 4])
  assert.equal(addRunPersona(o, 'lead', 'lead', none), null)
  assert.equal(addRunPersona(o, 'worker', undefined, none), null)
  for (let i = 0; i < 20; i++) addRunPersona(o, 'reviewer', undefined, none)
  assert.equal(reviewersOf(o).length, MAX_TEAM - 1)
})

test('an edited reviewer keeps its own words, a strictness in range, and its role', () => {
  const o = draft()
  const { id } = addRunPersona(o, 'reviewer', 'qa', none)!
  changeRunPersona(o, id, { model: 'sonnet' })
  assert.equal(reviewersOf(o)[0]!.template, 'qa')
  changeRunPersona(o, id, { name: 'Tester', strictness: 5 })
  assert.equal(reviewersOf(o)[0]!.template, undefined)
  assert.equal(reviewersOf(o)[0]!.strictness, 5)
  assert.equal(changeRunPersona(o, id, { role: 'worker' }), false)
  o.status = 'running'
  assert.equal(changeRunPersona(o, id, { name: 'No' }), false)
})

test('reviewers move among themselves and are removed; the lead stays', () => {
  const o = draft()
  for (const name of ['A', 'B', 'C']) addRunPersona(o, 'reviewer', undefined, none)!.name = name
  const [a, , c] = reviewersOf(o)
  assert.equal(moveReviewer(o, a!.id, -1), false)
  assert.equal(moveReviewer(o, a!.id, 1), true)
  assert.deepEqual(names(o), ['B', 'A', 'C'])
  assert.equal(moveReviewer(o, c!.id, 1), false)
  assert.equal(moveRunPersona(o, c!.id, 1), true)
  assert.deepEqual(names(o), ['C', 'B', 'A'])
  assert.equal(removeRunPersona(o, a!.id), true)
  assert.deepEqual(names(o), ['C', 'B'])
  assert.equal(removeRunPersona(o, o.personas.find(p => p.role === 'lead')!.id), false)
})

test('workers are slots: neighbours on one model are one group, a split takes a new id', () => {
  const o = draft()
  const id = ids()
  for (let i = 0; i < 3; i++) setWorkerGroups(o, withWorker(o, id))
  assert.equal(o.workerGroups!.length, 1)
  assert.equal(o.workerGroups![0]!.count, 3)
  const first = o.workerGroups![0]!.id

  setWorkerGroups(o, withWorkerOn(o, 1, { agent: 'codex', model: 'gpt-5.5', effort: null }, id))
  assert.deepEqual(o.workerGroups!.map(g => [g.agent, g.count]), [['claude', 1], ['codex', 1], ['claude', 1]])
  assert.equal(o.workerGroups![0]!.id, first)
  assert.equal(new Set(o.workerGroups!.map(g => g.id)).size, 3)
  assert.equal(workersOf(o).length, 3)

  setWorkerGroups(o, withoutWorker(o, 1, id))
  assert.deepEqual(o.workerGroups!.map(g => [g.id, g.count]), [[first, 2]])
  assert.deepEqual(slotGroups(workerSlots(o.workerGroups), id), o.workerGroups)
})

test('"Apply to all" puts the whole team on the defaults', () => {
  const o = draft()
  setWorkerGroups(o, withWorker(o, ids()))
  addRunPersona(o, 'reviewer', 'qa', none)
  setRunDefaults(o, { agent: 'opencode', model: 'default' })
  assert.equal(applyRunDefaults(o), true)
  assert.ok(o.personas.every(p => p.agent === 'opencode' && p.model === 'default' && p.effort === null))
  assert.equal(o.workerGroups![0]!.agent, 'opencode')
})
