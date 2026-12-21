import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration, Workflow } from '../app/types/orchestration.ts'
import {
  addMessage, applyPlan, applySteer, newOrchestration, nextJob, normalizeOrchestration, promptFor, startRun, waitingMessages,
} from '../app/utils/orchestration.ts'
import { createControl, drive, type TurnResult } from '../app/utils/orchestrationEngine.ts'
import { applyPhaseIssue, phaseIssue, readPhaseIssue } from '../app/utils/orchestrationTracker.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { WORKFLOWS, requiredStages, restoreStages, validateWorkflow, workflowProblems } from '../app/utils/runWorkflow.ts'

const model = { agent: 'claude' as const, model: 'opus' }
const block = (tag: string, v: unknown) => `Prose first.\n\n\`\`\`${tag}\n${JSON.stringify(v, null, 2)}\n\`\`\`\n`

/** The Bug workflow with a required regression check and a review sign-off, as a person would configure it. */
function bugFlow(signOff = true, check = true): Workflow {
  const w = structuredClone(WORKFLOWS.find(w => w.id === 'bug')!)
  w.id = 'bug-strict'
  w.stages.find(s => s.type === 'fix')!.instructions = 'Fix it at the root cause in the parser, not in the caller.'
  if (check) w.stages.find(s => s.type === 'regression-test')!.checks = ['A regression test fails before the fix and passes after it']
  if (signOff) w.stages.find(s => s.type === 'review')!.signOff = true
  return validateWorkflow(w)!
}

/** A started Bug run planned one phase per stage, its first `done` phases finished. */
function bugRun(done = 1, workflow = bugFlow()): Orchestration {
  const o = newOrchestration('/p', { ...model, mode: 'auto' }, 1000)
  o.goal = 'Fix the crash when an invoice has no lines'
  o.personas[0]!.id = 'lead'
  o.workflow = workflow
  startRun(o, 2000)
  applyPlan(o, { phases: workflow.stages.map(s => ({ title: s.type, goal: 'Do ' + s.type })) }, 2100)
  for (const p of o.phases.slice(0, done)) { p.status = 'done'; p.summary = p.title + ' finished.' }
  return o
}

const steerOf = (o: Orchestration) => {
  const j = nextJob(o)
  assert.equal(j.kind, 'steer')
  return j as Extract<ReturnType<typeof nextJob>, { kind: 'steer' }>
}
const stages = (o: Orchestration) => o.phases.map(p => p.stage)
const ORDER = ['reproduce', 'diagnose', 'fix', 'regression-test', 'review']
const restored = (o: Orchestration) => normalizeOrchestration(JSON.parse(JSON.stringify(o)))!

test('issue criteria, a replacement body and steering cannot waive the regression stage contract', () => {
  const workflow = bugFlow()
  const stage = workflow.stages.find(s => s.type === 'regression-test')!
  const required = stage.checks![0]!
  stage.signOff = true
  stage.instructions = 'Use the actual parser and the original fixture.'
  const o = bugRun(3, workflow)
  o.tracker = { kind: 'github', repo: 'you/p' }
  const p = o.phases[3]!
  const issue = p.issue = { number: 7, url: 'https://github.com/you/p/issues/7' }
  const title = phaseIssue(o, 3).title
  const edit = (body: string) => applyPhaseIssue(o, 3, readPhaseIssue(p, {
    ...issue, title, body, state: 'open', comments: [],
  }))
  const before = p.revision
  edit(phaseIssue(o, 3).body.replace('- [ ] ' + required, ''))
  assert.equal(p.revision, before, 'a mandatory check is unchanged even if absent from the issue')
  const id = p.criteria![0]!.id
  edit(phaseIssue(o, 3).body.replace(required, 'Cover discounts'))
  assert.deepEqual(p.checks, [required, 'Cover discounts'])
  assert.equal(p.criteria![0]!.id, id)
  assert.ok(p.criteria![0]!.required)
  edit('Cover empty invoices only')
  assert.deepEqual(p.checks, [required])
  assert.equal(p.goal, stage.instructions + '\nCover empty invoices only')
  const revision = p.revision
  edit('Cover empty invoices only')
  assert.equal(p.revision, revision)
  addMessage(o, 'Also cover refunds')
  applySteer(o, steerOf(o), { change: true, phases: [
    { title: 'regression test', goal: 'Cover refunds', checks: ['Cover refunds'] },
  ] }, 'Added refunds.')
  const saved = restored(o)
  const back = saved.phases[3]!
  assert.equal(back.signOff, true)
  assert.equal(back.goal, stage.instructions + '\nCover refunds')
  assert.deepEqual(back.checks, [required, 'Cover refunds'])
  assert.ok(back.criteria?.some(c => c.id === id && c.required))
  assert.deepEqual(back.issue, issue)
  assert.deepEqual(workflowProblems(requiredStages(saved)!, saved.phases), [])
})

test('a shortened steer reply after reproduction keeps every required stage, check, sign-off and instruction', () => {
  const o = bugRun(1)
  const before = o.phases.map(p => ({ id: p.id, checks: p.checks, signOff: p.signOff, goal: p.goal }))
  addMessage(o, 'Only the empty-invoice case matters', {}, 3000)
  // The reply the reviewer reproduced: the done stage and the next one, the rest left out.
  const out = applySteer(o, steerOf(o), { change: true, phases: [
    { title: 'reproduce', goal: '' }, { title: 'diagnose', goal: 'Find why an empty invoice crashes the totals' },
  ] }, 'Narrowed to empty invoices.', 3100)
  assert.deepEqual(stages(o), ORDER)
  assert.deepEqual(o.phases.map(p => p.id), before.map(p => p.id), 'the same phases, nothing replaced')
  assert.equal(out.dropped, 0)
  assert.equal(out.added, 0)
  assert.deepEqual(out.restored, ['fix', 'regression-test', 'review'])
  assert.equal(o.phases[1]!.goal, 'Find why an empty invoice crashes the totals', 'the legitimate detail is taken')
  assert.equal(o.phases[0]!.status, 'done')
  assert.deepEqual(o.phases[3]!.checks, before[3]!.checks)
  assert.ok(o.phases[3]!.checks?.includes('A regression test fails before the fix and passes after it'))
  assert.equal(o.phases[4]!.signOff, true)
  assert.match(o.phases[2]!.goal, /root cause in the parser/)
  assert.deepEqual(workflowProblems(requiredStages(o)!, o.phases), [])
  assert.deepEqual(waitingMessages(o), [], 'the message is answered, not left to loop')
  assert.match(o.events.at(-1)!.text ?? '', /required stages kept: fix, regression test, review/)
  // The record holds it through a restart, and the next job is still the diagnosis.
  const back = restored(o)
  assert.deepEqual(stages(back), ORDER)
  assert.equal(back.phases[4]!.signOff, true)
  assert.deepEqual(back.phases[3]!.checks, o.phases[3]!.checks)
  assert.equal(nextJob(back).kind, 'build')
})

test('a reworded, reordered or check-dropping revision cannot reorder stages or lose required checks', () => {
  const o = bugRun(1)
  addMessage(o, 'Write the test first', {}, 3000)
  applySteer(o, steerOf(o), { change: true, phases: [
    { title: 'regression test', goal: 'Write a failing test for an empty invoice', checks: ['The test names the empty invoice'] },
    { title: 'diagnose', goal: '' }, { title: 'fix', goal: 'Patch the totals' }, { title: 'review', goal: '' },
  ] }, 'Test first.', 3100)
  assert.deepEqual(stages(o), ORDER, 'the workflow order wins over the reply\'s')
  const test = o.phases[3]!
  assert.equal(test.goal, 'Write a failing test for an empty invoice')
  assert.deepEqual(test.checks, ['A regression test fails before the fix and passes after it', 'The test names the empty invoice'])
  assert.ok(test.criteria?.some(c => c.description === 'A regression test fails before the fix and passes after it'))
  assert.match(o.phases[2]!.goal, /root cause in the parser/, 'a rewording keeps the stage instructions')
  assert.match(o.phases[2]!.goal, /Patch the totals/)
  assert.deepEqual(workflowProblems(requiredStages(o)!, o.phases), [])
})

test('legitimate steering still works: stage details change and added phases stay where they were put', () => {
  const o = bugRun(2)
  addMessage(o, 'Also document the fix', {}, 3000)
  const out = applySteer(o, steerOf(o), { change: true, phases: [
    { title: 'fix', goal: 'Fix the totals for empty invoices' }, { title: 'regression test', goal: '' },
    { title: 'Document the fix', goal: 'A changelog line for the fix' }, { title: 'review', goal: '' },
  ] }, 'Adding docs.', 3100)
  assert.equal(out.added, 1)
  assert.equal(out.dropped, 0)
  assert.equal(out.restored, undefined)
  assert.deepEqual(o.phases.map(p => p.stage ?? p.title), ['reproduce', 'diagnose', 'fix', 'regression-test', 'Document the fix', 'review'])
  assert.deepEqual(workflowProblems(requiredStages(o)!, o.phases), [])
})

test('change false and unrestricted workflows behave as before', () => {
  const o = bugRun(1)
  const ids = o.phases.map(p => p.id)
  addMessage(o, 'Thanks', {}, 3000)
  applySteer(o, steerOf(o), { change: false, phases: [] }, 'Noted.', 3100)
  assert.deepEqual(o.phases.map(p => p.id), ids)
  // The default Build workflow is unstaged: a revision may drop what is not started.
  const b = newOrchestration('/p', { ...model, mode: 'auto' }, 1000)
  b.goal = 'Build an app'
  b.workflow = validateWorkflow(WORKFLOWS.find(w => w.id === 'build'))!
  startRun(b, 2000)
  applyPlan(b, { phases: ['A', 'B', 'C'].map(t => ({ title: t, goal: t })) }, 2100)
  assert.equal(requiredStages(b), undefined)
  addMessage(b, 'Drop C', {}, 3000)
  const out = applySteer(b, steerOf(b), { change: true, phases: [{ title: 'A', goal: '' }, { title: 'B', goal: '' }] }, 'Dropped.', 3100)
  assert.equal(out.dropped, 1)
  assert.deepEqual(b.phases.map(p => p.title), ['A', 'B'])
})

test('a record without stage marks (older builds) is not held to the workflow', () => {
  const o = bugRun(1)
  for (const p of o.phases) delete p.stage
  assert.equal(requiredStages(o), undefined)
  addMessage(o, 'Shorter', {}, 3000)
  const out = applySteer(o, steerOf(o), { change: true, phases: [{ title: 'diagnose', goal: '' }] }, 'Ok.', 3100)
  assert.equal(out.dropped, 3)
})

test('the steer prompt names the stages that must stay', () => {
  const o = bugRun(1)
  addMessage(o, 'Hurry', {}, 3000)
  const job = steerOf(o)
  const prompt = promptFor(o, job, o.personas[0]!)
  assert.match(prompt, /set workflow\. Keep every stage not done yet \(diagnose, fix, regression test, review\)/)
})

test('restoreStages and workflowProblems: dropped stages return in order, added phases keep their slots', () => {
  const w = bugFlow()
  const item = (stage?: string) => ({ phase: { stage } })
  const list = [item('review'), item(), item('fix')]
  const back = restoreStages(w, list, [item('regression-test'), item()])
  assert.deepEqual(back, ['regression-test'])
  assert.deepEqual(list.map(x => x.phase.stage), ['fix', undefined, 'regression-test', 'review'])
  const phases = ORDER.map(stage => ({ stage, checks: undefined as string[] | undefined, signOff: undefined as boolean | undefined }))
  assert.deepEqual(workflowProblems(w, phases), [
    'stage regression test lost the check "A regression test fails before the fix and passes after it"',
    'stage review lost its sign-off',
  ])
  assert.deepEqual(workflowProblems(w, phases, false), [])
  assert.deepEqual(workflowProblems(w, [phases[1]!, phases[0]!, ...phases.slice(2, 4)], false), ['missing stage review', 'stages out of order'])
  assert.deepEqual(workflowProblems(w, [...phases, phases[2]!], false), ['repeated stage fix', 'stages out of order'])
})

/** Drives a Bug run whose lead shortens the plan in its steer reply right after reproduction; restarts from JSON between drives. */
async function shortenedRun(workflow: Workflow) {
  const o = bugRun(0, workflow)
  const jobs: string[] = []
  const built: string[] = []
  const runTurn = async (_persona: string, prompt: string): Promise<TurnResult> => {
    const job = mockJobOf(prompt) ?? 'other'
    jobs.push(job)
    if (job === 'build') {
      const at = o.phases.findIndex(p => p.status !== 'done')
      built.push(o.phases[at]!.stage!)
      if (o.phases[at]!.stage === 'reproduce') addMessage(o, 'Keep it short')
    }
    if (job === 'steer') {
      return { status: 'done', text: block('mango-steer', { change: true, phases: [{ title: 'reproduce' }, { title: 'diagnose', goal: 'Find the cause' }] }) }
    }
    return { status: 'done', text: mockTeamReply(prompt) ?? 'Done. Observed: the test passes.' }
  }
  let result = await drive(o, { runTurn, save() {}, control: createControl() })
  for (let i = 0; result.kind === 'paused' && result.by !== 'person' && i < 5; i++) {
    Object.assign(o, restored(o))
    result = await drive(o, { runTurn, save() {}, control: createControl() })
  }
  return { o, result, jobs, built }
}

test('the engine: a shortened steer reply after reproduction still runs every stage before Done', async () => {
  const { o, result, jobs, built } = await shortenedRun(bugFlow(false, false))
  assert.equal(result.kind, 'done', JSON.stringify({ result, jobs, events: o.events.slice(-4) }))
  assert.ok(jobs.includes('steer'))
  assert.deepEqual(built, ORDER, 'every stage ran, in order')
  assert.deepEqual(stages(o), ORDER)
  assert.ok(o.phases.every(p => p.status === 'done' && !p.skipped))
})

test('the engine: the required regression check still holds the run after a shortened steer reply', async () => {
  const { o, result, built } = await shortenedRun(bugFlow(false, true))
  // Before the fix the run reached Done with only reproduce and diagnose; now the kept check stops it unproven.
  assert.equal(result.kind, 'paused')
  assert.deepEqual(built, ['reproduce', 'diagnose', 'fix', 'regression-test'])
  assert.equal(o.events.at(-1)!.kind, 'paused')
  assert.equal(o.events.at(-1)!.text, 'A regression test fails before the fix and passes after it')
  assert.equal(o.phases[4]!.status, 'pending', 'review has not been skipped')
  assert.notEqual(o.status, 'done')
})
