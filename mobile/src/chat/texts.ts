import { chatTextRules } from '~/utils/chatTextRules'
import { lookup, t, type Key } from '@/i18n'

/**
 * The texts Mango keeps in a chat in English, shown in the phone's language by the desktop's own rules. A chat's
 * file never changes: call these where a text is shown, and any text they do not know comes back as written.
 */
const rules = chatTextRules(lookup)

export const { chatTitle, toolLabel, toolSummary, askTitle, approvalReason, contextPart } = rules

/** Why the phone's `/ask` did not go out or came back without an answer, as releases up to 0.7 wrote it. */
const OWN = new Map<string, Key>([
  ['Only a top-level chat can ask another agent.', 'm.chat.askNested'],
  ['Use /ask codex <question> with a plain text question and no attachments.', 'm.chat.askUsage'],
  ['The call failed.', 'm.chat.askFailed'],
])

/** A run-level notice: the desktop's, and those of a handoff and of `/ask`, which the desktop leaves in English. */
export function noticeText(text: string): string {
  if (text === 'Nothing to hand off yet: /handoff starts a new chat from a conversation that has gone on for a while.') return t('m.chat.handoffNothing')
  const continues = /^Continues “(.*)”\. (.+) gets this handoff with your first message, not the conversation before it\.$/s.exec(text)
  if (continues) return t('m.chat.handoffFrom', { title: chatTitle(continues[1]!), agent: continues[2]! })
  const continued = /^Continued in a new chat: “(.*)”\.$/s.exec(text)
  if (continued) return t('m.chat.handoffTo', { title: continued[1]! })
  const asked = /^Asked (Claude Code|Codex|OpenCode)$/.exec(text)
  if (asked) return t('m.chat.askedAgent', { agent: asked[1]! })
  const own = OWN.get(text)
  if (own) return t(own)
  return rules.noticeText(text)
}
