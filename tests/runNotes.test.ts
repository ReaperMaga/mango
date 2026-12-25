/** What stands between a run's steps (`runNotes.ts`) and its progress in sentences (`runBriefText.ts`), for the desktop and the phone. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { i18n } from '../app/i18n/index.ts'
import type { Decision, Orchestration, TeamMessage } from '../app/types/orchestration.ts'
import { demoOrchestration, statsOf } from '../app/utils/orchestration.ts'
import { graphScenarios, mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { runBrief } from '../app/utils/runBrief.ts'
import { runBriefText } from '../app/utils/runBriefText.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { longGoal, messageNotes, phaseOpen, planNote, planWaits } from '../app/utils/runNotes.ts'
import { runSteps, type PhaseSteps } from '../app/utils/runSteps.ts'
import { runWords, type RunLookup } from '../app/utils/runWords.ts'

const NOW = 1_800_000_000_000
const translate = i18n.global.t as unknown as (key: string, values: object, count?: number) => string
const t: RunLookup = (key, values = {}, count) => (count === undefined ? translate(key, values) : translate(key, values, count))
const words = { ...runWords({ t, modelLabel: (_, model) => model }), t }
const stepsOf = (run: Orchestration) => {
  const { graph, live } = projectRun(run, { now: Math.max(NOW, run.updatedAt), freshness: 'local', observedAt: null })
  return runSteps(run, graph, live)
}
const plan = (over: Partial<Decision>) => ({ id: 'd', kind: 'plan', revision: 1, question: 'Good?', status: 'pending', at: NOW, ...over }) as Decision
const said = (run: Orchestration, over: Partial<TeamMessage>, sending: TeamMessage[] = []) =>
  [...messageNotes({ ...run, messages: [{ id: 'm', text: 'Use the old table', at: NOW, ...over }] }, sending, words).values()].flat()[0]!

test('the plan is one line: who planned or approved it, how much it is', () => {
  const run = demoOrchestration('/app', NOW)
  const note = planNote(run, stepsOf(run), words)!
  assert.equal(note.text, 'Lead planned it')
  assert.equal(note.under, '5 phases, 6 tasks')
  assert.equal(planNote({ ...run, decisions: [plan({ status: 'answered' })] }, stepsOf(run), words)!.text, 'You approved the plan')
  assert.equal(planNote({ ...run, decisions: [plan({ status: 'answered', auto: true })] }, stepsOf(run), words)!.text, 'Mango approved the plan')
})

test('there is no plan line before the plan, or while the person has to approve it', () => {
  const run = demoOrchestration('/app', NOW)
  assert.equal(planNote({ ...run, phases: [] }, stepsOf({ ...run, phases: [] }), words), null)
  const waiting = { ...run, decisions: [plan({})] }
  assert.equal(planWaits(waiting), true)
  assert.equal(planWaits(run), false)
  assert.equal(planNote(waiting, stepsOf(run), words), null)
})

test('the phase under way is open, the first two while the plan waits, and the person has the last word', () => {
  const run = demoOrchestration('/app', NOW)
  const { phases } = stepsOf(run)
  const open = (folds: Record<string, boolean>, planning = false) => phases.filter(p => phaseOpen(p, folds, planning)).map(p => p.id)
  assert.deepEqual(open({}), ['ph-3'])
  assert.deepEqual(open({}, true), ['ph-1', 'ph-2'])
  assert.deepEqual(open({ 'ph-3': false, 'ph-5': true }), ['ph-5'])
  assert.equal(phaseOpen({ ...phases[2], layers: [] } as unknown as PhaseSteps, { 'ph-3': true }, false), false)
})

test('a message stands at the phase that was going on, those before the first on their own', () => {
  const run = demoOrchestration('/app', NOW)
  const at = (id: string) => run.phases.find(p => p.id === id)!.startedAt!
  run.messages = [
    { id: 'early', text: 'One', at: at('ph-1') - 1 }, { id: 'first', text: 'Two', at: at('ph-1') }, { id: 'second', text: 'Three', at: at('ph-2') + 5 },
  ]
  const notes = messageNotes(run, [{ id: 'new', text: 'Four', at: NOW }], words)
  assert.deepEqual([...notes].map(([phase, list]) => [phase, list.map(n => n.id)]), [[null, ['early']], ['ph-1', ['first']], ['ph-2', ['second']], ['ph-3', ['new']]])
  assert.equal(notes.get('ph-3')![0]!.under, 'Sending…')
})

test('under a message stands what came of it', () => {
  const run = { ...demoOrchestration('/app', NOW), status: 'running' as const }
  assert.deepEqual([said(run, {}).text, said(run, {}).under], ['You: Use the old table', 'Lead reads it after this step'])
  assert.equal(said({ ...run, status: 'paused' }, {}).under, 'Lead reads this when the run resumes.')
  assert.equal(said(run, { steered: NOW }).under, 'Lead is reading it now')
  assert.equal(said(run, { steered: NOW, answered: NOW }).under, 'Lead answered')
  assert.equal(said(run, { answered: NOW, answer: 'Done.' }).under, 'Lead: Done.')
  const direct = said(run, { recipient: 'p-api' })
  assert.deepEqual([direct.text, direct.under], ['You → API builder: Use the old table', 'Delivered with the recipient’s next assignment.'])
  assert.equal(said(run, { recipient: 'team', delivered: ['p-api', 'p-web'] }).under, 'Delivered · API builder, Web builder')
  assert.equal(said(run, { recipient: 'team' }).text, 'You → Entire team: Use the old table')
  assert.equal(said(run, { sender: 'p-web', recipient: 'p-api' }).text, 'Web builder → API builder: Use the old table')
})

test('a changed goal and a review are named, not repeated, and nothing secret is shown', () => {
  const run = demoOrchestration('/app', NOW)
  assert.deepEqual([said(run, { goal: true }).kind, said(run, { goal: true }).text], ['goal', 'You changed the goal'])
  assert.deepEqual([said(run, { batch: 'b' }).kind, said(run, { batch: 'b' }).text], ['review', 'Your review'])
  const key = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'
  const note = said(run, { text: 'Use ' + key, answer: 'Used ' + key })
  assert.doesNotMatch(note.text + note.under, /ghp_a1/)
})

test('a goal is long by its length or its lines', () => {
  assert.equal(longGoal('x'.repeat(600)), false)
  assert.equal(longGoal('x'.repeat(601)), true)
  assert.equal(longGoal(Array(9).fill('a').join('\n')), true)
})

const briefOf = (run: Orchestration) => {
  const stats = statsOf(run, [], NOW)
  const brief = runBrief(run, stats)
  return runBriefText(run, stats, brief, words)
}

test('the progress names what is finished, what goes on and what is next', () => {
  const text = briefOf(demoOrchestration('/app', NOW))
  assert.equal(text.finished, 'The team finished “Invoices”.')
  assert.equal(text.summary, [text.finished, ...text.now, text.next].filter(Boolean).join(' '))

  const run = demoOrchestration('/app', NOW)
  run.status = 'running'
  const p = run.phases[2]!
  p.status = 'working'
  p.rounds = []
  delete p.summary
  p.tasks = ['p-api', 'p-web', 'p-api', 'p-web'].map((persona, i) => ({ ...p.tasks![0]!, id: 'w' + i, title: 'Task ' + i, persona, status: 'working' as const, report: undefined }))
  const working = briefOf(run)
  assert.equal(working.activity, '')
  assert.deepEqual(working.now, ['API builder is working on “Task 0”.', 'Meanwhile, Web builder is handling “Task 1”.', '2 more tasks are underway.'])
  assert.equal(working.next, '“Payments and reminders” is still pending.')
})

test('a resting run says how it rests', () => {
  const run = demoOrchestration('/app', NOW)
  assert.ok(briefOf({ ...run, status: 'paused' }).now.includes('The run is paused.'))
  assert.ok(briefOf({ ...run, status: 'failed' }).now.includes('The run failed.'))
  assert.equal(briefOf({ ...run, status: 'paused' }).next, '')
})

for (const locale of ['en', 'de', 'ru'] as const) {
  test(`every kind of run has its lines in ${locale}`, () => {
    i18n.global.locale.value = locale
    try {
      for (const scenario of graphScenarios) {
        const run = mockRunGraph(scenario)
        const text = briefOf(run)
        assert.ok(text.summary, scenario)
        assert.doesNotMatch([text.summary, planNote(run, stepsOf(run), words)?.text, planNote(run, stepsOf(run), words)?.under].join(' '), /\b(?:teamUI|runUI|orchestrator)\.\w/, scenario)
      }
    } finally { i18n.global.locale.value = 'en' }
  })
}
