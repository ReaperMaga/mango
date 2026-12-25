import { describe, expect, it } from 'vitest'
import type { Thread } from '~/types/chat'
import { chatSections, groupByProject, movedChats, sectionOfEach } from './homeGroups'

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
  })

  it('has nothing for no chats', () => {
    expect(groupByProject([])).toEqual([])
  })
})

describe('chatSections', () => {
  const ids = (l: Thread[]) => l.map(c => c.id)
  const made = (id: string, createdAt: number, over: Partial<Thread> = {}) => chat(id, MANGO, 1, { createdAt, ...over })

  it('sorts chats into needs you, open and settled, a failed one among the open', () => {
    const s = chatSections([
      made('done', 5, { status: 'done' }), made('ask', 4, { status: 'waiting' }), made('idle', 3), made('fail', 2, { status: 'error' }),
      made('run', 1, { status: 'running' }), made('gone', 6, { status: 'done', archived: true }),
    ])
    expect(ids(s.needs)).toEqual(['ask'])
    expect(ids(s.open)).toEqual(['idle', 'fail', 'run'])
    expect(ids(s.settled)).toEqual(['done'])
  })

  it('keeps a settled chat open while something goes on under it', () => {
    const s = chatSections([made('done', 2, { status: 'done' }), made('busy', 1, { status: 'done' })], () => null, false, c => c.id === 'busy')
    expect([ids(s.open), ids(s.settled)]).toEqual([['busy'], ['done']])
  })

  it('treats a run waiting on another computer as needing you, and one working there as open', () => {
    const far = (status: 'running' | 'waiting') => (id: string) => (id === 'far' ? { status } : null)
    const quiet = [made('far', 2), made('idle', 1)]
    expect(ids(chatSections(quiet, far('running')).open)).toEqual(['far', 'idle'])
    expect(ids(chatSections(quiet, far('waiting')).needs)).toEqual(['far'])
  })

  it('keeps the list\'s order whatever was active last, and goes by age alone across projects', () => {
    const list = [made('placed', 9, { order: 0, updatedAt: 99 }), made('old', 1, { updatedAt: 50 }), made('new', 5)]
    expect(ids(chatSections(list).open)).toEqual(['new', 'old', 'placed'])
    expect(ids(chatSections(list, () => null, true).open)).toEqual(['placed', 'new', 'old'])
  })
})

describe('movedChats', () => {
  const one = (id: string, status: Thread['status'] = 'working') => chat(id, MANGO, 1, { status })

  it('lists the chats that changed group, and only those', () => {
    const before = sectionOfEach(chatSections([one('a'), one('b'), one('c', 'done')]))
    const now = sectionOfEach(chatSections([one('a', 'done'), one('b'), one('c', 'done')]))
    expect([...movedChats(before, now)]).toEqual(['a'])
  })

  it('does not count a chat that was not there before (first load, a new chat), or that left', () => {
    expect([...movedChats({}, { x: 'open' })]).toEqual([])
    expect([...movedChats({ a: 'open' }, { a: 'open', b: 'needs' })]).toEqual([])
    expect([...movedChats({ a: 'open' }, {})]).toEqual([])
  })
})
