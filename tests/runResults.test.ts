/** What a run made (`app/utils/runResults.ts`), as the desktop and the phone list it. */
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Evidence, Orchestration, Phase } from '../app/types/orchestration.ts'
import { demoOrchestration } from '../app/utils/orchestration.ts'
import { evidenceTitle, phaseChecks, runResults } from '../app/utils/runResults.ts'
import { captureGroups, capturesOf } from '../app/utils/runWorkspace.ts'

const image = (id: string) => ({ id, path: `/a/${id}.png`, name: `${id}.png`, kind: 'image' as const, mime: 'image/png', size: 1 })
const row = (id: string, extra: Partial<Evidence> = {}): Evidence => ({ id, actor: 'lead', at: 10, revision: 0, source: 'agent', summary: `About ${id}`, ...extra })
const phase = (id: string, extra: Partial<Phase> = {}): Phase => ({ id, title: id, goal: 'G', status: 'done', rounds: [], ...extra })
function run(phases: Phase[], extra: Partial<Orchestration> = {}): Orchestration {
  const o = demoOrchestration('/shop')
  return { ...o, phases, status: 'done', summary: 'All in.', ...extra, settings: { ...o.settings, commit: false, ...extra.settings } }
}
const made = (o: Orchestration, only = '') => runResults(o, captureGroups(capturesOf(o)), only)

const first = phase('p1', {
  criteria: [{ id: 'c1', description: 'pnpm test', method: 'test', required: true, result: 'passed' }, { id: 'c2', description: 'Looks right', method: 'manual', required: false, result: 'pending' }],
  tasks: [{ id: 't1', persona: 'w1', title: 'Table', brief: '', status: 'done', report: 'Done.' }, { id: 't2', persona: 'w1', title: 'Types', brief: '', status: 'done', report: 'Done.' }],
  evidence: [
    row('e1', { source: 'tool', criterion: 'c1', command: 'pnpm test', exit: 0, observation: { attempt: 'a', state: 'exited' } }),
    row('e2', { task: 't2' }),
    row('e3', { summary: 'Cart before', file: image('one'), revision: 1 }),
    row('e4', { summary: 'Cart after', file: image('two'), revision: 2 }),
  ],
  changes: { files: ['a.ts', 'b.ts'], patch: '' } as Phase['changes'],
})
const second = phase('p2', { checks: ['It builds', 'It builds'], changes: { files: ['b.ts', 'c.ts'], patch: '' } as Phase['changes'] })

test('all phases, the newest first, and one that has not begun is left out', () => {
  const m = made(run([first, second, phase('p3', { status: 'pending' })]))
  assert.deepEqual(m.phases.map(p => p.id), ['p2', 'p1'])
  assert.deepEqual(m.begun.map(p => p.id), ['p1', 'p2'])
  assert.deepEqual(m.files, ['b.ts', 'c.ts', 'a.ts'])
  assert.equal(m.summary, 'All in.')
})

test('pictures of the same thing stand together, the earlier one first, and are no documents', () => {
  const m = made(run([first, second]))
  assert.deepEqual(m.pictures.map(g => g.map(x => x.title)), [['Cart before', 'Cart after']])
  assert.equal(m.count, 2)
  assert.deepEqual(m.documents.map(x => x.e.id), ['e2'])
  assert.deepEqual(m.tests.map(x => x.e.id), ['e1'])
})

test('a task\'s report that evidence already carries is listed once', () => {
  assert.deepEqual(made(run([first])).reports.map(x => x.task.id), ['t1'])
})

test('only what was seen to pass counts as proven, and an older run\'s checks were only reported', () => {
  const m = made(run([first, second]))
  assert.deepEqual(m.checks.map(c => c.state), ['unverified', 'unverified', 'passed', 'pending'])
  assert.equal(m.proven, 1)
  assert.equal(new Set(m.checks.map(c => c.key)).size, 4, 'the same words twice are two checks')
})

test('one phase shows only its own, without the run\'s last word; an unknown one shows all', () => {
  const o = run([first, second])
  const m = made(o, 'p2')
  assert.deepEqual([m.only?.id, m.summary, m.pictures, m.tests, m.files], ['p2', '', [], [], ['b.ts', 'c.ts']])
  assert.equal(made(o, 'gone').only, undefined)
  assert.equal(made(o, 'gone').phases.length, 2)
  assert.equal(made(run([first], { status: 'running' })).summary, '')
})

test('commits are the phases that moved their branch or were committed', () => {
  const at = (start: string, head?: string) => ({ branch: 'b', base: 'main', start, head }) as Phase['delivery']
  const phases = [phase('moved', { delivery: at('aaa', 'bbb') }), phase('still', { delivery: at('aaa', 'aaa') }), phase('skipped', { skipped: true })]
  assert.deepEqual(made(run(phases)).commits.map(c => [c.phase.id, c.head]), [['moved', 'bbb']])
  const settings = { commit: true } as Orchestration['settings']
  assert.deepEqual(made(run(phases, { settings })).commits.map(c => [c.phase.id, c.head]), [['still', null], ['moved', 'bbb']])
})

test('evidence is called after its file, its task, its criterion or its first line', () => {
  assert.equal(evidenceTitle(first, row('x', { file: { ...image('n'), name: 'notes.md', kind: 'file' } })), 'notes.md')
  assert.equal(evidenceTitle(first, row('x', { task: 't1' })), 'Table')
  assert.equal(evidenceTitle(first, row('x', { criterion: 'c2' })), 'Looks right')
  assert.equal(evidenceTitle(first, row('x', { summary: 'One\nTwo' })), 'One')
  assert.equal(evidenceTitle(first, row('x', { summary: '' })), '')
})

test('a secret in a check is masked', () => {
  const [c] = phaseChecks(phase('p', { checks: ['curl -H "Authorization: Bearer ghp_0123456789abcdefghijABCDEFGHIJ012345"'] }))
  assert.doesNotMatch(c!.text, /ghp_0123/)
})
