import { AGENTS, type Thread } from '~/types/chat'
import { workdirOf } from '~/utils/worktrees'
import { turnChanges } from '@/chat/changes'
import { plainText } from '@/chat/find'
import type { Translate } from '@/i18n'
import { mission } from '@/i18n/messages/mission'
import { projectName } from '@/screens/names'

export interface Mark {
  pin?: boolean
  priority?: 'High' | 'Normal' | 'Low'
  tags?: string
  until?: number
  autoPin?: boolean
  note?: string
}

/** The tags Mango finds by itself that are words, not names. A filter and a saved view keep the key, whatever the language. */
const TAGS = { Bug: 'tagBug', Tests: 'tagTests' } as const
const isOwn = (tag: string): tag is keyof typeof TAGS => Object.hasOwn(TAGS, tag)
/** A tag as it is filtered by: Mango's own is the same one in every language it was written down in. */
export const tagKey = (tag: string) => (Object.keys(TAGS) as Array<keyof typeof TAGS>).find(key => (mission[TAGS[key]] as readonly string[]).includes(tag)) ?? tag
/** A tag as it is shown. */
export const tagText = (tag: string, tr: Translate) => (isOwn(tag) ? tr(`m.mission.${TAGS[tag]}`) : tag)

const eachTag = (tags: string, to: (tag: string) => string) => tags.replace(/[^,\s](?:[^,]*[^,\s])?/g, to)
/** Tags as they are typed, and as they are kept: the same in every language, with the commas and spaces where they were put. */
export const keptTags = (typed: string) => eachTag(typed, tagKey)
/** Kept tags as they are shown, those an earlier version kept in another language too. */
export const shownTags = (kept: string, tr: Translate) => eachTag(kept, tag => tagText(tagKey(tag), tr))

export function topics(chat: Thread, mark: Mark = {}) {
  if (mark.tags !== undefined) return mark.tags.split(',').map(s => tagKey(s.trim())).filter(Boolean)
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
/** The group of chats no run made. */
export const NO_RUN = 'none'
/** What a chat is gathered under: a name that is one in every language (an agent, a model, a project), or a run's id. */
export function groupKey(c: Thread, group: Group) {
  switch (group) {
    case 'Agent': return AGENTS[c.agent].name
    case 'Model': return AGENTS[c.agent].name + ' · ' + c.model
    case 'Project': return projectName(c.projectPath)
    case 'Team': return c.team?.run ?? NO_RUN
    default: return ''
  }
}

export function usageReport(chats: Thread[], days: number, group: Group, now: number, label: (chat: Pick<Thread, 'messages'>) => string) {
  const since = new Date(now)
  since.setHours(0, 0, 0, 0)
  since.setDate(since.getDate() - days + 1)
  const buckets = new Map<string, Thread['messages']>()
  for (const chat of chats) {
    const name = group === 'Project' ? chat.projectPath : groupKey(chat, group)
    const messages = buckets.get(name) ?? []
    for (const m of chat.messages) if (m.createdAt >= +since && m.createdAt <= now && m.usage) messages.push(m)
    buckets.set(name, messages)
  }
  return Array.from(buckets, ([name, messages]) => [name, label({ messages })] as const).filter(([, text]) => text)
}
