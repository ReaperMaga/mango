import type { OrchestrationStatus } from '../types/orchestration.ts'
import type { Thread } from '../types/chat.ts'
import { orchestratorTabId } from './orchestratorTabs.ts'

export type SidebarFolds = { open?: boolean; settled?: boolean; archived?: boolean }

/** Window-local choices. Missing projects expand only if active, history starts folded. */
export function sidebarFoldsOf(value: unknown): Record<string, SidebarFolds> {
  const out: Record<string, SidebarFolds> = Object.create(null)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [path, saved] of Object.entries(value)) {
    if (!saved || typeof saved !== 'object') continue
    const folds: SidebarFolds = {}
    for (const key of ['open', 'settled', 'archived'] as const) {
      if (typeof saved[key] === 'boolean') folds[key] = saved[key]
    }
    out[path] = folds
  }
  return out
}

/** Window-local choices per chat: what is under it shown (true) or folded (false). */
export function sidebarSubsOf(value: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = Object.create(null)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [id, open] of Object.entries(value)) if (typeof open === 'boolean') out[id] = open
  return out
}

/** Setup follows its project's tab. Once started, the team stays reachable even with the tab closed. */
export function sidebarRun<T extends { status: string; projectPath: string }>(run: T | null, tabs: readonly string[]): T | null {
  return run?.status === 'draft' && !tabs.includes(orchestratorTabId(run.projectPath)) ? null : run
}

/**
 * A manual Settled mark belongs to the chat, independently of the run's outcome. Keep a
 * fully settled team together under Settled. A resumed run needs its header immediately,
 * even before the first job brings a chat back. Partition before applying the filter.
 */
export function sidebarTeam(chats: Thread[], status: OrchestrationStatus | undefined) {
  const members: Thread[] = []
  const settled: Thread[] = []
  const archived: Thread[] = []
  for (const chat of chats) {
    if (chat.archived) archived.push(chat)
    else if (chat.status === 'done') settled.push(chat)
    else members.push(chat)
  }
  const groupSettled = status !== 'running' && status !== 'draft' && !members.length && settled.length > 0
  return groupSettled
    ? { members: settled, settled: [], archived, groupSettled }
    : { members, settled, archived, groupSettled }
}

/** Partition the project's existing list without changing the order within a section. */
export function sidebarSections(live: Thread[], archived: Thread[], matches: (chat: Thread) => boolean) {
  const needs: Thread[] = []
  const active: Thread[] = []
  const settled: Thread[] = []
  for (const chat of live) {
    if (!matches(chat)) continue
    if (chat.status === 'done') settled.push(chat)
    else if (chat.status === 'waiting') needs.push(chat)
    else active.push(chat)
  }
  return { needs, active, settled, archived: archived.filter(matches) }
}

/** How many chats a project shows before "N more". */
export const SIDEBAR_CHATS = 5

/**
 * The first few chats of a project, in their order, plus every one with something going on (`alive`). `rest`: how
 * many are left out. One alone is never left out: "1 more" would take the row it could have.
 */
export function sidebarShown(chats: Thread[], alive: (chat: Thread) => boolean, limit = SIDEBAR_CHATS) {
  const shown = chats.filter((chat, i) => i < limit || alive(chat))
  return chats.length - shown.length < 2 ? { shown: chats, rest: 0 } : { shown, rest: chats.length - shown.length }
}

/** A collapsed project gives pending decisions priority over failures and ongoing work. */
export function sidebarActivity(live: Thread[]) {
  let waiting = 0, failed = 0, running = 0
  for (const chat of live) {
    if (chat.status === 'waiting') waiting++
    if (chat.status === 'error') failed++
    if (chat.status === 'running' || chat.status === 'queued') running++
  }
  return { waiting, failed, running }
}

/**
 * Sidebar order is the user's: chats placed by hand keep their place; chats without a
 * place (new ones) come first, newest created on top. Activity never moves a chat, so
 * the list holds still while agents answer.
 */
function byListOrder(a: Thread, b: Thread) {
  if (a.order === undefined && b.order === undefined) return b.createdAt - a.createdAt
  if (a.order === undefined) return -1
  if (b.order === undefined) return 1
  return a.order - b.order
}

/**
 * Index once, keeping forks under their original, and called chats under their caller, while both are in the same list.
 * `teamRuns`: the Orchestrator runs that exist; their team chats are listed under the run instead (a run that is
 * gone leaves ordinary chats).
 */
export function chatsByProject(threads: Thread[], teamRuns?: ReadonlySet<string>) {
  const index = new Map<string, { live: Thread[]; archived: Thread[] }>()
  const byId = new Map(threads.map(t => [t.id, t]))
  for (const chat of threads) {
    if (chat.parentId) continue
    if (chat.team && teamRuns?.has(chat.team.run)) continue
    const above = chat.forkOf ?? chat.callOf
    const original = above && byId.get(above)
    if (original && !!original.archived === !!chat.archived) continue
    const lists = index.get(chat.projectPath) ?? { live: [], archived: [] }
    if (chat.archived) lists.archived.push(chat)
    else lists.live.push(chat)
    index.set(chat.projectPath, lists)
  }
  for (const lists of index.values()) {
    lists.live.sort(byListOrder)
    lists.archived.sort((a, b) => b.updatedAt - a.updatedAt)
  }
  return index
}
