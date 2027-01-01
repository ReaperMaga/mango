/**
 * What a run asks the person (`app/slices/questions.ts`): every kind of question, their order, whom typed words are for, and
 * that a run at rest always asks something whose answers count. `SEEDS=500` for more random runs, `FROM=500` for others.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Aside, AsideReason, RunAction, Slice, SliceRun, SliceSettings } from '../app/types/slices.ts'
import { act, pauseRun, resumeRun, startRun } from '../app/slices/apply.ts'
import { LIMITS } from '../app/slices/contract.ts'
import { drive } from '../app/slices/engine.ts'
import { actionOf, answersOf, boxOf, meantFor, planTroubles, questionAt, questionsOf, typedTo, type Asking, type Meant, type Question } from '../app/slices/questions.ts'
import { mendable, newRun, restoreRun } from '../app/slices/record.ts'
import { SimulatedDisk, simulatedDriver, type Flaw } from '../app/slices/simulated.ts'
import { demoRun, type DemoState } from '../app/utils/sliceDemo.ts'
import { claude, codex, copy } from './slicesFakes.ts'
import { finding, sliceRuns } from './fixtures/sliceRuns.ts'

const NOW = Date.UTC(2026, 4, 12, 10, 0)
const MIN = 60_000
const runs = sliceRuns(NOW)
const asks = (run: SliceRun, asking?: Asking) => questionsOf(run, asking).map(q => `${q.key}: ${labels(q)}`)
const labels = (q: Question) => q.answers.map(a => a.label + (a.plain ? '*' : '')).join(' ')
const first = (run: SliceRun, asking?: Asking): Question => questionsOf(run, asking)[0]!
const withSlice = (run: SliceRun, id: string, more: Partial<Slice>): SliceRun => ({ ...run, slices: run.slices.map(s => s.id === id ? { ...s, ...more } : s) })
const quiet: SliceRun = { ...runs.building, status: 'waiting', runningSince: undefined, rest: { reason: 'aside', at: NOW }, slices: runs.building.slices.map(s => ({ ...s, now: undefined })) }
const stuck = (reason: AsideReason, more: Partial<Aside> = {}, slice: Partial<Slice> = {}) => withSlice(quiet, 'charge', { state: 'aside', aside: { reason, at: NOW, back: 'building', ...more }, ...slice })

/* ---------- what is asked ---------- */

test('the example runs, each with what it asks', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(runs).map(([name, run]) => [name, asks(run)])), {
    draft: [], written: [], planning: [], changing: [], building: [], talking: [], approval: [],
    trying: ['plan: build'], plan: ['plan: build'], replanned: ['plan: build'],
    questions: ['pick q1: ', 'pick q2: ', 'plan: build'],
    aside: ['charge: keepTrying useAnyway', 'receipt: decide*'],
    checks: ['charge: keepTrying useAnyway', 'receipt: changes again'],
    limit: ['hold claude: tryNow*'],
    signin: ['signin codex: signIn tryNow'],
    look: ['look vat: right'],
    failed: ['failed: again'], folder: ['folder: again'], paused: ['paused: goOn'],
    done: ['left: fixIt leaveIt'], branch: ['left: fixIt leaveIt'],
    large: ['s9: keepTrying'],
  })
})

test('a slice that is stuck: what can be pressed, and what is typed goes to it', () => {
  const buttons: Record<AsideReason, string> = {
    checks: 'keepTrying useAnyway', findings: 'keepTrying useAnyway', conflict: 'keepTrying', question: 'decide*', yours: 'changes again',
    command: 'useIt keepOld', empty: 'nothing again', agent: 'again chat', stopped: 'goOn', folder: 'again',
  }
  for (const [reason, want] of Object.entries(buttons) as [AsideReason, string][]) {
    const run = stuck(reason, {}, reason === 'command' ? { proposals: [{ check: 'double', command: 'pnpm vitest double' }] } : {})
    const q = first(run)
    assert.equal(labels(q), want, reason)
    assert.equal(q.slice, 'charge')
    assert.deepEqual(typedTo(run, q), { to: 'slice', slice: 'charge' }, reason)
    // Nothing is asked a second time here, and what is pressed counts.
    for (const { does } of q.answers) if (does.do === 'act') { assert.equal(does.ask, undefined); assert.ok(act(copy(run), does.action, NOW), `${reason} ${does.action.kind}`) }
  }
  const { what } = first(stuck('findings'))
  assert.ok(what.code === 'need' && what.problems === 2 && what.reviews === 1)
  // A builder that asked for another command and has none to show, as an older build may have left it.
  assert.equal(labels(first(stuck('command'))), 'again')
})

test('taking a slice out: leaving it in is always one of the ways', () => {
  const undo = (reason: 'conflict' | 'checks' | 'yours' | 'folder') => {
    const run = withSlice(runs.done, 'save-card', { undo: { at: NOW, problem: { reason } } })
    const q = first(run)
    assert.deepEqual(typedTo(run, q, 'save-card'), { to: 'run', about: 'save-card' })
    return labels(q)
  }
  assert.deepEqual((['conflict', 'checks', 'yours', 'folder'] as const).map(undo), ['keep again', 'keep force', 'changes again keep', 'keep again'])
  const force = first(withSlice(runs.done, 'save-card', { undo: { at: NOW, problem: { reason: 'checks' } } })).answers[1]!
  assert.ok(force.does.do === 'act' && force.does.ask?.code === 'force', 'what breaks something asks once more')
})

test('looking: right with a click, wrong by saying so', () => {
  const q = first(runs.look)
  assert.equal(q.pictures.length, 2)
  assert.deepEqual(q.typed, { to: 'wrong', check: 'vat' })
  const failing: SliceRun = { ...runs.look, checks: runs.look.checks.map(c => c.id === 'double' ? { ...c, state: 'failed', run: { ...c.run!, code: 1 } } : c.id === 'vat' ? { ...c, state: 'passed' } : c) }
  assert.equal(labels(first(failing)), 'fix leave')
  // No slice more has room: it can only be said to be right, and words are the planner's.
  const full: SliceRun = { ...failing, slices: [...failing.slices, ...Array.from({ length: LIMITS.slicesEver - failing.slices.length }, (_, i) => ({ ...failing.slices[0]!, id: `x${i}`, checks: [] }))] }
  assert.deepEqual([labels(first(full)), first(full).typed], ['leave', { to: 'run' }])
  assert.ok(act(copy(full), (first(full).answers[0]!.does as { action: RunAction }).action, NOW))
})

test('something is wrong with what counted as right: only that, until it is said', () => {
  const [q, ...others] = questionsOf(runs.done, { wrong: 'saved' })
  assert.deepEqual([q!.key, labels(q!), others.length], ['wrong saved', 'forget*', 0])
  assert.deepEqual(typedTo(runs.done, q, 'charge'), { to: 'wrong', check: 'saved' })
  // Not while it is being built, nor for one that is gone.
  assert.deepEqual(asks(runs.building, { wrong: 'vat' }), [])
  assert.equal(first(runs.done, { wrong: 'gone' }).key, 'left')
})

test('a pause is asked about first, and the plan only once it goes on', () => {
  for (const reason of ['person', 'stopped', 'closed', 'gone'] as const) {
    const { what } = first({ ...runs.paused, rest: { reason, at: NOW } })
    assert.ok(what.code === 'paused' && what.by === reason)
  }
  assert.deepEqual(asks({ ...runs.checks, status: 'paused' }), ['paused: goOn', 'charge: keepTrying useAnyway', 'receipt: changes again'])
  assert.deepEqual(asks({ ...runs.questions, status: 'paused' }), ['paused: goOn'])
})

test('an agent that asks in its chat comes before the rest', () => {
  assert.deepEqual(asks(runs.aside, { asking: ['charge:review'] })[0], 'asks charge:review: chat')
  assert.deepEqual(asks(runs.planning, { asking: ['plan'] }), ['asks plan: chat'])
})

test('agents that have to wait: a sign-in is asked for, a limit only said when there is nothing else', () => {
  const held = (...holds: SliceRun['holds']): SliceRun => ({ ...runs.building, holds })
  const hold = (agent: 'claude' | 'codex', reason: 'limit' | 'network' | 'signin') => ({ agent, reason, since: NOW, until: reason === 'signin' ? null : NOW + MIN, tries: 1, detail: '' })
  assert.deepEqual(asks(held(hold('claude', 'limit'), hold('codex', 'network'))), ['hold claude: tryNow*', 'hold codex: tryNow*'])
  assert.deepEqual(asks(held(hold('claude', 'limit'), hold('codex', 'signin'))), ['signin codex: signIn tryNow'])
  // Nobody has to sign in for what is done.
  assert.equal(asks({ ...runs.done, leftAt: NOW, holds: [hold('codex', 'signin')] }).join(), 'done: newGoal*')
})

/* ---------- the plan ---------- */

test('the planner’s questions: options, own words, and another plan for another answer', () => {
  const run = runs.questions
  const [q1] = questionsOf(run)
  assert.deepEqual(typedTo(run, q1), { to: 'pick', question: 'q1' })
  const what = (picked: Record<string, string>) => { const w = first(run, { picked }).what; assert.ok(w.code === 'pick'); return w }
  assert.deepEqual([what({}).options, what({}).picked], [['Stripe, as for one-off payments', 'Adyen'], null])
  assert.deepEqual([what({ q1: 'PayPal' }).options.at(-1), what({ q1: 'PayPal' }).picked], ['PayPal', 'PayPal'])
  // The planner does not always say what it goes by: then there is nothing of that to choose.
  const open = copy(run)
  open.plan!.questions[0]!.assumed = ''
  const asked = first(open).what
  assert.ok(asked.code === 'pick' && asked.options.length === 2 && asked.options.every(Boolean))
  // What the plan stands on anyway changes nothing.
  assert.equal(questionsOf(run, { picked: { q1: what({}).options[0]! } }).at(-1)!.key, 'plan')
  const picked = { q1: 'Adyen' }
  assert.equal(asks(run, { picked }).at(-1), 'replan: replan')
  assert.deepEqual(answersOf(run, picked), { q1: 'Adyen', q2: 'One card' })
  const after = copy(run)
  assert.ok(act(after, { kind: 'answer', answers: answersOf(run, picked) }, NOW))
  assert.deepEqual(asks(after), [], 'the planner is at it')
  // It has to be signed in for that: the old plan is not what is asked about.
  assert.deepEqual(asks({ ...after, status: 'waiting', rest: { reason: 'signin', agent: 'claude', at: NOW } }), ['signin claude: signIn tryNow'])
})

test('the plan: troubles, no slices left, and nobody asked', () => {
  const what = first(runs.questions, {})
  assert.equal(what.key, 'pick q1')
  assert.equal(planTroubles(runs.questions), 2)
  assert.equal(planTroubles(runs.plan), 0)
  const none: SliceRun = { ...runs.plan, slices: runs.plan.slices.map(s => ({ ...s, state: 'dropped' })) }
  assert.deepEqual(asks(none), ['empty: newGoal*'])
  assert.deepEqual(asks({ ...none, slices: [] }), ['empty: newGoal*'])
  const auto = { ...runs.trying, settings: { ...runs.trying.settings, askFirst: false } }
  assert.deepEqual(asks(auto), [], 'it goes on by itself')
  assert.equal(asks({ ...auto, settings: { ...auto.settings, mode: 'edits' } }).length, 1)
  // The planner gave up on putting its commands right: the plan can be built all the same.
  assert.deepEqual(asks({ ...runs.plan, rest: { reason: 'failed', at: NOW } }), ['failed: again', 'plan: build'])
})

/* ---------- the end ---------- */

test('the end: what is left, then the rules, each once', () => {
  const run: SliceRun = { ...runs.done, hints: [{ id: 'h1', text: 'A payment test runs with two tabs', why: 'Found twice' }, { id: 'h2', text: 'Dates are in UTC', answer: 'no' }] }
  assert.deepEqual(asks(run), ['left: fixIt leaveIt', 'rule h1: always no'])
  const rule = questionsOf(run)[1]!
  assert.deepEqual(typedTo(run, rule, 'charge'), { to: 'rule', hint: 'h1' })
  const later: SliceRun = { ...run, leftAt: NOW }
  assert.deepEqual(asks(later), ['rule h1: always no'])
  const over: SliceRun = { ...later, hints: run.hints!.map(h => ({ ...h, answer: 'yes' })) }
  assert.deepEqual(asks(over), ['done: newGoal*'])
  // What a later review finds is asked about again.
  const again = withSlice(over, 'charge', { reviews: [{ id: 'r5', at: NOW + MIN, tree: '', onto: '', said: '', findings: [finding('n1', 'Slow', { severity: 'minor' })] }] })
  assert.deepEqual(asks(again), ['left: fixIt leaveIt'])
  // Not while something else goes on.
  assert.deepEqual(asks({ ...run, status: 'running' }), [])
})

test('done: a pull request from a branch of its own, and nothing built says so', () => {
  const done = (run: SliceRun, more: Partial<SliceRun> = {}) => { const q = first({ ...run, leftAt: NOW, ...more }); assert.ok(q.what.code === 'done'); return { buttons: labels(q), ...q.what } }
  assert.deepEqual([done(runs.done).buttons, done(runs.done).open, done(runs.done).none], ['newGoal*', 0, false])
  assert.deepEqual([done(runs.branch).buttons, done(runs.branch).open], ['pull', 1])
  const out = done(runs.branch, { slices: runs.branch.slices.map(s => ({ ...s, state: 'dropped', landed: undefined })) })
  assert.deepEqual([out.buttons, out.none], ['newGoal*', true])
})

test('an earlier run and one that is being set up ask nothing', () => {
  for (const run of Object.values(runs)) {
    assert.deepEqual(asks({ ...run, archived: true }, { asking: ['charge'], wrong: 'saved', open: 'charge' }), [])
    assert.deepEqual(asks({ ...run, status: 'draft' }), [])
  }
  assert.equal(questionAt([], null), -1)
  assert.deepEqual(typedTo(runs.draft, null), { to: 'run' })
})

test('the preview’s demo has a state for every kind of question, and is a run like any other', () => {
  const demo = (state: DemoState) => demoRun('o-demo', '/shop', NOW, state)
  assert.deepEqual(Object.fromEntries((['plan', 'question', 'building', 'paused', 'stuck', 'end'] as const).map(state => [state, asks(demo(state))])), {
    plan: ['plan: build'], question: ['pick cards: ', 'plan: build'], building: [], paused: ['paused: goOn'], stuck: ['charge: keepTrying useAnyway', 'look vat: right'], end: ['look vat: right', 'look history: right'],
  })
  for (const state of ['plan', 'question', 'building', 'paused', 'stuck', 'end'] as const) assert.deepEqual(asks(restoreRun(copy(demo(state)))!), asks(demo(state)), state)
  // Both looks are right: then what is left, the rule, and that all is done.
  const run = demo('end')
  const seen: string[] = []
  for (let i = 0; i < 9 && seen.at(-1) !== 'done'; i++) {
    const q = first(run)
    seen.push(q.what.code)
    if (q.what.code === 'left') assert.ok(act(run, { kind: 'leave' }, NOW + i))
    else if (q.what.code !== 'done') assert.ok(press(run, q, NOW + i))
  }
  assert.deepEqual(seen, ['need', 'need', 'left', 'rule', 'done'])
})

/* ---------- one slice open ---------- */

test('the open slice asks first; one that takes words hides what the others ask, never what the whole run does', () => {
  const run = { ...runs.aside, status: 'paused' as const }
  assert.deepEqual(asks(run, { open: 'receipt' }).map(k => k.split(':')[0]), ['receipt', 'paused', 'charge'])
  // At work, or still to come: what is typed is for its builder.
  for (const open of ['history', 'declined']) {
    assert.deepEqual(asks(run, { open }), ['paused: goOn'])
    assert.deepEqual(typedTo(run, first(run, { open }), open), { to: 'slice', slice: open })
    assert.deepEqual(asks(runs.aside, { open }), [])
  }
  // One that is done takes none, so it hides nothing, and the words are the planner's.
  assert.equal(asks(run, { open: 'save-card' }).length, 3)
  assert.deepEqual(typedTo(run, null, 'save-card'), { to: 'run', about: 'save-card' })
  assert.deepEqual(typedTo(runs.plan, first(runs.plan), 'charge'), { to: 'run', about: 'charge' }, 'the plan is the planner’s')
  assert.deepEqual(typedTo(run, null, 'gone'), { to: 'run' })
})

test('the box shows the question the person went to, else the first', () => {
  const all = questionsOf(runs.aside)
  assert.deepEqual([null, 'receipt', 'gone'].map(at => questionAt(all, at)), [0, 1, 0])
})

test('typed words as an action that counts', () => {
  const words = { id: 'n1', text: 'Leave the history out' }
  assert.deepEqual(actionOf(runs.building, { to: 'run', about: 'charge' }, words), { kind: 'say', id: 'n1', text: 'Charge a saved card: Leave the history out' })
  assert.deepEqual(actionOf(runs.building, { to: 'slice', slice: 'charge' }, words), { kind: 'say', id: 'n1', text: words.text, slice: 'charge' })
  assert.deepEqual(actionOf(runs.look, { to: 'wrong', check: 'vat' }, words), { kind: 'look', check: 'vat', ok: false, text: words.text })
  assert.equal(actionOf(runs.questions, { to: 'pick', question: 'q1' }, words), null)
  assert.equal(actionOf(runs.done, { to: 'rule', hint: 'h1' }, words), null)
  for (const run of Object.values(runs)) {
    if (run.status === 'draft') continue
    for (const open of [null, ...run.slices.map(s => s.id)]) {
      for (const q of [null, ...questionsOf(run, { open })]) {
        const action = actionOf(run, typedTo(run, q, open), words)
        if (action) assert.ok(act(copy(run), action, NOW), `${run.id} ${q?.key} ${open}`)
      }
    }
  }
})

/* ---------- words that are being written ---------- */

/** The box as a page keeps it. */
class Page {
  run: SliceRun
  at: string | null = null
  open: string | null = null
  wrong: string | null = null
  meant: Meant | null = null
  /** Somebody is at it. */
  writing = false
  constructor(run: SliceRun, place: Partial<Pick<Page, 'at' | 'open' | 'wrong'>> = {}) { this.run = run; Object.assign(this, place) }
  get all() { return questionsOf(this.run, { open: this.open, wrong: this.wrong }) }
  get box() { return boxOf(this.run, this.all, this, this.meant, this.writing) }
  /** The first letter. */
  type() {
    this.writing = true
    this.at = this.box.question?.key ?? null
    this.meant = meantFor(this.run, this.all, this)
    return this
  }
  go(place: Partial<Pick<Page, 'at' | 'open' | 'wrong'>>) {
    Object.assign(this, place)
    if (this.meant) this.meant = meantFor(this.run, this.all, this, this.meant)
    return this
  }
  since(run: SliceRun) { this.run = run; return this.go({}) }
  leave() { this.writing = false; return this }
  /** What is asked, whom the words are for, and whether that is said. */
  get shows() { const { question, typed, tell } = this.box; return [question?.key ?? '-', ...Object.values(typed), ...(tell ? ['told'] : [])].join(' ') }
}
const page = (...a: ConstructorParameters<typeof Page>) => new Page(...a)
const answered = (run: SliceRun, check: string): SliceRun => ({ ...run, slices: run.slices.map(s => s.checks.includes(check) ? { ...s, state: 'building' } : s) })

test('a question that comes up takes no words that were written before it', () => {
  const p = page(runs.building).type()
  assert.equal(p.shows, '- run')
  // It waits while somebody writes, and then stands over words that go where they were meant to go.
  assert.equal(p.since(stuck('findings')).shows, '- run')
  assert.equal(p.leave().shows, 'charge run told')
  // Going back into the field it stays.
  assert.equal(p.go({ at: 'charge' }).type().shows, 'charge slice charge', 'a new text is its answer')
  // One that changes nothing about whom they are for may come up at any time.
  assert.equal(page(runs.building).type().since(runs.signin).shows, 'signin codex run')
  assert.equal(page(runs.building).type().since(runs.look).shows, '- run')
})

test('an answer stays with what it answers, for as long as that takes one', () => {
  const p = page(stuck('findings')).type()
  assert.equal(p.shows, 'charge slice charge')
  assert.equal(p.since(runs.building).shows, '- slice charge told', 'it goes on, and its builder still reads')
  assert.equal(p.go({ open: 'receipt' }).shows, '- slice charge told')
  assert.equal(p.since(withSlice(runs.building, 'charge', { state: 'merged' })).shows, '- run charge told', 'the planner is told what they are about')
  const look = page(runs.look).type()
  assert.equal(look.shows, 'look vat wrong vat')
  assert.equal(look.since({ ...runs.look, checks: runs.look.checks.map(c => c.id === 'vat' ? { ...c, state: 'passed' } : c) }).shows.split(' ').slice(-3).join(' '), 'wrong vat told', 'somebody said yes, and they say no')
  assert.match(look.since(answered(runs.look, 'vat')).shows, / run told$|^- run told$/, 'it is built again')
  const pick = page(runs.questions).type()
  assert.equal(pick.shows, 'pick q1 pick q1')
  assert.equal(pick.go({ at: 'pick q2' }).shows, 'pick q2 pick q1 told', 'looking at the next one is no answer to it')
  assert.equal(pick.since(runs.plan).shows, 'plan run told', 'another plan')
  const rule = { ...runs.done, leftAt: NOW, hints: [{ id: 'h1', text: 'Round once' }, { id: 'h2', text: 'Name the currency' }] }
  assert.equal(page(rule).type().shows, 'rule h1 rule h1')
  assert.equal(page(rule).type().since({ ...rule, hints: [{ ...rule.hints[0]!, answer: 'yes' }, rule.hints[1]!] }).shows, '- run told', 'never the wording of another rule')
})

test('opening another node keeps an answer with the asking builder, even when its node was already open', () => {
  const p = page(stuck('findings'), { open: 'charge' }).type()
  assert.equal(p.shows, 'charge slice charge')
  assert.equal(p.go({ open: 'receipt' }).shows, '- slice charge told')
  assert.equal(p.go({ open: 'charge' }).shows, 'charge slice charge')
  assert.equal(p.since(runs.building).go({ open: null }).shows, '- slice charge told')
  assert.equal(p.since(withSlice(runs.building, 'charge', { state: 'merged' })).shows, '- run charge told')
})

test('where the person goes, words that answer nothing go along', () => {
  const p = page(runs.building).type()
  assert.equal(p.go({ open: 'charge' }).shows, '- slice charge told')
  assert.equal(p.go({ open: 'save-card' }).shows, '- run save-card told', 'it is done')
  assert.equal(p.go({ open: null }).shows, '- run')
  // Said about something that counted as right.
  const q = page(runs.done).type()
  assert.equal(q.go({ wrong: 'saved', at: null }).shows, 'wrong saved wrong saved told')
  assert.equal(q.go({ wrong: null }).shows.split(' ').slice(-3).join(' '), 'wrong saved told')
  // The slice that was open is not in the plan any more: nobody shut it.
  const s = page(runs.building, { open: 'charge' }).type()
  assert.equal(s.shows, '- slice charge')
  s.run = { ...runs.building, slices: runs.building.slices.filter(x => x.id !== 'charge') }
  assert.equal(s.go({ open: null }).shows, '- run told')
})

test('whatever happens meanwhile, words are for whom they were written, or for the planner, and they count', () => {
  const some = Object.entries(runs).filter(([, r]) => r.status !== 'draft')
  let kept = 0
  for (const [from, a] of some) {
    for (const open of [null, ...a.slices.map(s => s.id)]) {
      for (const at of [null, ...questionsOf(a, { open }).map(q => q.key)]) {
        for (const [to, b] of some) {
          const p = page(a, { open, at }).type()
          const { typed: before } = p.box
          p.since(b)
          for (const writing of [true, false]) {
            p.writing = writing
            const { question, typed, tell } = p.box
            const label = `${from} → ${to}, ${open}, ${at}, ${writing}`
            const same = JSON.stringify(typed) === JSON.stringify(before)
            assert.ok(same || typed.to === 'run', label)
            // Said by the question, by what is open, or in so many words.
            if (!tell) assert.deepEqual(typed, typedTo(b, question, open), label)
            if (!same) assert.ok(tell, label)
            if (writing && question && question.key !== p.at) assert.deepEqual(typedTo(b, question, open), typed, label)
            const action = actionOf(b, typed, { id: 'n1', text: 'Leave the history out' })
            if (action) assert.ok(act(copy(b), action, NOW), label)
            if (same && from !== to) kept++
          }
        }
      }
    }
  }
  assert.ok(kept > 1000, `${kept}`)
})

/* ---------- random runs ---------- */

const SEEDS = Number(process.env.SEEDS ?? 25)
const FROM = Number(process.env.FROM ?? 0)
const T0 = 1_800_000_000_000

/** mulberry32 */
function random(seed: number) {
  let a = seed + 1
  return () => {
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** What holds for every run at any moment, whatever is open beside it. */
function assertAsks(run: SliceRun, now: number): void {
  const questions = questionsOf(run)
  if (run.status === 'waiting' || run.status === 'paused' || run.status === 'done') assert.ok(questions.length, `${run.status} ${run.rest?.reason}: it asks nothing`)
  assert.equal(new Set(questions.map(q => q.key)).size, questions.length, 'each once')
  for (const open of [null, ...run.slices.map(s => s.id)]) {
    for (const q of questionsOf(run, { open })) {
      const typed = typedTo(run, q, open)
      const action = actionOf(run, typed, { id: 'n-new', text: 'Do it another way' })
      assert.ok(action ? act(copy(run), action, now) : typed.to === 'pick' || typed.to === 'rule', `${q.key}: the words change nothing`)
    }
  }
  for (const q of questions) {
    assert.ok(q.answers.length || q.what.code === 'pick', `${q.key}: nothing to press`)
    for (const { does, label } of q.answers) {
      if (does.do === 'act') assert.ok(act(copy(run), does.action, now), `${q.key}: ${label} changes nothing`)
      if (does.do === 'mend') assert.ok(act(copy(run), { kind: 'mend', title: 'Put right' }, now), `${q.key}: nothing to put right`)
      if (does.do === 'resume') assert.ok(resumeRun(copy(run), now), `${q.key}: it does not go on`)
    }
  }
}

/** Presses an answer of a question, the first unless `which` takes another, as the page carries it out. */
function press(run: SliceRun, q: Question, now: number, which = <T>(all: readonly T[]): T | undefined => all[0]): boolean {
  const does = which(q.answers.filter(a => a.does.do !== 'changes' && a.does.do !== 'signin' && a.does.do !== 'chat'))?.does
  if (q.what.code === 'pick') return act(run, { kind: 'answer', answers: { [q.what.question.id]: q.what.options[0]! } }, now)
  switch (does?.do) {
    case 'act': return act(run, does.action, now)
    case 'resume': return resumeRun(run, now)
    case 'mend': return act(run, { kind: 'mend', title: `Put ${mendable(run).length} right` }, now)
    case 'rule': return act(run, { kind: 'hint', id: does.hint, ok: true }, now)
    default: return false
  }
}

const FLAWS: Flaw[] = ['checks', 'project', 'review', 'shared', 'question', 'command', 'empty']

async function walk(seed: number): Promise<string[]> {
  const next = random(seed)
  const maybe = (p: number) => next() < p
  const pick = <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)]!
  const settings: SliceSettings = { builder: claude, reviewer: codex, planner: null, atOnce: 1 + Math.floor(next() * 3), askFirst: maybe(0.6), newBranch: maybe(0.3) ? 'feat/pay' : null, mode: maybe(0.6) ? 'auto' : 'edits' }
  let run = newRun({ id: `o-q${seed}`, projectPath: '/p', goal: 'Let customers pay with a saved card.', settings }, T0)
  assert.ok(startRun(run, T0))
  const disk = new SimulatedDisk(run.id)
  const asked: string[] = []
  // Bad luck lasts a while; then everything works.
  let trouble = 25
  let now = T0
  // An error in a call of the driver looks to the engine like a disk that refuses, so it is kept.
  let broken: unknown
  for (let rounds = 0; ; rounds++) {
    assert.ok(rounds < 300, `it does not end: ${run.status} ${run.rest?.reason} ${asks(run)}`)
    const from = Math.max(now, run.updatedAt)
    const bad = (p: number) => trouble > 0 && maybe(p) && trouble-- > 0
    let calls = 0
    const driver = simulatedDriver(run, {
      pace: 0, seed, disk, now: () => from,
      flaws: () => FLAWS.filter(() => bad(0.12)),
      turn: () => worst && bad(0.7) ? { status: 'error', error: 'It broke off.' } : bad(0.05) ? { status: 'error', error: 'It broke off.' } : bad(0.03) ? { status: 'stopped' } : bad(0.03) ? { status: 'error', error: 'Not signed in' } : bad(0.03) ? { status: 'error', error: 'Usage limit reached' } : null,
      before: () => { try { assertAsks(run, driver.now()) } catch (e) { broken ??= e } assert.ok(++calls < 5000, 'it goes on for ever') },
    })
    const worst = maybe(0.15)
    const engine = drive(run, driver)
    if (bad(0.2)) void Promise.resolve().then(() => engine.pause())
    await engine.done
    if (broken) throw broken
    now = Math.max(driver.now(), run.updatedAt) + 1
    if (run.status === 'running') pauseRun(run, 'gone', now)
    run = restoreRun(copy(run))!
    assertAsks(run, now)
    const landed = run.slices.filter(s => s.landed && !s.undo && s.state === 'merged')
    if (run.status !== 'running' && landed.length && bad(0.2)) act(run, { kind: 'undo', slice: pick(landed).id }, now)
    while (run.status !== 'running') {
      const all = questionsOf(run)
      const q = trouble > 0 && maybe(0.3) ? pick(all) : all.find(x => x.what.code !== 'pick')!
      if (q.what.code === 'done' || q.what.code === 'empty') return asked
      asked.push(q.what.code === 'need' ? q.what.need.what.code === 'aside' ? `aside ${q.what.need.what.reason}` : q.what.need.what.code : q.what.code)
      // Somebody who always presses the same: a slice that never gets there is used as it is in the end.
      const stays = asked.length > 60 ? q.answers.find(a => a.label === 'useAnyway') : undefined
      assert.ok(stays?.does.do === 'act' ? act(run, stays.does.action, now) : press(run, q, now, trouble > 0 ? pick : undefined), `${q.key}: nothing came of it`)
      now += 1
      assertAsks(run, now)
      assert.ok(asked.length < 400, `asked for ever: ${asked.slice(-6)}`)
    }
  }
}

test(`random runs: at rest there is always a question, and its answers lead to the end (${SEEDS})`, async () => {
  const seen = new Set<string>()
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    try {
      for (const code of await walk(seed)) seen.add(code)
    } catch (e) {
      throw new Error(`Seed ${seed}: ${(e as Error).message}`, { cause: e })
    }
  }
  if (process.env.SEEDS) console.log([...seen].sort())
  for (const code of ['plan', 'paused', 'aside question']) assert.ok(seen.has(code), `${code} was never asked`)
})
