/** A new run, and reading one that was saved (`slices/record.ts`). */
import test from 'node:test'
import assert from 'node:assert/strict'
import { applyGathered } from '../app/slices/apply.ts'
import { freeId, LIMITS } from '../app/slices/contract.ts'
import {
  breakCircles, HINTS, clean, commandOf, commandProblem, commandRunOf, dependents, log, makeId, newRun, openFindings, refusedIn, restoreRun, touch, waitsFor, waitingWords,
} from '../app/slices/record.ts'
import { Bench, claude, copy, heavy, ran, settings } from './slicesFakes.ts'

const bench = () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'], after: ['pay'] }, end: { checks: ['vat'], after: ['vat'] } }, project: ['lint'], setup: null })
  b.open('pay')
  b.build('pay')
  b.prove('check', 'pay', 't1')
  b.review('pay', [heavy('Twice'), { severity: 'minor', title: 'Name' }])
  return b
}

test('a new run is a draft with its settings in their bounds', () => {
  const run = newRun({ id: 'o-1', projectPath: '/app', settings: settings({ mode: 'ask', askFirst: false, atOnce: 99, newBranch: '--force' }), project: ['lint', 'lint', 'a\nb'], setup: ' ' }, 5)
  assert.equal(run.status, 'draft')
  assert.deepEqual([run.settings.askFirst, run.settings.atOnce, run.settings.newBranch], [true, LIMITS.atOnce, null])
  assert.deepEqual(run.project, [{ command: 'lint', state: 'untried' }])
  assert.equal(run.setup, null)
  assert.deepEqual(restoreRun(copy(run)), copy(run))
})

test('a saved run comes back as it was, and reading it again changes nothing', () => {
  const saved = copy(bench().run)
  assert.deepEqual(restoreRun(saved), saved)
})

test('what became of a conflict is still unread after a restart', () => {
  const b = bench()
  b.build('pay')
  applyGathered(b.run, b.step('check', 'pay'), { how: 'conflict', files: ['a.ts'] }, ++b.now)
  b.build('pay')
  b.prove('check', 'pay', 't2', [], 'c1')
  const s = restoreRun(copy(b.run))!.slices[0]!
  assert.deepEqual([s.joined, s.change?.onto, s.reviews[0]?.onto], [['a.ts'], 'c1', 'c0'])
})

test('what is no run of this format is none', () => {
  const run = copy(bench().run)
  for (const v of [null, 7, 'x', [], {}, { ...run, format: 2 }, { ...run, id: '../x' }, { ...run, projectPath: '' }]) assert.equal(restoreRun(v), null)
})

test('every field is checked, whatever stands there', () => {
  const run = copy(bench().run) as unknown as Record<string, unknown>
  const odd: unknown[] = [null, 7, 'x', [], {}, [null, 7, 'x', {}, []], true, { state: 'gone' }]
  const spoil = (at: Record<string, unknown>, path: string) => {
    for (const key of Object.keys(at)) {
      const before = at[key]
      for (const v of odd) {
        at[key] = v
        const read = restoreRun(JSON.parse(JSON.stringify(run)))
        if (read) assert.deepEqual(restoreRun(copy(read)), copy(read), `${path}${key} = ${JSON.stringify(v)}`)
      }
      at[key] = before
      if (before && typeof before === 'object') spoil(before as Record<string, unknown>, `${path}${key}.`)
    }
  }
  spoil(run, '')
})

test('references to what is not there go, circles are broken, names that are taken by the language are none', () => {
  const run = copy(bench().run)
  run.slices[0]!.after = ['end', 'nope', 'pay']
  run.slices[0]!.checks.push('nope')
  run.notes.push({ id: 'n1', at: 1, by: 'person', text: 'Hello', slice: 'nope' })
  Object.assign(run.folders, { '../up': run.folders.pay, constructor: { path: 7 } })
  run.slices.push({ ...copy(run.slices[1]!), id: 'constructor' })
  const read = restoreRun(run)!
  assert.deepEqual(read.slices.map(s => s.id), ['pay', 'vat', 'end'])
  assert.ok(!read.slices[0]!.checks.includes('nope'))
  assert.equal(read.notes[0]!.slice, undefined)
  assert.deepEqual(Object.keys(read.folders).sort(), ['pay', 'plan'])
  const after = new Map(read.slices.map(s => [s.id, s.after]))
  const ends = (id: string, seen: string[] = []): boolean => !seen.includes(id) && after.get(id)!.every(a => ends(a, [...seen, id]))
  assert.ok(read.slices.every(s => ends(s.id)))
  assert.equal(freeId('constructor'), false)
})

test('a commit that could be an option is none, and a review without a change is a check', () => {
  const run = copy(bench().run)
  run.slices[0]!.change!.commit = '--output=x'
  run.slices[0]!.state = 'reviewing'
  const s = restoreRun(run)!.slices[0]!
  assert.equal(s.change, undefined)
  assert.equal(s.state, 'checking')
})

test('questions about slices', () => {
  const { run } = bench()
  const [pay, vat, end] = run.slices as [typeof run.slices[0], typeof run.slices[0], typeof run.slices[0]]
  assert.deepEqual(waitsFor(run, vat).map(s => s.id), ['pay'])
  assert.deepEqual(dependents(run, 'pay').map(s => s.id), ['vat', 'end'])
  assert.deepEqual(openFindings(pay).map(f => f.severity), ['serious', 'minor'])
  assert.equal(openFindings(pay, 'serious').length, 1)
  pay.state = 'dropped'
  assert.deepEqual(waitsFor(run, vat), [])
  assert.deepEqual(waitsFor(run, end), [vat])
})

test('events are bounded, seq rises', () => {
  const run = newRun({ id: 'o-1', projectPath: '/app', settings: settings({ builder: claude }) }, 1)
  for (let i = 0; i < LIMITS.events + 5; i++) log(run, 'said', i)
  assert.equal(run.events.length, LIMITS.events)
  assert.equal(run.events[0]!.at, 5)
  touch(run, 9)
  assert.deepEqual([run.seq, run.updatedAt], [1, 9])
})

test('texts, commands and ids', () => {
  assert.equal(clean('a\r\n\r\n\r\n\r\nb\u0007', 99), 'a\n\nb')
  assert.equal(clean('😀😀', 2), '…', 'never half of a character')
  assert.equal(clean(clean('word '.repeat(50), 40), 40), clean('word '.repeat(50), 40))
  assert.equal(commandOf(' pnpm test '), 'pnpm test')
  assert.match(commandProblem('a\nb')!, /line/)
  assert.match(commandProblem('a \u202eb')!, /invisible/)
  assert.equal(commandOf('x'.repeat(LIMITS.command + 1)), null)
  assert.equal(commandRunOf({ ...ran('t', 1, 't1'), output: `${'x'.repeat(9000)}end` })!.output.length, LIMITS.output)
  assert.ok(commandRunOf({ ...ran('t', 1, 't1'), output: `${'x'.repeat(9000)}end` })!.output.endsWith('end'))
  assert.equal(makeId('Käufer zählen', [], 's'), 'kaufer-zahlen')
  assert.equal(makeId('plan', [], 's'), 'plan-2')
  assert.equal(makeId('支付', ['s'], 's'), 's-2')
  for (const from of ['x-undo', 'constructor', 'last', '9 lives', '---', 'a'.repeat(99)]) assert.ok(freeId(makeId(from, [], 's')), from)
  const slices = [{ id: 'a', after: ['b'] }, { id: 'b', after: ['a'] }]
  breakCircles(slices)
  assert.deepEqual(slices, [{ id: 'a', after: ['b'] }, { id: 'b', after: [] }])
})

test('what the person let pass, took out and saw replaced is kept', () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['paid'] } } })
  b.open('pay')
  b.run.plan!.removed = ['Refunds']
  Object.assign(b.run.plan!, { settled: [{ text: 'How many cards?', answer: 'Two' }], changed: { checks: ['paid'], slices: [] } })
  Object.assign(b.check('paid'), { command: null, hollow: 'test paid' })
  Object.assign(b.slice('pay'), { accepted: { at: 1, reason: 'checks', what: ['lint'] }, swapped: [{ check: 'paid', was: null, to: 'test it', judged: true }], mends: [{ slice: 'vat', finding: 'f1' }] })
  b.run.notes.push({ id: 'n1', at: 1, by: 'planner', text: 'Mind this.', back: true })
  const saved = copy(b.run)
  assert.deepEqual(restoreRun(saved), saved)
  Object.assign(saved.plan!, { settled: [{ text: 'Which tax?' }, 7, { text: 'How many cards?', answer: 'Two' }], changed: { checks: ['../x', 'paid'], slices: 'pay' } })
  assert.deepEqual([restoreRun(saved)!.plan!.settled, restoreRun(saved)!.plan!.changed], [b.run.plan!.settled, b.run.plan!.changed], 'only what can be read')
  saved.slices[0]!.swapped!.push({ check: 'nope', was: null, to: 'x' }, { check: 'paid', was: null, to: 'y' })
  assert.equal(restoreRun(saved)!.slices[0]!.swapped!.length, 1)
  ;(saved.slices[0]!.mends as unknown[]).push({ slice: '../x', finding: 'f1' }, { slice: 'vat' }, null)
  assert.deepEqual(restoreRun(saved)!.slices[0]!.mends, [{ slice: 'vat', finding: 'f1' }])
  saved.notes[0] = { id: 'n1', at: 1, by: 'planner', text: 'For one that is gone.', slice: 'gone' }
  assert.equal(restoreRun(saved)!.notes[0]!.back, true)
  assert.deepEqual(waitingWords(restoreRun(saved)!).map(n => n.id), ['n1'])
})

test('what a slice brings, suggested rules and what may stay are kept, as far as they can be read', () => {
  const run = copy(bench().run)
  assert.deepEqual([run.hints, run.leftAt, run.slices[0]!.brings], [undefined, undefined, undefined], 'an older build has none')
  run.slices[0]!.brings = 'Customers pay faster.'
  run.leftAt = 7
  run.hints = [{ id: 'h', text: 'Old settings still work', why: 'Found twice.', answer: 'no' }, { id: 'h-2', text: 'Money is never rounded' }]
  run.refused = ['Names are short']
  assert.deepEqual(restoreRun(run), run)
  // The project's next run knows what the person did not want.
  const next = newRun({ id: 'o-next', projectPath: run.projectPath, settings: run.settings, refused: refusedIn(run) }, 1)
  assert.deepEqual(next.refused, ['Names are short', 'Old settings still work'])
  assert.deepEqual([restoreRun(next), refusedIn(next), refusedIn(undefined)], [next, next.refused, []])
  assert.equal('refused' in newRun({ id: 'o-next', projectPath: run.projectPath, settings: run.settings, refused: [] }, 1), false)
  Object.assign(run.slices[0]!, { brings: `a\nb ${'x'.repeat(500)}` })
  Object.assign(run, { leftAt: 'x', refused: [7, null, 'Say\u200b it\u{e0061}', ' '], hints: [null, { id: '../x', text: 'A' }, { id: 'a' }, { id: 'a', text: 'long '.repeat(99), answer: 'maybe', why: 7 }, { id: 'a', text: 'twice' }, ...Array.from({ length: 9 }, (_, i) => ({ id: `b${i}`, text: 'B' }))] })
  const read = restoreRun(run)!
  assert.match(read.slices[0]!.brings!, /^a b x+…$/)
  assert.equal(read.slices[0]!.brings!.length, LIMITS.brings)
  assert.equal(read.leftAt, undefined)
  assert.deepEqual(read.refused, ['Say it'], 'nothing in it that nobody sees')
  assert.equal(read.hints!.length, HINTS - 1, 'as many as may be, each once')
  assert.deepEqual(Object.keys(read.hints![0]!), ['id', 'text'])
  assert.equal(read.hints![0]!.text.length, LIMITS.rule)
})

test('who said that a finding is none is kept only with that', () => {
  const run = copy(bench().run)
  const [f] = run.slices[0]!.reviews[0]!.findings
  const by = (state: string, who: unknown) => { Object.assign(f!, { state, by: who }); return restoreRun(copy(run))!.slices[0]!.reviews[0]!.findings[0]!.by }
  assert.deepEqual([by('dismissed', 'person'), by('dismissed', 'reviewer'), by('dismissed', 'x'), by('dismissed', undefined), by('fixed', 'person')], ['person', 'reviewer', undefined, undefined, undefined])
})
