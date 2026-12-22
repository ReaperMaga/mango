/**
 * Worker launches cancelled at the checkpoint immediately before the agent starts (`drive`'s `releaseLaunch`).
 *
 * `beginJob` gives a launched task a dispatch, a start time and a slot before its turn runs. When Pause, Stop or a
 * failed checkpoint refuses the launch before the agent received the prompt, the engine can prove the work never began
 * (no attempt for that dispatch, nothing in the task but what `beginJob` set) and puts those fields back. The task is then
 * an ordinary pending one: Resume revalidates it against changed scope and never sends its old brief. A worker that did
 * start keeps its dispatch, start time, attempt and recovery state. Each member of a batch is decided on its own.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration, PhaseTask } from '../app/types/orchestration.ts'
import { addMessage, newOrchestration, newPersona, normalizeOrchestration, resume, startRun } from '../app/utils/orchestration.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'
import { createControl, drive, type Control, type EngineDeps, type TurnResult } from '../app/utils/orchestrationEngine.ts'
import { mockJobOf, mockTeamReply, type MockJob } from '../app/utils/mockTeam.ts'

const CODEX = { agent: 'codex' as const, model: 'default' }
const block = (tag: string, v: unknown) => 'Done.\n\n```' + tag + '\n' + JSON.stringify(v, null, 2) + '\n```\n'

const API_BRIEF = 'Build the invoice API endpoints in src/api.ts. Run pnpm test.'
const PHASES = [
  { title: 'Storage', goal: 'Save invoices through an API and read them back.' },
  { title: 'Editor', goal: 'Edit an invoice, with a field error for invalid input.' },
]
const graph = (i: number) => i === 0
  ? [
    { key: 'api', title: 'API', brief: API_BRIEF, writes: ['src/api.ts'] },
    { key: 'ui', title: 'View', brief: 'Build the invoice list view in src/ui.ts. Run pnpm test.', writes: ['src/ui.ts'] },
  ]
  : [{ key: 'edit', title: 'Edit', brief: 'Build the editor in src/edit.ts. Run pnpm test.', writes: ['src/edit.ts'] }]
const planReply = () => block('mango-plan', { phases: PHASES.map((p, i) => ({ ...p, tasks: graph(i) })) })
const DOCS_GOAL = 'Documentation only: describe the storage format in docs/storage.md. No code changes.'
const DOCS_BRIEF = 'Write docs/storage.md describing the saved invoice format.'

/** A lead, two worker slots and one reviewer, format 2. */
function team(): Orchestration {
  const o = newOrchestration('/p', { ...CODEX, mode: 'auto' }, 1000)
  o.goal = 'Build an invoicing web app'
  o.personas[0]!.id = 'lead'
  assert.ok(setWorkerGroups(o, [{ ...CODEX, count: 2, id: 'group' }]))
  o.personas.push({ ...newPersona('reviewer', CODEX), id: 'r0', name: 'Reviewer', focus: 'things' })
  o.settings.reviewRounds = 2
  return o
}

interface Turn { persona: string; job: MockJob; prompt: string; task?: string; dispatch?: string }
type Answer = string | TurnResult | null
type Script = (turn: Turn, o: Orchestration, opts: Parameters<EngineDeps['runTurn']>[2], observer?: Parameters<EngineDeps['runTurn']>[4]) => Answer | Promise<Answer>

/** Every persona answers as the simulated team does unless `script` answers. Turns that reach the agent are logged. */
function scripted(o: Orchestration, script: Script = () => null) {
  const turns: Turn[] = []
  const runTurn: EngineDeps['runTurn'] = async (persona, prompt, opts, current, observer) => {
    // The driver's own last look before the agent (the store and coordinator do the same).
    if (current && !current()) return { status: 'stopped', text: '', notStarted: true }
    const turn: Turn = { persona, job: mockJobOf(prompt), prompt, ...(opts?.task ? { task: opts.task.key, dispatch: opts.task.dispatch } : {}) }
    turns.push(turn)
    // A real adapter reports its dispatch, which records the attempt.
    observer?.started('default')
    await new Promise(r => setTimeout(r, 0))
    const answer = await script(turn, o, opts, observer)
    if (answer && typeof answer === 'object') return answer
    return { status: 'done', text: answer ?? mockTeamReply(prompt) ?? 'ok' }
  }
  return { turns, runTurn, count: (job: MockJob) => turns.filter(t => t.job === job).length }
}

const working = (o: Orchestration) => o.phases.some(p => p.tasks?.some(t => t.status === 'working'))
const task = (o: Orchestration, key: string) => o.phases.flatMap(p => p.tasks ?? []).find(t => t.key === key)!
const isFix = (o: Orchestration, key: string) => !!o.phases.flatMap(p => p.tasks ?? []).find(t => t.key === key)?.fix
const reload = (o: Orchestration) => normalizeOrchestration(JSON.parse(JSON.stringify(o)))!

/** Pristine: nothing in the saved run says the task was ever launched. */
function neverLaunched(t: PhaseTask) {
  assert.equal(t.status, 'pending', t.key)
  assert.equal(t.dispatch, undefined, t.key)
  assert.equal(t.startedAt, undefined, t.key)
  assert.equal(t.assigned, undefined, t.key)
  assert.equal(t.isolated, undefined, t.key)
  assert.equal(t.workspace, undefined, t.key)
}

/** Plan, then `cancel` at the checkpoint immediately before the first worker launch. */
async function cancelAtFirstLaunch(cancel: (control: Control) => void) {
  const o = team()
  startRun(o, 1)
  const control = createControl()
  let fired = 0
  const f = scripted(o, t => t.job === 'plan' ? planReply() : null)
  const end = await drive(o, {
    runTurn: f.runTurn, save() {}, control,
    async checkpoint() { if (working(o) && !fired++) cancel(control) },
  })
  return { o, f, end, fired }
}

for (const [name, cancel, expected] of [
  ['pause', (c: Control) => c.pause(), { kind: 'paused', by: 'person' }],
  ['stop', (c: Control) => c.stop(), { kind: 'stopped' }],
] as const) {
  test(`${name} at the checkpoint before the first worker launch leaves the batch never started`, async () => {
    const { o, f, end, fired } = await cancelAtFirstLaunch(cancel)
    assert.deepEqual(end, expected)
    assert.ok(fired >= 1)
    // Only the planning turn reached an agent.
    assert.deepEqual(f.turns.map(t => t.job), ['plan'])
    // Both members of the launch batch are back to pending, with no dispatch, start time or slot.
    for (const key of ['api', 'ui', 'edit']) neverLaunched(task(o, key))
    assert.equal(o.phases[0]!.status, 'pending')
    assert.equal(o.phases[0]!.startedAt, undefined)
    // No worker attempt exists; the plan's attempt stays.
    assert.ok(!o.attempts?.some(a => a.kind === 'work'))
    assert.ok(o.attempts?.some(a => a.kind === 'plan' && a.status === 'finished'))
    // And it stays that way through serialization.
    for (const key of ['api', 'ui']) neverLaunched(task(reload(o), key))
  })

  test(`${name}, reload and a steer to documentation only: Resume splits again and never sends the old API brief`, async () => {
    const { o } = await cancelAtFirstLaunch(cancel)
    const saved = reload(o)
    addMessage(saved, 'Change of plan: documentation only, no code.')
    resume(saved)
    const f = scripted(saved, t => {
      if (t.job === 'steer') return block('mango-steer', { change: true, phases: [{ title: 'Storage', goal: DOCS_GOAL }] })
      if (t.job === 'assign') return block('mango-tasks', { tasks: [{ key: 'docs', title: 'Docs', brief: DOCS_BRIEF, writes: ['docs/storage.md'] }] })
      return null
    })
    assert.deepEqual(await drive(saved, { runTurn: f.runTurn, save() {}, control: createControl() }), { kind: 'done' }, JSON.stringify([saved.note, saved.decisions, f.turns.map(t => t.job + ':' + (t.task ?? ''))]))
    assert.deepEqual(f.turns.slice(0, 3).map(t => t.job), ['steer', 'assign', 'work'])
    // The new split's task, then only the review's delegated fixes.
    const work = f.turns.filter(t => t.job === 'work' && t.task && !isFix(saved, t.task))
    assert.deepEqual(work.map(t => t.task), ['docs'])
    assert.ok(work[0]!.prompt.includes(DOCS_BRIEF))
    assert.ok(!f.turns.some(t => t.prompt.includes(API_BRIEF)), 'the cancelled brief was never sent')
    assert.equal(saved.phases.length, 1)
    assert.deepEqual(saved.phases[0]!.tasks!.filter(t => !t.fix).map(t => t.key), ['docs'])
  })
}

test('a reload with no change resumes the same planned batch with fresh dispatches and no extra turns', async () => {
  const { o } = await cancelAtFirstLaunch(c => c.pause())
  const saved = reload(o)
  resume(saved)
  const f = scripted(saved)
  assert.deepEqual(await drive(saved, { runTurn: f.runTurn, save() {}, control: createControl() }), { kind: 'done' }, JSON.stringify([saved.note, saved.decisions, f.turns.map(t => t.job + ':' + (t.task ?? ''))]))
  assert.equal(f.count('plan'), 0)
  // The released batch is still valid: it starts again at once, without an assignment turn.
  assert.deepEqual(f.turns.slice(0, 2).map(t => t.task), ['api', 'ui'])
  assert.ok(!f.turns.some(t => t.job === 'assign' && /Phase 1 of/.test(t.prompt)))
  // Each launch that ran had its own dispatch, and one attempt each.
  const dispatches = f.turns.filter(t => t.task).map(t => t.dispatch)
  assert.equal(new Set(dispatches).size, dispatches.length)
  for (const d of dispatches) assert.equal(saved.attempts!.filter(a => a.dispatch === d && a.kind === 'work').length, 1)
})

test('a failed checkpoint before the launch pauses the run and releases the batch', async () => {
  const o = team()
  startRun(o, 1)
  const f = scripted(o, t => t.job === 'plan' ? planReply() : null)
  const end = await drive(o, {
    runTurn: f.runTurn, save() {}, control: createControl(),
    async checkpoint() { if (working(o)) throw new Error('Could not save this run.') },
  })
  assert.deepEqual(end, { kind: 'paused', by: 'engine' })
  assert.match(o.note ?? '', /Could not save this run/)
  assert.deepEqual(f.turns.map(t => t.job), ['plan'])
  for (const key of ['api', 'ui']) neverLaunched(task(o, key))
  assert.equal(o.phases[0]!.status, 'pending')
})

test('mixed batch: the worker that started keeps its recovery state, the refused one is released', async () => {
  for (const how of ['stop', 'pause'] as const) {
    const o = team()
    startRun(o, 1)
    const control = createControl()
    let workers = 0
    const f = scripted(o, async t => {
      if (t.job === 'plan') return planReply()
      if (t.task === 'api') {
        // The agent has the prompt. The person stops (or pauses) while it works.
        if (how === 'stop') { control.stop(); return { status: 'stopped', text: '' } }
        control.pause()
        return null
      }
      return null
    })
    const end = await drive(o, {
      runTurn: f.runTurn, save() {}, control,
      // The second member of the batch reaches its checkpoint after the first one's agent started.
      async checkpoint() { if (working(o) && workers++ === 1) await new Promise(r => setTimeout(r, 20)) },
    })
    assert.deepEqual(end, how === 'stop' ? { kind: 'stopped' } : { kind: 'paused', by: 'person' }, how)
    assert.deepEqual(f.turns.map(t => t.task ?? t.job), ['plan', 'api'], how)
    const api = task(o, 'api')
    const launched = f.turns[1]!.dispatch!
    assert.ok(launched, how)
    // Started: its dispatch, start time, slot and attempt stay.
    assert.equal(api.dispatch, launched, how)
    assert.equal(typeof api.startedAt, 'number', how)
    assert.ok(api.assigned, how)
    const attempt = o.attempts!.find(a => a.dispatch === launched)!
    assert.equal(attempt.status, how === 'stop' ? 'interrupted' : 'finished', how)
    if (how === 'stop') assert.equal(api.status, 'pending', how)
    else assert.equal(api.status, 'done', how)
    // Refused before its agent: released on its own.
    neverLaunched(task(o, 'ui'))
    // The phase did begin.
    assert.notEqual(o.phases[0]!.status, 'pending', how)
    assert.equal(typeof o.phases[0]!.startedAt, 'number', how)

    // Resume after a reload: the started task goes on under its own recovery state, the released one starts fresh.
    const saved = reload(o)
    resume(saved)
    const again = scripted(saved)
    assert.deepEqual(await drive(saved, { runTurn: again.runTurn, save() {}, control: createControl() }), { kind: 'done' }, saved.note)
    const work = again.turns.filter(t => t.job === 'work' && t.task).map(t => t.task)
    assert.deepEqual(work.slice(0, how === 'stop' ? 2 : 1), how === 'stop' ? ['api', 'ui'] : ['ui'], how)
    if (how === 'pause') assert.ok(!work.includes('api'), 'a finished task is not sent again')
    // The first attempt is kept beside any later one.
    assert.ok(saved.attempts!.some(a => a.dispatch === launched), how)
  }
})

test('a launch refused after its worktree was prepared is uncertain and keeps its dispatch; its sibling is released', async () => {
  const o = team()
  startRun(o, 1)
  const control = createControl()
  const f = scripted(o, t => t.job === 'plan' ? planReply() : null)
  const runTurn: EngineDeps['runTurn'] = async (persona, prompt, opts, current, observer) => {
    if (opts?.task && !opts.task.fix) {
      // The driver prepared a worktree for the launch, then saw the pause before starting the agent.
      opts.task.workspace = { path: '/w/' + opts.task.key, branch: 'mango/' + opts.task.key, base: 'a'.repeat(40) } as PhaseTask['workspace']
      control.pause()
      return { status: 'stopped', text: '', notStarted: true }
    }
    return f.runTurn(persona, prompt, opts, current, observer)
  }
  assert.deepEqual(await drive(o, { runTurn, save() {}, control }), { kind: 'paused', by: 'person' })
  // The first member's driver prepared a worktree: uncertain, so its dispatch, worktree and start time stay.
  const api = task(o, 'api')
  assert.equal(api.status, 'pending')
  assert.ok(api.dispatch)
  assert.ok(api.workspace)
  assert.equal(typeof api.startedAt, 'number')
  // The second member was refused by the engine before its driver was asked: released on its own.
  neverLaunched(task(o, 'ui'))
  assert.notEqual(o.phases[0]!.status, 'pending')
})

test('a legacy run (no format) is untouched by the release', async () => {
  const o = team()
  delete o.format
  startRun(o, 1)
  const control = createControl()
  const f = scripted(o, t => {
    if (t.job === 'plan') return block('mango-plan', { phases: PHASES })
    if (t.job === 'assign') return block('mango-tasks', { tasks: graph(t.persona === 'lead' ? 0 : 0) })
    return null
  })
  let fired = 0
  const end = await drive(o, {
    runTurn: async (...args) => {
      if (working(o) && args[2]?.task === undefined && mockJobOf(args[1]) === 'work' && !fired++) control.pause()
      return f.runTurn(...args)
    },
    save() {}, control,
  })
  assert.equal(end.kind, 'paused')
  // Legacy tasks carry no dispatch either way; pausing just leaves them pending for Resume.
  assert.ok(o.phases.flatMap(p => p.tasks ?? []).every(t => t.status !== 'working'))
})
