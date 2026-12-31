import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from '~/slices/apply'
import type { RunAction, SliceRun } from '~/types/slices'
import { SLICE_REFUSED, type SliceAction, type SliceTeam } from '@/remote/slices'
import { savedRuns, useSliceRuns } from '@/state/sliceRuns'
import { sliceRuns, type SliceRunName } from '../../../tests/fixtures/sliceRuns'
import { busyOf, doSlices, putAway, readRuns, useAsked } from './sync'

const PATH = 'env://j/dev/home/agent/work/shop'
const remote = vi.hoisted(() => ({ allRuns: vi.fn(), sliceAction: vi.fn() }))
vi.mock('@/remote', () => ({ backend: remote }))
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } }))

let n = 0
/** An example under a name of its own: what is on its way is remembered per run. */
const team = (name: SliceRunName, held = true): SliceTeam => {
  const run = JSON.parse(JSON.stringify(sliceRuns(Date.now())[name])) as SliceRun
  return { run: { ...run, id: `o-${name}-${++n}`, projectPath: PATH }, held, rev: 7 }
}
const shows = (id: string) => useSliceRuns.getState().runs[id]
const read = (...slices: SliceTeam[]) => { remote.allRuns.mockResolvedValueOnce({ teams: [], slices }); return readRuns(PATH) }
/** What the coordinator's next copy is, once it has taken the action. */
const taken = (t: SliceTeam, action: RunAction): SliceTeam => {
  const run = JSON.parse(JSON.stringify(t.run)) as SliceRun
  act(run, action, Date.now())
  return { ...t, run, rev: t.rev + 1 }
}
const picked = (t: SliceTeam): RunAction => ({ kind: 'answer', answers: Object.fromEntries(t.run.plan!.questions.map(q => [q.id, q.options.find(o => o !== q.assumed) ?? q.assumed])) })

beforeEach(() => {
  useSliceRuns.setState({ runs: {} })
  remote.allRuns.mockReset()
  remote.sliceAction.mockReset()
})

describe('reading runs', () => {
  it('drops a run that is gone, and leaves those of other projects alone', async () => {
    const [a, b, far] = [team('plan'), team('done', false), team('building')]
    far.run.projectPath = `${PATH}-other`
    useSliceRuns.setState({ runs: { [a.run.id]: a, [far.run.id]: far } })
    await read(b)
    expect(Object.keys(useSliceRuns.getState().runs).sort()).toEqual([b.run.id, far.run.id].sort())
    remote.allRuns.mockResolvedValueOnce({ teams: [], slices: [] })
    await readRuns({ hostId: 'j', instance: 'dev' })
    expect(useSliceRuns.getState().runs).toEqual({})
  })

  it('never puts an older copy over a newer one', async () => {
    const t = team('building')
    await read({ ...t, rev: 9 })
    await read({ ...t, rev: 8, run: { ...t.run, title: 'old' } })
    expect(shows(t.run.id)).toMatchObject({ rev: 9, run: { title: t.run.title } })
  })

  it('keeps a run that was started while an older look was on its way', async () => {
    const t = team('planning')
    let answer = (_: unknown) => {}
    remote.allRuns.mockReturnValueOnce(new Promise((r) => { answer = r }))
    const look = readRuns(PATH)
    remote.sliceAction.mockResolvedValueOnce(t)
    await doSlices(PATH, { kind: 'start', run: t.run })
    answer({ teams: [], slices: [] })
    await look
    expect(shows(t.run.id)).toBeDefined()
  })

  it('leaves out of what was saved whatever it cannot read', () => {
    const t = team('questions')
    const saved = savedRuns({ runs: { [t.run.id]: t, other: t, 'o-x': { run: { format: 9 }, rev: 1 }, 'o-y': null, 'o-z': { run: t.run } } })
    expect(Object.keys(saved)).toEqual([t.run.id])
    expect(savedRuns(null)).toEqual({})
  })
})

describe('a run its coordinator has', () => {
  it('is told to try again, not resumed', async () => {
    const t = team('plan')
    t.run.rest = { reason: 'failed', at: 1 }
    await read(t)
    remote.sliceAction.mockResolvedValueOnce(null)
    await doSlices(PATH, { kind: 'resume', team: t })
    expect(remote.sliceAction).toHaveBeenCalledWith(PATH, { kind: 'act', team: t, action: { kind: 'now' } })
    expect(shows(t.run.id)!.run.status).toBe('running')
    expect(useAsked.getState()[t.run.id]).toBeUndefined()
  })

  it('shows an answer at once, until the copy that has it is there', async () => {
    const t = team('questions')
    await read(t)
    remote.sliceAction.mockResolvedValueOnce(null)
    const action = picked(t)
    await doSlices(PATH, { kind: 'act', team: shows(t.run.id)!, action })
    const answered = () => shows(t.run.id)!.run.plan!.questions[0]!.answer
    expect(answered()).toBeDefined()
    // The environment's copy from before crosses it.
    await read({ ...t, rev: 8 })
    expect(answered()).toBeDefined()
    const after = taken(t, action)
    await read({ ...after, rev: 9 })
    expect(shows(t.run.id)!.run).toEqual(after.run)
  })

  it('takes back what could not be sent, and says why', async () => {
    const t = team('questions')
    await read(t)
    remote.sliceAction.mockRejectedValueOnce(new Error('no way'))
    await expect(doSlices(PATH, { kind: 'act', team: t, action: { kind: 'approve' } })).rejects.toThrow('no way')
    expect(shows(t.run.id)!.run.plan!.approvedAt).toBeUndefined()
  })

  it('refuses what does not fit any more without asking', async () => {
    const t = team('building')
    await read(t)
    await expect(doSlices(PATH, { kind: 'act', team: t, action: { kind: 'approve' } })).rejects.toThrow(SLICE_REFUSED.moved)
    expect(remote.sliceAction).not.toHaveBeenCalled()
  })

  it('takes the record itself when the coordinator was gone after all', async () => {
    const t = team('questions')
    await read(t)
    const after = { ...taken(t, { kind: 'approve' }), rev: 12 }
    remote.sliceAction.mockResolvedValueOnce(after)
    await doSlices(PATH, { kind: 'act', team: t, action: { kind: 'approve' } })
    expect(shows(t.run.id)).toEqual(after)
  })

  it('says that it pauses until its copy does', async () => {
    const t = team('building')
    await read(t)
    remote.sliceAction.mockResolvedValueOnce(null)
    await doSlices(PATH, { kind: 'pause', team: t } satisfies SliceAction)
    const asked = useAsked.getState()[t.run.id]
    expect(busyOf(t.run, asked)).toBe('pausing')
    expect(busyOf({ ...t.run, status: 'paused' }, asked)).toBeUndefined()
    // Resumed since: that pause is over.
    expect(busyOf({ ...t.run, runningSince: 5 }, asked)).toBeUndefined()
  })
})

describe('a new goal instead of a run', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const kinds = () => remote.sliceAction.mock.calls.map(([, action]) => action.kind)
  const puts = (t: SliceTeam) => remote.sliceAction.mockImplementation(async (_: string, action: SliceAction) => (action.kind === 'archive' ? { ...t, held: false, rev: 20, run: { ...t.run, archived: true } } : null))

  it('ends the coordinator that waits, and puts the run away once nobody has it', async () => {
    const t = team('plan')
    await read(t)
    puts(t)
    let looks = 0
    remote.allRuns.mockImplementation(async () => ({ teams: [], slices: [++looks < 3 ? t : { ...t, held: false, rev: 8 }] }))
    const away = putAway(PATH, t.run.id)
    await vi.runAllTimersAsync()
    await away
    expect(looks).toBe(3)
    expect(kinds()).toEqual(['stop', 'archive'])
    expect(remote.sliceAction.mock.calls[1]![1].team.held).toBe(false)
    expect(shows(t.run.id)!.run.archived).toBe(true)
  })

  it('says so when it does not end, and does not wait for ever', async () => {
    const t = team('plan')
    puts(t)
    await read(t)
    remote.allRuns.mockResolvedValue({ teams: [], slices: [t] })
    const away = expect(putAway(PATH, t.run.id)).rejects.toThrow(SLICE_REFUSED.stays)
    await vi.runAllTimersAsync()
    await away
    expect(kinds()).toEqual(['stop'])
  })

  it('leaves alone what another device put away meanwhile', async () => {
    const t = team('plan')
    puts(t)
    await read(t)
    remote.allRuns.mockResolvedValue({ teams: [], slices: [{ ...t, held: false, rev: 9, run: { ...t.run, archived: true } }] })
    await putAway(PATH, t.run.id)
    expect(kinds()).toEqual(['stop'])
  })
})
