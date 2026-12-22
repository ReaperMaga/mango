/**
 * Managed delivery (`utils/orchestrationWorkflow.ts`) under a driver that waits before it mutates: the process-local
 * `authorize` given with every checkout, publish, PR creation and merge is read again after the driver's own wait, so a
 * Pause, Stop, lost ownership, the person's message, a pending decision or a changed policy, plan or phase in that wait
 * leaves GitHub and the checkout untouched. Also: a revision that keeps its verified head, foreign commits, two managed
 * phases added by the last allowed check (withheld, then recovered in order) and the one-use manual recheck.
 *
 *   node --test tests/runManagedRecovery.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import { phaseIssue, taskIssue, type IssueThread, type TrackerDeps } from '../app/utils/orchestrationTracker.ts'
import type { Workflow, WorkflowAction } from '../app/utils/orchestrationWorkflow.ts'
import { mockRepository } from '../app/utils/mockWorkflow.ts'
import { addMessage, canRecheck, newOrchestration, newPersona, nextJob, normalizeOrchestration, requestRecheck, resume, startRun } from '../app/utils/orchestration.ts'
import { answerDecision, ask } from '../app/utils/runDecisions.ts'
import { createControl, drive, type Control, type EngineDeps, type TurnResult } from '../app/utils/orchestrationEngine.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { runOutcome } from '../app/utils/runFacts.ts'

const D = { agent: 'claude' as const, model: 'opus', effort: 'high' }
const GOAL = [
  'Build the Discord Bot.',
  'Create GitHub Issues before committing changes.',
  'Divide all work into individual issues.',
  'Commit and push all completed changes.',
  'Always create Pull Requests.',
  'Automatically merge PRs.',
].join('\n')
const MUTATIONS = ['checkout', 'publish', 'open', 'merge'] as const
type Mutation = typeof MUTATIONS[number]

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
    async comment(n, body) { issues.get(n)!.comments.push({ author: 'you', association: 'OWNER', body, createdAt: '' }) },
    async close(n) { issues.get(n)!.state = 'closed' },
    async edit(n, body) { issues.get(n)!.body = body },
    async read(n) { return JSON.parse(JSON.stringify(issues.get(n))) },
  }
  return { issues, deps }
}

/**
 * A lead, one worker and one reviewer delivering through the simulated repository. `wait` runs inside the driver
 * between a mutation's request and its `authorize`, as a real driver's queue or refresh would.
 */
function managed(goal = GOAL) {
  const o = newOrchestration('/p', { ...D, mode: 'auto' }, 1000)
  o.goal = goal
  o.personas[0]!.id = 'lead'
  o.personas.push({ ...newPersona('worker', D, 'builder'), id: 'w0', name: 'Worker 0' })
  o.personas.push({ ...newPersona('reviewer', D), id: 'r0', name: 'Reviewer 0', focus: 'things' })
  o.settings.commit = false
  // A revision needs a fresh review within the same limit; leave room for one.
  o.settings.reviewRounds = 4
  startRun(o)
  if (o.tracker) o.tracker.repo = 'you/p'
  const gh = fakeGithub()
  const git = mockRepository()
  const requested: WorkflowAction['kind'][] = []
  const performed: WorkflowAction['kind'][] = []
  const unauthorized: WorkflowAction['kind'][] = []
  const state = { owns: true, wait: undefined as undefined | ((action: WorkflowAction) => Promise<void> | void) }
  const workflow: Workflow = async (repo, action, authorize) => {
    requested.push(action.kind)
    if ((MUTATIONS as readonly string[]).includes(action.kind)) {
      if (!authorize) unauthorized.push(action.kind)
      await new Promise(r => setTimeout(r, 1))
      await state.wait?.(action)
      authorize?.()
      performed.push(action.kind)
    }
    return git.run(repo ?? null, action)
  }
  const control = createControl()
  const turns: string[] = []
  const reply = { build: undefined as undefined | ((prompt: string) => TurnResult | null), check: undefined as undefined | ((n: number) => TurnResult | null) }
  let checks = 0
  const runTurn: EngineDeps['runTurn'] = async (_persona, prompt) => {
    const job = mockJobOf(prompt)
    turns.push(job ?? '')
    await new Promise(r => setTimeout(r, 0))
    if (job === 'check') {
      const scripted = reply.check?.(++checks)
      if (scripted) return scripted
    }
    if (job === 'build') {
      const scripted = reply.build?.(prompt)
      if (scripted) return scripted
    }
    if ((job === 'build' || job === 'fix' && !mockTeamReply(prompt)?.includes('mango-fixes')) && o.settings.commit) git.commit()
    return { status: 'done', text: mockTeamReply(prompt) ?? 'ok' }
  }
  const engine = (control: Control): EngineDeps => ({
    control, save() {}, runTurn, tracker: gh.deps, workflow, owns: () => state.owns,
  })
  return { o, gh, git, requested, performed, unauthorized, state, control, engine, turns, reply }
}

const count = (list: string[], kind: string) => list.filter(k => k === kind).length
const checkReply = (complete: boolean, phases: { title: string; goal: string }[] = []): TurnResult =>
  ({ status: 'done', text: '```mango-check\n' + JSON.stringify({ complete, phases }) + '\n```' })
const followUp = (n: number) => ({ title: 'Follow up ' + n, goal: 'Check the UI ' + n, issueTitle: 'fix: improve UI ' + n, checks: ['Focus works'] })

test('positive control: every mutation is authorized again after the driver waits, and the run is delivered', async () => {
  const m = managed()
  let calls = 0
  m.state.wait = () => { calls++ }
  const end = await drive(m.o, m.engine(m.control))
  assert.equal(end.kind, 'done', m.o.note)
  assert.deepEqual(m.unauthorized, [])
  for (const kind of ['publish', 'open', 'merge'] as const) assert.equal(count(m.performed, kind), 4, kind)
  assert.equal(count(m.performed, 'checkout'), 4)
  assert.equal(calls, m.performed.length)
  assert.ok(m.o.phases.every(p => p.delivery?.merged && p.delivery.pushed === p.delivery.head))
})

/** What changes while the driver waits on the mutation. */
const interferences: Record<string, (m: ReturnType<typeof managed>) => void> = {
  pause: m => m.control.pause(),
  stop: m => m.control.stop(),
  'ownership lost': m => { m.state.owns = false },
  'a message': m => { assert.ok(addMessage(m.o, 'Please check the README')) },
  'a pending decision': m => { ask(m.o, { kind: 'closure', revision: 99, question: 'Approve?' }, Date.now()) },
  'a changed policy': m => { m.o.policy = { ...m.o.policy!, merge: false } },
  'a changed plan': m => { m.o.plan = { revision: (m.o.plan?.revision ?? 0) + 7, approved: (m.o.plan?.revision ?? 0) + 7, history: [] } },
  'a changed phase': m => { const p = m.o.phases.find(p => p.status !== 'done')!; p.revision = (p.revision ?? 0) + 1 },
}

for (const kind of MUTATIONS) {
  for (const [name, interfere] of Object.entries(interferences)) {
    test(`${name} while the driver waits on ${kind}: nothing is mutated`, async () => {
      const m = managed()
      let fired = false
      m.state.wait = action => {
        if (action.kind !== kind || fired) return
        fired = true
        interfere(m)
      }
      const before = () => m.performed.filter(k => k === kind).length
      const end = await drive(m.o, m.engine(m.control))
      assert.ok(fired, 'the mutation was requested')
      assert.notEqual(end.kind, 'done')
      // The interfered request is the last one of its kind and never reached the repository.
      assert.equal(before(), count(m.requested, kind) - 1, m.o.note)
      assert.equal(end.kind, name === 'stop' ? 'stopped' : 'paused')
      if (name === 'pause') assert.deepEqual(end, { kind: 'paused', by: 'person' })
      if (kind !== 'checkout') assert.ok(m.o.phases.every(p => p.status !== 'done' || p.delivery?.merged), 'no phase closed without delivery')
    })
  }
}

test('restart after an interrupted mutation goes on without duplicates, once ownership and control return', async () => {
  for (const kind of MUTATIONS) {
    for (const name of ['pause', 'stop', 'ownership lost', 'a message']) {
      const m = managed()
      let fired = false
      m.state.wait = action => {
        if (action.kind !== kind || fired) return
        fired = true
        interferences[name]!(m)
      }
      await drive(m.o, m.engine(m.control))
      const saved = normalizeOrchestration(JSON.parse(JSON.stringify(m.o)))!
      resume(saved)
      m.state.owns = true
      m.state.wait = undefined
      const again = { ...m.engine(createControl()) }
      // The restarted process reads the saved record: the same repository, a new engine.
      const end = await drive(saved, again)
      assert.equal(end.kind, 'done', `${kind} / ${name}: ${saved.note}`)
      for (const k of ['publish', 'open', 'merge'] as const) assert.equal(count(m.performed, k), 4, `${kind} / ${name}: ${k}`)
      assert.equal(count(m.performed, 'checkout'), 4)
      if (name === 'a message') assert.ok(saved.messages?.every(x => x.answered))
    }
  }
})

test('a managed implementation is pinned before sign-off even with no reviewers', async () => {
  const m = managed()
  m.o.personas = m.o.personas.filter(p => p.role !== 'reviewer')
  m.o.settings.reviewRounds = 0
  m.o.settings.signOff = true
  assert.equal((await drive(m.o, m.engine(m.control))).kind, 'paused')
  const decision = m.o.decisions!.find(d => d.status === 'pending' && d.kind === 'closure')!
  assert.ok(decision, m.o.note)
  assert.ok(m.o.phases[0]!.delivery?.head, 'the completed build must have a verified head')
  assert.ok(answerDecision(m.o, decision.id, decision.revision, 'Rename the button', 'changes'))
  const back = normalizeOrchestration(JSON.parse(JSON.stringify(m.o)))!
  resume(back)
  assert.equal((await drive(back, m.engine(createControl()))).kind, 'paused')
  assert.ok(back.decisions?.some(d => d.status === 'pending' && d.kind === 'closure'), back.note)
  assert.equal(count(m.turns, 'build'), 2)
  assert.equal(count(m.performed, 'publish'), 0)
})

test('a revision at sign-off may keep the verified head; a foreign commit after review is never published', async () => {
  const m = managed(GOAL.replace('\nAutomatically merge PRs.', ''))
  m.o.settings.signOff = true
  let rewrites = 0
  m.reply.build = prompt => /Apply the requested changes/.test(prompt) ? { status: 'done', text: 'Kept the verified implementation; nothing to change.' } : null
  for (let guard = 0; guard < 20 && m.o.status !== 'done'; guard++) {
    const end = await drive(m.o, m.engine(createControl()))
    if (end.kind === 'done') break
    const d = m.o.decisions?.find(x => x.status === 'pending' && x.kind === 'closure')
    assert.ok(d, m.o.note)
    // The first sign-off asks for a rewrite the lead answers without a new commit.
    assert.ok(answerDecision(m.o, d.id, d.revision, rewrites ? 'Looks right' : 'Rename the button', rewrites ? 'approve' : 'changes'))
    rewrites++
    resume(m.o)
  }
  assert.equal(m.o.status, 'done', m.o.note)
  assert.ok(m.o.phases.every(p => p.delivery?.pull && p.delivery.pushed === p.delivery.head))

  // A commit after the approving review is not the reviewed head: the close stops before publishing it.
  const f = managed(GOAL.replace('\nAutomatically merge PRs.', ''))
  f.state.wait = action => { if (action.kind === 'publish') assert.fail('A foreign commit must not be published') }
  const runTurn = f.engine(f.control).runTurn
  let foreign = false
  const end = await drive(f.o, { ...f.engine(f.control), async runTurn(persona, prompt, ...rest) {
    const r = await runTurn(persona, prompt, ...rest)
    if (mockJobOf(prompt) === 'review' && r.status === 'done' && /"verdict":\s*"approve"/.test(r.text) && !foreign) { foreign = true; f.git.commit() }
    return r
  } })
  assert.ok(foreign)
  assert.equal(end.kind, 'paused')
  assert.match(f.o.note!, /reviewed commit changed/)
  assert.equal(f.o.phases[0]!.delivery?.pushed, undefined)
})

for (const reviews of [true, false]) test('last-check batch waits for revised goal and delivers in order ' + (reviews ? 'with reviews' : 'without reviewers'), async () => {
  const m = managed()
  if (!reviews) {
    m.o.personas = m.o.personas.filter(p => p.role !== 'reviewer')
    m.o.settings.reviewRounds = 0
  }
  m.reply.check = n => n === 1 ? checkReply(false, [followUp(1)]) : n === 2 ? checkReply(false, [followUp(2), followUp(3)]) : null
  const end = await drive(m.o, m.engine(m.control))
  assert.equal(end.kind, 'paused', m.o.note)
  assert.equal(m.o.checks, 2)
  assert.equal(m.o.outcome?.kind, 'incomplete')
  assert.equal(m.o.outcome?.reason, 'checkLimit')
  assert.equal(runOutcome(normalizeOrchestration(JSON.parse(JSON.stringify(m.o)))!), 'incomplete')
  assert.equal(m.o.phases.length, 7)
  const [first, second] = m.o.phases.slice(-2)
  // The first implementation is ready but held before publication. The second waits behind it.
  assert.ok(first!.delivery?.head)
  assert.equal(first!.delivery?.pushed, undefined)
  assert.equal(first!.delivery?.pull, undefined)
  assert.equal(second!.status, 'pending')
  assert.equal(second!.delivery, undefined)
  assert.equal(nextJob(m.o).kind, 'hold')
  assert.match(m.o.note ?? '', /last allowed check/)
  for (const kind of ['publish', 'open', 'merge'] as const) assert.equal(count(m.performed, kind), 5, kind)
  assert.equal(m.gh.issues.get(m.o.tracker!.issue!.number)!.state, 'open')

  // Resume alone buys nothing: the same explicit hold, no new check, no publication.
  const turns = m.turns.length
  resume(m.o)
  assert.equal((await drive(m.o, m.engine(createControl()))).kind, 'paused')
  assert.equal(m.turns.length, turns)
  assert.equal(count(m.performed, 'publish'), 5)

  // The bounded recovery: a revised goal starts a new cycle; both phases deliver in order, stacked on the previous one.
  m.reply.check = () => null
  assert.ok(addMessage(m.o, GOAL + '\nAlso keep focus visible.', { goal: true }))
  const back = normalizeOrchestration(JSON.parse(JSON.stringify(m.o)))!
  resume(back)
  assert.equal((await drive(back, m.engine(createControl()))).kind, 'done', back.note)
  const [a, b] = back.phases.slice(-2)
  assert.ok(a!.delivery?.merged && b!.delivery?.merged)
  assert.ok(a!.delivery!.pull!.number < b!.delivery!.pull!.number)
  for (const kind of ['publish', 'open', 'merge'] as const) assert.equal(count(m.performed, kind), 7, kind)
})

test('a manual recheck is spent once, even when delivery is interrupted after it passed', async () => {
  const m = managed()
  m.reply.check = n => n === 1 ? checkReply(false) : null
  assert.equal((await drive(m.o, m.engine(m.control))).kind, 'paused')
  assert.equal(m.o.lastCheck, 'stuck')
  assert.ok(canRecheck(m.o), m.o.note)
  assert.ok(requestRecheck(m.o))
  assert.equal(canRecheck(m.o), false, 'one request at a time')
  resume(m.o)
  // The recheck passes; the final audit is interrupted by Pause while the driver reads the checkout.
  const control = createControl()
  const engine = m.engine(control)
  const workflow = engine.workflow!
  let paused = false
  const end = await drive(m.o, { ...engine, async workflow(repo, action, authorize) {
    if (action.kind === 'inspect' && m.o.lastCheck === 'complete' && !paused) { paused = true; control.pause() }
    return workflow(repo, action, authorize)
  } })
  assert.ok(paused)
  assert.deepEqual(end, { kind: 'paused', by: 'person' })
  assert.equal(count(m.turns, 'check'), 2)
  assert.equal(m.o.recheckRequested, undefined)
  const back = normalizeOrchestration(JSON.parse(JSON.stringify(m.o)))!
  resume(back)
  assert.equal((await drive(back, m.engine(createControl()))).kind, 'done', back.note)
  assert.equal(count(m.turns, 'check'), 2, 'no second paid check')
})

test('a Plan first run steers and repairs read only until the revised plan is approved', async () => {
  for (const approved of [false, true]) {
    const m = managed()
    m.o.settings.planFirst = true
    await drive(m.o, m.engine(createControl()))
    const plan = m.o.decisions!.find(d => d.kind === 'plan' && d.status === 'pending')!
    assert.ok(answerDecision(m.o, plan.id, plan.revision, '', 'approve'))
    if (!approved) {
      // Steering revised the approved plan: the refreshed revision waits for approval again.
      m.o.plan = { ...m.o.plan!, revision: m.o.plan!.revision + 1, refresh: [m.o.phases[0]!.id] }
    }
    assert.ok(addMessage(m.o, 'Split the bot commands into two phases'))
    assert.equal(nextJob(m.o).kind, 'steer')
    resume(m.o)
    const control = createControl()
    const engine = m.engine(control)
    const seen: Array<{ job: string | null; readOnly: boolean }> = []
    const runTurn = engine.runTurn
    engine.runTurn = async (persona, prompt, opts, ...rest) => {
      seen.push({ job: mockJobOf(prompt), readOnly: !!opts?.readOnly })
      // The first steering reply has no block, so the engine asks once more (the repair), then Pause.
      if (seen.length === 1) return { status: 'done', text: 'Noted.' }
      control.pause()
      return runTurn(persona, prompt, opts, ...rest)
    }
    await drive(m.o, engine)
    assert.equal(seen[0]?.job, 'steer')
    assert.equal(seen.length, 2, JSON.stringify(seen))
    assert.ok(seen.every(s => s.readOnly === !approved), JSON.stringify(seen))
    if (!approved) assert.ok(!m.performed.includes('checkout'))
  }
})

const isTask = (o: Orchestration, title: string) =>
  o.phases.some(p => p.issue && p.tasks?.some(t => taskIssue(o, p, t).title === title && taskIssue(o, p, t).title !== phaseIssue(o, o.phases.indexOf(p)).title))

test('a task issue GitHub accepted without answering is reconnected on Resume, never created twice', async () => {
  for (const answer of ['number', 'wrong number']) {
    const m = managed()
    assert.ok(m.o.policy?.taskIssues, 'the goal asks for one issue per task')
    const create = m.gh.deps.create
    let lost = 0
    m.gh.deps.create = async (title, body, labels) => {
      const ref = await create(title, body, labels)
      // GitHub took the first task issue, then the answer never arrived.
      if (isTask(m.o, title) && !lost) { lost = ref.number; throw new Error('Connection reset') }
      return ref
    }
    await drive(m.o, m.engine(m.control))
    assert.ok(lost, 'a task issue was requested')
    const saved = normalizeOrchestration(JSON.parse(JSON.stringify(m.o)))!
    resume(saved)
    // Resume asks the person instead of creating another one.
    await drive(saved, m.engine(createControl()))
    const tasks = () => saved.phases.flatMap(p => p.tasks ?? [])
    const parts = () => [...m.gh.issues.values()].filter(i => isTask(saved, i.title))
    assert.equal(parts().length, 1, 'no duplicate task issue')
    const d = saved.decisions!.find(x => x.kind === 'publication' && x.status === 'pending')
    assert.ok(d, 'the person is asked which issue it was')
    if (answer === 'wrong number') {
      assert.ok(answerDecision(saved, d.id, d.revision, '#1', 'answer'))
      resume(saved)
      await drive(saved, m.engine(createControl()))
      assert.equal(parts().length, 1, 'a foreign issue is not taken and nothing is created')
      assert.ok(saved.decisions!.some(x => x.kind === 'publication' && x.status === 'pending'))
      continue
    }
    assert.ok(answerDecision(saved, d.id, d.revision, '#' + lost, 'answer'))
    resume(saved)
    const end = await drive(saved, m.engine(createControl()))
    assert.equal(end.kind, 'done', saved.note)
    assert.ok(tasks().some(t => t.issue?.number === lost), 'the accepted issue belongs to its task')
    const numbers = tasks().flatMap(t => t.issue ? [t.issue.number] : [])
    assert.equal(new Set(numbers).size, numbers.length)
    assert.equal(parts().length, numbers.length, 'every task issue belongs to exactly one task')
  }
})

/**
 * Disclosed cost (finding f-mxy0hjd2wum5): with commits on and no review, the engine inspects the checkout right after the
 * build reply to pin the lead's commit, and beforeJob(close) inspects it again just before publication. The second read
 * is not reused: the person may change the checkout in between, and it is the last check before a push. One extra
 * inspection per phase: a few local Git calls, or one SSH round trip in a remote project.
 */
test('cost: a managed phase with commits and no review inspects the checkout once more, to pin the build commit', async () => {
  const m = managed()
  m.o.personas = m.o.personas.filter(p => p.role !== 'reviewer')
  m.o.settings.reviewRounds = 0
  const timeline: string[] = []
  const turn = m.engine(m.control)
  const workflow = turn.workflow!
  const runTurn = turn.runTurn
  turn.runTurn = async (...args) => { const out = await runTurn(...args); timeline.push('turn ' + m.turns.at(-1)); return out }
  turn.workflow = async (repo, action, authorize) => {
    if (action.kind === 'inspect') timeline.push('inspect')
    return workflow(repo, action, authorize)
  }
  assert.equal((await drive(m.o, turn)).kind, 'done', m.o.note)
  assert.equal(m.o.settings.commit, true)
  assert.ok(m.o.phases.every(p => p.delivery?.head && p.delivery.round === 0), 'every build commit is pinned')
  // Inspections after each build reply, up to the next turn: the pin and the close check, then the next phase's
  // two reads around its branch checkout. The last phase has only the pin and the close check.
  const after = timeline.flatMap((x, i) => x === 'turn build'
    ? [timeline.slice(i + 1).findIndex(y => y.startsWith('turn '))].map(n => timeline.slice(i + 1, i + 1 + n).length) : [])
  assert.deepEqual(after, [4, 4, 4, 2])
  assert.equal(timeline.filter(x => x === 'inspect').length, 26)
})
