import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration, Workflow } from '../app/types/orchestration.ts'
import { applyPlan, newOrchestration, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'
import {
  STAGE_GUIDES, STAGES, WORKFLOWS, emptyAssignmentReason, leadOnlyPhase, setWorkerGroups, smallPhase, stageGuide,
  stageLines, stagedWorkflow, validateWorkflow, workflowOutline,
} from '../app/utils/runWorkflow.ts'

const model = { agent: 'codex' as const, model: 'default' }
const preset = (id: string) => validateWorkflow(WORKFLOWS.find(w => w.id === id))!

function run(workflow?: Workflow, workers = 2): Orchestration {
  const o = newOrchestration('/app', model)
  o.goal = 'Fix the sign-in crash'
  if (workers) assert.ok(setWorkerGroups(o, [{ ...model, count: workers, id: 'group' }]))
  if (workflow) o.workflow = workflow
  startRun(o)
  applyPlan(o, { phases: (workflow?.stages ?? [{ type: 'a' }, { type: 'b' }]).map(s => ({ title: s.type, goal: 'Do ' + s.type })) })
  return o
}
const restored = (o: Orchestration) => normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
/** Assignment turns the lead still takes: phases with workers and no tasks yet that are not lead-only. */
const assignTurns = (o: Orchestration) => o.phases.filter(p => p.tasks === undefined && !leadOnlyPhase(o, p)).length

test('every stage has guidance and the required stage kinds are all covered', () => {
  for (const type of STAGES) {
    const g = STAGE_GUIDES[type]
    assert.ok(g, type)
    assert.ok(g.output.length > 10 && g.output.length < 120, type)
    assert.ok(g.acceptance.length > 10 && g.acceptance.length < 120, type)
    assert.ok(!/[\n\r]/.test(g.output + g.acceptance), type)
  }
  const kinds = new Set(STAGES.map(t => STAGE_GUIDES[t]!.kind))
  for (const k of ['investigation', 'diagnosis', 'implementation', 'verification', 'review', 'delivery']) assert.ok(kinds.has(k as never), k)
  // Read-only workflows never contain a writing stage, and their investigation splits across workers.
  for (const w of WORKFLOWS.filter(w => w.readOnly)) {
    for (const s of w.stages) assert.notEqual(STAGE_GUIDES[s.type]!.kind, 'implementation', s.type)
    assert.equal(STAGE_GUIDES[w.stages[0]!.type]!.delegate, 'workers')
  }
  // Writing stages and verification are never forced onto the lead alone, except integration.
  for (const t of STAGES) {
    const g = STAGE_GUIDES[t]!
    if (g.kind === 'implementation' && t !== 'integrate' || g.kind === 'verification') assert.equal(g.delegate, 'either', t)
  }
})

test('the default Build workflow is unstaged: no stage guidance, no skipped assignment', () => {
  for (const o of [run(), run(preset('build'))]) {
    assert.equal(stagedWorkflow(o), undefined)
    for (const p of o.phases) {
      assert.equal(stageGuide(o, p), undefined)
      assert.equal(leadOnlyPhase(o, p), false)
      assert.doesNotMatch(stageLines(o, p), /^Stage:/m)
    }
    assert.equal(assignTurns(o), o.phases.length)
  }
})

test('a small unstaged phase gets advice only, never a skipped turn', () => {
  const o = run()
  const p = o.phases[0]!
  assert.ok(smallPhase(p))
  assert.match(stageLines(o, p), /looks small.*empty task list/)
  p.checks = ['a', 'b']
  assert.equal(smallPhase(p), false)
  assert.equal(stageLines(o, p), '')
  p.checks = []
  p.goal = 'x'.repeat(400)
  assert.equal(smallPhase(p), false)
  // Without workers there is nothing to split: no advice.
  const solo = run(undefined, 0)
  assert.equal(stageLines(solo, solo.phases[0]!), '')
})

test('Fix a bug keeps every stage in order and skips assignment only for diagnostic and review stages', () => {
  const w = preset('bug')
  const o = run(w)
  assert.deepEqual(o.phases.map(p => p.stage), w.stages.map(s => s.type))
  const lead = o.phases.filter(p => leadOnlyPhase(o, p)).map(p => p.stage)
  assert.deepEqual(lead, ['reproduce', 'diagnose', 'review'])
  // Five stages took five assignment turns before; two remain.
  assert.equal(assignTurns(o), 2)
  const fix = o.phases.find(p => p.stage === 'fix')!
  assert.match(stageLines(o, fix), /^Stage: fix \(implementation\)\.\nReturn: .+\nDone when: The reproduction no longer fails\.$/m)
  const diagnose = o.phases.find(p => p.stage === 'diagnose')!
  assert.match(stageLines(o, diagnose), /root cause/)
  assert.doesNotMatch(stageLines(o, diagnose), /looks small/)
  // Restarts read the same answer from the saved record.
  const again = restored(o)
  assert.deepEqual(again.phases.filter(p => leadOnlyPhase(again, p)).map(p => p.stage), lead)
})

test('an empty assignment is a recorded decision; planned tasks and missing workers keep their own path', () => {
  const o = run(preset('bug'))
  const [reproduce, , fix] = o.phases
  assert.equal(emptyAssignmentReason(o, reproduce!), undefined)
  reproduce!.tasks = []
  assert.equal(leadOnlyPhase(o, reproduce!), false)
  assert.equal(emptyAssignmentReason(o, reproduce!), 'Lead-only stage: reproduce.')
  fix!.tasks = []
  assert.equal(emptyAssignmentReason(o, fix!), 'The lead chose to do this phase alone.')
  fix!.tasks = [{ id: 't', title: 'x', brief: 'y', persona: o.personas[1]!.id, status: 'pending' } as never]
  assert.equal(emptyAssignmentReason(o, fix!), undefined)
  const solo = run(preset('bug'), 0)
  assert.ok(solo.phases.every(p => !leadOnlyPhase(solo, p)))
  solo.phases[2]!.tasks = []
  assert.equal(emptyAssignmentReason(solo, solo.phases[2]!), 'No workers on the team.')
})

test('Research and Code audit stay read-only and split only the investigation', () => {
  for (const [id, first, last] of [['research', 'gather-sources', 'synthesize'], ['audit', 'inspect', 'report']] as const) {
    const o = run(preset(id))
    assert.equal(leadOnlyPhase(o, o.phases[0]!), false)
    assert.equal(stageGuide(o, o.phases[0]!)!.type, first)
    assert.ok(o.phases.slice(1).every(p => leadOnlyPhase(o, p)))
    assert.equal(assignTurns(o), 1)
    for (const p of o.phases) {
      assert.equal(stageGuide(o, p)!.readOnly, true)
      assert.match(stageLines(o, p), /Read-only stage: change no files\./)
    }
    assert.equal(o.phases.at(-1)!.stage, last)
    assert.match(workflowOutline(o.workflow!), /\nRead-only workflow: no stage changes files\.$/)
  }
})

test('a custom workflow keeps explicit instructions, checks and sign-offs over the defaults', () => {
  const w = validateWorkflow({
    version: 1, id: 'custom', name: 'Careful fix', readOnly: false, stages: [
      { type: 'reproduce', instructions: 'Split it across workers: one per platform.' },
      { type: 'diagnose', signOff: true },
      { type: 'fix', checks: ['The crash is gone'] },
      { type: 'regression-test' },
      { type: 'review' },
    ],
  })!
  assert.ok(w)
  const o = run(w)
  const [reproduce, diagnose, fix] = o.phases
  assert.equal(stageGuide(o, reproduce!)!.explicitWorkers, true)
  assert.equal(leadOnlyPhase(o, reproduce!), false)
  reproduce!.tasks = []
  assert.equal(emptyAssignmentReason(o, reproduce!), 'The lead chose to do this phase alone.')
  assert.equal(leadOnlyPhase(o, diagnose!), true)
  assert.equal(stageGuide(o, diagnose!)!.signOff, true)
  assert.match(stageLines(o, diagnose!), /signs this stage off/)
  assert.deepEqual(stageGuide(o, fix!)!.checks, ['The crash is gone'])
  assert.ok(fix!.criteria?.some(c => c.description === 'The crash is gone' && c.required))
  const outline = workflowOutline(w)
  assert.deepEqual(outline.split('\n').filter(l => /^\d+\. /.test(l)).map(l => l.replace(/^\d+\. /, '').replace(/ \(.*/, '')), ['reproduce', 'diagnose', 'fix', 'regression test', 'review'])
  assert.match(outline, /1\. reproduce \(diagnosis, lead alone\)\n {3}Return: .+\n {3}Instructions: Split it across workers/)
  assert.match(outline, /2\. diagnose .*\n.*\n {3}Sign-off required\./)
  assert.match(outline, /3\. fix \(implementation, lead decides\)\n.*\n {3}Required checks: The crash is gone/)
})

test('a phase whose plan already holds tasks or whose stage is unknown is never treated as lead-only', () => {
  const o = run(preset('bug'))
  const diagnose = o.phases[1]!
  diagnose.tasks = [{ id: 't', title: 'x', brief: 'y', persona: o.personas[1]!.id, status: 'pending' } as never]
  assert.equal(leadOnlyPhase(o, diagnose), false)
  const p = o.phases[0]!
  p.stage = 'not-a-stage'
  assert.equal(stageGuide(o, p), undefined)
  assert.equal(leadOnlyPhase(o, p), false)
  // Plan first records empty task lists at planning time: nothing left to skip, the plan's tasks stand.
  const first = newOrchestration('/app', model)
  first.goal = 'x'
  assert.ok(setWorkerGroups(first, [{ ...model, count: 2, id: 'group' }]))
  first.workflow = preset('bug')
  first.settings.planFirst = true
  startRun(first)
  applyPlan(first, { phases: [] })
  assert.ok(first.phases.every(p => Array.isArray(p.tasks) && !leadOnlyPhase(first, p)))
})
