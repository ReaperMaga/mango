import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import {
  addMessage, applyBuild, applyCheck, applyPlan, canRecheck, clampRounds, MAX_REVIEW_ROUNDS,
  newOrchestration, newPersona, nextJob, normalizeOrchestration, parsePlan, parseTasks,
  requestRecheck, resume, startRun,
} from '../app/utils/orchestration.ts'
import { answerDecision, canRequestRewrite, propose } from '../app/utils/runDecisions.ts'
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
