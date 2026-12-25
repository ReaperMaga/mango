import { AGENTS, type Message, type Thread } from '~/types/chat'
import { plainLine } from '@/chat/preview'
import { chatTitle } from '@/chat/texts'
import { projectName } from './names'

/** How much of a chat's own words a search reads: the most recent ones, so a huge chat stays quick. */
const BODY_CAP = 20_000

const bodies = new WeakMap<readonly Message[], string>()

/** The words of a chat, newest first and as plain lines, lower case. Kept per message list until it changes. */
function bodyOf(messages: readonly Message[]): string {
  const hit = bodies.get(messages)
  if (hit !== undefined) return hit
  const out: string[] = []
  let size = 0
  for (let i = messages.length - 1; i >= 0 && size < BODY_CAP; i--) {
    const m = messages[i]!
    if (m.role === 'user' && m.fromAgent) continue
    for (const p of m.parts) {
      if (p.type !== 'text') continue
      const line = plainLine(p.text)
      if (!line) continue
      out.push(line)
      size += line.length
    }
  }
  const body = out.join(' ').toLowerCase().slice(0, BODY_CAP)
  bodies.set(messages, body)
  return body
}

/** The words typed, lower case; empty for a blank box. A chat has to match every one of them. */
export const searchTerms = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean)

/** Whether a chat has every term in its title, its project, its agent's name or what was said in it. */
export function matchesChat(t: Thread, terms: readonly string[]): boolean {
  if (!terms.length) return true
  const hay = `${t.title} ${chatTitle(t.title)} ${projectName(t.projectPath)} ${AGENTS[t.agent].name} ${bodyOf(t.messages)}`.toLowerCase()
  return terms.every(term => hay.includes(term))
}

export const filterChats = (chats: readonly Thread[], query: string): Thread[] => {
  const terms = searchTerms(query)
  return terms.length ? chats.filter(c => matchesChat(c, terms)) : [...chats]
}
