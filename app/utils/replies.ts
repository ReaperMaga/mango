import type { AgentId, Message } from '~/types/chat'

/** A steer adds a user message and an empty assistant message. The previous step is still running. */
export function activeResponse(messages: Message[], steeredFrom?: number) {
  const end = messages.length - 1
  for (let i = end; i > (steeredFrom ?? end - 1); i--) {
    const m = messages[i]
    if (m?.role === 'agent' && m.parts.length) return m
  }
}

/** Slash commands have to reach the CLI or Mango as written, without a quotation in front. */
export const isCommand = (text: string) => /^\/[\w.:-]+(\s|$)/.test(text.trim())

/** Only a deliberate reply adds context directly. OpenCode takes one prompt at a time. */
export const steerReply = (agent: AgentId, replying: boolean, text: string) =>
  replying && agent !== 'opencode' && !isCommand(text)

/** Quote just this message, never its own reply chain, tool output, thinking or attachment contents. */
function replyText(message: Message): string {
  const text = message.parts.flatMap(p => p.type === 'text' ? [p.text.trim()] : []).filter(Boolean)
  const files = message.attachments?.map(a => a.name) ?? []
  return [...text, ...files].join('\n\n')
}

export function replyPreview(message: Message): string {
  // A turn may have several progress updates before the actual answer.
  const final = message.role === 'agent' ? message.parts.findLast(p => p.type === 'text' && p.text.trim()) : undefined
  const text = (final?.type === 'text' ? final.text.trim() : replyText(message)).replace(/\s+/g, ' ')
  return text.length > 200 ? text.slice(0, 199) + '…' : text
}

/** Only the agent gets the extra context. Keep the end of long answers, where the conclusion usually is. */
export function replyPrompt(messages: Message[], text: string, replyTo?: string): string {
  if (!replyTo || isCommand(text)) return text
  const source = messages.find(m => m.id === replyTo)
  if (!source) return text
  const body = replyText(source)
  if (!body) return text
  const excerpt = body.length > 6000 ? body.slice(0, 3000) + '\n…\n' + body.slice(-3000) : body
  const author = source.role === 'user' ? 'user' : 'assistant'
  return `[Quoted ${author} message for context only]\n${excerpt.replace(/^/gm, '> ')}\n\n[User reply]\n${text}`
}
