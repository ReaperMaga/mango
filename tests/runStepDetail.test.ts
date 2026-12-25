/** What the record holds about one step (`app/utils/runStepDetail.ts`), for the desktop's tool window and the phone's page. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { i18n } from '../app/i18n/index.ts'
import type { Finding, Orchestration } from '../app/types/orchestration.ts'
import type { GraphLiveState } from '../app/types/runGraph.ts'
import { graphScenarios, mockRunGraph, type GraphScenario } from '../app/utils/mockRunGraph.ts'
import { MAX_CHECKS } from '../app/utils/orchestration.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { placeShots, runSteps, type Step } from '../app/utils/runSteps.ts'
import {
  byState, findingFile, phaseFindings, ranOn, stepFacts, stepFresh, stepNow, stepNumbers, stepWait, type StepSource,
} from '../app/utils/runStepDetail.ts'
import { capturesOf } from '../app/utils/runWorkspace.ts'
import type { RunLookup } from '../app/utils/runWords.ts'

const translate = i18n.global.t as unknown as (key: string, values: object, count?: number) => string
const t: RunLookup = (key, values = {}, count) => (count === undefined ? translate(key, values) : translate(key, values, count))
const says = { doing: () => 'Working', reason: () => '' }
const numberWords = { t, formatDuration: (ms: number) => `${ms} ms`, clock: () => '10:00' }

function sourceOf(run: Orchestration): StepSource {
  const projection = projectRun(run, { now: run.updatedAt, freshness: 'local', observedAt: null })
  const steps = runSteps(run, projection.graph, projection.live)
  return { run, projection, steps, taken: placeShots(steps, capturesOf(run)) }
}
const of = (scenario: GraphScenario) => sourceOf(mockRunGraph(scenario))
const all = (s: StepSource) => [...s.steps.all.values()]

test('every step of every kind of run has its facts, and reading them leaves the record alone', () => {
  for (const scenario of graphScenarios) {
    const source = of(scenario)
    const before = JSON.stringify(source.run)
    for (const step of all(source)) {
      const f = stepFacts(source, step)
      assert.equal(f.phase?.id, step.phase ?? undefined, scenario)
      if (step.task) {
        assert.equal(f.task?.id, step.task)
        assert.ok(f.brief, `${scenario}: ${step.id} has no brief`)
      }
      if (f.isReview) assert.equal(f.changes, undefined)
      for (const [name, value] of stepNumbers(source, step, f.task, numberWords)) assert.ok(name && value)
      assert.doesNotMatch(stepNow(source.run, step, f.decision, t, says)?.text ?? '', /\b(?:teamUI|runUI|graphUI|orchestrator)\./)
    }
    assert.equal(JSON.stringify(source.run), before, scenario)
  }
})

test('a review has its summary and findings, a fix what it answers and who raised it', () => {
  const source = of('review-loop')
  const reviewed = all(source).map(s => ({ s, f: stepFacts(source, s) })).filter(x => x.f.review)
  assert.ok(reviewed.length)
  for (const { s, f } of reviewed) {
    assert.deepEqual(f.findings.map(x => x.finding), f.review!.findings)
    assert.ok(f.findings.every(x => x.persona === s.who))
    assert.equal(f.report, f.review!.summary)
  }
  const fix = all(source).find(s => s.kind === 'fix' && s.findings.length)!
  const answers = stepFacts(source, fix).findings
  assert.deepEqual(answers.map(x => x.finding.id).sort(), fix.findings.map(x => x.id).sort())
  for (const x of answers) assert.ok(source.run.phases.some(p => p.rounds.some(r => r.reviews.some(v => v.persona === x.persona && v.findings.includes(x.finding)))))
  const phase = source.run.phases.find(p => p.id === fix.phase)!
  assert.equal(phaseFindings(phase).length, phase.rounds.flatMap(r => r.reviews.flatMap(v => v.findings)).length)
})

test('what comes before a step and what it leads to mirror each other', () => {
  for (const scenario of ['parallel', 'review-loop'] as const) {
    const source = of(scenario)
    let links = 0
    for (const step of all(source)) for (const next of stepFacts(source, step).after) {
      links++
      assert.ok(stepFacts(source, next).before.includes(step))
    }
    assert.ok(links > 0, scenario)
  }
})

test('credentials never reach a brief or a report', () => {
  const run = mockRunGraph('parallel')
  const task = run.phases.flatMap(p => p.tasks ?? [])[0]!
  const key = 'ghp_' + 'a1B2'.repeat(10)
  task.brief = `Use ${key} to sign in`
  task.report = `Signed in with ${key}`
  const source = sourceOf(run)
  const f = stepFacts(source, all(source).find(s => s.task === task.id)!)
  assert.ok(f.brief.startsWith('Use') && f.report.startsWith('Signed in'))
  assert.ok(!(f.brief + f.report).includes(key))
})

test('a question that waits is apart from the answers already given', () => {
  const source = of('decision')
  const pending = source.run.decisions!.find(d => d.status === 'pending')!
  const step = all(source).find(s => s.decision === pending.id)!
  const f = stepFacts(source, step)
  assert.equal(f.decision, pending)
  assert.ok(!f.decided.includes(pending))
  assert.equal(stepNow(source.run, { ...step, state: 'wait' }, pending, t, says), null, 'the question itself says it')
  assert.equal(stepNow(source.run, { ...step, state: 'wait' }, undefined, t, says)?.tone, 'is-wait')

  const answered = structuredClone(source.run)
  Object.assign(answered.decisions!.find(d => d.id === pending.id)!, { status: 'answered', answer: 'Yes' })
  const after = stepFacts({ ...source, run: answered }, step)
  assert.equal(after.decision, undefined)
  assert.deepEqual(after.decided.map(d => d.id), [pending.id])
})

test('how a step stands is said where its dot does not say enough', () => {
  const { run, steps } = of('parallel')
  const step: Step = { ...[...steps.all.values()].find(s => s.kind === 'task')!, reason: null, incomplete: false }
  const now = (patch: Partial<Step>, o: Partial<Orchestration> = {}) => stepNow({ ...run, ...o }, { ...step, ...patch }, undefined, t, says)
  assert.deepEqual(now({ state: 'run' }), { text: 'Working' })
  assert.equal(now({ state: 'rest' }, { status: 'paused' })?.text, t('teamUI.side.paused'))
  assert.equal(now({ state: 'rest', status: 'stopped' }, { status: 'failed' })?.text, t('graphUI.status.stopped'))
  assert.equal(now({ state: 'fail', status: 'failed' })?.tone, 'is-fail')
  assert.equal(now({ state: 'fail', status: 'failed', kind: 'review' }), null, 'its findings say it')
  assert.equal(now({ state: 'done', status: 'unverified' })?.tone, 'is-wait')
  assert.equal(now({ state: 'done', status: 'finished' }), null)
  assert.equal(now({ state: 'rest', id: 'end' }, { status: 'paused', outcome: { kind: 'incomplete' } }), null, 'the outcome says it')
})

test('a held task names the one that holds it, inside its sentence', () => {
  const run = mockRunGraph('parallel')
  const phase = run.phases.find(p => (p.tasks?.length ?? 0) > 1)!
  const [holder, held] = phase.tasks!
  phase.status = 'working'
  holder!.status = 'working'
  Object.assign(held!, { status: 'pending', dependsOn: [holder!.id] })
  const step = { ...all(sourceOf(run)).find(s => s.task === held!.id)!, state: 'hold' as const }
  const w = stepWait(run, { phase, task: held }, step, t)!
  assert.equal(w.holder.task, holder!.id)
  assert.equal(w.before + w.holder.title + w.after, t('runUI.heldDependency', { task: w.holder.title }))
  assert.equal(stepWait(run, { phase, task: held }, { ...step, state: 'run' }, t), null)
})

test('numbers name only what was measured', () => {
  const source = of('parallel')
  const blank: Step = { ...all(source).find(s => s.kind === 'task')!, nodes: [], startedAt: null, ms: null, tokens: null, cost: null, earlier: 0 }
  assert.deepEqual(stepNumbers(source, blank, undefined, numberWords), [])
  const rows = Object.fromEntries(stepNumbers(source, { ...blank, state: 'done', startedAt: 1, ms: 90_000, tokens: 1200, cost: 0.5, earlier: 1 }, undefined, numberWords))
  assert.equal(rows[t('graphUI.metric.startedAt')], '10:00')
  assert.equal(rows[t('teamUI.side.took')], '90000 ms')
  assert.equal(rows[t('graphUI.metric.tokens')], '1.2k')
  assert.equal(rows[t('graphUI.attempts')], '2')
  assert.ok(rows[t('orchestrator.overview.cost')])
})

test('a stale copy says when it was read, a gap in the history that there is one', () => {
  const at = (n: number) => `at ${n}`
  const live = (patch: Partial<GraphLiveState>) => ({ freshness: 'remote-current', observedAt: null, ...patch }) as GraphLiveState
  assert.equal(stepFresh(live({}), null, t, at), '')
  assert.equal(stepFresh(live({ freshness: 'remote-stale', observedAt: 5 }), null, t, at), t('graphUI.inspect.stale', { at: 'at 5' }))
  assert.equal(stepFresh(live({ freshness: 'remote-stale' }), null, t, at), t('graphUI.inspect.staleUnknown'))
  assert.equal(stepFresh(live({}), { reason: { code: 'missing-history' } } as unknown as Step, t, at), t('graphUI.inspect.partial'))
})

test('small rules', () => {
  const f = (id: string, status: Finding['status']) => ({ persona: 'r', finding: { id, status } as Finding })
  const list = [f('a', 'fixed'), f('b', 'deferred'), f('c', 'open'), f('d', 'open')]
  assert.deepEqual(byState(list).map(x => x.finding.id), ['c', 'd', 'b', 'a'])
  assert.equal(list[0]!.finding.id, 'a')
  assert.equal(findingFile('src/a.ts:12:3'), 'src/a.ts')
  assert.equal(findingFile(undefined), undefined)
  const run = mockRunGraph('parallel')
  const task = run.phases.flatMap(p => p.tasks ?? [])[0]!
  assert.equal(ranOn(run.personas[0]!, { ...task, assigned: { agent: 'claude', model: 'x' } }).model, 'x')
  assert.equal(ranOn(run.personas[0]!, undefined), run.personas[0])
})

test('the end says which completion check it is, and nothing else does', () => {
  const run = mockRunGraph('parallel')
  run.checks = 2
  const source = sourceOf(run)
  const task = all(source).find(s => s.kind === 'task')!
  const named = (s: Step) => stepNumbers(source, s, undefined, numberWords).find(n => n[0] === t('teamUI.goalCheck'))?.[1]
  assert.equal(named({ ...task, id: 'end' }), t('graphUI.detail.checkOf', { n: 2, max: MAX_CHECKS }))
  assert.equal(named(task), undefined)
})
