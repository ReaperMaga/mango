import { AGENTS, type Thread } from '~/types/chat'
import { workdirOf } from '~/utils/worktrees'
import { turnChanges } from '@/chat/changes'
import { plainText } from '@/chat/find'
import { projectName } from '@/screens/names'
import { usageLabel } from './board'

export interface Mark {
  pin?: boolean
  priority?: 'High' | 'Normal' | 'Low'
  tags?: string
  until?: number
  autoPin?: boolean
  note?: string
}

export function topics(chat: Thread, mark: Mark = {}) {
  if (mark.tags !== undefined) return mark.tags.split(',').map(s => s.trim()).filter(Boolean)
  const text = chat.title + ' ' + chat.messages.filter(m => m.role === 'user').slice(-3).map(plainText).join(' ')
  const hints = [
    ['Unity', /\b(unity|prefab|gameplay|shader)\b/i],
    ['CI', /\b(ci|workflow|pipeline|github actions)\b/i],
    ['Bug', /\b(fix|bug|crash|fehler|absturz)\b/i],
    ['Tests', /\b(tests?|vitest|testen)\b/i],
    ['UI', /\b(ui|design|layout|farbe|theme)\b/i],
  ] as const
  const tag = hints.find(([, re]) => re.test(text))
  return tag ? [tag[0]] : []
}

export function weight(mark: Mark | undefined) {
  return (mark?.pin ? 4 : 0) + (mark?.priority === 'High' ? 1 : mark?.priority === 'Low' ? -1 : 0)
}

export function sharedFiles(active: Thread[]) {
  const owners = new Map<string, Set<string>>()
  const warnings = new Map<string, string[]>()
  for (const chat of active) {
    const reply = chat.messages.at(-1)
    if (reply?.role !== 'agent') continue
    for (const file of turnChanges(reply.parts)) {
      const key = workdirOf(chat) + '\0' + file.path
      const ids = owners.get(key) ?? new Set<string>()
      ids.add(chat.id)
      owners.set(key, ids)
    }
  }
  for (const [key, ids] of owners) if (ids.size > 1) {
    for (const id of ids) warnings.set(id, [...warnings.get(id) ?? [], key.split('\0')[1]!])
  }
  return warnings
}

export type Group = 'Status' | 'Project' | 'Agent' | 'Model' | 'Team'
export function groupName(c: Thread, group: Group) {
  switch (group) {
    case 'Agent': return AGENTS[c.agent].name
    case 'Model': return AGENTS[c.agent].name + ' · ' + c.model
    case 'Project': return projectName(c.projectPath)
    case 'Team': return c.team?.run ?? 'Independent chats'
    default: return 'All chats'
  }
}

export function usageReport(chats: Thread[], days: number, group: Group, now: number, label: (chat: Pick<Thread, 'messages'>) => string = usageLabel) {
  const since = new Date(now)
  since.setHours(0, 0, 0, 0)
  since.setDate(since.getDate() - days + 1)
  const buckets = new Map<string, Thread['messages']>()
  for (const chat of chats) {
    const name = group === 'Project' ? chat.projectPath : groupName(chat, group)
    const messages = buckets.get(name) ?? []
    for (const m of chat.messages) if (m.createdAt >= +since && m.createdAt <= now && m.usage) messages.push(m)
    buckets.set(name, messages)
  }
  return Array.from(buckets, ([name, messages]) => [name, label({ messages })] as const).filter(([, text]) => text)
}
