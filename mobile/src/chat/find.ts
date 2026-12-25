import type { Message } from '~/types/chat'

/** What a message says in words (text parts only), for copying and finding. */
export function plainText(m: Message): string {
  return m.parts.flatMap(p => (p.type === 'text' ? [p.text] : [])).join('\n\n')
}

export interface Found {
  /** Position in the chat's messages. */
  index: number
  message: Message
  /** A line around the match (or the start of the message when there was no query). */
  snippet: string
}

const SNIPPET = 90

/** A short stretch of the one-line `flat` text around `at`, from one whole word to another. */
function around(flat: string, at: number): string {
  let start = Math.max(0, at - 24)
  // The word cut in two at the start goes, never the match itself.
  if (start > 0 && flat[start - 1] !== ' ') {
    const space = flat.indexOf(' ', start)
    start = space >= 0 && space < at ? space + 1 : at
  }
  let end = Math.min(flat.length, start + SNIPPET)
  if (end < flat.length && flat[end] !== ' ') {
    const space = flat.lastIndexOf(' ', end)
    if (space > at) end = space
  }
  return `${start > 0 ? '…' : ''}${flat.slice(start, end).trim()}${end < flat.length ? '…' : ''}`
}

/** Messages whose words contain `query` (case-insensitive), in chat order. An empty query finds nothing. */
export function findMessages(messages: readonly Message[], query: string): Found[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const out: Found[] = []
  messages.forEach((message, index) => {
    const text = plainText(message)
    const flat = text.replace(/\s+/g, ' ')
    const at = flat.toLowerCase().indexOf(q)
    if (at >= 0) out.push({ index, message, snippet: around(flat, at) })
  })
  return out
}

/** The pinned messages, in chat order, with the start of what they say. */
export function pinnedMessages(messages: readonly Message[]): Found[] {
  const out: Found[] = []
  messages.forEach((message, index) => {
    if (message.pinned) out.push({ index, message, snippet: plainText(message).replace(/\s+/g, ' ').slice(0, SNIPPET) || '(no words)' })
  })
  return out
}
