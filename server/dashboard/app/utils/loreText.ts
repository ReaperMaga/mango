import type { LoreEntry, LorePerson, LoreRevision } from '@/api/types'

/** What the Lore pages say about people, messages and text files. Plain Node testable. */

/** A name, or what Lore wrote when nobody here has that handle. */
export const personName = (p: LorePerson) => p.name || p.handle

/** A message's subject. Empty when there is none. */
export const subjectOf = (message: string) => message.trim().split(/\r?\n/, 1)[0]!.trim()
/** What a message says below its subject. */
export const bodyOf = (message: string) => message.trim().split(/\r?\n/).slice(1).join('\n').trim()

/** Enough of a revision's signature to tell it from the others. */
export const shortRev = (rev: string) => rev.slice(0, 10)

/** Newest first, as the server gives them, under each day's first. `sameDay`: of `utils/time`. */
export function byDay(revisions: readonly LoreRevision[], sameDay: (a: number, b: number) => boolean): { at: number; revisions: LoreRevision[] }[] {
  const days: { at: number; revisions: LoreRevision[] }[] = []
  for (const r of revisions) {
    const day = days.at(-1)
    const at = momentOf(r.at)
    if (day && sameDay(day.at, at)) day.revisions.push(r)
    else days.push({ at, revisions: [r] })
  }
  return days
}

/** The folder's README, when there is one that can be shown as text. */
export function readmeOf(entries: readonly LoreEntry[]): LoreEntry | null {
  const found = entries.filter(e => e.kind === 'file' && /^readme\.(md|markdown)$/i.test(e.name))
  return found.find(e => e.name === 'README.md') ?? found[0] ?? null
}

/** When something was done, as the computer that did it wrote: a moment no calendar has would break every page it is on. */
export const momentOf = (at: number) => (Math.abs(at) <= 8.64e15 ? at : 0)

/** Whether a Markdown file is shown as it reads: a very long one, or one nested without end, would hold the page up. */
export const readable = (text: string) => text.length <= 1 << 17 && !/^[ \t]*(?:>[ \t]*|(?:[*+-]|\d{1,9}[.)])[ \t]+){50}/m.test(text)

/** A text as it is drawn: without the line break that ends its last line, and how many lines that makes. */
export function linesOf(text: string): { text: string; count: number } {
  if (!text) return { text: '', count: 0 }
  const shown = text.replaceAll('\r\n', '\n').replace(/\n$/, '')
  let count = 1
  for (let i = shown.indexOf('\n'); i >= 0; i = shown.indexOf('\n', i + 1)) count++
  return { text: shown, count }
}
