/** What results and the person change in a run (`slices/apply.ts`). */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  act, applyCommand, applyFolder, applyGathered, applyGiven, applyHandedOver, applyLanded, applyPicture, applyProven, applyRestored, applySealed, applySetup, applyTried, applyTrouble, applyTurn, applyUndone, begin, looksDue, pauseRun, resumeRun, settle,
} from '../app/slices/apply.ts'
import { LIMITS, type Gathered } from '../app/slices/contract.ts'
import { commandsDue, isCurrent, nextSteps, planReason, wakeAt } from '../app/slices/next.ts'
import { turnFor } from '../app/slices/prompts.ts'
import { questionsOf } from '../app/slices/questions.ts'
import { findingsLeft, mendable, newRun, restoreRun } from '../app/slices/record.ts'
import { wholeOf } from '../app/slices/view.ts'
import { Bench, block, codex, copy, failed, folder, heavy, planValue, ran, said, settings } from './slicesFakes.ts'

const one = () => new Bench().plan({ slices: { pay: { checks: ['paid'] } } })
/** In review for the first time. */
const inReview = () => { const b = one(); b.open('pay'); b.build('pay'); b.prove('check', 'pay', 't1'); return b }

test('a slice goes all the way and the run is done', () => {
  const b = one()
  assert.equal(b.run.title, 'Card payments')
  b.through('pay')
  assert.equal(b.slice('pay').state, 'merged')
  assert.deepEqual(b.slice('pay').landed, { commit: 'm-pay', at: b.slice('pay').landed!.at, files: 1, added: 3, removed: 1 })
  assert.equal(b.check('paid').state, 'passed')
  assert.equal(b.check('paid').run?.tree, 't-pay')
  applyFolder(b.run, 'plan', null, ++b.now)
  assert.deepEqual(b.steps(), [])
  assert.equal(settle(b.run, ++b.now), 'done')
  assert.equal(b.run.summary, 'Built pay.')
  assert.equal(b.run.runningSince, undefined)
  assert.ok(b.run.activeMs > 0)
})

test('only a draft with a goal starts', () => {
  const run = newRun({ id: 'o-1', projectPath: '/app', settings: settings() }, 1)
  assert.equal(act(run, { kind: 'approve' }, 2), false)
  assert.equal(run.seq, 0)
})

test('a stale result changes nothing at all', () => {
  const b = inReview()
  const step = b.step('review', 'pay')
  b.act({ kind: 'say', id: 'n1', text: 'Also show the VAT', slice: 'pay' })
  assert.equal(b.slice('pay').state, 'building')
  assert.equal(b.slice('pay').why, 'words')
  assert.equal(isCurrent(b.run, step), false)
  const before = copy(b.run)
  applyTurn(b.run, step, said(block('review', { summary: '', findings: [] })), 0, 9999)
  applyTrouble(b.run, step, 'No', 9999)
  begin(b.run, step, 9999)
  assert.deepEqual(copy(b.run), before)
})

test('merge runs nothing twice on the same tree, and no second review when only the target moved', () => {
  const b = inReview()
  b.review('pay')
  assert.deepEqual(b.prove('merge', 'pay', 't1').due, [])
  const c = inReview()
  c.review('pay')
  assert.deepEqual(c.land('pay', 't2'), ['test paid'])
  assert.equal(c.slice('pay').state, 'merged')
})

test('a fix after a review is reviewed again', () => {
  const b = inReview()
  b.review('pay')
  b.prove('merge', 'pay', 't2', ['test paid'])
  assert.equal(b.slice('pay').why, 'checks')
  b.build('pay')
  b.prove('check', 'pay', 't3')
  assert.equal(b.slice('pay').state, 'reviewing')
})

test('failed checks go to the builder, then the slice is set aside; again runs them anew on the same content', () => {
  const b = one()
  b.open('pay')
  for (let i = 1; i <= LIMITS.checkTries; i++) {
    b.build('pay')
    const { due } = b.prove('check', 'pay', 't1', ['test paid'])
    assert.deepEqual(due, i === 1 ? ['test paid'] : [], 'a failed result counts too')
  }
  assert.equal(b.slice('pay').aside?.reason, 'checks')
  assert.equal(settle(b.run, ++b.now), 'waiting')
  assert.equal(b.run.rest?.reason, 'aside')
  assert.ok(b.act({ kind: 'again', slice: 'pay' }))
  assert.equal(b.run.status, 'running')
  assert.deepEqual(b.prove('check', 'pay', 't1').due, ['test paid'])
  assert.equal(b.slice('pay').state, 'reviewing')
})

test('accept lands what fails, says so for good, and holds nothing against later slices', () => {
  const b = new Bench({ atOnce: 1 }).plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } }, project: ['lint'] })
  b.open('pay')
  for (let i = 1; i <= LIMITS.checkTries; i++) { b.build('pay'); b.prove('check', 'pay', 't1', ['test paid', 'lint']) }
  assert.ok(b.act({ kind: 'accept', slice: 'pay' }))
  assert.deepEqual(b.slice('pay').accepted, { at: b.now, reason: 'checks', what: ['lint', 'test paid'] })
  b.prove('check', 'pay', 't1')
  b.review('pay')
  const { step, lands } = b.prove('merge', 'pay', 't2', ['test paid', 'lint'])
  assert.ok(lands)
  applySealed(b.run, step, { commit: 'm1', onto: 'c0' }, ++b.now)
  applyLanded(b.run, step, { how: 'landed' }, ++b.now)
  assert.equal(b.check('paid').state, 'accepted')
  assert.equal(b.run.project[0]!.state, 'broken')
  assert.equal(b.slice('pay').accepted?.reason, 'checks')
  b.open('vat')
  b.build('vat')
  assert.deepEqual(b.prove('check', 'vat', 't3').due, ['test vat'])
})

test('accept does not skip a conflict, nor the review of what comes of it', () => {
  const b = one()
  b.open('pay')
  for (let i = 1; i <= LIMITS.checkTries; i++) { b.build('pay'); b.prove('check', 'pay', 't1', ['test paid']) }
  b.act({ kind: 'accept', slice: 'pay' })
  b.prove('check', 'pay', 't1')
  b.review('pay')
  assert.equal(applyGathered(b.run, b.step('merge', 'pay'), { how: 'conflict', files: ['a.ts'] }, ++b.now), false)
  assert.equal(b.slice('pay').why, 'conflict')
  assert.deepEqual(b.slice('pay').conflict, ['a.ts'])
  b.build('pay')
  b.prove('check', 'pay', 't2', ['test paid'])
  assert.equal(b.slice('pay').state, 'reviewing')
})

test('what became of a conflict is reviewed, also when a reviewer has read the same content before', () => {
  const b = one()
  b.open('pay')
  b.build('pay')
  b.prove('check', 'pay', 't1')
  b.review('pay')
  applyGathered(b.run, b.step('merge', 'pay'), { how: 'conflict', files: ['README.md'] }, ++b.now)
  b.build('pay')
  // Its builder took its own version of the file: what had landed in it is gone.
  b.prove('check', 'pay', 't1', [], 'c1')
  assert.equal(b.slice('pay').state, 'reviewing')
  assert.deepEqual([b.slice('pay').conflict, b.slice('pay').joined], [undefined, ['README.md']])
  b.review('pay', [heavy('Takes a line away')])
  assert.deepEqual([b.slice('pay').state, b.slice('pay').why, b.slice('pay').joined], ['building', 'findings', undefined])
  b.build('pay')
  b.prove('check', 'pay', 't2', [], 'c1')
  b.review('pay', [], [{ id: 'f1', state: 'fixed' }])
  assert.equal(b.slice('pay').state, 'merging')
})

test('a builder that goes back to what was reviewed, although something landed since, is reviewed again', () => {
  const b = one()
  b.open('pay')
  b.build('pay')
  b.prove('check', 'pay', 't1')
  b.review('pay')
  // What landed came in without a conflict, and a command fails with it.
  b.prove('merge', 'pay', 't2', ['test paid'], 'c1')
  assert.equal(b.slice('pay').why, 'checks')
  b.build('pay')
  b.prove('check', 'pay', 't1', [], 'c1')
  assert.equal(b.slice('pay').state, 'reviewing')
})

test('the same change is not reviewed twice', () => {
  const b = one()
  b.open('pay')
  b.build('pay')
  b.prove('check', 'pay', 't1')
  b.review('pay')
  b.act({ kind: 'say', id: 'n1', text: 'Does it take cards?', slice: 'pay' })
  b.build('pay')
  b.prove('check', 'pay', 't1')
  assert.deepEqual([b.slice('pay').state, b.slice('pay').reviews.length], ['merging', 1])
})

test('conflicts are bounded', () => {
  const b = one()
  b.open('pay')
  for (let i = 0; i <= LIMITS.conflicts; i++) {
    b.build('pay')
    applyGathered(b.run, b.step('check', 'pay'), { how: 'conflict', files: ['a.ts'] }, ++b.now)
  }
  assert.equal(b.slice('pay').aside?.reason, 'conflict')
})

test('findings: fixed with a test, disputed and decided, set aside after the last round', () => {
  const b = inReview()
  b.review('pay', [heavy('Charges twice'), { severity: 'serious', title: 'Ugly', detail: 'x' }])
  const f = b.slice('pay').reviews[0]!.findings
  assert.deepEqual(f.map(x => [x.id, x.severity]), [['f1', 'serious'], ['f2', 'minor']])
  b.build('pay', { did: 'Fixed.', findings: [{ id: 'f1', why: 'Cannot happen', disputed: true }] })
  assert.equal(f[0]!.state, 'disputed')
  // Nothing changed, and a new review has to decide all the same.
  b.prove('check', 'pay', 't1')
  assert.equal(b.slice('pay').state, 'reviewing')
  assert.ok(b.review('pay').repair?.includes('f1'), 'it has to say what became of f1')
  b.now++
  b.review('pay', [], [{ id: 'f1', state: 'dismissed', why: 'Right.' }])
  assert.equal(b.slice('pay').state, 'merging')

  const c = inReview()
  for (let i = 1; i < LIMITS.reviewRounds; i++) {
    c.review('pay', [heavy(`Bug ${i}`)], Array.from({ length: i - 1 }, (_, n) => ({ id: `f${n + 1}`, state: 'fixed' })))
    c.build('pay')
    c.prove('check', 'pay', `r${i}`)
  }
  c.review('pay', [heavy('Bug last')], [{ id: 'f1', state: 'fixed' }, { id: 'f2', state: 'fixed' }])
  assert.equal(c.slice('pay').aside?.reason, 'findings')
  assert.ok(c.act({ kind: 'dismiss', slice: 'pay', finding: 'f3' }))
  assert.equal(c.slice('pay').state, 'merging')
})

test('what the person dismissed does not count again', () => {
  const b = inReview()
  b.review('pay', [heavy('Charges twice')])
  assert.equal(b.slice('pay').tries.reviews, 1)
  b.act({ kind: 'dismiss', slice: 'pay', finding: 'f1' })
  assert.equal(b.slice('pay').tries.reviews, 0)
  assert.equal(b.slice('pay').state, 'merging', 'nothing is left to fix')
  b.prove('merge', 'pay', 't2', ['test paid'])
  b.build('pay')
  b.prove('check', 'pay', 't3')
  b.review('pay', [heavy('Charges twice.')])
  assert.equal(b.slice('pay').state, 'merging')
  assert.equal(b.slice('pay').tries.reviews, 0)
})

test('words during a turn wait for the next one unless they were handed over', () => {
  const b = one()
  b.open('pay')
  const step = b.step('build', 'pay')
  b.now -= 500 // a clock that is behind
  b.act({ kind: 'say', id: 'n1', text: 'Use Stripe', slice: 'pay' })
  assert.ok(isCurrent(b.run, step))
  applyTurn(b.run, step, said('Done.'), 0, ++b.now)
  assert.equal(b.run.notes[0]!.taken, undefined)
  assert.deepEqual([b.slice('pay').state, b.slice('pay').why], ['building', 'words'])
  const next = b.step('build', 'pay')
  b.act({ kind: 'say', id: 'n2', text: 'And PayPal', slice: 'pay' })
  applyHandedOver(b.run, 'n2', ++b.now)
  applyTurn(b.run, next, said('Done.'), 0, ++b.now)
  assert.ok(b.run.notes.every(n => n.taken))
  assert.equal(b.slice('pay').state, 'checking')
})

test('words are not lost when the turn fails, and the same words count once', () => {
  const b = one()
  b.act({ kind: 'say', id: 'n1', text: 'Use Stripe', slice: 'pay' })
  assert.equal(b.act({ kind: 'say', id: 'n1', text: 'Use Stripe', slice: 'pay' }), false)
  b.open('pay')
  b.turn('build', 'pay', failed('It crashed'))
  assert.equal(b.run.notes[0]!.taken, undefined)
  assert.ok(b.slice('pay').cut)
  b.build('pay')
  assert.ok(b.run.notes[0]!.taken)
})

test('words for a landed slice are for the whole run, with its title', () => {
  const b = one().through('pay')
  applyFolder(b.run, 'plan', null, ++b.now)
  settle(b.run, ++b.now)
  assert.ok(b.act({ kind: 'say', id: 'n1', text: 'Too slow', slice: 'pay' }))
  assert.equal(b.run.status, 'running')
  assert.equal(b.run.notes[0]!.text, 'Slice pay: Too slow')
  assert.deepEqual(b.steps(), ['plan words'])
})

test('words while it lands stay until it has landed', () => {
  const b = inReview()
  b.review('pay')
  const { step } = b.prove('merge', 'pay', 't1')
  applySealed(b.run, step, { commit: 'm1', onto: 'c0' }, ++b.now)
  b.act({ kind: 'say', id: 'n1', text: 'Too slow', slice: 'pay' })
  assert.ok(isCurrent(b.run, step))
  const moved = copy(b.run)
  applyLanded(b.run, step, { how: 'landed' }, ++b.now)
  assert.equal(b.run.notes[0]!.slice, undefined)
  applyLanded(moved, step, { how: 'moved' }, b.now)
  assert.equal(moved.slices[0]!.why, 'words')
})

test('a question waits for the person, and words answer it', () => {
  const b = one()
  b.open('pay')
  b.build('pay', { did: 'Began.', ask: 'Which provider?' })
  assert.deepEqual([b.slice('pay').aside?.reason, b.slice('pay').aside?.detail], ['question', 'Which provider?'])
  b.act({ kind: 'say', id: 'n1', text: 'Stripe', slice: 'pay' })
  assert.deepEqual(b.steps().filter(s => s.startsWith('build')), ['build pay'])
})

test('another command: at once in auto, with the person otherwise', () => {
  const reply = { did: 'Built.', commands: [{ check: 'paid', command: 'test better' }, { check: 'other', command: 'rm' }] }
  const b = one()
  b.open('pay')
  b.build('pay', reply)
  assert.deepEqual([b.check('paid').command, b.check('paid').planned], ['test better', 'test paid'])
  assert.equal(b.slice('pay').state, 'checking')
  for (const ok of [true, false]) {
    const c = new Bench({ mode: 'edits' }).plan({ slices: { pay: { checks: ['paid'] } } })
    settle(c.run, ++c.now)
    assert.equal(c.run.rest?.reason, 'plan', 'it always asks first')
    c.act({ kind: 'approve' })
    c.open('pay')
    c.build('pay', reply)
    assert.equal(c.slice('pay').aside?.reason, 'command')
    assert.equal(c.check('paid').command, 'test paid')
    c.act({ kind: 'command', slice: 'pay', ok })
    assert.equal(c.check('paid').command, ok ? 'test better' : 'test paid')
    assert.equal(c.slice('pay').state, ok ? 'checking' : 'building')
  }
})

test('new commands after the approval need another one, except in auto', () => {
  const change = block('change', {
    say: 'I add refunds.', checks: { add: [{ id: 'refunded', text: 'Refunds work.', command: 'test refund' }] },
    slices: { add: [{ id: 'refund', title: 'Refund', brief: 'Build it.', checks: ['refunded'] }] },
  })
  for (const mode of ['auto', 'edits'] as const) {
    const b = new Bench({ mode }).plan({ slices: { pay: { checks: ['paid'] } } })
    if (mode !== 'auto') b.act({ kind: 'approve' })
    b.open('pay')
    b.act({ kind: 'say', id: 'n1', text: 'Refunds too' })
    b.turn('plan', undefined, said(change))
    assert.ok(b.slice('refund'))
    assert.equal(b.slice('refund').from, 'person')
    assert.equal(b.run.notes.at(-1)!.text, 'I add refunds.')
    if (mode === 'auto') assert.ok(b.run.plan?.approvedAt)
    else {
      assert.deepEqual(b.steps(), [])
      settle(b.run, ++b.now)
      assert.equal(b.run.rest?.reason, 'plan')
      b.act({ kind: 'approve' })
    }
    // Its command has to fail before anybody builds it.
    assert.ok(!b.steps().includes('open refund'))
    b.try(() => false)
    assert.ok(b.steps().includes('open refund'))
  }
})

test('nothing changed: proven by its commands, or the person is asked', () => {
  const empty: Gathered = { how: 'empty', commit: 'c0', tree: 't0', brought: [] }
  const b = one()
  b.open('pay')
  b.build('pay')
  const step = b.step('check', 'pay')
  assert.ok(applyGathered(b.run, step, empty, ++b.now))
  b.commands(step, 'pay')
  assert.equal(applyProven(b.run, step, ++b.now), false)
  assert.equal(b.slice('pay').state, 'merged')
  assert.equal(b.slice('pay').landed, undefined)
  assert.equal(b.check('paid').state, 'passed')

  const c = new Bench().plan({ slices: { pay: { checks: ['nice'] } }, look: ['nice'] })
  c.open('pay')
  c.build('pay', { did: 'I could not look at it.' })
  assert.equal(applyGathered(c.run, c.step('check', 'pay'), empty, ++c.now), false)
  assert.deepEqual([c.slice('pay').state, c.slice('pay').why, c.slice('pay').did], ['building', 'build', undefined], 'its builder is asked once more')
  c.build('pay', { did: 'It reads well already.' })
  assert.equal(applyGathered(c.run, c.step('check', 'pay'), empty, ++c.now), false)
  assert.deepEqual([c.slice('pay').aside?.reason, c.slice('pay').aside?.detail], ['empty', 'It reads well already.'])
  c.act({ kind: 'accept', slice: 'pay' })
  assert.equal(c.slice('pay').state, 'merged')
})

test('looking: no makes a slice for it, yes settles it', () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['nice'] } }, look: ['nice'] })
  assert.equal(b.act({ kind: 'look', check: 'nice', ok: true }), false, 'nothing to look at yet')
  b.through('pay')
  applyFolder(b.run, 'plan', null, ++b.now)
  settle(b.run, ++b.now)
  assert.equal(b.run.rest?.reason, 'look')
  assert.ok(b.act({ kind: 'look', check: 'nice', ok: false, text: 'Too dark' }))
  assert.deepEqual([b.check('nice').state, b.check('nice').said], ['failed', 'Too dark'])
  assert.deepEqual(b.steps(), ['open fix-nice'])
  assert.match(b.slice('fix-nice').brief, /Too dark/)
  b.through('fix-nice')
  assert.equal(b.check('nice').state, 'open')
  assert.ok(b.act({ kind: 'look', check: 'nice', ok: true }))
  assert.equal(b.check('nice').state, 'passed')
})

test('a picture of what is wrong goes to whoever puts it right', () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['nice'] } }, look: ['nice'] }).through('pay')
  applyFolder(b.run, 'plan', null, ++b.now)
  settle(b.run, ++b.now)
  const attachments = [{ id: 'p', name: 'dark.png', path: '/p/dark.png', mime: 'image/png', size: 9, kind: 'image' as const }]
  assert.ok(b.act({ kind: 'look', check: 'nice', ok: false, text: 'Too dark', attachments }))
  b.open('fix-nice')
  const turn = turnFor(b.run, b.step('build', 'fix-nice'), folder('fix-nice'))
  assert.deepEqual(turn.attachments.map(a => a.path), ['/p/dark.png'])
  assert.match(turn.prompt, /Too dark/)
  // A yes needs nobody, so its files go nowhere.
  const c = new Bench().plan({ slices: { pay: { checks: ['nice'] } }, look: ['nice'] }).through('pay')
  applyFolder(c.run, 'plan', null, ++c.now)
  settle(c.run, ++c.now)
  c.act({ kind: 'look', check: 'nice', ok: true, attachments })
  assert.deepEqual(c.run.notes, [])
})

/** Two slices landed: one with a serious problem the person let pass and a small one, the other with a small one. The run is done. */
const leftOver = () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } } })
  for (const [id, findings] of [['pay', [heavy('Charges twice'), { severity: 'minor', title: 'Slow list', detail: 'After 1000 rows.' }]], ['vat', [{ severity: 'minor', title: 'Rounds down', detail: 'By a cent.' }]]] as const) {
    b.open(id)
    b.build(id)
    b.prove('check', id, `t-${id}`)
    b.review(id, [...findings])
    if (id === 'pay') b.slice(id).reviews[0]!.findings[0]!.state = 'accepted'
    if (b.slice(id).state === 'building') Object.assign(b.slice(id), { state: 'merging', why: undefined })
    b.land(id, `t-${id}`)
  }
  for (const place of ['pay', 'vat', 'plan']) applyFolder(b.run, place, null, ++b.now)
  if (b.steps().includes('last')) b.turn('last', undefined, said(block('last', { summary: 'It works.' })))
  applyFolder(b.run, 'last', null, ++b.now)
  assert.equal(settle(b.run, ++b.now), 'done')
  return b
}

test('what reviewers still see is put right by one slice, when the person asks for it', () => {
  const b = leftOver()
  assert.deepEqual(findingsLeft(b.run).map(l => [l.slice, l.finding.title]), [['pay', 'Charges twice'], ['pay', 'Slow list'], ['vat', 'Rounds down']])
  assert.ok(b.act({ kind: 'mend', title: 'Beheben, was noch offen war' }))
  const s = b.slice('mend')
  assert.deepEqual([b.run.status, b.steps(), s.title, s.from, s.checks], ['running', ['open mend'], 'Beheben, was noch offen war', 'person', []])
  assert.deepEqual(s.mends!.map(m => m.slice), ['pay', 'pay', 'vat'])
  for (const title of ['Charges twice', 'Slow list', 'Rounds down']) assert.ok(s.brief.includes(title))
  assert.deepEqual(findingsLeft(b.run), [], 'somebody is at it')
  assert.equal(b.act({ kind: 'mend', title: 'Once more' }), false, 'a second click')
  b.through('mend')
  assert.deepEqual(findingsLeft(b.run), [])
  // Taken out again, they are back.
  assert.ok(b.act({ kind: 'undo', slice: 'mend' }))
  applyUndone(b.run, b.step('undo', 'mend'), { how: 'landed', commit: 'u1' }, ++b.now)
  assert.equal(findingsLeft(b.run).length, 3)
  assert.ok(b.act({ kind: 'mend', title: '' }))
  assert.equal(b.slice('mend-2').title, 'Charges twice', 'no name of its own: the first of them')
})

test('one thing that is still open is a slice too, and nothing open gives none', () => {
  const b = leftOver()
  for (const s of b.run.slices) for (const f of s.reviews.flatMap(r => r.findings)) if (f.title !== 'Rounds down') f.state = 'fixed'
  assert.ok(b.act({ kind: 'mend', title: 'Fix: Rounds down' }))
  assert.equal(b.slice('mend').title, 'Fix: Rounds down')
  const c = new Bench().plan({ slices: { pay: { checks: ['paid'] } } }).through('pay')
  assert.equal(c.act({ kind: 'mend', title: 'Fix it' }), false)
  // Nothing has landed yet, so what its reviewer sees goes to its builder.
  const d = inReview()
  d.review('pay', [{ severity: 'minor', title: 'Slow list' }])
  assert.equal(d.act({ kind: 'mend', title: 'Fix it' }), false)
})

test('what is taken out takes along what is still open in it, and the slice that was only there for that', () => {
  const b = leftOver()
  assert.ok(b.act({ kind: 'undo', slice: 'pay' }))
  assert.deepEqual(findingsLeft(b.run).map(l => l.slice), ['vat'], 'nothing is put right in something that goes')
  applyUndone(b.run, b.step('undo', 'pay'), { how: 'yours', files: ['a.ts'] }, ++b.now)
  assert.deepEqual(findingsLeft(b.run).map(l => l.slice), ['pay', 'pay', 'vat'], 'it stays in')

  const out = (more: (b: Bench) => void) => {
    const b = leftOver()
    for (const f of b.slice('vat').reviews[0]!.findings) f.state = 'fixed'
    assert.ok(b.act({ kind: 'mend', title: 'Fix it' }))
    more(b)
    assert.ok(b.act({ kind: 'undo', slice: 'pay' }))
    applyUndone(b.run, b.step('undo', 'pay'), { how: 'landed', commit: 'u1' }, ++b.now)
    return b
  }
  const gone = out(() => {})
  assert.deepEqual([gone.slice('mend').state, gone.steps()], ['dropped', []])
  assert.equal(settle(gone.run, ++gone.now), 'done')
  const begun = out((b) => { b.open('mend'); begin(b.run, b.step('build', 'mend'), ++b.now) })
  assert.equal(begun.slice('mend').state, 'dropped', 'also when its builder is at it')
  // The person has said more to it, or it is there for something else too.
  assert.equal(out((b) => { b.act({ kind: 'say', id: 'n1', text: 'Show the VAT too', slice: 'mend' }) }).slice('mend').state, 'waiting')
  assert.equal(out((b) => { b.slice('mend').mends!.push({ slice: 'vat', finding: 'f1' }) }).slice('mend').state, 'waiting')
})

test('a slice that is to put something right and changes nothing: the person says whether that is fine', () => {
  const b = one()
  b.open('pay')
  b.build('pay')
  b.prove('check', 'pay', 't1')
  b.review('pay', [{ severity: 'minor', title: 'Slow list' }])
  b.land('pay', 't1')
  for (const place of ['pay', 'plan']) applyFolder(b.run, place, null, ++b.now)
  assert.equal(settle(b.run, ++b.now), 'done')
  assert.equal(wholeOf(b.run), 'Built pay.')
  assert.ok(b.act({ kind: 'mend', title: 'Fix: Slow list' }))
  b.open('mend')
  for (let i = 0; i < 2; i++) {
    b.build('mend', { did: 'The list has pages already.' })
    applyGathered(b.run, b.step('check', 'mend'), { how: 'same', commit: 'c0', tree: 't0', brought: [] }, ++b.now)
  }
  assert.equal(b.slice('mend').aside?.reason, 'empty')
  assert.ok(b.act({ kind: 'accept', slice: 'mend' }))
  applyFolder(b.run, 'mend', null, ++b.now)
  assert.equal(settle(b.run, ++b.now), 'done')
  assert.deepEqual([findingsLeft(b.run), wholeOf(b.run)], [[], 'Built pay.'], 'what the run brought is still what it was')
})

test('one press takes as much as one slice can, and there is no button without room for a slice', () => {
  const b = leftOver()
  const many = Array.from({ length: LIMITS.findings + 5 }, (_, i) => ({ id: `m${i}`, title: `Small ${i}`, detail: '', severity: 'minor' as const, state: 'open' as const }))
  b.slice('vat').reviews[0]!.findings = many
  assert.equal(mendable(b.run).length, LIMITS.findings)
  assert.ok(b.act({ kind: 'mend', title: 'Fix' }))
  assert.equal(b.slice('mend').mends!.length, LIMITS.findings)
  assert.equal(findingsLeft(b.run).length, 7, 'the others are for the next press')
  while (b.run.slices.length < LIMITS.slicesEver) b.run.slices.push({ ...copy(b.slice('vat')), id: `z${b.run.slices.length}`, reviews: [] })
  assert.deepEqual([mendable(b.run), b.act({ kind: 'mend', title: 'Fix' })], [[], false])
})

test('undo: taken out, or a reason why not', () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } } }).through('pay').through('vat')
  assert.ok(b.act({ kind: 'undo', slice: 'pay' }))
  applyUndone(b.run, b.step('undo', 'pay'), { how: 'checks', failed: [ran('test vat', 1, 'u1', 5000)] }, 5001)
  assert.deepEqual(b.slice('pay').undo?.problem, { reason: 'checks', detail: 'test vat' })
  assert.ok(!b.steps().includes('undo pay'))
  b.act({ kind: 'undo', slice: 'pay', force: true })
  applyUndone(b.run, b.step('undo', 'pay'), { how: 'landed', commit: 'u1' }, 5002)
  assert.equal(b.slice('pay').state, 'dropped')
  assert.equal(b.slice('pay').landed?.undone?.commit, 'u1')
  assert.equal(b.check('paid').state, 'left-out')
  assert.equal(b.check('vat').state, 'accepted', 'taken out although this fails without it')
  b.act({ kind: 'undo', slice: 'vat' })
  assert.ok(b.act({ kind: 'keep', slice: 'vat' }))
  assert.equal(b.slice('vat').undo, undefined)
})

test('drop: what only it built is left out, and nobody waits for it', () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['paid', 'both'] }, vat: { checks: ['both'], after: ['pay'] } } })
  b.open('pay')
  assert.ok(b.act({ kind: 'drop', slices: ['pay', 'nope'] }))
  assert.equal(b.check('paid').state, 'left-out')
  assert.equal(b.check('both').state, 'open')
  assert.deepEqual(b.steps().slice(0, 1), ['open vat'])
  assert.ok(b.steps().includes('close pay'))
})

test('a limit holds the agent, not the run; success ends the hold', () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } } })
  b.open('pay')
  b.open('vat')
  const [first, second] = [b.step('build', 'pay'), b.step('build', 'vat')]
  applyTurn(b.run, first, failed('Usage limit reached'), 0, ++b.now)
  applyTurn(b.run, second, failed('Usage limit reached'), 0, ++b.now)
  assert.equal(b.run.holds.length, 1)
  assert.equal(b.run.holds[0]!.tries, 1)
  assert.equal(b.slice('pay').tries.turns, 0, 'waiting is no try')
  const until = wakeAt(b.run, b.now)!
  assert.ok(until - b.now > 4 * 60_000 && until - b.now <= 5 * 60_000)
  assert.ok(!b.steps().some(s => s.startsWith('build')))
  b.now = until
  b.turn('build', 'pay', failed('Try again in 20 minutes: rate limit'))
  assert.equal(b.run.holds[0]!.tries, 2)
  assert.equal(b.run.holds[0]!.until! - b.now, 20 * 60_000)
  assert.ok(b.act({ kind: 'now' }))
  b.build('pay')
  assert.equal(b.run.holds.length, 0)
})

test('a sign-in rests the run only when nothing else goes on', () => {
  const b = inReview()
  b.turn('review', 'pay', failed('Not logged in'))
  assert.equal(wakeAt(b.run, b.now), null)
  applyFolder(b.run, 'plan', null, ++b.now)
  assert.deepEqual(b.steps(), [])
  settle(b.run, ++b.now)
  assert.deepEqual([b.run.rest?.reason, b.run.rest?.agent], ['signin', 'codex'])
  // Another reviewer can go on.
  assert.ok(b.act({ kind: 'settings', patch: { reviewer: { agent: 'claude', model: 'opus', effort: null } } }))
  assert.deepEqual([b.run.status, ...b.steps()], ['running', 'review pay'])
})

test('an agent that fails again and again is set aside; an unreadable reply is sent back once', () => {
  const b = inReview()
  for (let i = 0; i < LIMITS.failures; i++) {
    const step = b.step('review', 'pay')
    const { repair } = applyTurn(b.run, step, said('Looks fine to me.'), 0, ++b.now)
    assert.match(repair!, /mango-review/)
    assert.ok(isCurrent(b.run, step))
    assert.deepEqual(applyTurn(b.run, step, said('Really.'), 1, ++b.now), {})
  }
  assert.equal(b.slice('pay').aside?.reason, 'agent')
  assert.equal(b.slice('pay').aside?.back, 'reviewing')
  b.act({ kind: 'again', slice: 'pay' })
  assert.equal(b.slice('pay').state, 'reviewing')
})

test('the planner fails, and the run rests until somebody resumes it', () => {
  const b = new Bench()
  for (let i = 0; i < LIMITS.failures; i++) b.turn('plan', undefined, failed('Boom'))
  assert.deepEqual(b.steps(), [])
  assert.equal(settle(b.run, ++b.now), 'waiting')
  assert.deepEqual([b.run.rest?.reason, b.run.rest?.detail], ['failed', 'Boom'])
  assert.ok(resumeRun(b.run, ++b.now))
  assert.equal(b.run.planner.tries, 0)
  assert.deepEqual(b.steps(), ['plan new'])
})

test('a turn stopped in its chat: the slice waits, or the run is paused', () => {
  const b = one()
  b.open('pay')
  b.turn('build', 'pay', { status: 'stopped', text: '' })
  assert.deepEqual([b.slice('pay').aside?.reason, b.slice('pay').aside?.back, b.slice('pay').cut], ['stopped', 'building', true])
  const c = new Bench()
  c.turn('plan', undefined, { status: 'stopped', text: '' })
  assert.equal(settle(c.run, ++c.now), 'paused')
  assert.equal(c.run.rest?.reason, 'stopped')
})

test('pause marks the turns that were cut off, resume goes on', () => {
  const b = one()
  b.open('pay')
  const step = b.step('build', 'pay')
  pauseRun(b.run, 'closed', ++b.now)
  assert.deepEqual([b.run.status, b.run.rest?.reason, b.slice('pay').cut, b.slice('pay').now], ['paused', 'closed', true, undefined])
  assert.equal(isCurrent(b.run, step), false)
  b.act({ kind: 'say', id: 'n1', text: 'Hurry' })
  assert.equal(b.run.status, 'paused')
  assert.ok(resumeRun(b.run, ++b.now))
  assert.equal(resumeRun(b.run, ++b.now), false)
  assert.ok(b.steps().includes('build pay'))
})

test('turns are bounded over restarts', () => {
  const b = one()
  b.open('pay')
  for (let i = 0; i < LIMITS.turns; i++) {
    b.step('build', 'pay')
    pauseRun(b.run, 'gone', ++b.now)
    resumeRun(b.run, ++b.now)
  }
  assert.equal(b.slice('pay').aside?.reason, 'agent')
})

test('the trial: corrected twice at most, then broken commands block nothing', () => {
  const b = new Bench()
  const plan = said(block('plan', planValue({ slices: { pay: { checks: ['paid'] } }, project: ['lint'], already: ['login'] })))
  b.turn('plan', undefined, plan)
  b.try(() => false)
  for (let i = 0; i < LIMITS.corrections; i++) {
    assert.deepEqual(b.steps(), ['plan correct'])
    b.turn('plan', undefined, plan)
  }
  assert.equal(b.run.plan!.corrections, LIMITS.corrections)
  assert.equal(b.run.project[0]!.state, 'broken')
  assert.ok(b.run.plan!.approvedAt)
  // What was to be true already is not: now somebody has to make it true.
  assert.equal(b.check('login').already, undefined)
  assert.deepEqual(b.slice('pay').checks, ['paid', 'login'])
})

test('a check that passes before anything was built is trouble', () => {
  const b = new Bench()
  b.turn('plan', undefined, said(block('plan', planValue({ slices: { pay: { checks: ['paid'] } } }))))
  b.try(() => true)
  assert.deepEqual(b.steps(), ['plan correct'])
})

test('answers go to the planner, unless they are what it assumed', () => {
  const b = new Bench({ askFirst: true }).plan({ slices: { pay: { checks: ['paid'] } }, questions: [{ text: 'Which?', options: ['A', 'B'], assumed: 'A' }] })
  settle(b.run, ++b.now)
  assert.ok(b.act({ kind: 'answer', answers: { q1: 'A' } }))
  assert.equal(b.run.status, 'waiting')
  assert.ok(b.act({ kind: 'answer', answers: { q1: 'B', constructor: 'x' } }))
  assert.deepEqual([b.run.status, ...b.steps()], ['running', 'plan answers'])
  b.turn('plan', undefined, said(block('plan', planValue({ slices: { pay: { checks: ['paid'] } } }))))
  assert.deepEqual(b.run.plan!.questions, [])
  // The same commands do not run again.
  assert.deepEqual(b.steps(), [])
})

test('the plan by hand: anything before approval, later what has not started', () => {
  const b = new Bench({ askFirst: true }).plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'], after: ['pay'] } } })
  settle(b.run, ++b.now)
  const edit = (edit: Parameters<typeof act>[1] extends infer A ? A extends { kind: 'edit'; edit: infer E } ? E : never : never) => b.act({ kind: 'edit', edit })
  assert.equal(edit({ what: 'slice', id: 'pay', after: ['vat'] }), false, 'a circle')
  assert.equal(edit({ what: 'check', id: 'paid', command: 'a\nb' }), false)
  assert.ok(edit({ what: 'check', id: 'paid', command: 'test new' }))
  assert.deepEqual([b.run.status, ...b.steps()], ['running', 'try'])
  b.try(() => false)
  assert.ok(edit({ what: 'add-check', id: 'extra', text: 'More is true', command: null }))
  assert.deepEqual(b.slice('vat').checks, ['vat', 'extra'])
  assert.ok(edit({ what: 'add-slice', id: 'more', title: 'More', brief: '', after: ['vat', 'nope'] }))
  assert.deepEqual(b.slice('more').after, ['vat'])
  assert.ok(edit({ what: 'move-slice', id: 'more', to: 0 }))
  assert.equal(b.run.slices[0]!.id, 'more')
  assert.ok(edit({ what: 'remove-slice', id: 'vat' }))
  assert.deepEqual(b.slice('more').after, [])
  assert.equal(b.check('vat').state, 'left-out')
  b.act({ kind: 'approve' })
  b.open('more')
  assert.equal(edit({ what: 'slice', id: 'more', title: 'Other' }), false)
  assert.ok(edit({ what: 'slice', id: 'pay', title: 'Other' }))
})

test('the last look adds slices, and runs again only when more has landed, twice at most', () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } } }).through('pay').through('vat')
  applyFolder(b.run, 'plan', null, ++b.now)
  assert.deepEqual(b.steps(), ['last'])
  b.turn('last', undefined, said(block('last', { summary: 'Nearly.', checks: [{ id: 'all', text: 'All works.', command: 'test all' }], slices: [{ id: 'rest', title: 'Rest', brief: 'Do it.', checks: ['all'] }] })))
  assert.equal(b.slice('rest').from, 'last')
  b.try(() => false)
  b.through('rest')
  b.turn('last', undefined, said(block('last', { summary: 'All there.', checks: [], slices: [] })))
  assert.equal(b.run.summary, 'All there.')
  assert.equal(settle(b.run, ++b.now), 'done')
  b.act({ kind: 'edit', edit: { what: 'add-slice', id: 'new', title: 'New', brief: '' } })
  b.through('new')
  assert.deepEqual(b.steps(), [])
})

test('the person\'s own files, a moving branch and a disk that refuses', () => {
  const at = (how: 'yours' | 'moved') => {
    const b = inReview()
    b.review('pay')
    const step = b.prove('merge', 'pay', 't1').step
    applySealed(b.run, step, { commit: 'm', onto: 'c0' }, ++b.now)
    applyLanded(b.run, step, how === 'yours' ? { how, files: ['a.ts'] } : { how }, ++b.now)
    return b
  }
  const b = at('yours')
  assert.deepEqual([b.slice('pay').aside?.reason, b.slice('pay').aside?.files, b.slice('pay').landing], ['yours', ['a.ts'], undefined])
  b.act({ kind: 'again', slice: 'pay' })
  assert.deepEqual(b.land('pay', 't1'), [])
  const c = at('moved')
  for (let i = 1; i <= LIMITS.moved; i++) {
    assert.equal(c.slice('pay').state, 'merging')
    applyLanded(c.run, c.step('merge', 'pay'), { how: 'moved' }, ++c.now)
  }
  assert.equal(c.slice('pay').aside?.reason, 'folder')
  const d = one()
  applyTrouble(d.run, d.step('open', 'pay'), 'Disk full', ++d.now)
  assert.deepEqual([d.slice('pay').aside?.reason, d.slice('pay').aside?.back], ['folder', 'waiting'])
  d.act({ kind: 'again', slice: 'pay' })
  assert.ok(d.steps().includes('open pay'))
})

test('words cut off a trial, not the planner\'s own turn', () => {
  const b = new Bench()
  const plan = b.step('plan')
  b.act({ kind: 'say', id: 'n1', text: 'In blue' })
  assert.ok(isCurrent(b.run, plan))
  applyTurn(b.run, plan, said(block('plan', planValue({ slices: { pay: { checks: ['paid'] } } }))), 0, ++b.now)
  assert.deepEqual(b.steps(), ['plan words'])
  b.turn('plan', undefined, said(block('plan', planValue({ slices: { pay: { checks: ['paid'] } } }))))
  assert.ok(b.run.notes[0]!.taken)
  const trial = b.step('try')
  b.act({ kind: 'say', id: 'n2', text: 'In red' })
  assert.equal(isCurrent(b.run, trial), false)
})

test('approving during the trial starts building, and the trial goes on under its new rules', () => {
  const b = new Bench({ askFirst: true })
  b.turn('plan', undefined, said(block('plan', planValue({ slices: { pay: { checks: ['paid', 'once'] }, vat: {} }, project: ['lint', 'types'] }))))
  const step = b.step('try')
  applyCommand(b.run, step, ran('lint', 1, 'base'), ++b.now)
  assert.ok(b.act({ kind: 'approve' }))
  assert.ok(isCurrent(b.run, step))
  assert.deepEqual(b.run.project.map(p => p.state), ['broken', 'untried'])
  assert.deepEqual(b.steps(), ['try', 'open vat'], 'only a slice whose own commands are still tried waits')
  assert.deepEqual(commandsDue(b.run, step), ['types', 'test paid', 'test once'])
  applyCommand(b.run, step, ran('types', 0, 'base'), ++b.now)
  applyCommand(b.run, step, ran('test paid', 1, 'base'), ++b.now)
  applyCommand(b.run, step, ran('test once', 0, 'base'), ++b.now)
  applyTried(b.run, step, ++b.now)
  assert.equal(b.run.project[1]!.state, 'works')
  assert.equal(b.check('paid').run?.code, 1)
  assert.deepEqual([b.check('once').command, b.check('once').hollow, b.check('once').run], [null, 'test once', undefined])
  assert.ok(b.steps().includes('open pay'))
})

test('pictures come after the turn', () => {
  const b = one()
  b.open('pay')
  const step = b.step('build', 'pay')
  assert.deepEqual(applyTurn(b.run, step, said(block('slice', { did: 'Built.', pictures: ['shot.png', 'x.exe'] })), 0, ++b.now).pictures, ['shot.png'])
  applyPicture(b.run, step, { id: 'p1', name: 'shot.png', path: '/data/shot.png', mime: 'image/png', size: 9, kind: 'image' }, ++b.now)
  assert.equal(b.slice('pay').pictures.length, 1)
  assert.deepEqual(restoreRun(copy(b.run)), copy(b.run))
})

test('more in work than agents may be at work: they take turns', () => {
  const b = new Bench({ atOnce: 2 }).plan({ slices: { a: { checks: ['ca'] }, b: { checks: ['cb'] }, c: { checks: ['cc'] } } })
  b.open('a')
  b.turn('build', 'a', { status: 'stopped', text: '' })
  b.open('b')
  b.open('c')
  b.act({ kind: 'again', slice: 'a' })
  assert.equal(nextSteps(b.run, b.now).filter(s => s.kind === 'build').length, 2)
  b.act({ kind: 'settings', patch: { atOnce: 9 } })
  assert.equal(b.run.settings.atOnce, LIMITS.atOnce)
  assert.equal(nextSteps(b.run, b.now).filter(s => s.kind === 'build').length, 3)
  assert.equal(b.run.settings.reviewer.agent, codex.agent)
  applyFolder(b.run, 'b', folder('b'), b.now)
})

test('any value may come in as an action: what does not fit changes nothing', () => {
  let n = 7
  const next = (max: number) => (n = (n * 48271) % 2147483647) % max
  const kinds = ['approve', 'answer', 'say', 'again', 'accept', 'drop', 'undo', 'keep', 'dismiss', 'command', 'look', 'leave', 'hint', 'edit', 'settings', 'now', 'constructor', '__proto__']
  const whats = ['title', 'check', 'add-check', 'remove-check', 'slice', 'add-slice', 'remove-slice', 'move-slice', 'project', 'toString']
  const huge = 'x'.repeat(2_000_000)
  const values: (() => unknown)[] = [
    () => null, () => 7, () => -1e300, () => true, () => '', () => 'pay', () => 'paid', () => '__proto__', () => 'constructor', () => 'a\nb\u202e', () => huge, () => [], () => ({}),
    () => ['pay', 3, null], () => [{ path: 7 }, null, { id: 'a', name: huge, path: '/x', kind: 'image', thumb: 'javascript:' }], () => ({ agent: 'nobody' }), () => ({ q1: ['x'] }),
    () => JSON.parse('{"__proto__": {"polluted": true}, "agent": "codex", "model": 5}'),
  ]
  const value = () => values[next(values.length)]!()
  const keys = ['id', 'text', 'slice', 'slices', 'check', 'checks', 'after', 'ok', 'force', 'finding', 'attachments', 'answers', 'title', 'brings', 'brief', 'command', 'commands', 'setup', 'to', 'builder', 'reviewer', 'planner', 'atOnce']
  const some = () => Object.fromEntries(keys.filter(() => next(3)).map(k => [k, value()]))
  const start = one()
  start.open('pay')
  let taken = 0
  for (let i = 0; i < 4000; i++) {
    const run = restoreRun(copy(start.run))!
    const before = JSON.stringify(run)
    const action = i % 40 ? { ...some(), kind: kinds[next(kinds.length)], patch: some(), edit: next(9) ? { ...some(), what: whats[next(whats.length)] } : value() } : value()
    const did = act(run, action as Parameters<typeof act>[1], 5000)
    if (!did) assert.equal(JSON.stringify(run), before)
    else {
      taken++
      const after = JSON.stringify(run)
      assert.ok(after.length < before.length + 60_000, 'cut')
      assert.deepEqual(restoreRun(JSON.parse(after)), JSON.parse(after), 'cleaned')
    }
  }
  assert.ok(taken > 50, `${taken} taken`)
  assert.equal(({} as Record<string, unknown>).polluted, undefined)
})

test('a note dated ahead of the clock is taken by the turn that had it', () => {
  const b = one()
  b.open('pay')
  act(b.run, { kind: 'say', id: 'n1', text: 'Use Stripe', slice: 'pay' }, b.now + 1e9)
  act(b.run, { kind: 'say', id: 'n2', text: 'In blue' }, b.now + 1e9)
  b.build('pay')
  assert.equal(b.slice('pay').state, 'checking')
  b.turn('plan', undefined, said(block('change', { say: 'Yes.' })))
  assert.ok(b.run.notes.filter(n => n.by === 'person').every(n => n.taken && !n.given))
  assert.ok(!b.steps().includes('plan words'))
})

test('words a builder had are not taken for the planner\'s when their slice has landed', () => {
  const b = one()
  b.open('pay')
  b.act({ kind: 'say', id: 'n1', text: 'Use Stripe', slice: 'pay' })
  b.step('build', 'pay')
  b.run.notes[0]!.given = true
  b.slice('pay').state = 'merging'
  b.slice('pay').change = { commit: 'c', tree: 't', onto: 'c0', shown: 'c', files: [] }
  b.slice('pay').landing = { commit: 'm', onto: 'c0' }
  applyLanded(b.run, { kind: 'merge', slice: 'pay', turn: b.slice('pay').turn }, { how: 'landed' }, ++b.now)
  assert.equal(b.run.notes[0]!.given, undefined)
  assert.ok(b.steps().includes('plan words'))
})

test('a copy a reviewer was in is put back, also after a crash and words', () => {
  const b = inReview()
  b.step('review', 'pay')
  assert.equal(b.slice('pay').restore, 'c-t1')
  pauseRun(b.run, 'gone', ++b.now)
  b.run = restoreRun(copy(b.run))!
  b.act({ kind: 'say', id: 'n1', text: 'In blue', slice: 'pay' })
  resumeRun(b.run, ++b.now)
  assert.ok(b.steps().includes('build pay'))
  assert.equal(b.slice('pay').restore, 'c-t1')
  const { seq } = b.run
  applyRestored(b.run, 'pay', ++b.now)
  applyRestored(b.run, 'pay', ++b.now)
  assert.deepEqual([b.slice('pay').restore, b.run.seq], [undefined, seq + 1])
  b.slice('pay').restore = 'c-t1'
  applyFolder(b.run, 'pay', null, ++b.now)
  assert.equal(b.slice('pay').restore, undefined)
})

test('what failed and is not needed any more holds nothing: the run waits for the person', () => {
  const b = new Bench({ askFirst: true })
  applyFolder(b.run, 'plan', folder('plan'), b.now)
  b.turn('plan', undefined, said(block('plan', planValue({ slices: { pay: { checks: ['paid'] }, mail: { checks: ['sent'] } } }))))
  // One of its checks passes before anything is built: the planner has to correct that.
  b.try(c => c === 'test paid')
  const step = b.step('plan')
  assert.equal(step.why, 'correct')
  b.act({ kind: 'drop', slices: ['pay'] })
  applyTrouble(b.run, step, 'The disk is full.', ++b.now)
  assert.equal(settle(b.run, ++b.now), 'waiting')
  assert.equal(b.run.rest?.reason, 'folder')
  assert.ok(resumeRun(b.run, ++b.now))
  assert.equal(settle(b.run, ++b.now), 'waiting')
  assert.equal(b.run.rest?.reason, 'plan')
})

/** A crash after the record was saved for landing, and `land` is refused when it is asked again. */
const forgotten = () => {
  const b = inReview()
  b.review('pay')
  applySealed(b.run, b.prove('merge', 'pay', 't1').step, { commit: 'm', onto: 'c0' }, ++b.now)
  pauseRun(b.run, 'gone', ++b.now)
  resumeRun(b.run, ++b.now)
  const step = b.step('merge', 'pay')
  assert.equal(b.gather(step, 't2'), false, 'nothing is gathered before that is known')
  applyTrouble(b.run, step, 'A merge is going on.', ++b.now)
  assert.deepEqual([b.slice('pay').state, b.slice('pay').landing?.commit], ['aside', 'm'])
  return b
}

test('dropped while its commit may be on the branch: taken out again, or dropped', () => {
  for (const how of ['landed', 'moved', 'yours'] as const) {
    const b = forgotten()
    assert.ok(b.act({ kind: 'drop', slices: ['pay'] }))
    assert.equal(b.act({ kind: 'drop', slices: ['pay'] }), false)
    assert.deepEqual([b.slice('pay').state, b.slice('pay').leave], ['merging', true])
    // Trouble once more changes nothing about that.
    applyTrouble(b.run, b.step('merge', 'pay'), 'Still.', ++b.now)
    assert.deepEqual(restoreRun(copy(b.run)), copy(b.run))
    assert.deepEqual([b.slice('pay').state, b.slice('pay').leave, b.slice('pay').landing?.commit], ['aside', true, 'm'])
    b.act({ kind: 'again', slice: 'pay' })
    applyLanded(b.run, b.step('merge', 'pay'), how === 'yours' ? { how, files: ['a.ts'] } : { how }, ++b.now)
    const s = b.slice('pay')
    assert.deepEqual([s.landing, s.leave], [undefined, undefined])
    if (how === 'landed') {
      assert.equal(s.state, 'merged')
      assert.ok(b.steps().includes('undo pay'))
    } else {
      assert.equal(s.state, 'dropped')
      assert.equal(b.check('paid').state, 'left-out')
    }
  }
})

test('words while its commit may be on the branch wait until that is known', () => {
  for (const how of ['landed', 'moved'] as const) {
    const b = forgotten()
    b.act({ kind: 'say', id: 'n1', text: 'In blue', slice: 'pay' })
    assert.deepEqual([b.slice('pay').state, b.slice('pay').landing?.commit], ['merging', 'm'])
    applyLanded(b.run, b.step('merge', 'pay'), { how }, ++b.now)
    assert.ok(b.steps().includes(how === 'landed' ? 'plan words' : 'build pay'))
    assert.equal(b.run.notes[0]!.text, how === 'landed' ? 'Slice pay: In blue' : 'In blue')
  }
})

test('a command stopped at its limit fails, and runs again with the next check', () => {
  const b = one()
  b.open('pay')
  b.build('pay')
  const step = b.step('check', 'pay')
  b.gather(step, 't1')
  applyCommand(b.run, step, { ...ran('test paid', null, 't1'), stopped: 'time' }, ++b.now)
  applyProven(b.run, step, ++b.now)
  assert.equal(b.slice('pay').why, 'checks')
  b.build('pay')
  assert.deepEqual(b.prove('check', 'pay', 't1').due, ['test paid'])
  assert.equal(b.slice('pay').state, 'reviewing')
})

/* ---------- proof ---------- */

const two = (more = {}) => new Bench(more).plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['paid', 'vat'] } }, project: ['lint'] })

test('a command that passes before anything is built is not used, whoever approves', () => {
  const b = new Bench({ askFirst: true })
  b.turn('plan', undefined, said(block('plan', planValue({ slices: { pay: { checks: ['paid'] } } }))))
  b.try(() => true)
  for (let i = 0; i < LIMITS.corrections; i++) { b.turn('plan', undefined, said(block('plan', planValue({ slices: { pay: { checks: ['paid'] } } })))) }
  assert.equal(b.check('paid').command, 'test paid', 'the person still sees it')
  assert.ok(b.act({ kind: 'approve' }))
  assert.deepEqual([b.check('paid').command, b.check('paid').hollow], [null, 'test paid'])
  b.open('pay')
  b.build('pay', { did: 'x', commands: [{ check: 'paid', command: 'test paid' }] })
  assert.equal(b.check('paid').command, null)
  b.prove('check', 'pay', 't1')
  b.review('pay')
  b.land('pay', 't1')
  applyFolder(b.run, 'pay', null, ++b.now)
  applyFolder(b.run, 'plan', null, ++b.now)
  assert.deepEqual(looksDue(b.run).map(c => c.id), ['paid'])
  assert.equal(settle(b.run, ++b.now), 'waiting')
  assert.equal(b.run.rest?.reason, 'look')
  assert.ok(b.act({ kind: 'look', check: 'paid', ok: true }))
  assert.equal(b.run.status, 'done')
})

test('a check whose last builder was left out is proven by a trial, and a failure is for the person', () => {
  for (const code of [0, 1]) {
    const b = two().through('pay')
    assert.equal(b.check('paid').state, 'open')
    b.act({ kind: 'drop', slices: ['vat'] })
    assert.ok(b.steps().includes('try'))
    b.try(() => code === 0)
    assert.equal(b.check('paid').state, code ? 'failed' : 'passed')
    assert.equal(b.check('paid').run?.code, code)
    applyFolder(b.run, 'plan', null, ++b.now)
    const end = settle(b.run, ++b.now)
    assert.equal(end, code ? 'waiting' : 'done')
    if (code) {
      b.act({ kind: 'look', check: 'paid', ok: true })
      assert.equal(b.check('paid').state, 'accepted')
      assert.equal(b.run.status, 'done')
    }
  }
})

test('without a working setup the person looks, and nobody waits', () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['paid', 'vat'] } } }).through('pay')
  b.act({ kind: 'edit', edit: { what: 'project', setup: 'install' } })
  b.act({ kind: 'drop', slices: ['vat'] })
  const step = b.step('try')
  applySetup(b.run, step, ran('install', 1, 'base'), ++b.now)
  applyTried(b.run, step, ++b.now)
  assert.ok(!b.steps().includes('try'))
  assert.deepEqual(looksDue(b.run).map(c => c.id), ['paid'])
})

test('a builder\'s own command is read by a reviewer before anything lands on it', () => {
  const b = one()
  b.open('pay')
  b.build('pay', { did: 'x', commands: [{ check: 'paid', command: 'true' }] })
  assert.deepEqual(b.slice('pay').swapped, [{ check: 'paid', was: 'test paid', to: 'true' }])
  b.prove('check', 'pay', 't1')
  b.review('pay', [heavy('It proves nothing')])
  assert.equal(b.slice('pay').swapped![0]!.judged, true)
  b.build('pay', { did: 'x', commands: [{ check: 'paid', command: 'test better' }] })
  assert.deepEqual(b.slice('pay').swapped, [{ check: 'paid', was: 'test paid', to: 'test better' }])
  b.prove('check', 'pay', 't1')
  assert.equal(b.slice('pay').state, 'reviewing', 'the same content, with another proof')
  b.review('pay', [], [{ id: 'f1', state: 'fixed' }])
  b.land('pay', 't1')
  assert.equal(b.slice('pay').swapped, undefined)
  assert.equal(b.check('paid').planned, 'test paid')
})

test('a slice that changed nothing does not pass on a command of its own', () => {
  const b = one()
  b.open('pay')
  const nothing: Gathered = { how: 'empty', commit: 'c0', tree: 'base', brought: [] }
  b.build('pay', { did: 'x', commands: [{ check: 'paid', command: 'true' }] })
  assert.equal(applyGathered(b.run, b.step('check', 'pay'), nothing, ++b.now), false)
  b.build('pay', { did: 'x' })
  assert.equal(applyGathered(b.run, b.step('check', 'pay'), nothing, ++b.now), false)
  assert.equal(b.slice('pay').aside?.reason, 'empty')
})

test('a slice that is left out gives its checks their commands back', () => {
  const b = two({ atOnce: 1 })
  b.open('pay')
  b.build('pay', { did: 'x', commands: [{ check: 'paid', command: 'true' }] })
  b.act({ kind: 'drop', slices: ['pay'] })
  assert.deepEqual([b.check('paid').command, b.check('paid').planned, b.check('paid').run], ['test paid', undefined, undefined])
  assert.ok(b.steps().includes('try'))
  assert.ok(!b.steps().includes('open vat'))
})

test('accepted findings block nothing, and what comes up afterwards does', () => {
  const b = one()
  b.open('pay')
  b.build('pay')
  for (let i = 1; i <= LIMITS.reviewRounds; i++) {
    b.prove('check', 'pay', `t${i}`)
    b.review('pay', i === 1 ? [heavy('Twice')] : [], i === 1 ? [] : [{ id: 'f1', state: 'open' }])
    if (i < LIMITS.reviewRounds) b.build('pay')
  }
  assert.ok(b.act({ kind: 'accept', slice: 'pay' }))
  assert.deepEqual(b.slice('pay').accepted?.what, ['f1'])
  assert.equal(b.slice('pay').reviews[0]!.findings[0]!.state, 'accepted')
  assert.equal(b.prove('merge', 'pay', 't9', ['test paid']).lands, false)
  assert.equal(b.slice('pay').why, 'checks')
  b.build('pay')
  b.prove('check', 'pay', 't10')
  b.review('pay', [heavy('Twice'), heavy('Another')], [{ id: 'f1', state: 'open' }])
  assert.deepEqual(b.slice('pay').reviews.at(-1)!.findings.map(f => f.state), ['accepted', 'open'])
  assert.equal(b.slice('pay').state, 'building')
})

test('taken out by force: what was proven is tried again', () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } }, project: ['lint'] }).through('pay').through('vat')
  b.act({ kind: 'undo', slice: 'pay', force: true })
  applyUndone(b.run, b.step('undo', 'pay'), { how: 'landed', commit: 'u1' }, ++b.now)
  assert.deepEqual([b.check('vat').state, b.check('vat').run, b.run.project[0]!.state], ['open', undefined, 'untried'])
  b.try(c => c === 'lint')
  assert.deepEqual([b.check('vat').state, b.run.project[0]!.state], ['failed', 'works'])
})

test('a no to a check whose command passes: the command proves nothing, and its output is in the brief', () => {
  const b = one().through('pay')
  assert.ok(b.act({ kind: 'look', check: 'paid', ok: false, text: 'It charges twice' }))
  assert.deepEqual([b.check('paid').state, b.check('paid').command, b.check('paid').hollow], ['failed', null, 'test paid'])
  assert.match(b.run.slices.at(-1)!.brief, /It charges twice[^]*"test paid" passes all the same/)
})

/* ---------- the planner ---------- */

test('what the person takes out is remembered over a new plan', () => {
  const b = new Bench({ askFirst: true }).plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } } })
  b.act({ kind: 'edit', edit: { what: 'remove-slice', id: 'vat' } })
  b.act({ kind: 'edit', edit: { what: 'add-check', id: 'more', text: 'More.', command: null } })
  b.act({ kind: 'edit', edit: { what: 'remove-check', id: 'more' } })
  b.act({ kind: 'say', id: 'n1', text: 'Shorter' })
  b.turn('plan', undefined, said(block('plan', planValue({ slices: { pay: { checks: ['paid'] } } }))))
  assert.deepEqual(b.run.plan?.removed, ['Slice vat', 'More.'])
})

test('what the person answered stays decided, and what a change of the plan brought is marked until they agree', () => {
  const ask = (text: string, assumed: string) => ({ text, options: ['One', 'Two'], assumed })
  const b = new Bench({ askFirst: true }).plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } }, questions: [ask('How many cards?', 'One'), ask('Which tax?', 'Two')] })
  assert.deepEqual([b.run.plan!.settled, b.run.plan!.changed], [undefined, undefined], 'a first plan is new throughout')
  const again = (more: object, sketch: Parameters<typeof planValue>[0]) => b.turn('plan', undefined, said(block('plan', { ...planValue(sketch), ...more })))
  b.act({ kind: 'answer', answers: { q1: 'Two', q2: 'Two' } })
  again({}, { slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] }, more: { checks: ['many'] } }, questions: [ask('Which tax?', 'One')] })
  assert.deepEqual(b.run.plan!.settled, [{ text: 'How many cards?', answer: 'Two' }], 'what the plan assumed anyway is no decision of theirs')
  assert.deepEqual(b.run.plan!.changed, { checks: ['many'], slices: ['more'] })

  // Its own corrections are not news, and take no mark away.
  b.try(c => c === 'test many')
  again({}, { slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] }, more: { checks: ['many'] } }, questions: [ask('Which tax?', 'One')] })
  assert.deepEqual([b.run.plan!.corrections, b.run.plan!.changed], [1, { checks: ['many'], slices: ['more'] }])
  // The same question as before, by its id too.
  assert.ok(b.act({ kind: 'answer', answers: { q2: 'Two' } }))
  again({ slices: [{ id: 'pay', title: 'Slice pay', brief: 'With tax.', checks: ['paid', 'vat', 'many'] }] }, { slices: { pay: { checks: ['paid', 'vat', 'many'] } } })
  assert.deepEqual(b.run.plan!.settled!.map(q => [q.text, q.answer]), [['How many cards?', 'Two'], ['Which tax?', 'Two']])
  assert.deepEqual(b.run.plan!.changed, { checks: [], slices: ['pay'] }, 'only what the last change brought')
  assert.ok(b.act({ kind: 'approve' }))
  assert.equal(b.run.plan!.changed, undefined)
  assert.equal(b.run.plan!.settled!.length, 2)
})

test('only the plan that was read is approved', () => {
  const b = new Bench({ askFirst: true }).plan({ slices: { pay: { checks: ['paid'] } } })
  const { at } = b.run.plan!
  const [asked] = questionsOf(b.run)
  assert.deepEqual(asked!.answers.map(a => a.does), [{ do: 'act', action: { kind: 'approve', plan: at } }])
  b.act({ kind: 'say', id: 'n1', text: 'And the tax' })
  b.turn('plan', undefined, said(block('plan', planValue({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } } }))))
  assert.notEqual(b.run.plan!.at, at)
  assert.deepEqual([{ plan: at }, { plan: 'x' }, { plan: null }].map(more => b.act({ kind: 'approve', ...more } as never)), [false, false, false])
  assert.ok(b.act({ kind: 'approve', plan: b.run.plan!.at }))
})

test('asked again while it is built, the person sees what is new', () => {
  const b = new Bench({ mode: 'edits' }).plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } } })
  b.act({ kind: 'approve' })
  b.act({ kind: 'say', id: 'n1', text: 'And refunds' })
  b.turn('plan', undefined, said(block('change', { say: 'Refunds are in it.', checks: { add: [{ id: 'back', text: 'Refunds go back.', command: 'test back' }] }, slices: { add: [{ id: 'refund', title: 'Refunds', brief: 'Build it.', checks: ['back'] }] } })))
  assert.equal(b.run.plan!.approvedAt, undefined)
  assert.deepEqual(b.run.plan!.changed, { checks: ['back'], slices: ['refund'] })
})

test('what is answered while slices are built stays decided too', () => {
  const b = new Bench({ mode: 'edits' }).plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } }, questions: [{ text: 'How many cards?', options: ['One', 'Two'], assumed: 'One' }, { text: 'Which tax?', options: ['Ours', 'Theirs'], assumed: 'Ours' }] })
  b.act({ kind: 'approve' })
  b.open('pay')
  b.act({ kind: 'say', id: 'n1', text: 'And refunds' })
  b.turn('plan', undefined, said(block('change', { say: 'Refunds are in it.', checks: { add: [{ id: 'back', text: 'Refunds go back.', command: 'test back' }] }, slices: { add: [{ id: 'refund', title: 'Refunds', brief: 'Build it.', checks: ['back'] }] } })))
  assert.equal(b.run.plan!.settled, undefined, 'nobody has said anything else')
  assert.ok(b.act({ kind: 'answer', answers: { q1: 'Two', q2: 'Ours' } }))
  b.turn('plan', undefined, said(block('change', { say: 'Two it is.' })))
  assert.deepEqual(b.run.plan!.settled, [{ text: 'How many cards?', answer: 'Two' }])
  assert.deepEqual(b.run.plan!.questions.map(q => q.text), ['Which tax?'], 'what the plan assumed is no decision of theirs')
})

test('an answer that comes while the planner is at work is handed over next, and nothing says before that it was taken', () => {
  const plan = (asks: string[]) => said(block('plan', planValue({ slices: { pay: { checks: ['paid'] } }, questions: asks.map(text => ({ text, options: ['One', 'Two'], assumed: 'One' })) })))
  const settled = (b: Bench) => b.run.plan!.settled?.map(q => q.answer)
  // The new plan asks it once more, or does not.
  for (const asks of [['How many cards?'], [], ['Which tax?']]) {
    const b = new Bench({ askFirst: true }).plan({ slices: { pay: { checks: ['paid'] } }, questions: [{ text: 'How many cards?', options: ['One', 'Two'], assumed: 'One' }] })
    b.act({ kind: 'say', id: 'n1', text: 'Shorter' })
    let step = b.step('plan')
    b.act({ kind: 'answer', answers: { q1: 'Two' } })
    applyTurn(b.run, step, plan(asks), 0, ++b.now)
    assert.deepEqual([b.steps(), settled(b)], [['plan answers'], undefined])
    // They think again while it reads that: the plan stands on the first answer now, and the second is still to come.
    step = b.step('plan')
    b.act({ kind: 'answer', answers: { q1: 'One' } })
    assert.deepEqual(restoreRun(copy(b.run)), b.run)
    applyTurn(b.run, step, plan([]), 0, ++b.now)
    assert.deepEqual([b.steps(), settled(b), b.run.plan!.questions.map(q => [q.assumed, q.answer])], [['plan answers'], undefined, [['Two', 'One']]])
    b.turn('plan', undefined, plan([]))
    assert.deepEqual([b.steps(), settled(b), b.run.plan!.questions], [[], ['One'], []])
  }
  // So it is while slices are built.
  const b = new Bench({ mode: 'edits' }).plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } }, questions: [{ text: 'How many cards?', options: ['One', 'Two'], assumed: 'One' }] })
  b.act({ kind: 'approve' })
  b.open('pay')
  b.act({ kind: 'say', id: 'n1', text: 'And refunds' })
  b.turn('plan', undefined, said(block('change', { say: 'In it.', checks: { add: [{ id: 'back', text: 'Refunds go back.', command: 'test back' }] }, slices: { add: [{ id: 'refund', title: 'Refunds', brief: 'Build it.', checks: ['back'] }] } })))
  b.act({ kind: 'say', id: 'n2', text: 'Soon?' })
  const step = b.step('plan')
  b.act({ kind: 'answer', answers: { q1: 'Two' } })
  // Its prompt is not written yet: then the answer is in it.
  const later = copy(b.run)
  assert.ok(applyGiven(later, step, ++b.now))
  assert.equal(applyGiven(later, step, ++b.now), false)
  for (const run of [b.run, later]) applyTurn(run, step, said(block('change', { say: 'Yes.' })), 0, ++b.now)
  assert.deepEqual([settled(b), b.run.plan!.questions.map(q => q.answer), planReason(b.run)], [undefined, ['Two'], 'answers'])
  assert.deepEqual([later.plan!.settled, later.plan!.questions, planReason(later)], [[{ text: 'How many cards?', answer: 'Two' }], [], null])
})

test('a check the planner drops stays in sight, and asks again except in auto', () => {
  for (const mode of ['auto', 'edits'] as const) {
    const b = new Bench({ mode }).plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } } })
    b.act({ kind: 'approve' })
    b.act({ kind: 'say', id: 'n1', text: 'No VAT' })
    b.turn('plan', undefined, said(block('change', { say: 'Gone.', checks: { drop: ['vat'] } })))
    assert.equal(b.check('vat').state, 'left-out')
    assert.deepEqual(b.slice('vat').checks, [])
    assert.equal(b.run.plan?.approvedAt !== undefined, mode === 'auto')
  }
})

test('words of the planner that came too late come back as its own', () => {
  const b = two({ atOnce: 1 })
  b.open('pay')
  b.build('pay')
  b.prove('check', 'pay', 't1')
  b.review('pay')
  b.run.notes.push({ id: 'n1', at: 1, by: 'planner', text: 'Mind refunds.', slice: 'pay' })
  b.land('pay', 't1')
  assert.deepEqual([b.run.notes[0]!.by, b.run.notes[0]!.back, b.run.notes[0]!.slice], ['planner', true, undefined])
  assert.ok(b.steps().includes('plan words'))
})

test('an edit makes the planner\'s turn stale, also once building goes on', () => {
  const b = two({ atOnce: 1 })
  b.open('pay')
  b.act({ kind: 'say', id: 'n1', text: 'Hm' })
  const step = b.step('plan')
  b.act({ kind: 'edit', edit: { what: 'slice', id: 'vat', brief: 'My own' } })
  assert.equal(isCurrent(b.run, step), false)
  assert.ok(b.steps().includes('plan words'), 'and it is asked again')
})

/* ---------- agents and pictures ---------- */

test('a full conversation gets one more try, in a new one', () => {
  const b = one()
  b.open('pay')
  const full = failed('Claude Code hit a usage limit. Context limit reached · /compact or /clear to continue')
  b.turn('build', 'pay', full)
  assert.deepEqual(b.run.holds, [])
  assert.equal(turnFor(b.run, nextSteps(b.run, b.now).find(s => s.kind === 'build')!, folder('pay')).fresh, true)
  b.turn('build', 'pay', full)
  assert.equal(b.slice('pay').aside?.reason, 'agent')
})

test('two pictures of one turn may share a name, and a later turn replaces them', () => {
  const b = one()
  b.open('pay')
  const take = (ids: string[], paths: string[]) => {
    const step = b.step('build', 'pay')
    const { pictures } = applyTurn(b.run, step, said(block('slice', { did: 'x', pictures: paths })), 0, ++b.now)
    assert.deepEqual(pictures, paths)
    for (const id of ids) applyPicture(b.run, step, { id, name: 'page.png', path: `/x/${id}`, mime: 'image/png', size: 1, kind: 'image' }, ++b.now)
  }
  take(['p1', 'p2'], ['light/page.png', 'dark/page.png'])
  assert.deepEqual(b.slice('pay').pictures.map(p => p.id), ['p1', 'p2'])
  b.act({ kind: 'say', id: 'n1', text: 'Again', slice: 'pay' })
  take(['p3'], ['light/page.png'])
  assert.deepEqual(b.slice('pay').pictures.map(p => p.id), ['p3'])
})

test('a conflict changes neither what the slice says it does nor its commit message', () => {
  const b = one()
  b.open('pay')
  b.build('pay', { did: 'Pays by card.', commit: 'feat: pay by card' })
  b.prove('check', 'pay', 't1')
  b.review('pay')
  applyGathered(b.run, b.step('merge', 'pay'), { how: 'conflict', files: ['a.ts'] }, ++b.now)
  b.build('pay', { did: 'Resolved conflicts.', commit: 'merge things' })
  assert.deepEqual([b.slice('pay').did, b.slice('pay').message], ['Pays by card.', 'feat: pay by card'])
})

test('what was proven while a landing was in doubt is proven again once it is on the branch', () => {
  const b = two({ atOnce: 2 }).through('pay')
  b.open('vat')
  b.act({ kind: 'edit', edit: { what: 'add-slice', id: 'more', title: 'More', brief: 'x' } })
  b.open('more')
  b.build('more')
  b.prove('check', 'more', 't-m')
  b.review('more')
  const { step } = b.prove('merge', 'more', 't-m')
  applySealed(b.run, step, { commit: 'm-more', onto: 'c0' }, ++b.now)
  b.act({ kind: 'drop', slices: ['vat'] })
  b.try(() => true)
  assert.equal(b.check('paid').state, 'passed')
  applyLanded(b.run, step, { how: 'landed' }, ++b.now)
  assert.deepEqual([b.check('paid').state, b.check('paid').run], ['open', undefined])
  assert.ok(b.steps().includes('try'))
})

test('a run that was done asks for a sign-in when new words need one', () => {
  const b = one().through('pay')
  applyFolder(b.run, 'plan', null, ++b.now)
  settle(b.run, ++b.now)
  b.run.holds.push({ agent: 'claude', reason: 'signin', since: 1, until: null, tries: 1, detail: '' })
  b.act({ kind: 'say', id: 'n1', text: 'More' })
  assert.deepEqual([b.run.status, b.run.rest?.reason], ['waiting', 'signin'])
})

/** Done, with rules the last look suggested. */
const hinted = () => {
  const b = leftOver()
  b.run.hints = [{ id: 'h', text: 'Money is never rounded' }, { id: 'h-2', text: 'Old settings still work' }]
  return b
}

test('what may stay, and the answer to a rule, are noted and nothing else happens', () => {
  const b = hinted()
  const but = ({ leftAt: _, hints: _h, seq: _s, updatedAt: _u, ...rest }: typeof b.run) => copy(rest)
  const before = but(b.run)
  assert.ok(b.act({ kind: 'leave' }))
  assert.equal(b.run.leftAt, b.now)
  // Where the run is driven the clock may be ahead of the one that answers.
  const ahead = hinted().run
  const at = ahead.slices.flatMap(s => s.reviews.map(r => r.at)).reduce((a, b) => Math.max(a, b))
  assert.ok(act(ahead, { kind: 'leave' }, at - 60_000))
  assert.deepEqual(questionsOf(ahead).map(q => q.key), ['rule h', 'rule h-2'])
  assert.ok(b.act({ kind: 'hint', id: 'h', ok: true }))
  assert.ok(b.act({ kind: 'hint', id: 'h-2', ok: false }))
  assert.deepEqual(b.run.hints!.map(h => h.answer), ['yes', 'no'])
  assert.equal(b.act({ kind: 'hint', id: 'h', ok: false }), false, 'answered already')
  assert.equal(b.act({ kind: 'hint', id: 'nope', ok: true }), false)
  assert.deepEqual(but(b.run), before)
  assert.deepEqual(restoreRun(copy(b.run)), copy(b.run))
  assert.equal(findingsLeft(b.run).length, 3, 'they are still there')
  // It can still be put right afterwards.
  assert.ok(b.act({ kind: 'mend', title: 'Fix it' }))
  assert.equal(b.act({ kind: 'leave' }), false, 'nothing is left')
  for (const odd of [{ kind: 'hint', id: 'h' }, { kind: 'hint', ok: true }, { kind: 'hint', id: 7, ok: true }]) assert.equal(act(b.run, odd as never, 1), false)
})

test('noting something neither wakes a run that rests nor tries again what failed', () => {
  for (const rest of ['failed', 'folder', 'signin', 'aside'] as const) {
    const b = hinted()
    // Something could go on, and nobody asked for it.
    b.run.slices.push({ ...copy(b.slice('pay')), id: 'more', state: 'waiting', reviews: [], landed: undefined })
    Object.assign(b.run, { status: 'waiting', rest: { reason: rest, at: 5 } })
    b.run.planner.tries = 3
    assert.ok(b.act({ kind: 'leave' }) && b.act({ kind: 'hint', id: 'h', ok: true }))
    assert.deepEqual([b.run.status, b.run.rest, b.run.planner.tries, b.run.summary], ['waiting', { reason: rest, at: 5 }, 3, 'It works.'])
    b.run.status = 'running'
    assert.ok(b.act({ kind: 'hint', id: 'h-2', ok: true }))
    assert.equal(b.run.rest?.reason, rest, 'a step left word that it has to rest')
  }
})

test('the last look suggests rules, each once in a run', () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } } }).through('pay').through('vat')
  const last = (rules: unknown, more = {}) => b.turn('last', undefined, said(block('last', { summary: 'x', checks: [], slices: [], rules, ...more })))
  last([{ text: 'Money is never rounded', why: 'It was, twice.' }], { checks: [{ id: 'all', text: 'All works.', command: 'test all' }], slices: [{ id: 'rest', title: 'Rest', brings: 'It all fits.', brief: 'Do it.', checks: ['all'] }] })
  assert.deepEqual(b.run.hints, [{ id: 'h', text: 'Money is never rounded', why: 'It was, twice.' }])
  assert.equal(b.slice('rest').brings, 'It all fits.')
  b.act({ kind: 'hint', id: 'h', ok: false })
  b.try(() => false)
  b.through('rest')
  last([{ text: 'money is never rounded.' }, { text: 'Old settings still work' }])
  assert.deepEqual(b.run.hints!.map(h => [h.id, h.text, h.answer]), [['h', 'Money is never rounded', 'no'], ['h-2', 'Old settings still work', undefined]])
})

test('a rule the person refused in an earlier run is not suggested again', () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } } }).through('pay').through('vat')
  b.run.refused = ['Money is never rounded']
  b.turn('last', undefined, said(block('last', { summary: 'x', checks: [], slices: [], rules: [{ text: 'money is never rounded.' }, { text: 'Old settings still work' }] })))
  assert.deepEqual(b.run.hints!.map(h => h.text), ['Old settings still work'])
})

test('what a slice brings: from the plan, by hand, and in a change', () => {
  const b = new Bench({ askFirst: true })
  const value = planValue({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } } })
  Object.assign(value.slices[0]!, { brings: 'Customers pay faster.' })
  b.turn('plan', undefined, said(block('plan', value)))
  b.try(() => false)
  assert.deepEqual([b.slice('pay').brings, b.slice('vat').brings], ['Customers pay faster.', undefined])
  assert.ok(b.act({ kind: 'edit', edit: { what: 'slice', id: 'pay', brings: ' Paying\nis easy. ' } }))
  assert.equal(b.slice('pay').brings, 'Paying is easy.')
  assert.ok(b.act({ kind: 'edit', edit: { what: 'slice', id: 'pay', title: 'Pay' } }))
  assert.equal(b.slice('pay').brings, 'Paying is easy.')
  assert.ok(b.act({ kind: 'edit', edit: { what: 'slice', id: 'pay', brings: '' } }))
  assert.ok(!('brings' in b.slice('pay')))
  assert.equal(act(b.run, { kind: 'edit', edit: { what: 'slice', id: 'pay', brings: 7 } } as never, 1), false)
  assert.ok(b.act({ kind: 'edit', edit: { what: 'add-slice', id: 'more', title: 'More', brings: 'x'.repeat(999), brief: '' } }))
  assert.equal(b.slice('more').brings!.length, LIMITS.brings)
  b.act({ kind: 'approve' })
  b.act({ kind: 'say', id: 'n1', text: 'Say it better' })
  b.turn('plan', undefined, said(block('change', { say: 'Done.', slices: { change: [{ id: 'vat', brings: 'The tax is right.' }] } })))
  assert.equal(b.slice('vat').brings, 'The tax is right.')
})

test('what a slice brings is new to the person when it says something else', () => {
  const plan = (brings?: string) => { const v = planValue({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'] } } }); if (brings) Object.assign(v.slices[0]!, { brings }); return said(block('plan', v)) }
  const b = new Bench({ askFirst: true })
  b.turn('plan', undefined, plan())
  b.try(() => false)
  const again = (id: string, brings: string) => { b.act({ kind: 'say', id, text: 'Shorter' }); b.turn('plan', undefined, plan(brings)); return b.run.plan!.changed }
  assert.equal(again('n1', 'Paying is easy.'), undefined, 'the plan before did not say it')
  assert.deepEqual(again('n2', 'Paying is quick.'), { checks: [], slices: ['pay'] })
})

test('who said that a finding is none stands with it, also when it comes up once more', () => {
  const b = inReview()
  b.review('pay', [heavy('Twice'), heavy('Late')])
  b.act({ kind: 'dismiss', slice: 'pay', finding: 'f1' })
  b.build('pay', { did: 'x', findings: [{ id: 'f2', why: 'It is not.', disputed: true }] })
  assert.equal(b.slice('pay').reviews[0]!.findings[1]!.by, undefined, 'its builder decides nothing')
  b.prove('check', 'pay', 't2')
  b.review('pay', [heavy('twice'), heavy('Other')], [{ id: 'f2', state: 'dismissed', why: 'Right.' }])
  b.build('pay')
  b.prove('check', 'pay', 't3')
  b.review('pay', [heavy('Late')], [{ id: 'f4', state: 'fixed' }])
  const all = b.slice('pay').reviews.flatMap(r => r.findings).map(f => [f.id, f.state, f.by])
  assert.deepEqual(all, [['f1', 'dismissed', 'person'], ['f2', 'dismissed', 'reviewer'], ['f3', 'dismissed', 'person'], ['f4', 'fixed', undefined], ['f5', 'dismissed', 'reviewer']])
})

test('words that come before the prompt is written are in it, and need no other turn', () => {
  const b = one()
  b.open('pay')
  const step = b.step('build', 'pay')
  assert.equal(applyGiven(b.run, step, ++b.now), false)
  b.act({ kind: 'say', id: 'n1', text: 'In blue', slice: 'pay' })
  assert.ok(applyGiven(b.run, step, ++b.now))
  assert.match(turnFor(b.run, step, folder('pay')).prompt, /> In blue/)
  applyTurn(b.run, step, said(block('slice', { did: 'x' })), 0, ++b.now)
  assert.equal(b.slice('pay').state, 'checking')
  assert.equal(applyGiven(b.run, step, ++b.now), false, 'stale')
})
