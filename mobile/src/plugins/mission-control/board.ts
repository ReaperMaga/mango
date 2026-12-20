import { projectLabel } from '~/utils/paths'
import { hasUnreadResult, type Thread } from '~/types/chat'
import { contextPercent, formatCost, formatTokens } from '~/agents/context'
import type { ElsewhereRun } from '@/state/threadModel'

export const primary = ['waiting', 'finished', 'running', 'error'] as const
export const sections = [...primary, 'recent', 'idle', 'settled'] as const
export type Section = typeof sections[number]
export const titles: Record<Section, string> = {
  waiting: 'Needs you', finished: 'Finished', running: 'Running', error: 'Failed',
  recent: 'Last used', idle: 'Idle', settled: 'Settled',
}

// The environment is already visible. Only add a parent folder for duplicates within it.
export function projectLabels(projects: readonly { name: string; path: string }[], place: (path: string) => string) {
  const paths = new Map<string, string[]>()
  for (const { name, path } of projects) {
    const key = `${place(path)}\0${name}`
    const group = paths.get(key)
    if (group) group.push(path)
    else paths.set(key, [path])
  }
  const labels = new Map<string, string>()
  for (const { name, path } of projects) {
    labels.set(path, projectLabel(name, path, paths.get(`${place(path)}\0${name}`)!))
  }
  return labels
}

export function startedAt(chat: Thread) {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const m = chat.messages[i]!
    if (m.role === 'user' && !m.fromAgent) return m.createdAt
  }
  return chat.createdAt
}

/** A remote run is saved locally as Working. Its live state takes precedence over the read flag. */
export function groupChats(chats: readonly Thread[], elsewhere: Record<string, ElsewhereRun>) {
  const groups: Record<Section, Thread[]> = {
    waiting: [], finished: [], running: [], error: [], recent: [], idle: [], settled: [],
  }
  for (const chat of chats) {
    if (chat.archived) continue
    const status = elsewhere[chat.id]?.status ?? chat.status
    if (chat.parentId && status !== 'waiting') continue
    if (status === 'waiting' || status === 'error') groups[status].push(chat)
    else if (status === 'running' || status === 'queued') groups.running.push(chat)
    else if (hasUnreadResult(chat)) groups.finished.push(chat)
    else if (status === 'done') groups.settled.push(chat)
    else groups.idle.push(chat)
  }
  for (const key of sections) {
    const list = groups[key]
    if (key === 'running') list.sort((a, b) => startedAt(a) - startedAt(b))
    else list.sort((a, b) => b.updatedAt - a.updatedAt)
  }
  groups.recent = groups.idle.splice(0, 5)
  return groups
}

/** Usage comes from saved replies, including an explicit reported zero. */
export function usageLabel(chat: Pick<Thread, 'messages' | 'context'>) {
  let tokens = 0
  let cost: number | null = null
  for (const { role, usage } of chat.messages) {
    if (role !== 'agent' || !usage) continue
    if (Number.isFinite(usage.input) && Number.isFinite(usage.output)) tokens += usage.input + usage.output
    if (usage.costUsd != null && Number.isFinite(usage.costUsd)) cost = (cost ?? 0) + usage.costUsd
  }
  const pct = contextPercent(chat.context)
  return [
    tokens ? `${formatTokens(tokens)} tokens` : '',
    cost != null ? formatCost(cost) : '',
    pct != null ? `${pct}% context` : '',
  ].filter(Boolean).join(' · ')
}

/** Count one run per row. A decision takes precedence over the live coordinator or a pause. */
export function teamSection(run: import('~/types/orchestration').Orchestration, threads: Record<string, Thread>): Section | null {
  if (run.archived || run.status === 'draft') return null
  if (run.decisions?.some(d => d.status === 'pending')) return 'waiting'
  if (run.status === 'running') return 'running'
  const ids = Object.values(run.chats)
  if (ids.length && ids.every(id => threads[id]?.archived || threads[id]?.status === 'done')) return null
  if (run.status === 'failed') return 'error'
  return run.status === 'done' ? 'finished' : 'idle'
}
