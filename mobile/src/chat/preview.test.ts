import { describe, expect, it } from 'vitest'
import type { Message } from '~/types/chat'
import { PREVIEW_MAX, plainLine, threadPreview } from './preview'

const msg = (role: Message['role'], text: string, over: Partial<Message> = {}): Message => ({
  id: Math.random().toString(36), role, parts: [{ type: 'text', text }], createdAt: 1, ...over,
})

describe('plainLine', () => {
  it('flattens markdown to one line of words', () => {
    expect(plainLine('## Done\n\nI **fixed** the `parser` in [the docs](https://x.y).\n\n```ts\nconst a = 1\n```\n- next step')).toBe('Done I fixed the parser in the docs. next step')
  })
})

describe('plainLine tables', () => {
  it('leaves a table out, keeping the words around it', () => {
    expect(plainLine('Results:\n\n| op | ms |\n| --- | ---: |\n| insert | 100 |\n\nbun is faster')).toBe('Results: bun is faster')
  })

  it('is empty for a message that is only a table', () => {
    expect(plainLine('| a | b |\n| - | - |')).toBe('')
  })
})

describe('threadPreview', () => {
  it('shows the last thing the agent wrote', () => {
    expect(threadPreview({ messages: [msg('user', 'fix it'), msg('agent', 'First reply'), msg('user', 'and again'), msg('agent', 'Second reply')] })).toBe('Second reply')
  })

  it('skips agent messages with no text and reads the last text part of one with several', () => {
    const tool: Message = { id: 't', role: 'agent', createdAt: 1, parts: [{ type: 'tool', tool: 'bash', target: 'ls', status: 'ok' }] }
    const two: Message = { id: 'x', role: 'agent', createdAt: 1, parts: [{ type: 'text', text: 'Looking' }, { type: 'tool', tool: 'read', target: 'a', status: 'ok' }, { type: 'text', text: 'All set' }] }
    expect(threadPreview({ messages: [msg('agent', 'Earlier'), two, tool] })).toBe('All set')
  })

  it('falls back to what the person asked while the agent has said nothing', () => {
    expect(threadPreview({ messages: [msg('user', 'Add dark mode')] })).toBe('You: Add dark mode')
  })

  it('does not show a task a parent agent wrote as if the person had', () => {
    expect(threadPreview({ messages: [msg('user', 'sub task', { fromAgent: true })] })).toBe('')
  })

  it('is empty for an empty chat', () => {
    expect(threadPreview({ messages: [] })).toBe('')
  })

  it('cuts a long message', () => {
    const p = threadPreview({ messages: [msg('agent', 'word '.repeat(100))] })
    expect(p.length).toBeLessThanOrEqual(PREVIEW_MAX)
    expect(p.endsWith('…')).toBe(true)
  })
})
