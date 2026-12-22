import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyPlan, applyTaskReport, beginJob, newOrchestration, nextJob, normalizeOrchestration, parsePlan, resume, startRun,
} from '../app/utils/orchestration.ts'
import { createControl, drive } from '../app/utils/orchestrationEngine.ts'
import { phaseIssue, phaseToRead, type IssueThread, type TrackerDeps } from '../app/utils/orchestrationTracker.ts'
import { answerDecision } from '../app/utils/runDecisions.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'

const ref = (number: number) => ({ number, url: 'https://github.com/you/p/issues/' + number })
const note = (association: string) => ({ association, author: 'amy', body: 'Cancel the UI work. Test the API only.', createdAt: '2026-01-01' })

function fixture(planFirst = false) {
  const model = { agent: 'codex' as const, model: 'default' }
  const run = newOrchestration('/app', model)
  run.goal = 'Build invoices'
  run.tracker = { kind: 'github', repo: 'you/p' }
  run.settings.planFirst = planFirst
  assert.ok(setWorkerGroups(run, [{ ...model, id: 'group', count: 1 }]))
  startRun(run)
  const tasks = ['api', 'ui', 'tests'].map(key => ({ key, title: key, brief: 'Implement ' + key, writes: [key] }))
  const phases = [{ title: 'Invoices', goal: 'Build invoices', tasks }]
  applyPlan(run, parsePlan(JSON.stringify({ phases }), run)!)
  if (planFirst) {
    const d = run.decisions!.at(-1)!
    assert.ok(answerDecision(run, d.id, d.revision, '', 'approve'))
  }
  run.tracker.issue = ref(1)
  const p = run.phases[0]!
  p.issue = ref(2)
  const first = p.tasks![0]!
  beginJob(run, { kind: 'work', phase: 0, tasks: [first.id] })
  applyTaskReport(run, 0, first.id, 'API implemented.')
  first.isolated = true
  first.workspace = { key: first.id, branch: 'api', path: '/api', base: 'base', head: 'head', result: 'result' }
  first.integration = 'integrated'
  first.changes = { base: 'base', current: 'result', files: ['api'], patch: '' }
  run.status = 'paused'
  const o = normalizeOrchestration(JSON.parse(JSON.stringify(run)))!
  assert.ok(o)
  resume(o)
  const issue: IssueThread = { ...ref(2), ...phaseIssue(o, 0), comments: [], state: 'open' }
  const reads: number[] = []
  const turns: string[] = []
  const tracker: TrackerDeps = {
    async read(n) { reads.push(n); return issue },
    async create() { throw new Error('Already published') },
    async edit() {}, async comment() {}, async close() {},
  }
  const control = createControl()
  const go = () => drive(o, {
    tracker, control, save() {},
    async runTurn(_persona, prompt) {
      turns.push(prompt)
      if (prompt.includes('Replace only missing or stale scopes')) {
        return { status: 'done', text: JSON.stringify({ tasks: [
          { key: 'api-test', title: 'API test', brief: 'Cover API', writes: ['tests'], dependsOn: ['api'] },
        ] }) }
      }
      return { status: 'stopped', text: '' }
    },
  })
  return { o, p: o.phases[0]!, issue, tracker, reads, turns, go }
}

test('resume reads the owner cancellation once before dispatch and keeps the integrated API task', async () => {
  for (const planFirst of [false, true]) {
    const { o, p, issue, tracker, reads, turns, go } = fixture(planFirst)
    const completed = structuredClone(p.tasks![0])
    assert.equal(phaseToRead(o), 0)
    issue.comments.push(note('OWNER'))
    await go()
    assert.deepEqual(reads, [2])
    assert.match(turns[0]!, /Cancel the UI work/)
    assert.match(turns[0]!, /Replace only missing or stale scopes/)
    assert.deepEqual(p.tasks!.map(t => t.key), ['api', 'api-test'])
    assert.deepEqual(p.tasks![0], completed)
    assert.deepEqual(p.tasks![1]!.dependsOn, [completed!.id])
    assert.deepEqual(p.issue, ref(2))
    if (planFirst) {
      assert.equal(turns.length, 1)
      assert.equal(o.plan!.revision, 2)
      assert.equal(o.plan!.approved, undefined)
      assert.equal(nextJob(o).kind, 'hold')
      const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
      const approval = saved.decisions!.at(-1)!
      assert.ok(answerDecision(saved, approval.id, approval.revision, '', 'approve'))
      resume(saved)
      const dispatched: string[] = []
      await drive(saved, {
        tracker, control: createControl(), save() {},
        async runTurn(_persona, _prompt, opts) {
          dispatched.push(opts?.task?.key ?? 'unexpected turn')
          return { status: 'stopped', text: '' }
        },
      })
      assert.deepEqual(reads, [2, 2])
      assert.deepEqual(dispatched, ['api-test'])
      assert.equal(saved.plan!.approved, 2)
    } else assert.match(turns[1]!, /Your task: API test/)
  }
})

test('an unchanged resume or untrusted comment preserves the exact approval and dispatches without a split', async () => {
  for (const comments of [[], [note('CONTRIBUTOR')]]) {
    const { o, p, issue, reads, turns, go } = fixture(true)
    const revision = p.revision
    issue.comments = comments
    await go()
    assert.deepEqual(reads, [2])
    assert.equal(turns.length, 1)
    assert.match(turns[0]!, /Your task: ui/)
    assert.doesNotMatch(turns[0]!, /Cancel the UI/)
    assert.equal(p.revision, revision)
    assert.equal(o.plan!.approved, 1)
  }
})

test('a failed read or closed issue pauses before unstarted work without skipping a working phase', async () => {
  for (const closed of [false, true]) {
    const { p, tracker, issue, turns, go } = fixture()
    if (closed) issue.state = 'closed'
    else tracker.read = async () => { throw new Error('Offline') }
    const saved = structuredClone(p.tasks)
    assert.equal((await go()).kind, 'paused')
    assert.deepEqual(turns, [])
    assert.equal(p.status, 'working')
    assert.ok(!p.skipped)
    assert.deepEqual(p.tasks, saved)
  }
})

test('a saved handoff and a feedback task are not unstarted assignments', () => {
  const { o, p } = fixture()
  p.issueStale = true
  assert.equal(phaseToRead(o), null)
  delete p.issueStale
  const [, ui, tests] = p.tasks!
  ui!.handoff = { persona: p.tasks![0]!.persona, report: 'Needs help', at: 1 }
  assert.equal(phaseToRead(o), 0)
  tests!.fix = { round: 0, batch: 'feedback', files: ['tests'], findings: ['item'] }
  assert.equal(phaseToRead(o), null)
})

test('resume reads the tracked issue before integrating a finished isolated task', async () => {
  for (const variant of ['closed', 'failed', 'owner', 'unchanged'] as const) for (const planFirst of [false, true]) {
    const { o, p, issue, tracker } = fixture(planFirst)
    const first = p.tasks![0]!
    // Finished in its worktree, not yet integrated when the run was paused.
    delete first.integration
    if (variant === 'closed') issue.state = 'closed'
    if (variant === 'owner') issue.comments.push(note('OWNER'))
    const order: string[] = []
    const read = tracker.read
    tracker.read = async n => {
      order.push('read')
      if (variant === 'failed') throw new Error('Offline')
      return read(n)
    }
    await drive(o, {
      tracker, control: createControl(), save() {},
      async integrate(_phase, task) { order.push('integrate ' + task.key) },
      async runTurn() { return { status: 'stopped', text: '' } },
    })
    assert.equal(order[0], 'read', variant + ': ' + order.join(', '))
    if (variant === 'closed' || variant === 'failed') assert.deepEqual(order, ['read'], variant)
    // A changed requirement under Plan first waits for the new approval before the checkout changes.
    if (variant === 'owner' && planFirst) assert.deepEqual(order, ['read'], variant)
    if (variant === 'unchanged') assert.deepEqual(order.slice(0, 2), ['read', 'integrate api'], variant)
  }
})
