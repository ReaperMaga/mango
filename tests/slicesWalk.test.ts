/**
 * Random runs of the Orchestrator's core (`app/slices/`): steps, results, stale results, unreadable replies, the person,
 * pauses and reloads in any order. After every change the rules that always hold are checked. `SEEDS=2000` for a long one,
 * `FROM=2000` to begin at another one, so that parts can run side by side.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Check, PlanEdit, RunAction, Slice, SliceRun } from '../app/types/slices.ts'
import type { Landed, Step, TurnOutcome } from '../app/slices/contract.ts'
import {
  act, applyCommand, applyFolder, applyGathered, applyHandedOver, applyLanded, applyOpened, applyPicture, applyProven, applyRestored, applySealed, applySetup, applyTarget, applyTried,
  applyTrouble, applyTurn, applyUndone, begin, looksDue, pauseRun, resumeRun, settle, startRun,
} from '../app/slices/apply.ts'
import { LAST, laneOf, LIMITS, PLAN, stepKey, undoPlace } from '../app/slices/contract.ts'
import { commandsDue, isCurrent, nextSteps, notBegunOn, wakeAt } from '../app/slices/next.ts'
import { handOver, turnFor } from '../app/slices/prompts.ts'
import { canChangeCheck, hasLanded, inWork, isBuilt, isSettled, newRun, restoreRun } from '../app/slices/record.ts'
import { block, copy, failed, folder, heavy, planValue, ran, said, settings } from './slicesFakes.ts'

const SEEDS = Number(process.env.SEEDS ?? 25)
const FROM = Number(process.env.FROM ?? 0)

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

class Walk {
  run: SliceRun
  now = 1_000_000
  going = new Map<string, Generator<void, void>>()
  /** The person and bad luck are there. */
  wild = true
  turns = 0
  /** The run as it was when a slice was sealed: what came after that is no matter of its proof. */
  private readonly sealed = new Map<string, SliceRun>()
  /** What is on the branch, and which commands passed on which content: the world's own memory, against the record's. */
  private branch = 'base'
  private readonly passes = new Set<string>()
  /** The branch each sealed commit stands on. */
  private readonly onto = new Map<string, string>()
  /** Rises when a slice's builder has changed something, and where its reviewer has read it. */
  private readonly made = new Map<string, number>()
  private readonly read = new Map<string, number>()
  /** Slices whose builder was at work since their content was gathered. */
  private readonly worked = new Set<string>()
  /** Commands builders wrote that neither the person nor a reviewer has seen: `slice check command`. */
  private readonly unseen = new Set<string>()
  /** What the person let pass, as they saw it: `slice command` and `slice finding`. */
  private readonly lets = new Set<string>()
  /** Checks the person said yes to, with the command they had. */
  private readonly yes = new Set<string>()
  private readonly words = new Map<string, { by: string; text: string }>()
  /** Where much fails, the person has to let things pass. */
  private readonly harsh: boolean
  /** The step that runs commands now. */
  private commanding = ''
  private n = 0
  private readonly next: () => number
  constructor(seed: number) {
    this.next = random(seed)
    this.harsh = this.maybe(0.4)
    this.run = newRun({
      id: 'o-walk', projectPath: '/app', goal: 'Pay by card',
      settings: settings({ atOnce: this.int(1, 4), askFirst: this.maybe(0.4), mode: this.maybe(0.7) ? 'auto' : 'edits', newBranch: this.maybe(0.3) ? 'feat/pay' : null }),
    }, this.now)
    assert.ok(startRun(this.run, this.now))
  }
  maybe(p: number) { return this.next() < p }
  int(from: number, to: number) { return from + Math.floor(this.next() * (to - from + 1)) }
  pick<T>(all: readonly T[]): T { return all[Math.floor(this.next() * all.length)]! }
  some<T>(all: readonly T[], p = 0.4): T[] { return all.filter(() => this.maybe(p)) }
  id(prefix: string) { return `${prefix}${++this.n}` }

  /* ---------- what always holds ---------- */

  /** Does something to the record, and checks everything after it. */
  put<T>(what: string, change: () => T): T {
    const before = JSON.stringify(this.run)
    const { seq } = this.run
    const states = new Map(this.run.slices.map(s => [s.id, s.state]))
    this.now += this.int(0, 3)
    const result = change()
    const after = JSON.stringify(this.run)
    if (before !== after) assert.ok(this.run.seq > seq, `${what}: it changed, and seq did not rise`)
    this.holds(what, states, JSON.parse(before) as SliceRun)
    return result
  }

  /** A result of a step. A stale one changes nothing at all. */
  result<T>(step: Step, what: string, change: () => T): T {
    const current = isCurrent(this.run, step)
    const before = JSON.stringify(this.run)
    const value = this.put(`${step.kind} ${step.slice ?? ''} ${what}`, change)
    if (!current) assert.equal(JSON.stringify(this.run), before, `${step.kind} ${what}: a stale result changed something`)
    return value
  }

  holds(what: string, states: Map<string, string>, old: SliceRun) {
    const { run } = this
    if (this.maybe(0.15)) {
      const saved = copy(run)
      assert.deepEqual(restoreRun(saved), saved, `${what}: another run after it was saved`)
    }
    const steps = nextSteps(run, this.now)
    const keys = steps.map(stepKey)
    assert.equal(new Set(keys).size, keys.length, `${what}: two steps of one part: ${keys.join(', ')}`)
    for (const s of steps) assert.ok(isCurrent(run, s), `${what}: ${s.kind} is due and stale`)
    assert.ok(steps.filter(s => s.kind === 'build' || s.kind === 'review').length <= run.settings.atOnce, `${what}: too many agents`)
    const opening = steps.filter(s => s.kind === 'open' && run.slices.find(x => x.id === s.slice)!.state === 'waiting').length
    if (opening) assert.ok(run.slices.filter(inWork).length + opening <= run.settings.atOnce, `${what}: too many in work`)
    if (run.plan?.approvedAt === undefined) assert.ok(steps.every(s => ['start', 'plan', 'try'].includes(s.kind)), `${what}: ${keys.join(', ')} before approval`)
    // Whether a commit is on the branch is never forgotten: only an answer of `land` settles it.
    for (const s of old.slices) if (s.landing && !what.endsWith('landed') && !what.endsWith('landed before')) assert.ok(run.slices.find(x => x.id === s.id)?.landing, `${what}: a landing was forgotten`)
    for (const s of run.slices) {
      if (s.landing) assert.ok(s.state === 'merging' || (s.state === 'aside' && s.aside!.back === 'merging'), `${what}: ${s.state} with a landing`)
      if (s.leave) assert.ok(s.landing, what)
      assert.equal(!!s.aside, s.state === 'aside', what)
      if (s.state === 'building') assert.ok(s.why, what)
      if (s.state === 'merged' && states.get(s.id) !== 'merged') this.provenly(s, s.landed ? this.sealed.get(s.id)! : old, what)
      for (const a of s.after) assert.ok(run.slices.some(x => x.id === a), what)
      if (s.mends && what === 'undone' && !isSettled(s) && !s.landing && !s.checks.length && !run.notes.some(n => n.slice === s.id && n.by === 'person')) {
        assert.ok(s.mends.some(m => run.slices.some(x => x.id === m.slice && x.state === 'merged' && !x.landed?.undone)), `${what}: nothing is left to put right in ${s.id}`)
      }
    }
    this.truthful(what, old)
    if (run.status === 'done') {
      assert.ok(run.slices.every(isSettled), what)
      assert.ok(run.checks.every(c => c.state === 'passed' || c.state === 'accepted' || c.state === 'left-out') || !what.startsWith('settle'), what)
    }
  }

  /** What the record claims is what happened. */
  truthful(what: string, old: SliceRun) {
    const { run } = this
    const approved = run.plan?.approvedAt !== undefined
    for (const c of run.checks) {
      const was = old.checks.find(x => x.id === c.id)
      if (c.state === 'passed' && c.command && !what.endsWith('landed') && !what.endsWith('landed before')) {
        assert.ok(this.passes.has(`${c.command} on ${this.branch}`) || this.yes.has(`${c.id} ${c.command}`), `${what}: ${c.id} is passed, and ${c.command} never passed on ${this.branch}`)
      }
      if (approved && c.state === 'open' && notBegunOn(run, c)) assert.notEqual(c.run?.code, 0, `${what}: ${c.id} is to be built, and passes`)
      if (was?.state === 'passed' && c.state === 'open') assert.ok(was.command !== c.command || /undone|turn|landed before|^act/.test(what), `${what}: the proof of ${c.id} is gone`)
      if (was && was.state !== 'accepted' && c.state === 'accepted') assert.ok(/undone|landed|proven|accept|look/.test(what), `${what}: ${c.id} is accepted`)
    }
    if (old.plan?.approvedAt !== undefined && !what.includes('remove-check')) {
      for (const c of old.checks) assert.ok(run.checks.some(x => x.id === c.id), `${what}: the check ${c.id} is gone without a trace`)
    }
    // An id that is free again may go to other words.
    for (const id of this.words.keys()) if (!run.notes.some(n => n.id === id)) this.words.delete(id)
    for (const n of run.notes) {
      const first = this.words.get(n.id)
      if (!first) this.words.set(n.id, { by: n.by, text: n.text })
      else assert.ok(n.by === first.by && n.text.endsWith(first.text), `${what}: the words of the ${first.by} are the ${n.by}'s now`)
    }
    if (run.status === 'waiting' && old.status !== 'waiting') this.canAnswer(what)
  }

  /** Something the person can do changes something. */
  canAnswer(what: string) {
    const { run } = this
    if (run.rest!.reason === 'look') {
      const left = run.checks.filter(c => c.state === 'open' || c.state === 'failed').map(c => c.id)
      assert.deepEqual(looksDue(run).map(c => c.id), left, `${what}: only the person can settle these`)
    }
    const again = copy(run)
    const does = (a: RunAction) => { const before = JSON.stringify(again); return act(again, a, this.now) && JSON.stringify(again) !== before }
    const aside = run.slices.find(s => s.state === 'aside')?.id ?? ''
    const fits = {
      plan: () => does({ kind: 'approve' }) || does({ kind: 'say', id: 'x', text: 'Go on' }), aside: () => does({ kind: 'drop', slices: [aside] }),
      look: () => looksDue(run).length > 0 && does({ kind: 'look', check: looksDue(run)[0]!.id, ok: true }),
    }[run.rest!.reason as string] ?? (() => resumeRun(again, this.now))
    assert.ok(fits(), `${what}: waits for ${run.rest!.reason}, and nothing helps`)
  }

  /** What had to pass is said here once more, in other words than the code's. */
  provenly(s: Slice, old: SliceRun, what: string) {
    const unseen = [...this.unseen].filter(u => u.startsWith(`${s.id} `) && old.checks.some(c => u === `${s.id} ${c.id} ${c.command}`))
    if (s.accepted?.reason === 'empty' && !s.landed) return
    assert.deepEqual(unseen, [], `${what}: ${s.id} rests on a command nobody has seen`)
    const live = (c: Check) => old.slices.filter(x => x.state !== 'dropped' && x.checks.includes(c.id) && x.id !== s.id)
    const due = old.checks.filter(c => c.command && ((s.checks.includes(c.id) && live(c).every(x => x.state === 'merged')) || c.state === 'passed' || (c.already && c.state === 'open' && c.run?.code === 0 && c.run.command === c.command)))
    for (const command of [...due.map(c => c.command!), ...old.project.filter(p => p.state === 'works').map(p => p.command)]) {
      const run = s.runs.find(r => r.command === command)
      assert.ok(run && run.tree === s.change?.tree && (run.code === 0 || this.lets.has(`${s.id} ${command}`)), `${what}: ${s.id} landed without ${command}`)
    }
    if (!s.landed) return
    for (const f of s.reviews.flatMap(r => r.findings)) {
      if (f.severity !== 'serious') continue
      assert.ok(f.state !== 'open' && f.state !== 'disputed', `${what}: ${s.id} landed with a finding`)
      if (f.state === 'accepted') assert.ok([...this.lets].some(l => l === `${s.id} ${f.title}`), `${what}: ${f.id} was never let pass`)
    }
    assert.ok(s.reviews.length, `${what}: ${s.id} landed without a review`)
    assert.equal(this.read.get(s.id) ?? -1, this.made.get(s.id) ?? 0, `${what}: ${s.id} landed with work nobody read`)
  }

  /* ---------- the world ---------- */

  tree() { return `t${++this.n}` }
  code() { return this.maybe(this.wild ? this.harsh ? 0.6 : 0.85 : 0.92) ? 0 : this.pick([1, 1, null]) }

  reply(step: Step): TurnOutcome {
    this.turns++
    if (this.maybe(0.05)) return failed('It crashed')
    if (this.wild && this.maybe(0.04)) return failed(this.pick(['Usage limit reached', 'fetch failed', 'Not logged in']))
    if (this.wild && this.maybe(0.02)) return { status: 'stopped', text: '' }
    if (this.maybe(0.08)) return said(this.pick(['Nothing to say.', '```mango-plan\n{', '{"slices": 3}', block('review', { findings: [{}] }), block('plan', { checks: [{ id: 'a' }], slices: [{ after: ['x'] }] })]))
    const { run } = this
    const s = run.slices.find(x => x.id === step.slice)
    if (step.kind === 'plan') return said(isBuilt(run) ? this.change() : block('plan', this.plan()))
    if (step.kind === 'last') {
      const extra = this.maybe(0.5) ? this.addition() : { checks: [], slices: [] }
      return said(block('last', { summary: 'It is there.', ...extra, ...(this.maybe(0.5) ? { rules: [{ text: this.pick(['Old settings still work', 'Money is never rounded', '']), why: 'It broke.' }] } : {}) }))
    }
    const open = s!.reviews.flatMap(r => r.findings).filter(f => f.state === 'open' || f.state === 'disputed')
    if (step.kind === 'build') {
      return said(block('slice', {
        did: `Built ${s!.id}.`, commit: 'feat: it', ask: this.maybe(0.04) ? 'Which one?' : null, pictures: this.maybe(0.1) ? ['a.png'] : [],
        commands: this.maybe(this.harsh ? 0.2 : 0.08) ? [{ check: this.pick([...s!.checks, 'setup', 'nope']), command: this.id('better ') }] : [],
        findings: open.map(f => this.maybe(0.3) ? { id: f.id, why: 'It is none', disputed: true } : { id: f.id, test: 'a test' }),
      }))
    }
    return said(block('review', {
      summary: 'Read it.', findings: this.maybe(this.harsh ? 0.6 : 0.3) ? [this.maybe(0.6) ? heavy(this.pick(['Twice', this.id('Bug ')])) : { severity: 'minor', title: 'Name' }] : [],
      earlier: open.map(f => ({ id: f.id, state: this.pick(['fixed', 'fixed', 'fixed', 'open', 'dismissed']) })),
    }))
  }
  plan() {
    const ids = Array.from({ length: this.int(1, 5) }, () => this.id('s'))
    const checks = Array.from({ length: this.int(1, 5) }, () => this.id('c'))
    const slices = Object.fromEntries(ids.map((id, i) => [id, { checks: this.some(checks), after: this.some(ids.slice(0, i), 0.3) }]))
    slices[ids[0]!]!.checks = [...checks]
    return planValue({
      slices, look: this.some(checks, 0.2), already: this.maybe(0.4) ? [this.id('old')] : [], project: this.some(['lint', 'types']), setup: this.maybe(0.5) ? 'install' : null,
      questions: this.maybe(0.3) ? [{ text: 'Which?', options: ['A', 'B'], assumed: 'A' }] : [],
    })
  }
  /** Checks no slice has started on. */
  free() { return this.run.checks.filter(c => canChangeCheck(this.run, c) && c.state !== 'left-out').map(c => c.id) }
  addition() {
    const [slice, check] = [this.id('s'), this.id('c')]
    return { checks: [{ id: check, text: 'More is true.', command: `test ${check}` }], slices: [{ id: slice, title: 'More', brief: 'Do it.', checks: [check] }] }
  }
  change() {
    const more = this.maybe(0.4) ? this.addition() : { checks: [], slices: [] }
    const waiting = this.run.slices.filter(s => s.state === 'waiting').map(s => s.id)
    return block('change', {
      say: 'I took it in.', checks: { add: more.checks, change: this.free().slice(0, this.maybe(0.1) ? 1 : 0).map(id => ({ id, command: this.id('other ') })), drop: this.free().slice(1, this.maybe(0.15) ? 2 : 1) },
      slices: { add: more.slices, change: this.some(waiting, 0.2).map(id => ({ id, brief: 'Other words.' })), drop: this.maybe(0.1) ? waiting.slice(0, 1) : [] },
      tell: this.some(this.run.slices.filter(s => !isSettled(s)).map(s => s.id), 0.2).map(slice => ({ slice, words: 'Mind this.' })),
    })
  }

  /** One step the way the engine does it. It is only sometimes looked at whether it is still wanted. */
  * steps(step: Step): Generator<void, void> {
    const over = () => !isCurrent(this.run, step) && this.maybe(0.8)
    const slice = () => this.run.slices.find(s => s.id === step.slice)!
    const place = step.kind === 'undo' ? undoPlace(step.slice!) : step.slice ?? step.place ?? (step.kind === 'last' ? LAST : PLAN)
    if (this.maybe(this.wild ? 0.015 : 0.005)) {
      yield
      return this.result(step, 'trouble', () => applyTrouble(this.run, step, 'The disk is full.', this.now))
    }
    let base = this.branch
    const open = () => this.put(`open ${place}`, () => applyFolder(this.run, place, folder(place), this.now))
    if (!this.run.folders[place] || step.kind === 'open' || step.kind === 'try') {
      if (!['start', 'branch', 'close'].includes(step.kind)) { yield; if (over()) return; open() }
    }
    const commands = function* (this: Walk, tree: string) {
      for (const command of commandsDue(this.run, step)) {
        yield
        if (over()) return
        const code = step.kind === 'try' ? this.pick([0, 1]) : this.code()
        if (code === 0) this.passes.add(`${command} on ${tree}`)
        this.result(step, command, () => applyCommand(this.run, step, ran(command, code, tree, this.now), this.now))
      }
    }.bind(this)
    yield
    switch (step.kind) {
      case 'start': case 'branch':
        if (!over()) this.put(step.kind, () => applyTarget(this.run, { branch: step.kind === 'branch' ? this.run.settings.newBranch! : 'main', start: 'c0' }, this.now))
        return
      case 'close': return this.put('close', () => applyFolder(this.run, place, null, this.now))
      case 'try':
        if (this.run.setup) this.result(step, 'setup', () => applySetup(this.run, step, ran(this.run.setup!, this.code(), 'base', this.now), this.now))
        yield* commands(this.branch)
        if (!over()) this.result(step, 'tried', () => applyTried(this.run, step, this.now))
        return
      case 'open':
        if (this.run.setup) this.result(step, 'setup', () => applySetup(this.run, step, ran(this.run.setup!, this.code(), 'base', this.now), this.now))
        return this.result(step, 'opened', () => applyOpened(this.run, step, this.now))
      case 'undo': {
        if (over()) return
        let how = this.pick(['landed', 'landed', 'conflict', 'yours', 'checks'] as const)
        const tree = this.tree()
        const due = commandsDue(this.run, step)
        const bad = how === 'checks' ? due.filter((_, i) => !i || this.maybe(0.3)) : []
        if (how === 'checks' && !bad.length) how = 'landed'
        if (how === 'landed') {
          // Forced, nothing runs: nobody knows what passes.
          if (!slice().undo!.force) for (const c of due) this.passes.add(`${c} on ${tree}`)
          this.branch = tree
        }
        return this.put('undone', () => applyUndone(this.run, step, how === 'landed' ? { how, commit: 'u1' }
          : how === 'checks' ? { how, failed: bad.map(c => ran(c, 1, 'u', this.now)) } : { how, files: ['a.ts'] }, this.now))
      }
      case 'plan': case 'build': case 'review': case 'last': {
        if (!isCurrent(this.run, step)) return
        if (step.kind === 'review') assert.equal(slice().restore, slice().change!.commit)
        else this.putBack(step)
        // Every word that waits is in the prompt, and only that is.
        const had = step.kind === 'plan' || step.kind === 'build' ? this.run.notes.filter(n => n.given && n.slice === step.slice).map(n => n.id) : []
        const job = turnFor(this.run, step, folder(place))
        assert.ok(job.prompt.length < 150_000 && !/undefined|\[object|NaN/.test(job.prompt), job.prompt)
        for (let attempt = 0; ; attempt++) {
          yield
          if (over()) return
          const words = this.run.notes.find(n => n.taken === undefined && n.slice === step.slice)
          if (words && this.maybe(0.2)) { handOver(words); this.put('handed over', () => applyHandedOver(this.run, words.id, this.now)) }
          const outcome = this.reply(step)
          const wanted = isCurrent(this.run, step)
          const before = new Map(this.run.checks.map(c => [c.id, c.command]))
          const { repair, pictures } = this.result(step, `turn ${attempt}`, () => applyTurn(this.run, step, outcome, attempt, this.now))
          if (wanted && step.kind === 'build') this.worked.add(step.slice!)
          if (wanted && outcome.status === 'done' && repair === undefined) {
            const s = this.run.slices.find(x => x.id === step.slice)
            if (step.kind === 'build' && s) {
              for (const c of this.run.checks) if (s.checks.includes(c.id) && c.command && c.command !== before.get(c.id)) this.unseen.add(`${s.id} ${c.id} ${c.command}`)
            }
            if (step.kind === 'review' && s && s.reviews.at(-1)?.tree === s.change?.tree) {
              this.read.set(s.id, this.made.get(s.id) ?? 0)
              for (const u of this.unseen) if (u.startsWith(`${s.id} `)) this.unseen.delete(u)
            }
            if (step.kind === 'build' && s) for (const id of had) assert.ok(this.run.notes.find(n => n.id === id)?.taken !== undefined, `${id} was in the prompt and still waits`)
          }
          if (repair !== undefined) { assert.ok(attempt < LIMITS.repairs); continue }
          for (const p of pictures ?? []) this.put('picture', () => applyPicture(this.run, step, { id: 'p', name: p, path: `/x/${p}`, mime: 'image/png', size: 1, kind: 'image' }, this.now))
          return
        }
      }
      case 'check': case 'merge': {
        if (over()) return
        this.putBack(step)
        if (slice().landing) {
          // Refused: a merge of the person's is going on, say.
          if (this.maybe(0.3)) return this.result(step, 'trouble', () => applyTrouble(this.run, step, 'A merge is going on.', this.now))
          return this.result(step, 'landed before', () => applyLanded(this.run, step, this.lands(slice()), this.now))
        }
        const [same, on] = [slice().change?.tree, slice().change?.onto]
        const how = this.maybe(0.07) ? 'conflict' : this.maybe(0.1) ? 'empty' : 'change'
        base = this.branch
        const tree = how === 'empty' ? base : same && same !== base && this.maybe(0.5) ? same : this.tree()
        const commit = `c-${tree}`
        if (how !== 'conflict' && this.worked.delete(step.slice!) && (tree !== same || base !== on)) this.made.set(step.slice!, (this.made.get(step.slice!) ?? 0) + 1)
        const goOn = this.result(step, 'gathered', () => applyGathered(this.run, step, how === 'conflict' ? { how, files: ['a.ts'] }
          : how === 'empty' ? { how, commit, tree, brought: [] }
            : { how, change: { commit, tree, onto: base, shown: commit, files: [{ path: this.pick(['a.ts', 'package.json']), added: 1, removed: 0, kind: 'added' }] }, brought: [] }, this.now))
        if (!goOn) return
        yield* commands(tree)
        if (over() || !this.result(step, 'proven', () => applyProven(this.run, step, this.now))) return
        this.sealed.set(step.slice!, copy(this.run))
        this.onto.set(step.slice!, base)
        this.result(step, 'sealed', () => applySealed(this.run, step, { commit: `m-${tree}`, onto: 'c0' }, this.now))
        yield
        if (isCurrent(this.run, step)) this.result(step, 'landed', () => applyLanded(this.run, step, this.lands(slice()), this.now))
      }
    }
  }

  /** Only on the branch it was sealed for. */
  lands(s: Slice): Landed {
    const landed = this.onto.get(s.id) === this.branch ? this.pick<Landed>([{ how: 'landed' }, { how: 'landed' }, { how: 'moved' }, { how: 'yours', files: ['b.ts'] }]) : { how: 'moved' } as const
    if (landed.how === 'landed') this.branch = s.change!.tree
    return landed
  }

  /** What a reviewer left is gone before anybody else works there. */
  putBack(step: Step) {
    const s = this.run.slices.find(x => x.id === step.slice)
    if (s?.restore) this.put('restored', () => applyRestored(this.run, s.id, this.now))
  }

  /* ---------- the person ---------- */

  action(): RunAction {
    const { run } = this
    const slice = run.slices.length ? this.pick(run.slices).id : 'none'
    const check = run.checks.length ? this.pick(run.checks).id : 'none'
    const aside = run.slices.filter(s => s.state === 'aside')
    // What can be let pass often is.
    const letPass = aside.filter(s => ['checks', 'findings', 'empty'].includes(s.aside!.reason))
    if (letPass.length && this.maybe(0.5)) return { kind: 'accept', slice: this.pick(letPass).id }
    const stuck = aside.length ? this.pick(aside).id : slice
    const edits: PlanEdit[] = [
      { what: 'title', title: 'Other' }, { what: 'check', id: check, command: this.id('test new') }, { what: 'add-check', id: this.id('c'), text: 'New', command: null },
      { what: 'remove-check', id: check }, { what: 'slice', id: slice, brief: 'Else', after: run.slices.map(s => s.id).filter(() => this.maybe(0.3)) },
      { what: 'add-slice', id: this.id('s'), title: 'Mine', brief: '', checks: this.some(run.checks, 0.3).map(c => c.id) }, { what: 'remove-slice', id: slice }, { what: 'move-slice', id: slice, to: this.int(-1, 5) },
      { what: 'project', setup: this.pick([null, 'install', 'make']), commands: this.some(['lint', 'types', 'unit']) },
    ]
    return this.pick<RunAction>([
      { kind: 'approve' }, { kind: 'approve' }, { kind: 'answer', answers: { q1: this.pick(['A', 'B']) } },
      { kind: 'say', id: this.id('n'), text: 'Do it well' }, { kind: 'say', id: this.id('n'), text: 'Mind this', slice }, { kind: 'say', id: this.id('n'), text: 'Go on', slice: stuck },
      { kind: 'again', slice: stuck }, { kind: 'accept', slice: stuck }, { kind: 'drop', slices: [slice] }, { kind: 'undo', slice, ...(this.maybe(0.5) ? { force: true } : {}) },
      { kind: 'keep', slice }, { kind: 'dismiss', slice, finding: 'f1' }, { kind: 'command', slice: stuck, ok: this.maybe(0.5) },
      { kind: 'look', check, ok: this.maybe(0.7), text: 'Wrong' }, { kind: 'edit', edit: this.pick(edits) }, { kind: 'edit', edit: this.pick(edits) },
      { kind: 'settings', patch: { atOnce: this.int(1, 4) } }, { kind: 'now' }, { kind: 'mend', title: 'Put it right' }, { kind: 'leave' }, { kind: 'hint', id: this.pick(['h', 'h-2']), ok: this.maybe(0.5) },
    ])
  }
  person() {
    const action = this.action()
    this.remember(action)
    const before = JSON.stringify(this.run)
    const { status } = this.run
    const did = this.put(`act ${JSON.stringify(action)}`, () => act(this.run, action, this.now + this.pick([0, 0, 1e7, -1e5])))
    if (!did) assert.equal(JSON.stringify(this.run), before, `${JSON.stringify(action)} was refused and changed something`)
    if (status === 'paused') assert.equal(this.run.status, 'paused')
  }

  /** What the person sees when they say yes. */
  remember(a: RunAction) {
    const s = 'slice' in a ? this.run.slices.find(x => x.id === a.slice) : undefined
    if (a.kind === 'accept' && s?.aside?.reason === 'checks') for (const r of s.runs) if (r.code !== 0 && r.tree === s.change?.tree) this.lets.add(`${s.id} ${r.command}`)
    if (a.kind === 'accept' && s?.aside?.reason === 'findings') for (const f of s.reviews.flatMap(r => r.findings)) if (f.state === 'open' || f.state === 'disputed') this.lets.add(`${s.id} ${f.title}`)
    if (a.kind === 'look' && a.ok) this.yes.add(`${a.check} ${this.run.checks.find(c => c.id === a.check)?.command}`)
  }

  /** The simplest answer to what a run rests for. False: it is done. */
  answer(): boolean {
    const { run } = this
    if (run.status === 'done') return false
    const reason = run.rest!.reason
    const does = (action: RunAction) => this.remember(action) ?? assert.ok(this.put(`act ${JSON.stringify(action)}`, () => act(run, action, this.now)), `${JSON.stringify(action)} does not fit`)
    if (reason === 'plan' && run.slices.some(s => s.state !== 'dropped')) does({ kind: 'approve' })
    else if (reason === 'plan') does({ kind: 'say', id: this.id('n'), text: 'Plan something' })
    else if (reason === 'aside') does({ kind: 'drop', slices: run.slices.filter(s => s.state === 'aside').map(s => s.id) })
    else if (reason === 'look') does({ kind: 'look', check: looksDue(run)[0]!.id, ok: true })
    else assert.ok(this.put('resume', () => resumeRun(run, this.now)), `${reason}: nothing to resume`)
    return true
  }

  /* ---------- time ---------- */

  /** False: nothing goes on by itself. */
  tick(): boolean {
    if (this.wild && this.maybe(0.05)) this.run = restoreRun(copy(this.run))!
    if (this.wild && this.maybe(0.12)) this.person()
    if (this.wild && this.maybe(0.02)) {
      this.going.clear()
      this.put('pause', () => pauseRun(this.run, this.pick(['person', 'stopped', 'closed', 'gone']), this.now))
    }
    if (this.run.status !== 'running') {
      if (!this.wild) return false
      this.going.clear()
      if (this.maybe(0.5)) this.put('resume', () => resumeRun(this.run, this.now))
      else this.person()
      return true
    }
    const steps = nextSteps(this.run, this.now).filter(s => !this.going.has(stepKey(s)))
    // As in the engine: commands run for one step at a time, so the branch holds still for it.
    const busy = this.commanding && this.going.has(this.commanding)
    const due = steps.filter(s => !busy || laneOf(s.kind) !== 'commands')
    if (due.length && this.maybe(0.5)) {
      const step = this.pick(due)
      if (laneOf(step.kind) === 'commands') this.commanding = stepKey(step)
      this.result(step, 'begin', () => begin(this.run, step, this.now))
      this.going.set(stepKey(step), this.steps(step))
      return true
    }
    if (this.going.size) {
      const [key, step] = this.pick([...this.going])
      if (step.next().done) this.going.delete(key)
      return true
    }
    if (steps.length) return true
    const until = wakeAt(this.run, this.now)
    if (until !== null) {
      assert.ok(until > this.now)
      this.now = until
      return true
    }
    const end = this.put('settle', () => settle(this.run, this.now))
    assert.notEqual(this.run.status, 'running')
    assert.equal(end, this.run.status)
    return this.wild
  }
}

test(`random runs keep the rules, and end when they are left alone (${SEEDS})`, () => {
  const ends: Record<string, number> = {}
  let landed = 0
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    const w = new Walk(seed)
    try {
      for (let i = 0; i < 250; i++) w.tick()
      w.wild = false
      w.going.clear()
      if (w.run.status === 'running') w.put('pause', () => pauseRun(w.run, 'gone', w.now))
      w.put('resume', () => resumeRun(w.run, w.now))
      w.turns = 0
      let steps = 0
      while (w.tick()) assert.ok(++steps < 40_000, 'it does not end')
      const end = `${w.run.status} ${w.run.rest?.reason ?? ''}`.trim()
      ends[end] = (ends[end] ?? 0) + 1
      const most = LIMITS.turns * 4 * LIMITS.slicesEver
      assert.ok(w.turns < most, `${w.turns} turns`)
      // And with one plain answer after another every run gets done.
      for (let i = 0; w.answer(); i++) {
        assert.ok(i < 200, `still ${w.run.status} ${w.run.rest?.reason}`)
        while (w.tick()) assert.ok(++steps < 40_000, 'it does not end')
      }
    } catch (e) {
      throw new Error(`Seed ${seed}: ${(e as Error).message}`, { cause: e })
    }
    landed += w.run.slices.filter(hasLanded).length
  }
  // The walk goes somewhere.
  assert.ok(landed > SEEDS / 2, `${landed} landed`)
  if (process.env.SEEDS) console.log(ends, landed)
})
