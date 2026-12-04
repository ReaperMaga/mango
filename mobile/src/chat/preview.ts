import type { Message, Thread } from '~/types/chat'

/** A row shows at most this many characters of a message; the line cuts it off to fit anyway. */
export const PREVIEW_MAX = 160

/** The words of a message as one plain line: no code fences, tables, headings, emphasis or link syntax. */
export function plainLine(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s*\|.*$/gm, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function textOf(m: Message): string {
  for (let i = m.parts.length - 1; i >= 0; i--) {
    const p = m.parts[i]!
    if (p.type !== 'text') continue
    const line = plainLine(p.text)
    if (line) return line
  }
  return ''
}

/**
 * What a chat row can say beside its title: the last thing the agent wrote, else what the person
 * asked (marked "You:"), cut to a line's worth. Empty for a chat with no words yet. Only the text of
 * a message is read: tool output and thinking stay out of a list.
 */
export function threadPreview(t: Pick<Thread, 'messages'>): string {
  for (let i = t.messages.length - 1; i >= 0; i--) {
    const m = t.messages[i]!
    if (m.role !== 'agent') continue
    const line = textOf(m)
    if (line) return cut(line)
  }
  for (let i = t.messages.length - 1; i >= 0; i--) {
    const m = t.messages[i]!
    if (m.role !== 'user' || m.fromAgent) continue
    const line = textOf(m)
    if (line) return cut(`You: ${line}`)
  }
  return ''
}

function cut(s: string): string {
  return s.length > PREVIEW_MAX ? `${s.slice(0, PREVIEW_MAX - 1).trimEnd()}…` : s
}
