/**
 * What stands behind a slice, a check and a run (`app/slices/detail.ts`), without the panel that shows it.
 *
 *   node --test tests/slicesDetail.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Check, Slice, SliceRun } from '../app/types/slices.ts'
import { checkDetail, endedOf, outputOf, partsOf, runDetail, shownPath, sliceDetail } from '../app/slices/detail.ts'
import { factsOf, lineOf, needsOf, sliceButtons } from '../app/slices/view.ts'
import { failed, finding, passed, sliceRuns } from './fixtures/sliceRuns.ts'

const NOW = Date.UTC(2026, 4, 12, 10, 0)
const MIN = 60_000
const runs = sliceRuns(NOW)
const TREE = 'b'.repeat(40)
const change = (more: Partial<NonNullable<Slice['change']>> = {}) => ({ commit: '1'.repeat(40), tree: TREE, onto: '3'.repeat(40), shown: '2'.repeat(40), files: [{ path: 'src/a.ts', added: 5, removed: 1, kind: 'changed' as const }, { path: 'src/b.ts', added: 7, removed: 0, kind: 'added' as const }], ...more })
const withSlice = (run: SliceRun, id: string, more: Partial<Slice>): SliceRun => ({ ...run, slices: run.slices.map(s => s.id === id ? { ...s, ...more } : s) })
const withCheck = (run: SliceRun, id: string, more: Partial<Check>): SliceRun => ({ ...run, checks: run.checks.map(c => c.id === id ? { ...c, ...more } : c) })
const states = (run: SliceRun, id: string) => Object.fromEntries(sliceDetail(run, id)!.checks.map(c => [c.id, c.state]))
const DOUBLE = 'pnpm test tests/double.test.ts'

test('nothing here changes the record, and what is gone is null', () => {
  for (const run of Object.values(runs)) {
    const before = JSON.stringify(run)
    runDetail(run)
    for (const s of run.slices) assert.equal(sliceDetail(run, s.id)!.id, s.id)
    for (const c of run.checks) assert.equal(checkDetail(run, c.id)!.id, c.id)
    assert.equal(JSON.stringify(run), before)
    assert.equal(sliceDetail(run, 'gone'), null)
    assert.equal(sliceDetail(run, undefined), null)
    assert.equal(checkDetail(run, 'gone'), null)
  }
})

test('a check of a slice says which run proves it or fails it', () => {
  const run = withSlice(runs.building, 'charge', { change: change(), runs: [failed(DOUBLE, NOW - MIN)] })
  assert.deepEqual(states(run, 'charge'), { saved: 'passed', double: 'failed' })
  const double = sliceDetail(run, 'charge')!.checks.find(c => c.id === 'double')!
  assert.deepEqual([double.dot, double.run?.at, double.old], ['error', NOW - MIN, undefined])
  // On what was there before the last commit it says little.
  const older = sliceDetail(withSlice(run, 'charge', { change: change({ tree: 'f'.repeat(40) }) }), 'charge')!.checks.find(c => c.id === 'double')!
  assert.deepEqual([older.dot, older.old], ['idle', true])
})

test('a check has not run yet, is due with another slice, or waits for somebody to look', () => {
  assert.equal(states(runs.building, 'charge').double, 'open')
  const shared = withSlice(runs.building, 'history', { checks: ['double'] })
  const double = sliceDetail(shared, 'charge')!.checks.find(c => c.id === 'double')!
  assert.deepEqual([double.state, double.with], ['later', ['Payment history']])
  assert.deepEqual(states(runs.building, 'receipt'), { vat: 'look' })
  assert.deepEqual(states(withCheck(runs.building, 'vat', { state: 'failed', said: 'It is missing' }), 'receipt'), { vat: 'wrong' })
  assert.deepEqual(states(runs.done, 'receipt'), { vat: 'looked' })
  assert.deepEqual(states(runs.branch, 'charge'), { saved: 'passed', double: 'accepted' })
})

test('the project’s commands on a slice, what failed first', () => {
  const run = withSlice(runs.building, 'charge', {
    change: change(), setup: passed('pnpm install', NOW - 9 * MIN),
    runs: [passed('pnpm typecheck', NOW - MIN, { tree: TREE }), failed('pnpm test', NOW - MIN), failed(DOUBLE, NOW - MIN)],
  })
  const rows = sliceDetail(run, 'charge')!.commands
  assert.deepEqual(rows.map(r => [r.command, r.kind]), [['pnpm test', 'project'], ['pnpm install', 'setup'], ['pnpm typecheck', 'project']])
  // Something proven earlier has to stay true.
  const kept = sliceDetail(withSlice(runs.building, 'receipt', { runs: [failed('pnpm test tests/pay.test.ts', NOW)] }), 'receipt')!.commands[0]!
  assert.deepEqual([kept.kind, kept.text], ['kept', 'A customer pays with a saved card'])
})

test('what else there is about a slice: a few rows, and the rest behind one', () => {
  const parts = (run: SliceRun, id: string, chats?: number) => { const { front, rest } = partsOf(sliceDetail(run, id)!, chats); return [front.join(' '), rest.join(' ')] }
  const bare = withSlice(runs.building, 'charge', { change: null, reviews: [], runs: [], pictures: [], did: '', setup: undefined })
  // One thing needs no row that only leads to it.
  assert.deepEqual(parts(bare, 'charge', 0), ['told', ''])
  const full = withSlice(runs.building, 'charge', { change: change(), did: 'It is there.', runs: [passed('pnpm typecheck', NOW - MIN, { tree: TREE })] })
  const [front, rest] = parts(full, 'charge', 2)
  assert.match(front!, /files( pictures)? chats$/)
  assert.equal(rest, 'did commands told')
  // What failed is in front of everything, never behind that row.
  const broke = parts(withSlice(full, 'charge', { runs: [failed('pnpm typecheck', NOW - MIN, { tree: TREE })] }), 'charge', 2)
  assert.match(broke[0]!, /^commands /)
  assert.equal(broke[1], 'did told')
})

test('findings: open before settled, serious before minor', () => {
  const run = withSlice(runs.building, 'charge', { reviews: [
    { id: 'r1', at: NOW - 9 * MIN, tree: TREE, onto: 'c0', said: 'One.', findings: [finding('a', 'fixed', { state: 'fixed' }), finding('b', 'minor', { severity: 'minor' })] },
    { id: 'r2', at: NOW - MIN, tree: TREE, onto: 'c0', said: 'Two.', findings: [finding('c', 'disputed', { state: 'disputed' }), finding('d', 'dismissed', { state: 'dismissed' })] },
  ] })
  const d = sliceDetail(run, 'charge')!
  assert.deepEqual(d.findings.map(f => [f.finding.id, f.open, f.round, f.canDismiss]), [['c', true, 2, true], ['b', true, 1, false], ['d', false, 2, false], ['a', false, 1, false]])
  // Another slice has put one right after this one had landed.
  const later: SliceRun = { ...runs.done, slices: [...runs.done.slices, { ...runs.done.slices[0]!, id: 'mend', mends: [{ slice: 'history', finding: 'm1' }] }] }
  const rows = (run: SliceRun) => sliceDetail(run, 'history')!.findings.map(f => [f.finding.id, f.finding.state, f.open])
  assert.deepEqual(rows(later), [['m2', 'open', true], ['m1', 'fixed', false]])
  assert.deepEqual(rows({ ...later, slices: later.slices.map(s => s.id === 'mend' ? { ...s, state: 'building', landed: undefined } : s) }), [['m1', 'open', true], ['m2', 'open', true]], 'not before it has landed')
  assert.deepEqual(d.reviewed, { at: NOW - MIN, said: 'Two.', rounds: 2 })
})

test('problems: what is still there, and what is over with who said so', () => {
  const run = withSlice(runs.building, 'charge', { change: change(), reviews: [
    { id: 'r1', at: NOW - 9 * MIN, tree: TREE, onto: 'c0', said: '', findings: [
      finding('a', 'fixed', { state: 'fixed' }), finding('b', 'let through', { state: 'accepted' }), finding('c', 'open'), finding('d', 'none, says the person', { state: 'dismissed', by: 'person' }),
      finding('e', 'none, says the review', { state: 'dismissed', by: 'reviewer' }), finding('f', 'none, of an older build', { state: 'dismissed' }), finding('g', 'small', { severity: 'minor' }),
    ] },
  ] })
  const d = sliceDetail(run, 'charge')!
  assert.deepEqual(d.problems.map(f => f.finding.id), ['c', 'g', 'b'])
  assert.deepEqual(d.over.map(f => [f.finding.id, f.noneBy]), [['a', undefined], ['d', 'person'], ['e', 'reviewer'], ['f', undefined]])
  assert.equal(d.problems.length + d.over.length, d.findings.length)
  assert.deepEqual(d.counts, { fixed: 1, none: 3, files: 2, chats: 2 })
})

test('the run: what the reviews found in all, and what is left in which slice', () => {
  const { found, checks, events } = runDetail(runs.done)
  assert.deepEqual([found.fixed, found.none], [2, 0])
  assert.deepEqual(found.left.map(l => [l.slice.id, l.row.finding.id]), [['history', 'm1'], ['history', 'm2']])
  assert.equal(checks.length, runs.done.checks.length)
  assert.equal(events[0]!.event.kind, 'done')
  // What a builder is still at stands with its slice.
  assert.deepEqual(sliceDetail(runs.building, 'charge')!.problems.map(p => p.finding.id), ['f1', 'f2'])
  assert.deepEqual(runDetail(runs.building).found.left, [])
  // One slice more puts one right: it counts as fixed everywhere.
  const mended: SliceRun = { ...runs.done, slices: [...runs.done.slices, { ...runs.done.slices[0]!, id: 'mend', mends: [{ slice: 'history', finding: 'm1' }] }] }
  assert.deepEqual([runDetail(mended).found.fixed, runDetail(mended).found.left.map(l => l.row.finding.id)], [3, ['m2']])
  assert.equal(factsOf(mended, NOW).fixed, 3)
})

test('a finding counts as fixed only when the slice that was to put it right left nothing behind', () => {
  const landed = runs.done.slices[0]!
  const review = (...findings: ReturnType<typeof finding>[]) => ({ id: 'r9', at: NOW, tree: TREE, onto: 'c0', said: '', findings })
  const mend = (id: string, of: string, more: Partial<Slice> = {}): Slice => ({ ...landed, id, reviews: [review()], mends: [{ slice: of, finding: of === 'history' ? 'm1' : 'x' }], ...more })
  const state = (...menders: Slice[]) => sliceDetail({ ...runs.done, slices: [...runs.done.slices, ...menders] }, 'history')!.findings.find(f => f.finding.id === 'm1')!.finding.state
  assert.equal(state(mend('a', 'history')), 'fixed')
  assert.equal(state(mend('a', 'history', { reviews: [review(finding('x', 'Still slow', { severity: 'minor' }))] })), 'open', 'its reviewer still sees something')
  assert.equal(state(mend('a', 'history', { reviews: [review(finding('x', 'Still slow', { state: 'accepted' }))] })), 'open', 'and the person let that pass')
  // Nothing was changed for it: only the person can say that this is fine.
  assert.equal(state(mend('a', 'history', { landed: undefined, accepted: { at: NOW, reason: 'empty', what: [] } })), 'dismissed')
  assert.equal(state(mend('a', 'history', { landed: undefined })), 'open')
  // What the first one left behind, a second one put right.
  const first = mend('a', 'history', { reviews: [review(finding('x', 'Still slow', { severity: 'minor' }))] })
  assert.equal(state(first, mend('b', 'a')), 'fixed')
  assert.equal(state(first, mend('b', 'a', { reviews: [review(finding('x', 'Slow all the same', { severity: 'minor' }))], mends: [{ slice: 'a', finding: 'x' }, { slice: 'b', finding: 'x' }] })), 'open', 'and no circle')
})

test('the change is shown from what landed, else from its own commit', () => {
  assert.equal(sliceDetail(runs.building, 'charge')!.change, null)
  const own = sliceDetail(withSlice(runs.building, 'charge', { change: change({ left: ['.env'] }) }), 'charge')!.change!
  assert.deepEqual([own.commit, own.landed, own.added, own.removed, own.left], ['2'.repeat(40), false, 12, 1, ['.env']])
  const landed = sliceDetail(withSlice(runs.building, 'save-card', { change: change() }), 'save-card')!.change!
  assert.deepEqual([landed.commit, landed.landed], ['c'.repeat(40), true])
})

test('a check: what its last run was on', () => {
  const before = checkDetail(runs.plan, 'double')!
  assert.deepEqual([before.on, before.trouble, before.slices.map(s => s.id)], ['before', null, ['charge']])
  const tried = checkDetail(withSlice(runs.building, 'charge', { runs: [failed(DOUBLE, NOW)] }), 'double')!
  assert.deepEqual([tried.on, tried.slice, tried.run?.at], ['slice', { id: 'charge', title: 'Charge a saved card' }, NOW])
  assert.equal(checkDetail(runs.building, 'saved')!.on, 'landed')
  assert.equal(checkDetail(runs.questions, 'declined')!.trouble, 'proves-nothing')
})

test('a check the person looks at: only once all of it has landed, and never in an earlier run', () => {
  const labels = (run: SliceRun) => checkDetail(run, 'vat')!.buttons.map(b => b.label)
  assert.deepEqual(labels(runs.building), [])
  assert.deepEqual(labels(runs.look), ['right', 'wrong'])
  assert.equal(checkDetail(runs.look, 'vat')!.pictures.length, 2)
  // Who has said yes may still find something.
  assert.deepEqual(labels(runs.done), ['wrong'])
  assert.deepEqual(labels({ ...runs.look, archived: true }), [])
  // Also where a command passed.
  assert.deepEqual(checkDetail(runs.look, 'double')!.buttons.map(b => b.label), ['wrong'])
  assert.deepEqual(checkDetail(runs.building, 'double')!.buttons, [])
})

test('a check whose command proved nothing says so until there is a better one', () => {
  const of = (run: SliceRun, how: Partial<SliceRun['checks'][number]>) => {
    const now = { ...run, checks: run.checks.map(c => c.id === 'double' ? { ...c, state: 'open' as const, command: null, run: undefined, hollow: DOUBLE, ...how } : c) }
    return [checkDetail(now, 'double')!.hollow, checkDetail(now, 'double')!.row.proof.code, sliceDetail(now, 'charge')!.checks.find(c => c.id === 'double')!.state, checkDetail(now, 'double')!.buttons.map(b => b.label)]
  }
  // Its builder is asked for one while it builds. What landed without one, the person looks at.
  assert.deepEqual(of(runs.building, {}), [DOUBLE, 'open', 'open', []])
  assert.deepEqual(of(runs.look, {}), [DOUBLE, 'look', 'look', ['right', 'wrong']])
  assert.deepEqual(of(runs.building, { command: 'pnpm test better' }), [undefined, 'open', 'open', []])
  assert.deepEqual(of(runs.look, { state: 'passed' }), [undefined, 'looked', 'looked', ['wrong']])
})

test('the run: commands with their newest result, wherever it was', () => {
  const run = withSlice(runs.building, 'charge', { runs: [failed('pnpm test', NOW)] })
  const d = runDetail(run)
  assert.deepEqual(d.commands.map(c => [c.command, c.kind, c.on?.id]), [['pnpm install', 'setup', undefined], ['pnpm typecheck', 'project', undefined], ['pnpm test', 'project', 'charge']])
  assert.deepEqual([d.target, d.canSet, d.plannerIsBuilder], [{ branch: 'main', own: false }, true, true])
  assert.equal(runDetail(runs.done).canSet, false)
  assert.equal(runDetail(runs.questions).commands.at(-1)!.broken, true)
  assert.deepEqual([endedOf(passed('x', 0)), endedOf(failed('x', 0)), endedOf(failed('x', 0, { code: null, stopped: 'time' }))], ['passed', 'failed', 'time'])
})

test('what was said, newest first, each answer with what it answers', () => {
  const at = (n: number) => NOW - n * MIN
  const run: SliceRun = { ...runs.building, notes: [
    { id: '1', at: at(9), by: 'person', text: 'One', taken: at(8) },
    { id: '2', at: at(8.5), by: 'person', text: 'Two', taken: at(8) },
    { id: '3', at: at(8.2), by: 'person', text: 'For the receipt', slice: 'receipt', taken: at(8) },
    { id: '4', at: at(8), by: 'planner', text: 'Both done.' },
    { id: '5', at: at(7), by: 'person', text: 'Not read yet' },
    { id: '6', at: at(6), by: 'planner', text: 'Something else.' },
  ] }
  assert.deepEqual(runDetail(run).talks.map(t => [t.said.map(n => n.id).join(), t.answer?.id, t.slice?.id]),
    [['', '6', undefined], ['5', undefined, undefined], ['1,2', '4', undefined], ['3', undefined, 'receipt']])
  assert.deepEqual(sliceDetail(run, 'receipt')!.words.map(n => n.id), ['3'])
})

test('an earlier run is only looked at', () => {
  for (const [name, run] of Object.entries(runs)) {
    const old = { ...run, archived: true }
    assert.deepEqual(needsOf(old, ['charge']), [], name)
    for (const s of old.slices) assert.ok(sliceButtons(old, s).every(b => b.does.do === 'chat'), name)
    assert.equal(lineOf(old).tone, undefined, name)
    for (const s of old.slices) {
      const d = sliceDetail(old, s.id)!
      assert.ok(!d.needs && d.row.dot !== 'waiting' && !d.findings.some(f => f.canDismiss), `${name} ${s.id}`)
    }
  }
  assert.deepEqual(lineOf({ ...runs.aside, archived: true }).says, { code: 'working', landed: 1, slices: 5 })
})

test('output and file names are only text', () => {
  const out = outputOf(failed('x', 0, { output: '\u001b[31mred\u001b[0m\r\n\u001b]0;title\u0007two\u202e\n\n' }), 5)
  assert.deepEqual(out, { all: 'red\ntwo', end: null })
  const long = outputOf(failed('x', 0, { output: Array.from({ length: 400 }, (_, i) => `line ${i}`).join('\n') }), 3)
  assert.equal(long.end, 'line 397\nline 398\nline 399')
  assert.deepEqual(outputOf(passed('x', 0, { output: '' }), 3), { all: '', end: null })
  assert.equal(shownPath('src/a\u202egnp.ts\n'), 'src/a\ufffdgnp.ts\ufffd')
})
