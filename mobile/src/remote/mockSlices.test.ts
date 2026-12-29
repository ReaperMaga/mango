import { describe, expect, it, vi } from 'vitest'
import type { SliceRun } from '~/types/slices'
import type { Thread } from '~/types/chat'
import { headlineOf, needsOf } from '~/slices/view'
import { MOCK_RUNS_PATH } from './mockRuns'
import { createMockSlices, MOCK_SLICES, mockSlicesId, parseMockSlices, type MockSlices } from './mockSlices'
import { SLICE_REFUSED, type AllRuns } from './slices'

const NOTHING: AllRuns = { teams: [], slices: [] }
function preview(...names: MockSlices[]) {
  const chats = new Map<string, Thread>()
  const mock = createMockSlices(names, { pace: 0, chat: t => { chats.set(t.id, t) } })
  const get = (id: string) => mock.list(MOCK_RUNS_PATH).find(t => t.run.id === id)!
  let n = 0
  return { mock, chats, get, act: (action: Parameters<typeof mock.act>[1]) => mock.act(MOCK_RUNS_PATH, action, NOTHING, () => `m${++n}`) }
}
const until = (is: () => boolean) => vi.waitFor(() => { if (!is()) throw new Error('not yet') }, { timeout: 4000, interval: 5 })

describe('the runs of slices in the preview', () => {
  it('takes its states from the address', () => {
    expect(parseMockSlices('?slices=plan,nope,done')).toEqual(['plan', 'done'])
    expect(parseMockSlices('?slices=all')).toEqual([...MOCK_SLICES])
    expect(parseMockSlices('?runs=all')).toEqual([])
  })

  it('shows every state as the phone reads it, each under its own name', () => {
    const { mock } = preview(...MOCK_SLICES.filter(n => n !== 'live'))
    const list = mock.list(MOCK_RUNS_PATH)
    expect(new Set(list.map(t => t.run.id)).size).toBe(MOCK_SLICES.length - 1)
    for (const { run } of list) expect(headlineOf(run, needsOf(run)).says.code).toBeTruthy()
    expect(mock.list('env://other/dev/home/agent/x')).toEqual([])
  })

  it('plans a goal, waits for the yes, and builds it to the end', async () => {
    const { chats, get, act } = preview('live')
    const id = mockSlicesId('live')
    await until(() => get(id).run.status === 'waiting')
    expect(get(id)).toMatchObject({ held: true, run: { slices: expect.arrayContaining([expect.anything()]) } })
    await act({ kind: 'act', team: get(id), action: { kind: 'approve' } })
    // Whatever the simulation asks on the way gets the first answer there is for it.
    await until(() => {
      const team = get(id)
      const need = needsOf(team.run).find(n => !n.quiet && n.buttons[0]?.does.do === 'act')
      const does = need?.buttons[0]?.does
      if (team.run.status === 'waiting' && does?.do === 'act') void act({ kind: 'act', team, action: does.action })
      return team.run.status === 'done'
    })
    expect(get(id).run.slices.every(s => s.state === 'merged')).toBe(true)
    expect([...chats.values()].every(t => t.team?.run === id && t.simulated)).toBe(true)
  })

  it('stops a run that waits and goes on with it', async () => {
    const { get, act } = preview('aside')
    const id = mockSlicesId('aside')
    await act({ kind: 'stop', team: get(id) })
    await until(() => !get(id).held)
    expect(get(id).run.status).toBe('paused')
    await act({ kind: 'resume', team: get(id) })
    expect(get(id).run.status).not.toBe('paused')
  })

  it('refuses a second goal while one is not over', async () => {
    const { mock, get } = preview('building')
    const draft: SliceRun = { ...get(mockSlicesId('building')).run, id: 'o-new', status: 'draft' }
    await expect(mock.act(MOCK_RUNS_PATH, { kind: 'start', run: draft }, { teams: [], slices: mock.list(MOCK_RUNS_PATH) }, () => 'x')).rejects.toThrow(SLICE_REFUSED.unfinished)
  })
})
