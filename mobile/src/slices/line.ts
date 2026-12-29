import { factsOf, lineOf, type Dot, type Line } from '~/slices/view'
import { sliceWords } from '~/slices/words'
import type { SliceRun } from '~/types/slices'
import { formatLocale, type Key, type Translate } from '@/i18n'

export interface SliceLine {
  text: string
  tone: 'waiting' | 'running' | 'subtle'
  dot: Dot
  needs: number
}

/** A plan to approve is one thing too, though the line gives no number for it. */
const needsOn = (line: Line) => (line.tone === 'wait' ? Math.max(1, line.says.code === 'needs' ? line.says.n : 0) : 0)
/** How many things in a run need the person. */
export const needsIn = (run: SliceRun, busy?: string): number => needsOn(lineOf(run, [], busy))

// A line names agents, never a model.
const wordsOf = (tr: Translate) => sliceWords({ t: (key, values, count) => tr(key as Key, values, count), locale: formatLocale, model: c => c.model })

/** What has landed and is true, and how long that took. */
export const sliceFacts = (run: SliceRun, now: number, tr: Translate): string => wordsOf(tr).facts(factsOf(run, now))

/** A run of slices in one line of a list, in the words the desktop's sidebar has for it. */
export function sliceLine(run: SliceRun, now: number, tr: Translate, busy?: string): SliceLine {
  const says = lineOf(run, [], busy)
  return {
    text: wordsOf(tr).line(says, now),
    tone: says.tone === 'wait' ? 'waiting' : says.tone === 'run' ? 'running' : 'subtle',
    dot: says.dot,
    needs: needsOn(says),
  }
}
