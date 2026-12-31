/**
 * The engine of runs in slices (`app/slices/engine.ts`) with simulated agents and a simulated disk whose clock jumps, so
 * nothing waits for real. The long random runs at the end crash, resume and are steered; `SEEDS=500 FROM=1000`
 * runs others, and `SEED=7` one alone.
 */

import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import type { AsideReason, Choice, RunAction, Slice, SliceRun, SliceSettings } from '../app/types/slices.ts'
import { act, pauseRun, resumeRun, startRun } from '../app/slices/apply.ts'
import { LIMITS, Lost, type DriveEnd, type Driver, type Engine } from '../app/slices/contract.ts'
import { drive } from '../app/slices/engine.ts'
import { hasLanded, isSettled, newRun, restoreRun, sliceOf } from '../app/slices/record.ts'
import { SimulatedDisk, commandOn, simulatedDriver, simulatedLook, type SimulatedCall, type SimulatedPlan, type Simulation } from '../app/slices/simulated.ts'

const T0 = 1_800_000_000_000
const claude: Choice = { agent: 'claude', model: 'opus', effort: 'high' }
const codex: Choice = { agent: 'codex', model: 'gpt-5.5', effort: null }
const MINUTE = 60_000

const testOf = (id: string) => `pnpm test tests/${id}.test.ts`

/** A plan from what each slice comes after; each has a check of its own, `<slice>-ok`. */
function planOf(slices: Record<string, string[]>, more: Partial<SimulatedPlan> = {}): SimulatedPlan {
  const ids = Object.keys(slices)
  return {
    title: 'A plan', said: 'Slices.', setup: 'pnpm install', project: ['pnpm typecheck'], questions: [],
    checks: ids.map(id => ({ id: `${id}-ok`, text: `${id} works`, command: testOf(id) })),
    slices: ids.map(id => ({ id, title: `Build ${id}`, brief: `Build ${id}.`, checks: [`${id}-ok`], after: slices[id]! })),
    ...more,
  }
}

function newOne(settings: Partial<SliceSettings> = {}): SliceRun {
  const run = newRun({
    id: 'o-test', projectPath: '/p', goal: 'Let customers pay with a saved card.',
    settings: { builder: claude, reviewer: codex, planner: null, atOnce: 3, askFirst: false, newBranch: null, mode: 'auto', ...settings },
  }, T0)
  assert.ok(startRun(run, T0))
  return run
}

interface World {
  run: SliceRun
  disk: SimulatedDisk
  calls: SimulatedCall[]
  logs: string[]
  driver: Driver
  engine: Engine
  /** The person does something, as the store has it done. */
  act(action: RunAction): boolean
  /** Goes on with the same record and disk. */
  again(options?: Simulation): World
}

/**
 * What fails inside a call of the driver would look to the engine like a disk that refuses, so it is kept here and thrown by
 * `assertNoBreach`, which every test ends with.
 */
let breaches: unknown[] = []
function guard(check: () => void): void {
  try { check() } catch (e) { breaches.push(e) }
}
function assertNoBreach(): void {
  const [first] = breaches
  breaches = []
  if (first) throw first
}
afterEach(assertNoBreach)

/** Watches for a moment: `on` runs once, at the first call that fits. */
interface Moment { at(call: SimulatedCall): boolean; on(w: World): void; done?: boolean }

function start(run: SliceRun, options: Simulation & { moments?: Moment[]; wrap?(d: Driver): Driver } = {}): World {
  const { moments = [], wrap = d => d, ...rest } = options
  const calls = rest.calls ?? []
  const disk = rest.disk ?? new SimulatedDisk(run.id)
  const logs: string[] = []
  const w = { run, disk, calls, logs } as unknown as World
  // Later than anything in the record, as a clock is.
  const from = Math.max(T0, run.updatedAt)
  const simulated = simulatedDriver(run, {
    pace: 0, seed: 1, now: () => from, flaws: () => [], ...rest, calls, disk,
    before: async call => {
      for (const m of moments) if (!m.done && m.at(call)) { m.done = true; guard(() => m.on(w)) }
      await rest.before?.(call)
    },
  })
  w.driver = wrap({ ...simulated, log: line => logs.push(line) })
  w.act = action => {
    const did = act(run, action, w.driver.now())
    w.engine.poke()
    return did
  }
  w.again = (more = {}) => start(run, { ...options, moments: [], calls, disk, ...more })
  w.engine = drive(run, w.driver)
  return w
}

const count = (w: World, what: SimulatedCall['what'], place?: string) => w.calls.filter(c => c.what === what && (place === undefined || c.place === place)).length
const states = (run: SliceRun) => Object.fromEntries(run.slices.map(s => [s.id, s.state]))
const slice = (run: SliceRun, id: string): Slice => {
  const s = sliceOf(run, id)
  assert.ok(s, `there is no slice ${id}`)
  return s
}
const turnOf = (who: string) => (c: SimulatedCall) => c.what === 'turn' && c.place === who
const opOf = (what: SimulatedCall['what'], place?: string) => (c: SimulatedCall) => c.what === what && (place === undefined || c.place === place)

/* ---------- what always holds ---------- */

/** The commits on the target since the start, the newest first. */
function chain(run: SliceRun, disk: SimulatedDisk): string[] {
  const out: string[] = []
  if (!run.target) return out
  for (let at: string | undefined = disk.tip(run.target.branch); at && at !== run.target.start; at = disk.commits.get(at)!.parents[0]) out.push(at)
  return out
}

/** The target holds exactly what the record says, each slice once. Only when no landing is open. */
function assertTarget(run: SliceRun, disk: SimulatedDisk, others: ReadonlySet<string> = new Set()): void {
  if (!run.target || run.slices.some(s => s.landing || s.undo && !s.undo.problem)) return
  const files = disk.filesAt(disk.tip(run.target.branch))
  const commits = chain(run, disk)
  const known = new Set(others)
  for (const s of run.slices) {
    if (s.landed) {
      known.add(s.landed.commit)
      assert.equal(commits.filter(c => c === s.landed!.commit).length, 1, `${s.id} is on the target once`)
    }
    assert.equal(`src/${s.id}.ts` in files, hasLanded(s) && !!s.landed, `${s.id} is ${s.state}, and its file has to fit that`)
  }
  const reverts = new Set<string>()
  for (const c of commits) {
    const { message } = disk.commits.get(c)!
    if (message.startsWith('Revert "')) {
      assert.ok(!reverts.has(message), 'nothing is taken out twice')
      reverts.add(message)
    } else assert.ok(known.has(c), `${message} is on the target, and the record does not know it`)
  }
  assert.ok(!('notes-of-the-agent.txt' in files), 'what a reviewer left never lands')
}

/** Right after a landing: what landed is proven on exactly that content, by this test's own look at it. */
function assertProven(run: SliceRun, disk: SimulatedDisk, commit: string): void {
  const s = run.slices.find(x => x.landing?.commit === commit)
  if (!s) return
  const files = disk.filesAt(commit)
  // What the person let pass, and nothing else.
  const may = s.accepted?.reason === 'checks' ? s.accepted.what : []
  for (const p of run.project) if (p.state === 'works' && !may.includes(p.command)) assert.equal(commandOn(run, files, p.command).code, 0, `${s.id} landed although ${p.command} fails`)
  for (const c of run.checks) {
    if (!c.command || may.includes(c.command)) continue
    const last = s.checks.includes(c.id) && run.slices.every(x => x === s || !x.checks.includes(c.id) || isSettled(x))
    if (last || c.state === 'passed') assert.equal(commandOn(run, files, c.command).code, 0, `${s.id} landed although ${c.id} is not true`)
  }
  for (const [path, text] of Object.entries(files)) assert.ok(!text.includes('<<<<<<<'), `${path} landed with a conflict in it`)
  const passing = s.reviews.some(r => r.findings.some(f => f.state === 'accepted'))
  assert.ok(passing || !files[`src/${s.id}.ts`]?.includes('wrong '), `${s.id} landed with a serious finding`)
}

/** Every landing in a run is looked at. */
const watch = (run: () => SliceRun, disk: () => SimulatedDisk) => (call: SimulatedCall) => {
  if (call.what === 'land' && disk().branches.get(run().target!.branch) === call.detail) guard(() => assertProven(run(), disk(), call.detail!))
}

/* ---------- a good run ---------- */

test('a run goes from the goal to done, and every slice lands once and proven', async () => {
  const run = newOne()
  const disk = new SimulatedDisk(run.id)
  const w = start(run, { disk, plan: planOf({ store: [], page: [], pay: ['store'] }), after: watch(() => run, () => disk) })
  assert.equal(await w.engine.done, 'done')
  assert.equal(run.status, 'done')
  assert.deepEqual(states(run), { store: 'merged', page: 'merged', pay: 'merged' })
  assert.ok(run.checks.every(c => c.state === 'passed' && c.run?.code === 0))
  assert.equal(chain(run, disk).length, 3)
  assertTarget(run, disk)
  assert.deepEqual(run.folders, {}, 'every copy is gone')
  assert.equal(disk.copies.size, 0)
  assert.equal(run.last?.rounds, 1)
  assert.equal(count(w, 'turn', 'store:review'), 1)
  assert.deepEqual(w.logs, [])
  // The record is saved for real right before each landing, and nothing comes in between.
  const own = w.calls.map((c, i) => ({ c, i })).filter(x => x.c.what === 'land')
  assert.equal(own.length, 3)
})

test('the preview shows failing tests, a finding, slices side by side and something to look at', async () => {
  const run = newOne({ askFirst: true })
  let w = start(run, { seed: 1, flaws: undefined })
  assert.equal(await w.engine.done, 'waiting')
  assert.equal(run.rest?.reason, 'plan')
  assert.equal(run.slices.length, 5)
  assert.match(run.slices.map(s => s.title).join(' '), /saved card/)
  assert.ok(w.act({ kind: 'approve' }))
  w = w.again()
  assert.equal(await w.engine.done, 'waiting')
  assert.equal(run.rest?.reason, 'look')
  const failed = run.events.filter(e => e.kind === 'failed').map(e => e.slice)
  assert.deepEqual(failed, ['main-way'])
  assert.equal(slice(run, 'input').reviews[0]!.findings[0]!.severity, 'serious')
  assert.equal(slice(run, 'input').reviews[0]!.findings[0]!.state, 'fixed')
  assert.ok(slice(run, 'overview').pictures.length)
  assert.ok(w.act({ kind: 'look', check: 'reads-well', ok: true }))
  assert.equal(run.status, 'done')
})

test('a preview that is opened again goes on with a disk made from the record', async () => {
  const run = newOne()
  let w = start(run, { plan: planOf({ store: [], page: [], pay: ['store'] }), moments: [{ at: turnOf('pay'), on: x => x.engine.stop('closed') }] })
  assert.equal(await w.engine.done, 'paused')
  assert.ok(slice(run, 'store').landed)
  const back = restoreRun(JSON.parse(JSON.stringify(run)))!
  assert.ok(resumeRun(back, T0 + 1e7))
  const driver = simulatedDriver(back, { pace: 0, seed: 1, now: () => T0 + 1e7, flaws: () => [] })
  assert.equal(await drive(back, driver).done, 'done')
  w = w.again()
  assert.ok(back.slices.every(s => s.state === 'merged'))
})

test('the simulated chat gets the reply it has to show, and its end is the end of the turn', async () => {
  const run = newOne()
  const shown: string[] = []
  const w = start(run, {
    plan: planOf({ a: [] }),
    chat: { turn: async job => { shown.push((job as unknown as { reply: string }).reply); return { status: 'done', text: '' } }, steer: async () => true },
  })
  assert.equal(await w.engine.done, 'done')
  assert.ok(shown.length >= 3 && shown.every(t => /^This is a simulated agent/.test(t)))
  assert.equal(simulatedLook('/home/you/Projects/mango').branch, 'main')
  assert.equal(simulatedLook('/home/you/Projects/notes').problem, 'no-git')
})

test('never more slices are in work than the person allows, and two that can are', async () => {
  for (const atOnce of [1, 2, 3]) {
    const run = newOne({ atOnce })
    let most = 0
    const w = start(run, {
      plan: planOf({ a: [], b: [], c: [], d: [], e: ['a'] }),
      before: () => { most = Math.max(most, run.slices.filter(s => ['building', 'checking', 'reviewing', 'merging'].includes(s.state)).length) },
    })
    assert.equal(await w.engine.done, 'done')
    assert.equal(most, atOnce)
  }
})

test('commands run for one step at a time, and Git calls that change something one at a time', async () => {
  const run = newOne({ atOnce: 4 })
  const changing = new Set(['begin', 'open', 'gather', 'revert', 'restore', 'seal', 'land', 'close', 'tidy'])
  const going = { git: 0, run: 0 }
  let most = 0
  const kind = (c: SimulatedCall) => c.what === 'run' ? 'run' as const : changing.has(c.what) ? 'git' as const : null
  const w = start(run, {
    plan: planOf({ a: [], b: [], c: [], d: [] }), flaws: (s, turn) => s.id === 'b' && turn === 1 ? ['review'] : [],
    before: c => { const k = kind(c); if (k) most = Math.max(most, ++going[k]) },
    after: c => { const k = kind(c); if (k) going[k]-- },
  })
  assert.equal(await w.engine.done, 'done')
  assert.equal(most, 1)
})

test('between saving the record and landing nothing else is asked of the disk', async () => {
  const run = newOne()
  const w = start(run, { plan: planOf({ a: [], b: [], c: [] }), flaws: (s, turn) => s.id === 'c' && turn === 1 ? ['review'] : [] })
  assert.equal(await w.engine.done, 'done')
  const git = w.calls.filter(c => !['turn', 'run', 'picture', 'steer', 'look'].includes(c.what)).map(c => c.what)
  git.forEach((what, i) => {
    if (what !== 'land') return
    assert.deepEqual(git.slice(i - 2, i + 2), ['seal', 'checkpoint', 'land', 'checkpoint'])
  })
})

/* ---------- checks and reviews ---------- */

test('failed checks go back to the builder with their output, and the slice is set aside after the last try', async () => {
  const run = newOne()
  let w = start(run, { plan: planOf({ a: [], b: [] }), flaws: (s, turn) => s.id === 'a' && turn <= 2 ? ['checks'] : [] })
  assert.equal(await w.engine.done, 'done')
  assert.equal(run.events.filter(e => e.kind === 'failed').length, 2)
  assert.ok(w.calls.some(c => c.what === 'turn' && c.place === 'a' && c.detail!.includes('AssertionError')), 'the builder reads what failed')

  const other = newOne()
  w = start(other, { plan: planOf({ a: [], b: [] }), flaws: s => s.id === 'a' ? ['checks'] : [] })
  assert.equal(await w.engine.done, 'waiting')
  assert.equal(other.rest?.reason, 'aside')
  assert.equal(slice(other, 'a').aside?.reason, 'checks')
  assert.equal(count(w, 'turn', 'a'), LIMITS.checkTries)
  assert.equal(slice(other, 'b').state, 'merged', 'the others go on')
  assertTarget(other, w.disk)
})

test('a command that fails once and then passes counts as passed on the second try', async () => {
  const run = newOne()
  const failed = new Set<string>()
  const w = start(run, {
    plan: planOf({ a: [] }),
    command: command => {
      if (command !== testOf('a') || !run.plan?.approvedAt || failed.has(command)) return null
      failed.add(command)
      return { code: 1, output: 'a slow machine' }
    },
  })
  assert.equal(await w.engine.done, 'done')
  assert.equal(count(w, 'turn', 'a'), 1)
  assert.equal(run.checks[0]!.run?.second, true)
})

test('a command that ran long, over its limit or could not start is not run again', async () => {
  for (const how of [{ code: 1, ms: LIMITS.againUnderMs }, { code: null, stopped: 'time' as const }, { code: null, stopped: 'start' as const }]) {
    const run = newOne()
    const w = start(run, { plan: planOf({ a: [] }), command: command => command === testOf('a') && run.plan?.approvedAt ? how : null })
    assert.equal(await w.engine.done, 'waiting')
    assert.equal(slice(run, 'a').aside?.reason, 'checks')
    // One that did not end is no result for the next check, but it is never run twice in the same one.
    const runs = 'stopped' in how ? LIMITS.checkTries : 1
    assert.equal(w.calls.filter(c => c.what === 'run' && c.place === 'a' && c.detail === testOf('a')).length, runs, JSON.stringify(how))
  }
})

test('a serious finding is fixed before it lands; one that stays sets the slice aside', async () => {
  const run = newOne()
  const w = start(run, { plan: planOf({ a: [] }), flaws: (_s, turn) => turn === 1 ? ['review'] : [] })
  assert.equal(await w.engine.done, 'done')
  assert.equal(count(w, 'turn', 'a:review'), 2)
  assertTarget(run, w.disk)

  const other = newOne()
  const x = start(other, { plan: planOf({ a: [] }), flaws: () => ['review'] })
  assert.equal(await x.engine.done, 'waiting')
  assert.equal(slice(other, 'a').aside?.reason, 'findings')
  assert.equal(count(x, 'turn', 'a:review'), LIMITS.reviewRounds)
  assert.equal(chain(other, x.disk).length, 0)
})

test('a slice lands on the person’s word although its checks fail, and the run keeps saying so', async () => {
  const run = newOne()
  let w = start(run, { plan: planOf({ a: [], b: ['a'] }), flaws: s => s.id === 'a' ? ['checks'] : [] })
  assert.equal(await w.engine.done, 'waiting')
  assert.ok(w.act({ kind: 'accept', slice: 'a' }))
  w = w.again()
  assert.equal(await w.engine.done, 'done')
  assert.deepEqual(run.checks.map(c => c.state), ['accepted', 'passed'])
  assertTarget(run, w.disk)
})

test('setup runs again when a manifest came in with what landed', async () => {
  const run = newOne()
  const w = start(run, {
    plan: planOf({ a: [], b: [] }),
    moments: [{ at: turnOf('a'), on: x => { x.disk.push('main', { 'package.json': '{ "name": "sample", "dependencies": {} }' }) } }],
  })
  assert.equal(await w.engine.done, 'done')
  const setups = w.calls.filter(c => c.what === 'run' && c.place === 'a' && c.detail === 'pnpm install').length
  assert.equal(setups, 2)
})

/* ---------- the target and the person's files ---------- */

test('two slices that change the same file: the second one’s builder brings them together', async () => {
  const run = newOne()
  const w = start(run, { plan: planOf({ a: [], b: [] }), flaws: (_s, turn) => turn === 1 ? ['shared'] : [] })
  assert.equal(await w.engine.done, 'done')
  assert.equal(run.events.filter(e => e.kind === 'conflict').length, 1)
  assert.deepEqual(w.disk.filesAt(w.disk.tip('main'))['src/app.ts']!.split('\n').sort(), ['part a', 'part b', 'parts:'])
  assertTarget(run, w.disk)
})

test('a builder that settles a conflict with its own version does not take away what the person committed', async () => {
  const run = newOne()
  const mine = 'parts:\nthe person’s line'
  const own = 'parts:\npart a'
  let looked = 0
  const w = start(run, {
    plan: planOf({ a: [] }), flaws: (_s, turn) => turn === 1 ? ['shared'] : [],
    // It lands while the reviewer reads.
    moments: [{ at: turnOf('a:review'), on: x => { x.disk.push('main', { 'src/app.ts': mine }) } }],
    turn: (job, n) => {
      const files = job.who === 'a' ? w.disk.copy('a').files : {}
      if (job.who === 'a' && n === 2) {
        assert.match(job.prompt, /git diff MERGE_HEAD/)
        files['src/app.ts'] = own
        return { text: 'Both are in.\n```mango-slice\n{ "did": "", "commit": "" }\n```' }
      }
      if (job.who === 'a' && n === 3) files['src/app.ts'] = `${mine}\npart a`
      if (job.who !== 'a:review' || n !== 2) return null
      looked++
      assert.match(job.prompt, /conflicted with it[^#]*- `src\/app\.ts`/)
      return { text: `It takes a line away.\n\`\`\`mango-review\n${JSON.stringify({ summary: 'A line is gone.', findings: [{ severity: 'serious', title: 'The person’s line is gone', file: 'src/app.ts', detail: 'It landed meanwhile.', proof: '-the person’s line' }], earlier: [] })}\n\`\`\`` }
    },
  })
  assert.equal(await w.engine.done, 'done')
  assert.equal(looked, 1)
  assert.equal(w.disk.filesAt(w.disk.tip('main'))['src/app.ts'], `${mine}\npart a`)
})

test('a target that moves at the last moment is gathered again, and in the end the person is asked', async () => {
  const run = newOne()
  const others = new Set<string>()
  const disk = new SimulatedDisk(run.id)
  let pushes = 0
  const push = () => others.add(disk.push('main', { [`other-${++pushes}.txt`]: 'x' }))
  const w = start(run, {
    disk, plan: planOf({ a: [] }), after: watch(() => run, () => disk),
    // Once before it is sealed, once before it lands.
    before: c => { if ((c.what === 'seal' && pushes === 0) || (c.what === 'land' && pushes === 1)) push() },
  })
  assert.equal(await w.engine.done, 'done')
  assert.equal(pushes, 2)
  assertTarget(run, disk, others)

  const other = newOne()
  const y = start(other, { plan: planOf({ a: [] }), before: c => { if (c.what === 'land') y.disk.push('main', { [`other-${y.calls.length}.txt`]: 'x' }) } })
  assert.equal(await y.engine.done, 'waiting')
  assert.equal(slice(other, 'a').aside?.reason, 'folder')
  assert.equal(count(y, 'land'), LIMITS.moved + 1)
})

test('the person’s own files are never overwritten; once they are out of the way it lands', async () => {
  const run = newOne()
  const disk = new SimulatedDisk(run.id)
  disk.yours = { 'src/a.ts': 'mine' }
  let w = start(run, { disk, plan: planOf({ a: [], b: [] }) })
  assert.equal(await w.engine.done, 'waiting')
  assert.deepEqual([slice(run, 'a').aside?.reason, slice(run, 'a').aside?.files], ['yours', ['src/a.ts']])
  assert.equal(slice(run, 'b').state, 'merged')
  disk.yours = {}
  assert.ok(w.act({ kind: 'again', slice: 'a' }))
  w = w.again()
  assert.equal(await w.engine.done, 'done')
  assertTarget(run, disk)
})

test('a run with its own branch leaves the one that was checked out alone', async () => {
  const run = newOne({ newBranch: 'feat/cards' })
  const w = start(run, { plan: planOf({ a: [], b: ['a'] }) })
  const main = w.disk.tip('main')
  assert.equal(await w.engine.done, 'done')
  assert.equal(run.target?.branch, 'feat/cards')
  assert.equal(w.disk.tip('main'), main)
  assertTarget(run, w.disk)
})

/* ---------- the plan ---------- */

test('a check that passes before anything is built goes back to the planner', async () => {
  const run = newOne()
  const w = start(run, {
    plan: planOf({ a: [], b: [] }),
    command: (command, files) => command === testOf('a') && !files['src/a.ts'] && (run.plan?.corrections ?? 0) === 0 ? { code: 0, output: 'ok' } : null,
  })
  assert.notEqual(await w.engine.done, 'lost')
  assert.ok(run.events.some(e => e.kind === 'corrected'))
  assert.ok(count(w, 'turn', 'plan') >= 2)
})

test('trying the plan goes on where it was after a restart, on a fresh copy', async () => {
  const run = newOne()
  let w = start(run, { plan: planOf({ a: [], b: [], c: [] }), moments: [{ at: c => c.what === 'run' && c.detail === testOf('b'), on: x => x.engine.stop('closed') }] })
  assert.equal(await w.engine.done, 'paused')
  const before = w.calls.filter(c => c.what === 'run' && c.detail === testOf('a')).length
  assert.ok(resumeRun(run, w.driver.now()))
  w = w.again()
  assert.equal(await w.engine.done, 'done')
  const tried = w.calls.filter(c => c.what === 'run' && c.place === 'plan' && c.detail === testOf('a')).length
  assert.equal(tried, before, 'what had run does not run again')
})

test('an unreadable reply is sent back once in the same chat; three failures rest the run', async () => {
  const run = newOne()
  const jobs: { fresh: boolean; attachments: unknown[]; prompt: string }[] = []
  const w = start(run, { plan: planOf({ a: [] }), turn: (job, n) => { if (job.who === 'plan') { jobs.push(job); return n === 1 ? { text: 'I would rather talk.' } : null } } })
  assert.equal(await w.engine.done, 'done')
  assert.equal(jobs.length, 2)
  assert.equal(jobs[1]!.fresh, false)
  assert.deepEqual(jobs[1]!.attachments, [])
  assert.match(jobs[1]!.prompt, /could not use your reply/)

  const other = newOne()
  const x = start(other, { turn: () => ({ status: 'error', error: 'It crashed.' }) })
  assert.equal(await x.engine.done, 'waiting')
  assert.equal(other.rest?.reason, 'failed')
  assert.equal(count(x, 'turn', 'plan'), LIMITS.failures)
})

test('a turn that rejects counts as a failure of the agent', async () => {
  const run = newOne()
  let n = 0
  const w = start(run, {
    plan: planOf({ a: [] }),
    wrap: d => ({ ...d, turn: (job, signal) => job.who === 'a' && ++n < 3 ? Promise.reject(new Error('The chat is gone.')) : d.turn(job, signal) }),
  })
  assert.equal(await w.engine.done, 'done')
  assert.equal(n, 3)
})

test('a second look at the whole may add a slice', async () => {
  const run = newOne()
  const w = start(run, {
    plan: planOf({ a: [], b: [] }),
    last: round => round === 1 ? {
      said: 'One thing is missing.', checks: [{ id: 'help-ok', text: 'There is help', command: testOf('help') }],
      slices: [{ id: 'help', title: 'Add help', brief: 'Add help.', checks: ['help-ok'], after: [] }],
    } : undefined,
  })
  assert.equal(await w.engine.done, 'done')
  assert.equal(slice(run, 'help').from, 'last')
  assert.equal(run.last?.rounds, 2)
  assertTarget(run, w.disk)
})

/* ---------- the person ---------- */

test('dropping a slice in the middle of its turn ends the turn and removes its copy', async () => {
  const run = newOne()
  let ended = false
  const w = start(run, {
    plan: planOf({ a: [], b: ['a'] }),
    wrap: d => ({ ...d, turn: async (job, signal) => { const o = await d.turn(job, signal); if (job.who === 'a') ended = signal.aborted && o.status === 'stopped'; return o } }),
    moments: [{ at: turnOf('a'), on: x => queueMicrotask(() => assert.ok(x.act({ kind: 'drop', slices: ['a'] }))) }],
  })
  assert.equal(await w.engine.done, 'done')
  assert.ok(ended)
  assert.deepEqual(states(run), { a: 'dropped', b: 'merged' })
  assert.equal(run.checks[0]!.state, 'left-out')
  assert.equal(w.disk.copies.size, 0)
  assertTarget(run, w.disk)
})

test('a slice dropped while its copy is being made leaves no copy behind', async () => {
  const run = newOne()
  const w = start(run, { plan: planOf({ a: [], b: [] }), moments: [{ at: opOf('open', 'a'), on: x => { x.act({ kind: 'drop', slices: ['a'] }) } }] })
  assert.equal(await w.engine.done, 'done')
  assert.equal(w.disk.copies.size, 0)
  assert.deepEqual(run.folders, {})
})

test('words for a builder at work are handed over once, and need no turn of their own', async () => {
  const run = newOne()
  const w = start(run, {
    plan: planOf({ a: [] }),
    moments: [{ at: turnOf('a'), on: x => queueMicrotask(() => { assert.ok(x.act({ kind: 'say', id: 'n1', text: 'Make it blue.', slice: 'a' })); x.engine.poke() }) }],
  })
  assert.equal(await w.engine.done, 'done')
  assert.equal(count(w, 'steer', 'a'), 1)
  assert.match(w.calls.find(c => c.what === 'steer')!.detail!, /Make it blue/)
  assert.equal(count(w, 'turn', 'a'), 1)
  assert.ok(run.notes.find(n => n.id === 'n1')!.taken)
})

test('words a turn cannot take are offered once and get a turn of their own', async () => {
  const run = newOne()
  const w = start(run, {
    plan: planOf({ a: [] }), steer: () => false,
    moments: [{ at: turnOf('a'), on: x => queueMicrotask(() => { x.act({ kind: 'say', id: 'n1', text: 'Make it blue.', slice: 'a' }); setImmediate(() => x.engine.poke()) }) }],
  })
  assert.equal(await w.engine.done, 'done')
  assert.equal(count(w, 'steer'), 1)
  assert.equal(count(w, 'turn', 'a'), 2)
  assert.ok(w.calls.filter(turnOf('a'))[1]!.detail!.includes('Make it blue.'))
})

test('words during a review end it, and what the reviewer left in the copy is gone', async () => {
  const run = newOne()
  let left: string[] | null = null
  const w = start(run, {
    plan: planOf({ a: [] }),
    moments: [
      // Long enough into the review that it has left its notes.
      { at: turnOf('a:review'), on: x => { void x.driver.sleep(12_000, new AbortController().signal).then(() => x.act({ kind: 'say', id: 'n1', text: 'Also in green.', slice: 'a' })) } },
    ],
    before: c => { if (c.what === 'turn' && c.place === 'a' && run.notes.length) left ??= Object.keys(w.disk.copy('a').files) },
  })
  assert.equal(await w.engine.done, 'done')
  assert.ok(left && !(left as string[]).includes('notes-of-the-agent.txt'))
  assert.equal(count(w, 'turn', 'a'), 2)
  assertTarget(run, w.disk)
})

test('words for the whole run change the plan while slices are in work', async () => {
  const run = newOne()
  const w = start(run, { plan: planOf({ a: [], b: ['a'] }), moments: [{ at: turnOf('a'), on: x => { x.act({ kind: 'say', id: 'n1', text: 'Add a dark theme' }) } }] })
  assert.equal(await w.engine.done, 'done')
  assert.ok(run.slices.some(s => s.title.includes('Add a dark theme') && s.state === 'merged'))
  assertTarget(run, w.disk)
})

test('a question sets the slice aside, and the answer goes on with it', async () => {
  const run = newOne()
  let asked = false
  let w = start(run, { plan: planOf({ a: [] }), flaws: () => { if (asked) return []; asked = true; return ['question'] } })
  assert.equal(await w.engine.done, 'waiting')
  assert.equal(slice(run, 'a').aside?.reason, 'question')
  assert.ok(w.act({ kind: 'say', id: 'n1', text: 'Yes, keep it.', slice: 'a' }))
  w = w.again()
  assert.equal(await w.engine.done, 'done')
})

test('a landed slice is taken out again, and what depends on it keeps it in', async () => {
  const run = newOne()
  let w = start(run, { plan: planOf({ a: [], b: [] }) })
  assert.equal(await w.engine.done, 'done')
  assert.ok(w.act({ kind: 'undo', slice: 'a' }))
  w = w.again()
  await w.engine.done
  assert.equal(slice(run, 'a').state, 'dropped')
  assert.ok(slice(run, 'a').landed?.undone)
  assert.match(w.disk.commits.get(w.disk.tip('main'))!.message, /^Revert "feat: build a"/)
  assertTarget(run, w.disk)

  // Without it a check of another one fails: it stays in until the person insists.
  const other = newOne()
  const failing: Simulation['command'] = (command, files) => command === testOf('b') && files['src/b.ts'] && !files['src/a.ts'] ? { code: 1, output: 'b needs a' } : null
  let x = start(other, { plan: planOf({ a: [], b: ['a'] }), command: failing })
  assert.equal(await x.engine.done, 'done')
  assert.ok(x.act({ kind: 'undo', slice: 'a' }))
  x = x.again()
  await x.engine.done
  assert.equal(slice(other, 'a').undo?.problem?.reason, 'checks')
  assert.equal(slice(other, 'a').state, 'merged')
  assert.ok(x.act({ kind: 'undo', slice: 'a', force: true }))
  x = x.again()
  await x.engine.done
  assert.equal(slice(other, 'a').state, 'dropped')
  assertTarget(other, x.disk)
})

test('taking out what was changed since is a conflict, and changes nothing', async () => {
  const run = newOne()
  let w = start(run, { plan: planOf({ a: [], b: ['a'] }), flaws: (_s, turn) => turn === 1 ? ['shared'] : [] })
  assert.equal(await w.engine.done, 'done')
  const tip = w.disk.tip('main')
  assert.ok(w.act({ kind: 'undo', slice: 'a' }))
  w = w.again()
  await w.engine.done
  assert.equal(slice(run, 'a').undo?.problem?.reason, 'conflict')
  assert.equal(w.disk.tip('main'), tip)
  assert.equal(w.disk.copies.size, 0)
})

test('what a reviewer left is gone when words come after a crash in the review, before anybody goes on', async () => {
  const run = newOne()
  const plan = planOf({ a: [] })
  const w = start(run, { plan, moments: [{ at: turnOf('a:review'), on: x => { void x.driver.sleep(12_000, new AbortController().signal).then(() => halt()) } }] })
  let halt = () => {}
  await new Promise<void>(resolve => { halt = resolve })
  const back = restoreRun(JSON.parse(JSON.stringify(run)))!
  const disk = w.disk.copyOf()
  assert.ok('notes-of-the-agent.txt' in disk.copy('a').files)
  pauseRun(back, 'closed', back.updatedAt)
  assert.ok(act(back, { kind: 'say', id: 'n1', text: 'Also in green.', slice: 'a' }, back.updatedAt))
  resumeRun(back, back.updatedAt)
  const x = start(back, { disk, plan, before: c => { if (c.what === 'turn' && c.place === 'a') guard(() => assert.ok(!('notes-of-the-agent.txt' in disk.copy('a').files))) } })
  assert.equal(await x.engine.done, 'done')
  assert.equal(slice(back, 'a').restore, undefined)
})

test('a slice left out while nobody knows whether it landed is taken out again, or simply left out', async () => {
  for (const there of [true, false]) {
    const run = newOne()
    const plan = planOf({ a: [], b: [] })
    let halt = () => {}
    const halted = new Promise<void>(resolve => { halt = resolve })
    const stop = () => { halt(); return never }
    const at = (c: SimulatedCall) => c.what === 'land' ? stop() : undefined
    const w = start(run, { plan, ...(there ? { after: at } : { before: at }) })
    await halted
    const disk = w.disk.copyOf()
    // Without its commit the target went on, so that it cannot land any more.
    const others = new Set(there ? [] : [disk.push('main', { 'other.txt': 'x' })])
    const back = restoreRun(JSON.parse(JSON.stringify(run)))!
    const id = back.slices.find(s => s.landing)!.id
    pauseRun(back, 'closed', back.updatedAt)
    assert.ok(act(back, { kind: 'drop', slices: [id] }, back.updatedAt))
    resumeRun(back, back.updatedAt)
    const x = start(back, { disk, plan })
    assert.equal(await x.engine.done, 'done')
    assert.equal(slice(back, id).state, 'dropped')
    assert.equal(!!slice(back, id).landed?.undone, there)
    assertTarget(back, disk, others)
  }
})

test('setup that a crash kept from running after files came in runs when the run goes on', async () => {
  const run = newOne()
  const plan = planOf({ a: [] })
  let w = start(run, {
    plan,
    moments: [
      { at: turnOf('a'), on: x => { x.disk.push('main', { 'package.json': '{ "name": "sample", "dependencies": {} }' }) } },
      { at: opOf('gather', 'a'), on: x => x.engine.stop('closed') },
    ],
  })
  assert.equal(await w.engine.done, 'paused')
  assert.ok(w.disk.copy('a').brought.has('package.json'))
  const before = w.calls.length
  resumeRun(run, w.driver.now())
  w = w.again()
  assert.equal(await w.engine.done, 'done')
  const ran = w.calls.slice(before).filter(c => c.what === 'run' && c.place === 'a').map(c => c.detail)
  assert.equal(ran[0], 'pnpm install')
})

test('while the plan is tried, only what has to pass is run a second time', async () => {
  const run = newOne({ askFirst: true })
  const plan = planOf({ a: [] })
  plan.checks.push({ id: 'builds', text: 'It builds', command: 'pnpm build', already: true })
  const w = start(run, { plan, command: () => run.plan ? { code: 1, output: 'no' } : null })
  await w.engine.done
  const tried = (command: string) => {
    const from = w.calls.findIndex(c => c.what === 'open' && c.place === 'plan' && w.calls.indexOf(c) > w.calls.findIndex(turnOf('plan')))
    const all = w.calls.slice(from)
    const next = all.findIndex(turnOf('plan'))
    return all.slice(0, next < 0 ? undefined : next).filter(c => c.what === 'run' && c.detail === command).length
  }
  assert.equal(tried('pnpm install'), 2)

  const other = newOne({ askFirst: true })
  const x = start(other, { plan, command: command => command === 'pnpm install' ? null : { code: 1, output: 'no' } })
  await x.engine.done
  const runs = (command: string) => x.calls.filter(c => c.what === 'run' && c.detail === command).length
  assert.equal(runs(testOf('a')), 1)
  assert.ok(runs('pnpm typecheck') >= 2 && runs('pnpm typecheck') % 2 === 0)
  assert.ok(runs('pnpm build') >= 2 && runs('pnpm build') % 2 === 0)
})

test('approving during the trial lets it end, and a check nobody builds any more is tried on what landed', async () => {
  const run = newOne({ askFirst: true, atOnce: 1 })
  const plan = planOf({ a: [], b: [] })
  // Both are to make it true, and b is left out.
  plan.slices[1]!.checks.push(plan.checks[0]!.id)
  let tries = 0
  const w = start(run, {
    plan, moments: [{ at: c => c.what === 'run' && c.place === 'plan' && c.detail === 'pnpm typecheck', on: x => { assert.ok(x.act({ kind: 'approve' })) } }],
    // Unsteady: it fails the first time it is tried on what landed.
    command: (command, files) => command === testOf('a') && files['src/a.ts'] && !files['src/b.ts'] && run.slices[1]!.state === 'dropped' && !tries++ ? { code: 1, output: 'flaky' } : null,
  })
  const ended = w.engine.done
  while (run.slices[0]?.state !== 'merged') await new Promise(r => setImmediate(r))
  assert.equal(count(w, 'turn', 'plan'), 1)
  assert.ok(run.project.every(p => p.state === 'works'))
  assert.ok(w.act({ kind: 'drop', slices: ['b'] }))
  assert.equal(await ended, 'done')
  assert.equal(tries, 2)
  assert.equal(run.checks[0]!.state, 'passed')
  assert.equal(run.checks[0]!.run?.second, true)
})

/* ---------- agents on hold ---------- */

test('a limit holds one agent for a while, and the run goes on by itself after it', async () => {
  const run = newOne()
  let first = 0
  const w = start(run, { plan: planOf({ a: [] }), turn: job => job.who.endsWith(':review') && !first++ ? { status: 'error', error: 'You have hit your usage limit.' } : null })
  assert.equal(await w.engine.done, 'done')
  const held = run.events.find(e => e.kind === 'held')!
  const review = run.events.find(e => e.kind === 'reviewed')!
  assert.ok(review.at - held.at >= LIMITS.holds[0] * MINUTE)
  assert.deepEqual(run.holds, [])
})

test('an agent that has to sign in does not stop the other one; then the run waits for the person', async () => {
  const run = newOne()
  let signedIn = false
  let w = start(run, { plan: planOf({ a: [], b: [] }), turn: job => job.who.endsWith(':review') && !signedIn ? { status: 'error', error: 'Not logged in. Please run /login' } : null })
  assert.equal(await w.engine.done, 'waiting')
  assert.deepEqual([run.rest?.reason, run.rest?.agent], ['signin', 'codex'])
  assert.deepEqual(states(run), { a: 'reviewing', b: 'reviewing' }, 'both were built')
  signedIn = true
  assert.ok(resumeRun(run, w.driver.now()))
  w = w.again()
  assert.equal(await w.engine.done, 'done')
})

test('“now” ends a hold at once', async () => {
  const run = newOne()
  let first = 0
  const w = start(run, { plan: planOf({ a: [] }), turn: job => job.who === 'a' && !first++ ? { status: 'error', error: 'usage limit reached' } : null })
  const at = w.driver.now
  const held = new Promise<void>(resolve => { const look = () => run.holds.length ? resolve() : setImmediate(look); look() })
  await held
  const from = at()
  assert.ok(w.act({ kind: 'now' }))
  assert.equal(await w.engine.done, 'done')
  assert.ok(run.updatedAt - from < 4 * MINUTE)
})

/* ---------- pause and stop ---------- */

const MOMENTS: [string, (c: SimulatedCall) => boolean][] = [
  ['start', opOf('begin')], ['plan', turnOf('plan')], ['try', c => c.what === 'run' && c.place === 'plan'], ['open', opOf('open', 'a')],
  ['setup', c => c.what === 'run' && c.place === 'a'], ['build', turnOf('a')], ['check', opOf('gather', 'a')], ['review', turnOf('a:review')],
  ['seal', opOf('seal')], ['landing', opOf('land')], ['close', opOf('close', 'a')], ['last', turnOf('last')], ['checkpoint', opOf('checkpoint')],
]

test('pause and stop at every kind of step, together or alone, and the run goes on after them', async () => {
  const ways: [string, (e: Engine) => void, string][] = [
    ['pause', e => e.pause(), 'person'], ['stop', e => e.stop(), 'stopped'], ['close', e => e.stop('closed'), 'closed'],
    ['pause then stop', e => { e.pause(); e.stop() }, 'stopped'],
  ]
  for (const [name, at] of MOMENTS) {
    for (const [way, cut, why] of ways) {
      const run = newOne()
      const disk = new SimulatedDisk(run.id)
      const all = { disk, plan: planOf({ a: [], b: ['a'] }), after: watch(() => run, () => disk) }
      let w = start(run, { ...all, moments: [{ at, on: x => cut(x.engine) }] })
      const label = `${way} at ${name}`
      assert.equal(await w.engine.done, 'paused', label)
      assert.deepEqual([run.status, run.rest?.reason], ['paused', why], label)
      assert.ok(!run.now && run.slices.every(s => !s.now), label)
      assert.equal(w.calls.at(-1)!.what, 'checkpoint', label)
      if (name === 'landing') assert.ok(slice(run, 'a').landed, `${label}: a landing is always written down`)
      if (way === 'pause' && name === 'build') assert.equal(slice(run, 'a').state, 'checking', 'the turn was finished and counts')
      if (way === 'stop' && name === 'build') assert.deepEqual([slice(run, 'a').state, slice(run, 'a').cut], ['building', true])
      const n = w.calls.length
      await new Promise(r => setImmediate(r))
      assert.equal(w.calls.length, n, `${label}: nothing goes on afterwards`)
      assert.ok(resumeRun(run, w.driver.now()), label)
      w = start(run, all)
      assert.equal(await w.engine.done, 'done', label)
      assertTarget(run, disk)
    }
  }
})

test('a stop waits only a few seconds for a step that does not come back, and nothing it brings counts then', async () => {
  const run = newOne()
  let release = () => {}
  const w = start(run, {
    plan: planOf({ a: [] }),
    wrap: d => ({ ...d, turn: (job, signal) => job.who === 'a' ? new Promise(r => { release = () => r({ status: 'done', text: 'late' }) }) : d.turn(job, signal) }),
    moments: [],
  })
  while (!slice1(run)) await new Promise(r => setImmediate(r))
  const from = w.driver.now()
  w.engine.stop()
  assert.equal(await w.engine.done, 'paused')
  assert.ok(w.driver.now() - from <= 6000)
  const before = JSON.stringify(run)
  release()
  await new Promise(r => setImmediate(r))
  assert.equal(JSON.stringify(run), before)
})
const slice1 = (run: SliceRun) => run.slices[0]?.now?.doing === 'build'

/** Landing takes this long to answer, after it has happened. */
const slowLanding = (ms: number) => (d: Driver): Driver => ({
  ...d,
  op: (async (name, args, signal) => {
    const result = await d.op(name, args, signal)
    if (name === 'land') await d.sleep(ms, new AbortController().signal)
    return result
  }) as Driver['op'],
})

test('a landing that comes back late after a stop is still written down, and one that comes too late is noticed on resume', async () => {
  for (const [ms, there] of [[12_000, true], [120_000, false]] as const) {
    const run = newOne()
    const disk = new SimulatedDisk(run.id)
    const plan = planOf({ a: [] })
    let w = start(run, { disk, plan, wrap: slowLanding(ms), moments: [{ at: opOf('land'), on: x => x.engine.stop() }] })
    assert.equal(await w.engine.done, 'paused')
    assert.equal(!!slice(run, 'a').landed, there)
    assert.equal(!!slice(run, 'a').landing, !there)
    assert.equal(chain(run, disk).length, 1)
    const before = JSON.stringify(run)
    await w.driver.sleep(200_000, new AbortController().signal)
    assert.equal(JSON.stringify(run), before, 'nothing is written after the end')
    assert.ok(resumeRun(run, w.driver.now()))
    w = start(run, { disk, plan })
    assert.equal(await w.engine.done, 'done')
    assertTarget(run, disk)
  }
})

test('whatever the person does while a slice lands, the landing counts and is written down once', async () => {
  const actions: RunAction[] = [{ kind: 'drop', slices: ['a'] }, { kind: 'say', id: 'n1', text: 'Is it blue?', slice: 'a' }, { kind: 'say', id: 'n2', text: 'Is it blue?' }, { kind: 'now' }]
  for (const what of ['checkpoint', 'land'] as const) {
    for (const action of actions) {
      const run = newOne()
      const w = start(run, {
        plan: planOf({ a: [], b: ['a'] }), wrap: slowLanding(8000),
        moments: [{ at: c => c.what === what && !!run.slices[0]?.landing, on: x => { x.act(action); x.engine.poke() } }],
      })
      assert.equal(await w.engine.done, 'done', `${action.kind} at ${what}`)
      // Left out in that moment: it lands, and is taken out again.
      const out = action.kind === 'drop'
      assert.deepEqual(states(run), { a: out ? 'dropped' : 'merged', b: 'merged' })
      assert.equal(!!slice(run, 'a').landed?.undone, out)
      assert.equal(run.events.filter(e => e.kind === 'landed').length, 2)
      assert.equal(count(w, 'land'), out ? 3 : 2)
      assertTarget(run, w.disk)
    }
  }
})

/** The builder of `a` never answers, whatever its signal says. */
const deaf = (d: Driver): Driver => ({ ...d, turn: (job, signal) => job.who === 'a' ? new Promise(() => {}) : d.turn(job, signal) })
const atBuild = async (run: SliceRun) => { while (!slice1(run)) await new Promise(r => setImmediate(r)) }

test('a turn that never comes back after its signal does not hold up the run', async () => {
  const run = newOne()
  const w = start(run, { plan: planOf({ a: [], b: ['a'] }), wrap: deaf })
  await atBuild(run)
  assert.ok(w.act({ kind: 'drop', slices: ['a'] }))
  w.engine.poke()
  assert.equal(await w.engine.done, 'done')
  assert.deepEqual(states(run), { a: 'dropped', b: 'merged' })
  assert.equal(w.disk.copies.size, 0, 'its copy went too')
  assert.equal(w.logs.length, 1)

  // A pause after that is not held up either.
  const other = newOne()
  const x = start(other, { plan: planOf({ a: [] }), wrap: deaf })
  await atBuild(other)
  x.act({ kind: 'drop', slices: ['a'] })
  x.engine.pause()
  assert.equal(await x.engine.done, 'paused')
})

test('a command that never comes back after its signal does not hold up a pause', async () => {
  const run = newOne()
  const w = start(run, {
    plan: planOf({ a: [] }), wrap: d => ({ ...d, op: ((name, args, signal) => name === 'run' ? new Promise(() => {}) : d.op(name, args, signal)) as Driver['op'] }),
  })
  while (run.now?.doing !== 'setup') await new Promise(r => setImmediate(r))
  w.engine.pause()
  assert.equal(await w.engine.done, 'paused')
  assert.equal(run.rest?.reason, 'person')
})

test('a stop while a pause waits for a turn cuts the turn off', async () => {
  const run = newOne()
  const w = start(run, { plan: planOf({ a: [], b: [] }), wrap: deaf })
  while (!run.slices.length || run.slices.some(x => x.now?.doing !== 'build')) await new Promise(r => setImmediate(r))
  w.engine.pause()
  await w.driver.sleep(300_000, new AbortController().signal)
  assert.equal(run.status, 'running', 'the pause lets the agent finish')
  assert.equal(run.resting, 'person')
  const from = w.driver.now()
  // Mango closes: the person's word stands.
  w.engine.stop('closed')
  assert.equal(await w.engine.done, 'paused')
  assert.equal(run.rest?.reason, 'person')
  assert.ok(w.driver.now() - from <= 6000)
  assert.equal(slice(run, 'a').cut, true)
  assert.equal(slice(run, 'b').state, 'checking', 'the other turn ended during the pause, and counts')
})

/* ---------- trouble ---------- */

const refuse = (what: SimulatedCall['what'], times: number, place?: string): NonNullable<Simulation['before']> => {
  let n = 0
  return c => { if (c.what === what && (place === undefined || c.place === place) && n++ < times) throw new Error('The disk is full.') }
}

test('an operation that is refused sets its slice aside with the sentence, and the others go on', async () => {
  for (const what of ['open', 'gather', 'seal', 'land', 'restore'] as const) {
    const run = newOne()
    let w = start(run, { plan: planOf({ a: [], b: [] }), before: refuse(what, 1, what === 'land' ? undefined : 'a') })
    assert.equal(await w.engine.done, 'waiting', what)
    const aside = run.slices.filter(s => s.state === 'aside')
    assert.deepEqual(aside.map(s => [s.aside?.reason, s.aside?.detail]), [['folder', 'The disk is full.']], what)
    assert.ok(w.act({ kind: 'again', slice: aside[0]!.id }))
    w = w.again({ before: undefined })
    assert.equal(await w.engine.done, 'done', what)
    assertTarget(run, w.disk)
  }
  const run = newOne()
  const w = start(run, { before: refuse('begin', 1) })
  assert.equal(await w.engine.done, 'waiting')
  assert.deepEqual([run.rest?.reason, run.rest?.detail], ['folder', 'The disk is full.'])
})

test('a copy that cannot be removed does not hold the run up', async () => {
  const run = newOne()
  const w = start(run, { plan: planOf({ a: [] }), before: refuse('close', 99) })
  assert.ok(['done', 'waiting'].includes(await w.engine.done))
  assert.ok(w.calls.length < 200)
})

test('copies a crash left behind are removed when the run goes on', async () => {
  const run = newOne()
  let w = start(run, { plan: planOf({ a: [] }), moments: [{ at: turnOf('a'), on: x => x.engine.stop('closed') }] })
  await w.engine.done
  w.disk.open('left-over', 'main')
  resumeRun(run, w.driver.now())
  w = w.again()
  assert.equal(await w.engine.done, 'done')
  assert.equal(w.disk.copies.size, 0)
})

test('a bug in a step neither rejects nor spins', async () => {
  const run = newOne()
  const w = start(run, { plan: planOf({ a: [] }), wrap: d => ({ ...d, op: ((name, args, signal) => name === 'gather' ? Promise.resolve(null) : d.op(name, args, signal)) as Driver['op'] }) })
  const end = await w.engine.done
  assert.ok(end === 'waiting' || end === 'paused')
  assert.ok(w.calls.length < 100)
})

test('a checkpoint that takes several tries holds the landing back and fails nothing', async () => {
  const run = newOne()
  const w: World = start(run, {
    plan: planOf({ a: [], b: [] }),
    checkpoint: async () => { for (let i = 0; i < 4; i++) await w.driver.sleep(20_000, new AbortController().signal) },
  })
  assert.equal(await w.engine.done, 'done')
  assertTarget(run, w.disk)
})

test('Lost at any call ends everything at once and writes nothing more', async () => {
  const plan = planOf({ a: [], b: ['a'] })
  const whole = start(newOne(), { plan })
  await whole.engine.done
  for (let k = 0; k < whole.calls.length; k++) {
    const run = newOne()
    let n = 0
    let saves = 0
    let at = -1
    let record = ''
    const w = start(run, {
      plan, save: () => { saves++ },
      before: () => { if (n++ === k) { at = saves; record = JSON.stringify(run); throw new Lost() } },
    })
    assert.equal(await w.engine.done, 'lost', `call ${k}`)
    const calls = w.calls.length
    for (let i = 0; i < 3; i++) await new Promise(r => setImmediate(r))
    assert.ok(w.calls.length <= calls + 1, 'nothing new starts')
    assert.ok(at >= 0 && record)
    assert.equal(saves, at, `call ${k}: nothing is saved after it`)
    assert.equal(JSON.stringify(run), record, `call ${k}: nothing is written after it`)
  }
})

/* ---------- long random runs ---------- */

function numbers(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const never = new Promise<never>(() => {})

/** One run from the goal to its end, with everything that can go wrong on the way, and crashes at random calls. */
async function randomRun(seed: number): Promise<{ crashes: number; calls: number; events: Set<string> }> {
  const random = numbers(seed * 7919 + 1)
  const chance = (p: number) => random() < p
  const pick = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!

  const ids = ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, 2 + Math.floor(random() * 5))
  const plan = planOf(Object.fromEntries(ids.map((id, i) => [id, ids.slice(0, i).filter(() => chance(0.25))])))
  if (chance(0.3)) plan.slices[0]!.checks.push(`${ids[1]}-ok`)
  if (chance(0.3)) plan.checks.push({ id: 'builds', text: 'It builds', command: 'pnpm build', already: true })
  if (chance(0.3)) {
    plan.checks.push({ id: 'looks', text: 'It looks right', command: null })
    plan.slices.at(-1)!.checks.push('looks')
  }

  let run = newOne({ atOnce: 1 + Math.floor(random() * 4), askFirst: chance(0.3), newBranch: chance(0.2) ? 'feat/x' : null })
  let disk = new SimulatedDisk(run.id)
  const others = new Set<string>()
  const events = new Set<string>()
  let clock = T0
  let total = 0
  let crashes = 0
  let note = 0
  /** What the person does while nothing drives the run, by a clock that may be ahead of the driver's. */
  const meanwhile = () => {
    for (const s of run.slices) {
      if (!chance(0.15)) continue
      const id = `n${++note}`
      const action: RunAction = chance(0.6) ? { kind: 'say', id, text: `Words ${id}`, slice: s.id } : { kind: 'drop', slices: [s.id] }
      if (act(run, action, clock + (chance(0.3) ? 60 * MINUTE : 0))) events.add(`${action.kind} meanwhile`)
    }
  }
  const wanted = Math.floor(random() * 5)
  /** After so many calls everything goes well, so that the run has to end. */
  const calm = () => total > 250

  /** Now and then one that its builder never gets right: only the person ends it. */
  const stubborn = chance(0.2) ? { slice: pick(ids), flaw: pick(['checks', 'review'] as const) } : null
  const flaws = (s: Slice) => s.id === stubborn?.slice && !calm() ? [stubborn.flaw] : calm() || chance(0.6) ? [] : [pick(['checks', 'project', 'review', 'shared', 'question', 'empty'] as const)]
  const turn: Simulation['turn'] = () => calm() || chance(0.9) ? null : pick([
    { status: 'error', error: 'It crashed.' }, { status: 'error', error: 'usage limit reached' }, { status: 'stopped' }, { text: 'No block.' },
    { status: 'error', error: 'ECONNRESET', notStarted: true },
  ] as const)

  for (let round = 0; round < 200; round++) {
    // What a crash would find: the last checkpoint, or anything saved since.
    let kept = [JSON.stringify(run)]
    let dead = false
    let crash = (): void => {}
    const crashed = new Promise<'crashed'>(resolve => { crash = () => resolve('crashed') })
    const crashAt = crashes < wanted ? total + 1 + Math.floor(random() * 60) : Infinity
    let left: { disk: SimulatedDisk; record: string } | null = null
    const die = () => {
      dead = true
      left = { disk: disk.copyOf(), record: pick(kept) }
      crashes++
      crash()
      return never
    }
    let engine: Engine
    const driving = run
    const driver = simulatedDriver(run, {
      pace: 0, seed: seed + round, now: () => clock, disk, plan, flaws, turn,
      save: () => { if (!dead) kept.push(JSON.stringify(driving)) },
      checkpoint: async () => { if (!dead) kept = [JSON.stringify(driving)] },
      before: call => {
        if (dead) return never
        if (call.what === 'run' && call.detail !== driving.setup && sliceOf(driving, call.place)) {
          const stale = disk.copies.get(call.place!)?.brought.has('package.json')
          guard(() => assert.ok(!stale, 'setup runs again before the commands do, also after a crash'))
        }
        if (++total === crashAt && chance(0.5)) return die()
        if (calm() || !driving.target) return
        if (chance(0.01)) others.add(disk.push(driving.target.branch, chance(0.3) ? { 'src/app.ts': `parts:\nmore ${total}` } : chance(0.5) ? { 'package.json': `{ "version": "${total}" }` } : { [`other-${total}.txt`]: 'x' }))
        if (chance(0.02)) steer()
        if (chance(0.004)) chance(0.5) ? engine.pause() : engine.stop()
        if (call.what !== 'checkpoint' && call.what !== 'turn' && call.what !== 'steer' && chance(0.01)) throw new Error('The disk refused.')
      },
      after: call => {
        if (dead) return never
        if (call.what === 'land' && disk.branches.get(driving.target!.branch) === call.detail) guard(() => assertProven(driving, disk, call.detail!))
        if (total >= crashAt) return die()
      },
    })
    const steer = () => {
      const s = pick(driving.slices.length ? driving.slices : [undefined])
      const id = `n${++note}`
      const action = pick<RunAction>([
        { kind: 'say', id, text: `Words ${id}`, slice: s?.id }, { kind: 'say', id, text: note < 6 ? `Add ${id}` : `What about ${id}?` }, { kind: 'now' }, { kind: 'mend', title: 'Put it right' },
        ...(s ? [{ kind: 'drop', slices: [s.id] }, { kind: 'undo', slice: s.id }, { kind: 'keep', slice: s.id }, { kind: 'edit', edit: { what: 'slice', id: s.id, title: `New ${id}` } }] as RunAction[] : []),
      ])
      if (act(driving, action, driver.now())) events.add(action.kind)
      engine.poke()
    }
    engine = drive(run, driver)
    const end: DriveEnd | 'crashed' = await Promise.race([engine.done, crashed])
    clock = driver.now() + 1000
    assertNoBreach()
    assert.ok(total < 6000, 'it ends')

    if (end === 'crashed') {
      const { record, disk: there } = left!
      const back = restoreRun(JSON.parse(record))
      assert.ok(back)
      run = back
      disk = there
      pauseRun(run, 'closed', clock)
      if (total < 250) meanwhile()
      resumeRun(run, clock)
      if (run.status === 'running') continue
    } else assertTarget(run, disk, others)

    assert.notEqual(end, 'lost')
    if (run.status === 'done') {
      assertTarget(run, disk, others)
      assert.ok(run.slices.every(isSettled))
      assert.ok(run.checks.every(c => ['passed', 'accepted', 'left-out'].includes(c.state)))
      for (const e of run.events) events.add(e.kind)
      return { crashes, calls: total, events }
    }
    if (run.status === 'paused') {
      if (!calm()) meanwhile()
      assert.ok(resumeRun(run, clock))
      continue
    }
    goOn(run, clock, chance, () => `n${++note}`)
  }
  assert.fail(`the run does not end: ${run.status} ${run.rest?.reason} ${JSON.stringify(states(run))}`)
}

/** What a person does with a run that waits for them. */
function goOn(run: SliceRun, now: number, chance: (p: number) => boolean, id: () => string): void {
  const did = (a: RunAction) => act(run, a, now)
  const reason = run.rest?.reason
  if (reason === 'plan') assert.ok(did({ kind: 'approve' }))
  else if (reason === 'look') {
    for (const c of run.checks) {
      if (c.state !== 'open' && c.state !== 'failed') continue
      assert.ok(did({ kind: 'look', check: c.id, ok: true }), `${c.id} can be looked at`)
    }
  } else if (reason === 'aside') {
    for (const s of run.slices.filter(x => x.state === 'aside')) {
      const why: AsideReason = s.aside!.reason
      if (why === 'question') did({ kind: 'say', id: id(), text: 'Yes.', slice: s.id })
      else if ((why === 'checks' || why === 'findings' || why === 'empty') && chance(0.8)) assert.ok(did({ kind: 'accept', slice: s.id }))
      else if (chance(0.2)) assert.ok(did({ kind: 'drop', slices: [s.id] }))
      else assert.ok(did({ kind: 'again', slice: s.id }))
    }
  } else assert.ok(resumeRun(run, now), `it can be resumed from ${reason}`)
}

test('long random runs with crashes: every slice lands once, nothing unproven lands, and every run ends', async () => {
  const seeds = Number(process.env.SEEDS ?? 150)
  const only = process.env.SEED ? Number(process.env.SEED) : null
  const seen = new Set<string>()
  let crashes = 0
  const from = Number(process.env.FROM ?? 1)
  for (let seed = only ?? from; seed <= (only ?? from + seeds - 1); seed++) {
    try {
      const r = await randomRun(seed)
      crashes += r.crashes
      for (const e of r.events) seen.add(e)
    } catch (e) {
      throw new Error(`SEED=${seed}: ${e instanceof Error ? e.stack : String(e)}`)
    }
  }
  if (only !== null) return
  assert.ok(crashes > seeds / 2)
  for (const kind of ['landed', 'conflict', 'failed', 'aside', 'accepted', 'dropped', 'undone', 'held', 'resumed', 'last', 'say meanwhile', 'drop meanwhile']) assert.ok(seen.has(kind), `${kind} never happened`)
})

test('the review rules are read for every turn that needs them, as they are then', async () => {
  const run = newOne()
  let rules = 'No blue.'
  const w = start(run, {
    plan: planOf({ a: [], b: ['a'] }), rules: () => rules,
    moments: [{ at: turnOf('a:review'), on: () => { rules = 'No green.' } }],
  })
  assert.equal(await w.engine.done, 'done')
  const said = (who: string) => /rules for every review\n> (.*)/.exec(w.calls.find(turnOf(who))!.detail!)?.[1]
  assert.deepEqual(['plan', 'a', 'a:review', 'b', 'b:review', 'last'].map(said), [undefined, 'No blue.', 'No blue.', 'No green.', 'No green.', 'No green.'])
  assert.equal(count(w, 'rules'), 5)
})

test('rules that cannot be read, or never come, hold nothing up', async () => {
  for (const trouble of ['refused', 'silent'] as const) {
    const run = newOne()
    const w = start(run, {
      plan: planOf({ a: [], b: ['a'] }), rules: () => 'No blue.',
      before: c => { if (c.what === 'rules') return trouble === 'refused' ? Promise.reject(new Error('No permission.')) : new Promise(() => {}) },
    })
    assert.equal(await w.engine.done, 'done')
    assert.ok(run.slices.every(s => s.state === 'merged' && s.tries.agent === 0))
    assert.equal(w.logs.filter(l => (trouble === 'refused' ? /could not be read: No permission/ : /took too long/).test(l)).length, 5)
    assert.ok(w.calls.filter(c => c.what === 'turn').every(c => !c.detail!.includes('No blue.')))
  }
})

test('words that come while the rules are read are in the prompt, and in no other one', async () => {
  const run = newOne()
  const w = start(run, { plan: planOf({ a: [] }), moments: [{ at: opOf('rules'), on: x => { assert.ok(x.act({ kind: 'say', id: 'n1', text: 'Make it blue.', slice: 'a' })) } }] })
  assert.equal(await w.engine.done, 'done')
  assert.deepEqual([count(w, 'steer'), count(w, 'turn', 'a')], [0, 1])
  assert.match(w.calls.find(turnOf('a'))!.detail!, /> Make it blue\./)
  assert.ok(run.notes[0]!.taken)
})

test('the simulated planner writes for the person, and the last look suggests a rule', async () => {
  const run = newOne()
  let w = start(run, { flaws: undefined })
  await w.engine.done
  if (run.rest?.reason === 'aside') { for (const s of run.slices) if (s.state === 'aside') w.act({ kind: 'again', slice: s.id }); w = w.again(); await w.engine.done }
  for (const s of run.slices) assert.ok(s.title.length <= 50 && s.brings && s.brings.split(' ').length <= 12, s.title)
  for (const c of run.checks) assert.ok(c.text.split(' ').length <= 12, c.text)
  assert.equal(run.hints?.length, 1)
  assert.equal(run.hints![0]!.answer, undefined)
})
