import { displayStatus, type Thread } from '~/types/chat'
import type { ElsewhereRun } from '@/state/threadModel'
import type { SectionKey } from '@/state/prefsModel'
import { mostUrgent, projectName } from './names'

/** A project folder on Home: the chats in it, and what a glance at the folder should say. */
export interface ProjectGroup {
  /** The project's `env://` path. */
  path: string
  name: string
  chats: Thread[]
  /** When the folder last had activity (its newest chat's update), unix ms. */
  latest: number
  /** The chat that needs attention most: its dot is the folder's. */
  top: Thread | null
  /** Chats an agent is working on right now. */
  working: number
  /** Chats waiting on the person or failed. */
  needs: number
}

/**
 * Chats gathered by the folder they work in, the folders with the latest activity first. A chat in
 * a worktree counts for its project (a worktree is a folder of the same repository), so it does not
 * become a folder of its own.
 */
export function groupByProject(chats: readonly Thread[]): ProjectGroup[] {
  const byPath = new Map<string, Thread[]>()
  for (const c of chats) {
    const list = byPath.get(c.projectPath)
    if (list) list.push(c)
    else byPath.set(c.projectPath, [c])
  }
  const groups: ProjectGroup[] = []
  for (const [path, list] of byPath) {
    list.sort((a, b) => b.updatedAt - a.updatedAt)
    groups.push({
      path,
      name: projectName(path),
      chats: list,
      latest: list[0]!.updatedAt,
      top: mostUrgent(list),
      working: list.filter(c => c.status === 'running' || c.status === 'queued').length,
      needs: list.filter(c => needsYou(c)).length,
    })
  }
  return groups.sort((a, b) => b.latest - a.latest || a.name.localeCompare(b.name))
}

/** "3 chats", "1 chat · 1 working", "3 chats · 1 needs you · 1 working": what a folder row says under its name. */
export function groupSummary(g: Pick<ProjectGroup, 'chats' | 'working'> & { needs?: number }): string {
  const n = g.chats.length
  const parts = [n === 1 ? '1 chat' : `${n} chats`]
  if (g.needs) parts.push(`${g.needs} needs you`)
  if (g.working) parts.push(`${g.working} working`)
  return parts.join(' · ')
}

/** A chat that waits on the person (an approval, an answer) or whose run failed. */
export const needsYou = (t: Pick<Thread, 'status' | 'archived'>): boolean => {
  const d = displayStatus(t)
  return d === 'waiting' || d === 'error'
}

/** How long a chat that stopped running stays under Working before it drops to Unsettled. */
export const WORKING_BUFFER_MS = 10 * 60_000

/** The chats of a list by what is happening to them and what the person should do about them. */
export interface ChatSections {
  /** Waiting on you first, then failed; each newest first. */
  needs: Thread[]
  /** An agent is running in them right now, or finished a turn in the last ten minutes. */
  working: Thread[]
  /** Not settled, and nothing running: waiting for the person's next message, or to be marked settled. */
  unsettled: Thread[]
  /** Marked settled by the person, newest first. */
  settled: Thread[]
}

/**
 * Sorts the (not archived) chats into the four sections Home and a project show. `elsewhere` is the
 * run another computer has going in a chat, which the phone only watches: one waiting on its person
 * needs them as much as one waiting here. A chat that needs you moves at once; one whose run ended
 * stays in Working for `WORKING_BUFFER_MS` (counted from its last activity, `now`), so a list does not
 * shuffle the moment an agent pauses between turns. A new chat nothing was said in is Unsettled.
 */
export function chatSections(
  chats: readonly Thread[],
  elsewhere: (id: string) => Pick<ElsewhereRun, 'status'> | null | undefined = () => null,
  now: number = Date.now(),
): ChatSections {
  const out: ChatSections = { needs: [], working: [], unsettled: [], settled: [] }
  const live = (c: Thread) => c.status === 'running' || c.status === 'queued' || !!elsewhere(c.id)
  const justRan = (c: Thread) => c.messages.at(-1)?.role === 'agent' && now - c.updatedAt < WORKING_BUFFER_MS
  for (const c of chats) {
    switch (displayStatus(c)) {
      case 'waiting': case 'error': out.needs.push(c); break
      case 'working':
        if (elsewhere(c.id)?.status === 'waiting') out.needs.push(c)
        else (live(c) || justRan(c) ? out.working : out.unsettled).push(c)
        break
      case 'done': out.settled.push(c); break
      case 'archived': break
    }
  }
  const newest = (a: Thread, b: Thread) => b.updatedAt - a.updatedAt
  const isWaiting = (c: Thread) => c.status === 'waiting' || elsewhere(c.id)?.status === 'waiting'
  out.needs.sort((a, b) => Number(isWaiting(b)) - Number(isWaiting(a)) || newest(a, b))
  out.working.sort((a, b) => Number(live(b)) - Number(live(a)) || newest(a, b))
  out.unsettled.sort(newest)
  out.settled.sort(newest)
  return out
}

/** How many settled chats show before "Show more": they are the quietest group. */
export const SETTLED_PREVIEW = 5

/** Which group each chat is in. */
export function sectionOfEach(s: ChatSections): Record<string, SectionKey> {
  const out: Record<string, SectionKey> = {}
  for (const key of ['needs', 'working', 'unsettled', 'settled'] as const) for (const c of s[key]) out[c.id] = key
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
