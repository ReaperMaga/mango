/**
 * One agent turn's effect on a persona's chat, in the coordinator (`app/coordinator/`): every `AgentEvent` an adapter
 * emits, applied to a plain `Thread` the way the desktop does it (`app/agents/index.ts`, the `emit` inside
 * `runAgentTurn`) and the phone does it (`mobile/src/agents/turn.ts`, `createTurn`). Keep the three in step: each case
 * below mirrors theirs of the same name.
 *
 * Differences, on purpose: the coordinator mutates its own plain objects (no store, no reactivity); nobody can answer
 * here, so an approval is denied and a question dismissed (the run is in Full auto, so few come); and this version
 * leaves out sub-agents' chats (a sub-agent's output is dropped; its "Delegated" row stays without a child chat),
 * pictures from tools, background tasks' live state, linked pull requests and following an agent into a worktree.
 * Plain TypeScript, no Node APIs: runnable in tests.
 */

import type { Message, Part, Thread } from '../types/chat.ts'
import type { AgentEvent } from '../agents/types.ts'
import { mergeCache, mergeContext } from '../agents/context.ts'

type ToolPart = Extract<Part, { type: 'tool' }>

let seq = 0
export const msgId = () => `m-${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`

/** Close what a run left open: running rows fail, open approvals and questions are cancelled. */
export function settleParts(msgs: Message[], status: 'done' | 'error' | 'stopped') {
  for (const p of msgs.flatMap(m => m.parts)) {
    if (p.type === 'tool' && p.status === 'running') { p.status = 'error'; p.summary = status === 'stopped' ? 'stopped' : 'did not finish' }
    if ((p.type === 'approval' || p.type === 'question') && p.state === 'pending') p.state = 'cancelled'
    if (p.type === 'thinking' && p.seconds === 0) p.seconds = 1
  }
}

export interface TurnHooks {
  /** Something changed (save soon). */
  changed(): void
  /** An approval arrived: answer it (the coordinator denies). */
  approval(id: string): void
  /** A question arrived: answer it (the coordinator dismisses). */
  question(id: string): void
}

export interface CoordinatorTurn {
  emit(e: AgentEvent): void
  /** Resolves with how the turn ended, after `turn-end` was applied. */
  finished: Promise<{ status: 'done' | 'error' | 'stopped'; error?: string }>
  readonly ended: boolean
  /** The turn's agent messages, in order. */
  readonly messages: Message[]
  /**
   * Mango sends `text` into the running turn (as the desktop's steer does): it goes in the chat as Mango's message, and
   * what the agent does next as a reply below it. Returns how to take both out again, when the agent did not take it.
   */
  steered(text: string): () => void
}

/** Starts applying a turn's events to `t`, whose job message is already its last. */
export function startTurn(t: Thread, hooks: TurnHooks, now: () => number = Date.now): CoordinatorTurn {
  const began = now()
  const first: Message = { id: msgId(), role: 'agent', parts: [], createdAt: began }
  t.messages.push(first)
  t.status = 'running'
  const msgs: Message[] = [first]
  let current = first
  let runUsage: { input: number; output: number; costUsd?: number } | null = null
  let ended = false
  let finish!: (r: { status: 'done' | 'error' | 'stopped'; error?: string }) => void
  const finished = new Promise<{ status: 'done' | 'error' | 'stopped'; error?: string }>(r => (finish = r))

  const find = <T extends Part['type']>(type: T, id: string): Extract<Part, { type: T }> | undefined => {
    for (let i = msgs.length - 1; i >= 0; i--) {
      const part = msgs[i]!.parts.find(p => p.type === type && 'id' in p && p.id === id)
      if (part) return part as Extract<Part, { type: T }>
    }
    return undefined
  }
  const push = <P extends Part>(part: P): P => { current.parts.push(part); return part }

  const emit = (e: AgentEvent) => {
    if (ended) return
    // Sub-agents' output is not kept in this version (see the top of the file).
    if ('agent' in e && e.agent) return
    switch (e.type) {
      case 'session':
        t.sessionId = e.sessionId
        break
      case 'context':
        t.context = mergeContext(t.context, e.usage)
        break
      case 'cache':
        t.cache = mergeCache(t.cache, e, `${t.model} ${t.effort ?? ''}`)
        break
      case 'compacted':
        delete t.cache
        push({ type: 'notice', level: 'info', text: 'The conversation was compacted.' })
        break
      case 'usage':
        runUsage = e.usage
        break
      case 'text-delta': {
        const part = find('text', e.id) ?? push({ type: 'text', id: e.id, text: '' })
        part.text += e.text
        break
      }
      case 'text': {
        const part = find('text', e.id) ?? push({ type: 'text', id: e.id, text: '' })
        part.text = e.text
        break
      }
      case 'thinking-delta': {
        const part = find('thinking', e.id) ?? push({ type: 'thinking', id: e.id, text: '', seconds: 0 })
        part.text += e.text
        break
      }
      case 'thinking-end': {
        const part = find('thinking', e.id)
        if (!part) break
        part.seconds = Math.max(e.seconds ?? 0, part.text ? 1 : 0)
        if (!part.text && part.seconds < 1) {
          const owner = msgs.find(m => m.parts.includes(part))
          owner?.parts.splice(owner.parts.indexOf(part), 1)
        }
        break
      }
      case 'tool-start':
        if (!find('tool', e.id)) push({ type: 'tool', id: e.id, tool: e.tool, label: e.label, target: e.target, ...(e.description ? { description: e.description } : {}), status: 'running' })
        break
      case 'tool-update': {
        const part = find('tool', e.id)
        if (!part) break
        if (e.target !== undefined) part.target = e.target
        if (e.description) part.description = e.description
        if (e.summary !== undefined) part.summary = e.summary
        if (e.output !== undefined) part.output = e.output
        if (e.diff !== undefined) part.diff = e.diff
        break
      }
      case 'tool-end': {
        const part = find('tool', e.id)
        if (!part) break
        part.status = e.status
        if (e.exitCode !== undefined) part.exitCode = e.exitCode
        if (e.final) part.final = true
        if (e.durationMs !== undefined) part.durationMs = e.durationMs
        if (e.summary !== undefined) part.summary = e.summary
        if (e.output !== undefined) part.output = e.output
        if (e.diff !== undefined) part.diff = e.diff
        break
      }
      case 'task-end': {
        // The row that started a background command said "in background": it does not hear more here.
        const row = e.id ? (msgs.flatMap(m => m.parts).find(p => p.type === 'tool' && p.summary === 'in background') as ToolPart | undefined) : undefined
        if (row && e.status === 'error') row.status = 'error'
        break
      }
      case 'resume': {
        // The agent picks up again by itself: a reply of its own, saying what it reacts to.
        current = { id: msgId(), role: 'agent', parts: [], createdAt: now() }
        t.messages.push(current)
        msgs.push(current)
        push({ type: 'notice', level: 'info', text: e.reason })
        break
      }
      case 'approval': {
        // Nobody is there to answer: denied, and the chat says so.
        const part: Part = { type: 'approval', id: e.id, title: e.title, command: e.command, reason: e.reason, ask: e.ask, state: 'denied' }
        const owner = (e.toolId && msgs.find(m => m.parts.some(p => p.type === 'tool' && p.id === e.toolId))) || current
        const at = e.toolId ? owner.parts.findIndex(p => p.type === 'tool' && p.id === e.toolId) : -1
        if (at >= 0) owner.parts.splice(at + 1, 0, part)
        else owner.parts.push(part)
        hooks.approval(e.id)
        break
      }
      case 'question':
        push({ type: 'question', id: e.id, questions: e.questions, ...(e.title ? { title: e.title } : {}), ...(e.message ? { message: e.message } : {}), state: 'dismissed' })
        hooks.question(e.id)
        break
      case 'approval-cancelled': {
        const part = find('approval', e.id) ?? find('question', e.id)
        if (part?.state === 'pending') part.state = 'cancelled'
        break
      }
      case 'turn-end': {
        ended = true
        settleParts(msgs, e.status)
        if (e.status === 'error') {
          push({ type: 'notice', level: 'error', text: e.error || 'The agent stopped unexpectedly.' })
          if (/no longer has this conversation|could not be resumed/i.test(e.error ?? '')) t.sessionId = null
        }
        if (e.status === 'stopped') push({ type: 'notice', level: 'info', text: 'Stopped.' })
        for (const m of msgs) if (!m.parts.length && t.messages.includes(m)) t.messages.splice(t.messages.indexOf(m), 1)
        const last = t.messages[t.messages.length - 1]
        if (last?.role === 'agent') {
          if (runUsage) last.usage = { ...runUsage }
          // How long the whole turn took, and how it ended (as `_setStatus` notes it on the desktop).
          if (last.elapsedMs === undefined) last.elapsedMs = Math.max(0, now() - began)
          last.outcome = e.status
        }
        t.status = e.status === 'error' ? 'error' : 'working'
        t.updatedAt = now()
        hooks.changed()
        finish({ status: e.status, ...(e.error ? { error: e.error } : {}) })
        return
      }
      default:
        break
    }
    t.updatedAt = now()
    hooks.changed()
  }

  const steered = (text: string) => {
    const asked: Message = { id: msgId(), role: 'user', parts: [{ type: 'text', text }], createdAt: now(), fromAgent: true }
    const next: Message = { id: msgId(), role: 'agent', parts: [], createdAt: now() }
    const before = current
    t.messages.push(asked, next)
    msgs.push(next)
    current = next
    t.updatedAt = now()
    hooks.changed()
    return () => {
      for (const m of [asked, next]) if (t.messages.includes(m) && (m === asked || !m.parts.length)) t.messages.splice(t.messages.indexOf(m), 1)
      if (!next.parts.length) {
        msgs.splice(msgs.indexOf(next), 1)
        if (current === next) current = before
      }
      hooks.changed()
    }
  }

  return {
    emit,
    finished,
    steered,
    get ended() { return ended },
    get messages() { return msgs.filter(m => t.messages.includes(m)) },
  }
}
