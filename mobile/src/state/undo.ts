import { create } from 'zustand'

/** How long the bar stays: long enough to read it and reach for Undo, short enough not to sit over the list. */
export const UNDO_MS = 6000

export interface UndoOffer {
  /** Changes with every offer, so a bar that is shown again restarts its entrance. */
  key: number
  message: string
  undo: () => void
}

interface UndoState {
  current: UndoOffer | null
  /** Offer to take back what was just done. One at a time: a new offer replaces the last. */
  offer: (message: string, undo: () => void) => void
  /** The person tapped Undo: runs it once and puts the bar away. */
  run: () => void
  dismiss: () => void
}

let timer: ReturnType<typeof setTimeout> | null = null
let counter = 0
const stop = () => { if (timer) { clearTimeout(timer); timer = null } }

export const useUndo = create<UndoState>()((set, get) => ({
  current: null,
  offer(message, undo) {
    stop()
    set({ current: { key: ++counter, message, undo } })
    timer = setTimeout(() => get().dismiss(), UNDO_MS)
  },
  run() {
    const c = get().current
    if (!c) return
    get().dismiss()
    c.undo()
  },
  dismiss() {
    stop()
    set({ current: null })
  },
}))
