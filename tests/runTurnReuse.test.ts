/**
 * Turn-saving and revalidation regressions: how many plan, assign, check and wrap turns a run takes, and which of
 * them a valid plan or a sufficient completion check may save. Every saved turn must leave the same verification
 * behind: the same completion checks, every mandatory reviewer on every phase, delivery and the person's messages.
 *
 * The contracts these tests hold (the engine's side, `utils/orchestration.ts`):
 * - A plan may carry each phase's task graph (`tasks`, the Plan first format) with Plan first on or off. A phase whose
 *   graph is valid starts its tasks without an assignment turn. A phase without `tasks` (missing), or whose graph is
 *   invalid, gets one assignment turn; the other phases keep theirs. `tasks: []` is the lead building the phase alone.
 * - Before a phase's planned tasks are dispatched they are revalidated: a person's comment on its issue, a steer that
 *   changes the phase, or an earlier phase's integrated changes inside its file scope discard them and ask for a split.
 * - With Plan first on, implementation waits for approval of the exact plan revision; an edit needs a new approval.
 * - A positive `mango-check` may carry `summary`. A sufficient one becomes the final summary and saves the wrap turn;
 *   a missing, blank or token one ("Done.") does not. Delivery (push, managed audit) and waiting messages still come first.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import { MAX_CHECKS, addMessage, newOrchestration, newPersona, nextJob, normalizeOrchestration, resume, reviewersOf, startRun } from '../app/utils/orchestration.ts'
import { setWorkerGroups, validateWorkflow, WORKFLOWS } from '../app/utils/runWorkflow.ts'
import { answerDecision, editPlan } from '../app/utils/runDecisions.ts'
import { createControl, drive, type EngineDeps, type TurnResult } from '../app/utils/orchestrationEngine.ts'
import type { TrackerDeps } from '../app/utils/orchestrationTracker.ts'
import type { Workflow, WorkflowAction } from '../app/utils/orchestrationWorkflow.ts'
import { mockRepository } from '../app/utils/mockWorkflow.ts'
import { MOCK_SUMMARY, asksForTasks, mockJobOf, mockTeamReply, type MockJob } from '../app/utils/mockTeam.ts'
import { runOutcome } from '../app/utils/runFacts.ts'
import { applyPlan, applySteer, applyTaskReport, applyTasks, beginJob, parsePlan, parseTasks, submitReview } from '../app/utils/orchestration.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { reasonWords } from '../app/utils/runGraphCanvas.ts'
import { layoutRun } from '../app/utils/runGraphLayout.ts'

const CODEX = { agent: 'codex' as const, model: 'default' }
const block = (tag: string, v: unknown) => 'Looked at the project first.\n\n```' + tag + '\n' + JSON.stringify(v, null, 2) + '\n```\n'

const SUMMARY = 'Invoices are saved, listed and edited with validation. Run it with `pnpm dev`; `pnpm test` covers storage and the ' +
  'editor. Both phases were reviewed; the one open minor finding (a vague button label) is left as polish.'

const PHASES = [
  { title: 'Storage', goal: 'Save invoices and read them back after a reload.' },
  { title: 'Editor', goal: 'Edit an invoice, with a field error for invalid input.' },
]

/** A valid graph for phase `i`: two disjoint writers and a test task that depends on both. */
const graph = (i: number) => [
  { key: 'api', title: `API ${i + 1}`, brief: `Build the data side of phase ${i + 1}. Run pnpm test.`, writes: [`src/api${i}.ts`] },
  { key: 'ui', title: `View ${i + 1}`, brief: `Build the view of phase ${i + 1}. Run pnpm test.`, writes: [`src/ui${i}.ts`] },
  { key: 'tests', title: `Tests ${i + 1}`, brief: `Cover phase ${i + 1}. Run pnpm test.`, dependsOn: ['api', 'ui'], reads: [`src/api${i}.ts`], writes: [`tests/p${i}.test.ts`] },
]

/** The plan's reply; `tasks(i)` undefined leaves the phase's `tasks` out. */
const planReply = (tasks: (i: number) => unknown) =>
  block('mango-plan', { phases: PHASES.map((p, i) => tasks(i) === undefined ? p : { ...p, tasks: tasks(i) }) })
const checkReply = (summary?: string, complete = true, phases: Array<{ title: string; goal: string }> = []) =>
  block('mango-check', { complete, phases, ...(summary === undefined ? {} : { summary }) })

/** A lead, two worker slots and two reviewers, all mandatory, with format 2's worker groups. */
function team(opts: { workers?: number; reviewers?: number; settings?: Partial<Orchestration['settings']> } = {}): Orchestration {
  const o = newOrchestration('/p', { ...CODEX, mode: 'auto' }, 1000)
  o.goal = 'Build an invoicing web app'
  o.personas[0]!.id = 'lead'
  const workers = opts.workers ?? 2
  if (workers) assert.ok(setWorkerGroups(o, [{ ...CODEX, count: workers, id: 'group' }]))
  for (let i = 0; i < (opts.reviewers ?? 2); i++) o.personas.push({ ...newPersona('reviewer', CODEX), id: `r${i}`, name: `Reviewer ${i}`, focus: 'things' })
  Object.assign(o.settings, { reviewRounds: 2, commit: false, ...opts.settings })
  return o
}

/** A logged turn; `task` is a planned or assigned task's key (a delegated review fix has none). */
interface Turn { persona: string; job: MockJob; phase: number; prompt: string; task?: string }
type Script = (turn: Turn, o: Orchestration) => string | TurnResult | null

/** Every persona answers as the simulated team does unless `script` answers; each turn is logged with its phase. */
function scripted(o: Orchestration, script: Script = () => null) {
  const turns: Turn[] = []
  const runTurn: EngineDeps['runTurn'] = async (persona, prompt, opts) => {
    const job = mockJobOf(prompt)
    const phase = Number(/\b[Pp]hase (\d+) of \d+:/.exec(prompt)?.[1] ?? 0) - 1
    const turn: Turn = { persona, job, phase, prompt, ...(opts?.task?.key && !opts.task.fix ? { task: opts.task.key } : {}) }
    turns.push(turn)
    await new Promise(r => setTimeout(r, 0))
    const answer = script(turn, o)
    // Supply an observed per-phase diff, as workspaceSession does in the app.
    // Unknown diffs cannot establish disjointness and are tested separately.
    if (job === 'build' && phase >= 0 && !o.workflow?.readOnly) {
      const current = o.phases[phase]!
      const files = current.tasks?.flatMap(t => t.changes?.files ?? t.writes ?? []) ?? []
      current.changes = { base: 'a'.repeat(40), current: 'b'.repeat(40), patch: '', files: [...files, 'work/phase-' + phase] }
    }
    if (answer && typeof answer === 'object') return answer
    return { status: 'done', text: answer ?? mockTeamReply(prompt) ?? 'ok' }
  }
  const count = (job: MockJob) => turns.filter(t => t.job === job).length
  return { turns, runTurn, count, deps: (extra: Partial<EngineDeps> = {}): EngineDeps => ({ runTurn, save() {}, control: createControl(), ...extra }) }
}

/** A phase's tasks from the plan or an assignment, without the review fixes delegated later. */
const planned = (o: Orchestration, i: number) => (o.phases[i]!.tasks ?? []).filter(t => !t.fix).map(t => t.key)

/** Review turns per reviewer and phase: the coverage a saved turn may not reduce. */
function coverage(o: Orchestration, turns: Turn[]) {
  return Object.fromEntries(reviewersOf(o).map(r => [r.id, turns.filter(t => t.job === 'review' && t.persona === r.id).map(t => t.phase)]))
}

/** The same workload with today's turns (assignment per phase, a wrap turn) or with the planned tasks and summary. */
async function workload(reuse: boolean, settings: Partial<Orchestration['settings']> = {}) {
  const o = team({ settings })
  startRun(o, 1)
  const f = scripted(o, t => {
    if (t.job === 'plan') return planReply(i => reuse ? graph(i) : undefined)
    if (t.job === 'assign') return block('mango-tasks', { tasks: graph(t.phase) })
    if (t.job === 'check') return checkReply(reuse ? SUMMARY : undefined)
    return null
  })
  const end = await drive(o, f.deps())
  return { o, f, end }
}

test('default commit policy retains wrap-up and saves only the two assignments', async t => {
  const before = await workload(false, { commit: true })
  const after = await workload(true, { commit: true })
  for (const { o, f } of [before, after]) {
    assert.equal(runOutcome(o), 'complete')
    assert.equal(f.count('check'), 1)
    assert.equal(f.count('wrap'), 1)
    assert.equal(f.count('review'), 8)
  }
  assert.deepEqual(coverage(after.o, after.f.turns), coverage(before.o, before.f.turns))
  assert.equal(after.f.turns.length, before.f.turns.length - 2)
  t.diagnostic(`Commit enabled: ${before.f.turns.length} to ${after.f.turns.length} turns`)
})

test('Plan first off: valid planned graphs skip every assignment turn and a sufficient check saves the wrap', async t => {
  const before = await workload(false)
  const after = await workload(true)
  for (const { o, end } of [before, after]) {
    assert.deepEqual(end, { kind: 'done' }, o.note)
    assert.equal(runOutcome(o), 'complete')
    assert.equal(o.checks, 1)
    // The planned tasks (delegated review fixes come on top of them).
    assert.ok(o.phases.every((p, i) => p.status === 'done' && planned(o, i).join() === 'api,ui,tests'))
  }
  assert.equal(before.f.count('assign'), 2)
  assert.equal(before.f.count('wrap'), 1)
  assert.equal(after.f.count('assign'), 0)
  assert.equal(after.f.count('wrap'), 0)
  assert.equal(after.f.count('plan'), 1)
  // The same verification: one check, the same work and every reviewer on every phase in every round.
  for (const job of ['check', 'work', 'build', 'review', 'fix'] as const) assert.equal(after.f.count(job), before.f.count(job), job)
  assert.deepEqual(coverage(after.o, after.f.turns), coverage(before.o, before.f.turns))
  assert.deepEqual(coverage(after.o, after.f.turns), { r0: [0, 0, 1, 1], r1: [0, 0, 1, 1] })
  // No extra quota: exactly the two assignments and the wrap turn fewer, nothing added.
  assert.equal(after.f.turns.length, before.f.turns.length - 3)
  t.diagnostic(`Two phases: ${before.f.turns.length} → ${after.f.turns.length} turns, ${after.f.count('review')} reviews and one completion check each`)
  assert.match(after.o.summary!, /Invoices are saved, listed and edited/)
  // Workers did the planned tasks, the lead never did a worker's task.
  assert.ok(after.f.turns.filter(t => t.job === 'work').every(t => t.persona !== 'lead'))
  assert.deepEqual(after.f.turns.filter(t => t.job === 'work' && t.task).map(t => t.task), ['api', 'ui', 'tests', 'api', 'ui', 'tests'])
})

test('only a phase whose tasks are missing gets an assignment turn', async () => {
  const o = team()
  startRun(o, 1)
  const f = scripted(o, t => {
    if (t.job === 'plan') return planReply(i => i === 0 ? graph(0) : undefined)
    if (t.job === 'assign') return block('mango-tasks', { tasks: graph(t.phase) })
    return null
  })
  assert.deepEqual(await drive(o, f.deps()), { kind: 'done' })
  assert.deepEqual(f.turns.filter(t => t.job === 'assign').map(t => t.phase), [1])
  // The split came before any of that phase's work, and after the first phase's.
  const assign = f.turns.findIndex(t => t.job === 'assign')
  assert.ok(f.turns.slice(0, assign).every(t => t.job !== 'work' || t.phase === 0))
  assert.ok(f.turns.slice(assign).every(t => t.job !== 'work' || t.phase === 1))
})

test('an intentionally empty task list is the lead building that phase alone, without an assignment', async () => {
  const o = team()
  startRun(o, 1)
  const f = scripted(o, t => t.job === 'plan' ? planReply(i => i === 0 ? [] : graph(1)) : null)
  assert.deepEqual(await drive(o, f.deps()), { kind: 'done' })
  assert.equal(f.count('assign'), 0)
  assert.deepEqual(planned(o, 0), [])
  assert.ok(!f.turns.some(t => t.job === 'work' && t.phase === 0 && t.task))
  assert.match(f.turns.find(t => t.job === 'build' && t.phase === 0)!.prompt, /Build this phase yourself/)
  assert.deepEqual(f.turns.filter(t => t.job === 'work' && t.task).map(t => t.task), ['api', 'ui', 'tests'])
  // The phase the lead built alone is still reviewed by everyone.
  assert.deepEqual(coverage(o, f.turns).r0!.filter(p => p === 0).length, 2)
})

test('a malformed planned scope is never dispatched: only its phase is split again', async () => {
  for (const bad of [
    [{ key: 'api', title: 'API', brief: 'Write outside the project.', writes: ['../outside.ts'] }],
    [{ key: 'api', title: 'API', brief: 'Depends on nothing real.', dependsOn: ['missing'], writes: ['src/api0.ts'] }],
    [{ key: 'api', title: 'API', brief: 'A cycle.', dependsOn: ['ui'], writes: ['src/a.ts'] }, { key: 'ui', title: 'UI', brief: 'A cycle.', dependsOn: ['api'], writes: ['src/b.ts'] }],
    [{ key: 'api', title: '', brief: '', writes: ['src/a.ts'] }],
    'not a list',
  ]) {
    const o = team()
    startRun(o, 1)
    const f = scripted(o, t => {
      if (t.job === 'plan') return planReply(i => i === 0 ? bad : graph(1))
      if (t.job === 'assign') return block('mango-tasks', { tasks: graph(t.phase) })
      return null
    })
    assert.deepEqual(await drive(o, f.deps()), { kind: 'done' }, JSON.stringify(bad))
    // The plan itself stands (no repair turn, no second plan); its broken phase alone is split by the lead.
    assert.equal(f.count('plan'), 1)
    assert.equal(f.count('repair'), 0)
    assert.deepEqual(f.turns.filter(t => t.job === 'assign').map(t => t.phase), [0])
    assert.ok(!f.turns.some(t => /outside\.ts|Depends on nothing real|A cycle/.test(t.prompt) && t.job === 'work'))
    assert.ok(!o.phases.some(p => p.tasks?.some(t => t.writes?.includes('../outside.ts'))))
  }
})

test('Plan first on: tasks of the approved revision start without an assignment; an edit needs its own approval', async () => {
  const o = team({ settings: { planFirst: true } })
  startRun(o, 1)
  const f = scripted(o, t => t.job === 'check' ? checkReply(SUMMARY) : null)
  await drive(o, f.deps())
  assert.equal(o.waiting, true)
  assert.deepEqual(f.turns.map(t => t.job), ['plan'])
  assert.ok(asksForTasks(f.turns[0]!.prompt))
  // Nothing starts on the proposal, and an edit makes a new revision that the old approval cannot cover.
  assert.equal(nextJob(o).kind, 'hold')
  const first = o.decisions!.at(-1)!
  const edited = structuredClone(o.phases)
  edited[0]!.tasks![0]!.title = 'Data model, as edited'
  assert.ok(editPlan(o, first.revision, edited))
  assert.equal(answerDecision(o, first.id, first.revision, '', 'approve'), false)
  const second = o.decisions!.at(-1)!
  assert.notEqual(second.revision, first.revision)
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.equal(nextJob(saved).kind, 'hold')
  assert.ok(answerDecision(saved, second.id, second.revision, '', 'approve'))
  assert.equal(saved.plan!.approved, second.revision)
  resume(saved)
  const g = scripted(saved, t => t.job === 'check' ? checkReply(SUMMARY) : null)
  assert.deepEqual(await drive(saved, g.deps()), { kind: 'done' })
  assert.equal(g.count('plan'), 0)
  assert.equal(g.count('assign'), 0)
  assert.equal(g.count('wrap'), 0)
  assert.match(g.turns.find(t => t.job === 'work')!.prompt, /Your task: Data model, as edited/)
  assert.ok(saved.phases.every(p => p.status === 'done'))
})

// ---------------------------------------------------------------------------------------------------------
// Revalidation before dispatch

interface IssueThread { number: number; url: string; title: string; body: string; state: 'open' | 'closed'; comments: Array<{ author: string; association: string; body: string; createdAt: string }> }

function fakeGithub() {
  const issues = new Map<number, IssueThread>()
  let next = 1
  const deps: TrackerDeps = {
    async create(title, body) {
      const number = next++
      const url = `https://github.com/you/p/issues/${number}`
      issues.set(number, { number, url, title, body, state: 'open', comments: [] })
      return { number, url }
    },
    async comment(n, body) { issues.get(n)!.comments.push({ author: 'mango', association: 'OWNER', body, createdAt: '' }) },
    async close(n) { issues.get(n)!.state = 'closed' },
    async edit(n, body, title) {
      const issue = issues.get(n)!
      issue.body = body
      if (title) issue.title = title
    },
    async read(n) { return JSON.parse(JSON.stringify(issues.get(n))) },
  } as TrackerDeps
  return { issues, deps }
}

test('a person\'s comment on a later phase\'s issue makes the lead split that phase again before it starts', async () => {
  const o = team()
  o.tracker = { kind: 'github', repo: 'you/p' }
  startRun(o, 1)
  const gh = fakeGithub()
  const f = scripted(o, t => {
    if (t.job === 'plan') return planReply(graph)
    if (t.job === 'assign') return block('mango-tasks', { tasks: graph(t.phase) })
    // While the first phase is built, the owner asks for a change to the second.
    if (t.job === 'build' && t.phase === 0) {
      gh.issues.get(o.phases[1]!.issue!.number)!.comments.push({ author: 'owner', association: 'OWNER', body: 'Use a modal editor, not a page.', createdAt: '' })
    }
    return null
  })
  assert.deepEqual(await drive(o, f.deps({ tracker: gh.deps })), { kind: 'done' })
  const assigns = f.turns.filter(t => t.job === 'assign')
  assert.deepEqual(assigns.map(t => t.phase), [1])
  assert.match(assigns[0]!.prompt, /Use a modal editor, not a page\./)
  const at = f.turns.indexOf(assigns[0]!)
  assert.ok(!f.turns.slice(0, at).some(t => t.job === 'work' && t.phase === 1), 'stale tasks were never dispatched')
})

test('an unchanged issue keeps the planned tasks: reading it back costs no turn', async () => {
  const o = team()
  o.tracker = { kind: 'github', repo: 'you/p' }
  startRun(o, 1)
  const gh = fakeGithub()
  const f = scripted(o, t => t.job === 'plan' ? planReply(graph) : t.job === 'check' ? checkReply(SUMMARY) : null)
  assert.deepEqual(await drive(o, f.deps({ tracker: gh.deps })), { kind: 'done' })
  assert.equal(f.count('assign'), 0)
  assert.equal(f.count('wrap'), 0)
  assert.equal(gh.issues.get(o.tracker!.issue!.number)!.state, 'closed')
})

test('a steer that changes a later phase discards its planned tasks; one that keeps the plan does not', async () => {
  for (const change of [true, false]) {
    const o = team()
    startRun(o, 1)
    let sent = false
    const f = scripted(o, t => {
      if (t.job === 'plan') return planReply(graph)
      if (t.job === 'assign') return block('mango-tasks', { tasks: graph(t.phase) })
      if (t.job === 'build' && t.phase === 0 && !sent) {
        sent = true
        addMessage(o, change ? 'The editor must also handle credit notes.' : 'How is it going?')
      }
      if (t.job === 'steer') return block('mango-steer', change
        ? { change: true, phases: [{ title: 'Storage' }, { title: 'Editor', goal: 'Edit invoices and credit notes, with a field error for invalid input.' }] }
        : { change: false })
      return null
    })
    assert.deepEqual(await drive(o, f.deps()), { kind: 'done' }, String(change))
    assert.equal(f.count('steer'), 1)
    const assigns = f.turns.filter(t => t.job === 'assign')
    assert.deepEqual(assigns.map(t => t.phase), change ? [1] : [], String(change))
    if (change) {
      assert.match(assigns[0]!.prompt, /credit notes/)
      const steer = f.turns.findIndex(t => t.job === 'steer')
      assert.ok(!f.turns.slice(0, f.turns.indexOf(assigns[0]!)).some(t => t.job === 'work' && t.phase === 1))
      assert.ok(steer < f.turns.indexOf(assigns[0]!))
    }
  }
})

test('an earlier phase\'s integrated changes inside a later task\'s scope make that phase split again', async () => {
  for (const overlap of [true, false]) {
    const o = team()
    startRun(o, 1)
    const f = scripted(o, t => {
      if (t.job === 'plan') return planReply(graph)
      if (t.job === 'assign') {
        assert.match(t.prompt, /Keep these tasks unchanged/)
        assert.match(t.prompt, /"key":"api"/)
        return block('mango-tasks', { tasks: graph(t.phase).filter(x => x.key !== 'api') })
      }
      // The lead's integration of phase 1 also changed a file the next phase's view task owns.
      if (t.job === 'build' && t.phase === 0) {
        const files = overlap ? ['src/api0.ts', 'src/ui1.ts'] : ['src/api0.ts']
        o.phases[0]!.tasks!.find(x => x.key === 'api')!.changes = { base: 'a'.repeat(40), current: 'b'.repeat(40), patch: '', files }
      }
      return null
    })
    assert.deepEqual(await drive(o, f.deps()), { kind: 'done' }, String(overlap))
    assert.deepEqual(f.turns.filter(t => t.job === 'assign').map(t => t.phase), overlap ? [1] : [], String(overlap))
  }
})

// ---------------------------------------------------------------------------------------------------------
// The completion check and the wrap turn

test('an insufficient check summary still asks for the wrap turn', async () => {
  for (const summary of [undefined, '', '   ', 'Done.']) {
    const o = team({ workers: 0, reviewers: 1 })
    startRun(o, 1)
    const f = scripted(o, t => t.job === 'check' ? checkReply(summary) : null)
    assert.deepEqual(await drive(o, f.deps()), { kind: 'done' }, JSON.stringify(summary))
    assert.equal(f.count('check'), 1)
    assert.equal(f.count('wrap'), 1, JSON.stringify(summary))
    assert.ok(o.summary!.startsWith(MOCK_SUMMARY), 'the summary is the wrap turn\'s')
  }
})

test('a negative check never leaves its summary behind; the positive one after it does', async () => {
  const o = team({ workers: 0, reviewers: 1 })
  startRun(o, 1)
  let checks = 0
  const f = scripted(o, t => {
    if (t.job !== 'check') return null
    return checks++ ? checkReply(SUMMARY) : checkReply('Everything is fine, nothing is missing at all, ship it.', false, [{ title: 'Exports', goal: 'Export invoices as CSV.' }])
  })
  assert.deepEqual(await drive(o, f.deps()), { kind: 'done' })
  assert.equal(o.checks, 2)
  assert.ok(o.checks <= MAX_CHECKS)
  assert.equal(o.phases.at(-1)!.title, 'Exports')
  assert.equal(f.count('wrap'), 0)
  assert.match(o.summary!, /Invoices are saved/)
  assert.doesNotMatch(o.summary!, /ship it/)
})

test('a late message addressed to the lead gets the wrap turn before completion', async () => {
  const o = team({ workers: 0, reviewers: 0 })
  startRun(o)
  const f = scripted(o, t => {
    if (t.job !== 'check') return null
    addMessage(o, 'Mention CSV export in the summary.', { recipient: 'lead' })
    return checkReply(SUMMARY)
  })
  assert.deepEqual(await drive(o, f.deps()), { kind: 'done' })
  assert.equal(f.count('check'), 1)
  assert.equal(f.count('wrap'), 1)
  assert.match(f.turns.at(-1)!.prompt, /Mention CSV export/)
  assert.ok(o.messages?.[0]?.answered)
})

test('a check that says the goal is not met with no phase ends incomplete, with no summary and no wrap', async () => {
  const o = team({ workers: 0, reviewers: 0 })
  startRun(o, 1)
  const f = scripted(o, t => t.job === 'check' ? checkReply(SUMMARY, false) : null)
  const end = await drive(o, f.deps())
  assert.equal(end.kind, 'paused')
  assert.equal(f.count('wrap'), 0)
  assert.equal(o.summary, undefined)
  assert.equal(runOutcome(o), 'incomplete')
})

test('commit without push keeps the wrap even when the check claims a sufficient final summary', async () => {
  const o = team({ workers: 0, reviewers: 0, settings: { commit: true, reviewRounds: 0 } })
  startRun(o)
  const f = scripted(o, t => t.job === 'check' ? block('mango-check', { complete: true, phases: [], finalSummary: SUMMARY }) : null)
  assert.deepEqual(await drive(o, f.deps()), { kind: 'done' })
  assert.deepEqual(f.turns.slice(-2).map(t => t.job), ['check', 'wrap'])
  assert.match(f.turns.at(-1)!.prompt, /Commit anything still uncommitted first/)
  assert.ok(o.summary!.startsWith(MOCK_SUMMARY))
})

test('commit with push wraps before final publication, then a failed push resumes without repeating the wrap', async () => {
  const o = team({ workers: 0, reviewers: 1, settings: { commit: true } })
  o.tracker = { kind: 'github', repo: 'you/p', push: true }
  startRun(o, 1)
  const gh = fakeGithub()
  let pushes = 0
  const reject = async () => { pushes++; if (o.summary) throw new Error('Push rejected.') }
  const f = scripted(o, t => t.job === 'check' ? checkReply(SUMMARY) : null)
  assert.deepEqual(await drive(o, f.deps({ tracker: gh.deps, push: reject })), { kind: 'paused', by: 'engine' })
  assert.equal(f.count('wrap'), 1)
  assert.ok(o.summary!.startsWith(MOCK_SUMMARY))
  assert.equal(o.tracker!.pushPending, true)
  assert.notEqual(o.status, 'done')
  assert.equal(gh.issues.get(o.tracker!.issue!.number)!.state, 'open')
  const back = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  resume(back)
  const again = scripted(back)
  let retried = 0
  assert.deepEqual(await drive(back, again.deps({ tracker: gh.deps, push: async () => { retried++ } })), { kind: 'done' })
  assert.deepEqual(again.turns, [])
  assert.equal(retried, 1)
  assert.equal(back.status, 'done')
  assert.ok(back.tracker!.issueClosed && !back.tracker!.pushPending)
  assert.equal(back.summary, o.summary)
})

test('a reload after the summarized check finishes without another turn', async () => {
  const o = team({ workers: 0, reviewers: 1 })
  startRun(o, 1)
  const control = createControl()
  const f = scripted(o, t => {
    if (t.job !== 'check') return null
    control.pause()
    return checkReply(SUMMARY)
  })
  const end = await drive(o, f.deps({ control }))
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  if (end.kind !== 'done') {
    assert.equal(saved.lastCheck, 'complete')
    resume(saved)
    const again = scripted(saved)
    assert.deepEqual(await drive(saved, again.deps()), { kind: 'done' })
    assert.deepEqual(again.turns, [], 'neither the check nor a wrap runs again')
  }
  assert.equal(f.count('wrap'), 0)
  assert.match(saved.summary ?? o.summary!, /Invoices are saved/)
})

test('a reload after the plan keeps its tasks: no second plan and no assignment', async () => {
  const o = team()
  startRun(o, 1)
  const control = createControl()
  const f = scripted(o, t => {
    if (t.job !== 'plan') return null
    control.pause()
    return planReply(graph)
  })
  await drive(o, f.deps({ control }))
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.deepEqual([0, 1].map(i => planned(saved, i)), [['api', 'ui', 'tests'], ['api', 'ui', 'tests']])
  resume(saved)
  const again = scripted(saved, t => t.job === 'check' ? checkReply(SUMMARY) : null)
  assert.deepEqual(await drive(saved, again.deps()), { kind: 'done' })
  assert.equal(again.count('plan'), 0)
  assert.equal(again.count('assign'), 0)
})

// ---------------------------------------------------------------------------------------------------------
// Managed delivery keeps its audit

const managedGoal = [
  'Build the invoicing app.',
  'Create GitHub Issues before committing changes.',
  'Commit and push all completed changes.',
  'Always create Pull Requests.',
].join('\n')

const projected = (o: Orchestration) => projectRun(o, { now: o.updatedAt, observedAt: null, freshness: 'local' })
function reload(o: Orchestration) {
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))
  assert.ok(saved, 'every checkpoint must load')
  return saved
}

test('feedback follows a replacement key and falls back to the phase when a task is retired', () => {
  for (const replace of [true, false]) {
    const o = team({ workers: 1, reviewers: 0 })
    startRun(o)
    applyPlan(o, parsePlan(planReply(graph), o)!)
    const p = o.phases[0]!
    const ui = p.tasks!.find(t => t.key === 'ui')!
    const work = nextJob(o)
    assert.equal(work.kind, 'work')
    beginJob(o, work)
    assert.equal(ui.status, 'pending')
    assert.ok(submitReview(o, [{ id: 'note', text: 'Use a modal', priority: 'high', status: 'open', phase: p.id, task: ui.id }]))
    reload(o)
    applyTaskReport(o, 0, work.tasks[0]!, 'API ready')
    reload(o)
    const steer = nextJob(o)
    assert.equal(steer.kind, 'steer')
    applySteer(o, steer, { change: false, phases: [] }, 'Will handle')
    reload(o)
    assert.equal(nextJob(o).kind, 'assign')
    applyTasks(o, 0, parseTasks(block('mango-tasks', { tasks: replace ? [graph(0)[1]] : [] }), o)!)
    const saved = reload(o)
    const item = saved.batches![0]!.items[0]!
    assert.equal(item.status, 'open')
    assert.equal(item.phase, p.id)
    assert.notEqual(item.task, ui.id)
    assert.equal(item.task, saved.phases[0]!.tasks!.find(t => t.key === 'ui')?.id)
    assert.equal(!!item.task, replace)
  }
})

test('issue feedback replaces an obsolete split before approval and the graph orders the new proposal after the assignment', async () => {
  const o = team({ workers: 1, reviewers: 0, settings: { planFirst: true } })
  o.tracker = { kind: 'github', repo: 'you/p' }
  startRun(o)
  const gh = fakeGithub()
  const f = scripted(o, t => {
    if (t.job === 'plan') return planReply(i => i ? graph(i) : [])
    if (t.job === 'build' && !t.phase) gh.issues.get(o.phases[1]!.issue!.number)!.comments.push({
      author: 'owner', association: 'OWNER', body: 'Cancel the API. Only write the guide.', createdAt: '' })
    if (t.job === 'assign') return block('mango-tasks', { tasks: [{ key: 'guide', title: 'Docs', brief: 'Write the guide', writes: ['guide.md'] }] })
    return null
  })
  const deps = f.deps({ tracker: gh.deps })
  await drive(o, deps)
  const first = o.decisions!.at(-1)!
  assert.ok(answerDecision(o, first.id, 1, '', 'approve'))
  resume(o)
  assert.equal((await drive(o, deps)).kind, 'paused', o.note)
  assert.equal(f.count('assign'), 1)
  assert.match(f.turns.at(-1)!.prompt, /Cancel the API/)
  assert.equal(f.count('work'), 0)
  const saved = reload(o)
  const second = saved.decisions!.at(-1)!
  assert.equal(second.revision, 2)
  assert.deepEqual(planned(saved, 1), ['guide'])
  const { graph: g, live } = projected(saved)
  const id = (kind: string) => g.nodes.findLast(n => n.kind === kind)!.id
  const edge = (from: string, to: string) => g.edges.some(e => e.kind === 'dependency' && e.from === id(from) && e.to === id(to))
  assert.ok(edge('assign', 'plan') && edge('plan', 'approval') && edge('approval', 'task'))
  assert.equal(edge('approval', 'assign'), false)
  const collapsed = layoutRun(g, [])
  assert.ok(collapsed.nodes.has(id('assign')), 'a collapsed phase cannot hide the assignment before its own approval')
  assert.equal(live.nodes.get(id('assign'))?.status, 'finished')
  assert.equal(live.nodes.get(id('task'))?.reason?.code, 'approval')
  assert.ok(!answerDecision(saved, second.id, 1, '', 'approve'))
  assert.ok(answerDecision(saved, second.id, 2, '', 'approve'))
  resume(saved)
  const finish = scripted(saved)
  assert.equal((await drive(saved, finish.deps({ tracker: gh.deps }))).kind, 'done', saved.note)
  assert.deepEqual(finish.turns.filter(t => t.job === 'work').map(t => t.task), ['guide'])
  assert.match(finish.turns.find(t => t.job === 'work')!.prompt, /Cancel the API/)
})

test('a failed phase rewrite blocks the phase, assignment and workers with a link to the observed edit', async () => {
  const o = team({ reviewers: 0 })
  o.tracker = { kind: 'github', repo: 'you/p' }
  startRun(o)
  const gh = fakeGithub()
  const f = scripted(o, t => {
    if (t.job === 'plan') return planReply(i => i ? graph(i) : [])
    if (t.job === 'build' && !t.phase) addMessage(o, 'Change the editor')
    if (t.job === 'steer') return block('mango-steer', { change: true, phases: [{ title: 'Editor', goal: 'Revised' }] })
    return null
  })
  const tracker = { ...gh.deps, async edit(n: number, body: string, title?: string) {
    if (n === o.phases[1]?.issue?.number) throw Error('offline')
    await gh.deps.edit(n, body, title)
  } }
  assert.equal((await drive(o, f.deps({ tracker }))).kind, 'paused')
  assert.match(o.note!, /Sync the revised issue/)
  const saved = reload(o)
  const { graph: g, live } = projected(saved)
  const failed = saved.attempts!.findLast(a => a.operation === 'edit' && a.status === 'failed')!
  const update = live.attemptNodes.get(failed.id)!
  assert.ok(update)
  for (const kind of ['phase', 'assign', 'task']) {
    const node = g.nodes.find(n => n.phaseId === saved.phases[1]!.id && n.kind === kind)!
    const state = live.nodes.get(node.id)!
    assert.equal(state.status, 'blocked')
    assert.deepEqual(state.reason, { code: 'issueSync', nodeId: update })
    assert.equal(reasonWords(state.reason, state.status, () => true)?.key, 'reason.issueSync')
    if (kind === 'assign') assert.ok(g.edges.some(e => e.from === update && e.to === node.id && e.kind === 'dependency'))
  }
})

test('managed task issues preserve started work, rewrite retained keys and retire dropped issues before dispatch', async () => {
  const o = team({ workers: 1, reviewers: 0 })
  o.goal = managedGoal + ' Alles soll in Issues unterteilt werden, bevor es committet wird.'
  startRun(o)
  assert.ok(o.policy?.taskIssues)
  o.tracker!.repo = 'you/p'
  const gh = fakeGithub()
  const git = mockRepository()
  const refs = new Map<string, number>()
  const f = scripted(o, t => {
    if (t.job === 'plan') return block('mango-plan', { phases: [{ ...PHASES[0], tasks: graph(0) }] })
    if (t.job === 'work' && t.task === 'api') {
      for (const task of o.phases[0]!.tasks!) refs.set(task.key!, task.issue!.number)
      addMessage(o, 'Cancel UI, only run API tests')
    }
    if (t.job === 'steer') return block('mango-steer', { change: true, phases: [{ title: 'Storage', goal: 'API tests only' }] })
    if (t.job === 'assign') return block('mango-tasks', { tasks: [{ key: 'tests', brief: 'Only API tests', title: 'API regression', writes: ['api.test.ts'] }] })
    if (t.job === 'work' && t.task === 'tests') {
      assert.equal(gh.issues.get(refs.get('ui')!)!.state, 'closed')
      assert.match(gh.issues.get(refs.get('tests')!)!.body, /Only API tests/)
    }
    if (t.job === 'build') git.commit()
    return null
  })
  const workflow: Workflow = (repo, action) => git.run(repo ?? null, action)
  const offline = { ...gh.deps, async edit(n: number, body: string, title?: string) {
    if (n === refs.get('tests')) throw Error('Task edit unavailable')
    return gh.deps.edit(n, body, title)
  } }
  assert.equal((await drive(o, f.deps({ tracker: offline, workflow }))).kind, 'paused')
  assert.match(o.note!, /Task edit unavailable/)
  assert.deepEqual(f.turns.filter(t => t.job === 'work').map(t => t.task), ['api'])
  Object.assign(o, reload(o))
  assert.ok(o.phases[0]!.tasks![1]!.issueStale)
  resume(o)
  const result = await drive(o, f.deps({ tracker: gh.deps, workflow }))
  assert.equal(result.kind, 'done', o.note)
  assert.equal(f.count('assign'), 1)
  assert.deepEqual(f.turns.filter(t => t.job === 'work').map(t => t.task), ['api', 'tests'])
  assert.deepEqual(reload(o).phases[0]!.tasks!.map(t => t.issue!.number), [refs.get('api'), refs.get('tests')])
})

test('managed delivery: a summarized check still runs the final audit, and every PR reaches the summary', async () => {
  const o = team({ workers: 1, reviewers: 1, settings: { commit: false } })
  o.goal = managedGoal
  startRun(o, 1)
  if (o.tracker) o.tracker.repo = 'you/p'
  const gh = fakeGithub()
  const git = mockRepository()
  const timeline: string[] = []
  const workflow: Workflow = async (repo, action: WorkflowAction) => {
    timeline.push('action ' + action.kind)
    return git.run(repo ?? null, action)
  }
  const f = scripted(o, t => {
    timeline.push('turn ' + t.job)
    if ((t.job === 'build' || t.job === 'fix' && !mockTeamReply(t.prompt)?.includes('mango-fixes')) && o.settings.commit) git.commit()
    return t.job === 'check' ? checkReply(SUMMARY) : null
  })
  const end = await drive(o, f.deps({ tracker: gh.deps, workflow }))
  assert.equal(end.kind, 'done', o.note)
  const check = timeline.lastIndexOf('turn check')
  // The audit inspects the checkout and verifies the PRs after the check, whether or not a wrap turn runs.
  assert.ok(timeline.slice(check).includes('action inspect'))
  assert.ok(timeline.slice(check).includes('action pull'))
  const urls = o.phases.map(p => p.delivery?.pull?.url).filter((u): u is string => !!u)
  assert.equal(urls.length, o.phases.length)
  const wrap = f.turns.find(t => t.job === 'wrap')
  if (wrap) for (const url of urls) assert.ok(wrap.prompt.includes(url))
  else for (const url of urls) assert.ok(o.summary!.includes(url), 'a reused summary names every verified PR')
  assert.ok(f.count('wrap') <= 1)
})

// ---------------------------------------------------------------------------------------------------------
// Small and diagnostic workloads

test('a small lead-only run saves the wrap turn and keeps its review rounds', async () => {
  const runs = await Promise.all([false, true].map(async reuse => {
    const o = team({ workers: 0, reviewers: 1 })
    startRun(o, 1)
    const f = scripted(o, t => t.job === 'plan' ? block('mango-plan', { phases: [PHASES[0]] }) : t.job === 'check' ? checkReply(reuse ? SUMMARY : undefined) : null)
    assert.deepEqual(await drive(o, f.deps()), { kind: 'done' })
    return { o, f }
  }))
  const [before, after] = runs as [typeof runs[0], typeof runs[0]]
  assert.deepEqual(before.f.turns.map(t => t.job), ['plan', 'build', 'review', 'fix', 'review', 'check', 'wrap'])
  assert.deepEqual(after.f.turns.map(t => t.job), ['plan', 'build', 'review', 'fix', 'review', 'check'])
  assert.deepEqual(coverage(after.o, after.f.turns), coverage(before.o, before.f.turns))
})

test('a read-only diagnostic workflow keeps every stage, never assigns, and saves only the wrap turn', async () => {
  const preset = WORKFLOWS.find(w => w.id === 'research')!
  const runs = await Promise.all([false, true].map(async reuse => {
    const o = team({ workers: 2, reviewers: 1, settings: { commit: false } })
    o.workflow = validateWorkflow(preset)!
    startRun(o, 1)
    const f = scripted(o, t => {
      if (t.job === 'plan') return block('mango-plan', { phases: preset.stages.map(s => ({ title: s.type, goal: 'Report on ' + s.type, tasks: [] })) })
      if (t.job === 'check') return checkReply(reuse ? SUMMARY : undefined)
      return null
    })
    const end = await drive(o, {
      ...f.deps(),
      runTurn: (persona, prompt, opts, ...rest) => {
        assert.equal(opts?.readOnly, true)
        return f.runTurn(persona, prompt, opts, ...rest)
      },
    })
    assert.deepEqual(end, { kind: 'done' }, o.note)
    return { o, f }
  }))
  const [before, after] = runs as [typeof runs[0], typeof runs[0]]
  for (const { o, f } of runs) {
    assert.deepEqual(o.phases.map(p => p.stage), preset.stages.map(s => s.type))
    assert.deepEqual(projected(o).graph.nodes.filter(n => n.kind === 'build').map(n => n.label), ['investigation', 'diagnosis', 'report'])
    assert.equal(f.count('assign'), 0)
    assert.equal(f.count('work'), 0)
  }
  assert.equal(before.f.count('wrap'), 1)
  assert.equal(after.f.count('wrap'), 0)
  assert.equal(after.f.turns.length, before.f.turns.length - 1)
  assert.deepEqual(coverage(after.o, after.f.turns), coverage(before.o, before.f.turns))
})

test('a diagnostic workflow missing splits still delivers each stage with only two assignment turns', async () => {
  const o = team({ reviewers: 0 })
  o.workflow = validateWorkflow(WORKFLOWS.find(w => w.id === 'bug'))!
  startRun(o)
  const f = scripted(o, t => {
    if (t.job === 'plan') return planReply(() => undefined)
    if (t.job === 'build') assert.match(t.prompt, /Return: .+\nDone when:/)
    if (t.job === 'assign') return block('mango-tasks', { tasks: graph(t.phase) })
    return null
  })
  assert.deepEqual(await drive(o, f.deps()), { kind: 'done' })
  assert.deepEqual(f.turns.filter(t => t.job === 'assign').map(t => t.phase), [2, 3])
  assert.deepEqual(f.turns.filter(t => t.job === 'build').map(t => t.phase), [0, 1, 2, 3, 4])
  assert.equal(f.count('check'), 1)
  assert.equal(f.count('wrap'), 0)
})

test('steering displaces a malformed split before a repair can spend a turn', async () => {
  const o = team({ reviewers: 0 })
  startRun(o)
  const f = scripted(o, t => {
    if (t.job === 'plan') return planReply(i => i === 0 ? undefined : [])
    if (t.job === 'assign' && !o.messages?.length) {
      addMessage(o, 'How is it going?')
      return 'invalid'
    }
    if (t.job === 'assign') return block('mango-tasks', { tasks: [] })
    return null
  })
  assert.deepEqual(await drive(o, f.deps()), { kind: 'done' })
  assert.deepEqual(f.turns.map(t => t.job), ['plan', 'assign', 'steer', 'assign', 'build', 'build', 'check'])
})
