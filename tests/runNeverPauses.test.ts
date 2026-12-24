/**
 * "Keep going without me" never pauses by itself (`utils/runUnattended.ts`): every place that used to hold a run for the
 * person, with a simulated team, git and GitHub. The person's Pause and Stop are the only ends besides "done".
 *
 *   node --test tests/runNeverPauses.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import type { IssueThread, TrackerDeps } from '../app/utils/orchestrationTracker.ts'
import type { WorkflowAction } from '../app/utils/orchestrationWorkflow.ts'
import { mockRepository } from '../app/utils/mockWorkflow.ts'
import { addMessage, applyPlan, newOrchestration, newPersona, normalizeOrchestration, resume, startRun } from '../app/utils/orchestration.ts'
import { createControl, drive, type EngineDeps, type TurnResult } from '../app/utils/orchestrationEngine.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { managed } from '../app/utils/executionPolicy.ts'
import { runOutcome } from '../app/utils/runFacts.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'
import { LONG_WAITS } from '../app/utils/runUnattended.ts'

const model = { agent: 'codex' as const, model: 'default' }
const DELIVER = 'Always create pull requests.'
const block = (tag: string, value: unknown) => '```mango-' + tag + '\n' + JSON.stringify(value) + '\n```'
const reload = (o: Orchestration) => normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
const failed = (error: string): TurnResult => ({ status: 'error', text: '', error })

function world(goal = 'Improve sign-in', phases = 2, reviewers = 1, workers = 0, settings: Partial<Orchestration['settings']> = {}) {
  const o = newOrchestration('/p', { ...model, mode: 'auto' }, 1000)
  o.goal = goal
  for (let i = 0; i < reviewers; i++) o.personas.push({ ...newPersona('reviewer', model), id: 'r' + i, name: 'R' + i, focus: 'x' })
  if (workers) assert.ok(setWorkerGroups(o, [{ ...model, count: workers, id: 'group' }]))
  Object.assign(o.settings, { unattended: true, commit: true }, settings)
  startRun(o)
  applyPlan(o, { phases: Array.from({ length: phases }, (_, i) => ({ title: 'Phase ' + (i + 1), goal: 'Goal ' + (i + 1) })) })
  const git = mockRepository()
  const issues = new Map<number, IssueThread>()
  const calls: WorkflowAction[] = []
  const waits: number[] = []
  const jobs: string[] = []
  const seen = new Set<string>()
  const control = createControl()
  let clock = 10_000
  const w = {
    o, git, issues, calls, waits, jobs, seen, control, dirty: false,
    /** Each may throw, or answer in place of the simulated one. */
    onAction: undefined as undefined | ((a: WorkflowAction) => unknown),
    onCreate: undefined as undefined | ((n: number) => 'lost' | 'refused' | void),
    onTurn: undefined as undefined | ((id: string, prompt: string) => TurnResult | null | void),
    onIntegrate: undefined as undefined | (() => void),
    creates: 0,
  }
  const tracker: TrackerDeps = {
    async create(title, body) {
      const how = w.onCreate?.(++w.creates)
      if (how === 'refused') throw new Error('the connection was closed')
      const number = issues.size + 1
      const url = `https://github.com/you/p/issues/${number}`
      issues.set(number, { number, url, title, body, state: 'open', comments: [] })
      if (how === 'lost') throw new Error('the connection was closed')
      return { number, url }
    },
    async comment(n, body) { issues.get(n)!.comments.push({ author: 'you', association: 'OWNER', body, createdAt: '' }) },
    async close(n) { issues.get(n)!.state = 'closed' },
    async edit(n, body, title) { Object.assign(issues.get(n)!, { body, ...(title ? { title } : {}) }) },
    async read(n) { return structuredClone(issues.get(n)!) },
    async find(marker) {
      const i = [...issues.values()].findLast(x => x.body.includes(marker))
      return i ? { number: i.number, url: i.url } : null
    },
  }
  const deps: EngineDeps = {
    control,
    now: () => ++clock,
    async sleep(ms) { if (o.decisions?.some(d => d.status === 'pending')) seen.add('waits on the person'); waits.push(ms); clock += ms; if (waits.length >= 60) control.stop() },
    save() { seen.add(o.decisions?.some(d => d.status === 'pending') ? 'pending' : o.status) },
    tracker,
    connect: async () => 'you/p',
    async integrate() { w.onIntegrate?.() },
    async workflow(repo, action, authorize) {
      calls.push(action)
      authorize?.()
      const answer = w.onAction?.(action)
      if (answer !== undefined) return answer
      if (action.kind === 'inspect') return { ...(git.run(repo ?? null, action) as object), dirty: w.dirty }
      return git.run(repo ?? null, action)
    },
    async runTurn(id, prompt) {
      const job = mockJobOf(prompt) ?? '?'
      jobs.push(job)
      const scripted = w.onTurn?.(id, prompt)
      if (scripted) return scripted
      if (job === 'build' || job === 'fix') git.commit()
      return { status: 'done', text: mockTeamReply(prompt) ?? 'ok' }
    },
  }
  const go = () => drive(o, deps)
  /** It ended by itself and nobody ever saw it paused or asking on the way. */
  const quiet = () => {
    seen.delete('running'); seen.delete('done')
    assert.deepEqual([...seen], [])
    assert.equal(o.status, 'done', o.note)
    assert.equal(reload(o).status, 'done')
  }
  return Object.assign(w, { deps, go, quiet, of: (kind: WorkflowAction['kind']) => calls.filter(a => a.kind === kind) })
}

test('pull requests asked for in the middle of a phase deliver it and everything before it', async () => {
  const w = world('Improve sign-in', 3)
  let asked = false
  w.onTurn = (_, prompt) => {
    if (!asked && mockJobOf(prompt) === 'build' && w.o.phases[0]!.status === 'done') {
      asked = true
      addMessage(w.o, DELIVER)
      assert.ok(managed(w.o))
    }
  }
  assert.equal((await w.go()).kind, 'done', w.o.note)
  w.quiet()
  const [first, second, third] = w.o.phases
  assert.ok(first!.undelivered && !first!.delivery, 'the finished phase has no branch of its own')
  assert.ok(second!.undelivered && second!.delivery?.pull, 'the one under way gets it, once committed')
  // Made where the work is, so nothing before it is left out, and aimed at the default branch.
  const made = w.of('checkout')[0] as Extract<WorkflowAction, { kind: 'checkout' }>
  assert.deepEqual([made.fetch, made.base, made.start], [false, 'main', second!.delivery!.start])
  assert.notEqual(made.start, 'a'.repeat(40), 'not the commit the run began on')
  assert.ok(third!.delivery?.pull && !third!.undelivered)
  assert.equal(third!.delivery!.base, second!.delivery!.branch)
  assert.equal(runOutcome(w.o), 'complete')
  assert.equal(w.of('open').length, 2)
  assert.ok([...w.issues.values()].every(i => i.state === 'closed'))
  assert.ok(reload(w.o).phases[0]!.undelivered)
})

test('asked for once every phase is done, all of it goes out on one branch', async () => {
  const w = world('Improve sign-in', 2)
  let asked = false
  w.onTurn = (_, prompt) => { if (!asked && mockJobOf(prompt) === 'check') { asked = true; addMessage(w.o, DELIVER) } }
  assert.equal((await w.go()).kind, 'done', w.o.note)
  w.quiet()
  assert.equal(w.of('open').length, 1)
  assert.ok(w.o.phases[1]!.delivery?.pull)
})

test('a check that stays red: the lead tries, then the pull request stays open and unmerged and the run goes on', async () => {
  const w = world(DELIVER + '\nCI must pass.\nAutomatically merge the PRs.', 2, 0)
  w.git.checks(head => ({ total_count: 1, check_runs: [{ head_sha: head, name: 'build', status: 'completed', conclusion: w.o.phases[0]!.status === 'done' ? 'success' : 'failure' }] }))
  assert.equal((await w.go()).kind, 'done', w.o.note)
  w.quiet()
  assert.match(w.o.phases[0]!.waived!, /GitHub checks failed/)
  assert.ok(w.o.phases[0]!.delivery?.pull && !w.o.phases[0]!.delivery.merged)
  // A fix goes onto the branch that is already there, only from the commit this run left it at.
  const pushes = w.of('publish') as Extract<WorkflowAction, { kind: 'publish' }>[]
  assert.ok(pushes.length > 2)
  assert.deepEqual(pushes.slice(1, 3).map(p => p.previous), pushes.slice(0, 2).map(p => p.head))
  // The next phase stacks on it and is proven, so it may be merged into it.
  assert.equal(w.o.phases[1]!.delivery!.base, w.o.phases[0]!.delivery!.branch)
  assert.equal(w.of('merge').length, 1)
  assert.equal(runOutcome(w.o), 'exceptions')
})

test('GitHub out of reach: waited for, and when it never returns the work goes on without it', async () => {
  const back = world(DELIVER, 1)
  let down = 6
  back.onAction = a => { if (a.kind === 'branch' && down-- > 0) throw new Error('Could not resolve host: api.github.com') }
  assert.equal((await back.go()).kind, 'done', back.o.note)
  back.quiet()
  assert.equal(runOutcome(back.o), 'complete')

  const gone = world(DELIVER, 2)
  gone.onAction = a => { if (a.kind !== 'inspect') throw new Error('Could not resolve host: api.github.com') }
  assert.equal((await gone.go()).kind, 'done', gone.o.note)
  gone.quiet()
  assert.ok(gone.waits.includes(LONG_WAITS.at(-1)!))
  assert.match(gone.o.policy!.dropped!, /Could not resolve host/)
  assert.ok(!managed(gone.o) && !managed(reload(gone.o)))
  assert.deepEqual([gone.of('publish').length > 0 && gone.o.phases.some(p => p.delivery?.pull), runOutcome(gone.o)], [false, 'exceptions'])
  // Asking again is a new try.
  addMessage(gone.o, DELIVER)
  assert.ok(managed(gone.o))
})

test('an uncommitted checkout nobody cleans up never stops the work, and nothing of it is published', async () => {
  const w = world(DELIVER, 2)
  w.dirty = true
  assert.equal((await w.go()).kind, 'done', w.o.note)
  w.quiet()
  assert.equal(w.of('publish').length, 0)
  assert.equal(runOutcome(w.o), 'exceptions')
})

test('pull requests of a run that must not push: no turn is spent on what only the person can do', async () => {
  const w = world(DELIVER + '\nDo not push.', 2, 0)
  assert.equal((await w.go()).kind, 'done', w.o.note)
  w.quiet()
  assert.match(w.o.policy!.dropped!, /^Publish feat\/mango-/)
  assert.equal(w.of('publish').length, 0)
  assert.equal(w.jobs.filter(j => j === 'build').length, 2)
})

test('an issue whose answer was lost is found again, never made twice; one that was not made is made', async () => {
  for (const how of ['lost', 'refused'] as const) {
    const w = world(DELIVER, 2)
    w.onCreate = n => n === 1 ? how : undefined
    assert.equal((await w.go()).kind, 'done', w.o.note)
    w.quiet()
    assert.deepEqual([w.issues.size, w.creates], [3, how === 'lost' ? 3 : 4], how)
    assert.equal(new Set([...w.issues.values()].map(i => i.title)).size, 3)
    assert.equal(runOutcome(w.o), 'complete')
  }
  const never = world(DELIVER, 1)
  never.onCreate = () => 'refused'
  assert.equal((await never.go()).kind, 'done', never.o.note)
  never.quiet()
  assert.ok(never.o.policy!.dropped && never.creates < 10, String(never.creates))
})

test('a goal check that never confirms ends the run as unverified and says what is missing', async () => {
  for (const goal of ['Improve sign-in', DELIVER]) for (const adds of [false, true]) {
    const w = world(goal, 1)
    let n = 0
    w.onTurn = (_, prompt) => mockJobOf(prompt) === 'check'
      ? { status: 'done', text: 'Export is missing.\n' + block('check', { complete: false, phases: adds ? [{ title: 'More ' + ++n, goal: 'Add export' }] : [] }) } : null
    assert.equal((await w.go()).kind, 'done', w.o.note)
    w.quiet()
    assert.equal(runOutcome(w.o), 'unverified')
    assert.ok(w.o.outcome!.detail && w.o.summary, JSON.stringify(w.o.outcome))
    // Work only the last allowed check asked for stays an open pull request.
    if (adds && managed(w.o)) assert.ok(w.o.phases.at(-1)!.waived)
  }
})

test('a reviewer that cannot answer leaves the pull request open, never approved', async () => {
  const w = world(DELIVER + '\nAutomatically merge the PRs.', 1, 2)
  w.onTurn = id => id === 'r1' ? failed('model not available') : null
  assert.equal((await w.go()).kind, 'done', w.o.note)
  w.quiet()
  assert.ok(w.o.phases[0]!.waived)
  assert.equal(w.of('merge').length, 0)
  assert.equal(runOutcome(w.o), 'exceptions')
})

test('a new goal after all five review rounds is built all the same, marked as not reviewed', async () => {
  const w = world('Improve sign-in', 1)
  const o = w.o
  w.onTurn = (id, prompt) => {
    if (id !== 'r0' || o.phases[0]!.rounds.length > 5) return null
    if (o.phases[0]!.rounds.length === 5 && !o.messages?.length) addMessage(o, 'Improve sign-out', { goal: true })
    return mockJobOf(prompt) === 'review' ? { status: 'done', text: block('review', { verdict: 'changes', summary: 'No', fixed: [], findings: [{ severity: 'blocker', title: 'Crash ' + o.phases[0]!.rounds.length, detail: 'x' }] }) } : null
  }
  o.settings.reviewRounds = 5
  assert.equal((await w.go()).kind, 'done', o.note)
  w.quiet()
  assert.equal(runOutcome(o) === 'complete', false)
})

test('an error of Mango\'s own is waited out, but a run another computer took is left alone', async () => {
  const w = world()
  const { save } = w.deps
  let throws = 1
  w.deps.save = () => { if (w.jobs.length === 1 && throws-- > 0) throw new Error('boom'); save() }
  assert.equal((await w.go()).kind, 'done', w.o.note)
  w.quiet()

  const taken = world()
  let mine = true
  taken.deps.owns = () => mine
  taken.onTurn = () => { mine = false; return failed('The active driver changed.') }
  assert.equal((await taken.go()).kind, 'paused')
  assert.equal(taken.waits.length, 0)
})

test('whatever fails, in any order, a run ends done once it stops failing, and never pauses before', async () => {
  const errors = ['exit code 1', '429 Too Many Requests', 'Not logged in. Please run /login', 'Prompt is too long']
  const faults = ['Could not resolve host: github.com', 'HTTP 502: Bad gateway', 'The phase checkout changed.', 'Base branch moved. Resume to retry.', 'something new']
  // SEEDS=5000 for a longer look.
  for (let seed = 1; seed <= Number(process.env.SEEDS ?? 150); seed++) {
    let x = seed * 7919
    const chance = (p: number) => { x = (x * 48271) % 2147483647; return x / 2147483647 < p }
    const pick = <T>(list: T[]) => list[Math.floor(((x = (x * 48271) % 2147483647) / 2147483647) * list.length)]!
    const w = world(chance(0.5) ? DELIVER + (chance(0.5) ? '\nCI must pass.' : '') : 'Improve sign-in', 1 + seed % 3, Math.floor(seed / 3) % 3, Math.floor(seed / 9) % 3, {
      planFirst: chance(0.3), signOff: chance(0.3), requireTests: chance(0.3), reviewRounds: 1 + seed % 5,
      workspace: pick(['shared', 'isolated', 'hybrid'] as const),
    })
    let left = 25
    const hit = (p: number) => left > 0 && chance(p) && !!left--
    w.onTurn = (_, prompt) => {
      if (hit(0.1)) addMessage(w.o, chance(0.5) ? DELIVER : 'Also mind the tests.')
      if (hit(0.25)) return failed(pick(errors))
      if (hit(0.1)) return { status: 'done', text: 'No block here.' }
      if (mockJobOf(prompt) === 'check' && hit(0.4)) return { status: 'done', text: block('check', { complete: false, phases: chance(0.5) ? [{ title: 'More', goal: 'More' }] : [] }) }
      if (mockJobOf(prompt) === 'review' && hit(0.3)) return { status: 'done', text: block('review', { verdict: 'changes', summary: 'No', fixed: [], findings: [{ severity: 'blocker', title: 'Crash ' + left, detail: 'x' }] }) }
      return null
    }
    w.onAction = () => { if (hit(0.12)) throw new Error(pick(faults)) }
    w.onIntegrate = () => { if (hit(0.3)) throw new Error('The change does not apply.') }
    w.onCreate = () => hit(0.2) ? pick(['lost', 'refused']) : undefined
    const end = await w.go()
    assert.equal(end.kind, 'done', `seed ${seed}: ${w.o.note} ${JSON.stringify(w.o.unattended)} ${w.jobs.join()}`)
    // A plan or question may show as open for the moment until the turns beside it end.
    w.seen.delete('pending')
    w.quiet()
    const titles = [...w.issues.values()].map(i => i.title + /mango-create-[\w-]+/.exec(i.body)?.[0])
    assert.equal(new Set(titles).size, titles.length, `seed ${seed}`)
  }
})
