import type { Orchestration, Phase, PhaseTask, RunChanges } from '../types/orchestration.ts'
import type { Thread, Attachment } from '../types/chat.ts'
import { baseName } from './paths.ts'
import { redactCredentials } from './runRedaction.ts'

/** Only structured, current activity can contribute to the sidebar. Never display a shell target. */
export function liveTool(chat?: Thread | null) {
  const turn = chat?.messages.at(-1)
  if (chat?.status !== 'running' || turn?.role !== 'agent' || turn.outcome) return
  const tool = turn.parts.findLast(p => p.type === 'tool' && p.status === 'running')
  if (tool?.type !== 'tool') return
  if (tool.tool === 'bash') return { key: /\b(test|vitest|pytest|jest)\b/i.test(tool.target) ? 'testing' : 'running' }
  if (['read', 'edit', 'write'].includes(tool.tool)) {
    const name = baseName(tool.target)
    if (/^[\p{L}\p{N}_. -]{1,90}$/u.test(name) && !/secret|token|key|password|\.env|[\w-]{30}/i.test(name))
      return { key: tool.tool === 'read' ? 'reading' : 'editing', name }
  }
  return { key: 'working' }
}

/** Resolve the same saved proposal or phase snapshot for the Changes view and its navigation tests. */
export function changeSnapshot(phase: Phase, taskId?: string) {
  const task = taskId ? phase.tasks?.find(t => t.id === taskId) : undefined
  if (task?.changes) return { changes: task.changes, task }
  if (phase.changes) return { changes: phase.changes, task: undefined }
}

/** Evidence can already carry a task's report. Count and list it only once. */
export function reportTasks(p: Phase) {
  return (p.tasks ?? []).filter(task => task.report && !p.evidence?.some(e => e.task === task.id && e.source === 'agent' && !e.file))
}

export function taskColumns(tasks: PhaseTask[]) {
  const placed = new Set<string>()
  const columns: PhaseTask[][] = []
  while (placed.size < tasks.length) {
    const remaining = tasks.filter(task => !placed.has(task.id))
    const ready = remaining.filter(task => task.dependsOn?.every(id => placed.has(id)) ?? true)
    if (!ready.length) {
      if (remaining.length) columns.push(remaining)
      break
    }
    columns.push(ready)
    for (const task of ready) placed.add(task.id)
  }
  return columns
}

export function graphError(tasks: PhaseTask[]) {
  const ids = new Set(tasks.map(task => task.id))
  const placed = new Set<string>()
  if (ids.size !== tasks.length) return 'duplicate'
  if (tasks.some(task => task.dependsOn?.some(id => !ids.has(id)))) return 'missing'
  for (const column of taskColumns(tasks)) {
    if (column.some(task => task.dependsOn?.some(id => !placed.has(id)))) return 'cycle'
    for (const task of column) placed.add(task.id)
  }
}

export interface Capture {
  id: string
  phase: string
  title: string
  task?: string
  actor?: string
  revision?: number
  round?: number
  stale?: boolean
  file?: Attachment
  group: string
}

/** Use attachment identity, including copies referenced both by a report and evidence. */
export function capturesOf(run: Orchestration) {
  const all = new Map<string, Capture>()
  for (const p of run.phases) {
    function put(c: Omit<Capture, 'group' | 'phase'>) {
      const key = c.file?.id ?? c.id
      if (all.has(key)) return
      c = { ...c, title: redactCredentials(c.title) }
      const screen = c.title.toLowerCase().replace(/\b(before|after|vorher|nachher)\b|(?:^|\s)(до|после)(?=$|\s)/g, '')
        .replace(/^[\s:–—-]+|[\s:–—-]+$/g, '').replace(/\s+/g, ' ')
      all.set(key, { ...c, phase: p.id, group: JSON.stringify([p.id, c.task, screen]) })
    }
    for (const e of p.evidence ?? []) {
      if (e.file?.kind !== 'image') continue
      put({ id: e.id, title: e.summary || e.file.name, task: e.task, actor: e.actor, revision: e.revision, round: e.round, file: e.file, stale: e.stale })
    }
    const s = p.screenshot
    if (s) put({ id: s.file?.id ?? p.id, title: s.caption || p.title, file: s.file, round: s.round, stale: p.rounds.some((r, i) => !!r.fixed && i >= s.round) })
    for (const task of p.tasks ?? []) {
      const shot = task.screenshot
      if (shot) put({ id: shot.file?.id ?? task.id, title: shot.caption || task.title, task: task.id, actor: task.persona, file: shot.file, round: task.fix?.round })
    }
  }
  return [...all.values()]
}
export function captureGroups(shots: Capture[]) {
  const groups = new Map<string, Capture[]>()
  for (const shot of shots) {
    if (!groups.has(shot.group)) groups.set(shot.group, [])
    groups.get(shot.group)!.push(shot)
  }
  return Array.from(groups.values(), group => group.sort((a, b) => (a.revision ?? a.round ?? 0) - (b.revision ?? b.round ?? 0)))
}

/** Match only metadata recorded with a capture. Never infer the contents of pixels or load a supplied URL. */
export function matchCaptures(shots: Capture[], question: string) {
  const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\d]+/gu) ?? []
  const asked = new Set(words(question))
  const devices = [
    ['desktop', 'computer', 'pc', 'десктоп'],
    ['mobile', 'phone', 'iphone', 'android', 'handy', 'телефон', 'телефоне', 'мобильный'],
    ['tablet', 'ipad', 'планшет', 'планшете'],
  ]
  const requested = devices.filter(names => names.some(n => asked.has(n)))
  const round = /(?:\bround|\brunde|раунд[ае]?)\s*#?\s*(\d+)/iu.exec(question)
  const revision = /(?:\brevision|\brev|\br|версия|ревизия)\s*#?\s*(\d+)/iu.exec(question)
  const terms = new Map(shots.map(s => [s.id, words(s.title + ' ' + (s.file?.name ?? ''))]))
  const skip = new Set([...devices.flat(), 'the', 'for', 'and', 'from', 'show', 'with', 'screen', 'screens', 'der', 'die', 'das', 'und', 'для', 'или', 'после', 'before', 'after', 'vorher', 'nachher'])
  const relevant = [...asked].filter(w => w.length >= 3 && !skip.has(w) && !/^(?:\d+|screenshots?|captures?|phase|этап|фаз|скрин|сним|bildschirm)/u.test(w))
  const named = shots.filter(s => relevant.some(w => terms.get(s.id)!.includes(w)))
  const matches = (named.length ? named : shots).filter(s =>
    (!round || s.round === Number(round[1])) && (!revision || s.revision === Number(revision[1])))
  const onDevice = (s: Capture, names: string[]) => names.some(n => terms.get(s.id)!.includes(n))
  const visible = requested.length ? matches.filter(s => requested.some(names => onDevice(s, names))) : matches
  const missing = requested.filter(names => !visible.some(s => s.file && onDevice(s, names))).map(names => names.find(n => asked.has(n))!)
  const latest = /\b(?:latest|newest|aktuellste|neueste)\b|последн/iu.test(question)
  const selected = latest ? captureGroups(visible).map(g => g.at(-1)!) : visible
  return { ids: selected.map(s => s.id), missing }
}

/** The agents that answer a question without any tool (`run_question`, `plugin_question`), in order. */
export const ASKED = ['claude', 'codex', 'opencode'] as const
export type AskAgent = typeof ASKED[number]
/** Ask Mango's model choice: a bare id is a Claude model, `codex:<id>` and `opencode:<provider/model>` one of theirs. */
export function askTarget(choice: string): { agent: AskAgent; model: string } {
  const agent = ASKED.find(id => id !== 'claude' && choice.startsWith(id + ':')) ?? 'claude'
  return { agent, model: agent === 'claude' ? choice : choice.slice(agent.length + 1) }
}
export const askChoice = (agent: string, model: string) => (agent === 'claude' ? model : `${agent}:${model}`)
/** Who answers until somebody was chosen: the first whose CLI is on this computer. */
export function askFirst(agents: { id: string; installed: boolean }[]): AskAgent {
  return ASKED.find(id => agents.find(a => a.id === id)?.installed !== false) ?? 'claude'
}

/** Invalid explicit references must not silently fall back to the currently inspected phase. */
export function questionScope(phases: Phase[], question: string, current?: string) {
  const match = /(?:phase|фаз[еауьы]?|этап[еау]?)\s*#?\s*(\d+)/iu.exec(question)
  if (match) return phases[Number(match[1]) - 1]?.id ?? null
  const text = question.toLowerCase()
  if (/\b(all|alle|entire run)\b|все|весь запуск/u.test(text)) return ''
  return phases.find(p => p.title && text.includes(p.title.toLowerCase()))?.id ?? current ?? ''
}

export function splitPatch(changes: RunChanges) {
  return changes.patch.split(/^(?=diff --git )/m).filter(Boolean).map(patch => {
    const path = /^(?:\+\+\+ b\/|rename to )(.+?)\t?$/m.exec(patch)?.[1] ?? /^--- a\/(.+?)\t?$/m.exec(patch)?.[1]
    const file = changes.files.find(f => f === path) ?? changes.files.find(f => patch.split('\n', 1)[0]?.endsWith(' b/' + f))
    const lines = patch.slice(patch.search(/^@@/m)).split('\n')
    return { file, patch, added: lines.filter(l => l.startsWith('+')).length, deleted: lines.filter(l => l.startsWith('-')).length }
  })
}
