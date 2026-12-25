import { describe, expect, it } from 'vitest'
import type { Part, Thread } from '~/types/chat'
import type { Translate } from '@/i18n'
import { translate } from '@/i18n/translate'
import { usePrefs } from '@/state/prefs'
import { isUnread, rowText } from './rowText'

const en: Translate = (key, params, count) => translate('en', key, params, count)
const chat = (status: Thread['status'], parts: Part[] = [], over: Partial<Thread> = {}): Thread => ({
  id: 'a', projectPath: 'env://h1/dev/home/agent/mango', title: 'a', agent: 'claude', model: '', mode: 'ask', status, createdAt: 1, updatedAt: 1, seen: true,
  messages: parts.length ? [{ id: 'm', role: 'agent', parts, createdAt: 1 }] : [], ...over,
})
const tool = (over: Partial<Extract<Part, { type: 'tool' }>>): Part => ({ type: 'tool', tool: 'bash', target: '', status: 'running', ...over })
const task = { id: 't', title: 'Server', kind: 'command', status: 'running', startedAt: 1 } as never

describe('rowText', () => {
  it('has nothing to say while nothing goes on', () => {
    expect(rowText(chat('working'), en)).toBeNull()
    expect(rowText(chat('done'), en)).toBeNull()
    expect(rowText(chat('error', [], { archived: true }), en)).toBeNull()
  })

  it('says what a chat waits for', () => {
    expect(rowText(chat('waiting'), en)).toEqual({ text: 'Needs your approval', tone: 'waiting' })
    expect(rowText(chat('waiting', [{ type: 'question', state: 'pending', title: 'Codex asks', questions: [] } as never]), en)?.text).toBe('Needs your answer')
  })

  it('says why a run failed, in its first line', () => {
    expect(rowText(chat('error'), en)).toEqual({ text: 'Failed', tone: 'error' })
    expect(rowText(chat('error', [{ type: 'notice', level: 'error', text: 'Claude Code is not signed in.\nSign in first.' }]), en)?.text).toBe('Failed · Claude Code is not signed in')
  })

  it('says what the agent does now: a file by its name, a command by its first line', () => {
    expect(rowText(chat('queued'), en)).toEqual({ text: 'Starting…', tone: 'subtle' })
    expect(rowText(chat('running'), en)).toEqual({ text: 'Working…', tone: 'running' })
    expect(rowText(chat('running', [tool({ tool: 'edit', target: 'src/a/GitPanel.vue' })]), en)?.text).toBe('Editing GitPanel.vue')
    expect(rowText(chat('running', [tool({ target: 'pnpm test\necho done' })]), en)?.text).toBe('Running pnpm test')
    expect(rowText(chat('running', [tool({ target: 'pnpm test', status: 'ok' })]), en)?.text).toBe('Working…')
    expect(rowText(chat('running', [tool({ tool: 'other', label: 'Delegated', target: 'Review' })]), en)?.text).toBe('Delegated Review')
  })

  it('names background work, and a connection that is being made again', () => {
    expect(rowText(chat('running'), en, { live: { tasks: [task], idle: false } })?.text).toBe('Working… · 1 in background')
    expect(rowText(chat('running'), en, { live: { tasks: [task], idle: true } })?.text).toBe('Waiting on 1 background task')
    expect(rowText(chat('running'), en, { live: { tasks: [], idle: false, reconnecting: true } })).toEqual({ text: 'Reconnecting…', tone: 'subtle' })
  })

  it("speaks the phone's language about a tool and a failure Mango words itself", () => {
    usePrefs.setState({ locale: 'de' })
    const de: Translate = (key, params, count) => translate('de', key, params, count)
    expect(rowText(chat('error', [{ type: 'notice', level: 'error', text: 'The call failed.' }]), de)?.text).toBe('Fehlgeschlagen · Der Aufruf ist fehlgeschlagen')
    expect(rowText(chat('running', [tool({ tool: 'other', label: 'Delegated', target: 'Review' })]), de)?.text).not.toContain('Delegated')
    usePrefs.setState({ locale: 'system' })
  })

  it('says a run goes on on another computer, but not of a chat settled here', () => {
    expect(rowText(chat('working'), en, { elsewhere: { status: 'running', at: 1 } })).toEqual({ text: 'Working on another computer', tone: 'running' })
    expect(rowText(chat('working'), en, { elsewhere: { status: 'waiting', at: 1 } })?.tone).toBe('waiting')
    expect(rowText(chat('done'), en, { elsewhere: { status: 'running', at: 1 } })).toBeNull()
  })

  it('speaks the language shown', () => {
    expect(rowText(chat('error'), (key, params, count) => translate('de', key, params, count))?.text).toBe('Fehlgeschlagen')
  })
})

describe('isUnread', () => {
  it('is a result or a request nobody has looked at', () => {
    expect(isUnread(chat('done', [], { seen: false }))).toBe(true)
    expect(isUnread(chat('waiting', [], { seen: false }))).toBe(true)
    expect(isUnread(chat('waiting'))).toBe(false)
    expect(isUnread(chat('done', [], { seen: false, archived: true }))).toBe(false)
  })
})
