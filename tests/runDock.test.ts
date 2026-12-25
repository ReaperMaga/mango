/** What stands under a run (`runDock.ts`): its line, the one thing to do and what may be written, in every state, for the desktop and the phone. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { i18n } from '../app/i18n/index.ts'
import type { Decision, Orchestration, Review } from '../app/types/orchestration.ts'
import { demoOrchestration, MAX_REVIEW_ROUNDS, nextJob, statsOf } from '../app/utils/orchestration.ts'
import { graphScenarios, mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { runState } from '../app/utils/orchestratorView.ts'
import { answerDecision } from '../app/utils/runDecisions.ts'
import {
  canSteerNow, dockActions, dockNote, dockPlaceholder, dockQuestion, dockRecipients, dockRetry, dockStale, dockStep, dockStrip, goalNotMet,
  messageHint, planUnstarted, questionRules, resumeHint, WHOLE_TEAM, type DockActionsInput,
} from '../app/utils/runDock.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { runSteps } from '../app/utils/runSteps.ts'
import { runWords, type RunLookup } from '../app/utils/runWords.ts'

const NOW = 1_800_000_000_000
const translate = i18n.global.t as unknown as (key: string, values: object, count?: number) => string
const t: RunLookup = (key, values = {}, count) => (count === undefined ? translate(key, values) : translate(key, values, count))
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

const wordsOf = (run: Orchestration) => {
  const words = runWords({ t, modelLabel: (_, m) => m })
  return { ...words, t, who: (id: string | null) => (id ? words.personaName(run.personas.find(p => p.id === id)) : '') }
}
const stepsOf = (run: Orchestration) => {
  const { graph, live } = projectRun(run, { now: Math.max(NOW, run.updatedAt), freshness: 'local', observedAt: null })
  return runSteps(run, graph, live)
}
const strip = (run: Orchestration, over: { archived?: boolean; pausing?: boolean; activeMs?: number } = {}) => {
  const stats = { ...statsOf(run, [], NOW), activeMs: over.activeMs ?? 0, costUsd: null }
  return dockStrip({ run, steps: stepsOf(run), stats, state: runState(run, stats, over.pausing), archived: !!over.archived }, wordsOf(run))
}
const actions = (run: Orchestration, over: Partial<DockActionsInput> = {}) => dockActions({ run, next: nextJob(run), archived: false, mine: true, ...over })

/** The demo run at rest in its first open phase. */
function resting(over: Partial<Orchestration> = {}): Orchestration {
  const run = demoOrchestration('/app', NOW)
  run.format = 2
  run.status = 'paused'
  run.decisions = []
  run.messages = []
  delete run.outcome
  delete run.waiting
  delete run.settings.unattended
  return Object.assign(run, over)
}
const asks = (kind: Decision['kind'], over: Partial<Decision> = {}): Decision =>
  ({ id: 'd1', kind, revision: 0, question: 'Which one?', status: 'pending', at: NOW, ...over }) as Decision
const openPhase = (run: Orchestration) => run.phases.find(p => p.status !== 'done')!

test('every simulated run has a line, a step to show and something to do, and its record stays as it was', () => {
  for (const scenario of graphScenarios) {
    const run = mockRunGraph(scenario)
    const before = JSON.stringify(run)
    assert.ok(strip(run).text, scenario)
    assert.ok(dockStep(run, stepsOf(run)), scenario)
    assert.ok(actions(run).length, scenario)
    resumeHint(run, nextJob(run), wordsOf(run))
    dockNote(run, nextJob(run), t)
    assert.equal(JSON.stringify(run), before, scenario)
  }
})

test('a run that goes on is paused, one that rests resumed, one that is done followed by a new one', () => {
  assert.deepEqual(actions(resting({ status: 'running' })), ['pause'])
  assert.deepEqual(actions(resting()), ['resume'])
  assert.deepEqual(actions(resting({ status: 'failed' })), ['resume'])
  assert.deepEqual(actions(resting({ status: 'done' })), ['newRun'])
  assert.deepEqual(actions(resting({ status: 'running' }), { mine: false }), [])
  assert.deepEqual(actions(resting(), { archived: true }), ['back'])
  assert.deepEqual(actions(resting({ status: 'running' }), { prompted: true }), ['chat'])
})

test('the line says the phase, and what goes on in it', () => {
  const run = resting()
  const n = run.phases.indexOf(openPhase(run)) + 1
  const paused = strip(run, { activeMs: 72_000 })
  assert.equal(paused.text, `Paused in phase ${n} of ${run.phases.length}`)
  assert.equal(paused.more, '1m 12s')
  assert.equal(paused.dot, 'idle')
  const running = strip(resting({ status: 'running' }))
  assert.match(running.text, /^Phase \d of \d: /)
  assert.equal(running.dot, 'running')
  const old = strip(resting({ archived: true }), { archived: true })
  assert.equal(old.text, 'An earlier run, archived.')
  assert.equal(old.more, 'Paused')
})

test('a plan is approved, or changed in words', () => {
  const run = resting({ decisions: [asks('plan')] })
  for (const p of run.phases) p.status = 'pending'
  assert.ok(planUnstarted(run))
  assert.deepEqual(actions(run), ['approve'])
  assert.deepEqual(questionRules(run, dockQuestion(run)).replies, ['changes'])
  assert.equal(strip(run).text, 'The plan is ready')
  assert.match(strip(run).more, /^\d+ phases/)
  assert.equal(dockPlaceholder(run, true, t), 'Or say what should be different')
  // Someone else's run is only looked at.
  assert.deepEqual(actions(run, { mine: false }), [])
})

test('a question offers its few options, else a place to answer', () => {
  const ask = asks('question', { options: ['Comma', 'Tab'], persona: 'lead' })
  const run = resting({ status: 'running', decisions: [ask] })
  assert.deepEqual(actions(run), ['options'])
  assert.deepEqual(actions(resting({ decisions: [asks('question')] })), ['answer'])
  assert.deepEqual(actions(resting({ decisions: [asks('question', { options: ['1', '2', '3', '4'] })] })), ['answer'])
  assert.deepEqual(questionRules(run, ask).replies, ['answer', 'clarify'])
  assert.deepEqual(questionRules(run, asks('publication')).replies, ['answer'])
  assert.ok(strip(run).wrap)
  assert.match(strip(run).text, /: Which one\?$/)
  // Answered, but the copy still asks: the run's own next thing.
  assert.deepEqual(actions(run, { sent: true }), ['pause'])
  // The first format takes no answers from here.
  assert.deepEqual(questionRules({ ...run, format: undefined }, ask).replies, [])
})

test('the plan comes first, then the oldest question; none in a run put away', () => {
  const run = resting({ decisions: [asks('question', { id: 'late', at: NOW + 5 }), asks('question', { id: 'early' })] })
  assert.equal(dockQuestion(run)!.id, 'early')
  run.decisions!.push(asks('plan', { id: 'plan', at: NOW + 9 }))
  assert.equal(dockQuestion(run)!.id, 'plan')
  assert.equal(dockQuestion({ ...run, archived: true }), null)
})

test('a question never shows what it disclosed', () => {
  const run = resting({ decisions: [asks('question', { question: 'Use DB_PASSWORD=HUNTERCANARY?' })] })
  assert.doesNotMatch(strip(run).text, /CANARY/)
})

/** A sign-off on the open phase, reviewed `rounds` times. */
function signOff(rounds: number, over: Partial<Orchestration['settings']> = {}) {
  const run = resting({ waiting: true })
  Object.assign(run.settings, { signOff: true, requireTests: false, holdBlockers: false }, over)
  const phase = openPhase(run)
  const approve = (): Review[] => run.personas.filter(p => p.role === 'reviewer').map(p => ({ persona: p.id, verdict: 'approve', summary: 'Good.', findings: [], at: NOW }) as unknown as Review)
  phase.rounds = Array.from({ length: rounds }, () => ({ reviews: approve() })) as typeof phase.rounds
  phase.criteria = []
  phase.summary = 'Built.'
  for (const task of phase.tasks ?? []) task.status = 'done'
  const ask = asks('closure', { phase: phase.id, revision: phase.revision ?? 0 })
  run.decisions = [ask]
  return { run, phase, ask }
}

test('a sign-off offers what the reducer takes, and nothing else', () => {
  for (const rounds of [1, MAX_REVIEW_ROUNDS]) {
    const { run, ask } = signOff(rounds)
    const rules = questionRules(run, ask)
    assert.equal(rules.cap, rounds === 1 ? null : 'reviewCap')
    assert.deepEqual(rules.replies, rounds === 1 ? ['changes', 'accept'] : ['accept'])
    assert.equal(answerDecision(copy(run), ask.id, ask.revision, '', 'approve'), rules.canSign)
    for (const kind of ['changes', 'accept'] as const) {
      assert.equal(answerDecision(copy(run), ask.id, ask.revision, 'Because', kind), rules.replies.includes(kind), `${kind} after ${rounds}`)
    }
    assert.equal(actions(run).includes('sign'), rules.canSign)
  }
})

test('a sign-off with a criterion that is not proven asks for a reason instead', () => {
  const { run, phase, ask } = signOff(1)
  phase.criteria = [{ id: 'c1', description: 'It is fast', method: 'manual', required: true, result: 'pending' }]
  assert.equal(questionRules(run, ask).canSign, false)
  assert.ok(!actions(run).includes('sign'))
  assert.ok(actions(run).includes('show'))
  assert.ok(questionRules(run, ask).replies.includes('accept'))
})

test('required reviews that ran out leave nothing to answer', () => {
  const { run, phase, ask } = signOff(MAX_REVIEW_ROUNDS)
  phase.rounds.at(-1)!.rewritten = true
  const rules = questionRules(run, ask)
  assert.equal(rules.cap, 'mandatoryCap')
  assert.deepEqual(rules.replies, [])
  assert.equal(rules.canSign, false)
  assert.equal(answerDecision(copy(run), ask.id, ask.revision, 'Because', 'accept'), false)
})

test('a goal that is not met asks for a phase, not for a Resume that would only hold', () => {
  const run = resting({ outcome: { kind: 'incomplete', reason: 'phaseLimit' } as Orchestration['outcome'] })
  assert.ok(goalNotMet(run))
  assert.ok(actions(run).includes('addPhase'))
  assert.ok(!actions(run).includes('resume'))
  assert.equal(strip(run).text, 'The goal is not met')
  assert.equal(dockPlaceholder(run, false, t), 'Or tell the team what to do instead')
  assert.deepEqual(actions(run, { mine: false }), [])
  // Once something was said, Resume hands it over.
  run.messages = [{ id: 'm', text: 'Add a phase', at: NOW }]
  assert.ok(!goalNotMet(run))
  assert.deepEqual(actions(run), ['resume'])
  assert.match(resumeHint(run, nextJob(run), wordsOf(run)), /queued/)
})

test('why it rests is said in the person\'s words, and never twice', () => {
  const failed = resting({ status: 'failed', note: 'raw', noteCode: { code: 'turnError', persona: 'lead', detail: 'Overloaded.' } as Orchestration['noteCode'] })
  assert.match(dockNote(failed, nextJob(failed), t), /turn failed: Overloaded\. Resume/)
  assert.equal(dockNote({ ...failed, archived: true }, nextJob(failed), t), '')
  const plain = resting({ note: 'Something. token=NOTECANARY' })
  assert.doesNotMatch(dockNote(plain, nextJob(plain), t), /CANARY/)
  // The question says it already.
  const waits = resting({ note: 'Waiting for you', waiting: true, decisions: [asks('question')] })
  assert.equal(dockNote(waits, nextJob(waits), t), '')
  assert.match(dockNote({ ...resting(), format: undefined }, null, t), /Legacy/)
})

test('a run that goes on by itself says when it tries again and what it waits for', () => {
  const run = resting({ status: 'running', unattended: { retryAt: NOW, waiting: 'Usage limit reached\nmore' } as Orchestration['unattended'] })
  const [when, why] = dockRetry(run, t, 'en')
  assert.match(when!, /^Trying again at /)
  assert.equal(why, 'Usage limit reached')
  assert.deepEqual(dockRetry({ ...run, status: 'paused' }, t, 'en'), [])
})

test('only a copy that may lag behind says so', () => {
  assert.equal(dockStale({ freshness: 'remote-current', observedAt: NOW }, t, 'en'), '')
  assert.ok(dockStale({ freshness: 'remote-stale', observedAt: NOW }, t, 'en'))
  assert.ok(dockStale({ freshness: 'remote-stale', observedAt: null }, t, 'en'))
})

test('a message goes to the lead, a member or everyone, and says when it is read', () => {
  const run = resting({ status: 'running' })
  const words = wordsOf(run)
  const to = dockRecipients(run, words)
  assert.equal(to[0]!.value, '')
  assert.equal(to.at(-1)!.value, WHOLE_TEAM)
  assert.equal(to.length, run.personas.length + 1)
  assert.equal(dockRecipients({ ...run, format: undefined }, words).length, 1)
  assert.deepEqual(dockRecipients({ ...run, archived: true }, words), [])
  assert.ok(canSteerNow(run, ''))
  assert.ok(!canSteerNow(run, WHOLE_TEAM))
  assert.ok(!canSteerNow(resting(), ''))
  const files = [{ id: 'f' }] as never
  const hint = (o: Orchestration, over: object) => messageHint(o, { to: '', now: false, files: [], ...over }, words)
  assert.equal(hint(run, {}), '')
  assert.match(hint(run, { now: true, files }), /Files arrive with the next turn/)
  assert.match(hint(run, { to: WHOLE_TEAM }), /next assignment/)
  assert.match(hint(resting(), {}), /when the run resumes/)
  assert.match(hint(resting({ status: 'done' }), {}), /resumes this run/)
})
