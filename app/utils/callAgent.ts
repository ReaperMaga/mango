/**
 * Calling another agent from a chat: Mango's own `/ask <agent>[:<model>] <question>` (the person asks), and what
 * the `mango-agents` tools need (the chat's agent asks). The called agent runs in a chat of its own (`Thread.callOf`);
 * these are the words around it. Plain TypeScript, no Vue: it runs in Node tests (`tests/callAgent.test.ts`).
 */

import type { AgentId, Message } from '~/types/chat'

const COMMAND = /^\/ask(?:\s+([\s\S]*))?$/i

/** Whether `text` is an `/ask` message. */
export const isAsk = (text: string) => COMMAND.test(text.trim())

/** An agent that can be called: its id and the name people know it by. */
export interface CallableAgent { id: AgentId; name: string }

export type AskParse =
  | { ok: true; agent: AgentId; model: string | null; question: string }
  /**
   * `noAgent`: `/ask` alone; `unknown`: no callable agent goes by `word`; `ambiguous`: several do (`matches`);
   * `noQuestion`: the agent is there, the question is not.
   */
  | { ok: false; problem: 'noAgent' | 'unknown' | 'ambiguous' | 'noQuestion'; word?: string; matches?: AgentId[] }

/**
 * The agent a word names among `agents`: its id or name, or an unambiguous prefix of either (case-insensitive;
 * a name's words count one by one, so "glm" finds "GLM Coding Plan").
 */
export function findAgent(word: string, agents: readonly CallableAgent[]): { agent: AgentId } | { matches: AgentId[] } {
  const w = word.trim().toLowerCase()
  if (!w) return { matches: [] }
  // The closest kind of match wins: the whole id or name, then its start, then the start of a later word of the name.
  const tiers = [
    (a: CallableAgent) => a.id.toLowerCase() === w || a.name.toLowerCase() === w,
    (a: CallableAgent) => a.id.toLowerCase().startsWith(w) || a.name.toLowerCase().startsWith(w),
    (a: CallableAgent) => a.name.toLowerCase().split(/\s+/).some(part => part.startsWith(w)),
  ]
  for (const tier of tiers) {
    const found = agents.filter(tier)
    if (found.length === 1) return { agent: found[0]!.id }
    if (found.length) return { matches: found.map(a => a.id) }
  }
  return { matches: [] }
}

/** What an `/ask` message asks of whom; null when `text` is not one. */
export function parseAsk(text: string, agents: readonly CallableAgent[]): AskParse | null {
  const m = COMMAND.exec(text.trim())
  if (!m) return null
  const rest = (m[1] ?? '').trim()
  if (!rest) return { ok: false, problem: 'noAgent' }
  const [head = ''] = rest.split(/\s/, 1)
  const question = rest.slice(head.length).trim()
  const colon = head.indexOf(':')
  const word = colon >= 0 ? head.slice(0, colon) : head
  const model = colon >= 0 ? head.slice(colon + 1).trim() || null : null
  const found = findAgent(word, agents)
  if (!('agent' in found)) return { ok: false, problem: found.matches.length ? 'ambiguous' : 'unknown', word, ...(found.matches.length ? { matches: found.matches } : {}) }
  if (!question) return { ok: false, problem: 'noQuestion', word }
  return { ok: true, agent: found.agent, model, question }
}

/** What the composer gets to ask `agent` (with `model`: `/ask codex:gpt-5.5 `; without: the agent's default). */
export const askFor = (agent: AgentId, model?: string | null) => `/ask ${agent}${model ? `:${model}` : ''} `

/** Who was asked, as rows and replies say it: "Codex · GPT-5.5". */
export const callLabel = (agentName: string, modelLabel?: string | null) =>
  modelLabel && modelLabel.toLowerCase() !== 'default' ? `${agentName} · ${modelLabel}` : agentName

/**
 * What the called chat's agent gets ahead of the question when the person asked from a chat: who called it, and that
 * chat's conversation as text (`transcriptBody`). Null when that chat had nothing to pass on.
 */
export function calledHistory(caller: { title: string; agentName: string }, body: string | null): string {
  return [
    `[You are called from another chat in Mango ("${caller.title}", where the user works with ${caller.agentName}). The user asks you the question at the end, with that chat's conversation as context. You work in the same folder and see the same files.]`,
    ...(body ? ['', '[That chat so far:]', '', body, '', '[End of that chat.]'] : []),
    '',
    'The question:',
  ].join('\n')
}

/** The lead for a prompt another agent wrote (the `mango-agents` tools), so the called agent knows who asks. */
export function agentPromptLead(callerAgentName: string): string {
  return `[${callerAgentName} asks you this from another chat in Mango. You work in the same folder and see the same files; you know nothing else of its conversation. Your final reply goes back to it as your answer.]`
}

const REPLY_MAX = 60_000

/**
 * The reply of the turn that answered the message at `askedAt` (an index in `messages`): the text the agent wrote
 * after its last step (tool call, approval, question), or, when it wrote nothing after that, all it wrote. Long
 * replies keep their end.
 */
export function finalReply(messages: Message[], askedAt: number): string {
  const parts = messages.slice(askedAt + 1).filter(m => m.role === 'agent').flatMap(m => m.parts)
  const lastStep = parts.findLastIndex(p => p.type !== 'text' && p.type !== 'thinking' && p.type !== 'notice')
  const texts = (from: number) => parts.slice(from).flatMap(p => (p.type === 'text' && p.text.trim() ? [p.text.trim()] : []))
  const tail = texts(lastStep + 1)
  const text = (tail.length ? tail : texts(0)).join('\n\n')
  return text.length > REPLY_MAX ? `… ${text.slice(text.length - REPLY_MAX)}` : text
}

/** Why the called turn failed: its last error notice, if it left one. */
export function failureOf(messages: Message[], askedAt: number): string | null {
  const notices = messages.slice(askedAt + 1).flatMap(m => m.parts).filter(p => p.type === 'notice' && p.level === 'error')
  const last = notices.at(-1)
  return last && last.type === 'notice' ? last.text : null
}

const CARRY_MAX = 12_000
const ENTRY_MAX = 6_000

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)} …` : s)

/**
 * One call for `Thread.carry`: the caller's own agent did not see it (it happened outside its session), so it goes
 * ahead of the next message once. Each entry is capped, and the whole keeps the newest entries.
 */
export function carryEntry(who: string, question: string, reply: string, outcome: 'done' | 'error' | 'stopped'): string {
  const said = outcome === 'done' ? `It replied:\n${clip(reply || '(nothing written)', ENTRY_MAX)}` : outcome === 'stopped' ? 'The call was stopped before it replied.' : `The call failed: ${clip(reply, 500)}`
  return `In this chat I asked ${who}:\n${clip(question, 2000)}\n${said}`
}

export function addCarry(carry: string | undefined, entry: string): string {
  const entries = [...(carry ? carry.split('\n\n---\n\n') : []), entry]
  while (entries.length > 1 && entries.join('\n\n---\n\n').length > CARRY_MAX) entries.shift()
  return clip(entries.join('\n\n---\n\n'), CARRY_MAX)
}

/** The carry as it goes ahead of the next message to the caller's own agent. */
export const carryLead = (carry: string) =>
  `[While you were not involved, this happened in this chat (you have not seen it):]\n\n${carry}\n\n[End of that. My next message follows.]`

/** The `list_agents` answer: one line per agent, with its models. */
export function agentList(agents: Array<{ id: AgentId; name: string; models: Array<{ id: string; label: string }>; current?: boolean }>): string {
  if (!agents.length) return 'No agent can be called right now: none is installed and signed in, or (for a provider) has a key.'
  return [
    'Agents you can ask (use the id with ask_agent; model is optional):',
    ...agents.map(a => `- ${a.id}: ${a.name}${a.current ? ' (the agent of this chat)' : ''}. Models: ${a.models.map(m => (m.label && m.label !== m.id ? `${m.id} (${m.label})` : m.id)).join(', ') || 'default'}`),
  ].join('\n')
}
