import { describe, expect, it, vi } from 'vitest'
import type { Thread } from '~/types/chat'
import { canReview, finishReview, reviewContent, reviewOrder } from './review'

const result = (id = 'a'): Thread => ({
  id, title: 'Review me', projectPath: 'env://h/dev/app', agent: 'claude', model: 'default', mode: 'ask',
  status: 'working', seen: false, createdAt: 1, updatedAt: 2,
  messages: [
    { id: 'm1', role: 'user', createdAt: 1, parts: [{ type: 'text', text: 'Change it' }] },
    { id: 'm2', role: 'agent', createdAt: 2, parts: [{ type: 'text', text: 'Done' }] },
  ],
})

function storeFor(chat: Thread) {
  return {
    byId: vi.fn(() => chat), elsewhere: {}, queue: {}, drafts: { a: '  Another test  ' },
    setDraft: vi.fn(), send: vi.fn(), setStatus: vi.fn(), markRead: vi.fn(),
  }
}

describe('reviewing results in Mission Control', () => {
  it('starts on the selected row and visits the other matches once without marking them read', () => {
    const matches = [result('a'), result('b'), result('c')]
    expect(reviewOrder(matches, 'b')).toEqual(['b', 'c', 'a'])
    expect(reviewOrder(matches, 'gone')).toEqual([])
    expect(matches.every(chat => !chat.seen)).toBe(true)
  })

  it('uses the last reply and successful edits only, leaving tool output and reasoning out', () => {
    const chat = result()
    chat.messages.push(
      { id: 'm3', role: 'user', createdAt: 3, parts: [{ type: 'text', text: 'Update x' }] },
      { id: 'm4', role: 'agent', createdAt: 4, parts: [
        { type: 'thinking', text: 'working', seconds: 1 },
        { type: 'tool', tool: 'edit', target: 'x', status: 'ok', summary: '+4 −3', output: 'internal' },
        { type: 'tool', tool: 'write', target: 'y', status: 'error' },
      ] },
    )
    expect(reviewContent(chat)).toMatchObject({ prompt: 'Update x', text: '', files: [{ path: 'x', add: 4, del: 3 }] })
    chat.messages.at(-1)!.parts.push({ type: 'text', text: 'x'.repeat(12_001) })
    expect(reviewContent(chat)).toMatchObject({ text: 'x'.repeat(12_000), truncated: true })
  })

  it('separates reading from settling and sends only the selected chat draft', () => {
    const chat = result()
    const store = storeFor(chat)
    expect(finishReview(store, chat, 'read')).toBe(true)
    expect(store.markRead).toHaveBeenCalledWith('a')
    expect(store.setStatus).not.toHaveBeenCalled()
    expect(finishReview(store, chat, 'settle')).toBe(true)
    expect(store.setStatus).toHaveBeenCalledWith('a', 'done')
    expect(store.send).not.toHaveBeenCalled()
    expect(finishReview(store, chat, 'reply')).toBe(true)
    expect(store.send).toHaveBeenCalledWith('a', 'Another test')
    expect(store.setDraft).toHaveBeenCalledWith('a', '')
  })

  it('keeps team and provider chats read-only without losing drafts', () => {
    for (const chat of [{ ...result(), team: { run: 'one', persona: 'tester' } }, { ...result(), agent: 'kimi' as const }]) {
      const store = storeFor(chat)
      expect(finishReview(store, chat, 'reply')).toBe(false)
      expect(finishReview(store, chat, 'settle')).toBe(false)
      expect(store.setDraft).not.toHaveBeenCalled()
      expect(store.send).not.toHaveBeenCalled()
    }
  })

  it('goes on when sync replaced the chat with the same one, until that copy was read', () => {
    const store = storeFor(structuredClone(result()))
    expect(finishReview(store, result(), 'read')).toBe(true)
    expect(canReview(storeFor({ ...result(), seen: true }), result())).toBe(false)
    expect(canReview({ ...store, byId: () => null }, result())).toBe(false)
  })

  it('rejects a stale sheet, remote runs and queued work without touching the draft', () => {
    const chat = result()
    const store = storeFor(chat)
    const pc = { ...store, elsewhere: { a: { status: 'running' as const, at: 5 } } }
    for (const action of ['read', 'settle', 'reply'] as const) {
      expect(finishReview(store, { ...chat, updatedAt: 1 }, action)).toBe(false)
      expect(finishReview(store, { ...chat, messages: chat.messages.slice(0, 1) }, action)).toBe(false)
      expect(finishReview(pc, chat, action)).toBe(false)
    }
    const queue = { a: [{ id: 'q', text: 'wait', attachments: [] }] }
    expect(finishReview({ ...store, queue }, chat, 'reply')).toBe(false)
    expect(store.setDraft).not.toHaveBeenCalled()
    expect(store.send).not.toHaveBeenCalled()
    expect(store.markRead).not.toHaveBeenCalled()
    expect(store.setStatus).not.toHaveBeenCalled()
    chat.seen = true
    expect(canReview(store, chat)).toBe(false)
  })
})
