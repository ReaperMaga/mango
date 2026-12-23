import type { Orchestration, Phase, PhaseTask, Persona } from '../types/orchestration.ts'
import { recordId, validRunId } from './runWorkflow.ts'
import { readOnlyRun } from './runCapabilities.ts'

/** Treat paths conservatively across the supported filesystems. No glob or directory traversal syntax. */
export function safeScope(path: unknown): path is string {
  return typeof path === 'string' && path.length > 0 && path.length <= 300 && path === path.trim() &&
    !/[\x00-\x1f:*?"<>|]/.test(path) && path.split(/[\\/]/).every(part =>
      !!part && !/[. ]$/.test(part) && !/^(\.git|con|aux|nul|prn|com\d|lpt\d)(\.|$)/i.test(part))
}
export const normalizeScope = (x: string) => x.replaceAll('\\', '/').normalize().toLowerCase()
export function overlap(a: string, b: string) {
  const x = normalizeScope(a), y = normalizeScope(b)
  return x === y || x.startsWith(y + '/') || y.startsWith(x + '/')
}
export function conflicts(a: PhaseTask, b: PhaseTask) {
  if (!a.writes?.length || !b.writes?.length) return true
  const affects = (a: PhaseTask, b: PhaseTask) =>
    a.writes!.some(x => [...b.writes!, ...(b.reads ?? [])].some(y => overlap(x, y)))
  return affects(a, b) || affects(b, a)
}
export function validScope(t: PhaseTask, criteria: string[], groups?: string[]) {
  for (const list of [t.reads, t.writes, t.resources, t.criteria]) {
    if (list !== undefined && (!Array.isArray(list) || list.length > 20 || new Set(list).size !== list.length)) return false
  }
  return (t.groupId === undefined || validRunId(t.groupId) && (!groups || groups.includes(t.groupId))) &&
    [...(t.reads ?? []), ...(t.writes ?? [])].every(safeScope) &&
    !t.resources?.some(r => typeof r !== 'string' || !/^[\w.:-]{1,100}$/.test(r)) &&
    !t.criteria?.some(c => !validRunId(c) || !criteria.includes(c))
}

export function validGraph(tasks: PhaseTask[], criteria: string[] = [], groups?: string[]) {
  return validDag(tasks) && tasks.every(t => validScope(t, criteria, groups))
}

/** Separate structural corruption from an invalid individual assignment. */
export function validDag(tasks: PhaseTask[]) {
  if (!Array.isArray(tasks) || tasks.length > 48 || tasks.some(t => !t || typeof t !== 'object')) return false
  const ids = new Map(tasks.map(t => [t.id, t]))
  const keys = tasks.flatMap(t => t.key ? [t.key] : [])
  if (ids.size !== tasks.length || new Set(keys).size !== keys.length) return false
  const done = new Set<string>(), active = new Set<string>()
  function visit(t: PhaseTask): boolean {
    if (done.has(t.id)) return true
    if (active.has(t.id) || !validRunId(t.id) || (t.key !== undefined && !validRunId(t.key))) return false
    active.add(t.id)
    if (t.dependsOn !== undefined && (!Array.isArray(t.dependsOn) || t.dependsOn.length > 20 ||
      new Set(t.dependsOn).size !== t.dependsOn.length)) return false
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
    if (x.title.trim().length > 120 || x.brief.trim().length > 3000) return null
    const key = x.key === undefined ? 'task-' + (tasks.length + 1) : x.key
    if (!validRunId(key) || (x.dependsOn !== undefined && (!Array.isArray(x.dependsOn) || x.dependsOn.length > 20))) return null
    if (x.criteria !== undefined && (!Array.isArray(x.criteria) || x.criteria.length > 20)) return null
    const criteria = x.criteria?.map((value: unknown) => {
      if (p?.criteria?.some(c => c.id === value)) return value
      const matches = p?.criteria?.filter(c => c.description === value)
      return matches?.length === 1 ? matches[0]!.id : ''
    })
    tasks.push({
      key, id: recordId('k'), title: x.title.trim().replace(/\s*\n\s*/g, ' '), brief: x.brief.trim().replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n'),
      status: 'pending', persona: '', dependsOn: x.dependsOn ?? [], reads: x.reads, writes: x.writes,
      groupId: x.groupId, criteria, resources: x.resources,
    })
  }
  for (const t of tasks) t.dependsOn = t.dependsOn!.map(key => tasks.find(x => x.key === key)?.id ?? '')
  return validGraph(tasks, p?.criteria?.map(c => c.id), o.workerGroups?.map(g => g.id) ?? []) ? tasks : null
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

/** At most eight tasks in an assignment. A broad writer at the front of the queue
 * must not monopolize the folder when multiple narrower tasks could run together.
 * Prefer the first (critical path) combination on ties. */
function sharedBatch(queue: PhaseTask[], active: PhaseTask[], capacity: number, readOnly = false) {
  if (capacity < 2 || queue.length > 8 || queue.length < 3) return queue
  const competes = (a: PhaseTask, b: PhaseTask) =>
    !readOnly && conflicts(a, b) || !!a.resources?.some(r => b.resources?.includes(r))
  const candidates = queue.filter(t => !active.some(a => competes(a, t)))
  const blockedBy = candidates.map((t, i) => new Set(candidates.slice(0, i).filter(x => competes(t, x))))
  let best: PhaseTask[] = []
  function choose(i: number, picked: PhaseTask[]) {
    if (picked.length > best.length) best = picked
    if (best.length === capacity || picked.length + candidates.length - i <= best.length) return
    if (!picked.some(t => blockedBy[i]!.has(t))) choose(i + 1, [...picked, candidates[i]!])
    choose(i + 1, picked)
  }
  choose(0, [])
  return [...best, ...queue.filter(t => !best.includes(t))]
}

/** No mutation during view rendering or nextJob. Reserve the entire batch atomically at beginJob. */
export function placements(o: Orchestration, p: Phase, tasks: PhaseTask[]) {
  const all = o.phases.flatMap(phase => phase.tasks ?? [])
  /** Hybrid: a task at work in the project folder itself, from before this batch. */
  const busy = o.settings.workspace === 'hybrid' ? all.find(t => t.status === 'working' && !t.isolated) : undefined
  const active = all.filter(t => t.status === 'working' || pendingQuestion(o, t) ||
    t.status === 'done' && t.isolated && t.integration !== 'integrated')
  const slots = o.personas.filter(x => x.role === 'worker')
  if (!slots.length) slots.push(...o.personas.filter(x => x.role === 'lead'))
  const reservations = new Map<string, Reservation>()
  const reasons = new Map<string, string>()
  const waits = new Map<string, 'waitDecision' | 'waitDependency' | 'waitResource' | 'waitFiles'>()
  /** The task holding the files or the resource a waiting task needs (its id), for the interface. */
  const holders = new Map<string, string>()
  // Enforced read-only turns cannot write: their tasks reserve no files (shared resources still count).
  const readOnly = readOnlyRun(o)
  // Unblock the most remaining work first: each task weighs its measured duration where an earlier attempt
  // recorded one, else the typical measured duration in the phase, else one step (the chain's depth).
  // Then prefer known scopes over an exclusive unknown writer; stable ties keep the lead's order.
  // Bound recursion even for an invalid draft graph.
  const measured = (t: PhaseTask) => t.startedAt !== undefined && t.endedAt !== undefined && t.endedAt > t.startedAt ? t.endedAt - t.startedAt : undefined
  const known = (p.tasks ?? []).flatMap(t => measured(t) ?? []).sort((a, b) => a - b)
  const typical = known.length ? known[Math.floor(known.length / 2)]! : 1
  const remaining = new Map<string, number>()
  function weight(t: PhaseTask): number {
    if (remaining.has(t.id)) return remaining.get(t.id)!
    remaining.set(t.id, 0)
    const after = Math.max(0, ...tasks.filter(x => x.status === 'pending' && x.dependsOn?.includes(t.id)).map(x => (measured(x) ?? typical) + weight(x)))
    remaining.set(t.id, after)
    return after
  }
  const load = new Map(slots.map(s => [s.id, all.filter(t => t.persona === s.id && t.endedAt !== undefined).length]))
  const queue = tasks.filter(t => t.status === 'pending').sort((a, b) =>
    weight(b) - weight(a) || Number(!!b.writes?.length) - Number(!!a.writes?.length))
  const shared = o.settings.workspace === 'shared' && queue.every(t => !t.handoff && !t.isolated)
  const ready = shared ? queue.filter(t => !blocked(o, p, t)) : []
  const capacity = slots.filter(s => !active.some(t => t.persona === s.id && t.status === 'working')).length
  const ordered = shared ? [...sharedBatch(ready, active, capacity, readOnly), ...queue.filter(t => !ready.includes(t))] : queue
  for (const t of ordered) {
    const reason = blocked(o, p, t)
    if (reason) {
      waits.set(t.id, pendingQuestion(o, t) ? 'waitDecision' : 'waitDependency')
      reasons.set(t.id, reason)
      continue
    }
    const resource = active.find(x => x.resources?.some(r => t.resources?.includes(r)))
    if (resource) {
      waits.set(t.id, 'waitResource')
      reasons.set(t.id, 'Resource in use by ' + resource.title)
      holders.set(t.id, resource.id)
      continue
    }
    const overlap = readOnly ? undefined : active.find(x => !x.isolated && conflicts(t, x))
    // A worktree keeps the folder's content as it was when it opened, so it never opens on the half-finished edits of a
    // turn at work there. Beside such a turn, hybrid shares the folder where the scopes allow it and waits where not.
    const isolated = t.isolated ?? (o.settings.workspace === 'isolated' ||
      o.settings.workspace === 'hybrid' && (!t.writes?.length || !busy && (!!overlap ||
        tasks.some(x => x !== t && x.status === 'pending' && conflicts(t, x)))))
    const holder = isolated ? busy : overlap
    if (holder) {
      waits.set(t.id, 'waitFiles')
      reasons.set(t.id, 'File scope reserved by ' + holder.title)
      holders.set(t.id, holder.id)
      continue
    }
    const eligible = t.handoff ? o.personas.filter(s => s.role === 'lead') : slots
    const free = eligible.filter(s => !active.some(x => x.persona === s.id && (x.status === 'working' || x.isolated && x.status === 'pending')))
    const score = (s: Persona) => (t.persona === s.id ? 4 : 0) + (s.groupId && t.groupId === s.groupId ? 2 : 0) +
      (p.tasks?.some(x => t.dependsOn?.includes(x.id) && x.persona === s.id) ? 1 : 0)
    const slot = free.sort((a, b) => score(b) - score(a) || (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0))[0]
    if (!slot) { reasons.set(t.id, 'Waiting for a free worker'); continue }
    const reservation = { persona: slot.id, isolated }
    reservations.set(t.id, reservation)
    active.push({ ...t, ...reservation, status: 'working' })
  }
  return { reservations, reasons, waits, holders }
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
