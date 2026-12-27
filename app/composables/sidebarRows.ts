import { inject, type ComputedRef, type InjectionKey, type Ref } from 'vue'
import type { Thread } from '~/types/chat'
import type { SidebarFolds } from '~/utils/sidebar'

/**
 * What the sidebar's rows share with the list around them. Each row reads the state that changes on a click
 * (the chat in view, the panes, a drag under way, the clock) for itself, so a click renders the rows it changes,
 * not the lists.
 */
export interface SidebarRows {
  drag: { id: string | null; overId: string | null; where: 'before' | 'after' }
  /** The list's clock, so every row's time moves together. */
  now: Ref<number>
  /** Chats on screen in a pane. */
  visible: ComputedRef<Set<string | null>>
  /** Chats with sub-agent chats, forks or called agents under them. */
  hasChildren: ComputedRef<Set<string>>
  /** Show or fold what is under a chat. The choice is kept (`ws.sidebarSubs`). */
  foldSubs: (id: string, open: boolean) => void
  /** Projects showing all of their chats, not the first few. */
  more: Set<string>
  /** Open or fold a project, or its settled or archived chats. */
  fold: (path: string, key: keyof SidebarFolds, open: boolean) => void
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
