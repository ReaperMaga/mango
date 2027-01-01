/**
 * What a run of slices shows (`app/slices/view.ts`) and says (`app/slices/words.ts`), without the page.
 *
 *   node --test tests/slicesView.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { i18n } from '../app/i18n/index.ts'
import type { AsideReason, SliceRun } from '../app/types/slices.ts'
import {
  branchFrom, changedAnswers, checkRows, checkTrouble, dropButton, eventRows, factsOf, headlineOf, isLoud, isReworking, landedOn, lineOf, lookButtons, mayFollow, needsOf, newId,
  projectTroubles, rowsOf, setupProblem, sliceButtons, stageOf, talkOf, underOf, validBranch, wholeOf, workOf, type Need,
} from '../app/slices/view.ts'
import { findingsLeft } from '../app/slices/record.ts'
import { questionsOf, typedTo } from '../app/slices/questions.ts'
import { plain, sliceWords } from '../app/slices/words.ts'
import { check, failed, finding, passed, sliceRuns } from './fixtures/sliceRuns.ts'

const NOW = Date.UTC(2026, 4, 12, 10, 0)
const runs = sliceRuns(NOW)
const MIN = 60_000
const labels = (n: Need | undefined) => n?.buttons.map(b => b.label)
const DOUBLE = runs.look.checks.find(c => c.id === 'double')!.command!
/** A run that waits only for the person, with one check as it is given and the others proven. */
const waits = (id: string, how: Partial<SliceRun['checks'][number]>, more: Partial<SliceRun> = {}): SliceRun =>
  ({ ...runs.look, checks: runs.look.checks.map(c => ({ ...c, state: 'passed' as const, ...(c.id === id ? how : {}) })), ...more })
/** Its plan waits for the person once more, while its slices are at work. */
const planWaits = (run: SliceRun, more: Partial<SliceRun> = {}): SliceRun =>
  ({ ...run, settings: { ...run.settings, mode: 'ask' }, plan: { ...run.plan!, approvedAt: undefined }, ...more })
const LOOKS = {
  fails: waits('double', { state: 'failed', run: failed(DOUBLE, NOW) }),
  wrong: waits('vat', { state: 'failed', said: 'Too small' }),
  noSetup: waits('double', { state: 'open', run: undefined }, { setup: 'pnpm install', setupRun: failed('pnpm install', NOW) }),
}
const setAside = (reason: AsideReason, more: Partial<SliceRun['slices'][number]> = {}): SliceRun => ({
  ...runs.building, slices: runs.building.slices.map(s => s.id === 'charge' ? { ...s, state: 'aside' as const, now: undefined, aside: { reason, at: NOW, back: 'building' as const }, ...more } : s),
})

test('each state belongs to one stage of the page', () => {
  const stages = Object.fromEntries(Object.entries(runs).map(([name, run]) => [name, stageOf(run)]))
  assert.deepEqual(stages, {
    draft: 'setup', written: 'setup', planning: 'planning', trying: 'plan', plan: 'plan', questions: 'plan', changing: 'plan', replanned: 'plan',
    building: 'build', talking: 'build', approval: 'build', aside: 'build', checks: 'build', limit: 'build', signin: 'build', look: 'build',
    failed: 'planning', folder: 'build', paused: 'build', done: 'done', branch: 'done', large: 'build',
  })
})

test('where the run is, in a word', () => {
  const at = (run: SliceRun, asking: string[] = [], busy?: string) => headlineOf(run, needsOf(run, asking), busy).says.code
  assert.deepEqual([at(runs.planning), at(runs.trying), at(runs.plan), at(runs.changing), at(runs.building)], ['planning', 'trying', 'ready', 'changing', 'working'])
  assert.deepEqual([at(runs.building, [], 'pausing'), at(runs.approval, ['charge']), at(runs.signin), at(runs.limit)], ['pausing', 'working', 'needs', 'working'])
  assert.deepEqual([at(runs.paused), at(runs.done), at(runs.branch)], ['paused', 'done', 'doneOpen'])
  // It only waits for time: that is no matter of the person.
  assert.equal(at({ ...runs.limit, status: 'waiting', rest: undefined }), 'held')
})

test('a run in one line, for every state', () => {
  const t = i18n.global.t as (key: string, values?: object, options?: object) => string
  const words = (locale: string) => sliceWords({ t: (key, values = {}, count) => t(key, values, { locale, ...(count === undefined ? {} : { plural: count }) }), locale: () => locale, model: c => c.model })
  const en = words('en')
  const of = (run: SliceRun, asking: string[] = [], busy?: string) => { const l = lineOf(run, asking, busy); return [l.dot, l.tone, en.line(l, NOW)] }
  assert.deepEqual(Object.fromEntries(Object.entries(runs).map(([name, run]) => [name, of(run)])), {
    draft: ['idle', undefined, 'Draft'], written: ['idle', undefined, 'Draft'], planning: ['running', 'run', 'Planning'], trying: ['running', 'run', 'Trying the tests'],
    plan: ['waiting', 'wait', 'Plan ready'], questions: ['waiting', 'wait', 'Plan ready'], changing: ['running', 'run', 'Changing the plan'],
    replanned: ['waiting', 'wait', 'Plan ready'],
    building: ['running', 'run', '1 of 5 done'], talking: ['running', 'run', '1 of 5 done'], approval: ['running', 'run', '1 of 5 done'],
    aside: ['waiting', 'wait', 'Needs you · 2'], checks: ['waiting', 'wait', 'Needs you · 2'], limit: ['running', 'run', '1 of 5 done'],
    signin: ['waiting', 'wait', 'Needs you'], look: ['waiting', 'wait', 'Needs you'], failed: ['waiting', 'wait', 'Needs you'], folder: ['waiting', 'wait', 'Needs you'],
    paused: ['idle', undefined, 'Paused'], done: ['done', undefined, 'Done · 4m ago'], branch: ['idle', undefined, 'Not all proven · 4m ago'], large: ['waiting', 'wait', 'Needs you'],
  })
  assert.deepEqual(of(runs.approval, ['charge']), ['waiting', 'wait', 'Needs you'])
  assert.deepEqual(of(runs.aside, [], 'pausing'), ['running', 'run', 'Pausing'])
  assert.deepEqual(of({ ...runs.building, now: { doing: 'last', at: NOW } }), ['running', 'run', 'Last look'])
  // Stopped is what the person did, and more than a pause: what the agents were at is lost.
  for (const reason of ['person', 'stopped', 'closed', 'gone'] as const) assert.deepEqual(of({ ...runs.aside, status: 'paused', rest: { reason, at: NOW } }), ['idle', undefined, reason === 'stopped' ? 'Stopped' : 'Paused'])
  // Held: nothing goes on until the limit is over. While another slice is at work, it is at work.
  const held: SliceRun = { ...runs.limit, slices: runs.limit.slices.map(s => ({ ...s, now: undefined })) }
  assert.deepEqual(of(held), ['idle', undefined, 'Waits for Claude Code'])
  assert.equal(headlineOf(held, needsOf(held)).says.code, 'held')
  for (const locale of ['en', 'de', 'ru']) for (const [name, run] of Object.entries(runs)) for (const busy of [undefined, 'starting', 'pausing', 'stopping']) {
    const said = words(locale).line(lineOf(run, [], busy), NOW)
    assert.ok(said && said.length <= 36 && !/slices\.|[{}|]/.test(said), `${locale} ${name}: ${said}`)
  }
})

test('another answer changes the plan, and it is being changed until the planner has taken it', () => {
  const run = runs.questions
  assert.equal(changedAnswers(run, {}), false)
  assert.equal(changedAnswers(run, { q1: 'Stripe, as for one-off payments' }), false)
  assert.equal(changedAnswers(run, { q1: 'Adyen' }), true)
  assert.equal(isReworking(run), false)
  const answered: SliceRun = { ...run, status: 'running', rest: undefined, plan: { ...run.plan!, questions: run.plan!.questions.map((q, i) => i ? q : { ...q, answer: 'Adyen' }) } }
  assert.equal(isReworking(answered), true)
  // Words while slices are built change what comes, not the page.
  const said: SliceRun = { ...runs.building, notes: [{ id: 'n', at: NOW, by: 'person', text: 'And refunds' }] }
  assert.equal(isReworking(said), false)
})

const row = (run: SliceRun, id: string, asking: string[] = []) => rowsOf(run, asking).find(r => r.id === id)!

test('slices keep the plan’s order, whatever they are at', () => {
  const order = runs.building.slices.map(s => s.id)
  for (const run of [runs.building, runs.aside, runs.checks, runs.paused, runs.done]) assert.deepEqual(rowsOf(run).map(r => r.id), order, run.id)
  assert.deepEqual(rowsOf(runs.building).map(r => [r.id, r.group, r.dot]), [
    ['save-card', 'landed', 'done'], ['charge', 'work', 'running'], ['declined', 'next', 'idle'], ['receipt', 'work', 'running'], ['history', 'next', 'idle'],
  ])
  assert.deepEqual(row(runs.building, 'receipt', ['receipt']), { id: 'receipt', title: 'VAT on receipts', group: 'needs', dot: 'waiting', does: { code: 'asks' } })
  assert.equal(row(runs.building, 'charge', ['charge:review']).group, 'needs')
})

test('a slice that is stuck says why in its row', () => {
  assert.deepEqual(['charge', 'receipt'].map(id => [row(runs.aside, id).dot, row(runs.aside, id).does]), [['waiting', { code: 'stuck', reason: 'findings' }], ['waiting', { code: 'stuck', reason: 'question' }]])
  assert.deepEqual(row({ ...runs.aside, archived: true }, 'charge').does, { code: 'aside' }, 'an earlier run wants nothing any more')
})

test('a slice that could go on says what it waits for', () => {
  const at = (id: string, how: Partial<SliceRun['slices'][number]>, more: Partial<SliceRun> = {}): SliceRun =>
    ({ ...runs.building, ...more, slices: runs.building.slices.map(s => s.id === id ? { ...s, now: undefined, ...how } : s) })
  const atOnce = (n: number) => ({ settings: { ...runs.building.settings, atOnce: n } })
  // Commands and landings go one at a time; another's builder or review holds nobody up there.
  const beside = (doing: 'land' | 'command' | 'review' | 'build'): SliceRun => {
    const run = at('charge', { state: 'merging' })
    return { ...run, slices: run.slices.map(s => s.id === 'receipt' ? { ...s, now: { doing, at: NOW } } : s) }
  }
  for (const doing of ['land', 'command'] as const) assert.deepEqual(row(beside(doing), 'charge').does, { code: 'behind', title: 'VAT on receipts' }, doing)
  for (const doing of ['review', 'build'] as const) assert.deepEqual(row(beside(doing), 'charge').does, { code: 'turn' }, doing)
  assert.deepEqual(row(at('charge', { state: 'building', why: 'build' }, atOnce(3)), 'charge').does, { code: 'turn' })
  const full = at('charge', { state: 'building', why: 'build' }, atOnce(1))
  full.slices = full.slices.map(s => s.id === 'receipt' ? { ...s, now: { doing: 'build', at: NOW } } : s)
  assert.deepEqual(row(full, 'charge').does, { code: 'full' })
})

test('nothing is at work in a run that rests', () => {
  for (const run of [runs.paused, runs.signin, runs.folder]) assert.ok(rowsOf(run).every(r => r.dot !== 'running' && r.since === undefined), run.id)
  assert.equal(row(runs.paused, 'charge').does.code, 'paused')
  // Nor does it say that something goes on: it waits for the person, or for the agent they have to sign in.
  assert.deepEqual(['charge', 'receipt'].map(id => row(runs.folder, id).does.code), ['paused', 'paused'])
  assert.deepEqual(['charge', 'receipt', 'history'].map(id => row(runs.signin, id).does.code), ['held', 'held', 'after'])
  assert.deepEqual(row(runs.limit, 'charge').does, { code: 'held', agent: 'claude', reason: 'limit' })
})

test('everything that is set aside has a way out', () => {
  const first = (reason: AsideReason, more = {}) => labels(needsOf(setAside(reason, more))[0])
  assert.deepEqual(first('checks'), ['keepTrying', 'useAnyway'])
  assert.deepEqual(first('findings'), ['keepTrying', 'useAnyway'])
  assert.deepEqual(first('conflict'), ['keepTrying'])
  assert.deepEqual(first('question'), ['decide'])
  assert.deepEqual(first('yours'), ['changes', 'again'])
  assert.deepEqual(first('empty'), ['nothing', 'again'])
  assert.deepEqual(first('agent'), ['again', 'chat'])
  assert.deepEqual(first('stopped'), ['goOn'])
  assert.deepEqual(first('folder'), ['again'])
  assert.deepEqual(first('command', { proposals: [{ check: 'saved', command: 'pnpm test pay' }] }), ['useIt', 'keepOld'])
  assert.deepEqual(first('command'), ['again'])
  for (const reason of ['checks', 'findings', 'conflict', 'question', 'yours', 'empty', 'agent', 'stopped', 'folder', 'command'] as const) {
    const need = needsOf(setAside(reason))[0]!
    const all = [...need.buttons, ...need.more].map(b => b.label)
    assert.equal(new Set(all).size, all.length, `${reason}: no way out twice`)
    assert.ok(all.includes('drop'), reason)
  }
})

test('what else needs the person', () => {
  assert.deepEqual(needsOf(runs.approval, ['charge']).map(n => [n.title, n.what]), [['Charge a saved card', { code: 'asks', who: 'builder' }]])
  assert.deepEqual(needsOf(runs.planning, ['plan']).map(n => n.what), [{ code: 'asks', who: 'planner' }])
  assert.deepEqual(needsOf(runs.signin).map(n => [n.key, labels(n)]), [['signin codex', ['signIn', 'tryNow']]])
  assert.deepEqual(needsOf(runs.failed).map(n => [n.key, labels(n)]), [['failed', ['again']]])
  assert.deepEqual(needsOf(runs.folder).map(n => n.key), ['folder'])
  const [look, ...others] = needsOf(runs.look)
  assert.equal(others.length, 0)
  assert.deepEqual([look!.title, look!.what, labels(look), look!.pictures.length], ['The receipt shows the VAT for each line', { code: 'look' }, ['right', 'wrong'], 2])
  const [hold] = needsOf(runs.limit)
  assert.ok(hold!.quiet)
  for (const name of ['draft', 'plan', 'building', 'paused', 'done'] as const) assert.deepEqual(needsOf(runs[name]), [], name)
})

test('a check nobody works on any more is the person’s to settle', () => {
  const of = (run: SliceRun) => needsOf(run).map(n => [n.key, n.what, labels(n), n.more.map(b => b.label)])
  // Its command fails on what landed: built again, or left like that. What is wrong can still be said in words.
  const { fails, wrong, noSetup } = LOOKS
  assert.deepEqual(of(fails), [['look double', { code: 'lookFailed', command: DOUBLE }, ['fix', 'leave'], ['wrong']]])
  assert.deepEqual(needsOf(fails)[0]!.buttons.map(b => b.does), [
    { do: 'act', action: { kind: 'look', check: 'double', ok: false } }, { do: 'act', action: { kind: 'look', check: 'double', ok: true } },
  ])
  // The person said no, and the slice for it was left out.
  assert.deepEqual(of(wrong), [['look vat', { code: 'lookAgain' }, ['right', 'wrong'], []]])
  // Commands cannot run here at all.
  assert.deepEqual(of(noSetup), [['look double', { code: 'lookUntried', command: DOUBLE }, ['right', 'wrong'], []]])
  assert.equal(checkRows(noSetup).find(c => c.id === 'double')!.proof.code, 'look')

  // While the run is at work, or paused, or over, nothing is asked.
  for (const status of ['running', 'paused', 'done'] as const) assert.deepEqual(needsOf({ ...fails, status }), [], status)
  // Somebody builds it again: it is not the person's any more.
  const again = { ...fails, slices: [...fails.slices, { ...fails.slices[0]!, id: 'fix-double', state: 'building' as const, landed: undefined, checks: ['double'] }] }
  assert.deepEqual(needsOf(again), [])
})

test('a slice that could not be taken out again', () => {
  const stuck = (reason: 'conflict' | 'checks' | 'yours' | 'folder') => needsOf({ ...runs.done, slices: runs.done.slices.map((s, i) => i ? s : { ...s, undo: { at: NOW, problem: { reason } } }) })[0]
  assert.deepEqual(labels(stuck('checks')), ['keep', 'force'])
  assert.deepEqual(labels(stuck('conflict')), ['keep', 'again'])
  assert.deepEqual(labels(stuck('yours')), ['changes', 'again', 'keep'])
})

test('leaving a slice out names and takes along what needs it', () => {
  const button = dropButton(runs.building, runs.building.slices[1]!)
  assert.ok(button.does.do === 'act' && button.does.ask?.code === 'drop')
  assert.deepEqual(button.does.action, { kind: 'drop', slices: ['charge', 'declined', 'history'] })
  assert.deepEqual(button.does.ask.others, ['Say why a card was declined', 'Payment history'])
})

test('what a row offers', () => {
  const of = (run: SliceRun, id: string) => sliceButtons(run, run.slices.find(s => s.id === id)!).map(b => b.label)
  assert.deepEqual(of(runs.building, 'charge'), ['chat', 'drop'])
  assert.deepEqual(of(runs.building, 'declined'), ['drop'])
  assert.deepEqual(of(runs.building, 'save-card'), ['undo'])
})

test('checks and what stands behind them', () => {
  assert.deepEqual(checkRows(runs.building).map(c => [c.dot, c.proof.code, c.slice]), [['done', 'passed', 'charge'], ['idle', 'open', 'charge'], ['idle', 'open', 'declined'], ['idle', 'look', 'receipt']])
  assert.deepEqual(checkRows(runs.branch).map(c => [c.proof.code, c.dot]), [['passed', 'done'], ['accepted', 'idle'], ['passed', 'done'], ['looked', 'done']])
  // Its slice is stuck on it: that is where it stands, and since when. Not while its builder is still at it.
  const double = (run: SliceRun) => { const c = checkRows(run).find(x => x.id === 'double')!; return [c.dot, c.proof, c.slice] }
  assert.deepEqual(double(runs.checks), ['error', { code: 'failed', command: DOUBLE, at: NOW - 6 * MIN }, 'charge'])
  assert.deepEqual(double({ ...runs.checks, slices: runs.checks.slices.map(s => s.id === 'charge' ? { ...s, state: 'building' as const, why: 'checks' as const, aside: undefined } : s) }), ['idle', { code: 'open' }, 'charge'])
  const run: SliceRun = { ...runs.building, checks: [
    check('a', 'A', null, { state: 'left-out' }), check('b', 'B', 'test b', { state: 'failed', run: failed('test b', NOW) }), check('c', 'C', null, { state: 'failed', said: 'Too small' }),
    // The person's word, not the command's: it passed all the same, has not run, or is another one now.
    check('d', 'D', 'test d', { state: 'failed', said: 'Wrong currency', run: failed('test d', NOW) }), check('e', 'E', 'test e', { state: 'passed' }), check('f', 'F', 'test f', { state: 'passed', run: passed('test old', NOW) }),
    // The builder is asked for a command that proves something.
    check('g', 'G', null, { hollow: 'test g' }),
  ] }
  assert.deepEqual(checkRows(run).map(c => [c.id, c.proof.code]), [['b', 'failed'], ['c', 'wrong'], ['d', 'wrong'], ['e', 'looked'], ['f', 'looked'], ['g', 'open'], ['a', 'left']])
})

test('what the trial of a command found', () => {
  assert.equal(checkTrouble(check('a', 'A', 'x', { run: failed('x', NOW) })), null)
  assert.equal(checkTrouble(check('a', 'A', 'x', { run: passed('x', NOW) })), 'proves-nothing')
  assert.equal(checkTrouble(check('a', 'A', 'x', { already: true, run: passed('x', NOW) })), null)
  assert.equal(checkTrouble(check('a', 'A', 'x', { already: true, run: failed('x', NOW) })), 'not-true')
  assert.equal(checkTrouble(check('a', 'A', 'x', { run: failed('x', NOW, { code: null, stopped: 'start' }) })), 'no-start')
  assert.equal(checkTrouble(check('a', 'A', 'x', { run: failed('x', NOW, { code: null, stopped: 'time' }) })), 'too-long')
  // A run of the command it had before says nothing about the one it has now.
  assert.equal(checkTrouble(check('a', 'A', 'new', { run: passed('x', NOW) })), null)
  assert.deepEqual(projectTroubles(runs.questions), [{ command: 'pnpm lint', trouble: 'not-counted' }])
  assert.deepEqual(projectTroubles(runs.plan), [])
  assert.deepEqual(projectTroubles({ ...runs.plan, setupRun: failed('pnpm install', NOW) }), [{ command: 'pnpm install', trouble: 'setup' }])
})

test('changing the plan by hand', () => {
  assert.deepEqual(mayFollow(runs.plan, 'charge').map(s => s.id), ['save-card', 'receipt'])
  assert.equal(newId(runs.plan, 'slice'), 'slice-1')
  assert.equal(newId({ ...runs.plan, checks: [check('check-1', 'A', null)] }, 'check'), 'check-2')
})

test('the numbers leave out what was left out', () => {
  assert.deepEqual(factsOf(runs.building, NOW), { stage: 'build', begun: true, landed: 1, slices: 5, proven: 1, checks: 4, fixed: 0, unreal: 0, ms: 72 * MIN })
  const less: SliceRun = { ...runs.building, slices: runs.building.slices.map((s, i) => i === 4 ? { ...s, state: 'dropped' } : s), checks: runs.building.checks.map((c, i) => i === 3 ? { ...c, state: 'left-out' } : c) }
  assert.deepEqual([factsOf(less, NOW).slices, factsOf(less, NOW).checks], [4, 3])
})

test('under a title: what it brings, what it does, or that it waits', () => {
  const under = (run: SliceRun, asking: string[] = []) => Object.fromEntries(rowsOf(run, asking).flatMap((r) => { const u = underOf(run, r); return u ? [[r.id, u.code === 'does' ? u.does.code : u.code]] : [] }))
  const loud = (run: SliceRun) => rowsOf(run).filter(r => isLoud(run, r)).map(r => r.id)
  const brings: SliceRun = { ...runs.plan, slices: runs.plan.slices.map((s, i) => ({ ...s, brings: i ? undefined : 'Paying again takes one click.' })) }
  assert.deepEqual(under(brings), { 'save-card': 'brings' })
  assert.equal(loud(brings).length, 5)
  // Which command runs is for its details: there it can be as long as it is.
  assert.deepEqual(under(runs.building), { charge: 'fixFindings', receipt: 'check' })
  assert.equal(row(runs.building, 'receipt').does.code, 'command')
  assert.deepEqual(loud(runs.building), ['charge', 'receipt'])
  assert.deepEqual(under(runs.building, ['receipt']), { charge: 'fixFindings', receipt: 'waits' })
  assert.deepEqual(under(runs.aside), { charge: 'waits', receipt: 'waits', history: 'build' })
  assert.deepEqual([under(runs.paused), under(runs.done)], [{}, {}], 'at rest the list is only a list')
  const with0 = (more: Partial<SliceRun['slices'][number]>): SliceRun => ({ ...runs.done, slices: runs.done.slices.map((s, i) => i ? s : { ...s, ...more }) })
  assert.deepEqual(under(with0({ state: 'dropped', landed: undefined })), { 'save-card': 'dropped' })
  // It is done, and the person has to say whether it stays.
  const stuck = with0({ undo: { at: NOW, problem: { reason: 'checks' } } })
  assert.deepEqual([under(stuck), loud(stuck)], [{ 'save-card': 'waits' }, ['save-card']])
  assert.deepEqual(under({ ...stuck, archived: true }), {})
})

test('while a plan is read, only what is ahead says what it brings', () => {
  const under = (run: SliceRun) => Object.fromEntries(rowsOf(run).flatMap((r) => { const u = underOf(run, r); return u ? [[r.id, u.code === 'does' ? u.does.code : u.code]] : [] }))
  const loud = (run: SliceRun) => rowsOf(run).filter(r => isLoud(run, r)).map(r => r.id)
  const all = Object.fromEntries(runs.plan.slices.map(s => [s.id, 'brings']))
  assert.deepEqual(under(runs.plan), all)
  // What the person leaves out says so, and is read no more.
  const less: SliceRun = { ...runs.plan, slices: runs.plan.slices.map(s => s.id === 'receipt' ? { ...s, state: 'dropped' } : s) }
  assert.deepEqual(under(less), { ...all, receipt: 'dropped' })
  assert.ok(!loud(less).includes('receipt') && loud(less).length === 4)
  // A plan can wait again while it is built: who is at work and who waits for the person says that.
  const again = planWaits(runs.building)
  assert.equal(stageOf(again), 'plan')
  assert.deepEqual(under(again), { charge: 'fixFindings', declined: 'brings', receipt: 'check', history: 'brings' })
  assert.deepEqual(loud(again), ['charge', 'declined', 'receipt', 'history'])
  const stuck = under(planWaits(runs.aside))
  assert.deepEqual([stuck.charge, stuck.receipt, stuck.history], ['waits', 'waits', 'build'])
})

test('what goes on that is no slice’s is a row of its own', () => {
  const at = (run: SliceRun) => workOf(run)?.code ?? null
  assert.deepEqual([at(runs.planning), at(runs.trying), at(runs.changing), at(runs.building), at(runs.plan), at(runs.done)], ['planning', 'trying', 'changing', null, null, null])
  assert.deepEqual(workOf(runs.trying), { code: 'trying', since: NOW - 20_000 }, 'not which command runs')
  assert.equal(at({ ...runs.building, now: { doing: 'last', at: NOW } }), 'last')
  assert.equal(at({ ...runs.building, now: { doing: 'plan', at: NOW } }), 'words')
  // A plan that waits again while it is built is tried only when something of it is.
  assert.deepEqual([at(planWaits(runs.building)), at(planWaits(runs.building, { now: { doing: 'try', at: NOW } }))], [null, 'trying'])
  // Whoever has to wait is not at it.
  assert.equal(at({ ...runs.planning, now: undefined, holds: runs.limit.holds }), null)
})

test('a problem another slice has put right counts as fixed', () => {
  const mended: SliceRun = { ...runs.done, slices: [...runs.done.slices, { ...runs.done.slices[0]!, id: 'mend', mends: [{ slice: 'history', finding: 'm1' }] }] }
  assert.deepEqual([factsOf(runs.done, NOW).fixed, factsOf(mended, NOW).fixed], [2, 3])
})

test('where the work is: the branch, how many commits, and the newest', () => {
  assert.equal(landedOn(runs.plan), null)
  const at = landedOn(runs.done)!
  assert.deepEqual([at.branch, at.commits, at.newest], ['main', 5, runs.done.slices.at(-1)!.landed!.commit])
  // Taking one out again is a commit of its own, and the newest then.
  const undone: SliceRun = { ...runs.done, slices: runs.done.slices.map((s, i) => i ? s : { ...s, state: 'dropped', landed: { ...s.landed!, undone: { commit: 'u'.repeat(40), at: NOW } } }) }
  assert.deepEqual(landedOn(undone), { branch: 'main', commits: 6, newest: 'u'.repeat(40) })
})

test('the last words stay until they are old news', () => {
  const talk = talkOf(runs.talking, NOW)
  assert.equal(talk?.said.text, 'Does this also cover refunds to a saved card?')
  assert.equal(talk?.answer?.id, 'a1')
  assert.equal(talkOf(runs.talking, NOW + 20 * MIN), null)
  assert.equal(talkOf(runs.building, NOW), null)
  const agreed = (at: number): SliceRun => ({ ...runs.talking, plan: { ...runs.talking.plan!, approvedAt: at } })
  assert.equal(talkOf(agreed(NOW), NOW), null, 'the plan it was about is agreed to')
  assert.ok(talkOf(agreed(NOW - 60 * MIN), NOW), 'said while it is built')
  // Not handed over yet: it stays, however long that takes. Another slice's builder does not answer through the planner.
  const waiting: SliceRun = { ...runs.talking, notes: [{ id: 'n', at: NOW - 60 * MIN, by: 'person', text: 'Round per line', slice: 'receipt' }, runs.talking.notes[1]!] }
  assert.deepEqual(talkOf(waiting, NOW), { said: waiting.notes[0], answer: undefined })
  // What is wrong with something is no note: older words must not stand there as the last ones.
  const looked = (n: number): SliceRun => ({ ...runs.talking, events: [...runs.talking.events, { at: NOW, kind: 'looked', n }] })
  assert.deepEqual([talkOf(looked(0), NOW), talkOf(looked(1), NOW)?.said.id], [null, talk?.said.id])
})

test('what happened, newest first, and the findings that are left', () => {
  const rows = eventRows(runs.building)
  assert.deepEqual([rows[0]!.event.kind, rows[0]!.title], ['reviewed', 'Charge a saved card'])
  assert.deepEqual(findingsLeft(runs.done).map(l => l.finding.id), ['m1', 'm2'])
  // What the person let pass is still there, and comes first.
  const review = { id: 'r10', at: NOW, tree: 'f'.repeat(40), onto: 'c0', said: '', findings: [finding('s1', 'Charges twice', { state: 'accepted' }), finding('s2', 'Charges nobody', { state: 'fixed' })] }
  const letPass: SliceRun = { ...runs.done, slices: runs.done.slices.map(s => s.id === 'history' ? { ...s, reviews: [...s.reviews, review] } : s) }
  assert.deepEqual(findingsLeft(letPass).map(l => l.finding.id), ['s1', 'm1', 'm2'])
  // Not once a slice puts it right, unless that one is left out or taken out again.
  const mending = (how: Partial<SliceRun['slices'][number]>): SliceRun =>
    ({ ...letPass, slices: [...letPass.slices, { ...letPass.slices[0]!, id: 'mend', mends: [{ slice: 'history', finding: 's1' }, { slice: 'history', finding: 'm2' }], ...how }] })
  assert.deepEqual(findingsLeft(mending({})).map(l => l.finding.id), ['m1'])
  assert.deepEqual(findingsLeft(mending({ state: 'building', landed: undefined })).map(l => l.finding.id), ['m1'])
  assert.deepEqual(findingsLeft(mending({ state: 'dropped', landed: undefined })).map(l => l.finding.id), ['s1', 'm1', 'm2'])
})

test('how something went begins with a capital where it stands alone, and goes on after its command', () => {
  for (const [locale, starts] of [['en', ['Passed', 'passed']], ['de', ['Bestanden', 'bestanden']], ['ru', ['Пройдено', 'пройдено']]] as const) {
    const t = i18n.global.t as (key: string, values?: object, options?: object) => string
    const say = sliceWords({ t: (key, values = {}, count) => t(key, values, { locale, ...(count === undefined ? {} : { plural: count }) }), locale: () => locale, model: c => c.model })
    const done = checkRows(runs.done).find(c => c.id === 'double')!
    assert.ok(plain(say.proof(done, NOW)).startsWith(starts[0]), plain(say.proof(done, NOW)))
    assert.ok(plain(say.proof(done, NOW, true)).includes(` · ${starts[1]}`), plain(say.proof(done, NOW, true)))
    const ran = passed('x', NOW - MIN)
    assert.ok(say.result({ run: ran }, NOW).startsWith(starts[0]))
    assert.match(say.result({}, NOW), /^\p{Lu}/u)
    // One finding names the slice that puts it right, as something that is done and not as what is wrong.
    const left = findingsLeft(runs.done)
    assert.match(say.mendTitle(left.slice(0, 1)), /^\S+: The history loads every payment at once$/)
    assert.ok(!say.mendTitle(left).includes(':'))
  }
})

test('what is said of the whole goes once the whole is another one', () => {
  const last = { rounds: 1, at: NOW - 5 * MIN, landed: 2, said: 'Both work together.' }
  const run: SliceRun = { ...runs.done, last, summary: last.said, slices: runs.done.slices.map(s => (s.landed ? { ...s, landed: { ...s.landed, at: NOW - 9 * MIN } } : s)) }
  assert.equal(wholeOf(run), 'Both work together.')
  const [first, ...rest] = run.slices.filter(s => s.landed)
  const without = (gone: string[], summary: string): SliceRun => ({
    ...run, summary, slices: run.slices.map(s => gone.includes(s.id) ? { ...s, state: 'dropped', landed: { ...s.landed!, undone: { commit: 'e'.repeat(40), at: NOW } } } : s),
  })
  assert.ok(rest.length > 1)
  assert.equal(wholeOf(without([first!.id], '- One\n- Two')), '', 'the titles stand above already')
  assert.equal(wholeOf(without(rest.map(s => s.id), 'Cards can be saved.')), 'Cards can be saved.', 'the words of the only one that is left')
  assert.equal(wholeOf({ ...run, slices: [...run.slices, { ...first!, id: 'later', landed: { ...first!.landed!, at: NOW } }] }), '', 'something landed since')
})

test('what stands in the way of a start', () => {
  const look = { branch: 'main', commit: 'x', dirty: 0 }
  assert.equal(setupProblem(undefined, { newBranch: null }), null)
  assert.equal(setupProblem(look, { newBranch: null }), null)
  assert.equal(setupProblem({ ...look, error: 'Permission denied' }, { newBranch: null }), 'error')
  assert.equal(setupProblem({ ...look, problem: 'no-git' }, { newBranch: null }), 'no-git')
  assert.equal(setupProblem({ ...look, branch: null }, { newBranch: null }), 'detached')
  assert.equal(setupProblem({ ...look, branch: null }, { newBranch: 'feat/x' }), null)
})

test('a branch name from the goal, and names Git does not take', () => {
  assert.equal(branchFrom(runs.written.goal), 'feat/let-customers-pay-saved-card')
  assert.equal(branchFrom('Сохранённые карты'), 'feat/new-goal')
  assert.equal(branchFrom(''), 'feat/new-goal')
  for (const goal of ['../../etc', 'a'.repeat(300), '-x --force', 'Zahlung für Größe ändern']) assert.ok(validBranch(branchFrom(goal)), goal)
  for (const name of ['feat/card', 'a', 'fix-1.2']) assert.ok(validBranch(name), name)
  for (const name of ['', '-f', '/a', 'a/', 'a..b', 'a b', 'a.lock', 'a.lock/b', 'a//b', 'a/.b', '@', 'HEAD', 'a@{1}', 'a~1', 'a:b', 'a\\b', 'a\nb', 'x'.repeat(101)]) assert.ok(!validBranch(name), JSON.stringify(name))
})

/** Questions the example runs have none of. */
const ENDS: SliceRun[] = [
  { ...runs.done, hints: [{ id: 'h1', text: 'A payment test runs with two tabs', why: 'Found twice' }] },
  { ...runs.done, leftAt: NOW },
  { ...runs.branch, leftAt: NOW },
  { ...runs.done, slices: runs.done.slices.map(s => ({ ...s, state: 'dropped' as const })) },
  { ...runs.plan, slices: runs.plan.slices.map(s => ({ ...s, state: 'dropped' as const })) },
  { ...runs.building, status: 'waiting', rest: { reason: 'failed', at: NOW } },
  { ...runs.building, status: 'waiting', holds: [{ agent: 'claude', reason: 'network', since: NOW, until: null, tries: 1, detail: '' }], slices: runs.building.slices.map(s => ({ ...s, now: undefined })) },
  ...(['stopped', 'closed', 'gone'] as const).map((reason): SliceRun => ({ ...runs.paused, rest: { reason, at: NOW } })),
]

test('every state has its words in every language', () => {
  for (const locale of ['en', 'de', 'ru'] as const) {
    const t = i18n.global.t as (key: string, values?: object, options?: object) => string
    const missing: string[] = []
    const say = sliceWords({
      t: (key, values = {}, count) => { if (!i18n.global.te(key as never, locale)) missing.push(key); return t(key, values, { locale, ...(count === undefined ? {} : { plural: count }) }) },
      locale: () => locale, model: c => c.model,
    })
    const said: string[] = []
    const reasons = ['checks', 'findings', 'conflict', 'question', 'yours', 'command', 'empty', 'agent', 'stopped', 'folder'] as const
    const undone = (['conflict', 'checks', 'yours', 'folder'] as const).map((reason): SliceRun => ({ ...runs.done, slices: runs.done.slices.map(s => ({ ...s, undo: { at: NOW, problem: { reason, files: ['src/a.ts', 'src/b.ts', 'src/c.ts'] } } })) }))
    const old: SliceRun = { ...setAside('checks'), archived: true }
    for (const run of [...Object.values(runs), ...Object.values(LOOKS), ...ENDS, old, ...reasons.map(r => setAside(r)), setAside('command', { proposals: [{ check: 'saved', command: 'x' }, { check: null, command: 'y' }] }), ...undone]) {
      const needs = needsOf(run, Object.keys(run.chats))
      const facts = factsOf(run, NOW)
      if (stageOf(run) !== 'setup' && stageOf(run) !== 'planning') said.push(say.facts(facts))
      if (facts.fixed || facts.unreal) said.push(say.found(facts))
      said.push(say.line(lineOf(run, Object.keys(run.chats)), NOW))
      for (const r of rowsOf(run)) { const u = underOf(run, r); if (u) said.push(plain(say.under(u, NOW))) }
      const work = workOf(run)
      if (work) said.push(say.work(work, NOW).title, plain(say.work(work, NOW).said))
      for (const open of [null, ...run.slices.map(s => s.id)]) {
        const questions = questionsOf(run, { asking: Object.keys(run.chats), open })
        if (stageOf(run) !== 'setup' || !open) said.push(say.placeholder(run, typedTo(run, null, open), null))
        for (const q of questions) {
          const { title, said: words, detail } = say.question(q, NOW, { unpushed: true })
          said.push(title, say.placeholder(run, typedTo(run, q, open), q), ...(q.what.code === 'pick' || (q.what.code === 'plan' && !q.what.said) ? [] : [plain(words)]), ...(detail === undefined ? [] : [detail]))
          for (const p of words) if (typeof p !== 'string' && 'link' in p) assert.ok(p.link.trim(), `${locale} ${q.key}: a link without words`)
          for (const b of q.answers) said.push(say.button(b))
        }
      }
      for (const n of needs) {
        for (const b of [...n.buttons, ...n.more]) { said.push(say.button(b)); if (b.does.do === 'act' && b.does.ask) said.push(...Object.values(say.ask(b.does.ask)).map(String)) }
      }
      for (const r of rowsOf(run)) said.push(plain(say.row(r, NOW)))
      for (const c of checkRows(run)) {
        said.push(plain(say.proof(c, NOW)), plain(say.proof(c, NOW, true)))
        for (const b of lookButtons(run, run.checks.find(x => x.id === c.id)!)) said.push(say.button(b))
      }
      for (const e of eventRows(run)) said.push(say.event(e))
      for (const s of run.slices) for (const b of sliceButtons(run, s)) if (b.does.do === 'act' && b.does.ask) said.push(say.ask(b.does.ask).body)
    }
    assert.deepEqual([...new Set(missing)], [], locale)
    for (const s of said) assert.ok(s && !/[{}|\u0001-\u0003]|slices\.|undefined|NaN| {2}/.test(s), `${locale}: ${JSON.stringify(s)}`)
  }
})

test('facts in a row break between two of them', () => {
  const t = i18n.global.t as (key: string, values?: object, options?: object) => string
  const say = sliceWords({ t: (key, values = {}, count) => t(key, values, { locale: 'en', ...(count === undefined ? {} : { plural: count }) }), locale: () => 'en', model: c => c.model })
  assert.equal(say.facts(factsOf(runs.done, NOW)).replaceAll('\u00a0', '~'), 'All~5~done~· 2~problems~fixed~· 2h~4m')
  assert.equal(say.facts(factsOf(runs.plan, NOW)), '5 slices, not started yet')
  // Asked again while it is built: what is there is not taken for nothing.
  const { approvedAt: _, ...asked } = runs.building.plan!
  assert.equal(say.facts(factsOf({ ...runs.building, plan: asked }, NOW)).replaceAll('\u00a0', '~'), '1~of~5~done~· 1h~12m')
  assert.equal(say.facts(factsOf(runs.building, NOW)).replaceAll('\u00a0', '~'), '1~of~5~done~· 1h~12m')
  assert.equal(say.facts(factsOf(runs.planning, NOW)), '')
  assert.equal(say.found({ fixed: 18, unreal: 2 }), '18 problems fixed, 2 weren’t real')
  const long = { ...runs.plan, settings: { ...runs.plan.settings, newBranch: 'feat/some-very-long-branch-name' } }
  assert.match(say.terms(long, 'Full auto').replaceAll('\u00a0', '~'), /^Into feat\/some-very-long-branch-name~· .+~· 3~at~once~· Full~auto$/, 'a long one may break within')
})

test('questions in words: what leads somewhere, what somebody else said, and one language at a time', () => {
  const words = (locale: string) => sliceWords({ t: (key, values = {}, count) => (i18n.global.t as (key: string, values?: object, options?: object) => string)(key, values, { locale, ...(count === undefined ? {} : { plural: count }) }), locale: () => locale, model: c => c.model })
  const asked = (run: SliceRun, locale = 'en', more = {}) => { const q = words(locale).question(questionsOf(run)[0]!, NOW, more); return [q.title, plain(q.said), q.detail] }
  assert.deepEqual(asked(runs.aside), ['Keep trying?', '“Charge a saved card” still has 2 problems after 1 review.', undefined])
  assert.deepEqual(asked(runs.aside, 'de')[1], '„Charge a saved card“ hat nach 1 Prüfung noch 2 Probleme.')
  assert.deepEqual(asked(runs.aside, 'ru')[1], 'В «Charge a saved card» после 1 проверки ещё есть 2 проблемы.')
  assert.deepEqual(asked(runs.checks)[1], '“Charge a saved card” still fails its tests after 4 tries.')
  assert.deepEqual(words('en').question(questionsOf(runs.aside)[0]!, NOW).said[1], { link: '2 problems', does: { do: 'open', step: 'charge' } })
  const namedRun = { ...runs.aside, slices: runs.aside.slices.map(s => s.id === 'charge' ? { ...s, id: 'run' } : s) }
  assert.deepEqual(words('en').question(questionsOf(namedRun)[0]!, NOW).said[1], { link: '2 problems', does: { do: 'open', step: 'run' } })
  const finish = words('en').question(questionsOf({ ...runs.branch, leftAt: NOW })[0]!, NOW)
  assert.ok(finish.said.some(p => typeof p !== 'string' && 'link' in p && p.does.do === 'open' && p.does.whole))
  assert.deepEqual(words('en').question(questionsOf(LOOKS.fails)[0]!, NOW).said[1], { link: 'does not pass its test', does: { do: 'open', step: 'check:double' } })
  assert.deepEqual(asked({ ...runs.branch, leftAt: NOW }, 'en', { unpushed: true }), ['Done, but not all of it is proven', `${runs.branch.last!.said} 1 thing is not proven. 5 commits on feat/card-payments, not pushed yet.`, undefined])
  assert.deepEqual(asked({ ...runs.building, status: 'waiting', rest: { reason: 'failed', at: NOW, detail: 'It broke.' } }), ['Try again?', 'The agent broke off several times.', 'It broke.'])
  // Titles are put in as they are, also when they look like a gap of the message.
  const odd: SliceRun = { ...runs.aside, slices: runs.aside.slices.map(s => s.id === 'charge' ? { ...s, title: '{a} | {title}' } : s) }
  assert.equal(asked(odd)[1], '“{a} | {title}” still has 2 problems after 1 review.')
  // A question of an agent says which slice it is about, and stands there as it was asked.
  const asks: SliceRun = { ...runs.aside, slices: runs.aside.slices.map(s => s.id === 'receipt' ? { ...s, aside: { ...s.aside!, detail: 'To the card | {title}, or the balance?' } } : s) }
  const ofSlice = questionsOf(asks).find(q => q.slice === 'receipt')!
  assert.equal(plain(words('en').question(ofSlice, NOW).said), 'About “VAT on receipts”: To the card | {title}, or the balance?')
})

test('text somebody else wrote is put in as it is', () => {
  const t = i18n.global.t as (key: string, values?: object, options?: object) => string
  const say = sliceWords({ t: (key, values = {}, count) => t(key, values, { locale: 'en', ...(count === undefined ? {} : { plural: count }) }), locale: () => 'en', model: c => c.model })
  const command = 'grep "{n} | @:x" $(pwd) \u0001'
  assert.deepEqual(say.does({ code: 'command', command }, NOW), ['Running ', { code: command }])
  assert.equal(plain(say.does({ code: 'after', titles: ['<b>{title}</b> | two'] }, NOW)), 'After <b>{title}</b> | two')
})

test('times stand still enough to read', () => {
  const say = sliceWords({ t: (key, values) => `${key.split('.').pop()} ${Object.values(values ?? {}).join(':')}`.trim(), locale: () => 'en', model: () => '' })
  assert.equal(say.span(41_900), 's 41')
  assert.equal(say.span(12 * MIN + 59_000), 'm 12')
  assert.equal(say.span(72 * MIN), 'hm 1:12')
  assert.equal(say.span(-5), 's 0')
  assert.equal(say.ago(NOW - 10_000, NOW), 'justNow')
  assert.equal(say.ago(NOW - 50_000, NOW), 'ago m 1')
})
