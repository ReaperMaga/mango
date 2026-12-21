import { inject, type ComputedRef, type InjectionKey, type Ref } from 'vue'
import type { Thread } from '~/types/chat'

/**
 * What the sidebar's chat rows share with the list around them. Each row reads the state that changes on a click
 * (the chat in view, the panes, a drag under way, the clock) for itself, so a click re-renders the rows it changes,
 * not the lists: a list is a TransitionGroup, and every render of one measures all of its rows (forced layouts).
 */
export interface SidebarRows {
  drag: { id: string | null; overId: string | null; where: 'before' | 'after' }
  /** The list's clock, so every row's time moves together. */
  now: Ref<number>
  /** Chats on screen in a pane. */
  visible: ComputedRef<Set<string | null>>
  /** Chats with sub-agent chats, forks or called agents under them. */
  hasChildren: ComputedRef<Set<string>>
  /** The user's own choice per chat: its sub-agents shown or folded. */
  subsChoice: Map<string, boolean>
  press: (chat: Thread, e: PointerEvent, el: HTMLElement) => void
  open: (chat: Thread) => void
  removeWorktree: (chat: Thread) => void
}

export const SIDEBAR_ROWS: InjectionKey<SidebarRows> = Symbol('sidebar-rows')

export function useSidebarRows(): SidebarRows {
  const rows = inject(SIDEBAR_ROWS)
  if (!rows) throw new Error('A sidebar row outside the sidebar.')
  return rows
}

/**
 * The same list as last time when nothing in it changed, so a list's props hold still while the sidebar
 * recomputes (a chat marked seen, another project's change) and the list does not render again.
 */
export function steadyLists() {
  const last = new Map<string, Thread[]>()
  return (key: string, list: Thread[]): Thread[] => {
    const before = last.get(key)
    if (before && before.length === list.length && before.every((chat, i) => chat === list[i])) return before
    last.set(key, list)
    return list
  }
}
