import { describe, expect, it } from 'vitest'
import { act, startRun } from '~/slices/apply'
import { newRun } from '~/slices/record'
import { sliceEnvelope } from '~/slices/shared'
import type { SliceRun } from '~/types/slices'
import { runEnvelope } from '~/utils/sharedRuns'
import { newOrchestration } from '~/utils/orchestration'
import { sliceRuns, type SliceRunName } from '../../../tests/fixtures/sliceRuns'
import {
  SLICE_REFUSED, agentsOf, mayBeHeld, needsKey, notStarted, readSlices, restingRun, sliceMessage, startingRun, withoutCoordinator, wrapSlices, type SliceTeam,
} from './slices'

const NOW = 1_800_000_000_000
const AT = { hostId: 'j', instance: 'dev' }
const PATH = 'env://j/dev/home/agent/work/shop'
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

const example = (name: SliceRunName): SliceRun => ({ ...copy(sliceRuns(NOW)[name]), projectPath: PATH })
const team = (name: SliceRunName, held = true): SliceTeam => ({ run: example(name), held, rev: 7 })
const providerRun = (name: SliceRunName, held: boolean): SliceTeam => {
  const t = team(name, held)
  t.run.settings.reviewer = { agent: 'deepseek', model: 'default', effort: null }
  return t
}
const draft = () => newRun({ id: 'o-new', projectPath: PATH, goal: 'Export orders', settings: { ...example('plan').settings } }, NOW)

describe('reading a run of slices', () => {
  const run = { ...example('plan'), projectPath: 'env://@/home/agent/work/shop' }
  const revisions = new Map([[run.id, 7], ['o-old', 3]])
  const read = (json: string, at = AT) => readSlices(at, json, revisions)

  it('gives the project its name on this phone', () => {
    expect(read(sliceEnvelope(JSON.stringify(run), true))).toMatchObject({ held: true, rev: 7, run: { id: 'o-plan', projectPath: PATH, status: 'waiting' } })
  })

  it('writes what it reads, without this phone\'s name for the environment', () => {
    const file = wrapSlices(example('building'), true, AT)
    expect(file).not.toContain('env://j')
    expect(file.slice(0, 200)).toContain('"driver":"environment"')
    expect(readSlices(AT, file, new Map([['o-building', 1]]))?.run).toEqual(copy(example('building')))
  })

  it('leaves alone what is none, broken, newer, deleted or of another environment', () => {
    const old = { ...newOrchestration(PATH, { agent: 'claude', model: 'haiku', effort: null, mode: 'auto' }, 1), id: 'o-old' }
    for (const json of [
      runEnvelope(JSON.stringify(old), 'environment', 2),
      '', '{', 'null', '[]', '"x"', '{"mango":"orchestration-v3","v":3}',
      sliceEnvelope(JSON.stringify(run), true).slice(0, -40),
      JSON.stringify({ mango: 'orchestration-v4', v: 4, driver: null, run: { ...run, format: 4 } }),
      JSON.stringify({ mango: 'orchestration-v3', v: 3, driver: null, run: { ...run, format: 4 } }),
      sliceEnvelope(JSON.stringify({ ...run, projectPath: 'env://other/dev/home/agent/work/shop' }), true),
      sliceEnvelope(JSON.stringify({ ...run, projectPath: '/home/agent/work/shop' }), true),
      sliceEnvelope(JSON.stringify({ ...run, id: 'o-unknown' }), true),
    ]) expect(read(json)).toBeNull()
  })

  it('says that a run at rest is held by nobody, whatever its file says', () => {
    expect(read(sliceEnvelope(JSON.stringify({ ...run, status: 'paused', rest: { reason: 'person', at: 1 } }), true))?.held).toBe(false)
  })
})

describe('a coordinator that is gone', () => {
  it('leaves a run at work paused as of its last sign of life', () => {
    const t = team('building')
    const gone = withoutCoordinator(t)
    expect(gone).toMatchObject({ held: false, run: { status: 'paused', rest: { reason: 'gone' }, updatedAt: t.run.updatedAt } })
    expect(gone.run.slices.every(s => !s.now)).toBe(true)
    expect(t.run.status).toBe('running')
  })
  it('leaves a waiting run waiting', () => {
    const gone = withoutCoordinator(team('plan'))
    expect(gone).toMatchObject({ held: false, run: { status: 'waiting', rest: { reason: 'plan' } } })
  })
  it('is only asked about where somebody should be', () => {
    expect([team('building'), team('building', false), team('plan')].map(mayBeHeld)).toEqual([true, true, true])
    expect([team('plan', false), team('paused', false), team('done', false)].map(mayBeHeld)).toEqual([false, false, false])
  })
})

describe('to a run that is held', () => {
  it('goes a message the coordinator reads', () => {
    const t = team('building')
    expect(sliceMessage(t, t, { kind: 'say', id: 'n1', text: ' Keep it short. ' }, 'msg-1', NOW)).toEqual({
      v: 1, id: 'msg-1', text: 'Keep it short.', goal: false, steer: false, payload: { kind: 'slices', action: { kind: 'say', id: 'n1', text: ' Keep it short. ' } },
    })
    const plan = team('plan')
    const { text } = sliceMessage(plan, plan, { kind: 'approve' }, 'msg-2', NOW)
    expect(text.trim()).not.toBe('')
    expect(plan.run).toEqual(example('plan'))
  })

  it('nothing goes that does not fit any more', () => {
    const seen = team('plan')
    const latest = copy(seen)
    act(latest.run, { kind: 'approve' }, NOW)
    expect(() => sliceMessage(latest, seen, { kind: 'approve' }, 'm', NOW)).toThrow(SLICE_REFUSED.moved)
    expect(() => sliceMessage(seen, seen, { kind: 'again', slice: 'charge' }, 'm', NOW)).toThrow(SLICE_REFUSED.moved)
  })

  it('a yes is only to the plan that was read', () => {
    const seen = team('plan')
    const latest = copy(seen)
    latest.run.plan!.at += 1000
    expect(() => sliceMessage(latest, seen, { kind: 'approve' }, 'm', NOW)).toThrow(SLICE_REFUSED.replanned)
  })

  it('words are refused when they are too long, never cut', () => {
    const t = team('building')
    expect(() => sliceMessage(t, t, { kind: 'say', id: 'n', text: 'x'.repeat(20_001) }, 'm', NOW)).toThrow(SLICE_REFUSED.long)
    const attachments = [{ id: 'a', name: 'a.png', path: '/a.png', mime: 'image/png', size: 1, kind: 'image' as const, thumb: 'x'.repeat(2_000_001) }]
    expect(() => sliceMessage(t, t, { kind: 'say', id: 'n', text: 'x', attachments }, 'm', NOW)).toThrow(SLICE_REFUSED.large)
  })

  it('a run with a provider can be answered', () => {
    const t = providerRun('plan', true)
    expect(sliceMessage(t, t, { kind: 'approve' }, 'm', NOW).payload.action).toEqual({ kind: 'approve' })
  })
})

describe('to a run nobody holds', () => {
  it('an action that makes it go on leaves it running, any other one does not', () => {
    const plan = team('plan', false)
    expect(restingRun(plan, { kind: 'act', team: plan, action: { kind: 'approve' } }, NOW).status).toBe('running')
    const paused = team('paused', false)
    const told = restingRun(paused, { kind: 'act', team: paused, action: { kind: 'say', id: 'n', text: 'Use the old table.' } }, NOW)
    expect(told.status).toBe('paused')
    expect(told.notes.at(-1)?.text).toBe('Use the old table.')
    expect(told.seq).toBeGreaterThan(paused.run.seq)
    expect(restingRun(paused, { kind: 'resume', team: paused }, NOW).status).toBe('running')
  })

  it('with a provider it does not go on from the phone, but takes what changes nothing about that', () => {
    const paused = providerRun('paused', false)
    expect(() => restingRun(paused, { kind: 'resume', team: paused }, NOW)).toThrow(SLICE_REFUSED.provider)
    const plan = providerRun('plan', false)
    expect(() => restingRun(plan, { kind: 'act', team: plan, action: { kind: 'approve' } }, NOW)).toThrow(SLICE_REFUSED.provider)
    expect(restingRun(paused, { kind: 'act', team: paused, action: { kind: 'say', id: 'n', text: 'Hi' } }, NOW).status).toBe('paused')
  })

  it('is put away and comes back, and is not paused twice', () => {
    const done = team('done', false)
    const away = restingRun(done, { kind: 'archive', team: done, away: true }, NOW)
    expect(away).toMatchObject({ archived: true, seq: done.run.seq + 1, status: 'done' })
    expect(restingRun({ ...done, run: away }, { kind: 'archive', team: done, away: false }, NOW).archived).toBeUndefined()
    expect(() => restingRun(done, { kind: 'pause', team: done }, NOW)).toThrow(SLICE_REFUSED.resting)
    expect(() => restingRun(done, { kind: 'resume', team: done }, NOW)).toThrow(SLICE_REFUSED.moved)
    expect(() => restingRun(team('building'), { kind: 'archive', team: done, away: true }, NOW)).toThrow(SLICE_REFUSED.working)
  })
})

describe('starting', () => {
  const none = { teams: [], slices: [] }
  it('hands over a run at work, always in Full auto', () => {
    const d = draft()
    d.settings.mode = 'ask'
    expect(startingRun(d, none, NOW)).toMatchObject({ status: 'running', settings: { mode: 'auto' } })
    expect(d.status).toBe('draft')
  })
  it('is refused without a goal, with a provider, and beside a run of either kind that is not over', () => {
    expect(() => startingRun({ ...draft(), goal: ' ' }, none, NOW)).toThrow(SLICE_REFUSED.noGoal)
    const d = draft()
    d.settings.planner = { agent: 'deepseek', model: 'default', effort: null }
    expect(needsKey(d)).toBe(true)
    expect(() => startingRun(d, none, NOW)).toThrow(SLICE_REFUSED.provider)
    expect(() => startingRun(draft(), { teams: [], slices: [team('paused', false)] }, NOW)).toThrow(SLICE_REFUSED.unfinished)
    const old = newOrchestration(PATH, { agent: 'claude', model: 'haiku', effort: null, mode: 'auto' }, 1)
    old.status = 'paused'
    expect(() => startingRun(draft(), { teams: [{ run: old, driver: null, rev: 1 }], slices: [] }, NOW)).toThrow(SLICE_REFUSED.unfinished)
    old.archived = true
    const over = [team('done', false), team('draft', false)]
    expect(startingRun(draft(), { teams: [{ run: old, driver: null, rev: 1 }], slices: over }, NOW).status).toBe('running')
  })
  it('that failed leaves a run Resume goes on with', () => {
    const run = draft()
    startRun(run, NOW)
    const back = notStarted(run, NOW)
    expect(back.status).toBe('paused')
    expect(back.seq).toBeGreaterThan(run.seq)
    expect(restingRun({ run: back, held: false, rev: 1 }, { kind: 'resume', team: { run: back, held: false, rev: 1 } }, NOW).status).toBe('running')
  })
  it('needs every agent once', () => {
    expect(agentsOf(draft())).toEqual(['claude', 'codex'])
  })
})
