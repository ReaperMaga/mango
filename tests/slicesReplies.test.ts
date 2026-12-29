/** Reading the agents' replies (`slices/replies.ts`). */
import test from 'node:test'
import assert from 'node:assert/strict'
import { LIMITS } from '../app/slices/contract.ts'
import { readable, readBuild, readChange, readLast, readPlan, readReview, repairText, type Read } from '../app/slices/replies.ts'
import { Bench, block, heavy, planValue } from './slicesFakes.ts'

const value = <T>(r: Read<T>): T => { assert.ok(r.ok, r.ok ? '' : r.why); return r.value }
const why = (r: Read<unknown>): string => { assert.ok(!r.ok, 'it was read'); return r.why }
const run = () => new Bench().run
const plan = (more: Record<string, unknown> = {}) => ({ ...planValue({ slices: { pay: { checks: ['paid'] } }, project: ['lint'] }), ...more })
const read = (more: Record<string, unknown>) => readPlan(block('plan', plan(more)), run())
/** `pay` is being built, `vat` waits. */
const going = () => { const b = new Bench().plan({ slices: { pay: { checks: ['paid'] }, vat: { checks: ['vat'], after: ['pay'] } } }); b.open('pay'); return b }

test('a plan', () => {
  const p = value(read({ setup: ' pnpm i ', questions: [{ text: 'Which?', options: ['A', 'A', 'B'], assumed: 'A' }] }))
  assert.deepEqual([p.title, p.setup, p.project], ['Card payments', 'pnpm i', ['lint']])
  assert.deepEqual(p.slices[0], { id: 'pay', title: 'Slice pay', brief: 'Build pay.', checks: ['paid'], after: [] })
  assert.deepEqual(p.questions, [{ id: 'q1', text: 'Which?', options: ['A', 'B'], assumed: 'A' }])
})

test('the last block wins, a broken one is not made up for, and bare JSON will do', () => {
  const first = block('plan', plan({ title: 'Draft' }))
  assert.equal(value(readPlan(first + block('plan', plan({ title: 'Final' })), run())).title, 'Final')
  assert.match(why(readPlan(`${first}\`\`\`mango-plan\n{"slices": [\n\`\`\``, run())), /valid JSON/)
  assert.equal(value(readPlan(`Here: ${JSON.stringify(plan())} and {"x": 1}`, run())).title, 'Card payments')
  assert.equal(value(readPlan(`\`\`\`json\n${JSON.stringify(plan(), null, 1).replace('"project"', '// theirs\n"project"')}\n\`\`\``, run())).title, 'Card payments')
  assert.match(why(readPlan('Done!', run())), /no ```mango-plan block/)
})

test('every problem is named at once, about ten at most', () => {
  const text = why(read({
    setup: 'a\nb',
    checks: [{ id: 'paid', text: 'Paid.', command: 'a\nb' }, { id: 'x', text: 'X.' }, { id: 'lonely', text: 'L.', command: 'l' }],
    slices: [{ id: 'pay', title: 'Pay', brief: 'x'.repeat(LIMITS.brief + 1), checks: ['paid', 'x', 'nope'], after: ['gone'] }],
  }))
  for (const part of [/`setup` has more than one line/, /`checks\[0\]\.command` has more than one line/, /`checks\[1\]`.*needs a `command`/, /No slice names the check `lonely`/, /names the check `nope`, which is not in `checks`/, /comes after `gone`/, /6001 characters/]) assert.match(text, part)
  const many = why(read({ checks: Array.from({ length: 20 }, () => ({})) }))
  assert.equal(many.split('\n').length, 11)
  assert.match(why(read({ checks: [], slices: [] })), /`checks` is empty[^]*`slices` is empty/)
  assert.match(why(read({ project: Array.from({ length: 9 }, (_, i) => `c${i}`) })), /There are 9 commands/)
})

test('ids: kept when they may be, else made, and references follow', () => {
  const p = value(read({
    checks: [{ id: 'Paid Once!', text: 'Paid.', command: 'a' }, { id: 'c', text: 'C.', command: 'b' }],
    slices: [{ id: 'plan', title: 'Pay', brief: 'x', checks: ['Paid Once!'], after: [] }, { id: 'constructor', title: 'Two', brief: 'y', checks: ['c'], after: ['plan', 'constructor'] }],
  }))
  assert.deepEqual(p.checks.map(c => c.id), ['paid-once', 'c'])
  assert.deepEqual(p.slices[0]!.checks, ['paid-once'])
  assert.notEqual(p.slices[0]!.id, 'plan')
  assert.deepEqual(p.slices[1]!.after, [p.slices[0]!.id])
})

test('circles and duplicates are put right', () => {
  const s = (id: string, after: string[]) => ({ id, title: id, brief: 'x', checks: ['paid'], after })
  const p = value(read({ slices: [s('a', ['b']), s('b', ['a']), s('a', ['b'])] }))
  assert.deepEqual(p.slices.map(x => [x.id, x.after]), [['a', ['b']], ['b', []]])
})

test('a change: only what has not started', () => {
  const b = going()
  const r = (v: Record<string, unknown>) => readChange(block('change', { say: 'Yes.', ...v }), b.run)
  assert.deepEqual(value(r({})), { said: 'Yes.', checks: { add: [], change: [], drop: [] }, slices: { add: [], change: [], drop: [] }, tell: [] })
  assert.match(why(r({ slices: { change: [{ id: 'pay', brief: 'x' }] } })), /`pay` has started\. Tell its builder/)
  assert.match(why(r({ slices: { drop: ['nope'] } })), /no slice `nope`/)
  assert.match(why(r({ checks: { drop: ['paid'] } })), /`paid` belongs to a slice that has started/)
  assert.match(why(r({ say: '' })), /`say` is empty/)
  assert.match(why(r({ checks: { add: [{ id: 'new', text: 'New.', command: 'n' }] } })), /No slice names the check `new`/)
  const c = value(r({
    checks: { add: [{ id: 'vat', text: 'Another.', command: 'n' }], change: [{ id: 'vat', look: true }] },
    slices: { add: [{ id: 'pay', title: 'Refunds', brief: 'x', checks: ['vat'], after: ['pay'] }], change: [{ id: 'vat', after: [] }] }, tell: [{ slice: 'pay', words: 'Mind this' }],
  }))
  assert.equal(c.slices.add[0]!.id, 'refunds', 'an id that is taken is not used twice')
  assert.deepEqual(c.checks.change, [{ id: 'vat', command: null }])
  assert.deepEqual(c.slices.change, [{ id: 'vat', after: [] }])
  assert.deepEqual(c.tell, [{ slice: 'pay', words: 'Mind this' }])
  assert.match(repairText('plan', why(r({ say: '' }))), /mango-change/)
})

test('sentences come without the marks around names, and an answer beside the plan', () => {
  const p = value(read({ title: 'Add `slug`', summary: 'Adds `slug` and **`count`**.\n\nIn `src/text.js`.', say: 'Now it is **three** slices.' }))
  assert.deepEqual([p.title, p.said, p.answer], ['Add slug', 'Adds slug and count.\n\nIn src/text.js.', 'Now it is **three** slices.'])
  assert.equal(value(read({ title: 'Takes **kwargs and `a' })).title, 'Takes **kwargs and `a', 'only pairs')
  assert.equal(value(read({})).answer, undefined)
})

test('a builder\'s report is read as far as it goes', () => {
  const b = going()
  const r = (text: string) => readBuild(text, b.run, b.slice('pay'))
  assert.deepEqual(r('All done.\n```mango-slice\n{broken\n```'), { did: 'All done.', proposals: [], pictures: [], findings: [] })
  const x = r(block('slice', {
    did: 'Built.', commit: 'feat: pay\n\nBody', ask: null, pictures: ['a.png', 'a.png', 'x.svg', 'b\n.png', 7],
    commands: [{ check: 'paid', command: 'one' }, { check: 'paid', command: 'two' }, { check: 'vat', command: 'x' }, { check: 'setup', command: 'install' }, { check: 'paid', command: 'a\nb' }],
    findings: [{ id: 'f9', test: 't' }],
  }))
  assert.deepEqual(x.proposals, [{ check: 'paid', command: 'two' }, { check: null, command: 'install' }])
  assert.deepEqual([x.pictures, x.message, x.ask, x.findings], [['a.png'], 'feat: pay\n\nBody', undefined, []])
})

test('what a slice is about does not become what a later turn says beside its block', () => {
  const b = going()
  const read = (text: string) => readBuild(text, b.run, b.slice('pay')).did
  const later = block('slice', { did: '', commit: '' })
  assert.equal(read(later), 'Here it is.', 'nothing describes it yet')
  b.slice('pay').did = 'Cards can be charged.'
  assert.equal(read(later), '')
  assert.equal(read('Perfect! All done.'), '')
  assert.equal(read(block('slice', { did: 'Cards and bank accounts can be charged.' })), 'Cards and bank accounts can be charged.')
})

test('a review: a serious finding needs proof, and earlier ones an answer', () => {
  const b = going()
  b.build('pay')
  b.prove('check', 'pay', 't1')
  b.review('pay', [heavy('Twice')])
  const r = (v: Record<string, unknown>) => readReview(block('review', { summary: 'Read.', findings: [], ...v }), b.run, b.slice('pay'))
  assert.match(why(r({})), /nothing about `f1`/)
  assert.match(why(r({ findings: [{ title: 'X', severity: 'major' }], earlier: [{ id: 'f1', state: 'gone' }] })), /severity[^]*state/)
  const v = value(r({ findings: [{ title: 'Small', severity: 'minor' }, { title: 'No proof', severity: 'serious', line: '12' }, heavy('Real')], earlier: [{ id: 'f1', state: 'fixed' }, { id: 'f7', state: 'open' }] }))
  assert.deepEqual(v.findings.map(f => [f.title, f.severity, f.line]), [['Real', 'serious', 3], ['Small', 'minor', undefined], ['No proof', 'minor', 12]])
  assert.deepEqual(v.earlier, [{ id: 'f1', state: 'fixed' }])
})

test('the last look: a few slices, each with a check', () => {
  const b = going()
  const r = (n: number, checks: string[]) => readLast(block('last', {
    summary: 'There.', checks: [{ id: 'all', text: 'All.', command: 'a' }], slices: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, title: `S${i}`, brief: 'x', checks })),
  }), b.run)
  assert.equal(value(r(1, ['all'])).slices.length, 1)
  assert.match(why(r(LIMITS.lastSlices + 1, ['all'])), /There are 6 `slices`, and there may be 5/)
  assert.match(why(r(1, [])), /names no check[^]*No slice names/)
})

test('in its chat a reply is read as sentences, without its block', () => {
  const bare = (tag: string, v: object) => `\`\`\`mango-${tag}\n${JSON.stringify(v)}\n\`\`\``
  assert.equal(readable('No block, `{"a": 1}`.'), 'No block, `{"a": 1}`.')
  assert.equal(readable(`Read the project.\n\n${bare('plan', plan({ summary: 'Cards can be saved.', say: 'Refunds are in it now.' }))}`), 'Read the project.\n\nRefunds are in it now.\n\nCards can be saved.')
  // What the prose says already is not said twice, and code of its own stays.
  assert.equal(readable(`Pay works now.\n\n\`\`\`ts\npay()\n\`\`\`\n${bare('slice', { did: 'Pay works now.', commit: 'feat: pay', ask: 'Which currency?' })}`), 'Pay works now.\n\n```ts\npay()\n```\n\nWhich currency?')
  assert.equal(readable(bare('review', { summary: 'Two things.', findings: [{ title: 'Charges `twice`', severity: 'serious' }, { title: 'Slow', severity: 'minor' }, 3] })), 'Two things.\n\n- Charges twice\n- Slow')
  // Nothing is hidden for good: one that says nothing, or cannot be read, is shown as it is once it is written.
  const nothing = bare('review', { findings: [] })
  const broken = 'Look:\n```mango-review\n{"findings": ['
  assert.deepEqual([readable(nothing), readable(nothing, true)], [nothing, ''])
  assert.deepEqual([readable(broken), readable(broken, true)], [broken, 'Look:'])
})

test('readers never throw', () => {
  const b = going()
  const odd = [null, 7, 'x', [], {}, [null], [{}], [[7]], { add: 7, change: [null], drop: [{}] }]
  const tags = { plan: ['title', 'summary', 'setup', 'project', 'checks', 'slices', 'questions'], change: ['say', 'checks', 'slices', 'tell'], slice: ['did', 'commit', 'commands', 'pictures', 'ask', 'findings'], review: ['summary', 'findings', 'earlier'], last: ['summary', 'checks', 'slices'] }
  for (const [tag, keys] of Object.entries(tags)) {
    for (const key of keys) for (const v of odd) {
      const text = block(tag, { ...plan(), did: 'x', say: 'x', findings: [], [key]: v })
      for (const f of [readPlan, readChange, readLast]) f(text, b.run)
      readBuild(text, b.run, b.slice('pay'))
      readReview(text, b.run, b.slice('pay'))
      assert.ok(readable(text), text)
    }
  }
  for (const text of ['', '{'.repeat(9999), '```'.repeat(99), undefined as unknown as string]) { readPlan(text, b.run); readable(text) }
})

test('a new check that is true already needs no slice, and a command that proves nothing is no proposal', () => {
  const b = new Bench().plan({ slices: { pay: { checks: ['paid'] } } })
  b.open('pay')
  assert.ok(readChange(block('change', { say: 'Yes.', checks: { add: [{ id: 'old', text: 'Login works.', command: 'test login', already: true }] } }), b.run).ok)
  Object.assign(b.check('paid'), { command: null, hollow: 'test paid' })
  const proposals = (command: string) => readBuild(block('slice', { did: 'x', commands: [{ check: 'paid', command }] }), b.run, b.slice('pay')).proposals
  assert.deepEqual(proposals('test paid'), [])
  assert.equal(proposals('test better').length, 1)
})
