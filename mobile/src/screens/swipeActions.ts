import type { Thread } from '~/types/chat'
import { isBusy } from '@/state/threadModel'

export type SwipeActionId = 'settle' | 'unsettle' | 'archive'

export interface SwipeAction { id: SwipeActionId; label: string }

/**
 * What a swipe on a chat's row may do, first the one a full swipe runs. A chat an agent is working
 * on, waiting on you, or that another computer runs is left alone (its run sets its status, as the
 * status picker says); so is an archived one. Settled chats can be put back, the rest settled.
 */
export function swipeActions(t: Pick<Thread, 'status' | 'archived'>, elsewhere: boolean): SwipeAction[] {
  if (t.archived || elsewhere || isBusy(t as Thread)) return []
  return [
    t.status === 'done' ? { id: 'unsettle', label: 'Unsettle' } : { id: 'settle', label: 'Settle' },
    { id: 'archive', label: 'Archive' },
  ]
}

/** What the bar says after a swipe: the chat by name (cut to fit by the bar), and what happened to it. */
export function undoMessage(id: SwipeActionId, title: string): string {
  const name = title.trim() || 'Chat'
  switch (id) {
    case 'settle': return `Settled “${name}”`
    case 'unsettle': return `Moved “${name}” back`
    case 'archive': return `Archived “${name}”`
  }
}
