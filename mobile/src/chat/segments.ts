import type { Message, Part, ToolKind } from '~/types/chat'
import { createdBy } from '~/utils/githubLinks'
import type { Translate } from '@/i18n'
import type { ToolCalls } from '@/state/prefsModel'
import { formatDuration } from './time'

/** How a reply is parted into what stands on its own and runs of steps behind one line: the desktop's `ChatMessage.vue` and `ChatSteps.vue`. */

export type Step = Extract<Part, { type: 'thinking' } | { type: 'tool' }>

export type Segment =
  /** `i` is the part's position in the message. */
  | { kind: 'part'; key: string; part: Part; i: number }
  | { kind: 'steps'; key: string; steps: Step[] }

/**
 * A delegated task stays on its own row, so its link to the sub-agent's chat is never folded away; so does a call that
 * opened a pull request or issue, and one that shows pictures.
 */
const isStep = (p: Part): p is Step =>
  p.type === 'thinking' || (p.type === 'tool' && !p.childId && !p.images?.length && !createdBy(p).length)

const hasEnded = (s: Step) => (s.type === 'tool' ? s.status !== 'running' : s.seconds > 0)

/** The steps a line counts: while the reply is live, the one under way is named by the composer instead. */
export const endedSteps = (steps: Step[], live: boolean) => (live ? steps.filter(hasEnded) : steps)

/** Under way, and named by the composer. A delegated task shows at once, so its chat can be opened while it works. */
const inFlight = (p: Part) => (p.type === 'thinking' || (p.type === 'tool' && !p.childId)) && !hasEnded(p)

/** What a message shows, in order. Settings > Chats says which rows; approvals, questions and notices always show. */
export function segmentsOf(parts: Part[], mode: ToolCalls, live = false): Segment[] {
  const lastText = parts.map(p => p.type).lastIndexOf('text')
  const shown = parts.map((_, i) => i).filter((i) => {
    const p = parts[i]!
    if (live && inFlight(p) && !isStep(p)) return false
    if (mode === 'zen') return p.type === 'approval' || p.type === 'question' || p.type === 'notice' || i === lastText
    if (p.type === 'tool' && !p.childId && !createdBy(p).length) {
      if (mode === 'hide') return false
      if (mode === 'hide-ok') return p.status !== 'ok'
    }
    return true
  })
  const out: Segment[] = []
  for (let n = 0; n < shown.length; n++) {
    const i = shown[n]!
    const part = parts[i]!
    if (!isStep(part)) {
      out.push({ kind: 'part', key: `p:${('id' in part && part.id) || i}`, part, i })
      continue
    }
    const run: Step[] = [part]
    for (let next = parts[shown[n + 1]!]; next && isStep(next); next = parts[shown[n + 1]!]) {
      run.push(next)
      n++
    }
    const steps = endedSteps(run, live)
    // Named after its first step, ended or not, so an opened list stays open while more steps end.
    if (steps.length) out.push({ kind: 'steps', key: `s:${part.id ?? i}`, steps })
  }
  return out
}

/** "Thought for 7s, ran 3 commands, read 2 files": each kind counted on its own, in order of first appearance. */
export function summaryOf(steps: Step[], t: Translate): string {
  const counts = new Map<ToolKind | 'thinking' | 'browser', number>()
  let seconds = 0
  for (const s of steps) {
    // Steps in a browser (labelled so by the adapters) are counted as browser use, not page fetches.
    const key = s.type === 'thinking' ? 'thinking' : s.label === 'Browser' ? 'browser' : s.tool
    counts.set(key, (counts.get(key) ?? 0) + 1)
    if (s.type === 'thinking') seconds += s.seconds
  }
  const text = [...counts].map(([key, n]) => {
    if (key === 'thinking') return seconds > 0 ? t('chat.steps.thoughtFor', { time: formatDuration(seconds * 1000) }) : t('chat.steps.thought')
    return t(`chat.steps.${key}`, undefined, n)
  }).join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export const failedSteps = (steps: Step[]) => steps.filter(s => s.type === 'tool' && s.status === 'error').length

/** What a finished reply says last: how long it took (or how it ended), then what it used. */
export function tookOf(m: Pick<Message, 'elapsedMs' | 'outcome'>, t: Translate): { text: string; said: string } | null {
  if (m.elapsedMs === undefined) return null
  const time = formatDuration(m.elapsedMs)
  if (m.outcome === 'stopped' || m.outcome === 'error') {
    const text = t(m.outcome === 'stopped' ? 'chat.message.stoppedAfter' : 'chat.message.failedAfter', { time })
    return { text, said: text }
  }
  return { text: time, said: t('chat.message.workedFor', { time }) }
}
