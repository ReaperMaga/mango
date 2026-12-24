import { displayStatus, type Thread } from '~/types/chat'
import { byListOrder, type ElsewhereRun } from '@/state/threadModel'
import { projectName } from './names'

/** The chats of one folder. */
export interface ProjectGroup {
  /** The project's `env://` path. */
  path: string
  name: string
  chats: Thread[]
}

/**
 * Chats gathered by the folder they work in, the folders with the latest activity first. A chat in
 * a worktree counts for its project (a worktree is a folder of the same repository), so it does not
 * become a folder of its own.
 */
export function groupByProject(chats: readonly Thread[]): ProjectGroup[] {
  const byPath = new Map<string, Thread[]>()
  for (const c of [...chats].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const list = byPath.get(c.projectPath)
    if (list) list.push(c)
    else byPath.set(c.projectPath, [c])
  }
  return [...byPath].map(([path, list]) => ({ path, name: projectName(path), chats: list }))
}

/** The groups of a list of chats by status, in the desktop's words. */
export type SectionKey = 'needs' | 'open' | 'settled'
export type ChatSections = Record<SectionKey, Thread[]>

/**
 * Sorts the (not archived) chats into what needs the person, what is open and what is settled. `elsewhere` is the run
 * another computer has going in a chat, which the phone only watches: one waiting on its person needs them as much as
 * one waiting here. The order is the list's (chats moved by hand on the desktop, then the newest made): activity never
 * moves a chat. With `mixed` projects, whose places say nothing to each other, only the newest made comes first.
 * A settled chat with something going on under it (`under`: a fork that needs the person) is still open.
 */
export function chatSections(
  chats: readonly Thread[],
  elsewhere: (id: string) => Pick<ElsewhereRun, 'status'> | null | undefined = () => null,
  mixed = false,
  under: (chat: Thread) => boolean = () => false,
): ChatSections {
  const out: ChatSections = { needs: [], open: [], settled: [] }
  for (const c of [...chats].sort(mixed ? (a, b) => b.createdAt - a.createdAt : byListOrder)) {
    switch (displayStatus(c)) {
      case 'waiting': out.needs.push(c); break
      case 'working': (elsewhere(c.id)?.status === 'waiting' ? out.needs : out.open).push(c); break
      case 'error': out.open.push(c); break
      case 'done': (under(c) ? out.open : out.settled).push(c); break
      case 'archived': break
    }
  }
  return out
}

/** Which group each chat is in. */
export function sectionOfEach(s: ChatSections): Record<string, SectionKey> {
  const out: Record<string, SectionKey> = {}
  for (const key of ['needs', 'open', 'settled'] as const) for (const c of s[key]) out[c.id] = key
  return out
}

/**
 * The chats that changed group since `before` (from `sectionOfEach`): a chat that was there and is
 * in another group now, so it can arrive with a short motion. A chat that was not in the list at
 * all (the first load, a new chat) did not move, and does not arrive.
 */
export function movedChats(before: Readonly<Record<string, SectionKey>>, now: Readonly<Record<string, SectionKey>>): Set<string> {
  const moved = new Set<string>()
  for (const [id, key] of Object.entries(now)) if (before[id] !== undefined && before[id] !== key) moved.add(id)
  return moved
}
