import { applyPlan, newOrchestration } from '~/utils/orchestration'
import { describe, expect, it } from 'vitest'
import type { Thread } from '~/types/chat'
import type { SharedOutcome } from '~/utils/sharedRuns'
import type { Key, Params } from '@/i18n'
import { translate } from '@/i18n/translate'
import {
  addCounts, countsLabel, countsText, groupChats, outcomeKeys, outcomeLabels, outcomeNoteKeys, outcomeNotes, projectLabels, runCounts,
  sectionKeys, sections, teamChats, teamSection, titles, usageLabel, usageText,
} from './board'
import { usageReport } from './organizer'

const tr = (locale: 'en' | 'de' | 'ru') => (key: Key, params?: Params, count?: number) => translate(locale, key, params, count)

const chat = (id: string, over: Partial<Thread> = {}): Thread => ({
  id, title: id, projectPath: 'env://h/dev/app', status: 'working', agent: 'claude', mode: 'ask',
  model: 'default', seen: true, messages: [], createdAt: 1, updatedAt: 2, ...over,
})

describe('Mission Control', () => {
  it('distinguishes the same project name within an environment', () => {
    const projects = ['env://a/dev/work/app', 'env://a/dev/demo/app', 'env://b/dev/work/app'].map(path => ({ name: 'app', path }))
    const labels = projectLabels(projects, path => path.startsWith('env://a/') ? 'A' : 'B')
    expect([...labels.values()]).toEqual(['app · work', 'app · demo', 'app'])
  })

  it('distinguishes remote runs from unread results and shows waiting sub-agents', () => {
    const groups = groupChats([
      chat('pc', { seen: false }), chat('child', { parentId: 'pc', status: 'error' }),
      chat('queued', { status: 'queued', createdAt: 3 }), chat('request', { status: 'waiting' }),
      chat('hidden', { parentId: 'pc' }), chat('archived', { archived: true }),
      chat('unread', { seen: false, status: 'done' }), chat('read', { status: 'done' }),
      chat('failed', { status: 'error' }),
    ], { pc: { status: 'running', at: 1 }, child: { status: 'waiting', at: 2 } })
    expect(groups.running.map(c => c.id)).toEqual(['pc', 'queued'])
    expect(groups.waiting.map(c => c.id)).toEqual(['child', 'request'])
    expect(groups.finished.map(c => c.id)).toEqual(['unread'])
    expect(groups.settled.map(c => c.id)).toEqual(['read'])
    expect(groups.error.map(c => c.id)).toEqual(['failed'])
    expect(Object.values(groups).flat()).toHaveLength(7)
  })

  it('shows five recent idle chats only once, newest first', () => {
    const chats = Array.from({ length: 7 }, (_, i) => chat(String(i), { updatedAt: i }))
    const groups = groupChats(chats, {})
    expect(groups.recent.map(c => c.id)).toEqual(['6', '5', '4', '3', '2'])
    expect(groups.idle.map(c => c.id)).toEqual(['1', '0'])
  })

  it('shows reported usage without inventing costs', () => {
    const c = chat('a')
    expect(usageLabel(c)).toBe('')
    c.messages.push({ id: 'm', createdAt: 2, role: 'agent', parts: [], usage: { input: 12, output: 4 } })
    expect(usageLabel(c)).toBe('16 tokens')
    c.context = { used: 50, max: 200, at: 3 }
    c.messages.push({ id: 'm2', createdAt: 3, role: 'agent', parts: [], usage: { input: 21, output: 5, costUsd: 0 } })
    expect(usageLabel(c)).toBe('42 tokens · $0.00 · 25% context')
  })
})

it('ranks a decision before the run status and hides archived runs', () => {
  const run = newOrchestration('env://h/dev/app', { agent: 'codex', model: 'default' })
  run.settings.planFirst = true
  applyPlan(run, { phases: [{ title: 'Search', goal: 'Find things' }] })
  run.status = 'running'
  expect(teamSection(run)).toBe('waiting')
  // Approved: the decision is answered and the plan's revision approved.
  run.decisions = []
  run.plan!.approved = run.plan!.revision
  expect(teamSection(run)).toBe('running')
  run.status = 'failed'
  expect(teamSection(run)).toBe('error')
  run.status = 'done'
  // Done with a phase left unfinished is incomplete; done without a positive completion check is unverified.
  expect(teamSection(run)).toBe('waiting')
  run.phases[0]!.status = 'done'
  expect(teamSection(run)).toBe('idle')
  run.checks = 1
  run.lastCheck = 'complete'
  expect(teamSection(run)).toBe('finished')
  // A negative check keeps the run in front of the person.
  run.lastCheck = 'stuck'
  expect(teamSection(run)).toBe('waiting')
  run.archived = true
  expect(teamSection(run)).toBeNull()
})

it('keeps member chats on their orchestrator and counts what they hold', () => {
  const run = newOrchestration('env://h/dev/app', { agent: 'codex', model: 'default' })
  run.chats = { lead: 'lead', a: 'a', b: 'b', c: 'c', d: 'd' }
  const threads = Object.fromEntries([
    chat('lead', { status: 'waiting' }), chat('a', { status: 'done', seen: false }), chat('b', { status: 'done', seen: false }),
    chat('c', { status: 'error' }), chat('d'), chat('sub', { parentId: 'd', status: 'waiting' }),
    chat('own', { status: 'done', seen: false }),
  ].map(c => [c.id, c]))
  expect([...teamChats([run], threads)].sort()).toEqual(['a', 'b', 'c', 'd', 'lead', 'sub'])
  const counts = runCounts(run, threads, { d: { status: 'running', at: 1 } })
  expect(counts).toEqual({ waiting: 2, finished: 2, running: 1, error: 1 })
  expect(countsLabel(counts, k => k)).toBe('2 waiting · 1 error · 2 finished')
  expect(countsLabel(addCounts([counts, { waiting: 0, finished: 1, running: 0, error: 1 }]), k => k)).toBe('2 waiting · 2 errors · 3 finished')
  expect(countsLabel(addCounts([]), k => k)).toBe('')
})

describe('the words on the board', () => {
  it('names the groups and the results as the old English texts do', () => {
    for (const key of sections) expect(tr('en')(sectionKeys[key])).toBe(titles[key])
    // `useStrings` gives a draft its state's name, "Setting up" on the desktop.
    for (const key of Object.keys(outcomeKeys) as Array<keyof typeof outcomeKeys>) {
      if (key !== 'draft') expect(tr('en')(outcomeKeys[key]).toLowerCase()).toBe(outcomeLabels[key].toLowerCase())
    }
  })

  it('explains a result in the same sentences, translated', () => {
    const o: SharedOutcome = { result: 'incomplete', reason: 'checkLimit', detail: 'as written', remote: false, partial: true }
    expect(outcomeNotes(o)).toEqual({ keys: outcomeNoteKeys(o).map(key => tr('en')(key)), detail: 'as written' })
    expect(outcomeNotes(o)!.keys).toEqual([
      'The goal is not met. Nothing restarts by itself.',
      'The last check added work. Delivery and any remaining phases are on hold until you revise the goal or request a new phase.',
      'Some saved observations were unreadable. Timings may be missing.',
    ])
    expect(tr('de')(outcomeNoteKeys(o)[0]!)).toBe('Das Ziel ist nicht erreicht. Nichts startet von selbst neu.')
    expect(outcomeNoteKeys({ result: 'complete', remote: false, partial: false })).toEqual([])
    expect(outcomeNotes({ result: 'complete', remote: false, partial: false })).toBeNull()
  })

  it('counts with plurals and leaves out what is not there', () => {
    const counts = { waiting: 1, error: 2, finished: 5, running: 3 }
    expect(countsText(counts, tr('en'))).toBe('1 waiting · 2 errors · 5 finished')
    expect(countsText(counts, tr('de'))).toBe('1 wartet · 2 Fehler · 5 fertig')
    expect(countsText(counts, tr('ru'))).toBe('1 ожидает · 2 ошибки · 5 готовы')
    expect(countsText({ waiting: 0, error: 0, finished: 0, running: 1 }, tr('en'))).toBe('')
  })

  it('says the usage in the language shown, per group too', () => {
    const c = chat('a', { context: { used: 50, max: 200, at: 3 } })
    c.messages.push({ id: 'm', createdAt: 2, role: 'agent', parts: [], usage: { input: 2000, output: 500, costUsd: 0.5 } })
    expect(usageText(c, tr('en'))).toBe(usageLabel(c))
    expect(usageText(c, tr('de'))).toContain(tr('de')('chat.context.tokens', { used: '2.5k' }))
    const now = 1_000_000
    c.messages[0]!.createdAt = now
    expect(usageReport([c], 7, 'Agent', now)).toEqual([['Claude Code', '2.5k tokens · $0.50']])
    expect(usageReport([c], 7, 'Agent', now, x => usageText(x, tr('ru')))[0]![1]).toBe(usageText({ messages: c.messages }, tr('ru')))
  })
})
