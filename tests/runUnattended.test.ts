/** "Decide for me" (`utils/runUnattended.ts`): what an unattended run does where any other run would pause or ask. */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import {
  applyPlan, applyTasks, newOrchestration, newPersona, normalizeOrchestration, parseTasks, resume, startRun, workersOf,
} from '../app/utils/orchestration.ts'
import { createControl, drive, watchSilence, type EngineDeps, type TurnResult } from '../app/utils/orchestrationEngine.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { managed, preparePolicy } from '../app/utils/executionPolicy.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'
import { isLimitError, LIMIT_WAITS, LONG_WAITS, MAX_REPAIRS, reopens, unblock } from '../app/utils/runUnattended.ts'

const model = { agent: 'codex' as const, model: 'default' }
const block = (tag: string, value: unknown) => '```mango-' + tag + '\n' + JSON.stringify(value) + '\n```'
const reload = (o: Orchestration) => normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
const task = (key: string, dependsOn: string[] = []) => ({ key, title: key, brief: 'Do ' + key, writes: [key], dependsOn })

function run(workers = 0, reviewers = 0, settings: Partial<Orchestration['settings']> = {}) {
  const o = newOrchestration('/app', { ...model, mode: 'auto' })
  o.goal = 'Improve sign-in'
  if (workers) assert.ok(setWorkerGroups(o, [{ ...model, count: workers, id: 'group' }]))
  for (let i = 0; i < reviewers; i++) o.personas.push({ ...newPersona('reviewer', model), id: 'r' + i, name: 'R' + i, focus: 'x' })
  Object.assign(o.settings, { unattended: true, commit: false }, settings)
  return o
}
/** One phase, already planned; `tasks` split it. */
function onePhase(o: Orchestration, tasks?: ReturnType<typeof task>[], checks?: string[]) {
  startRun(o)
  applyPlan(o, { phases: [{ title: 'Phase', goal: 'Goal', ...(checks ? { checks } : {}) }] })
  if (tasks) applyTasks(o, 0, parseTasks(block('tasks', { tasks }), o)!)
  return o
}

type Turn = NonNullable<Parameters<EngineDeps['runTurn']>[2]>
/** Drives with a scripted team; also proves nobody ever sees the run paused or a decision pending before the end. */
async function go(o: Orchestration, script: (id: string, prompt: string, opts?: Turn) => TurnResult | null = () => null, more: Partial<EngineDeps> = {}, maxWaits = 40) {
  const control = createControl()
  const waits: number[] = []
  const jobs: string[] = []
  const seen: string[] = []
  const end = await drive(o, {
    control,
    save() { seen.push(o.decisions?.some(d => d.status === 'pending') ? 'pending' : o.status) },
    // A run that cannot go on waits without end: the person stops this one.
    async sleep(ms) { waits.push(ms); if (waits.length >= maxWaits) control.stop() },
    async runTurn(id, prompt, opts) {
      jobs.push(mockJobOf(prompt) ?? (opts?.task ? 'work' : '?'))
      return script(id, prompt, opts) ?? { status: 'done', text: mockTeamReply(prompt) ?? 'ok' }
    },
    ...more,
  })
  return { end, waits, jobs, seen }
}
const failed = (error: string): TurnResult => ({ status: 'error', text: '', error })
const quiet = (r: { seen: string[] }) => assert.deepEqual(r.seen.filter(s => s !== 'running' && s !== 'done'), [])

test('a plan is approved and a sign-off given without the person; each is marked as Mango\'s', async () => {
  const o = run(1, 0, { planFirst: true, signOff: true })
  startRun(o)
  const r = await go(o)
  assert.equal(r.end.kind, 'done', o.note)
  quiet(r)
  assert.ok(o.decisions!.some(d => d.kind === 'plan'))
  assert.ok(o.decisions!.some(d => d.kind === 'closure'))
  assert.ok(o.decisions!.every(d => d.auto && d.status === 'answered'))
  assert.ok(o.phases.every(p => p.closure && !p.closure.exception))
  assert.ok(reload(o).decisions!.every(d => d.auto))
  const kinds = reload(o).events.map(e => e.kind)
  assert.ok(kinds.includes('repaired') && !kinds.includes('paused') && !kinds.includes('resumed'), kinds.join())
})

test('the same run without the setting waits for the person as before', async () => {
  const o = run(1, 0, { planFirst: true, unattended: undefined })
  startRun(o)
  const { end } = await go(o)
  assert.deepEqual([end.kind, o.status, o.waiting, o.decisions!.at(-1)!.status], ['paused', 'paused', true, 'pending'])
  assert.equal(o.unattended, undefined)
})

test('a worker\'s question goes back to the worker while the others work on; one that only asks stays bounded', async () => {
  const o = onePhase(run(2), [task('a'), task('b')])
  let asked = 0
  const r = await go(o, (_, prompt, opts) => {
    if (opts?.task?.key !== 'a') return null
    if (!asked++) return { status: 'done', text: block('question', { question: 'Which colour?' }) }
    assert.match(prompt, /Decide yourself/)
    return null
  })
  assert.equal(r.end.kind, 'done', o.note)
  quiet(r)
  assert.equal(asked, 2)

  const stubborn = onePhase(run(1), [task('a')])
  const s = await go(stubborn, (_, __, opts) => opts?.task ? { status: 'done', text: block('question', { question: 'Which colour?' }) } : null)
  assert.equal(s.end.kind, 'done', stubborn.note)
  quiet(s)
  // Asked five times to decide itself, then the lead has the task.
  assert.equal(s.jobs.filter(j => j === 'work').length, 6)
  assert.match(stubborn.phases[0]!.tasks![0]!.report!, /without an answer/)
})

test('a failed prerequisite goes to the lead', async () => {
  const o = onePhase(run(2), [task('a'), task('b', ['a'])])
  const r = await go(o, (_, __, opts) => opts?.task?.key === 'a' && !opts.task.handoff ? failed('crashed') : null)
  assert.equal(r.end.kind, 'done', o.note)
  quiet(r)
})

test('a failing turn is sent again, then in a new conversation, then at most an hour apart without end; the run never pauses', async () => {
  let o = onePhase(run())
  let fails = 2
  const talks: (number | undefined)[] = []
  const lead = o.personas[0]!.id
  const ok = await go(o, (_, prompt) => {
    if (mockJobOf(prompt) !== 'build') return null
    talks.push(o.talks?.[lead])
    return fails-- > 0 ? failed('exit code 1') : null
  })
  assert.equal(ok.end.kind, 'done', o.note)
  assert.deepEqual(ok.waits, [30_000])
  quiet(ok)

  o = onePhase(run())
  const never = (_: string, prompt: string) => mockJobOf(prompt) === 'build' ? failed('exit code 1') : null
  const r = await go(o, never, {}, 8)
  assert.deepEqual([r.end.kind, r.jobs.length], ['stopped', 9])
  assert.deepEqual(r.waits, [30_000, 120_000, ...LONG_WAITS, LONG_WAITS.at(-1)!, LONG_WAITS.at(-1)!])
  // Running all along: only the person's Stop shows it paused.
  assert.deepEqual([...new Set(r.seen.slice(0, -1))], ['running'])
  // A reload gives no quick tries again.
  const again = reload(o)
  resume(again)
  const more = await go(again, never, {}, 1)
  assert.deepEqual([more.jobs.length, more.waits], [1, [LONG_WAITS.at(-1)]])
})

test('a usage limit is waited out, also a worker\'s; the task stays the worker\'s', async () => {
  const o = onePhase(run(1), [task('a')])
  const worker = workersOf(o)[0]!.id
  let limited = 3
  const r = await go(o, (id, _, opts) => opts?.task && limited-- > 0 ? failed('You have hit your usage limit') : null)
  assert.equal(r.end.kind, 'done', o.note)
  assert.deepEqual(r.waits, LIMIT_WAITS.slice(0, 3))
  assert.equal(o.phases[0]!.tasks![0]!.persona, worker)
  assert.equal(o.phases[0]!.tasks![0]!.handoff, undefined)
  assert.equal(o.unattended!.retryAt, undefined)
  quiet(r)

  const forever = onePhase(run())
  const f = await go(forever, (_, prompt) => mockJobOf(prompt) === 'build' ? failed('429 Too Many Requests') : null, {}, LIMIT_WAITS.length + 6)
  assert.deepEqual([f.end.kind, f.waits.length], ['stopped', LIMIT_WAITS.length + 6])
  assert.ok(f.waits.every(w => w <= 60 * 60_000))
})

test('limits are told from other failures by what the CLIs really say', () => {
  for (const said of ["You've hit your 5-hour limit · resets 11:30pm (Europe/Moscow)", "You've hit your session limit · resets 5:40pm", "You've hit your limit · resets 3pm",
    'Codex usage limit reached. Wait for it to reset', 'API Error: 429 rate_limit_error', '529 Overloaded']) assert.ok(isLimitError(said), said)
  for (const said of ['exit code 1', 'Prompt is too long', 'The branch hit your hook. The limit of files is 5', undefined]) assert.ok(!isLimitError(said), said)
})

test('someone not signed in gets one quick try, then long waits that say why; signing in is enough to go on', async () => {
  const o = onePhase(run())
  let out = 5
  const why: (string | undefined)[] = []
  const r = await go(o, () => out-- > 0 ? failed('Not logged in. Please run /login') : null, { save() { if (o.unattended?.retryAt) why.push(reload(o).unattended!.waiting) } })
  assert.equal(r.end.kind, 'done', o.note)
  assert.deepEqual(r.waits, [30_000, ...LONG_WAITS])
  assert.ok(why.length && why.every(w => w === 'Not logged in. Please run /login'), why.join())
  assert.deepEqual([o.unattended!.retryAt, o.unattended!.waiting], [undefined, undefined])
})

test('Pause and Stop end a wait at once, and nothing is repaired after them', async () => {
  for (const how of ['pause', 'stop'] as const) {
    const o = onePhase(run())
    const control = createControl()
    let turns = 0
    const { end } = await go(o, (_, prompt) => { turns++; return mockJobOf(prompt) === 'build' ? failed('usage limit reached') : null }, {
      control,
      sleep: undefined,
      save() { if (o.unattended?.retryAt) control[how]() },
    })
    assert.equal(end.kind, how === 'pause' ? 'paused' : 'stopped')
    assert.equal(turns, 1)
    assert.equal(o.status, 'paused')
    assert.equal(o.unattended!.retryAt, undefined)
    assert.equal(o.unattended!.total, 1)
  }
})

test('a required test nobody proves goes back to the team twice, then closes with an exception that says so', async () => {
  const o = onePhase(run(0, 0, { requireTests: true }), undefined, ['pnpm test'])
  o.phases[0]!.criteria![0]!.method = 'test'
  const r = await go(o)
  assert.equal(r.end.kind, 'done', o.note)
  quiet(r)
  assert.equal(r.jobs.filter(j => j === 'build' || j === 'fix').length, 3)
  assert.match(o.phases[0]!.closure!.exception!, /Not proven: .*pnpm test/)
})

test('findings still open at the round limit get another round, and the run\'s own limit holds again after it', async () => {
  const o = onePhase(run(0, 1, { reviewRounds: 1 }))
  let reviews = 0
  const r = await go(o, (_, prompt) => mockJobOf(prompt) === 'review' && !reviews++
    ? { status: 'done', text: block('review', { verdict: 'changes', summary: 'Broken', findings: [{ severity: 'blocker', title: 'Crash', detail: 'On start' }], fixed: [] }) }
    : null)
  assert.equal(r.end.kind, 'done', o.note)
  quiet(r)
  assert.ok(r.jobs.includes('fix'))
  assert.equal(reviews, 2)
  assert.equal(o.settings.reviewRounds, 1)
  assert.equal(o.unattended?.rounds, undefined)
  assert.ok(o.phases[0]!.rounds.flatMap(x => x.reviews.flatMap(v => v.findings)).every(f => f.status !== 'open'))
  assert.equal(o.phases[0]!.closure?.exception, undefined)
})

test('a reviewer that keeps failing counts as incomplete, never as an approval', async () => {
  const o = onePhase(run(0, 2))
  const r = await go(o, (id) => id === 'r1' ? failed('model not available') : null)
  assert.equal(r.end.kind, 'done', o.note)
  const reviews = o.phases[0]!.rounds.flatMap(x => x.reviews).filter(v => v.persona === 'r1')
  assert.ok(reviews.length && reviews.every(v => v.verdict !== 'approve' || v.incomplete), JSON.stringify(reviews))
})

test('a change that does not apply is tried once more, then the lead brings it in by hand', async () => {
  for (const times of [1, 9]) {
    const o = onePhase(run(2, 0, { workspace: 'isolated' }), [task('a'), task('b', ['a'])])
    const lead = o.personas[0]!.id
    let conflicts = times
    let byLead = ''
    const r = await go(o, (id, prompt, opts) => {
      if (opts?.task?.key === 'a' && id === lead) byLead = prompt
      return null
    }, { async integrate(_, t) { if (t.key === 'a' && !byLead && conflicts-- > 0) throw new Error('changed base') } })
    assert.equal(r.end.kind, 'done', o.note)
    quiet(r)
    if (times === 1) assert.equal(byLead, '')
    else assert.match(byLead, /could not be brought into the project/)
  }
})

test('a completion check that says "not done" without adding work sends the lead back for the missing phase', async () => {
  const o = onePhase(run())
  let checks = 0
  const r = await go(o, (_, prompt) => mockJobOf(prompt) === 'check' && !checks++
    ? { status: 'done', text: block('check', { complete: false, phases: [], reason: 'No tests' }) } : null)
  assert.equal(r.end.kind, 'done', o.note)
  assert.ok(r.jobs.includes('steer'), r.jobs.join())
  assert.ok(checks >= 2)
  quiet(r)
})

test('a managed run goes on without a phase it could not prove, says so, and never calls it verified', () => {
  const o = onePhase(run(0, 0, { requireTests: true }), undefined, ['pnpm test'])
  o.goal = 'Always create PRs.\nCommit and push all changes.\nCI must pass. Automatically merge the PRs'
  delete o.policy
  preparePolicy(o)
  assert.ok(managed(o))
  o.phases[0]!.summary = 'Built'
  o.phases[0]!.status = 'reviewing'
  o.status = 'paused'
  o.unattended = { total: 4, tries: { ['rework:' + o.phases[0]!.id]: 2 } }
  o.decisions = [{ id: 'd1', kind: 'closure', phase: o.phases[0]!.id, revision: o.phases[0]!.revision ?? 0, question: 'Close?', status: 'pending', at: 1 }]
  assert.equal(unblock(o, 2), 0)
  assert.equal(o.decisions[0]!.status, 'cancelled')
  assert.match(o.phases[0]!.waived!, /Not proven: .*pnpm test/)
  assert.equal(reload(o).phases[0]!.waived, o.phases[0]!.waived)
})

test('a spent budget means a long wait, never a pause; only the person\'s stop is one', () => {
  const base = () => { const o = onePhase(run()); o.status = 'paused'; o.noteCode = { code: 'turnError', detail: 'x' }; return o }
  assert.equal(unblock(base(), 2), 0)
  const spent = base(); spent.unattended = { tries: {}, total: MAX_REPAIRS }
  assert.equal(unblock(spent, 2), LONG_WAITS[0])
  assert.ok(spent.unattended.total < MAX_REPAIRS, 'the wait gives a few repairs back')
  for (const code of ['stopped', 'turnStopped'] as const) {
    const stopped = base(); stopped.noteCode = { code }
    assert.equal(unblock(stopped, 2), null)
  }
  const off = base(); delete off.settings.unattended
  assert.equal(unblock(off, 2), null)
})

test('a run Mango\'s closing interrupted goes on by itself, also days later, but not in a tight loop of crashes', () => {
  const o = onePhase(run())
  let at = reload(o)
  for (const again of [...Array(20).fill(true), false]) {
    assert.equal(at.noteCode?.code, 'closed')
    assert.equal(reopens(at, at.updatedAt + 1000), again)
    resume(at)
    at = reload(at)
  }
  // One that rested a while did not take Mango down.
  assert.equal(reopens(at, at.updatedAt + 3_600_000), true)
  const old = reload(o)
  assert.equal(reopens(old, old.updatedAt + 25 * 3_600_000), true)
  assert.equal(reopens(old, old.updatedAt + 8 * 24 * 3_600_000), false)
  const off = reload(o); delete off.settings.unattended
  assert.equal(reopens(off, off.updatedAt), false)
  const stopped = reload(o); stopped.noteCode = { code: 'stopped' }
  assert.equal(reopens(stopped, stopped.updatedAt), false)
})

test('a damaged count of tries never gives more of them', () => {
  const o = onePhase(run())
  o.unattended = { tries: { a: 1, b: 'x' as unknown as number }, total: 3 }
  assert.deepEqual(reload(o).unattended, { tries: { a: 1, b: 1000 }, total: 3 })
})

test('a silent turn is stopped once; life, a wait for the person and a running command hold it off', async () => {
  const watch = async (state: () => { at: number; busy?: boolean; paused?: boolean }) => {
    let stops = 0
    const w = watchSilence({ state, stop() { stops++ } }, { everyMs: 5, silentMs: 25, busyMs: 100_000 })
    await new Promise(r => setTimeout(r, 200))
    w.end()
    return stops
  }
  let n = 0
  assert.deepEqual(await Promise.all([
    watch(() => ({ at: 1 })), watch(() => ({ at: n++ })), watch(() => ({ at: 1, paused: true })), watch(() => ({ at: 1, busy: true })),
  ]), [1, 0, 0, 0])
})
