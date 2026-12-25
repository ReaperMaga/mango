import { describe, expect, it } from 'vitest'
import { recoveryAdvice, recoveryFailure, resumable } from '~/utils/orchestratorView'
import { addMessage, nextJob, MAX_CHECKS, applyPlan, newOrchestration, startRun } from '~/utils/orchestration'
import { patchRun } from '~/utils/runDraft'
import { ENVIRONMENT, sharedOutcome, wrapRun } from '~/utils/sharedRuns'
import type { Orchestration } from '~/types/orchestration'
import { translate } from '@/i18n/translate'
import { outcomeKeys, outcomeNoteKeys, teamSection } from '@/plugins/mission-control/board'
import { REFUSED, heldChange, heldSteer, inboxFile, pausedRecheck, putAway, readTeam, type TeamRun } from './teams'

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

const label = (team: TeamRun) => translate('en', outcomeKeys[sharedOutcome(team.run, team.driver).result])
const notes = (team: TeamRun) => outcomeNoteKeys(sharedOutcome(team.run)).map(key => translate('en', key))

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
    expect(notes(stuck)).toEqual(['The goal is not met. Nothing restarts by itself.', 'The completion check found work left and added none.'])
    expect(sharedOutcome(stuck.run).detail).toBe('Tests fail.')
    const limit = read(ended({ checks: MAX_CHECKS, lastCheck: 'added', outcome: { kind: 'incomplete', at: 9, reason: 'checkLimit' } }))
    expect(label(limit)).toBe('Incomplete')
    expect(notes(limit)).toContain('The last check added work. Delivery and any remaining phases are on hold until you revise the goal or request a new phase.')
    expect(label(read(ended({ outcome: { kind: 'unverified', at: 9 } })))).toBe('Unverified')
    const skipped = ended({ outcome: { kind: 'exceptions', at: 9, reason: 'exception' } })
    skipped.phases.push({ ...skipped.phases[0]!, id: 'optional', title: 'Optional', skipped: true })
    expect(label(read(skipped))).toBe('Complete with exceptions')
    expect(label(read(ended({ status: 'paused', note: 'Stopped.', noteCode: { code: 'stopped' } })))).toBe('Stopped')
    expect(label(read(ended({ status: 'paused', note: 'Paused.' })))).toBe('Paused')
    expect(label(read(ended({ status: 'failed', note: 'The lead failed.' })))).toBe('Failed')
    expect(notes(read(ended({ outcome: { kind: 'complete', at: 9 } })))).toEqual([])
  })

  it('never shows a known incomplete result as finished on the board', () => {
    for (const run of [
      ended({ lastCheck: 'stuck', chats: { lead: 'c' } }),
      ended({ checks: MAX_CHECKS, lastCheck: 'added', chats: { lead: 'c' } }),
      ended({ status: 'paused', chats: { lead: 'c' }, outcome: { kind: 'incomplete', at: 9, reason: 'noProgress' } }),
    ]) {
      const team = read(run)
      expect(sharedOutcome(team.run).result).toBe('incomplete')
      expect(teamSection(team.run)).toBe('waiting')
    }
    // A verified one is finished until the person settles it; an unverified one stays, but not as finished.
    expect(teamSection(read(ended({ chats: { lead: 'c' }, outcome: { kind: 'complete', at: 9 } })).run)).toBe('finished')
    expect(teamSection(read(ended({ chats: { lead: 'c' }, outcome: { kind: 'unverified', at: 9 } })).run)).toBe('idle')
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
    expect(notes(team)).toContain('Some saved observations were unreadable. Timings may be missing.')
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
    const saved = heldSteer(team, action, 'm-1')
    expect(saved.messages?.at(-1)?.text).toBe(action.text)
    expect(saved.status).toBe('paused')
    expect(saved.outcome).toEqual(team.run.outcome)
    expect(team.run.messages).toBeUndefined()
    expect(() => heldSteer({ ...team, rev: team.rev + 1 }, action, 'm-2')).toThrow(REFUSED.changed)
    expect(heldSteer(team, { ...action, payload: { kind: 'message', recipient: 'team' } }, 'm-3').messages?.at(-1)).toMatchObject({ id: 'm-3', recipient: 'team' })
    expect(() => heldSteer(team, { ...action, payload: { kind: 'message', recipient: 'nobody' } }, 'm-4')).toThrow(REFUSED.message)
  })

  it('an answer to an explicitly paused incomplete run is only saved, against the revision read', () => {
    const run = ended({ status: 'paused', note: 'Paused.', outcome: { kind: 'incomplete', at: 9, reason: 'noProgress' } })
    run.phases[0]!.status = 'working'
    run.decisions = [{ id: 'd1', kind: 'question', phase: run.phases[0]!.id, status: 'pending', revision: 0, question: 'Which receipts?', at: 9 }]
    const team = read(run)
    const action = { kind: 'steer' as const, team, payload: { kind: 'answer' as const, id: 'd1', revision: 0, answer: 'Paper', action: 'answer' as const, attachments: [] } }
    const saved = heldSteer(team, action, 'm-1')
    expect(saved.decisions?.[0]).toMatchObject({ status: 'answered', answer: 'Paper' })
    expect(saved.status).toBe('paused')
    expect(saved.waiting).toBeUndefined()
    expect(saved.revision).toBe((team.run.revision ?? 0) + 1)
    expect(sharedOutcome(saved).result).toBe('incomplete')
    // The answered copy, read back: a second answer to the same decision is refused.
    const after = read(saved, null, 8)
    expect(() => heldSteer(after, { ...action, team: after }, 'm-3')).toThrow(REFUSED.answer)
    // A stale read (another revision) is refused: the first valid answer wins.
    expect(() => heldSteer({ ...team, rev: 8 }, action, 'm-2')).toThrow(REFUSED.changed)
  })
})

describe('what the phone saves on a run nobody drives', () => {
  const steer = (team: TeamRun, over = {}) => ({ kind: 'steer' as const, team, text: 'Add receipts', ...over })

  it('takes a message or a goal on a paused, failed and finished run, exactly as the reducer has it', () => {
    for (const status of ['paused', 'failed', 'done'] as const) for (const goal of [undefined, true] as const) {
      const team = read(ended({ status, outcome: status === 'done' ? { kind: 'complete', at: 9 } : undefined }))
      const saved = heldSteer(team, steer(team, { goal }), 'm-1', 50)
      const byHand = JSON.parse(JSON.stringify(team.run)) as Orchestration
      addMessage(byHand, 'Add receipts', { id: 'm-1', goal }, 50)
      expect(saved).toEqual({ ...byHand, updatedAt: 50, revision: (team.run.revision ?? 0) + 1 })
      // Never running: nothing launches an agent. A finished run waits for Resume.
      expect(saved.status).toBe(status === 'done' ? 'paused' : status)
      expect(saved.goal).toBe(goal ? 'Add receipts' : 'Open the shop')
      expect(read(saved).run.messages).toEqual(saved.messages)
    }
  })

  it('refuses what is empty, too long, or goes to nobody, and never cuts it', () => {
    const team = read(ended({ status: 'paused' }))
    const say = (over: object) => () => heldSteer(team, steer(team, over), 'm-1')
    expect(say({ text: '  ' })).toThrow(REFUSED.empty)
    expect(say({ text: 'x'.repeat(4001) })).toThrow(REFUSED.messageLong)
    expect(say({ text: 'x'.repeat(20_001), goal: true })).toThrow(REFUSED.goalLong)
    expect(say({ goal: true, payload: { kind: 'message', recipient: 'team' } })).toThrow(REFUSED.goalRecipient)
    expect(say({ goal: true, text: team.run.goal })).toThrow(REFUSED.sameGoal)
    expect(say({ payload: { kind: 'message', task: 'gone' } })).toThrow(REFUSED.message)
    expect(say({ payload: { kind: 'message', attachments: [{ path: '/etc/passwd' }] } })).toThrow(REFUSED.message)
    expect(say({ payload: { kind: 'answer', id: 'd', revision: 0, answer: 'x'.repeat(4001), action: 'answer' } })).toThrow(REFUSED.messageLong)
    expect(heldSteer(team, steer(team, { text: 'x'.repeat(4000) }), 'm-1').messages?.at(-1)?.text).toHaveLength(4000)
    expect(heldSteer(team, steer(team, { text: 'x'.repeat(20_000), goal: true }), 'm-1').goal).toHaveLength(20_000)
  })

  it('never writes an archived run, one at work, or one kept elsewhere', () => {
    const archived = read(ended({ archived: true }))
    expect(() => heldSteer(archived, steer(archived), 'm-1')).toThrow(REFUSED.message)
    const here = ended({ status: 'paused' })
    here.settings.where = 'here'
    const working = ended({ status: 'running' })
    delete working.summary
    for (const [team, why] of [[read(here), REFUSED.elsewhere], [read(working, 'studio'), REFUSED.elsewhere], [read(working, ENVIRONMENT), REFUSED.driven]] as const) {
      expect(() => heldSteer(team, steer(team), 'm-1')).toThrow(why)
      expect(() => heldChange(team, { kind: 'change', team, change: o => patchRun(o, { title: 'New' }) })).toThrow(why)
    }
    expect(() => inboxFile(read(working, 'studio'), steer(read(working, 'studio')), 'm-1')).toThrow(REFUSED.elsewhere)
    expect(() => inboxFile(read(here), steer(read(here)), 'm-1')).toThrow(REFUSED.elsewhere)
  })

  it('changes the name, the settings and the archive on the revision read, or nothing', () => {
    const team = read(ended({ status: 'paused' }))
    const change = (f: (o: Orchestration) => boolean, latest = team) => heldChange(latest, { kind: 'change', team, change: f }, 60)
    const saved = change(o => patchRun(o, { title: 'Shop', settings: { reviewRounds: 9, signOff: true, commit: false } }, 60))
    expect(saved).toMatchObject({ title: 'Shop', status: 'paused', updatedAt: 60, revision: (team.run.revision ?? 0) + 1 })
    expect(saved.settings).toMatchObject({ reviewRounds: 5, signOff: true, commit: false, where: 'environment' })
    expect(team.run.title).toBe('')
    const put = change(putAway())
    expect(put.archived).toBe(true)
    const away = read(put)
    expect(heldChange(away, { kind: 'change', team: away, change: putAway(false) }).archived).toBeUndefined()
    expect(() => change(() => false)).toThrow(REFUSED.change)
    expect(() => change(o => patchRun(o, {}))).toThrow(REFUSED.change)
    expect(() => change((o) => { o.status = 'running'; return true })).toThrow(REFUSED.change)
    expect(() => change((o) => { o.settings.where = 'here'; return true })).toThrow(REFUSED.change)
    expect(() => change((o) => { o.id = 'other'; return true })).toThrow(REFUSED.change)
    expect(() => change(() => true, { ...team, rev: 8 })).toThrow(REFUSED.changed)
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
