import type { Orchestration, Persona, WorkerGroup, Workflow } from '../types/orchestration.ts'

export const MAX_WORKERS = 8
export const validRunId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id) && !Object.hasOwn(Object.prototype, id)
export const recordId = (prefix: string) => prefix + '-' + Math.random().toString(36).slice(2) + Date.now().toString(36)

export function validGroups(groups: WorkerGroup[]) {
  return Array.isArray(groups) && groups.length <= MAX_WORKERS &&
    new Set(groups.map(g => g?.id)).size === groups.length &&
    groups.every(g => g && validRunId(g.id) && Number.isInteger(g.count) && g.count > 0 &&
      ['claude', 'codex', 'opencode', 'deepseek', 'zai', 'kimi', 'minimax', 'custom'].includes(g.agent) &&
      typeof g.model === 'string' && g.model.length <= 256 && (g.effort == null || typeof g.effort === 'string' && g.effort.length < 100)) &&
    groups.reduce((sum, g) => sum + g.count, 0) <= MAX_WORKERS
}

/** Stable slot ids keep the chat and usage attached when a paused group changes model. */
export function setWorkerGroups(o: Orchestration, groups: WorkerGroup[]): boolean {
  if (o.format !== 2 || !validGroups(groups) || !['draft', 'paused'].includes(o.status)) return false
  const old = o.personas.filter(p => p.role === 'worker')
  const slots: Persona[] = []
  for (const g of groups) {
    const existing = old.filter(p => p.groupId === g.id)
    if (o.status !== 'draft' && existing.length !== g.count) return false
    for (let i = 0; i < g.count; i++) {
      const prior = existing[i]
      slots.push({
        id: prior?.id ?? recordId('slot'), role: 'worker', groupId: g.id,
        name: o.status === 'draft' ? 'Worker ' + (slots.length + 1) : prior!.name,
        focus: 'General worker', brief: 'Follow the current assignment and its file boundaries.',
        agent: g.agent, model: g.model, effort: g.effort ?? null,
      })
    }
  }
  if (o.status !== 'draft' && old.length !== slots.length) return false
  o.workerGroups = groups.map(({ id, count, agent, model, effort }) => ({ id, count, agent, model, effort: effort ?? null }))
  o.personas = [...o.personas.filter(p => p.role === 'lead'), ...slots, ...o.personas.filter(p => p.role === 'reviewer')]
  o.settings.parallel = Math.max(1, slots.length)
  return true
}

export function suggestedGroups(o: Orchestration): WorkerGroup[] {
  const groups: WorkerGroup[] = []
  for (const { id, agent, model, effort } of o.personas.filter(p => p.role === 'worker').slice(0, Math.min(MAX_WORKERS, o.settings.parallel))) {
    const found = groups.find(g => g.agent === agent && g.model === model && g.effort === effort)
    if (found) found.count++
    else groups.push({ id, count: 1, agent, model, effort })
  }
  return groups
}

export function convertDraft(o: Orchestration, groups: WorkerGroup[]): boolean {
  if (o.status !== 'draft' || o.startedAt || o.format || !validGroups(groups)) return false
  o.format = 2
  o.revision = 0
  Object.assign(o.settings, { holdBlockers: true, workspace: 'shared' })
  return setWorkerGroups(o, groups)
}

function workflow(id: string, name: string, sequence: string, readOnly = false): Workflow {
  return { version: 1, id, name, readOnly, stages: sequence.split(' ').map(type => ({ type })) }
}
export const WORKFLOWS = [
  workflow('build', 'Build a feature', 'plan implement integrate verify review deliver'),
  workflow('bug', 'Fix a bug', 'reproduce diagnose fix regression-test review'),
  workflow('research', 'Research', 'gather-sources compare-evidence synthesize', true),
  workflow('audit', 'Code audit', 'inspect group-findings prioritize report', true),
  workflow('ui', 'UI development', 'define-target implement capture visual-review refine'),
  workflow('refactor', 'Refactor', 'establish-baseline refactor compare-behaviour review'),
]
export const STAGES = [...new Set(WORKFLOWS.flatMap(w => w.stages.map(s => s.type)))]
const readStages = WORKFLOWS.filter(w => w.readOnly).flatMap(w => w.stages.map(s => s.type))
const plain = (s: unknown, n: number): s is string => typeof s === 'string' && !!s.trim() &&
  s.length <= n && !/(?:-----BEGIN .*PRIVATE KEY|(?:password|secret|token|api[_-]?key)\s*[:=]\s*\S|gh[pousr]_|sk-[\w-]{15,})/i.test(s)

/** Parse data only. Project files cannot supply hooks, shell commands, credentials or permission flags. */
export function validateWorkflow(input: unknown): Workflow | null {
  const w = input as Workflow
  if (!w || w.version !== 1 || !validRunId(w.id) || !plain(w.name, 80) || typeof w.readOnly !== 'boolean' ||
    Object.keys(w).some(k => !['version', 'id', 'name', 'readOnly', 'stages'].includes(k)) ||
    !Array.isArray(w.stages) || !w.stages.length || w.stages.length > 12) return null
  const stages = new Set<string>()
  for (const s of w.stages) {
    if (!s || !STAGES.includes(s.type) || stages.has(s.type) || w.readOnly !== readStages.includes(s.type) ||
      Object.keys(s).some(k => !['type', 'instructions', 'checks', 'signOff'].includes(k)) ||
      (s.instructions !== undefined && s.instructions !== '' && !plain(s.instructions, 1200)) ||
      (s.signOff !== undefined && typeof s.signOff !== 'boolean') ||
      (s.checks !== undefined && (!Array.isArray(s.checks) || s.checks.length > 4 || s.checks.some(c => !plain(c, 240))))) return null
    stages.add(s.type)
  }
  const sequence = [...stages]
  const before = (a: string, b: string) => !stages.has(b) || stages.has(a) && sequence.indexOf(a) < sequence.indexOf(b)
  if (!before('inspect', 'group-findings') || !before('group-findings', 'prioritize') || !before('prioritize', 'report') ||
    !before('gather-sources', 'compare-evidence') || !before('compare-evidence', 'synthesize') ||
    !before('reproduce', 'diagnose') || !before('diagnose', 'fix') || !before('fix', 'regression-test') ||
    !before('establish-baseline', 'refactor') || !before('refactor', 'compare-behaviour') ||
    !before('capture', 'visual-review') || !before('visual-review', 'refine')) return null
  if (w.readOnly) {
    if (!['synthesize', 'report'].includes(sequence.at(-1)!)) return null
  } else {
    const write = sequence.findLastIndex(t => ['implement', 'fix', 'refactor', 'integrate'].includes(t))
    const verify = sequence.findLastIndex(t => ['regression-test', 'verify', 'compare-behaviour', 'visual-review'].includes(t))
    if (write < 0 || verify < write || sequence.some((t, i) => ['review', 'deliver'].includes(t) && i < verify)) return null
  }
  return JSON.parse(JSON.stringify(w))
}

export function stagedWorkflow(o: Orchestration) {
  const w = o.workflow
  return w && !(w.id === 'build' && w.stages.every((s, i) => !s.instructions && !s.checks?.length && !s.signOff &&
    s.type === WORKFLOWS[0]!.stages[i]?.type) && w.stages.length === 6) ? w : undefined
}
