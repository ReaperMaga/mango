import type { Thread } from '~/types/chat'
import type { Key, Translate } from '@/i18n'
import { isBusy } from '@/state/threadModel'

export type SwipeActionId = 'settle' | 'unsettle' | 'archive'

/** What an action is called, in the desktop's words. */
export const SWIPE_LABELS: Record<SwipeActionId, Key> = {
  settle: 'shell.chat.markSettled',
  unsettle: 'shell.chat.markWorking',
  archive: 'shell.chat.archiveLabel',
}

/**
 * What a swipe on a chat's row may do, first the one a full swipe runs. A chat an agent is working
 * on, waiting on you, or that another computer runs is left alone (its run sets its status, as the
 * status picker says); so is an archived one. Settled chats can be put back, the rest settled.
 */
export function swipeActions(t: Pick<Thread, 'status' | 'archived'>, elsewhere: boolean): SwipeActionId[] {
  if (t.archived || elsewhere || isBusy(t as Thread)) return []
  return [t.status === 'done' ? 'unsettle' : 'settle', 'archive']
}

const DONE: Record<SwipeActionId, Key> = { settle: 'm.home.didSettle', unsettle: 'm.home.didReopen', archive: 'm.home.didArchive' }

/** What the bar says after a swipe: the chat by name (cut to fit by the bar), and what happened to it. */
export const undoMessage = (id: SwipeActionId, title: string, tr: Translate): string =>
  tr(DONE[id], { title: title.trim() || tr('m.home.aChat') })
