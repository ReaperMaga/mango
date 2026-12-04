import { describe, expect, it } from 'vitest'
import type { Thread } from '~/types/chat'
import { SETTLED_PREVIEW, chatSections, groupByProject, groupSummary, movedChats, needsYou, sectionOfEach } from './homeGroups'

const chat = (id: string, projectPath: string, updatedAt: number, over: Partial<Thread> = {}): Thread => ({
  id, projectPath, title: id, agent: 'claude', model: '', mode: 'ask', status: 'working', messages: [], createdAt: 1, updatedAt, seen: true, ...over,
})

const MANGO = 'env://h1/dev/home/agent/work/mango'
const JOURNAL = 'env://h1/dev/home/agent/work/journalbridge'

describe('groupByProject', () => {
  it('makes a folder per project, the one with the latest activity first', () => {
    const groups = groupByProject([chat('a', MANGO, 10), chat('b', JOURNAL, 30), chat('c', MANGO, 20)])
    expect(groups.map(g => [g.name, g.chats.map(c => c.id)])).toEqual([
      ['journalbridge', ['b']],
      ['mango', ['c', 'a']],
    ])
    expect(groups[1]!.latest).toBe(20)
  })

  it('shows the dot of the chat that needs you most', () => {
    const [g] = groupByProject([chat('a', MANGO, 30), chat('b', MANGO, 10, { status: 'waiting' }), chat('c', MANGO, 20, { status: 'error' })])
    expect(g!.top!.id).toBe('b')
  })

  it('counts the chats that are working now', () => {
    const [g] = groupByProject([chat('a', MANGO, 3, { status: 'running' }), chat('b', MANGO, 2, { status: 'queued' }), chat('c', MANGO, 1)])
    expect(g!.working).toBe(2)
    expect(groupSummary(g!)).toBe('3 chats · 2 working')
  })

  it('has nothing for no chats', () => {
    expect(groupByProject([])).toEqual([])
  })

  it('says how many chats are in a folder', () => {
    expect(groupSummary({ chats: [chat('a', MANGO, 1)], working: 0 })).toBe('1 chat')
  })
})

describe('groupSummary with chats that need you', () => {
  it('says who needs you before who is working', () => {
    const [g] = groupByProject([chat('a', MANGO, 3, { status: 'waiting' }), chat('b', MANGO, 2, { status: 'running' }), chat('c', MANGO, 1, { status: 'done' })])
    expect(g!.needs).toBe(1)
    expect(groupSummary(g!)).toBe('3 chats · 1 needs you · 1 working')
  })

  it('counts a failed run as needing you', () => {
    expect(needsYou(chat('a', MANGO, 1, { status: 'error' }))).toBe(true)
    expect(needsYou(chat('a', MANGO, 1, { status: 'done' }))).toBe(false)
    expect(needsYou(chat('a', MANGO, 1, { status: 'waiting', archived: true }))).toBe(false)
  })
})

describe('chatSections', () => {
  const NOW = 10_000_000
  const MIN = 60_000
  const said = (role: 'user' | 'agent') => [{ id: role, role, parts: [{ type: 'text' as const, text: 'hi' }], createdAt: 1 }]
  /** A chat whose last message the agent wrote `minutesAgo` minutes before NOW. */
  const ran = (id: string, minutesAgo: number, over: Partial<Thread> = {}) => chat(id, MANGO, NOW - minutesAgo * MIN, { status: 'working', messages: said('agent'), ...over })
  const ids = (l: Thread[]) => l.map(c => c.id)

  it('sorts chats into needs you, working, unsettled and settled', () => {
    const s = chatSections([
      chat('done', MANGO, NOW - 5 * MIN, { status: 'done' }),
      chat('ask', MANGO, NOW - 5 * MIN, { status: 'waiting' }),
      ran('idle', 60),
      chat('fail', MANGO, NOW - 5 * MIN, { status: 'error' }),
      chat('run', MANGO, NOW - 60 * MIN, { status: 'running' }),
    ], () => null, NOW)
    expect(ids(s.needs)).toEqual(['ask', 'fail'])
    expect(ids(s.working)).toEqual(['run'])
    expect(ids(s.unsettled)).toEqual(['idle'])
    expect(ids(s.settled)).toEqual(['done'])
  })

  it('keeps a chat whose run just ended under working for ten minutes, then drops it to unsettled', () => {
    const at = (minutes: number) => chatSections([ran('a', minutes)], () => null, NOW)
    expect(ids(at(9).working)).toEqual(['a'])
    expect(ids(at(9).unsettled)).toEqual([])
    expect(ids(at(10).working)).toEqual([])
    expect(ids(at(10).unsettled)).toEqual(['a'])
  })

  it('keeps a running chat under working however long it has been quiet', () => {
    const s = chatSections([chat('a', MANGO, NOW - 120 * MIN, { status: 'running' }), chat('b', MANGO, NOW - 120 * MIN, { status: 'queued' })], () => null, NOW)
    expect(ids(s.working)).toEqual(['a', 'b'])
  })

  it('does not hold a chat in working for the buffer unless an agent spoke last', () => {
    const fresh = chat('new', MANGO, NOW - MIN, { status: 'working', messages: [] })
    const asked = chat('asked', MANGO, NOW - MIN / 2, { status: 'working', messages: said('user') })
    const s = chatSections([fresh, asked], () => null, NOW)
    expect(s.working).toEqual([])
    expect(ids(s.unsettled)).toEqual(['asked', 'new'])
  })

  it('moves a chat that needs you at once, buffer or not', () => {
    const s = chatSections([ran('a', 1, { status: 'waiting' })], () => null, NOW)
    expect(ids(s.needs)).toEqual(['a'])
    expect(s.working).toEqual([])
  })

  it('puts waiting before failed, then newest first', () => {
    const s = chatSections([chat('old', MANGO, 1, { status: 'waiting' }), chat('fail', MANGO, 9, { status: 'error' }), chat('new', MANGO, 5, { status: 'waiting' })], () => null, NOW)
    expect(ids(s.needs)).toEqual(['new', 'old', 'fail'])
  })

  it('treats a run going on another computer as working, and one waiting there as needing you', () => {
    const far = (status: 'running' | 'waiting') => (id: string) => id === 'far' ? { status } : null
    const quiet = [ran('far', 120), ran('idle', 120)]
    expect(ids(chatSections(quiet, far('running'), NOW).working)).toEqual(['far'])
    expect(ids(chatSections(quiet, far('waiting'), NOW).needs)).toEqual(['far'])
    expect(ids(chatSections(quiet, far('waiting'), NOW).unsettled)).toEqual(['idle'])
  })

  it('lists live chats before ones that only just finished', () => {
    const s = chatSections([ran('done', 1), chat('run', MANGO, NOW - 8 * MIN, { status: 'running' })], () => null, NOW)
    expect(ids(s.working)).toEqual(['run', 'done'])
  })

  it('leaves archived chats out', () => {
    const s = chatSections([chat('a', MANGO, 1, { status: 'done', archived: true })], () => null, NOW)
    expect(s).toEqual({ needs: [], working: [], unsettled: [], settled: [] })
  })

  it('previews a handful of settled chats', () => {
    expect(SETTLED_PREVIEW).toBeGreaterThan(0)
  })
})

describe('movedChats', () => {
  const ran = (id: string, over: Partial<Thread> = {}) => chat(id, MANGO, 1, { status: 'working', messages: [], ...over })

  it('lists the chats that changed group, and only those', () => {
    const before = sectionOfEach(chatSections([ran('a'), ran('b'), ran('c', { status: 'done' })], () => null, 1_000_000))
    const now = sectionOfEach(chatSections([ran('a', { status: 'done' }), ran('b'), ran('c', { status: 'done' })], () => null, 1_000_000))
    expect([...movedChats(before, now)]).toEqual(['a'])
  })

  it('does not count a chat that was not there before (first load, a new chat)', () => {
    expect([...movedChats({}, { x: 'working' })]).toEqual([])
    expect([...movedChats({ a: 'working' }, { a: 'working', b: 'needs' })]).toEqual([])
  })

  it('does not count a chat that left the list', () => {
    expect([...movedChats({ a: 'working' }, {})]).toEqual([])
  })
})
