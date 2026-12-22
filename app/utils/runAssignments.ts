import type { AssignmentProvenance, Orchestration, Phase, PhaseTask, RunChanges } from '../types/orchestration.ts'
import { fingerprint } from './chatSaves.ts'
import { envOf, toShared } from './envShared.ts'
import { normalizeScope, safeScope, validDag, validScope } from './runTasks.ts'
import { validGroups, validRunId } from './runWorkflow.ts'

type Status = 'valid' | 'missing' | 'invalid' | 'stale'
export interface AssignmentValidity {
  status: Status
  valid: string[]
  missing: string[]
  invalid: string[]
  stale: string[]
}

export function validProvenance(a: AssignmentProvenance) {
  const signature = (s: unknown) => typeof s === 'string' && /^\d{1,10}:\d{1,10}:\d{1,10}$/.test(s)
  return !!a && a.version === 1 && Object.keys(a).length === 3 && signature(a.requirements) &&
    Array.isArray(a.scopes) && a.scopes.length <= 8 &&
    a.scopes.every(s => s && Object.keys(s).length === 2 && validRunId(s.id) && signature(s.signature)) &&
    new Set(a.scopes.map(s => s.id)).size === a.scopes.length
}

// The index is disposable. Always compare every raw path before reuse, including
// on reactive arrays, since an integration can update a file list in place.
interface PathIndex {
  files: string[]
  expected?: string[]
  exact: Set<string>
  parents: Set<string>
}
const indexes = new WeakMap<string[], PathIndex>()

function covers(roots: Set<string>, path: string) {
  while (true) {
    if (roots.has(path)) return true
    const slash = path.lastIndexOf('/')
    if (slash < 0) return false
    path = path.slice(0, slash)
  }
}

// null means a change whose footprint is unknown. A producer's declared
// outputs are expected by siblings, but never discount malformed paths.
function indexChanges(change?: RunChanges, expected?: string[]): PathIndex | null {
  if (!change?.base || !change.current || !Array.isArray(change.files)) return null
  const files = change.files
  const count = files.length
  if (count >= 500 || !count && change.base !== change.current) return null
  if (expected !== undefined && (!Array.isArray(expected) || expected.length > 20 || !expected.every(safeScope))) return null
  const cached = indexes.get(files)
  if (cached && cached.files.length === count && cached.expected?.length === expected?.length &&
    !cached.expected?.some((path, i) => path !== expected![i]) && cached.files.every((path, i) => path === files[i])) return cached

  const roots = expected && new Set(expected.map(normalizeScope))
  const index: PathIndex = { files: [], expected: expected?.slice(), exact: new Set(), parents: new Set() }
  for (let i = 0; i < count; i++) {
    const file = files[i]
    if (!safeScope(file)) return null
    index.files.push(file)
    const path = normalizeScope(file)
    if (roots && covers(roots, path)) continue
    index.exact.add(path)
    for (let slash = path.indexOf('/'); slash >= 0; slash = path.indexOf('/', slash + 1)) {
      index.parents.add(path.slice(0, slash))
    }
  }
  indexes.set(files, index)
  return index
}

function affects(index: PathIndex | null, paths: string[] | undefined) {
  if (!index) return true
  if (!paths) return !!index.exact.size
  return paths.some(path => index.parents.has(path) || covers(index.exact, path))
}

/** Capture only after criteria remapping and workflow expansion, before dispatch.
 * The scheduler checks approval separately. No issue text or patches are copied. */
export function assignmentProvenance(o: Orchestration, p: Phase): AssignmentProvenance {
  return capture(o, p)
}

function capture(o: Orchestration, p: Phase, invalid?: ReadonlyMap<string, Status>): AssignmentProvenance {
  const env = envOf(o.projectPath)
  const hash = (value: unknown) => {
    const json = JSON.stringify(value)
    return fingerprint(env ? toShared(json, env) : json)
  }
  const tasks = p.tasks?.filter(t => !t.fix) ?? []
  const stage = o.workflow?.stages.find(s => s.type === p.stage)
  const criteria = p.criteria ?? []
  const covered = new Set(tasks.flatMap(t => Array.isArray(t.criteria) ? t.criteria : []))
  // Retain the reserved null, false and trailing [] in version 1 fingerprints.
  const requirements = hash([o.id, o.goal, o.goalAttachments ?? [], !!o.settings.requireTests, o.workflow?.id,
    o.workflow?.readOnly, p.stage, stage?.instructions, stage?.checks, !!p.signOff, !!p.independent,
    p.id, p.title, p.goal, p.issueTitle, p.notes || '', null, false,
    o.messages?.filter(m => !m.sender && !m.recipient && (m.goal || (m.batch ? tasks.length > 0 : m.answered === undefined))).map(m => [m.id, m.text, m.attachments]) ?? [],
    p.checks?.filter(check => !criteria.some(c => c.description === check && covered.has(c.id))) ?? [],
    criteria.filter(c => !covered.has(c.id)).map(c => [c.id, c.description, c.method, c.required])])
  const index = o.phases.findIndex(x => x.id === p.id)
  const previous = o.workflow?.readOnly ? [] : o.phases.slice(0, Math.max(0, index)).filter(x => !x.skipped)
  const candidates = tasks.filter(t => !invalid?.has(t.id))
  const history: { index: PathIndex | null; stamp: unknown[] }[] = []
  if (!candidates.length) return { version: 1, requirements, scopes: [] }
  for (const x of previous) {
    // An approved plan can cover a sequence without workspace snapshots.
    // A failed read or any recorded workspace input must still invalidate it.
    if (o.settings.planFirst && x.status === 'done' && !x.changes && !x.incompleteDiff && !x.delivery &&
      !x.tasks?.some(t => t.changes || t.workspace || t.resolvedTree)) continue
    for (const a of x.tasks ?? []) {
      if (a.integration !== 'integrated') continue
      history.push({ index: a.resolvedTree ? null : indexChanges(a.changes),
        stamp: [x.id, a.id, a.changes?.base, a.changes?.current, a.resolvedTree] })
    }
    if (x.status === 'done') history.push({ index: x.incompleteDiff ? null : indexChanges(x.changes),
      stamp: [x.id, x.revision, x.changes?.base, x.changes?.current, x.delivery?.head] })
  }
  const integrations = tasks.filter(a => a.integration === 'integrated' && (a.resolvedTree || a.changes || a.workspace))
    .map(a => ({ id: a.id, index: a.resolvedTree ? null : indexChanges(a.changes, a.writes),
      stamp: [a.id, a.changes?.current, a.resolvedTree] }))
  const scopes = candidates.map(t => {
    const groups = o.workerGroups?.filter(g => !t.groupId || t.groupId === g.id) ?? []
    const relevant = criteria.filter(c => !t.criteria?.length || t.criteria.includes(c.id))
    const paths = t.writes?.length ? [...t.writes, ...(t.reads ?? [])].map(normalizeScope) : undefined
    const changes = history.filter(x => affects(x.index, paths)).map(x => x.stamp)
    const unexpected = integrations.filter(a => a.id !== t.id && affects(a.index, paths)).map(a => a.stamp)
    return { id: t.id, signature: hash([t.title, t.brief, t.key, t.dependsOn ?? [], t.reads ?? [], t.writes ?? [],
      t.resources ?? [], t.groupId, t.criteria ?? [], groups.map(g => [g.id, g.agent, g.model, g.effort, g.count]),
      relevant.map(c => [c.id, c.description, c.method, c.required, !!p.checks?.includes(c.description)]), changes, unexpected, []]) }
  })
  return { version: 1, requirements, scopes }
}

/** Classify a proposed split without changing the saved run. Missing provenance
 * does not authorize discarding legacy work or redispatching started tasks. */
export function assignmentValidity(o: Orchestration, p: Phase): AssignmentValidity {
  const result: AssignmentValidity = { status: 'missing', valid: [], missing: [], invalid: [], stale: [] }
  if (p.tasks === undefined) return result
  const invalid = { ...result, status: 'invalid' as const }
  if (!Array.isArray(p.tasks) || p.tasks.some(t => !t || typeof t !== 'object')) return invalid
  const tasks = p.tasks.filter(t => !t.fix)
  const groups = o.workerGroups ?? []
  const criteria = p.criteria?.map(c => c.id) ?? []
  const saved = p.assignment
  if (tasks.length > 8 || !validGroups(groups) || !criteria.every(validRunId) || new Set(criteria).size !== criteria.length ||
    saved !== undefined && !validProvenance(saved) || !validDag(tasks)) {
    invalid.invalid = tasks.map(t => t.id).filter(validRunId)
    return invalid
  }
  const states = new Map<string, Status>()
  for (const t of tasks) {
    if (!validScope(t, criteria, groups.map(g => g.id)) ||
      typeof t.title !== 'string' || !t.title.trim() || t.title.length > 120 ||
      typeof t.brief !== 'string' || !t.brief.trim() || t.brief.length > 3000) states.set(t.id, 'invalid')
  }
  // Keep the criterion coverage of an invalid scope so unrelated siblings can still be reused.
  const current = capture(o, p, states)
  const stale = saved && (current.requirements !== saved.requirements || p.issueStale || p.skipped ||
    p.stage && !o.workflow?.stages.some(s => s.type === p.stage))
  for (const scope of current.scopes) {
    const old = saved?.scopes.find(x => x.id === scope.id)
    states.set(scope.id, !old ? 'missing' : stale || old.signature !== scope.signature ? 'stale' : 'valid')
  }
  for (const scope of saved?.scopes ?? []) if (!states.has(scope.id)) result.missing.push(scope.id)
  function classify(t: PhaseTask): Status {
    const status = states.get(t.id)!
    if (status === 'valid' && t.dependsOn?.some(id => classify(tasks.find(x => x.id === id)!) !== 'valid')) {
      states.set(t.id, 'stale')
      return 'stale'
    }
    return status
  }
  for (const t of tasks) result[classify(t)].push(t.id)
  result.status = result.invalid.length ? 'invalid' : !saved || result.missing.length ? 'missing' :
    stale || result.stale.length ? 'stale' : 'valid'
  return result
}
