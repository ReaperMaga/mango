import test from 'node:test'
import assert from 'node:assert/strict'
import { newOrchestration, newPersona, reviewersOf } from '../app/utils/orchestration.ts'
import { changeRunPersona, patchRun, setRunPush } from '../app/utils/runDraft.ts'

const D = { agent: 'claude' as const, model: 'opus', effort: 'high' }
function paused(path = 'env://h/dev/home/agent/shop') {
  const o = newOrchestration(path, { ...D, mode: 'auto' }, 1000)
  o.goal = 'Build it'
  o.status = 'paused'
  return o
}

test('a paused run takes a title and settings, each in its range', () => {
  const o = paused()
  assert.equal(patchRun(o, { title: 'x'.repeat(300), settings: { reviewRounds: 99, unattended: true, commit: false } }, 2000), true)
  assert.equal(o.title.length, 200)
  assert.ok(o.settings.reviewRounds < 99)
  assert.equal(o.settings.unattended, true)
  assert.equal(o.settings.commit, false)
  assert.equal(o.updatedAt, 2000)
  patchRun(o, { settings: { unattended: false } })
  assert.equal(o.settings.unattended, undefined)
})

test('what was chosen before the start stays as it is, and a running one takes only a title', () => {
  const o = paused()
  patchRun(o, { settings: { workspace: 'isolated', planFirst: true, requireTests: true } })
  assert.equal(o.settings.workspace, 'shared')
  assert.notEqual(o.settings.planFirst, true)
  assert.equal(o.settings.requireTests, true)
  o.status = 'running'
  assert.equal(patchRun(o, { settings: { requireTests: false } }), false)
  assert.equal(o.settings.requireTests, true)
  assert.equal(patchRun(o, { title: 'Named' }), true)
})

test('only a remote project runs in its environment', () => {
  const here = paused('/home/me/shop')
  patchRun(here, { settings: { where: 'environment' } })
  assert.equal(here.settings.where, 'here')
  const there = paused()
  patchRun(there, { settings: { where: 'environment' } })
  assert.equal(there.settings.where, 'environment')
})

test('pushing needs the plan on GitHub and commits, and goes when commits do', () => {
  const o = paused()
  assert.equal(setRunPush(o, true), false)
  o.tracker = { kind: 'github' }
  assert.equal(setRunPush(o, true), true)
  assert.equal(o.tracker.push, true)
  patchRun(o, { settings: { commit: false } })
  assert.equal(o.tracker.push, undefined)
  assert.equal(setRunPush(o, true), false)
})

test('an edited reviewer keeps its own words and a strictness in range', () => {
  const o = paused()
  o.personas.push(newPersona('reviewer', D, 'qa'))
  const { id } = reviewersOf(o)[0]!
  changeRunPersona(o, id, { model: 'sonnet' })
  assert.equal(reviewersOf(o)[0]!.template, 'qa')
  changeRunPersona(o, id, { name: 'Tester', strictness: 5 })
  assert.equal(reviewersOf(o)[0]!.template, undefined)
  assert.equal(reviewersOf(o)[0]!.strictness, 5)
  o.status = 'running'
  assert.equal(changeRunPersona(o, id, { name: 'No' }), false)
})
