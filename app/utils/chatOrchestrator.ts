import type { Message, Thread } from '../types/chat.ts'
import type { Orchestration } from '../types/orchestration.ts'
import { cleanExcerpt } from './orchestrationSource.ts'
import { newOrchestration, newPersona } from './orchestration.ts'
import { recordId, setWorkerGroups } from './runWorkflow.ts'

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

export function linkedRun(chat: Pick<Thread, 'id' | 'projectPath'>, run?: Orchestration | null) {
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

/** A fresh run inherits the chat's model and permissions. Never reuse a configured draft. */
export function chatRun(chat: Thread, goal: string) {
  const { agent, model, effort, mode } = chat
  const defaults = { agent, model, effort }
  const run = newOrchestration(chat.projectPath, { ...defaults, mode })
  run.source = { kind: 'chat', id: chat.id, title: cleanExcerpt(chat.title, 200), branch: chat.branch ?? undefined }
  run.title = cleanExcerpt(goal.split('\n')[0]!, 100)
  run.goal = goal
  run.settings.commit = false
  setWorkerGroups(run, [{ ...defaults, id: recordId('group'), count: 1 }])
  const focus = /\b(ui|ux|sidebar|layout|design|oberfläche|seitenleiste|frontend)\b/i.test(goal) ? 'ui-ux' : 'code-quality'
  run.personas.push(newPersona('reviewer', defaults, focus))
  return run
}

export function chatRunReport(run: Orchestration) {
  return JSON.stringify({ title: run.title, status: run.status, phases: run.phases.length,
    completed: run.phases.filter(p => p.status === 'done').length,
    result: cleanExcerpt(run.summary || '', 6000) })
}
