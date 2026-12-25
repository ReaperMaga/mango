import { create } from 'zustand'

/** The three ways to look at a run (`teamUI.look`). */
export type RunLook = 'graph' | 'time' | 'made'
/** A message or an answer being written. */
export interface RunDraft {
  text: string
  /** Who gets it: the lead (''), the whole team (`TO_TEAM`) or a persona's id. */
  to: string
  /** The task it is about. */
  task: string
  /** Into the turn under way, not after it. */
  now: boolean
}
export interface RunView {
  look: RunLook
  /** Phases the person folded (false) or unfolded (true); the others follow the work. */
  folds: Record<string, boolean>
  /** Results of one phase only; '' for all. */
  only: string
  /** A step the graph should bring into view, and how often that was asked. `id` is '' once it is done. */
  reveal: { id: string; n: number }
  sheet: '' | 'menu' | 'goal' | 'settings'
  /** What is searched for; null while the find bar is closed. */
  find: string | null
  draft: RunDraft
}

export const TO_TEAM = 'team'

const FRESH: RunView = {
  look: 'graph', folds: {}, only: '', reveal: { id: '', n: 0 }, sheet: '', find: null,
  draft: { text: '', to: '', task: '', now: false },
}

/** How each run is looked at and what is being written to it: kept while the app is open, never saved. */
const useViews = create<Record<string, RunView | undefined>>(() => ({}))

export const runView = (id: string): RunView => useViews.getState()[id] ?? FRESH
export const useRunView = (id: string): RunView => useViews(s => s[id] ?? FRESH)
export const setRunView = (id: string, patch: Partial<RunView>) => useViews.setState({ [id]: { ...runView(id), ...patch } })
export const setRunDraft = (id: string, patch: Partial<RunDraft>) => setRunView(id, { draft: { ...runView(id).draft, ...patch } })

/** Bring a step (or `phase:<id>`) into view in the graph: its phase opens for it. */
export const revealStep = (id: string, step: string) =>
  setRunView(id, { look: 'graph', reveal: { id: step, n: runView(id).reveal.n + 1 } })
