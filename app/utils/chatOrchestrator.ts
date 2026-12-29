import type { Message, Thread } from '../types/chat.ts'
import type { Orchestration } from '../types/orchestration.ts'
import type { Choice, SliceRun, SliceSettings } from '../types/slices.ts'
import { cleanExcerpt } from './orchestrationSource.ts'

export type ChatOrchestrator = 'off' | 'ask' | 'auto'
export const chatAccess = (v: unknown): ChatOrchestrator => v === 'ask' || v === 'auto' ? v : 'off'
export const canDelegate = (chat: Pick<Thread, 'parentId' | 'team' | 'callOf'>) =>
  !chat.parentId && !chat.team && !chat.callOf

// The project directory can differ from the chat's worktree. Require review in that case.
export function autoStartAllowed(chat: Pick<Thread, 'mode' | 'worktree' | 'awaitingWorktree'>, access: ChatOrchestrator, direct: boolean) {
  return direct && access === 'auto' && chat.mode !== 'plan' && !chat.worktree && !chat.awaitingWorktree
}

// Match direct imperatives only. Questions, quoted examples and discussion stay with the chat.
const imperative = /^(?:(?:bitte|please|пожалуйста,?)\s+)?(?:(?:mache?|erstelle?|starte?|nutze?|benutze?|verwende|create|start|use|run|launch)\s+(?:(?:mir|bitte|dafür|dazu|jetzt|ein(?:en)?|den|a|an|the)\s+)*(?:mango[ -])?orchestrator|(?:создай|запусти|используй)\s+(?:оркестратор(?:а)?|orchestrator)(?: mango)?)(?=$|[\s:,.!–-])/iu

export function orchestrationRequest(text: string): string | null {
  const value = text.trim()
  const slash = /^\/orchestrator(?=\s|$)/i.exec(value)
  if (slash) return value.slice(slash[0].length).trim()
  const match = imperative.exec(value)
  if (!match || value.endsWith('?')) return null
  const rest = value.slice(match[0].length).trim()
  if (/^(?:(?:bitte|doch|jetzt|erstmal|noch|please|really)\s+)*(?:nicht|never|not|не)(?:[\s,.!]|$)/iu.test(rest)) return null
  return rest.replace(/^[\s:,.!–-]+/, '')
}

export function linkedRun<R extends Pick<Orchestration, 'projectPath' | 'source'>>(chat: Pick<Thread, 'id' | 'projectPath'>, run?: R | null): R | null {
  return run?.projectPath === chat.projectPath && run.source?.kind === 'chat' && run.source.id === chat.id ? run : null
}

export function chatContext(previous: Message[]) {
  const context: string[] = []
  for (const msg of previous.slice(-12).reverse()) {
    if (msg.idle || msg.fromAgent) continue
    const text = msg.parts.flatMap(p => p.type === 'text' ? [p.text] : []).join('\n')
    if (msg.role === 'user' && /^\/clear\s*$/i.test(text)) break
    if (!text.trim() || text.startsWith('/')) continue
    context.unshift(msg.role + ': ' + cleanExcerpt(text, 1800))
    if (context.length >= 6) break
  }
  return context.some(line => line.startsWith('user:')) ? context.join('\n\n').slice(-6500) : ''
}

/** What a run of slices made from a chat starts with: its agent and model build, and its permissions hold. */
export function sliceDraft(chat: Pick<Thread, 'id' | 'title' | 'branch' | 'agent' | 'model' | 'effort' | 'mode'>, goal: string, remote: boolean) {
  const builder: Choice = { agent: chat.agent, model: chat.model ?? 'default', effort: chat.effort ?? null }
  const mode: SliceSettings['mode'] = remote ? 'auto' : chat.mode === 'plan' ? 'ask' : chat.mode
  return {
    goal, title: cleanExcerpt(goal.split('\n')[0]!, 90), builder, mode,
    source: { kind: 'chat' as const, id: chat.id, title: cleanExcerpt(chat.title, 200), branch: chat.branch ?? undefined },
  }
}

/** `line`: the run in a few words, as the person reads it elsewhere. */
export function sliceRunReport(run: SliceRun, line?: string) {
  return JSON.stringify({ title: run.title, status: run.status, ...(line ? { now: line } : {}), slices: run.slices.filter(s => s.state !== 'dropped').length,
    completed: run.slices.filter(s => s.state === 'merged').length,
    result: cleanExcerpt(run.summary || '', 6000) })
}

export function chatRunReport(run: Orchestration) {
  return JSON.stringify({ title: run.title, status: run.status, phases: run.phases.length,
    completed: run.phases.filter(p => p.status === 'done').length,
    result: cleanExcerpt(run.summary || '', 6000) })
}
