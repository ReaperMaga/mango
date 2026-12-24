import { awaitsUser, type Thread } from '~/types/chat'
import { yesNoQuestion, type YesNoQuestion } from '~/utils/yesNo'
import { isBusy, readOnlyChat } from '@/state/threadModel'

/**
 * The yes/no question the agent's last reply ends in, when it can be answered with one tap (the desktop's `yesNo` in
 * `ChatPane.vue`). Only while nothing else waits for the person: no run here or on another computer, no approval, no
 * question of the agent's own, nothing being replied to. Only a reply that finished normally and ends in its text counts.
 */
export function openYesNo(chat: Thread | null | undefined, { replying, elsewhere }: { replying?: boolean; elsewhere?: boolean } = {}): YesNoQuestion | null {
  if (!chat || replying || elsewhere || readOnlyChat(chat) || isBusy(chat) || chat.status === 'error') return null
  const last = chat.messages.at(-1)
  if (!last || last.role !== 'agent' || last.idle || (last.outcome && last.outcome !== 'done')) return null
  if (chat.messages.some(m => m.parts.some(awaitsUser))) return null
  const end = last.parts.at(-1)
  return end?.type === 'text' ? yesNoQuestion(end.text) : null
}
