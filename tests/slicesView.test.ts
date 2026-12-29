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
  branchFrom, changedAnswers, checkRows, checkTrouble, dropButton, eventRows, factsOf, headlineOf, isReworking, landedOn, lineOf, lookButtons, mayFollow, needsOf, newId,
  nextStep, projectTroubles, rowsOf, setupProblem, sliceButtons, stageOf, talkOf, validBranch, writable, type Need, wholeOf,
} from '../app/slices/view.ts'
import { findingsLeft } from '../app/slices/record.ts'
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

test('the strip and the one next step', () => {
  const at = (run: SliceRun, asking: string[] = [], busy?: string) => {
    const needs = needsOf(run, asking)
    return [headlineOf(run, needs, busy).says.code, nextStep(run, needs)]
  }
  assert.deepEqual(at(runs.planning), ['planning', null])
  assert.deepEqual(at(runs.trying), ['trying', 'approve'])
  assert.deepEqual(at(runs.plan), ['ready', 'approve'])
  assert.deepEqual(at(runs.changing), ['changing', null])
  assert.deepEqual(at(runs.building), ['working', null])
  assert.deepEqual(at(runs.building, [], 'pausing'), ['pausing', null])
  assert.deepEqual(at(runs.approval, ['charge']), ['working', 'need'])
  assert.deepEqual(at(runs.signin), ['needs', 'need'])
  assert.deepEqual(at(runs.limit), ['working', null])
  assert.deepEqual(at(runs.paused), ['paused', 'resume'])
  assert.deepEqual(at(runs.done), ['done', 'new'])
  assert.deepEqual(at(runs.branch), ['doneOpen', 'pull'])
})

test('a run that only waits for time does not ask for the person', () => {
  const run: SliceRun = { ...runs.limit, status: 'waiting', rest: undefined }
  assert.equal(headlineOf(run, needsOf(run)).says.code, 'held')
  assert.equal(nextStep(run, needsOf(run)), null)
})

test('a run in one line, for every state', () => {
  const t = i18n.global.t as (key: string, values?: object, options?: object) => string
  const words = (locale: string) => sliceWords({ t: (key, values = {}, count) => t(key, values, { locale, ...(count === undefined ? {} : { plural: count }) }), locale: () => locale, model: c => c.model })
  const en = words('en')
  const of = (run: SliceRun, asking: string[] = [], busy?: string) => { const l = lineOf(run, asking, busy); return [l.dot, l.tone, en.line(l, NOW)] }
  assert.deepEqual(Object.fromEntries(Object.entries(runs).map(([name, run]) => [name, of(run)])), {
    draft: ['idle', undefined, 'Draft'], written: ['idle', undefined, 'Draft'], planning: ['running', 'run', 'Planning'], trying: ['running', 'run', 'Trying the commands'],
    plan: ['waiting', 'wait', 'Plan ready'], questions: ['waiting', 'wait', 'Plan ready'], changing: ['running', 'run', 'Changing the plan'],
    replanned: ['waiting', 'wait', 'Plan ready'],
    building: ['running', 'run', '1 of 5 landed'], talking: ['running', 'run', '1 of 5 landed'], approval: ['running', 'run', '1 of 5 landed'],
    aside: ['waiting', 'wait', 'Needs you · 2'], checks: ['waiting', 'wait', 'Needs you · 2'], limit: ['running', 'run', '1 of 5 landed'],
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
  assert.equal(nextStep(run, [], { q1: 'Adyen' }), 'answers')
  assert.equal(headlineOf(run, []).says.code, 'ready')
  assert.equal(headlineOf(run, [], undefined, { q1: 'Adyen' }).says.code, 'answered', 'said where the button is, as it is clicked')
  assert.equal(isReworking(run), false)
  const answered: SliceRun = { ...run, status: 'running', rest: undefined, plan: { ...run.plan!, questions: run.plan!.questions.map((q, i) => i ? q : { ...q, answer: 'Adyen' }) } }
  assert.equal(isReworking(answered), true)
  assert.equal(nextStep(answered, []), null)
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
  assert.deepEqual(first('checks'), ['again', 'accept'])
  assert.deepEqual(first('findings'), ['again', 'accept'])
  assert.deepEqual(first('conflict'), ['again', 'write'])
  assert.deepEqual(first('question'), ['answer'])
  assert.deepEqual(first('yours'), ['changes', 'again'])
  assert.deepEqual(first('empty'), ['nothing', 'again'])
  assert.deepEqual(first('agent'), ['again', 'chat'])
  assert.deepEqual(first('stopped'), ['goOn', 'write'])
  assert.deepEqual(first('folder'), ['again', 'write'])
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
  assert.deepEqual([look!.title, look!.what, labels(look), look!.pictures.length], ['The receipt shows the VAT for each line', { code: 'look', branch: 'main' }, ['right', 'wrong'], 2])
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
  assert.deepEqual(of(wrong), [['look vat', { code: 'lookAgain', branch: 'main' }, ['right', 'wrong'], []]])
  // Commands cannot run here at all.
  assert.deepEqual(of(noSetup), [['look double', { code: 'lookUntried', command: DOUBLE }, ['right', 'wrong'], []]])
  assert.equal(checkRows(noSetup).find(c => c.id === 'double')!.proof.code, 'look')

  // While the run is at work, or paused, or over, nothing is asked.
  for (const status of ['running', 'paused', 'done'] as const) assert.deepEqual(needsOf({ ...fails, status }), [], status)
  // Somebody builds it again: it is not the person's any more.
  const again = { ...fails, slices: [...fails.slices, { ...fails.slices[0]!, id: 'fix-double', state: 'building' as const, landed: undefined, checks: ['double'] }] }
  assert.deepEqual(needsOf(again), [])
})

test('letting a slice land all the same names what is wrong with it', () => {
  const asked = (run: SliceRun, id: string) => {
    const does = needsOf(run).find(n => n.slice === id)!.buttons.find(b => b.label === 'accept')!.does
    return does.do === 'act' && does.ask?.code === 'accept' ? [does.ask.reason, does.ask.titles] : null
  }
  assert.deepEqual(asked(runs.aside, 'charge'), ['findings', ['A retry after a timeout charges again', 'Two tabs charge twice']])
  assert.deepEqual(asked(runs.checks, 'charge'), ['checks', [runs.checks.checks.find(c => c.id === 'double')!.text]])
  // A command of the project has no sentence, only its name. One that is no command of the project any more says nothing.
  const lint: SliceRun = { ...runs.checks, project: [{ command: 'pnpm lint', state: 'works' }], slices: runs.checks.slices.map(s => s.id === 'charge' ? { ...s, runs: [failed('pnpm lint', NOW), failed('pnpm old', NOW)] } : s) }
  assert.deepEqual(asked(lint, 'charge'), ['checks', ['pnpm lint']])
  assert.match(sliceWords({ t: i18n.global.t as never, locale: () => 'en', model: c => c.model }).ask({ code: 'accept', slice: 'S', reason: 'checks', titles: ['pnpm lint'] }).body, /:\n· pnpm lint$/)
})

test('a slice that could not be taken out again', () => {
  const stuck = (reason: 'conflict' | 'checks' | 'yours' | 'folder') => needsOf({ ...runs.done, slices: runs.done.slices.map((s, i) => i ? s : { ...s, undo: { at: NOW, problem: { reason } } }) })[0]
  assert.deepEqual(labels(stuck('checks')), ['keep', 'force'])
  assert.deepEqual(labels(stuck('conflict')), ['keep', 'again'])
  assert.deepEqual(labels(stuck('yours')), ['keep', 'changes'])
})

test('leaving a slice out names and takes along what needs it', () => {
  const button = dropButton(runs.building, runs.building.slices[1]!)
  assert.ok(button.does.do === 'act' && button.does.ask?.code === 'drop')
  assert.deepEqual(button.does.action, { kind: 'drop', slices: ['charge', 'declined', 'history'] })
  assert.deepEqual(button.does.ask.others, ['Say why a card was declined', 'Payment history'])
})

test('what a row offers', () => {
  const of = (run: SliceRun, id: string) => sliceButtons(run, run.slices.find(s => s.id === id)!).map(b => b.label)
  assert.deepEqual(of(runs.building, 'charge'), ['write', 'chat', 'drop'])
  assert.deepEqual(of(runs.building, 'declined'), ['write', 'drop'])
  assert.deepEqual(of(runs.building, 'save-card'), ['undo'])
  assert.deepEqual(writable(runs.building).map(s => s.id), ['charge', 'declined', 'receipt', 'history'])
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
  assert.deepEqual(factsOf(runs.building, NOW), { landed: 1, slices: 5, proven: 1, checks: 4, ms: 72 * MIN })
  const less: SliceRun = { ...runs.building, slices: runs.building.slices.map((s, i) => i === 4 ? { ...s, state: 'dropped' } : s), checks: runs.building.checks.map((c, i) => i === 3 ? { ...c, state: 'left-out' } : c) }
  assert.deepEqual([factsOf(less, NOW).slices, factsOf(less, NOW).checks], [4, 3])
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
    for (const run of [...Object.values(runs), ...Object.values(LOOKS), old, ...reasons.map(r => setAside(r)), setAside('command', { proposals: [{ check: 'saved', command: 'x' }, { check: null, command: 'y' }] }), ...undone]) {
      const needs = needsOf(run, Object.keys(run.chats))
      said.push(say.facts(factsOf(run, NOW)), plain(say.headline(headlineOf(run, needs).says)))
      for (const n of needs) {
        said.push(plain(say.need(n, NOW).said))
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
    for (const s of said) assert.ok(s && !/[{}|\u0001]|slices\.|undefined|NaN/.test(s), `${locale}: ${JSON.stringify(s)}`)
  }
})

test('facts in a row break between two of them', () => {
  const t = i18n.global.t as (key: string, values?: object, options?: object) => string
  const say = sliceWords({ t: (key, values = {}, count) => t(key, values, { locale: 'en', ...(count === undefined ? {} : { plural: count }) }), locale: () => 'en', model: c => c.model })
  assert.equal(say.facts(factsOf(runs.done, NOW)).replaceAll('\u00a0', '~'), '5~of~5~slices~landed~· 4~of~4~proven~· 2h~4m')
  const long = { ...runs.plan, settings: { ...runs.plan.settings, newBranch: 'feat/some-very-long-branch-name' } }
  assert.match(say.terms(long, 'Full auto').replaceAll('\u00a0', '~'), /^Into feat\/some-very-long-branch-name~· .+~· 3~at~once~· Full~auto$/, 'a long one may break within')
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
