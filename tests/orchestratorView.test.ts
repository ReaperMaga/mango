/**
 * The Orchestrator's tab ids and how the interface reads a run (state words, ripeness, meter).
 *
 *   node --test tests/orchestratorView.test.ts      (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { isOrchestratorTab, orchestratorTabId, parseOrchestratorTab } from '../app/utils/orchestratorTabs.ts'
import { recoveryFailure, reviewCap, closureWait, followUpNeeded, followUpQueued, recoveryAdvice, resumable, reviewLimitPhase, formatCost, meterSegments, phaseUnverified, runOutcomeView, personaRipeness, phaseState, selectedPhaseIndex, repoNameFrom, repoNameProblem, whereChecks, plainLine, runHeader, runIds, runMatches, runRipeness, runState, runTone, withFindingTitles } from '../app/utils/orchestratorView.ts'
import { addMessage, nextJob, applyPlan, demoDraft, demoOrchestration, newOrchestration, newPersona, normalizeOrchestration, pushEvent, startRun, statsOf } from '../app/utils/orchestration.ts'
import type { Orchestration } from '../app/types/orchestration.ts'
import type { Thread } from '../app/types/chat.ts'

const project = 'C:\\work\\invoices'
const remote = 'env://host/dev/home/agent/app'

test('the run header shows a short goal once and previews the remaining lines', () => {
  const run = { title: '', projectPath: project, goal: 'Build invoices' }
  assert.deepEqual(runHeader(run), { title: run.goal, preview: '' })
  assert.deepEqual(runHeader({ ...run, goal: '\n Build invoices\r\n\nAdd VAT.\nExport PDFs.' }),
    { title: run.goal, preview: 'Add VAT. Export PDFs.' })
})

test('long goals stay out of the heading and explicit names take priority', () => {
  const goal = 'Build an invoicing application with offline storage and PDF export.'
  const run = { title: '', projectPath: project, goal }
  assert.deepEqual(runHeader(run), { title: 'invoices', preview: goal })
  assert.equal(runHeader({ ...run, projectPath: remote }).title, 'app')
  const tracked = { ...run, tracker: { kind: 'github' as const, issueTitle: 'feat(pdf): export invoices' } }
  assert.deepEqual(runHeader(tracked), { title: 'export invoices', preview: goal })
  assert.ok(runMatches({ ...demoOrchestration(project), ...tracked }, [], 'export invoices'))
  const title = 'Our offline invoice editor with support for multiple currencies'
  assert.deepEqual(runHeader({ ...tracked, title }), { title, preview: goal })
})

test('an orchestrator tab carries its project, Windows and remote paths alike', () => {
  for (const path of [project, remote, '/home/me/app']) {
    const id = orchestratorTabId(path)
    assert.ok(isOrchestratorTab(id))
    assert.deepEqual(parseOrchestratorTab(id), { projectPath: path })
  }
  assert.equal(isOrchestratorTab('file\u0001/a\u0001b.ts'), false)
  assert.equal(isOrchestratorTab(null), false)
  assert.equal(parseOrchestratorTab('orchestrator\u0001'), null)
  assert.equal(parseOrchestratorTab('t-123'), null)
})

test('a run reads as what it is doing: phase, step, and the person when a chat waits', () => {
  const o = demoOrchestration(project, 1_000_000_000)
  const stats = statsOf(o, [])
  const state = runState(o, stats)
  assert.deepEqual(state, { key: 'phase', n: 3, total: 5, doing: 'reviewing' })
  assert.equal(runRipeness(state), 'running')
  assert.equal(runTone(state), 'running')

  const waiting = { id: 't', status: 'waiting', team: { run: o.id, persona: 'p-acc' }, messages: [] } as unknown as Thread
  const needs = runState(o, statsOf(o, [waiting]))
  assert.deepEqual(needs, { key: 'needs-you' })
  assert.equal(runRipeness(needs), 'waiting')
  assert.deepEqual(runState(o, stats, true), { key: 'pausing' })
})

test('drafts, pauses, stops and endings each have their own word', () => {
  const d = demoDraft(project)
  assert.deepEqual(runState(d, statsOf(d, [])), { key: 'draft' })
  assert.equal(runTone(runState(d, null)), '')

  const o = demoOrchestration(project)
  o.status = 'paused'
  pushEvent(o, { kind: 'paused', text: 'A turn failed' })
  assert.deepEqual(runState(o, null), { key: 'paused' })
  pushEvent(o, { kind: 'stopped' })
  assert.deepEqual(runState(o, null), { key: 'stopped' })
  o.status = 'done'
  // The demo is mid-run: "done" over unfinished phases is no success.
  assert.deepEqual(runState(o, null), { key: 'incomplete' })
  assert.equal(runRipeness(runState(o, null)), 'waiting')
  o.status = 'failed'
  assert.equal(runRipeness(runState(o, null)), 'error')

  const fresh = demoOrchestration(project)
  fresh.planned = undefined
  fresh.phases = []
  assert.deepEqual(runState(fresh, statsOf(fresh, [])), { key: 'planning' })
})

test('the meter has a segment per phase: done full, the current one partly, the rest empty', () => {
  const o = demoOrchestration(project)
  const segs = meterSegments(o, statsOf(o, []))
  assert.deepEqual(segs.map(s => s.state), ['done', 'done', 'current', 'pending', 'pending'])
  const current = segs[2]!
  assert.ok(current.fill > 0.5 && current.fill <= 1, String(current.fill))
  assert.equal(segs[3]!.fill, 0)
  assert.deepEqual(meterSegments(demoDraft(project), null), [])
})

test('run ids and costs', () => {
  assert.deepEqual([...runIds([{ id: 'a' }, { id: 'b' }])], ['a', 'b'])
  assert.equal(formatCost(null), null)
  assert.equal(formatCost(0.004), '<$0.01')
  assert.equal(formatCost(3.456), '$3.46')
  assert.equal(formatCost(0), '$0.00')
  assert.equal(formatCost(250.4), '$250')
})

test('the sidebar filter finds a run by its title, a persona or a team chat', () => {
  const o = demoOrchestration(project)
  assert.ok(runMatches(o, [], ''))
  assert.ok(runMatches(o, [], 'invoic'))
  assert.ok(runMatches(o, [], 'accounting'))
  assert.equal(runMatches(o, [], 'accounting', []), false)
  assert.ok(runMatches(o, [{ title: 'Fix the VAT rounding' }], 'vat rounding'))
  assert.ok(runMatches(o, [], 'sicherheit', ['Sicherheit']))
  assert.equal(runMatches(o, [], 'kubernetes'), false)
})

test('a persona\'s dot follows its state in the run, and settles when the run is done', () => {
  assert.equal(personaRipeness('idle', 'running', 'working'), 'idle')
  assert.equal(personaRipeness('working', 'running', 'working'), 'running')
  assert.equal(personaRipeness('waiting', 'paused'), 'waiting')
  assert.equal(personaRipeness('failed', 'failed'), 'error')
  assert.equal(personaRipeness('idle', 'done', 'working'), 'done')
  assert.equal(personaRipeness(null, 'draft', 'queued'), 'queued')
  assert.equal(personaRipeness(undefined, 'draft'), 'idle')
})

test('finding ids read as their titles, and log lines lose their markdown', () => {
  const findings = [{ id: 'f-mxtjp5m9he88', title: 'No error state' }, { id: 'f-2', title: 'VAT rounding' }]
  assert.equal(withFindingTitles('f-mxtjp5m9he88: fixed. [f-2] done, f-9 unknown.', findings), '“No error state”: fixed. “VAT rounding” done, f-9 unknown.')
  assert.equal(withFindingTitles('no ids', []), 'no ids')
  assert.equal(plainLine('**Done**: `pnpm test` passes, see [the docs](http://x)'), 'Done: pnpm test passes, see the docs')
  assert.equal(plainLine('## Built the *editor*\n- and more'), 'Built the editor - and more')
  assert.equal(plainLine('snake_case_name stays'), 'snake_case_name stays')
})

test('a phase the person skipped reads as skipped, in words and in the meter', () => {
  const o = demoOrchestration(project)
  o.phases[3]!.skipped = true
  o.phases[3]!.status = 'done'
  assert.equal(phaseState(o.phases[3]!), 'skipped')
  assert.equal(phaseState(o.phases[0]!), 'done')
  const segs = meterSegments(o, statsOf(o, []))
  assert.equal(segs[3]!.state, 'skipped')
  assert.equal(segs[3]!.fill, 1)
  assert.equal(segs[0]!.state, 'done')
})

test('a GitHub repository name is checked as the backend does, and made from the folder\'s name', () => {
  assert.equal(repoNameProblem(''), 'empty')
  assert.equal(repoNameProblem('  '), 'empty')
  assert.equal(repoNameProblem('fruit-stand'), null)
  assert.equal(repoNameProblem('my.app_2'), null)
  assert.equal(repoNameProblem('has space'), 'chars')
  assert.equal(repoNameProblem('thing.git'), 'chars')
  assert.equal(repoNameProblem('..'), 'chars')
  assert.equal(repoNameProblem('x'.repeat(101)), 'chars')
  assert.equal(repoNameFrom('/home/me/Projects/fruit-stand'), 'fruit-stand')
  assert.equal(repoNameFrom('C:\\work\\Mein Café Projekt\\'), 'Mein-Cafe-Projekt')
  assert.equal(repoNameFrom('env://host/dev/home/agent/app.git'), 'app')
  assert.equal(repoNameFrom('/tmp/!!!'), 'project')
  assert.equal(repoNameProblem(repoNameFrom('/a/' + 'é'.repeat(300))), null)
})

test('a run in the environment lists what it needs there: Node, each team CLI once, gh when it plans on GitHub, Full auto', () => {
  const o = demoOrchestration(remote)
  delete o.tracker
  o.settings.mode = 'ask'
  const fine = { node: '22.11.0', nodeOk: true, clis: { claude: true, codex: true, opencode: true }, gh: 'ready' as const }
  assert.deepEqual(whereChecks(o, null), [{ id: 'mode', ok: false }])
  const all = whereChecks(o, fine)
  assert.deepEqual(all.map(c => c.id === 'cli' ? `cli:${c.cli}` : c.id), ['node', 'cli:claude', 'cli:codex', 'cli:opencode', 'mode'])
  assert.ok(all.slice(0, -1).every(c => c.ok))
  o.tracker = { kind: 'github' }
  o.settings.mode = 'auto'
  const bad = whereChecks(o, { node: '18.19.0', nodeOk: false, clis: { claude: true, codex: false, opencode: true }, gh: 'signed-out' })
  assert.deepEqual(bad.filter(c => !c.ok).map(c => c.id === 'cli' ? `cli:${c.cli}` : c.id), ['node', 'cli:codex', 'gh'])
  assert.deepEqual(whereChecks(o, { ...fine, node: null, nodeOk: false })[0], { id: 'node', ok: false, version: null })
})

test('phase selection follows progress, survives reordering and falls back when a phase disappears', () => {
  const a = { id: 'a' }, b = { id: 'b' }, c = { id: 'c' }
  assert.equal(selectedPhaseIndex([], null, null), -1)
  assert.equal(selectedPhaseIndex([a, b, c], 0, null), 0)
  assert.equal(selectedPhaseIndex([a, b, c], 1, null), 1)
  assert.equal(selectedPhaseIndex([a, b, c], 1, a.id), 0)
  assert.equal(selectedPhaseIndex([a, c, b], 0, b.id), 2)
  assert.equal(selectedPhaseIndex([a, c], 0, b.id), 0)
  assert.equal(selectedPhaseIndex([a, c], null, null), 1)
  assert.equal(selectedPhaseIndex([a, c], null, a.id), 0)
})

/** A finished one-phase run whose record proves it, as a reload would read it back. */
function proven(): Orchestration {
  const o = newOrchestration(project, { agent: 'claude', model: 'default' }, 1)
  o.goal = 'Export invoices'
  startRun(o, 2)
  applyPlan(o, { phases: [{ title: 'Export', goal: o.goal }] }, 3)
  const p = o.phases[0]!
  p.status = 'done'
  o.checks = 1
  o.lastCheck = 'complete'
  o.summary = 'Exported.'
  o.status = 'done'
  return o
}
const reload = (o: Orchestration) => normalizeOrchestration(JSON.parse(JSON.stringify(o)))!

test('an ending reads as done only when the record proves it, and keeps its kind after a reload', () => {
  const o = proven()
  assert.deepEqual(runState(o, null), { key: 'done' })
  assert.equal(runOutcomeView(o), null)

  const keys = (x: Orchestration) => runState(reload(x), null).key
  // A negative check with no new work: incomplete with its reason, never done.
  const stuck = { ...proven(), lastCheck: 'stuck' as const, outcome: { kind: 'incomplete' as const, at: 9, reason: 'noProgress' as const, detail: 'Export lacks VAT.' } }
  assert.equal(keys(stuck), 'incomplete')
  const sv = runOutcomeView(reload(stuck))!
  assert.equal(sv.result, 'incomplete')
  assert.ok(sv.reasons.includes('noProgress'))
  assert.equal(sv.detail, 'Export lacks VAT.')
  assert.equal(runTone(runState(stuck, null)), 'waiting')

  // The check limit exhausted after adding work.
  const limit = { ...proven(), checks: 2, lastCheck: 'added' as const }
  assert.equal(keys(limit), 'incomplete')
  assert.ok(runOutcomeView(reload(limit))!.reasons.includes('checkLimit'))

  // No completion check at all (a legacy wrap): unverified, not done.
  const unchecked = { ...proven(), checks: 0, lastCheck: undefined }
  assert.equal(keys(unchecked), 'unverified')
  assert.ok(runOutcomeView(reload(unchecked))!.reasons.includes('noCheck'))

  // An accepted exception is its own ending, with the exception listed apart from unverified work.
  const accepted = proven()
  accepted.phases[0]!.closure = { revision: 0, at: 8, exception: 'No printer offline' }
  accepted.outcome = { kind: 'exceptions', at: 9, reason: 'exception' }
  assert.equal(keys(accepted), 'exceptions')
  const av = runOutcomeView(reload(accepted))!
  assert.deepEqual(av.exceptions.map(e => [e.kind, e.text]), [['accepted', 'No printer offline']])
  assert.deepEqual(av.unverified, [])
  assert.equal(runRipeness(runState(accepted, null)), 'done')
  assert.equal(runTone(runState(accepted, null)), 'waiting')

  // Pause, stop, interruption and failure stay apart.
  const paused = { ...proven(), status: 'paused' as const }
  assert.equal(keys(paused), 'paused')
  assert.equal(keys({ ...paused, noteCode: { code: 'stopped' as const }, note: 'Stopped.' }), 'stopped')
  assert.equal(keys({ ...paused, noteCode: { code: 'closed' as const }, note: 'Closed.' }), 'interrupted')
  assert.equal(keys({ ...paused, outcome: { kind: 'incomplete' as const, at: 9, reason: 'checkLimit' as const } }), 'incomplete')
  assert.equal(keys({ ...proven(), status: 'failed' as const }), 'failed')
  assert.ok(runOutcomeView({ ...paused, noteCode: { code: 'stopped' } })!.reasons.includes('stopped'))
})

test('outstanding work, exceptions and unverified evidence are listed apart and capped', () => {
  const o = proven()
  o.status = 'paused'
  o.outcome = { kind: 'incomplete', at: 9, reason: 'noProgress' }
  for (let i = 0; i < 8; i++) o.phases.push({ ...o.phases[0]!, id: 'ph' + i, title: 'Left ' + i, status: 'pending' })
  const p = o.phases[0]!
  p.criteria = [{ id: 'c1', description: 'PDF opens', method: 'test', required: true, result: 'unverified' }]
  const v = runOutcomeView(o, { kind: 'check' }, 6)!
  assert.equal(v.outstanding.length, 6)
  assert.equal(v.more.outstanding, 2)
  assert.deepEqual(v.unverified.map(i => [i.kind, i.state, i.text]), [['criterion', 'unverified', 'PDF opens']])
  assert.deepEqual(v.exceptions, [])
  assert.ok(v.reasons.includes('outstanding') && v.reasons.includes('verification'))
  // Resume would ask for another completion check: the interface says what it spends before anything runs.
  assert.equal(v.checkOnResume, true)
  assert.equal(runOutcomeView(o, { kind: 'wrap' })!.checkOnResume, false)
  assert.equal(runOutcomeView({ ...o, status: 'done' }, { kind: 'check' })!.checkOnResume, false)
  // Nothing while it runs, and reading never changes the record.
  const before = JSON.stringify(o)
  runOutcomeView(o, null)
  runState(o, null)
  assert.equal(JSON.stringify(o), before)
  assert.equal(runOutcomeView({ ...o, status: 'running' }), null)
})

test('a done phase with an open blocking finding from a Strict reviewer is not shown as proven', () => {
  const o = proven()
  const strict = newPersona('reviewer', { agent: 'claude', model: 'default' })
  strict.strictness = 3 // Strict
  o.personas.push(strict)
  const p = o.phases[0]!
  p.rounds = [{ reviews: [{ persona: strict.id, verdict: 'approve', summary: '', findings: [
    { id: 'f-1', title: 'Totals overflow', severity: 'major', status: 'open' },
  ] }] } as unknown as Orchestration['phases'][number]['rounds'][number]]
  assert.deepEqual(phaseUnverified(o, p).map(i => [i.kind, i.n]), [['finding', 1]])
  assert.notEqual(runState(o, null).key, 'done')
  assert.equal(phaseUnverified(o, { ...p, skipped: true }).length, 0)
})

test('a stored pass whose only evidence is from an earlier revision is shown unverified, not passed', () => {
  const o = proven()
  o.format = 2
  const p = o.phases[0]!
  p.revision = 2
  p.criteria = [{ id: 'c1', description: 'pnpm test', method: 'test', required: true, result: 'passed' }]
  p.evidence = [{ id: 'e1', criterion: 'c1', actor: 'tool', at: 1, source: 'tool', revision: 1, summary: 'ok', command: 'pnpm test', exit: 0 }]
  assert.deepEqual(phaseUnverified(reload(o), reload(o).phases[0]!).map(i => [i.kind, i.state]), [['criterion', 'unverified']])
  // Current evidence at this revision proves it.
  p.evidence.push({ id: 'e2', criterion: 'c1', actor: 'tool', at: 2, source: 'tool', revision: 2, summary: 'ok', command: 'pnpm test', exit: 0 })
  assert.deepEqual(phaseUnverified(o, p), [])
  // An interrupted observation never counts as a pass.
  p.evidence[1]!.observation = { attempt: 'a1', state: 'interrupted' }
  delete p.evidence[1]!.exit
  assert.deepEqual(phaseUnverified(o, p).map(i => i.state), ['unverified'])
})

function held(): Orchestration {
  const o = proven()
  o.format = 2
  o.status = 'paused'
  delete o.summary
  o.checks = 1
  o.lastCheck = 'stuck'
  o.outcome = { kind: 'incomplete', at: 9, reason: 'noProgress' }
  o.note = 'The completion check found the goal unmet.'
  return o
}

test('an interrupted or stopped run keeps its incomplete gate: follow-up advice, never Resume', () => {
  for (const code of ['closed', 'coordinatorGone', 'stopped'] as const) {
    const o = reload({ ...held(), noteCode: { code } })
    assert.notEqual(runState(o, null).key, 'incomplete')
    assert.equal(followUpNeeded(o), true)
    assert.equal(resumable(o, { kind: 'hold', phase: -1, reason: 'x' }), false)
    assert.equal(recoveryAdvice(o, { kind: 'hold', phase: -1, reason: 'x' }), 'followUp')
  }
})

test('a follow-up saved for the incomplete gate reads as queued for Resume, whatever the next job', () => {
  const o = held()
  o.messages = [{ id: 'm1', text: 'Add VAT', at: 10 }] as Orchestration['messages']
  assert.equal(followUpNeeded(o), false)
  assert.equal(followUpQueued(o), true)
  const next = { kind: 'steer', at: 1, messages: ['m1'] } as const
  assert.equal(resumable(o, next), true)
  assert.equal(recoveryAdvice(o, next), 'queued')
})

test('a run held at its review limit keeps Settings reachable, and Resume only once the limit rises', () => {
  const o = proven()
  o.format = 2
  o.status = 'paused'
  o.waiting = true
  o.settings.reviewRounds = 1
  delete o.summary
  const strict = newPersona('reviewer', { agent: 'claude', model: 'default' })
  strict.strictness = 3
  o.personas.push(strict)
  const p = o.phases[0]!
  p.status = 'reviewing'
  p.summary = 'Implemented and ready for sign-off.'
  p.rounds = [{ reviews: [{ persona: strict.id, verdict: 'approve', summary: '', findings: [
    { id: 'f-1', title: 'Totals overflow', severity: 'major', status: 'open' },
  ] }] } as unknown as Orchestration['phases'][number]['rounds'][number]]
  o.decisions = [{ id: 'd1', kind: 'closure', revision: 0, phase: p.id, question: 'Close?', at: 5, status: 'pending' }]
  const hold = { kind: 'hold', phase: -1, reason: 'Waiting for a decision.' } as const
  assert.equal(closureWait(o), true)
  assert.equal(reviewLimitPhase(o)?.id, p.id)
  assert.equal(resumable(o, hold), false)
  assert.equal(recoveryAdvice(o, hold), 'reviewLimit')
  p.rounds = Array.from({ length: 5 }, () => p.rounds[0]!)
  assert.equal(reviewCap(o, p), 'reviewCap')
  assert.equal(recoveryAdvice(o, hold), 'reviewCap')
  p.rounds[4] = { ...p.rounds[4]!, rewritten: true }
  assert.equal(recoveryAdvice(o, hold), 'mandatoryCap')
  p.rounds.length = 1
  // The person raises the limit: the record gives a repair, and Resume is legitimate.
  o.settings.reviewRounds = 2
  assert.equal(reviewLimitPhase(o), null)
  assert.equal(closureWait(o), true)
  assert.equal(resumable(o, { kind: 'fix', phase: 0, round: 0 }), true)
  // Any other pending decision keeps control in the inbox.
  o.decisions.push({ id: 'd2', kind: 'plan', revision: 1, question: 'Plan?', at: 6, status: 'pending' })
  assert.equal(closureWait(o), false)
  // Archived or reading never changes the record.
  const before = JSON.stringify(o)
  recoveryAdvice(o, hold)
  assert.equal(JSON.stringify(o), before)
})

test('a revised goal clears the completion result but stays queued through restart', () => {
  const o = held()
  assert.ok(addMessage(o, 'Revise the goal', { goal: true }))
  const saved = reload(o)
  assert.equal(saved.outcome, undefined)
  assert.equal(recoveryAdvice(saved, nextJob(saved)), 'queued')
  assert.equal(resumable(saved, nextJob(saved)), true)
  saved.decisions = [{ id: 'd1', kind: 'plan', revision: 1, question: 'Plan?', at: 6, status: 'pending' }]
  assert.equal(recoveryAdvice(saved, { kind: 'hold', phase: -1, reason: 'Plan?' }), 'queuedHeld')
})

test('failed recheck preserves diagnostics without repeating the default retry advice', () => {
  const o = held()
  o.status = 'failed'
  o.noteCode = { code: 'turnError', detail: 'Agent unavailable' }
  o.note = 'Agent unavailable. Resume to send the job again.'
  assert.equal(recoveryFailure(o)?.detail, 'Agent unavailable')
  o.status = 'paused'
  assert.equal(recoveryFailure(o)?.detail, 'Agent unavailable')
  assert.equal(recoveryAdvice(o, nextJob(o)), 'followUp')
  assert.equal(resumable(o, nextJob(o)), false)
})
