import { readOnlyChat } from '@/state/threadModel'
import { hasUnreadResult, type Thread } from '~/types/chat'
import { plainText } from '@/chat/find'
import { turnChanges } from '@/chat/changes'
import type { ThreadsState } from '@/state/threads'

/** One pass over the current filtered results, starting at the tapped row. */
export function reviewOrder(finished: readonly Thread[], id: string): string[] {
  const start = finished.findIndex(chat => chat.id === id)
  if (start < 0) return []
  return [...finished.slice(start), ...finished.slice(0, start)].map(chat => chat.id)
}

/** A tool-only reply must never be replaced with text from an earlier turn. */
export function reviewContent(chat: Thread) {
  const last = chat.messages.at(-1)
  const reply = last?.role === 'agent' ? last : undefined
  const prompt = chat.messages.findLast(m => m.role === 'user' && !m.fromAgent)
  const text = reply ? plainText(reply).trim() : ''
  const limit = 12_000
  return {
    prompt: prompt ? plainText(prompt).trim() || prompt.attachments?.map(a => a.name).join(', ') : undefined,
    text: text.slice(0, limit),
    truncated: text.length > limit,
    files: reply ? turnChanges(reply.parts) : [],
  }
}

type ReviewStore = Pick<ThreadsState, 'byId' | 'elsewhere' | 'queue' | 'drafts' | 'setDraft' | 'send' | 'markRead' | 'setStatus'>

/** Sync hands over new copies of chats nobody changed: the result is another one only when what was read is. */
const sameResult = (now: Thread, shown: Thread) => now === shown
  || (now.updatedAt === shown.updatedAt && now.status === shown.status
    && now.messages.length === shown.messages.length && now.messages.at(-1)?.id === shown.messages.at(-1)?.id)

/** Recheck at tap time: the chat may have gone on, or been read elsewhere, under the sheet. */
export function canReview(store: ReviewStore, chat: Thread) {
  const now = store.byId(chat.id)
  return !!now && sameResult(now, chat) && !readOnlyChat(now) && !store.elsewhere[chat.id] && hasUnreadResult(now)
}

export function finishReview(store: ReviewStore, chat: Thread, action: 'read' | 'settle' | 'reply') {
  if (!canReview(store, chat)) return false
  if (action === 'reply') {
    const draft = store.drafts[chat.id]?.trim()
    if (!draft || store.queue[chat.id]?.length) return false
    store.setDraft(chat.id, '')
    store.markRead(chat.id)
    void store.send(chat.id, draft)
  } else if (action === 'settle') {
    store.setStatus(chat.id, 'done')
  } else {
    store.markRead(chat.id)
  }
  return true
}
