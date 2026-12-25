import type { Attachment } from '~/types/chat'
import type { Decision, DecisionAction, TeamMessage } from '~/types/orchestration'
import type { InboxPayload } from '~/utils/runInbox'

/** What the phone has sent and a run's copy does not show yet. Pure (`sending.test.ts`). */

/** What `sshBackend` says when the coordinator has an answer's file but not said what became of it: it was sent. */
export const ANSWER_UNCONFIRMED = 'Your answer was sent. Refresh to check whether the coordinator accepted it.'

/** Names a question as it was asked: changed, it is another one. */
export const answerKey = (d: { id: string; revision: number }): string => `${d.id}:${d.revision}`

/** The answer a button or Send gives: the option pressed, then what was written to go with it, and the files of the field. */
export const answerPayload = (d: Pick<Decision, 'id' | 'revision'>, action: DecisionAction, said: { option?: string; text?: string; attachments?: Attachment[] }): Extract<InboxPayload, { kind: 'answer' }> => ({
  kind: 'answer', id: d.id, revision: d.revision, answer: [said.option, said.text?.trim()].filter(Boolean).join('\n'), action, attachments: said.attachments ?? [],
})

export interface SentMessage {
  message: TeamMessage
  /** The ids of the messages the copy had when it went. */
  seen: readonly string[]
}

/** The messages the copy does not have yet. The coordinator gives each an id of its own: the same words are the message, else (it tidies them) a new one of the same kind to the same person. */
export function stillSending(sent: readonly SentMessage[], have: readonly TeamMessage[]): TeamMessage[] {
  const taken = new Set<string>()
  const without = (left: readonly SentMessage[], same: (a: TeamMessage, b: TeamMessage) => boolean) => left.filter(({ message, seen }) => {
    const got = have.find(m => !m.sender && !m.batch && !taken.has(m.id) && !seen.includes(m.id) &&
      m.recipient === message.recipient && !!m.goal === !!message.goal && same(m, message))
    if (got) taken.add(got.id)
    return !got
  })
  return without(without(sent, (a, b) => a.text === b.text), () => true).map(s => s.message)
}
