import { projectLabel } from '~/utils/paths'
import { hasUnreadResult, type Thread } from '~/types/chat'
import { contextPercent, formatCost, formatTokens } from '~/agents/context'
import { isSlices, type AnyRun } from '@/screens/projectRows'
import { needsIn } from '@/slices/line'
import type { ElsewhereRun } from '@/state/threadModel'
import type { RunResult } from '~/utils/runFacts'
import { finishedResult, sharedOutcome, type SharedOutcome } from '~/utils/sharedRuns'
import type { Key, Translate } from '@/i18n'

export const primary = ['waiting', 'finished', 'running', 'error'] as const
export const sections = [...primary, 'recent', 'idle', 'settled'] as const
export type Section = typeof sections[number]
/** The groups' names for `useT`, in the words of a chat's status where it has one. */
export const sectionKeys: Record<Section, Key> = {
  waiting: 'shell.status.waiting', finished: 'shell.notify.done', running: 'graphUI.status.running', error: 'shell.status.error',
  recent: 'm.home.lastUsed', idle: 'shell.status.idle', settled: 'shell.status.done',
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

type Used = Pick<Thread, 'messages' | 'context'>

/** Usage comes from saved replies, including an explicit reported zero. */
function usageOf(chat: Used) {
  let tokens = 0
  let cost: number | null = null
  for (const { role, usage } of chat.messages) {
    if (role !== 'agent' || !usage) continue
    if (Number.isFinite(usage.input) && Number.isFinite(usage.output)) tokens += usage.input + usage.output
    if (usage.costUsd != null && Number.isFinite(usage.costUsd)) cost = (cost ?? 0) + usage.costUsd
  }
  return { tokens: tokens ? formatTokens(tokens) : '', cost: cost != null ? formatCost(cost) : '', pct: contextPercent(chat.context) }
}

/** What a chat has used, in the language shown. */
export function usageText(chat: Used, tr: Translate) {
  const { tokens, cost, pct } = usageOf(chat)
  return [tokens && tr('chat.context.tokens', { used: tokens }), cost, pct != null ? tr('chat.context.share', { pct }) : ''].filter(Boolean).join(' · ')
}

/** Count one run per row. A decision takes precedence over the live coordinator or a pause. A run that ended short
 * of its goal asks the person what next; only verified work counts as finished. */
export function teamSection(run: AnyRun): Section | null {
  if (run.archived || run.status === 'draft') return null
  if (isSlices(run)) return needsIn(run) ? 'waiting' : run.status === 'running' ? 'running' : run.status === 'done' ? 'finished' : 'idle'
  if (run.decisions?.some(d => d.status === 'pending')) return 'waiting'
  if (run.status === 'running') return 'running'
  const result = sharedOutcome(run).result
  if (result === 'incomplete') return 'waiting'
  if (result === 'failed') return 'error'
  return finishedResult(result) ? 'finished' : 'idle'
}

/** The words for a run's result, the same distinctions the desktop shows. */
export const outcomeKeys: Record<RunResult, Key> = {
  draft: 'orchestrator.state.draft', running: 'graphUI.status.running', paused: 'orchestrator.state.paused', failed: 'orchestrator.state.failed',
  stopped: 'graphUI.status.stopped', interrupted: 'graphUI.status.interrupted', complete: 'm.run.complete', exceptions: 'm.run.completeExceptions',
  unverified: 'graphUI.status.unverified', incomplete: 'graphUI.status.incomplete',
}

const reasons: Record<NonNullable<SharedOutcome['reason']>, Key> = {
  noProgress: 'm.run.noProgress',
  checkLimit: 'runUI.why_checkLimit',
  phaseLimit: 'runUI.why_phaseLimit',
  verification: 'm.run.someUnverified',
  exception: 'm.run.withExceptions',
}

/** What the run's outcome banner says, as messages for `useT`; none for a run that needs no explanation. */
export function outcomeNoteKeys(o: SharedOutcome): Key[] {
  const keys: Key[] = []
  if (o.result === 'incomplete') keys.push('m.run.goalNotMet')
  else if (o.result === 'unverified') keys.push('m.run.notProven')
  else if (o.result === 'interrupted') keys.push('m.run.interrupted')
  if (o.reason) keys.push(reasons[o.reason])
  if (o.partial) keys.push('m.run.partial')
  return keys
}

/** Member chats, and their sub-agents, show on their orchestrator instead of the board. */
export function teamChats(runs: readonly AnyRun[], threads: Record<string, Thread>) {
  const ids = new Set(runs.flatMap(run => Object.values(run.chats)))
  for (const chat of Object.values(threads)) if (chat.parentId && ids.has(chat.parentId)) ids.add(chat.id)
  return ids
}

export type RunCounts = Record<typeof primary[number], number>

/** What an orchestrator holds: pending decisions and requests, unread results, working and failed chats. */
export function runCounts(run: AnyRun, threads: Record<string, Thread>, elsewhere: Record<string, ElsewhereRun>): RunCounts {
  // Its chats are its own business: what they need from the person stands in the run.
  if (isSlices(run)) return { waiting: needsIn(run), finished: 0, running: 0, error: 0 }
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

type BoardRun = { section: Section; counts: RunCounts }

/** A request may be for the run itself or for a member. Preserve the order of equally urgent runs. */
export function waitingFirst(a: BoardRun, b: BoardRun) {
  const asks = (team: BoardRun) => team.section === 'waiting' || team.counts.waiting > 0
  return Number(asks(b)) - Number(asks(a))
}

type ChatItem = { chat: Thread; section: Section }
type TeamItem = BoardRun & { run: AnyRun }
type ProjectItem = ChatItem | TeamItem

/** Combine runs and standalone chats before grouping. A project's most urgent row sets its position. */
export function projectSections(
  teams: readonly TeamItem[],
  chats: readonly ChatItem[],
  keepVisible: (chat: Thread) => boolean,
) {
  const projects = new Map<string, { path: string; rows: ProjectItem[]; older: ChatItem[] }>()
  const priority: (keyof RunCounts)[] = ['waiting', 'error', 'running', 'finished']
  const rank = (item: ProjectItem) => {
    const index = priority.findIndex(key => item.section === key || ('counts' in item && item.counts[key] > 0))
    return index < 0 ? priority.length : index
  }
  const items: ProjectItem[] = [...teams, ...chats]
  items.sort((a, b) => rank(a) - rank(b))
  for (const item of items) {
    const path = 'chat' in item ? item.chat.projectPath : item.run.projectPath
    let block = projects.get(path)
    if (!block) {
      block = { path, rows: [], older: [] }
      projects.set(path, block)
    }
    if ('chat' in item && !primary.some(k => k === item.section) && !keepVisible(item.chat)) {
      block.older.push(item)
    } else block.rows.push(item)
  }
  return [...projects.values()]
}

export function addCounts(list: readonly RunCounts[]): RunCounts {
  const sum: RunCounts = { waiting: 0, finished: 0, running: 0, error: 0 }
  for (const counts of list) for (const key of primary) sum[key] += counts[key]
  return sum
}

/** What a run holds, in words. */
export function countsText(counts: RunCounts, tr: Translate) {
  return [
    counts.waiting && tr('m.mission.waiting', {}, counts.waiting),
    counts.error && tr('m.mission.failed', {}, counts.error),
    counts.finished && tr('m.mission.finished', {}, counts.finished),
    counts.running && tr('m.mission.activeChats', {}, counts.running),
  ].filter(Boolean).join(' · ')
}
