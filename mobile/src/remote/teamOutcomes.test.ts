import { describe, expect, it } from 'vitest'
import { recoveryAdvice, recoveryFailure, resumable } from '~/utils/orchestratorView'
import { addMessage, nextJob, MAX_CHECKS, applyPlan, newOrchestration, startRun } from '~/utils/orchestration'
import { ENVIRONMENT, sharedOutcome, wrapRun } from '~/utils/sharedRuns'
import type { Orchestration } from '~/types/orchestration'
import { outcomeLabels, outcomeNotes, teamSection } from '@/plugins/mission-control/board'
import { pausedAnswer, pausedRecheck, readTeam, type TeamRun } from './teams'

const path = 'env://host/dev/home/agent/shop'
const at = { hostId: 'host', instance: 'dev' }

function ended(over: Partial<Orchestration> = {}, legacy = false): Orchestration {
  const run = newOrchestration(path, { agent: 'codex', model: 'default' }, 1)
  run.settings.where = 'environment'
  run.goal = 'Open the shop'
  startRun(run, 2)
  applyPlan(run, { phases: [{ title: 'Build', goal: 'Build it' }] }, 3)
  run.status = 'done'
  run.phases[0]!.status = 'done'
  run.checks = 1
  run.lastCheck = 'complete'
  run.summary = 'Opened'
  run.events.push({ at: 9, kind: 'done', text: 'goal met' })
  if (legacy) delete run.format
  const { chats, ...rest } = over
  // Chats are keyed by a persona the run has.
  if (chats) run.chats = { [run.personas[0]!.id]: Object.values(chats)[0]! }
  return Object.assign(run, rest)
}

/** What the phone reads from the environment for a copy saved by `driver`. */
function read(run: Orchestration, driver: string | null = null, rev = 7): TeamRun {
  return readTeam(path, wrapRun(JSON.stringify(run), driver, at), new Map([[run.id, rev]]))!
}

const label = (team: TeamRun) => outcomeLabels[sharedOutcome(team.run, team.driver).result]

describe('team outcomes on the phone', () => {
  it('only authorizes the last check for an explicitly confirmed, unchanged, released run', () => {
    const team = read(ended({ status: 'paused', lastCheck: 'stuck', summary: undefined }))
    const action = { kind: 'resume', team, recheck: true } as const
    expect(pausedRecheck(team, { kind: 'resume', team })).toBeNull()
    expect(pausedRecheck({ ...team, driver: 'environment' }, action)).toBeNull()
    const released = read(team.run, ENVIRONMENT)
    expect(pausedRecheck(released, { ...action, team: released })?.recheckRequested).toBe(true)
    expect(pausedRecheck({ ...team, rev: team.rev + 1 }, action)).toBeNull()
    const saved = pausedRecheck(team, action)!
    expect(team.run.recheckRequested).toBeUndefined()
    expect(read(saved).run.recheckRequested).toBe(true)
    expect(saved.checks).toBe(1)
    expect(pausedRecheck({ ...team, run: saved }, action)).toBeNull()
  })
  it('keeps every result distinct, with the recorded reasons', () => {
    expect(label(read(ended({ outcome: { kind: 'complete', at: 9 } })))).toBe('Complete')
    const stuck = read(ended({ lastCheck: 'stuck', outcome: { kind: 'incomplete', at: 9, reason: 'noProgress', detail: 'Tests fail.' } }))
    expect(label(stuck)).toBe('Incomplete')
    expect(outcomeNotes(sharedOutcome(stuck.run))).toEqual({
      keys: ['The goal is not met. Nothing restarts by itself.', 'The completion check found work left and added none.'], detail: 'Tests fail.',
    })
    const limit = read(ended({ checks: MAX_CHECKS, lastCheck: 'added', outcome: { kind: 'incomplete', at: 9, reason: 'checkLimit' } }))
    expect(label(limit)).toBe('Incomplete')
    expect(outcomeNotes(sharedOutcome(limit.run))?.keys).toContain('The last check added work. Delivery and any remaining phases are on hold until you revise the goal or request a new phase.')
    expect(label(read(ended({ outcome: { kind: 'unverified', at: 9 } })))).toBe('Unverified')
    const skipped = ended({ outcome: { kind: 'exceptions', at: 9, reason: 'exception' } })
    skipped.phases.push({ ...skipped.phases[0]!, id: 'optional', title: 'Optional', skipped: true })
    expect(label(read(skipped))).toBe('Complete with exceptions')
    expect(label(read(ended({ status: 'paused', note: 'Stopped.', noteCode: { code: 'stopped' } })))).toBe('Stopped')
    expect(label(read(ended({ status: 'paused', note: 'Paused.' })))).toBe('paused')
    expect(label(read(ended({ status: 'failed', note: 'The lead failed.' })))).toBe('failed')
    expect(outcomeNotes(sharedOutcome(read(ended({ outcome: { kind: 'complete', at: 9 } })).run))).toBeNull()
  })

  it('never shows a known incomplete result as finished on the board', () => {
    const chats = { c: { id: 'c', status: 'done' } } as never
    for (const run of [
      ended({ lastCheck: 'stuck', chats: { lead: 'c' } }),
      ended({ checks: MAX_CHECKS, lastCheck: 'added', chats: { lead: 'c' } }),
      ended({ status: 'paused', chats: { lead: 'c' }, outcome: { kind: 'incomplete', at: 9, reason: 'noProgress' } }),
    ]) {
      const team = read(run)
      expect(sharedOutcome(team.run).result).toBe('incomplete')
      expect(teamSection(team.run, chats)).toBe('waiting')
    }
    // A verified one with settled chats leaves the board; an unverified one stays, but not as finished.
    expect(teamSection(read(ended({ chats: { lead: 'c' }, outcome: { kind: 'complete', at: 9 } })).run, chats)).toBeNull()
    expect(teamSection(read(ended({ chats: { lead: 'c' }, outcome: { kind: 'unverified', at: 9 } })).run, chats)).toBe('idle')
  })

  it('reads older runs without a recorded outcome truthfully, and flags missing observations', () => {
    const legacy = read(ended({ lastCheck: 'stuck' }, true))
    expect(legacy.run.format).toBeUndefined()
    expect(label(legacy)).toBe('Incomplete')
    expect(sharedOutcome(legacy.run).reason).toBeUndefined()
    expect(label(read(ended({}, true)))).toBe('Complete')
    const damaged = JSON.parse(JSON.stringify(ended())) as Record<string, unknown>
    damaged.outcome = { kind: 'complete' }
    const team = read(damaged as unknown as Orchestration)
    expect(label(team)).toBe('Unverified')
    expect(outcomeNotes(sharedOutcome(team.run))?.keys).toContain('Some saved observations were unreadable. Timings may be missing.')
  })

  it('shows a coordinator copy as running and remote, never with its old outcome', () => {
    const run = ended({ status: 'running', outcome: { kind: 'incomplete', at: 9, reason: 'noProgress' } })
    delete run.summary
    const team = read(run, ENVIRONMENT)
    expect(team.run.status).toBe('running')
    expect(sharedOutcome(team.run, team.driver)).toMatchObject({ result: 'running', remote: true })
    expect(sharedOutcome(team.run, team.driver).reason).toBeUndefined()
  })

  it('queues a follow-up against the incomplete revision without resuming or changing the cached record', () => {
    const team = read(ended({ status: 'paused', lastCheck: 'stuck', outcome: { kind: 'incomplete', at: 9, reason: 'noProgress' } }))
    const action = { kind: 'steer' as const, team, text: 'Add a phase for export', payload: { kind: 'message' as const } }
    const saved = pausedAnswer(team, action, 'm-1')!
    expect(saved.messages?.at(-1)?.text).toBe(action.text)
    expect(saved.status).toBe('paused')
    expect(saved.outcome).toEqual(team.run.outcome)
    expect(team.run.messages).toBeUndefined()
    expect(pausedAnswer({ ...team, rev: team.rev + 1 }, action, 'm-2')).toBeNull()
    expect(pausedAnswer(team, { ...action, payload: { kind: 'message', recipient: 'team' } }, 'm-3')).toBeNull()
  })

  it('an answer to an explicitly paused incomplete run is only saved, against the revision read', () => {
    const run = ended({ status: 'paused', note: 'Paused.', outcome: { kind: 'incomplete', at: 9, reason: 'noProgress' } })
    run.phases[0]!.status = 'working'
    run.decisions = [{ id: 'd1', kind: 'question', phase: run.phases[0]!.id, status: 'pending', revision: 0, question: 'Which receipts?', at: 9 }]
    const team = read(run)
    const action = { kind: 'steer' as const, team, payload: { kind: 'answer' as const, id: 'd1', revision: 0, answer: 'Paper', action: 'answer' as const, attachments: [] } }
    const saved = pausedAnswer(team, action, 'm-1')!
    expect(saved.decisions?.[0]).toMatchObject({ status: 'answered', answer: 'Paper' })
    expect(saved.status).toBe('paused')
    expect(saved.waiting).toBeUndefined()
    expect(saved.revision).toBe((team.run.revision ?? 0) + 1)
    expect(sharedOutcome(saved).result).toBe('incomplete')
    // The answered copy, read back: a second answer to the same decision is refused.
    const after = read(saved, null, 8)
    expect(pausedAnswer(after, { ...action, team: after }, 'm-3')).toBeNull()
    // A stale read (another revision) is refused: the first valid answer wins.
    expect(pausedAnswer({ ...team, rev: 8 }, action, 'm-2')).toBeNull()
  })
})

it('an edited goal stays queued after sync and failed recheck details exclude retry advice', () => {
  const run = ended({ status: 'failed', note: 'Offline. Resume to try again.', noteCode: { code: 'turnError', detail: 'Offline' },
    outcome: { kind: 'incomplete', at: 9, reason: 'checkLimit' } })
  expect(recoveryFailure(run)?.detail).toBe('Offline')
  expect(resumable(run, nextJob(run))).toBe(false)
  expect(addMessage(run, 'Add a receipt', { goal: true })).toBeTruthy()
  const restored = read(run).run
  expect(recoveryAdvice(restored, nextJob(restored))).toBe('queued')
})
