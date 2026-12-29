import type { Part, Thread } from '~/types/chat'
import { afterEach, describe, expect, it } from 'vitest'
import { startTurn } from '~/coordinator/turn'
import { usePrefs } from '@/state/prefs'
import { normalizeLoaded, runElsewhere, shownElsewhere } from '@/state/threadModel'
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

  it('shows its step as under way, which loading had to end', () => {
    const step: Part = { type: 'tool', tool: 'bash', target: 'pnpm test', status: 'running' }
    const raw = { id: 't', agent: 'claude', model: 'opus', status: 'running', updatedAt: 5, messages: [
      { id: 'a', role: 'user', createdAt: 1, parts: [{ type: 'text', text: 'Go' }] },
      { id: 'b', role: 'agent', createdAt: 2, parts: [{ type: 'tool', tool: 'read', target: 'a.ts', status: 'ok' }, step] },
    ] } as unknown as Thread
    const here = normalizeLoaded(raw)
    expect(here.messages[1]!.parts[1]).toMatchObject({ status: 'error', summary: 'did not finish' })
    const run = runElsewhere(raw)
    const shown = shownElsewhere(here, run)
    expect(shown.status).toBe('running')
    expect(shown.messages[1]!.parts).toEqual([here.messages[1]!.parts[0], step])
    // The copy that is saved stays as it was loaded.
    expect(here.messages[1]!.parts[1]).toMatchObject({ status: 'error' })
    expect(here.status).toBe('working')
    // A message that came since changes nothing about it. A run of this phone's own is shown as it is, and so is a chat nobody works in.
    const newer = { ...here, messages: [...here.messages, { id: 'c', role: 'agent' as const, createdAt: 3, parts: [] }] }
    expect(shownElsewhere(newer, run).messages).toEqual([...shown.messages, newer.messages[2]])
    expect(shownElsewhere({ ...here, messages: here.messages.slice(0, 1) }, run).messages).toEqual(here.messages.slice(0, 1))
    const own = { ...here, status: 'running' as const }
    expect(shownElsewhere(own, run)).toBe(own)
    expect(shownElsewhere(here, null)).toBe(here)
  })

  it('keeps a step under way when words were handed to the agent meanwhile', () => {
    const raw = { id: 't', agent: 'claude', model: 'opus', mode: 'auto', projectPath: '/p', status: 'idle', createdAt: 1, updatedAt: 1, messages: [] } as unknown as Thread
    const turn = startTurn(raw, { changed() {}, approval() {}, question() {} })
    turn.emit({ type: 'tool-start', id: 'x', tool: 'bash', target: 'pnpm test' })
    turn.steered('Also show the VAT')
    const steps = (t: Thread) => t.messages.flatMap(m => m.parts.flatMap(p => (p.type === 'tool' ? [p.status] : [])))
    const here = normalizeLoaded(JSON.parse(JSON.stringify(raw)) as Thread)
    expect(steps(here)).toEqual(['error'])
    expect(steps(shownElsewhere(here, runElsewhere(raw)))).toEqual(['running'])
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
