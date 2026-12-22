import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import {
  addMessage, applyBuild, applyPlan, applyReview, applyTasks, beginJob,
  newOrchestration, newPersona, nextJob, normalizeOrchestration, parallelWork, parsePlan, parseReviewers, parseTasks,
  resume, startRun, submitReview, validReview, workersOf,
} from '../app/utils/orchestration.ts'
import { drive, createControl, type EngineDeps } from '../app/utils/orchestrationEngine.ts'
import { mockTeamReply } from '../app/utils/mockTeam.ts'
import { answerDecision, closureHolds, confirmFeedback, editPlan, invalidate, recordEvidence } from '../app/utils/runDecisions.ts'
import { convertDraft, setWorkerGroups, suggestedGroups, validateWorkflow, WORKFLOWS } from '../app/utils/runWorkflow.ts'

const model = { agent: 'codex' as const, model: 'default' }
const block = (tag: string, value: unknown) => '```mango-' + tag + '\n' + JSON.stringify(value) + '\n```'
function run(count = 0) {
  const o = newOrchestration('/app', model)
  o.goal = 'Improve sign-in'
  if (count) assert.ok(setWorkerGroups(o, [{ ...model, count, id: 'group' }]))
  return o
}
function restored(o: Orchestration) {
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))
  assert.ok(saved)
  return saved
}
const task = (key: string, dependsOn: string[] = [], writes: string[] = [key]) =>
  ({ key, title: key, brief: 'Do ' + key, writes, dependsOn })
function planned(tasks: ReturnType<typeof task>[], count = 2) {
  const o = run(count)
  startRun(o)
  applyPlan(o, { phases: [{ title: 'Phase', goal: 'Goal' }] })
  applyTasks(o, 0, parseTasks(block('tasks', { tasks }), o)!)
  return o
}
function driver(opts: Partial<EngineDeps> = {}): EngineDeps {
  return { control: createControl(), save() {}, async runTurn(_, prompt) {
    return { status: 'done', text: mockTeamReply(prompt)! }
  }, ...opts }
}

test('general slots are stable, bounded independently of reviewers and converted only on acceptance', () => {
  const o = run()
  for (let i = 0; i < 11; i++) o.personas.push({ ...newPersona('reviewer', model), name: 'R' + i })
  const groups = [{ ...model, id: 'a', count: 3 }, { ...model, id: 'b', count: 5 }]
  assert.ok(setWorkerGroups(o, groups))
  const ids = workersOf(o).map(w => w.id)
  assert.equal(ids.length, 8)
  assert.equal(restored(o).personas.length, 20)
  assert.equal(setWorkerGroups(o, [...groups, { ...model, id: 'c', count: 1 }]), false)
  o.status = 'paused'
  assert.ok(setWorkerGroups(o, groups.map(g => ({ ...g, model: 'future' }))))
  assert.deepEqual(workersOf(o).map(w => w.id), ids)
  assert.equal(parseReviewers(block('team', { personas: [{ role: 'worker', name: 'W', brief: 'x' }] }), model), null)
  const legacy = run(3)
  delete legacy.format
  legacy.settings.parallel = 2
  const proposed = suggestedGroups(legacy)
  assert.equal(workersOf(legacy).length, 3)
  assert.ok(convertDraft(legacy, proposed))
  assert.equal(workersOf(legacy).length, 2)
  assert.equal(normalizeOrchestration({ ...legacy, format: 3 }), null)
})

test('graph rejects bad references and paths, runs disjoint work, serializes uncertain and overlapping writes', () => {
  const o = run(2)
  for (const tasks of [
    [task('a', ['b']), task('b', ['a'])], [task('s', ['s'])], [task('a'), task('a')],
    [task('a', ['missing'])], [task('a', [], ['../x'])], [task('a', [], ['C:\\bad'])],
  ]) assert.equal(parseTasks(block('tasks', { tasks }), o), null)
  const p = planned([task('a', [], ['Src']), task('b', [], ['src/b']), task('c'), task('d', [], [])], 8)
  const job = nextJob(p)
  assert.equal(job.kind, 'work')
  assert.deepEqual(job.tasks, [p.phases[0]!.tasks![0]!.id, p.phases[0]!.tasks![2]!.id])
  beginJob(p, job)
  assert.equal(restored(p).phases[0]!.tasks!.filter(t => t.status === 'working').length, 2)
  p.phases[0]!.tasks![1]!.dependsOn = ['missing']
  assert.equal(normalizeOrchestration(p), null)
})

test('plan holds publication and implementation, revision survives restart and approval is idempotent', async () => {
  const o = run(2)
  o.settings.planFirst = true
  o.tracker = { kind: 'github', repo: 'org/repo' }
  startRun(o)
  let calls = 0
  const deps = driver({
    async runTurn(_, prompt, opts) {
      calls++
      assert.equal(opts?.readOnly, true)
      return { status: 'done', text: mockTeamReply(prompt)! }
    },
    tracker: { async create() { throw new Error('published too early') } } as never,
  })
  await drive(o, deps)
  assert.equal(o.waiting, true)
  assert.equal(calls, 1)
  const first = o.decisions![0]!
  const edited = structuredClone(o.phases)
  edited[0]!.title = 'My revision'
  assert.ok(editPlan(o, first.revision, edited))
  assert.equal(answerDecision(o, first.id, first.revision, '', 'approve'), false)
  const second = o.decisions!.at(-1)!
  assert.ok(answerDecision(o, second.id, second.revision, 'Keep the goal', 'changes'))
  resume(o)
  await drive(o, deps)
  assert.equal(calls, 2)
  const saved = restored(o)
  const latest = saved.decisions!.at(-1)!
  assert.equal(nextJob(saved).kind, 'hold')
  assert.ok(answerDecision(saved, latest.id, latest.revision, '', 'approve'))
  assert.equal(answerDecision(saved, latest.id, latest.revision, '', 'approve'), false)
  resume(saved)
  assert.equal(nextJob(saved).kind, 'work')
  await drive(saved, driver())
  assert.equal(saved.status, 'done')
})

test('task question releases the slot, only its dependencies wait and one valid answer continues work', async () => {
  const o = planned([task('a'), task('b', ['a']), task('c')], 1)
  let question = true
  const runs: string[] = []
  const deps = driver({ async runTurn(_, prompt, opts) {
    if (opts?.task) {
      runs.push(opts.task.title)
      if (question) {
        question = false
        return { status: 'done', text: block('question', { question: 'Which account?' }) }
      }
      if (opts.task.title === 'a') assert.match(prompt, /Guest/)
    }
    return { status: 'done', text: mockTeamReply(prompt)! }
  } })
  await drive(o, deps)
  assert.deepEqual(runs, ['a', 'c'])
  const saved = restored(o)
  const d = saved.decisions![0]!
  assert.ok(answerDecision(saved, d.id, d.revision, 'Guest', 'answer'))
  assert.equal(answerDecision(saved, d.id, d.revision, 'Owner', 'answer'), false)
  resume(saved)
  await drive(saved, deps)
  assert.deepEqual(runs, ['a', 'c', 'a', 'b'])
  assert.equal(saved.status, 'done')
})

test('integration errors preserve the result and retry only integration before dependent dispatch', async () => {
  const o = planned([task('a'), task('b', ['a'])])
  o.settings.workspace = 'isolated'
  const order: string[] = []
  let conflict = true
  const deps = driver({ async runTurn(_, prompt, opts) {
    if (opts?.task) order.push('work ' + opts.task.key)
    return { status: 'done', text: mockTeamReply(prompt)! }
  }, async integrate(_, task) {
    order.push('integrate ' + task.key)
    if (conflict) { conflict = false; throw new Error('changed base') }
  } })
  await drive(o, deps)
  assert.equal(o.phases[0]!.tasks![0]!.integration, 'conflict')
  const saved = restored(o)
  resume(saved)
  await drive(saved, deps)
  assert.deepEqual(order, ['work a', 'integrate a', 'integrate a', 'work b', 'integrate b'])
  assert.equal(saved.status, 'done')
})

test('an agent claim, stale test and missing recheck cannot pass a gate', () => {
  const o = run()
  o.settings.requireTests = true
  startRun(o)
  applyPlan(o, { phases: [{ title: 'Check', goal: 'Goal', checks: ['pnpm test'] }] })
  const p = o.phases[0]!
  const c = p.criteria![0]!
  c.method = 'test'
  const data = { criterion: c.id, actor: 'lead', at: 1, summary: 'tests passed', exit: 0 }
  applyBuild(o, 0, 'passed')
  recordEvidence(p, { ...data, source: 'agent' })
  assert.equal(closureHolds(o, p).length, 1)
  recordEvidence(p, { ...data, source: 'tool' })
  assert.equal(closureHolds(o, p).length, 1, 'no observed command')
  recordEvidence(p, { ...data, source: 'tool', command: 'go test' })
  assert.equal(closureHolds(o, p).length, 1, 'different command')
  recordEvidence(p, { ...data, source: 'tool', command: 'pnpm test' })
  assert.equal(closureHolds(o, p).length, 0)
  invalidate(p)
  assert.equal(closureHolds(o, p).length, 1)
  o.personas.push({ ...newPersona('reviewer', model), id: 'r' })
  applyReview(o, 0, 0, 'r', { summary: '', verdict: 'changes', findings: [{ severity: 'blocker', title: 'broken', detail: 'x' }], fixed: [] })
  const id = p.rounds[0]!.reviews[0]!.findings[0]!.id
  const recheck = { summary: 'verified', verdict: 'approve' as const, findings: [], fixed: [id] }
  assert.ok(validReview(p, 1, 'r', recheck))
  assert.equal(validReview(p, 1, 'someone', recheck), false)
  assert.equal(validReview(p, 1, 'r', { ...recheck, summary: '' }), false)
  assert.equal(validReview(p, 1, 'r', { ...recheck, fixed: ['missing'] }), false)
})

test('a worker can reference an existing team capture, never a private upload or file path', async () => {
  for (const reference of ['public', 'private', '/unrelated/file']) {
    const o = planned([task('a')], 1)
    const phase = o.phases[0]!
    const actor = workersOf(o)[0]!.id
    const lead = o.personas.find(p => p.role === 'lead')!.id
    const file = { id: 'shot', path: '/private/attachments/shot/screen.png', name: 'screen.png', kind: 'image' as const, size: 12, mime: 'image/png' }
    let received = 0
    await drive(o, driver({ async runTurn(id, prompt, opts) {
      if (opts?.task) {
        return { status: 'done', text: 'Ready.\n' + block('message', { recipient: lead, text: 'Inspect the receipt', artifacts: [reference] }) }
      }
      if (id === lead && prompt.includes('Teammate advice from ' + actor)) {
        received++
        assert.deepEqual(opts?.attachments, [file])
      }
      return { status: 'done', text: mockTeamReply(prompt)! }
    }, save() {
      if (phase.evidence?.length) return
      phase.evidence = (['agent', 'manual'] as const).map((source, i) => ({
        id: i ? 'private' : 'public', at: 1, revision: 0, actor: i ? 'user' : actor, source, summary: 'Receipt', file,
      }))
    } }))
    assert.equal(received, reference === 'public' ? 1 : 0)
  }
})

test('private messages are delivered only to their recipient, batches need explicit verification', async () => {
  const o = planned([task('a'), task('b')])
  const recipient = workersOf(o)[0]!.id
  addMessage(o, 'private instruction', { recipient })
  const seen: string[] = []
  const deps = driver({ async runTurn(id, prompt) {
    if (prompt.includes('private instruction')) seen.push(id)
    return { status: 'done', text: mockTeamReply(prompt)! }
  } })
  const item = { id: 'note', text: 'Improve clarity', priority: 'normal' as const, status: 'open' as const }
  assert.ok(submitReview(o, [item], 'batch'))
  assert.equal(submitReview(o, [item], 'batch'), false)
  await drive(o, deps)
  assert.deepEqual(seen, [recipient])
  assert.equal(o.status, 'paused')
  assert.equal(o.batches![0]!.items[0]!.status, 'addressed')
  assert.ok(confirmFeedback(o, 'note'))
  resume(o)
  await drive(o, deps)
  assert.equal(o.status, 'done')
})

test('workflow validation rejects bypasses and the resolved built-ins run independently of later edits', async () => {
  assert.equal(validateWorkflow({ ...WORKFLOWS[0], stages: [{ type: 'implement' }] }), null)
  assert.equal(validateWorkflow({ ...WORKFLOWS[1], hook: 'external' }), null)
  for (const preset of WORKFLOWS) {
    const o = run()
    o.workflow = validateWorkflow(preset)!
    assert.ok(o.workflow)
    o.settings.commit = !preset.readOnly
    startRun(o)
    await drive(o, driver({ async runTurn(_, prompt, opts) {
      if (preset.readOnly) assert.equal(opts?.readOnly, true)
      return { status: 'done', text: mockTeamReply(prompt)! }
    } }))
    assert.equal(o.status, 'done')
    assert.deepEqual(restored(o).workflow, preset)
  }
})

test('a failed prerequisite is handed to the lead and unrelated tasks can complete first', async () => {
  const o = planned([task('contract'), task('form', ['contract']), task('fixtures')])
  const order: string[] = []
  await drive(o, driver({ async runTurn(persona, prompt, opts) {
    if (opts?.task) {
      order.push(opts.task.key!)
      if (opts.task.key === 'contract') {
        if (!opts.task.handoff) return { status: 'error', text: '', error: 'missing dependency' }
        assert.equal(persona, o.personas[0]!.id)
        assert.match(prompt, /missing dependency/)
      }
    }
    return { status: 'done', text: mockTeamReply(prompt)! }
  } }))
  assert.deepEqual(order, ['contract', 'fixtures', 'contract', 'form'])
  assert.equal(o.status, 'done')
})

test('one opted-in advisory turn cannot become an unbounded exchange', async () => {
  const o = planned([task('a')])
  o.settings.extraTurns = 1
  let replies = 0
  await drive(o, driver({ async runTurn(_, prompt, opts) {
    if (opts?.task) return { status: 'done', text: block('question', { question: 'Where?', recipient: o.personas[0]!.id }) }
    if (prompt.includes('advisory answer')) replies++
    return { status: 'done', text: 'See src/' }
  } }))
  assert.equal(replies, 1)
  assert.equal(o.waiting, true)
  assert.equal(restored(o).decisions!.at(-1)?.status, 'pending')
})

test('a required check and sign-off gate publication until one explicit exception, including after reload', async () => {
  const o = planned([])
  o.settings.requireTests = true
  o.settings.signOff = true
  o.tracker = { kind: 'github', repo: 'a/b', push: true }
  let pushes = 0
  const deps = driver({ async push() { pushes++ } })
  await drive(o, deps)
  assert.equal(pushes, 0)
  const saved = restored(o)
  const d = saved.decisions![0]!
  assert.equal(answerDecision(saved, d.id, d.revision, '', 'approve'), false)
  assert.ok(answerDecision(saved, d.id, d.revision, 'Reviewed manually', 'accept'))
  const again = restored(saved)
  resume(again)
  await drive(again, deps)
  assert.equal(again.phases[0]!.closure!.exception, 'Reviewed manually')
  assert.ok(pushes > 0)
})

test('only the lead receives approval files, once after reload', async () => {
  const o = run(2)
  o.settings.planFirst = true
  startRun(o)
  await drive(o, driver())
  const decision = o.decisions![0]!
  const file = { id: 'spec', path: '/private/attachments/spec/brief.txt', name: 'brief.txt', kind: 'file' as const, size: 12, mime: 'text/plain' }
  assert.ok(answerDecision(o, decision.id, decision.revision, 'Approved', 'approve', [file]))
  const saved = restored(o)
  const received: string[] = []
  resume(saved)
  await drive(saved, driver({ async runTurn(id, prompt, opts) {
    if (opts?.attachments?.length) {
      assert.deepEqual(opts.attachments, [file])
      received.push(id)
    }
    return { status: 'done', text: mockTeamReply(prompt)! }
  } }))
  assert.deepEqual(received, [o.personas[0]!.id])
})

test('GitHub planning imported from an issue never publishes another parent or modifies the source', async () => {
  const o = planned([])
  o.source = { kind: 'issue', id: '1', repo: 'org/app', title: 'Source', url: 'https://github.com/org/app/issues/1' }
  o.tracker = { kind: 'github', repo: 'org/app' }
  let created = 0
  const touched: number[] = []
  await drive(o, driver({ tracker: {
    async create() { created++; return { number: 2, url: 'https://github.com/org/app/issues/2' } },
    async read(number) { return { number, title: '', url: '', body: '', state: 'open', comments: [] } },
    async comment(n) { touched.push(n) },
    async close(n) { touched.push(n) },
    async edit(n) { touched.push(n) },
  } }))
  assert.equal(created, 1)
  assert.deepEqual(touched, [2, 2])
})

test('a user batch can take one delegated fix queue and still needs verification, even with zero reviewer rounds', async () => {
  const o = planned([], 2)
  o.settings.reviewRounds = 0
  const items = ['first', 'second'].map(id => ({
    id, text: 'Address ' + id, priority: 'high' as const, status: 'open' as const, phase: o.phases[0]!.id,
  }))
  assert.ok(submitReview(o, items, 'human'))
  let builds = 0
  const done: string[] = []
  const deps = driver({ async runTurn(_, prompt, opts) {
    if (prompt.includes('Finish the whole phase') && builds++ === 0) {
      assert.match(prompt, /mango-fixes/)
      return { status: 'done', text: block('fixes', { tasks: workersOf(o).map((w, index) => ({
        persona: w.id, title: 'Update ' + index, brief: 'Resolve feedback', findings: [items[index]!.id], files: ['src/' + index + '.ts'],
      })) }) }
    }
    if (opts?.task) {
      assert.ok(opts.task.fix?.batch)
      assert.match(prompt, /Handle this user feedback/)
      done.push(opts.task.fix.batch)
    }
    return { status: 'done', text: mockTeamReply(prompt)! }
  } })
  await drive(o, deps)
  assert.equal(builds, 2)
  assert.deepEqual(done, ['human', 'human'])
  const saved = restored(o)
  assert.equal(saved.phases[0]!.rounds.length, 0)
  assert.equal(saved.phases[0]!.tasks![0]!.fix!.batch, 'human')
  assert.equal(saved.status, 'paused')
  for (const item of saved.batches![0]!.items) {
    assert.equal(item.status, 'addressed')
    assert.ok(confirmFeedback(saved, item.id))
  }
  resume(saved)
  await drive(saved, deps)
  assert.equal(saved.status, 'done')
  assert.equal(builds, 2)
})

test('the critical chain gets the first slot and a free worker takes its successor beside a slow task', async () => {
  for (const workspace of ['shared', 'isolated'] as const) {
    const o = planned([task('slow'), task('fast'), task('next', ['fast'])])
    o.settings.workspace = workspace
    o.settings.earlyReview = true
    const order: string[] = []
    let release!: () => void
    const slow = new Promise<void>(resolve => { release = resolve })
    const timer = setTimeout(release, 2000)
    const active = new Set<string>()
    let overlap = false
    const end = await drive(o, driver({
      async integrate(_, task) { order.push('integrate ' + task.key) },
      async runTurn(id, prompt, opts) {
        assert.ok(!active.has(id))
        active.add(id)
        try {
          if (opts?.task) {
            order.push(opts.task.key!)
            if (opts.task.key === 'slow') { await slow; order.push('slow done') }
            if (opts.task.key === 'next') await new Promise(resolve => setTimeout(resolve, 5))
          }
          if (prompt.includes('Review the completed worker reports')) {
            assert.equal(opts?.readOnly, true)
            assert.match(prompt, /fast/)
            overlap = active.size >= 2
            release()
            return { status: 'done', text: 'Verify the API boundary' }
          }
          if (prompt.includes('Finish the whole phase')) assert.match(prompt, /Verify the API boundary/)
          return { status: 'done', text: mockTeamReply(prompt)! }
        } finally { active.delete(id) }
      },
    }))
    clearTimeout(timer)
    assert.equal(end.kind, 'done', o.note)
    assert.ok(overlap)
    assert.ok(order.indexOf('next') < order.indexOf('slow done'))
    if (workspace === 'isolated') assert.ok(order.indexOf('integrate fast') < order.indexOf('next'))
    assert.equal(restored(o).phases[0]!.earlyReview?.notes, 'Verify the API boundary')
    assert.equal(restored(o).settings.earlyReview, true)
  }
  const one = planned([task('later'), task('root'), task('child', ['root'])], 1)
  assert.deepEqual(nextJob(one), { kind: 'work', phase: 0, tasks: [one.phases[0]!.tasks![1]!.id] })
})

function parallelPlan() {
  const o = run(2)
  o.settings.planFirst = true
  o.settings.workspace = 'isolated'
  startRun(o)
  applyPlan(o, parsePlan(block('plan', { phases: [
    { title: 'A', goal: 'first', tasks: [task('a')] },
    { title: 'B', goal: 'second', independent: true, tasks: [task('b'), task('c', ['b'])] },
  ] }), o)!)
  return o
}

test('independent approved phases overlap only in disjoint worktrees, with ordered integration and no double booking', async () => {
  const o = parallelPlan()
  assert.equal(parallelWork(o), undefined)
  const d = o.decisions![0]!
  assert.ok(answerDecision(o, d.id, d.revision, '', 'approve'))
  const saved = restored(o)
  resume(saved)
  const order: string[] = []
  const active = new Set<string>()
  const end = await drive(saved, driver({
    async runTurn(id, prompt, opts) {
      if (opts?.task) {
        assert.equal(opts.task.isolated, true)
        assert.ok(!active.has(id))
        active.add(id)
        order.push('start ' + opts.task.key)
        if (opts.task.key === 'a') await new Promise(resolve => setTimeout(resolve, 10))
        order.push('end ' + opts.task.key)
        active.delete(id)
      }
      if (prompt.includes('Finish the whole phase')) order.push('build ' + opts?.phase?.title)
      return { status: 'done', text: mockTeamReply(prompt)! }
    },
    async integrate(_, task) { order.push('integrate ' + task.key) },
  }))
  assert.equal(end.kind, 'done', saved.note)
  assert.deepEqual(order, ['start a', 'start b', 'end b', 'end a', 'integrate a', 'build A',
    'integrate b', 'start c', 'end c', 'integrate c', 'build B'])
})

test('cross-phase execution respects file reads, resources, sign-off, tracking, approvals and steering', () => {
  const o = parallelPlan()
  const d = o.decisions![0]!
  assert.ok(answerDecision(o, d.id, d.revision, '', 'approve'))
  beginJob(o, nextJob(o))
  assert.equal(parallelWork(o)?.phase, 1)
  for (const block of [
    (x: Orchestration) => { x.phases[1]!.tasks![0]!.reads = ['A/child'] },
    (x: Orchestration) => { for (const p of x.phases) p.tasks![0]!.resources = ['db'] },
    (x: Orchestration) => { x.phases[1]!.independent = false },
    (x: Orchestration) => { x.phases[0]!.signOff = true },
    (x: Orchestration) => { x.settings.workspace = 'shared' },
    (x: Orchestration) => { x.tracker = { kind: 'github', repo: 'org/repo' } },
    (x: Orchestration) => { delete x.plan!.approved },
    (x: Orchestration) => { addMessage(x, 'Wait') },
  ]) {
    const x = structuredClone(o)
    block(x)
    assert.equal(parallelWork(x), undefined)
  }
})

test('a broad shared writer waits when two narrower scopes can use the available slots together', () => {
  const o = planned([task('all', [], ['src']), task('one', [], ['src/a']), task('two', [], ['src/b'])])
  const jobs = nextJob(o)
  assert.equal(jobs.kind, 'work')
  assert.deepEqual(jobs.tasks, o.phases[0]!.tasks!.slice(1).map(t => t.id))
  beginJob(o, jobs)
  assert.equal(new Set(o.phases[0]!.tasks!.slice(1).map(t => t.persona)).size, 2)
})

test('an early worker question survives restart and resumes before the preceding phase can commit', async () => {
  const o = parallelPlan()
  const d = o.decisions![0]!
  assert.ok(answerDecision(o, d.id, d.revision, '', 'approve'))
  const order: string[] = []
  const deps = driver({
    async runTurn(_, prompt, opts) {
      const key = opts?.task?.key
      if (key) order.push(key)
      if (key === 'b' && !prompt.includes('Approved value')) return { status: 'done', text: block('question', { question: 'Choose a value' }) }
      if (prompt.includes('Finish the whole phase')) order.push('build ' + opts?.phase?.title)
      return { status: 'done', text: mockTeamReply(prompt)! }
    },
    async integrate() {},
  })
  assert.equal((await drive(o, deps)).kind, 'paused')
  assert.deepEqual(order, ['a', 'b'])
  const saved = restored(o)
  const question = saved.decisions!.find(d => d.kind === 'question')!
  assert.ok(answerDecision(saved, question.id, question.revision, 'Approved value', 'answer'))
  resume(saved)
  assert.equal((await drive(saved, deps)).kind, 'done', saved.note)
  assert.deepEqual(order, ['a', 'b', 'b', 'build A', 'c', 'build B'])
})

test('all eight worker slots can run together and the lead can inspect the first report beside the other seven', async () => {
  const o = planned(Array.from({ length: 8 }, (_, i) => task('part-' + i)), 8)
  o.settings.earlyReview = true
  const active = new Set<string>()
  let peak = 0, withLead = 0
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const timer = setTimeout(release, 2000)
  const end = await drive(o, driver({
    async runTurn(id, prompt, opts) {
      if (opts?.task) {
        active.add(id)
        peak = Math.max(peak, active.size)
        if (opts.task.key === 'part-0') await Promise.resolve()
        else await gate
        active.delete(id)
      }
      if (opts?.readOnly) {
        withLead = active.size
        release()
      }
      return { status: 'done', text: mockTeamReply(prompt)! }
    },
  }))
  clearTimeout(timer)
  assert.equal(end.kind, 'done', o.note)
  assert.equal(peak, 8)
  assert.equal(withLead, 7)
})
