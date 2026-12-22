import { projectLabel } from '~/utils/paths'
import { hasUnreadResult, type Thread } from '~/types/chat'
import { contextPercent, formatCost, formatTokens } from '~/agents/context'
import type { ElsewhereRun } from '@/state/threadModel'
import type { Orchestration } from '~/types/orchestration'
import type { RunResult } from '~/utils/runFacts'
import { finishedResult, sharedOutcome, type SharedOutcome } from '~/utils/sharedRuns'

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
export function chatSection(chat: Thread, elsewhere: Record<string, ElsewhereRun>): Exclude<Section, 'recent'> {
  const status = elsewhere[chat.id]?.status ?? chat.status
  if (status === 'waiting' || status === 'error') return status
  if (status === 'running' || status === 'queued') return 'running'
  if (hasUnreadResult(chat)) return 'finished'
  return status === 'done' ? 'settled' : 'idle'
}

export function groupChats(chats: readonly Thread[], elsewhere: Record<string, ElsewhereRun>) {
  const groups: Record<Section, Thread[]> = {
    waiting: [], finished: [], running: [], error: [], recent: [], idle: [], settled: [],
  }
  for (const chat of chats) {
    if (chat.archived) continue
    const section = chatSection(chat, elsewhere)
    if (chat.parentId && section !== 'waiting') continue
    groups[section].push(chat)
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

/** Count one run per row. A decision takes precedence over the live coordinator or a pause. A run that ended short
 * of its goal asks the person what next; only verified work counts as finished. */
export function teamSection(run: Orchestration): Section | null {
  if (run.archived || run.status === 'draft') return null
  if (run.decisions?.some(d => d.status === 'pending')) return 'waiting'
  if (run.status === 'running') return 'running'
  const result = sharedOutcome(run).result
  if (result === 'incomplete') return 'waiting'
  if (result === 'failed') return 'error'
  return finishedResult(result) ? 'finished' : 'idle'
}

/** The words for a run's result (translated by `useStrings`), the same distinctions the desktop shows. */
export const outcomeLabels: Record<RunResult, string> = {
  draft: 'draft', running: 'running', paused: 'paused', failed: 'failed',
  stopped: 'Stopped', interrupted: 'Interrupted', complete: 'Complete', exceptions: 'Complete with exceptions',
  unverified: 'Unverified', incomplete: 'Incomplete',
}

const reasons: Record<NonNullable<SharedOutcome['reason']>, string> = {
  noProgress: 'The completion check found work left and added none.',
  checkLimit: 'The last check added work. Delivery and any remaining phases are on hold until you revise the goal or request a new phase.',
  phaseLimit: 'The check requested more phases but could not add them.',
  verification: 'Some work could not be verified.',
  exception: 'Accepted with exceptions.',
}

/** What the run's outcome banner says, as keys to translate, or null for a run that needs no explanation.
 * The recorded detail is an agent's text: shown as is, never translated. */
export function outcomeNotes(o: SharedOutcome): { keys: string[]; detail?: string } | null {
  const keys: string[] = []
  if (o.result === 'incomplete') keys.push('The goal is not met. Nothing restarts by itself.')
  else if (o.result === 'unverified') keys.push('The team finished, but Mango could not verify every required check.')
  else if (o.result === 'interrupted') keys.push('The run was interrupted before it finished.')
  if (o.reason) keys.push(reasons[o.reason])
  if (o.partial) keys.push('Some saved observations were unreadable. Timings may be missing.')
  return keys.length || o.detail ? { keys, ...(o.detail ? { detail: o.detail } : {}) } : null
}

/** Member chats, and their sub-agents, show on their orchestrator instead of the board. */
export function teamChats(runs: readonly Orchestration[], threads: Record<string, Thread>) {
  const ids = new Set(runs.flatMap(run => Object.values(run.chats)))
  for (const chat of Object.values(threads)) if (chat.parentId && ids.has(chat.parentId)) ids.add(chat.id)
  return ids
}

export type RunCounts = Record<typeof primary[number], number>

/** What an orchestrator holds: pending decisions and requests, unread results, working and failed chats. The label leaves out working ones. */
export function runCounts(run: Orchestration, threads: Record<string, Thread>, elsewhere: Record<string, ElsewhereRun>): RunCounts {
  const counts: RunCounts = { waiting: run.decisions?.filter(d => d.status === 'pending').length ?? 0, finished: 0, running: 0, error: 0 }
  const members = new Set(Object.values(run.chats))
  for (const chat of Object.values(threads)) {
    if (chat.archived || !(members.has(chat.id) || chat.parentId && members.has(chat.parentId))) continue
    const section = chatSection(chat, elsewhere)
    if (chat.parentId && section !== 'waiting') continue
    if (section === 'waiting' || section === 'error' || section === 'finished' || section === 'running') counts[section]++
  }
  return counts
}

export function addCounts(list: readonly RunCounts[]): RunCounts {
  const sum: RunCounts = { waiting: 0, finished: 0, running: 0, error: 0 }
  for (const counts of list) for (const key of primary) sum[key] += counts[key]
  return sum
}

export function countsLabel(counts: RunCounts, tr: (key: string) => string) {
  return [
    counts.waiting && counts.waiting + ' ' + tr('waiting'),
    counts.error && counts.error + ' ' + tr(counts.error === 1 ? 'error' : 'errors'),
    counts.finished && counts.finished + ' ' + tr('finished'),
  ].filter(Boolean).join(' · ')
}
