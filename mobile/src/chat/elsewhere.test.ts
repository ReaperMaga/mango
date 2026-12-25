import type { Part } from '~/types/chat'
import { afterEach, describe, expect, it } from 'vitest'
import { usePrefs } from '@/state/prefs'
import { runElsewhere } from '@/state/threadModel'
import { elsewhereCaption, elsewhereSubtitle } from './elsewhere'

afterEach(() => usePrefs.setState({ locale: 'system' }))

describe('a run on another computer', () => {
  it('is read from the statuses a run owns, and nothing else', () => {
    expect(runElsewhere({ status: 'running', updatedAt: 5, messages: [] })).toEqual({ status: 'running', at: 5 })
    expect(runElsewhere({ status: 'queued', updatedAt: 5, messages: [] })).toEqual({ status: 'queued', at: 5 })
    // What it asks for is read before loading the chat ends its open questions.
    const asking = (parts: Part[]) => runElsewhere({ status: 'waiting', updatedAt: 5, messages: [{ id: 'm', role: 'agent', createdAt: 1, parts }] })
    expect(asking([{ type: 'approval', command: 'pnpm install', reason: '', state: 'pending' }])).toEqual({ status: 'waiting', at: 5, asks: 'approval' })
    expect(asking([{ type: 'question', questions: [], state: 'pending' }])).toEqual({ status: 'waiting', at: 5, asks: 'answer' })
    for (const status of ['working', 'done', 'error'] as const) expect(runElsewhere({ status, updatedAt: 5, messages: [] })).toBeNull()
  })

  it('says where, and owns up to a long silence', () => {
    const at = 1_000_000
    expect(elsewhereCaption({ status: 'running', at }, at + 30_000)).toBe('On another computer')
    expect(elsewhereCaption({ status: 'running', at }, at + 5 * 60_000)).toBe('On another computer')
    expect(elsewhereCaption({ status: 'running', at }, at + 12 * 60_000 + 40_000)).toBe('On another computer · quiet for 12m')
    expect(elsewhereCaption({ status: 'running', at }, at + 3 * 3600_000 + 60_000)).toBe('On another computer · quiet for 3h')
    // A copy without a time has nothing to measure against.
    expect(elsewhereCaption({ status: 'running', at: 0 }, at)).toBe('On another computer')
  })

  it('words the list row', () => {
    expect(elsewhereSubtitle({ status: 'running', at: 1 })).toBe('Working on another computer…')
    expect(elsewhereSubtitle({ status: 'queued', at: 1 })).toBe('Working on another computer…')
    expect(elsewhereSubtitle({ status: 'waiting', at: 1 })).toBe('Waiting for you on another computer')
  })

  it('says it in the language shown', () => {
    const at = 1_000_000
    usePrefs.setState({ locale: 'de' })
    expect(elsewhereSubtitle({ status: 'waiting', at: 1 })).toBe('Wartet auf einem anderen Computer auf dich')
    expect(elsewhereCaption({ status: 'running', at }, at + 12 * 60_000)).toBe('Auf einem anderen Computer · seit 12 min still')
    usePrefs.setState({ locale: 'ru' })
    expect(elsewhereSubtitle({ status: 'running', at: 1 })).toBe('Работает на другом компьютере…')
    expect(elsewhereCaption({ status: 'running', at }, at + 3 * 3600_000)).toBe('На другом компьютере · без новостей 3 ч')
  })
})
