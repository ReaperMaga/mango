import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import {
  addMessage, applyBuild, applyCheck, applyPlan, applyReview, applySteer, applyTasks, applyTaskReport, beginJob,
  findingBlocks, newOrchestration, newPersona, nextJob, normalizeOrchestration, parsePlan, parseReview, pause, resume, startRun,
} from '../app/utils/orchestration.ts'
import { ask, answerDecision } from '../app/utils/runDecisions.ts'
import { runOutcome } from '../app/utils/runFacts.ts'
import { applyPhaseIssue } from '../app/utils/orchestrationTracker.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'

const model = { agent: 'codex' as const, model: 'default' }
const approval = { verdict: 'approve' as const, summary: 'Checked', findings: [], fixed: [] }
const phase = { title: 'Build', goal: 'Build it', checks: ['Original'] }
const block = (tag: string, value: unknown) => '```mango-' + tag + '\n' + JSON.stringify(value) + '\n```'
function reload(o: Orchestration) {
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))
  assert.ok(saved)
  assert.deepEqual(nextJob(saved), nextJob(o))
  return saved
}
function approve(o: Orchestration) {
  const d = o.decisions!.find(d => d.status === 'pending' && d.kind === 'plan')!
  assert.ok(answerDecision(o, d.id, d.revision, '', 'approve'))
}
function planned(planFirst = false) {
  const o = newOrchestration('/app', model)
  o.goal = phase.goal
  if (planFirst) {
    o.settings.planFirst = true
    assert.ok(setWorkerGroups(o, [{ ...model, count: 1, id: 'group' }]))
  } else {
    o.personas.push({ ...newPersona('reviewer', model), id: 'reviewer', strictness: 3 })
    o.settings.reviewRounds = 1
  }
  startRun(o)
  const tasks = [{ title: 'Write', brief: 'Write', writes: ['a.ts'], criteria: phase.checks }]
  applyPlan(o, parsePlan(block('plan', { phases: [{ ...phase, tasks }] }), o)!)
  if (planFirst) approve(o)
  return o
}
function steer(o: Orchestration) {
  addMessage(o, 'Change the checks')
  const job = nextJob(o)
  assert.equal(job.kind, 'steer')
  applySteer(o, job, { change: true, phases: [{ ...phase, checks: ['New'] }] }, 'Changed')
}

test('lowering strictness after a Strict major cannot clear a hold or certify deferred work', () => {
  const o = planned()
  applyBuild(o, 0, 'Built')
  applyReview(o, 0, 0, 'reviewer', { ...approval, findings: [{ title: 'Bug', detail: 'Broken', severity: 'major' }] })
  assert.equal(nextJob(o).kind, 'hold')
  pause(o)
  o.personas.at(-1)!.strictness = 1
  const saved = reload(o)
  resume(saved)
  assert.equal(nextJob(saved).kind, 'hold')
  assert.equal(saved.phases[0]!.rounds[0]!.reviews[0]!.findings[0]!.status, 'open')
  saved.settings.holdBlockers = false
  resume(saved)
  Object.assign(saved, { status: 'done', checks: 1, lastCheck: 'complete' })
  assert.equal(runOutcome(reload(saved)), 'unverified')
})

test('older findings inherit the saved level, and the UI policy also respects stricter current settings', () => {
  const o = planned()
  applyBuild(o, 0, 'Built')
  applyReview(o, 0, 0, 'reviewer', { ...approval, findings: [{ title: 'Bug', detail: 'Broken', severity: 'major' }] })
  delete o.phases[0]!.rounds[0]!.reviews[0]!.findings[0]!.strictness
  const saved = reload(o)
  const f = saved.phases[0]!.rounds[0]!.reviews[0]!.findings[0]!
  saved.personas.at(-1)!.strictness = 1
  assert.ok(findingBlocks(saved, 'reviewer', { ...f, status: 'fixed' }))
  assert.equal(findingBlocks(saved, 'reviewer', { ...f, severity: 'minor' }), false)
  saved.personas.at(-1)!.strictness = 4
  assert.ok(findingBlocks(saved, 'reviewer', { ...f, severity: 'minor', status: 'deferred' }))
})

test('contradictions are rejected before filtering malformed or excess findings', () => {
  for (const prefix of [[], Array(20).fill({ title: 'Other' })]) {
    assert.equal(parseReview(block('review', { ...approval, fixed: ['f'], findings: [...prefix, { id: 'f', severity: 'major' }] })), null)
  }
})

for (const source of ['steer', 'issue']) test(source + ' reconciles criterion IDs and requires fresh approval', () => {
  const o = planned(true)
  let id = o.phases[0]!.tasks![0]!.id
  if (source === 'steer') {
    beginJob(o, nextJob(o))
    steer(o)
  } else {
    applyPhaseIssue(o, 0, { checks: ['New'], notes: null })
    assert.equal(nextJob(reload(o)).kind, 'assign')
    assert.ok(!o.decisions!.some(d => d.status === 'pending'))
    applyTasks(o, 0, [{ key: 'new', persona: '', title: 'Revised', brief: 'New requirements', writes: ['new.ts'] }])
    assert.notEqual(o.phases[0]!.tasks![0]!.id, id)
    id = o.phases[0]!.tasks![0]!.id
  }
  assert.equal(nextJob(o).kind, 'hold')
  const saved = reload(o)
  assert.equal(saved.phases[0]!.tasks![0]!.id, id)
  assert.equal(saved.phases[0]!.tasks![0]!.criteria?.length ?? 0, 0)
  approve(saved)
  resume(saved)
  assert.deepEqual(nextJob(reload(saved)), { kind: 'work', phase: 0, tasks: [id] })
})

for (const source of ['changes', 'steer', 'goal']) test(source + ' at sign-off requires a new build and review within the existing limit', () => {
  const o = planned()
  o.settings.signOff = true
  beginJob(o, nextJob(o))
  applyBuild(o, 0, 'Old')
  applyReview(o, 0, 0, 'reviewer', approval)
  const p = o.phases[0]!
  const d = ask(o, { kind: 'closure', phase: p.id, question: 'Approve?', revision: p.revision! }, Date.now())!
  if (source === 'changes') assert.ok(answerDecision(o, d.id, d.revision, 'Rewrite', 'changes'))
  else if (source === 'steer') steer(o)
  else {
    addMessage(o, 'Changed goal', { goal: true })
    const job = nextJob(o)
    assert.equal(job.kind, 'steer')
    applySteer(o, job, { change: false, phases: [] }, 'Kept')
  }
  assert.equal(answerDecision(o, d.id, d.revision, '', 'approve'), false)
  const saved = reload(o)
  resume(saved)
  assert.equal(nextJob(saved).kind, 'build')
  applyBuild(saved, 0, 'New')
  assert.equal(nextJob(saved).kind, 'hold')
  const again = reload(saved)
  assert.equal(again.phases[0]!.rounds.length, 1)
  again.settings.reviewRounds = 2
  resume(again)
  assert.deepEqual(nextJob(again), { kind: 'review', phase: 0, round: 1, personas: ['reviewer'] })
  applyReview(again, 0, 1, 'reviewer', approval)
  assert.equal(reload(again).phases[0]!.rounds.length, 2)
})

test('a rewrite preserves findings and requires all reviewers, including previous approvals', () => {
  const o = planned()
  o.personas.push({ ...newPersona('reviewer', model), id: 'other' })
  beginJob(o, nextJob(o))
  applyBuild(o, 0, 'Built')
  applyReview(o, 0, 0, 'reviewer', { ...approval, findings: [{ title: 'Bug', detail: 'Broken', severity: 'major' }] })
  applyReview(o, 0, 0, 'other', approval)
  const p = o.phases[0]!
  const f = p.rounds[0]!.reviews[0]!.findings[0]!
  const d = ask(o, { kind: 'closure', phase: p.id, question: 'Bug', revision: p.revision! }, Date.now())!
  assert.ok(answerDecision(o, d.id, d.revision, 'Rewrite', 'changes'))
  o.settings.reviewRounds = 2
  applyBuild(o, 0, 'Rebuilt')
  assert.deepEqual(nextJob(reload(o)), { kind: 'review', phase: 0, round: 1, personas: ['reviewer', 'other'] })
  applyReview(o, 0, 1, 'other', { ...approval, fixed: [f.id] })
  assert.equal(f.status, 'open')
  applyReview(o, 0, 1, 'reviewer', { ...approval, fixed: [f.id] })
  applyReview(o, 0, 1, 'other', approval)
  const saved = reload(o)
  assert.equal(saved.phases[0]!.rounds[0]!.reviews[0]!.findings[0]!.status, 'fixed')
  assert.equal(nextJob(saved).kind, 'check')
})

for (const source of ['steer', 'check']) test(source + ' follow-up cannot add writes after plan approval', () => {
  const o = planned(true)
  beginJob(o, nextJob(o))
  applyTaskReport(o, 0, o.phases[0]!.tasks![0]!.id, 'Implemented')
  applyBuild(o, 0, 'Built')
  assert.equal(nextJob(o).kind, 'check')
  if (source === 'steer') {
    applyCheck(o, { complete: false, phases: [] })
    assert.equal(o.outcome?.kind, 'incomplete')
    pause(o)
    steer(o)
  } else applyCheck(o, { complete: false, phases: [phase] })
  const saved = reload(o)
  assert.equal(saved.phases[0]!.tasks![0]!.report, 'Implemented')
  approve(saved)
  resume(saved)
  assert.deepEqual(nextJob(saved), { kind: 'build', phase: 1 })
  applyTasks(saved, 1, [{ persona: '', title: 'Write', brief: 'Write', writes: ['new.ts'] }])
  assert.deepEqual(reload(saved).phases[1]!.tasks, [])
})
