import { create } from 'zustand'
import type { Meant } from '~/slices/questions'

/** What is being written about a run on one of its pages: kept while the app is open, never saved. */
export interface SlicePage {
  text: string
  /** Whom that is for, from its first letter on. */
  meant: Meant | null
  /** The question the person went to; null: the first there is. */
  at: string | null
  /** The check they want to say something is wrong with. */
  wrong: string | null
  /** Rises when the box should take the keyboard. */
  focus: number
  /** Answers to the planner's questions that are not handed over yet, by question. */
  picked: Record<string, string>
  /** The note whose answer was closed. */
  closed: string
  /** The review rules as they are being changed: the project's, so they are kept under its path. */
  rules: RulesDraft | null
}
/** `file`, `version`: what the change began with. */
export interface RulesDraft { file: string | null; version: string | null; text: string }

const FRESH: SlicePage = { text: '', meant: null, at: null, wrong: null, focus: 0, picked: {}, closed: '', rules: null }

const usePages = create<Record<string, SlicePage | undefined>>(() => ({}))
export const slicePage = (key: string): SlicePage => usePages.getState()[key] ?? FRESH
export const useSlicePage = (key: string): SlicePage => usePages(s => s[key] ?? FRESH)
export const setSlicePage = (key: string, patch: Partial<SlicePage>) => usePages.setState({ [key]: { ...slicePage(key), ...patch } })
/** Each page of a run has a box of its own, so that words for the whole run are never sent to one slice. */
export const pageKey = (run: string, step: string | null) => (step === null ? run : `${run} ${step}`)
