import type { Step } from '~/utils/runSteps'
import { stepTimes, type TimelineBar } from '~/utils/runTimeline'
import { clockOf, sameDay } from '@/chat/time'
import { formatLocale } from '@/i18n'

/** A date and a time, short. */
export const momentOf = (at: number): string => new Date(at).toLocaleString(formatLocale(), { dateStyle: 'short', timeStyle: 'short' })

/** When a step began: the time of day, with its date in a run that went on for more than a day. */
export const beganAt = (at: number, range: { from: number; total: number }): string =>
  (sameDay(range.from, range.from + range.total) ? clockOf(at) : momentOf(at))

/** Where a moment lies on the axis, in percent. */
export const share = (ms: number, total: number): `${number}%` => `${Math.max(0, Math.min(100, ms / total * 100))}%`

/** A phase's name over the chart where it fits, else its number, else nothing. `width`: the chart's; 0 before it is known. */
export function phaseMark(p: { ms: number; title: string; n: number }, total: number, width: number, growth = 1): string {
  const room = p.ms / total * width
  if (!width || room < 14 * growth) return ''
  return room >= p.title.length * 7 * growth + 8 ? p.title : String(p.n)
}

/** Which times fit under the chart without touching, as parts of the run: five, three, or its two ends. `width` as above. */
export function axisTicks(label: (part: number) => string, width: number, growth = 1): number[] {
  const fits = (parts: number[]) => {
    let end = -Infinity
    return parts.every((f) => {
      const w = label(f).length * 7 * growth
      // The first time starts at the edge, the last ends there, the others stand centered on their moment.
      const from = f === 0 ? 0 : f === 1 ? width - w : f * width - w / 2
      const free = from >= end + 8
      end = from + w
      return free
    })
  }
  return [[0, 0.25, 0.5, 0.75, 1], [0, 0.5, 1]].find(fits) ?? [0, 1]
}

/** Bars drawn in this order: what decided the length, and what still runs, lies over the rest. */
export const drawn = (bars: readonly TimelineBar[], critical: ReadonlySet<string>): TimelineBar[] =>
  [...bars].sort((a, b) => rank(a, critical) - rank(b, critical))
const rank = (b: TimelineBar, critical: ReadonlySet<string>) =>
  (b.step?.state === 'run' ? 2 : b.step && critical.has(b.step.id) ? 1 : 0)

/** What a member did: its steps, each once, and what no step stands for (`step` null), in the order it began. */
export interface MemberRow { key: string; step: Step | null; from: number; ms: number; kind?: TimelineBar['kind']; node?: string }
export const memberRows = (bars: readonly TimelineBar[]): MemberRow[] => [
  ...stepTimes(bars).map(r => ({ ...r, key: r.step.id })),
  ...bars.filter(b => !b.step),
].sort((a, b) => a.from - b.from)
