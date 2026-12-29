import { create } from 'zustand'
import type { To } from '~/slices/view'

/** What is being written about a run and picked in its plan: kept while the app is open, never saved. */
export interface SlicePage {
  text: string
  /** Whom the box writes to; null: the whole run. */
  to: To | null
  /** Rises when the box should take the keyboard. */
  focus: number
  /** Answers picked and not handed over yet, by question. */
  picked: Record<string, string>
  /** The note whose answer was closed. */
  closed: string
}
const FRESH: SlicePage = { text: '', to: null, focus: 0, picked: {}, closed: '' }

const usePages = create<Record<string, SlicePage | undefined>>(() => ({}))
export const slicePage = (id: string): SlicePage => usePages.getState()[id] ?? FRESH
export const useSlicePage = (id: string): SlicePage => usePages(s => s[id] ?? FRESH)
export const setSlicePage = (id: string, patch: Partial<SlicePage>) => usePages.setState({ [id]: { ...slicePage(id), ...patch } })
export const writeTo = (id: string, to: To | null) => setSlicePage(id, { to, focus: slicePage(id).focus + 1 })
