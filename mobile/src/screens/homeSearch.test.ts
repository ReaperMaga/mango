import { describe, expect, it } from 'vitest'
import type { Message, Thread } from '~/types/chat'
import { filterChats, matchesChat, searchTerms } from './homeSearch'

const say = (role: Message['role'], text: string, over: Partial<Message> = {}): Message => ({ id: Math.random().toString(36), role, parts: [{ type: 'text', text }], createdAt: 1, ...over })
const chat = (id: string, title: string, messages: Message[] = [], over: Partial<Thread> = {}): Thread => ({
  id, projectPath: 'env://h1/dev/home/agent/work/mango', title, agent: 'claude', model: '', mode: 'ask', status: 'working', messages, createdAt: 1, updatedAt: 1, seen: true, ...over,
})

describe('searchTerms', () => {
  it('splits on spaces and ignores case and blanks', () => {
    expect(searchTerms('  Dark   MODE ')).toEqual(['dark', 'mode'])
    expect(searchTerms('   ')).toEqual([])
  })
})

describe('matchesChat', () => {
  const c = chat('a', 'Add dark mode', [say('user', 'Please add a dark theme'), say('agent', 'Done: the **toggle** lives in `Settings`.')])

  it('finds a word in the title, project, agent name or the conversation', () => {
    expect(matchesChat(c, ['dark'])).toBe(true)
    expect(matchesChat(c, ['mango'])).toBe(true)
    expect(matchesChat(c, ['claude'])).toBe(true)
    expect(matchesChat(c, ['toggle'])).toBe(true)
  })

  it('needs every word, in any order', () => {
    expect(matchesChat(c, ['mode', 'dark'])).toBe(true)
    expect(matchesChat(c, ['dark', 'ocean'])).toBe(false)
  })

  it('reads plain words, not the markdown around them', () => {
    expect(matchesChat(c, ['**toggle**'])).toBe(false)
    expect(matchesChat(c, ['`settings`'])).toBe(false)
  })

  it('does not read a task a parent agent wrote as if it were said in the chat', () => {
    const sub = chat('b', 'Sub', [say('user', 'secret-parent-task', { fromAgent: true })])
    expect(matchesChat(sub, ['secret-parent-task'])).toBe(false)
  })

  it('matches everything for no words', () => {
    expect(matchesChat(c, [])).toBe(true)
  })
})

describe('filterChats', () => {
  const list = [chat('a', 'Fix the parser'), chat('b', 'Dark mode'), chat('c', 'Docs', [say('agent', 'mention of the parser')])]

  it('keeps the chats that match and their order', () => {
    expect(filterChats(list, 'parser').map(x => x.id)).toEqual(['a', 'c'])
  })

  it('returns every chat for a blank query, as a copy', () => {
    const all = filterChats(list, '  ')
    expect(all.map(x => x.id)).toEqual(['a', 'b', 'c'])
    expect(all).not.toBe(list)
  })

  it('finds nothing for words no chat has', () => {
    expect(filterChats(list, 'zebra')).toEqual([])
  })
})
