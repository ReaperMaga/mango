import type { Orchestration, Phase, PhaseTask, Persona } from '../types/orchestration.ts'
import { recordId, validRunId } from './runWorkflow.ts'

/** Treat paths conservatively across the supported filesystems. No glob or directory traversal syntax. */
export function safeScope(path: unknown): path is string {
  return typeof path === 'string' && path.length > 0 && path.length <= 300 && path === path.trim() &&
    !/[\x00-\x1f:*?"<>|]/.test(path) && path.split(/[\\/]/).every(part =>
      !!part && !/[. ]$/.test(part) && !/^(\.git|con|aux|nul|prn|com\d|lpt\d)(\.|$)/i.test(part))
}
function overlap(a: string, b: string) {
  const norm = (x: string) => x.replaceAll('\\', '/').normalize().toLowerCase()
  const x = norm(a), y = norm(b)
  return x === y || x.startsWith(y + '/') || y.startsWith(x + '/')
}
function conflicts(a: PhaseTask, b: PhaseTask) {
  if (!a.writes?.length || !b.writes?.length) return true
  const affects = (a: PhaseTask, b: PhaseTask) =>
    a.writes!.some(x => [...b.writes!, ...(b.reads ?? [])].some(y => overlap(x, y)))
  return affects(a, b) || affects(b, a)
}
export function validGraph(tasks: PhaseTask[], criteria: string[] = []) {
  if (!Array.isArray(tasks) || tasks.some(t => !t || typeof t !== 'object')) return false
  const ids = new Map(tasks.map(t => [t.id, t]))
  const keys = tasks.flatMap(t => t.key ? [t.key] : [])
  if (tasks.length > 48 || ids.size !== tasks.length || new Set(keys).size !== keys.length) return false
  const done = new Set<string>(), active = new Set<string>()
  function visit(t: PhaseTask): boolean {
    if (done.has(t.id)) return true
    if (active.has(t.id) || !validRunId(t.id) || (t.key !== undefined && !validRunId(t.key))) return false
    active.add(t.id)
    for (const list of [t.reads, t.writes, t.resources, t.criteria, t.dependsOn]) {
      if (list !== undefined && (!Array.isArray(list) || list.length > 20 || new Set(list).size !== list.length)) return false
    }
    if (![...(t.reads ?? []), ...(t.writes ?? [])].every(safeScope) ||
      t.resources?.some(r => typeof r !== 'string' || !/^[\w.:-]{1,100}$/.test(r)) ||
      t.criteria?.some(c => !criteria.includes(c))) return false
    for (const id of t.dependsOn ?? []) {
      const parent = ids.get(id)
      if (!parent || !visit(parent)) return false
    }
    active.delete(t.id)
    done.add(t.id)
    return true
  }
  return tasks.every(visit)
}

export function parseGraph(input: unknown, o: Orchestration, p?: Phase): PhaseTask[] | null {
  if (!Array.isArray(input) || input.length > 8) return null
  const tasks: PhaseTask[] = []
  for (const x of input) {
    if (!x || typeof x.title !== 'string' || !x.title.trim() || typeof x.brief !== 'string' || !x.brief.trim() ||
      (x.groupId !== undefined && !o.workerGroups?.some(g => g.id === x.groupId))) return null
    const key = x.key ?? 'task-' + (tasks.length + 1)
    if (!validRunId(key) || (x.dependsOn !== undefined && !Array.isArray(x.dependsOn))) return null
    tasks.push({
      key, id: recordId('k'), title: x.title.trim().slice(0, 120), brief: x.brief.trim().slice(0, 3000),
      status: 'pending', persona: '', dependsOn: x.dependsOn ?? [], reads: x.reads, writes: x.writes,
      groupId: x.groupId, criteria: x.criteria, resources: x.resources,
    })
  }
  for (const t of tasks) t.dependsOn = t.dependsOn!.map(key => tasks.find(x => x.key === key)?.id ?? '')
  return validGraph(tasks, p?.criteria?.map(c => c.id)) ? tasks : null
}

type Reservation = { persona: string; isolated: boolean }
function pendingQuestion(o: Orchestration, t: PhaseTask) {
  return o.decisions?.find(d => d.task === t.id && d.status === 'pending')
}
function blocked(o: Orchestration, p: Phase, t: PhaseTask) {
  const decision = pendingQuestion(o, t)
  if (decision) return decision.question
  for (const id of t.dependsOn ?? []) {
    const parent = p.tasks?.find(x => x.id === id)
    if (!parent) return 'Missing prerequisite ' + id
    if (parent.status === 'failed') return 'Failed prerequisite: ' + parent.title
    if (parent.status !== 'done' || parent.isolated && parent.integration !== 'integrated') return 'Waiting for ' + parent.title
  }
}

/** No mutation during view rendering or nextJob. Reserve the entire batch atomically at beginJob. */
export function placements(o: Orchestration, p: Phase, tasks: PhaseTask[]) {
  const active = (p.tasks ?? []).filter(t => t.status === 'working' || pendingQuestion(o, t) ||
    t.status === 'done' && t.isolated && t.integration !== 'integrated')
  const slots = o.personas.filter(x => x.role === 'worker')
  if (!slots.length) slots.push(...o.personas.filter(x => x.role === 'lead'))
  const reservations = new Map<string, Reservation>()
  const reasons = new Map<string, string>()
  for (const t of tasks) {
    if (t.status !== 'pending') continue
    const reason = blocked(o, p, t)
    if (reason) { reasons.set(t.id, reason); continue }
    const resource = active.find(x => x.resources?.some(r => t.resources?.includes(r)))
    if (resource) { reasons.set(t.id, 'Resource in use by ' + resource.title); continue }
    const overlap = active.find(x => !x.isolated && conflicts(t, x))
    const isolated = t.isolated ?? (o.settings.workspace === 'isolated' ||
      o.settings.workspace === 'hybrid' && (!t.writes?.length || !!overlap ||
        tasks.some(x => x !== t && x.status === 'pending' && conflicts(t, x))))
    if (overlap && !isolated) { reasons.set(t.id, 'File scope reserved by ' + overlap.title); continue }
    const eligible = t.handoff ? o.personas.filter(s => s.role === 'lead') : slots
    const free = eligible.filter(s => !active.some(x => x.persona === s.id && (x.status === 'working' || x.isolated)))
    const score = (s: Persona) => (t.persona === s.id ? 4 : 0) + (s.groupId && t.groupId === s.groupId ? 2 : 0) +
      (p.tasks?.some(x => t.dependsOn?.includes(x.id) && x.persona === s.id) ? 1 : 0)
    const slot = free.sort((a, b) => score(b) - score(a))[0]
    if (!slot) { reasons.set(t.id, 'Waiting for a free worker'); continue }
    const reservation = { persona: slot.id, isolated }
    reservations.set(t.id, reservation)
    active.push({ ...t, ...reservation, status: 'working' })
  }
  return { reservations, reasons }
}

/** Isolated work counts toward progress after integration, including manual resolutions. */
export function taskComplete(t: PhaseTask) {
  return t.status === 'done' && t.integration !== 'conflict' && (!t.isolated || t.integration === 'integrated')
}

export function taskState(o: Orchestration, p: Phase, t: PhaseTask): { status: string; reason?: string } {
  if (t.integration === 'conflict') return { status: 'blocked', reason: 'Integration conflict' }
  if (t.status === 'done' && !taskComplete(t)) return { status: 'awaiting-integration' }
  if (t.status !== 'pending') return { status: t.status }
  const reason = placements(o, p, p.tasks ?? []).reasons.get(t.id)
  return reason ? { status: pendingQuestion(o, t) || reason.startsWith('Failed') ? 'blocked' : 'waiting', reason } : { status: 'ready' }
}
