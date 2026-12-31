import { canLook } from '~/slices/apply'
import { boxOf, meantFor, questionsOf, type Box, type Question, type Typed } from '~/slices/questions'
import { checkOf, sliceOf } from '~/slices/record'
import type { SliceRun } from '~/types/slices'
import type { SlicePage } from './page'

/**
 * The box of one page of a run, from what the run asks and what is being written there (`~/slices/questions` has the rules):
 * every page has words of its own, and they stay with whom they were begun for.
 */

/** The agents never wait for an approval in an environment: nobody could give it. */
const ASKING: readonly string[] = []

/** The slice a page is about. */
export const openOn = (run: SliceRun, step: string | null): string | null => (step === null ? null : sliceOf(run, step)?.id ?? null)

/** What a page asks: all of it on the run's own (`step` null), else only what is about its slice or its check. */
export function asksOf(run: SliceRun, step: string | null, wrong: string | null, picked: Readonly<Record<string, string>>): Question[] {
  const open = openOn(run, step)
  const all = questionsOf(run, { asking: ASKING, picked, open, wrong })
  const look = step?.startsWith('check:') ? `look ${step.slice(6)}` : null
  return step === null ? all : all.filter(q => q.what.code === 'wrong' || (open ? q.slice === open : q.key === look))
}

/** `writing`: the field has the keyboard, or listens. */
export const boxOn = (run: SliceRun, asks: readonly Question[], step: string | null, page: SlicePage, writing: boolean): Box =>
  boxOf(run, asks, { at: page.at, open: openOn(run, step) }, page.meant, writing)

/** An answer to the planner and a rule are only words. */
export const onlyWords = ({ to }: Typed): boolean => to === 'pick' || to === 'rule'

/**
 * What changes on the page with its first letter, with its last one gone, or with the run. Null: nothing. `begun`: there is
 * something in the box, or somebody is speaking into it.
 */
export function followed(run: SliceRun, asks: readonly Question[], step: string | null, page: SlicePage, begun: boolean): Partial<SlicePage> | null {
  const { meant } = page
  const c = page.wrong === null ? undefined : checkOf(run, page.wrong)
  // Settled by somebody else in the meantime: nothing is left to say about it.
  const gone = page.wrong !== null && !(c && canLook(run, c))
  const wrong = gone ? null : page.wrong
  const open = openOn(run, step)
  const place = { at: page.at, open, wrong }
  if (!begun) return meant || gone ? { meant: null, wrong } : null
  if (!meant) return { wrong, at: boxOf(run, asks, place).question?.key ?? null, meant: meantFor(run, asks, place) }
  return gone || meant.open !== open || meant.wrong !== wrong ? { wrong, meant: meantFor(run, asks, place, meant) } : null
}

/** Without the answers to questions the plan does not ask any more. The same object when all are still asked. */
export function stillPicked(run: SliceRun, picked: Record<string, string>): Record<string, string> {
  const asked = new Set(run.plan?.questions.map(q => q.id))
  const left = Object.entries(picked).filter(([id]) => asked.has(id))
  return left.length === Object.keys(picked).length ? picked : Object.fromEntries(left)
}
