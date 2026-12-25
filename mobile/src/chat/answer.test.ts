import { describe, expect, it } from 'vitest'
import type { Message, Part, Thread } from '~/types/chat'
import { openYesNo } from './answer'

const text = (t: string): Part => ({ type: 'text', text: t })
const reply = (parts: Part[], more: Partial<Message> = {}): Message => ({ id: 'a1', role: 'agent', createdAt: 2, parts, outcome: 'done', ...more })
const chat = (last: Message, more: Partial<Thread> = {}): Thread => ({
  id: 't1', projectPath: 'env://h/dev/app', title: 'Chat', agent: 'claude', model: 'default', mode: 'ask', status: 'working',
  messages: [{ id: 'u1', role: 'user', createdAt: 1, parts: [text('Do it')] }, last], createdAt: 1, updatedAt: 2, seen: true, ...more,
})
const asks = reply([text('Done.\n\nShould I run the tests?')])

describe('openYesNo', () => {
  it('finds the question a finished reply ends in, in the reply\'s language', () => {
    expect(openYesNo(chat(asks))).toEqual({ question: 'Should I run the tests?', language: 'en' })
    expect(openYesNo(chat(reply([text('Fertig. Soll ich die Tests starten?')])))?.language).toBe('de')
    expect(openYesNo(chat(reply([text('Shall I?')], { outcome: undefined })))).not.toBeNull()
    expect(openYesNo(chat(asks, { status: 'done' }))).not.toBeNull()
  })

  it('stays away while a run goes on, here or on another computer', () => {
    for (const status of ['running', 'queued', 'waiting', 'error'] as const) expect(openYesNo(chat(asks, { status }))).toBeNull()
    expect(openYesNo(chat(asks), { elsewhere: true })).toBeNull()
  })

  it('stays away while a message is replied to', () => {
    expect(openYesNo(chat(asks), { replying: true })).toBeNull()
  })

  it('stays away from chats nobody writes in', () => {
    expect(openYesNo(chat(asks, { parentId: 'p' }))).toBeNull()
    expect(openYesNo(chat(asks, { agent: 'deepseek' }))).toBeNull()
    expect(openYesNo(chat(asks, { team: { run: 'r', persona: 'p' } as Thread['team'] }))).toBeNull()
  })

  it('takes only a reply that finished and ends in its text', () => {
    expect(openYesNo(chat(reply(asks.parts, { outcome: 'stopped' })))).toBeNull()
    expect(openYesNo(chat(reply(asks.parts, { outcome: 'error' })))).toBeNull()
    expect(openYesNo(chat(reply(asks.parts, { idle: true })))).toBeNull()
    expect(openYesNo(chat(reply([...asks.parts, { type: 'notice', level: 'info', text: 'Stopped.' }])))).toBeNull()
    expect(openYesNo(chat(reply(asks.parts, { role: 'user' })))).toBeNull()
    expect(openYesNo(chat(reply([text('Which one do you want?')])))).toBeNull()
    expect(openYesNo(null)).toBeNull()
  })

  it('stays away while an approval or a question of the agent is open', () => {
    const open = chat(asks)
    open.messages.unshift(reply([{ type: 'approval', command: 'ls', reason: '', state: 'pending' }], { id: 'a0' }))
    expect(openYesNo(open)).toBeNull()
  })
})
