import test from 'node:test'
import assert from 'node:assert/strict'
import { demoDraft } from './fixtures/earlierRuns.ts'
import { chatClosed, chatCopy, chatSeat, projectRunOf, sliceRunTitle, teamStands } from '../app/utils/projectRun.ts'
import { chatPart } from '../app/utils/sliceRules.ts'
import { sliceRuns } from './fixtures/sliceRuns.ts'
import type { Orchestration } from '../app/types/orchestration.ts'

const NOW = 1_800_000_000_000
const runs = sliceRuns(NOW)
const team = (status: Orchestration['status'], createdAt: number, more: Partial<Orchestration> = {}): Orchestration =>
  ({ ...demoDraft('/home/you/projects/shop'), status, createdAt, ...more })
const kindOf = (...args: Parameters<typeof projectRunOf>) => projectRunOf(...args)?.kind ?? null

test('a project without a run is at none, and with one kind at that one', () => {
  assert.equal(projectRunOf(null, undefined), null)
  assert.equal(kindOf(team('done', NOW), undefined), 'team')
  assert.equal(kindOf(null, runs.building), 'slices')
  // Until its tab takes it over, a draft of the earlier kind is still what is there.
  assert.equal(kindOf(team('draft', NOW), undefined), 'team')
})

test('an earlier run that works stands before everything, also when it is older', () => {
  const old = team('running', NOW - 9e8)
  for (const run of Object.values(runs)) assert.equal(kindOf(old, run), 'team')
})

test('at rest the newer run stands, and a draft of slices never hides a run', () => {
  const at = runs.done.createdAt
  for (const status of ['paused', 'failed', 'done'] as const) {
    assert.equal(kindOf(team(status, at - 1), runs.done), 'slices')
    assert.equal(kindOf(team(status, at), runs.done), 'slices')
    assert.equal(kindOf(team(status, at + 1), runs.done), 'team')
    assert.equal(kindOf(team(status, at - 1), runs.draft), 'team')
  }
})

test('an earlier draft, or one that is put away, never stands before a run of slices', () => {
  assert.equal(teamStands(team('draft', NOW + 1), runs.building), false)
  assert.equal(kindOf(team('draft', NOW + 1), runs.draft), 'slices')
  assert.equal(teamStands(team('done', NOW + 1, { archived: true }), runs.building), false)
  assert.equal(teamStands(null, null), false)
})

test('a run is called by its plan, before that by how its goal begins, without secrets', () => {
  assert.equal(sliceRunTitle(runs.building), 'Card payments')
  assert.equal(sliceRunTitle(runs.draft), '')
  assert.equal(sliceRunTitle({ title: ' ', goal: '\n Pay by card \nand more' }), 'Pay by card')
  const secret = `ghp_${'a1B2'.repeat(9)}`
  assert.ok(!sliceRunTitle({ title: '', goal: `Use ${secret} to deploy` }).includes(secret))
  assert.ok(!sliceRunTitle({ title: '', goal: 'Sign in with password: hunter22' }).includes('hunter22'))
  // Words about keys and passwords are no secret.
  for (const goal of ['Limit how often one API key may call each endpoint', 'Let people reset their password by email', 'Der API-Schlüssel jedes Kunden läuft nach einem Jahr ab']) assert.equal(sliceRunTitle({ title: '', goal }), goal)
})

test('a chat is the planner\'s, the last look\'s, or a slice\'s builder or reviewer', () => {
  const run = runs.building
  assert.deepEqual(chatSeat(run, 'plan'), { role: 'plan' })
  assert.deepEqual(chatSeat(run, 'last'), { role: 'last' })
  const of = (who: string) => { const s = chatSeat(run, who); return [s.role, 'slice' in s ? s.slice?.title : null] }
  assert.deepEqual(of('charge'), ['builder', 'Charge a saved card'])
  assert.deepEqual(of('charge:review'), ['reviewer', 'Charge a saved card'])
  assert.deepEqual(of('gone:review'), ['reviewer', undefined])
})

test('a chat has a folder only while its copy is there', () => {
  const copy = { path: '/copies/charge', branch: 'mango/charge', from: 'c' }
  const run = { ...runs.building, folders: { charge: copy } }
  assert.equal(chatCopy(run, 'charge'), copy)
  assert.equal(chatCopy(run, 'charge:review'), copy)
  assert.equal(chatCopy(run, 'receipt'), undefined)
  assert.equal(chatCopy(run, 'plan'), undefined)
  assert.equal(chatCopy(run, 'gone'), undefined)
  assert.equal(chatCopy(run, 'constructor'), undefined)
})

test('why nobody writes in a chat: what is over for good comes before who has it now', () => {
  const run = runs.building
  assert.equal(chatClosed(run, 'charge', false), null)
  assert.equal(chatClosed(run, 'plan', false), null)
  assert.equal(chatClosed(run, 'charge', true), 'environment')
  assert.equal(chatClosed(run, 'charge:review', true), 'reviewer')
  assert.equal(chatClosed(run, 'last', false), 'reviewer')
  assert.equal(chatClosed(run, 'save-card', true), 'sliceOver')
  assert.equal(chatClosed(run, 'gone', false), 'sliceOver')
  assert.equal(chatClosed({ ...run, archived: true }, 'plan', false), 'runOver')
})

test('there is a reason exactly where the store lets nobody write', () => {
  for (const [name, run] of Object.entries(runs)) {
    if (run.status === 'draft') continue
    for (const who of ['plan', 'last', 'gone', ...run.slices.flatMap(s => [s.id, `${s.id}:review`])]) {
      assert.equal(chatClosed(run, who, false) === null, chatPart(run, who).writes, `${name} ${who}`)
    }
  }
})
