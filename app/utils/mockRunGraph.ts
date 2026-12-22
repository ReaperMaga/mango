/**
 * Standalone browser preview snapshots. Pass the result straight to projectRun
 * with now = run.updatedAt. Never enqueue, register, save or resume a sample.
 * The sample clock, model names, paths and usage are all simulated.
 */
import type { Orchestration, Persona, Phase, PhaseTask, RunAttempt } from '../types/orchestration.ts'
import { completionRevision, recordAttempt } from './runFacts.ts'

export const graphScenarios = [
  'parallel', 'review-loop', 'decision', 'conflict', 'failed', 'incomplete', 'interrupted', 'historical', 'large',
] as const
export type GraphScenario = typeof graphScenarios[number]

function member(id: string, role: Persona['role'], name: string): Persona {
  return { id, role, name, agent: 'codex', model: 'simulation', brief: name, focus: name }
}

const jobs = ['Encode rows', 'Parse columns', 'Round-trip tests', 'Export settings',
  'Keyboard shortcuts', 'Screen reader labels', 'Table preview', 'Export guide']

export function mockRunGraph(scenario: GraphScenario, start = 1_700_000_000_000, largePhases: 12 | 36 = 12): Orchestration {
  const at = (seconds: number) => start + seconds * 1000
  const reviewers = ['quality', 'accessibility']
  const historical = scenario === 'historical' || scenario === 'large'
  const completed = historical || scenario === 'incomplete'
  const reviewed = completed || scenario === 'review-loop'
  const count = scenario === 'large' ? largePhases : 1
  const now = at((count - 1) * 90 + (completed ? 94 : reviewed ? 82 : scenario === 'conflict' ? 48 : 19))
  const run: Orchestration = {
    format: 2, id: 'simulation-' + scenario, projectPath: '/simulation', title: 'Simulation · ' + scenario,
    goal: 'Simulation · Export accessible tables with round-trip tests.', planned: true,
    status: historical ? 'done' : scenario === 'failed' ? 'failed' :
      ['decision', 'conflict', 'interrupted', 'incomplete'].includes(scenario) ? 'paused' : 'running',
    settings: { parallel: 2, reviewRounds: 2, mode: 'ask', freshPhases: true, commit: false,
      workspace: scenario === 'conflict' ? 'isolated' : 'shared' },
    personas: [member('lead', 'lead', 'Lead'), member('writer', 'worker', 'Writer'), member('reader', 'worker', 'Reader'),
      member('quality', 'reviewer', 'Quality'), member('accessibility', 'reviewer', 'Accessibility')],
    chats: {}, events: [], phases: [], checks: 0, createdAt: start, startedAt: start, updatedAt: now, activeMs: now - start,
  }
  if (run.status === 'running') {
    run.runningSince = start
    run.activeMs = 0
  }
  function observe(kind: RunAttempt['kind'], persona: string | undefined, from: number, to: number | undefined,
    fields: Partial<RunAttempt> = {}) {
    if (!recordAttempt(run, {
      kind, persona, startedAt: at(from), endedAt: to === undefined ? undefined : at(to),
      status: to === undefined ? 'running' : 'finished', model: persona ? 'simulation' : undefined,
      ...(persona && to ? { tokensIn: 320, tokensOut: 84 } : {}), ...fields,
    })) throw new Error('Invalid simulation attempt')
  }
  observe('plan', 'lead', 0, 5)
  for (let i = 0; i < count; i++) {
    const offset = i * 90
    const id = 'export-' + i
    const scope = { phase: id, revision: 0 }
    const tasks: PhaseTask[] = []
    const phase: Phase = {
      id, title: count === 1 ? 'CSV export' : 'Export table ' + (i + 1), goal: 'Preserve every field on import.',
      status: completed ? 'done' : reviewed ? 'reviewing' : 'working', startedAt: at(offset + 5),
      revision: 0, tasks, rounds: [],
    }
    run.phases.push(phase)
    observe('assign', 'lead', offset + 5, offset + 8, scope)
    const allDone = reviewed || scenario === 'conflict'
    for (const [j, title] of jobs.slice(0, count === 1 ? 3 : 8).entries()) {
      const taskId = id + '-task-' + j
      const persona = j % 2 ? 'reader' : 'writer'
      const batch = Math.floor(j / 2)
      const from = offset + 8 + batch * 9
      const task: PhaseTask = {
        id: taskId, key: 'task-' + j, title, persona: '', status: 'pending', brief: title + '. Include empty fields and embedded quotes.',
        writes: ['tables/' + i + '/' + j + '.ts'],
        dependsOn: tasks.slice(Math.max(0, batch - 1) * 2, batch * 2).map(t => t.id),
      }
      tasks.push(task)
      if (!allDone && j > 1) continue
      const finished = allDone || j === 1 && scenario !== 'parallel'
      const failed = !finished && scenario === 'failed'
      const to = finished ? from + 8 : failed || scenario === 'decision' ? 19 : undefined
      task.persona = persona
      task.dispatch = 'dispatch-' + taskId
      task.startedAt = at(from)
      task.status = finished ? 'done' : failed ? 'failed' : scenario === 'parallel' ? 'working' : 'pending'
      if (finished || failed) task.endedAt = at(to!)
      if (finished) task.report = title + ' implemented with fixtures for quoted fields.'
      if (scenario === 'conflict') {
        task.isolated = true
        task.integration = j === 2 ? 'conflict' : 'integrated'
      }
      observe('work', persona, from, to, { ...scope, task: taskId, dispatch: task.dispatch,
        status: finished || scenario === 'decision' ? 'finished' : failed ? 'failed' :
          scenario === 'interrupted' ? 'interrupted' : 'running' })
    }
    if (scenario === 'decision') {
      run.waiting = true
      run.decisions = [{ ...scope, id: 'separator', kind: 'question', task: tasks[0]!.id, persona: 'writer',
        status: 'pending', at: now, question: 'Which separator should the export use?', options: ['Comma', 'Tab'] }]
    }
    if (scenario === 'conflict') {
      observe('integration', undefined, 44, 48, { ...scope, task: tasks[2]!.id, status: 'failed' })
      run.noteCode = { code: 'workflow', detail: 'Simulation · Resolve the conflict in the test fixtures.' }
    }
    if (scenario === 'failed') run.noteCode = { code: 'turnError', persona: 'writer' }
    if (scenario === 'interrupted') run.noteCode = { code: 'closed' }
    if (run.noteCode) run.note = run.noteCode.detail ?? (scenario === 'failed'
      ? 'Simulation · Writer failed to finish.' : 'Simulation · Mango closed during export.')
    if (!reviewed) continue
    phase.summary = 'Implemented table export and round-trip tests.'
    observe('build', 'lead', offset + 44, offset + 50, scope)
    const finding = { id: id + '-quotes', severity: 'major' as const, title: 'Embedded quotes break import',
      detail: 'Double quotes inside quoted fields.', status: completed ? 'fixed' as const : 'open' as const,
      recheck: completed ? { at: at(offset + 85), note: 'Verified the regression case.', round: 1 } : undefined }
    phase.rounds.push({ reviews: reviewers.map((persona, j) => {
      observe('review', persona, offset + 50, offset + 60, { ...scope, round: 0 })
      return { persona, at: at(offset + 60), verdict: j ? 'approve' : 'changes',
        summary: j ? 'Labels are clear.' : finding.title, findings: j ? [] : [finding] }
    }), fixed: 'Escaped embedded quotes and added a regression test.' })
    observe('fix', 'lead', offset + 60, offset + 73, { ...scope, round: 0 })
    phase.evidence = [{ id: id + '-report', actor: 'lead', source: 'agent', revision: 0, at: at(offset + 73),
      summary: 'Simulation · Lead reports passing round-trip tests.' }]
    if (historical) phase.evidence.push({
      id: id + '-test', actor: 'lead', source: 'tool', revision: 0, at: at(offset + 72),
      summary: 'Simulation · 8 tests passed.', command: 'node --test export.test.ts', exit: 0,
      observation: { state: 'exited', durationMs: 1200, attempt: run.attempts!.at(-1)!.id },
    })
    observe('review', 'quality', offset + 73, completed ? offset + 85 : undefined, { ...scope, round: 1 })
    if (completed) {
      phase.endedAt = at(offset + 85)
      phase.rounds.push({ reviews: [{ persona: 'quality', at: phase.endedAt, summary: finding.recheck!.note,
        verdict: 'approve', findings: [] }] })
    }
  }
  if (completed) {
    observe('check', 'lead', count * 90 - 5, count * 90 + 4, { cycle: 0 })
    run.checks = 1
    run.lastCheck = historical ? 'complete' : 'stuck'
    run.checkHistory = [{ cycle: 0, n: 1, after: count, result: run.lastCheck }]
    if (historical) {
      run.archived = true
      run.endedAt = now
      run.summary = 'Simulation · Export and import preserve quoted fields.'
      run.checkedRevision = completionRevision(run)
      run.outcome = { kind: 'complete', at: now }
    } else {
      run.checkDetail = 'Simulation · Import compatibility with older files remains unverified.'
      run.outcome = { kind: 'incomplete', at: now, reason: 'noProgress', detail: run.checkDetail }
    }
  }
  return run
}
