import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration, Workflow } from '../app/types/orchestration.ts'
import { addMessage, applyPlan, newOrchestration, normalizeOrchestration, nextJob, promptFor, startRun } from '../app/utils/orchestration.ts'
import { createControl, drive, type TurnResult } from '../app/utils/orchestrationEngine.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import {
  EVIDENCE, STAGE_GUIDES, STAGES, WORKFLOWS, buildsOnEvidence, emptyAssignmentReason, maskCredentials, priorEvidence, leadOnlyPhase, setWorkerGroups, smallPhase, stageGuide,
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
  assert.equal(stageGuide(o, reproduce!)!.delegate, 'workers')
  assert.equal(leadOnlyPhase(o, reproduce!), false)
  reproduce!.tasks = []
  assert.equal(emptyAssignmentReason(o, reproduce!), 'The stage requires worker assignments.')
  assert.equal(leadOnlyPhase(o, diagnose!), true)
  assert.equal(stageGuide(o, diagnose!)!.signOff, true)
  assert.match(stageLines(o, diagnose!), /signs this stage off/)
  assert.deepEqual(stageGuide(o, fix!)!.checks, ['The crash is gone'])
  assert.ok(fix!.criteria?.some(c => c.description === 'The crash is gone' && c.required))
  const outline = workflowOutline(w)
  assert.deepEqual(outline.split('\n').filter(l => /^\d+\. /.test(l)).map(l => l.replace(/^\d+\. /, '').replace(/ \(.*/, '')), ['reproduce', 'diagnose', 'fix', 'regression test', 'review'])
  assert.match(outline, /1\. reproduce \(diagnosis, split across workers\)\n {3}Return: .+\n {3}Instructions: Split it across workers/)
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

// -- Earlier stages' evidence in fresh conversations ------------------------------------------------------

/** Synthetic credentials: none of these may reach a later prompt. */
const SECRETS = ['sk-ant-FAKEFAKEFAKEFAKEFAKE0001', 'hunter2-not-real', 'ghp_FAKEFAKEFAKEFAKEFAKEFAKE0002', 'tok-PLAIN-77aa']
const leaky = (marker: string) => `${marker}: docs/limits.md:12 says the cap is 50 requests a minute; src/api.ts:40 enforces 60. ` +
  `Observed while reading. The api key is ${SECRETS[0]}, password: ${SECRETS[1]}, GH_TOKEN=${SECRETS[2]} and the session token is ${SECRETS[3]}. ` +
  'Limitation: the staging docs were not reachable.'

test('a fresh Research run carries gather and compare results into the later stages, masked and source-tagged', async () => {
  const o = newOrchestration('/app', { ...model, mode: 'auto' })
  o.goal = 'Compare the documented and enforced rate limits'
  o.workflow = preset('research')
  o.settings.commit = false
  assert.equal(o.settings.freshPhases, true)
  startRun(o)
  const builds: { stage: string; prompt: string }[] = []
  const runTurn = async (_persona: string, prompt: string): Promise<TurnResult> => {
    const job = mockJobOf(prompt)
    if (job === 'build') {
      const p = o.phases.find(p => p.status !== 'done')!
      builds.push({ stage: p.stage!, prompt })
      if (p.stage === 'gather-sources') return { status: 'done', text: leaky('GATHER-7781') }
      if (p.stage === 'compare-evidence') return { status: 'done', text: 'COMPARE-4410: the documented cap and the enforced cap disagree (docs/limits.md:12 vs src/api.ts:40).' }
      return { status: 'done', text: 'SYNTH-0099: the code enforces 60, the docs say 50.' }
    }
    if (job === 'plan') addMessage(o, 'MSG-PRIVATE-NOTE for the lead only', { recipient: o.personas[0]!.id })
    return { status: 'done', text: mockTeamReply(prompt) ?? 'ok' }
  }
  let result = await drive(o, { runTurn, save() {}, control: createControl() })
  for (let i = 0; result.kind === 'paused' && result.by !== 'person' && i < 3; i++) result = await drive(o, { runTurn, save() {}, control: createControl() })
  const at = (stage: string) => builds.find(b => b.stage === stage)!.prompt
  assert.deepEqual(builds.map(b => b.stage), ['gather-sources', 'compare-evidence', 'synthesize'])
  assert.doesNotMatch(at('gather-sources'), /Evidence from earlier stages/)
  const compare = at('compare-evidence')
  assert.match(compare, /GATHER-7781/)
  assert.match(compare, /\[P1 gather sources: gather sources \/ phase result\]/)
  assert.match(compare, /docs\/limits\.md:12/, 'source locations stay')
  assert.match(compare, /not verified facts/)
  const synth = at('synthesize')
  assert.match(synth, /GATHER-7781/)
  assert.match(synth, /COMPARE-4410/)
  assert.match(synth, /\[P2 compare evidence: compare evidence \/ phase result\]/)
  for (const prompt of [compare, synth]) {
    for (const secret of SECRETS) assert.ok(!prompt.includes(secret), secret)
    assert.ok(!prompt.includes('MSG-PRIVATE-NOTE'))
  }
})

test('priorEvidence: worker reports with their sources, failures and limits said, bounded and private', () => {
  const o = run(preset('research'))
  const [gather, compare] = o.phases
  const worker = o.personas.find(p => p.role === 'worker')!
  gather!.status = 'done'
  gather!.summary = 'Two sources found.'
  gather!.tasks = [
    { id: 'k-1', title: 'Read the docs', brief: 'b', persona: worker.id, status: 'done', report: leaky('WORKER-1') },
    { id: 'k-2', title: 'Read the code', brief: 'b', persona: worker.id, status: 'failed', report: 'Could not open src/api.ts' },
    { id: 'k-3', title: 'Read the changelog', brief: 'b', persona: worker.id, status: 'done' },
  ] as never
  addMessage(o, 'MSG-TEAM-NOTE')
  const text = priorEvidence(o, 1, id => o.personas.find(p => p.id === id)?.name)
  assert.match(text, new RegExp(`\\[P1 gather sources: gather sources / task k-1 "Read the docs" by ${worker.name}\\]`))
  assert.match(text, /WORKER-1/)
  assert.match(text, /Limitations:\n.*k-2 "Read the code".* failed: Could not open src\/api\.ts/)
  assert.match(text, /k-3 "Read the changelog".* left no report\./)
  for (const secret of SECRETS) assert.ok(!text.includes(secret), secret)
  assert.ok(!text.includes('MSG-TEAM-NOTE'))
  assert.equal(priorEvidence(o, 0, () => undefined), '')
  // A worker in the comparison stage gets it too, whether or not its conversation is new.
  compare!.tasks = [{ id: 'k-9', title: 'Weigh the sources', brief: 'b', persona: worker.id, status: 'pending' }] as never
  const work = promptFor(o, { kind: 'work', phase: 1, tasks: ['k-9'] } as never, worker, { task: 'k-9' })
  assert.match(work, /WORKER-1/)
  // Bounded however long and many the reports are.
  gather!.tasks = Array.from({ length: 30 }, (_, i) => ({ id: 'k-' + i, title: 'T' + i, brief: 'b', persona: worker.id, status: 'done', report: 'x'.repeat(5000) })) as never
  const big = priorEvidence(o, 1, () => 'W')
  assert.ok(big.length < EVIDENCE.all + 3000, String(big.length))
  assert.match(big, /the evidence limit was reached/)
})

test('which stages build on evidence, and a lead that remembers gets no repeat', () => {
  const research = run(preset('research'))
  assert.ok(research.phases.every(p => buildsOnEvidence(research, p)))
  const bug = run(preset('bug'))
  assert.deepEqual(bug.phases.map(p => buildsOnEvidence(bug, p)), [true, true, false, false, false])
  const build = run(preset('build'))
  assert.ok(build.phases.every(p => !buildsOnEvidence(build, p)), 'unstaged runs are unchanged')
  bug.phases[0]!.status = 'done'
  bug.phases[0]!.summary = 'REPRO-5: the crash happens on an empty invoice.'
  const lead = bug.personas[0]!
  const job = { kind: 'build', phase: 1 } as never
  assert.match(promptFor(bug, job, lead, { fresh: true }), /REPRO-5/)
  assert.doesNotMatch(promptFor(bug, job, lead, { fresh: false }), /Evidence from earlier stages/)
})

test('maskCredentials keeps sources and drops secrets in every form', () => {
  for (const sample of ['The password is currently CANARY', 'Passwort: CANARY', 'Пароль: CANARY']) {
    assert.doesNotMatch(maskCredentials(sample, 200), /CANARY/)
  }
  const text = maskCredentials(leaky('M'), 2000)
  for (const secret of SECRETS) assert.ok(!text.includes(secret), secret)
  assert.match(text, /docs\/limits\.md:12/)
  assert.match(text, /src\/api\.ts:40/)
  assert.equal(maskCredentials('x'.repeat(5000), 100).length, 100)
  assert.equal(maskCredentials(undefined, 10), '')
})

test('negative instructions and ordinary worker terminology do not force a split', () => {
  for (const instructions of ['Do not delegate to workers. The lead must investigate alone.',
    'Inspect worker assignment logs and parallel tasks.', 'Workers may help if useful.',
    'Check whether the worker can run tests in parallel.']) {
    const flow = preset('bug')
    flow.stages[0]!.instructions = instructions
    const o = restored(run(flow))
    assert.equal(nextJob(o).kind, 'build', instructions)
  }
})
