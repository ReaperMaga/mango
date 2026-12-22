import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import {
  addMessage, applyBuild, applyCheck, applyPlan, canRecheck, clampRounds, MAX_REVIEW_ROUNDS,
  newOrchestration, newPersona, nextJob, normalizeOrchestration, parsePlan, parseTasks,
  requestRecheck, resume, startRun, submitReview, teamProblems,
} from '../app/utils/orchestration.ts'
import { answerDecision, canRequestRewrite, propose } from '../app/utils/runDecisions.ts'
import { recoveryAdvice, resumable } from '../app/utils/orchestratorView.ts'
import { runOutcome } from '../app/utils/runFacts.ts'
import { createControl, drive } from '../app/utils/orchestrationEngine.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { setWorkerGroups, WORKFLOWS } from '../app/utils/runWorkflow.ts'

const model = { agent: 'codex' as const, model: 'default' }
const phase = { title: 'Focus', goal: 'Support keyboard navigation' }
const block = (tag: string, value: unknown) => '\x60\x60\x60mango-' + tag + '\n' + JSON.stringify(value) + '\n\x60\x60\x60'
function run(workers = false) {
  const o = newOrchestration('/app', model)
  o.goal = phase.goal
  if (workers) assert.ok(setWorkerGroups(o, [{ ...model, id: 'group', count: 1 }]))
  startRun(o)
  return o
}
function reload(input: unknown) {
  const o = normalizeOrchestration(JSON.parse(JSON.stringify(input)))
  assert.ok(o)
  return o
}
async function turns(o: Orchestration, reply?: (job: string, n: number) => string | undefined) {
  const jobs: string[] = []
  if (o.status === 'paused') resume(o)
  await drive(o, { control: createControl(), save() {}, async runTurn(_, prompt) {
    const job = mockJobOf(prompt) ?? 'unknown'
    jobs.push(job)
    if (jobs.length > 10) return { status: 'error', text: '', error: 'Unexpected retry' }
    return { status: 'done', text: reply?.(job, jobs.length) ?? mockTeamReply(prompt)! }
  } })
  return jobs
}

test('invalid verdicts never refund a check on restart, including during unfinished work', async () => {
  for (const format of [undefined, 2]) for (const checks of [1, 2]) for (const finished of [false, true]) {
    const o = run()
    applyPlan(o, { phases: [phase] })
    if (finished) applyBuild(o, 0, 'Implemented')
    const saved = reload(reload({ ...o, format, checks, lastCheck: 'broken', recheckRequested: true }))
    assert.equal(saved.checks, checks)
    assert.equal(saved.lastCheck, undefined)
    assert.deepEqual(await turns(saved), finished ? [] : ['build'])
    assert.equal(saved.status, 'paused')
    assert.deepEqual(await turns(reload(saved)), [])
    assert.equal(canRecheck(saved), checks === 1)
  }
})

test('only numeric zero disables independent review', async () => {
  for (const limit of [0, -1, 0.1, '0', null, undefined]) {
    const o = run()
    o.personas.push(newPersona('reviewer', model))
    applyPlan(o, { phases: [phase] })
    applyBuild(o, 0, 'Implemented')
    const saved = reload({ ...o, settings: { ...o.settings, reviewRounds: limit } })
    assert.equal(saved.settings.reviewRounds, limit === 0 ? 0 : 2)
    assert.equal(clampRounds(limit), saved.settings.reviewRounds)
    const jobs = await turns(saved, job => job === 'review' ? block('review', { verdict: 'approve', findings: [], fixed: [] }) : undefined)
    assert.deepEqual(jobs, limit === 0 ? ['check', 'wrap'] : ['review', 'check', 'wrap'])
  }
})

test('skipped scopes stay inert and survive restart as omissions', async () => {
  for (const all of [false, true]) {
    const o = run()
    applyPlan(o, { phases: all ? [phase] : [phase, { title: 'Test', goal: 'Test focus' }] })
    Object.assign(o.phases[0]!, { status: 'done', skipped: true })
    const saved = reload(o)
    assert.deepEqual(await turns(saved), all ? ['check', 'wrap'] : ['build', 'check', 'wrap'])
    assert.equal(runOutcome(reload(saved)), all ? 'unverified' : 'exceptions')
  }
})

test('manual check records bounded reasons and titles without adding work or leaking goals', async () => {
  const o = run()
  applyPlan(o, { phases: [phase] })
  applyBuild(o, 0, 'Implemented')
  applyCheck(o, { complete: false, phases: [] })
  const held = reload(o)
  assert.ok(requestRecheck(held))
  const phases = [{ title: 'Keyboard tests token=private-value', goal: 'private-goal' }, { title: 'Focus rings', goal: 'More' }]
  assert.deepEqual(await turns(held, () => 'Missing coverage password=private-value\n' + 'x'.repeat(800) + '\n' +
    block('check', { complete: false, phases })), ['check'])
  const saved = reload(held)
  assert.equal(saved.outcome?.reason, 'phaseLimit')
  const detail = saved.outcome?.detail ?? ''
  assert.match(detail, /Missing coverage/)
  assert.match(detail, /Keyboard tests/)
  assert.match(detail, /Focus rings/)
  assert.doesNotMatch(detail, /private-|mango-check/)
  assert.ok(detail.length <= 600)
  assert.equal(saved.phases.length, 1)
  assert.deepEqual(await turns(saved), [])
})

test('a blocked final reviewer cannot be sent an impossible rewrite, but an explicit exception can close', async () => {
  const o = run()
  o.settings.reviewRounds = MAX_REVIEW_ROUNDS
  o.personas.push({ ...newPersona('reviewer', model), strictness: 3 })
  applyPlan(o, { phases: [phase] })
  applyBuild(o, 0, 'Implemented')
  const jobs = await turns(o, job => job === 'review' ? block('review', { verdict: 'approve', summary: 'Broken',
    findings: [{ severity: 'major', title: 'Missing tab order', detail: 'Focus skips links' }], fixed: [] }) : undefined)
  assert.deepEqual(jobs, ['review', 'fix', 'review', 'fix', 'review', 'fix', 'review', 'fix', 'review'])
  const saved = reload(o)
  const d = saved.decisions!.find(d => d.status === 'pending')!
  assert.equal(d.kind, 'closure')
  assert.equal(canRequestRewrite(saved, saved.phases[0]!), false)
  const before = structuredClone(saved)
  for (const action of ['changes', 'clarify', 'approve'] as const) assert.equal(answerDecision(saved, d.id, d.revision, 'Again', action), false)
  assert.deepEqual(saved, before)
  assert.deepEqual(await turns(saved), [])
  assert.ok(answerDecision(saved, d.id, d.revision, 'Known limitation', 'accept'))
  const accepted = reload(saved)
  assert.deepEqual(await turns(accepted), ['check', 'wrap'])
  assert.equal(runOutcome(reload(accepted)), 'exceptions')
})

test('concurrent steering invalidates one reply, then refreshes only stale scopes before exact approval', async () => {
  const o = run(true)
  o.settings.planFirst = true
  applyPlan(o, { phases: [{ ...phase, tasks: [] }, { title: 'Test', goal: 'Test focus', tasks: [] }] })
  const old = o.decisions![0]!
  o.phases[0]!.goal = 'Support arrows'
  addMessage(o, 'Keep the plan')
  propose(o, 20, o.phases, true)
  assert.equal(o.plan!.refresh!.length, 2)
  const saved = reload(o)
  const jobs = await turns(saved, (job, n) => {
    if (job === 'steer') return block('steer', { change: false, phases: [] })
    if (job === 'assign' && n === 2) addMessage(saved, 'Keep it')
    return block('tasks', { tasks: [] })
  })
  assert.deepEqual(jobs, ['steer', 'assign', 'steer', 'assign'])
  assert.equal(saved.plan!.refresh, undefined)
  assert.equal(answerDecision(saved, old.id, old.revision, '', 'approve'), false)
  const decision = saved.decisions!.find(d => d.status === 'pending')!
  const stale = reload(saved)
  stale.plan!.refresh = [stale.phases[1]!.id]
  const before = structuredClone(stale)
  assert.equal(nextJob(stale).kind, 'hold')
  assert.deepEqual(stale, before)
  const recovered = reload(stale)
  assert.deepEqual(await turns(recovered), [])
  assert.ok(answerDecision(recovered, decision.id, decision.revision, '', 'approve'))
  assert.equal(nextJob(recovered).kind, 'build')
})

test('an explicit worker stage refuses empty plan, split and repair replies', async () => {
  const o = run(true)
  o.workflow = structuredClone(WORKFLOWS.find(w => w.id === 'bug')!)
  o.workflow.stages[0]!.instructions = 'Delegate reproduction to workers'
  const plan = block('plan', { phases: [{ ...phase, tasks: [] }] })
  o.settings.planFirst = true
  assert.equal(parsePlan(plan, o), null)
  o.settings.planFirst = false
  applyPlan(o, parsePlan(plan, o)!)
  assert.equal(nextJob(o).kind, 'assign')
  const empty = block('tasks', { tasks: [] })
  assert.equal(parseTasks(empty, o), null)
  assert.deepEqual(await turns(o, () => empty), ['assign', 'repair'])
  assert.equal(o.phases[0]!.summary, undefined)
})

test('feedback, goal changes, steering and restored rewrite requests cannot buy a sixth review', async () => {
  for (const path of ['feedback', 'goal', 'steer', 'direct', 'rewritten']) {
    const o = run()
    o.settings.reviewRounds = MAX_REVIEW_ROUNDS
    const reviewer = newPersona('reviewer', model)
    o.personas.push(reviewer)
    applyPlan(o, { phases: [phase] })
    applyBuild(o, 0, 'Implemented')
    const p = o.phases[0]!
    p.status = 'reviewing'
    p.rounds = Array.from({ length: MAX_REVIEW_ROUNDS }, () => ({
      reviews: [{ persona: reviewer.id, at: 5, verdict: 'approve', findings: [], summary: 'OK' }],
    }))
    o.settings.signOff = true
    if (path === 'feedback') assert.ok(submitReview(o, [{ id: 'one', text: 'Change focus', priority: 'normal', status: 'open' }]))
    if (path === 'goal' || path === 'steer') addMessage(o, 'Change focus', { goal: path === 'goal' })
    if (path === 'direct') p.revisionRequested = 'request'
    if (path === 'rewritten') p.rounds.at(-1)!.rewritten = true
    const jobs = await turns(o, job => job === 'steer' ? block('steer', { change: path === 'steer',
      phases: [{ ...phase, goal: 'Change focus' }] }) : undefined)
    assert.ok(jobs.every(job => job === 'steer'), path + ': ' + jobs)
    const saved = reload(o)
    assert.equal(saved.status, 'paused')
    assert.equal(recoveryAdvice(saved, nextJob(saved)), 'mandatoryCap', path)
    assert.equal(resumable(saved, nextJob(saved)), false)
    if (path === 'feedback') assert.equal(saved.batches![0]!.items[0]!.status, 'open')
    if (path === 'goal') assert.equal(saved.goal, 'Change focus')
    if (path === 'steer') assert.equal(saved.phases[0]!.goal, 'Change focus')
    assert.deepEqual(await turns(saved), [])
    const before = structuredClone(saved)
    applyBuild(saved, 0, 'Late reply')
    assert.deepEqual(saved, before)
  }
})

test('required delegation with no worker slots stops before planning or execution', async () => {
  const o = run()
  o.workflow = structuredClone(WORKFLOWS.find(w => w.id === 'bug')!)
  o.workflow.stages[0]!.instructions = 'Delegate reproduction to workers'
  assert.ok(teamProblems(o).some(p => p.code === 'no-workers'))
  assert.deepEqual(await turns(o), [])
  applyPlan(o, { phases: [phase] })
  assert.deepEqual(await turns(reload(o)), [])
})

test('a finished run whose worker was removed still gets its final check', () => {
  const o = newOrchestration('/tmp/no-worker-left', model, 1)
  Object.assign(o, { planned: true, status: 'running' })
  o.personas = o.personas.filter(p => p.role !== 'worker')
  o.workflow = { version: 1, template: 'custom', stages: [{ type: 'build', title: 'Build', instructions: 'Delegate to workers.' }] } as never
  o.phases = [{ id: 'ph-1', title: 'A', goal: 'A', status: 'done', rounds: [], summary: 'Done.' }] as never
  assert.equal(nextJob(o).kind, 'check')
  o.phases[0]!.status = 'pending'
  assert.equal(nextJob(o).kind, 'hold')
})

test('a question sent during the steering turn costs one more steer, never endless assignments; unapproved steering reads only (f-mxxil2sizsht, f-mxxil2si77zv)', async () => {
  const approved = () => {
    const o = run(true)
    o.settings.planFirst = true
    const task = (key: string) => ({ key, title: key, brief: 'Do ' + key, writes: [key + '.ts'], dependsOn: [] })
    applyPlan(o, parsePlan(block('plan', { phases: [{ ...phase, tasks: [task('a')] }, { title: 'Test', goal: 'Test focus', tasks: [task('b')] }] }), o)!)
    const d = o.decisions![0]!
    assert.ok(answerDecision(o, d.id, d.revision, '', 'approve'))
    return o
  }
  const drives = async (o: Orchestration, reply: (job: string, n: number) => string | undefined) => {
    const jobs: string[] = []
    await drive(o, { control: createControl(), save() {}, async integrate() {}, async runTurn(_, prompt, opts) {
      const job = mockJobOf(prompt) ?? 'unknown'
      jobs.push(job + (opts?.readOnly ? ':read' : ''))
      if (jobs.length > 10) return { status: 'error', text: '', error: 'Unexpected retry' }
      return { status: 'done', text: reply(job, jobs.length) ?? mockTeamReply(prompt)! }
    } })
    return jobs
  }
  const changed = block('steer', { change: true, phases: [{ ...phase, goal: 'Focus ring and arrows' }, { title: 'Test', goal: 'Test focus' }] })
  const o = approved()
  addMessage(o, 'Phase one should also support arrows')
  const jobs = await drives(o, (job, n) => {
    if (job === 'steer' && n === 1) { addMessage(o, 'What is the status?'); return changed }
    if (job === 'steer') return block('steer', { change: false, phases: [] })
    if (job === 'assign') return block('tasks', { tasks: [{ key: 'a2', title: 'a2', brief: 'Do a2', writes: ['a2.ts'], dependsOn: [] }] })
  })
  assert.deepEqual(jobs, ['steer', 'steer:read', 'assign:read'])
  assert.equal(nextJob(o).kind, 'hold')
  assert.equal(o.plan!.refresh, undefined)

  const goal = approved()
  addMessage(goal, 'Build a different focus model', { goal: true })
  const steered = await drives(goal, job => job === 'steer' ? changed : undefined)
  assert.ok(steered.length && steered.every(j => j.endsWith(':read')), steered.join())
  assert.equal(goal.plan!.approved, undefined)
})

test('a legacy manual recheck that asks for phases reports the phase limit, not that it added nothing (f-mxwxmcgaj560)', async () => {
  for (const format of [undefined, 2] as const) {
    const o = run()
    applyPlan(o, { phases: [phase] })
    applyBuild(o, 0, 'Implemented')
    o.phases[0]!.status = 'done'
    applyCheck(o, { complete: false, phases: [] })
    const held = reload({ ...o, format })
    assert.equal(held.format, format)
    assert.ok(requestRecheck(held))
    assert.deepEqual(await turns(held, job => job === 'check'
      ? 'Missing export.\n' + block('check', { complete: false, phases: [{ title: 'Export', goal: 'CSV export' }] }) : undefined), ['check'])
    assert.equal(held.outcome?.reason, 'phaseLimit')
    assert.match(held.outcome?.detail ?? '', /Export/)
  }
})
