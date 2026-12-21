import type { AssignmentProvenance, Orchestration, Phase, PhaseTask, RunChanges } from '../types/orchestration.ts'
import { fingerprint } from './chatSaves.ts'
import { envOf, toShared } from './envShared.ts'
import { overlap, scopeContains, safeScope, validDag, validScope } from './runTasks.ts'
import { validGroups, validRunId } from './runWorkflow.ts'

/** Additional observed inputs. A failed read is distinct from an empty diff. */
export interface AssignmentInputs {
  issueRevision?: string | null
  integrated?: RunChanges[] | null
}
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

function affects(t: PhaseTask, change: RunChanges) {
  // The workspace API caps file lists at 500. A truncated list cannot prove disjointness.
  if (!change.base || !change.current || change.files.length >= 500 || !change.files.every(safeScope)) return true
  if (!change.files.length) return change.base !== change.current
  if (!t.writes?.length) return true
  const paths = [...t.writes, ...(t.reads ?? [])]
  return change.files.some(file => paths.some(path => overlap(path, file)))
}

/** A known change outside the agreed scope or a conflict resolution can
 * invalidate siblings. An expected dependency output should release them. */
function unexpectedInput(t: PhaseTask, producer: PhaseTask) {
  if (producer.id === t.id || producer.integration !== 'integrated') return false
  if (producer.resolvedTree) return true
  const change = producer.changes
  if (!change) return !!producer.workspace
  if (change.files.length >= 500 || !change.files.length && change.base !== change.current) return true
  const scope = [...(t.writes ?? []), ...(t.reads ?? [])]
  return change.files.some(path => !safeScope(path) || !producer.writes?.some(w => scopeContains(w, path)) &&
    (!t.writes?.length || scope.some(input => overlap(input, path))))
}

/** Capture only after criteria remapping and workflow expansion, before dispatch.
 * The scheduler checks approval separately. No issue text or patches are copied. */
export function assignmentProvenance(o: Orchestration, p: Phase, inputs: AssignmentInputs = {}): AssignmentProvenance {
  return capture(o, p, inputs)
}

function capture(o: Orchestration, p: Phase, inputs: AssignmentInputs, invalid?: ReadonlyMap<string, Status>): AssignmentProvenance {
  const env = envOf(o.projectPath)
  const hash = (value: unknown) => {
    const json = JSON.stringify(value)
    return fingerprint(env ? toShared(json, env) : json)
  }
  const tasks = p.tasks?.filter(t => !t.fix) ?? []
  const stage = o.workflow?.stages.find(s => s.type === p.stage)
  const criteria = p.criteria ?? []
  const covered = new Set(tasks.flatMap(t => Array.isArray(t.criteria) ? t.criteria : []))
  const requirements = hash([o.id, o.goal, o.goalAttachments ?? [], !!o.settings.requireTests, o.workflow?.id,
    o.workflow?.readOnly, p.stage, stage?.instructions, stage?.checks, !!p.signOff, !!p.independent,
    p.id, p.title, p.goal, p.issueTitle, p.notes || '', inputs.issueRevision, inputs.integrated === null,
    o.messages?.filter(m => !m.sender && !m.recipient && (m.goal || (m.batch ? tasks.length > 0 : m.answered === undefined))).map(m => [m.id, m.text, m.attachments]) ?? [],
    p.checks?.filter(check => !criteria.some(c => c.description === check && covered.has(c.id))) ?? [],
    criteria.filter(c => !covered.has(c.id)).map(c => [c.id, c.description, c.method, c.required])])
  const index = o.phases.findIndex(x => x.id === p.id)
  const previous = o.workflow?.readOnly ? [] : o.phases.slice(0, Math.max(0, index)).filter(x => !x.skipped)
  const scopes = tasks.filter(t => !invalid?.has(t.id)).map(t => {
    const groups = o.workerGroups?.filter(g => !t.groupId || t.groupId === g.id) ?? []
    const relevant = criteria.filter(c => !t.criteria?.length || t.criteria.includes(c.id))
    const changes = previous.flatMap(x => {
      const integrations = (x.tasks ?? []).filter(a => a.integration === 'integrated' &&
        (!a.changes || a.resolvedTree || affects(t, a.changes)))
        .map(a => [x.id, a.id, a.changes?.base, a.changes?.current, a.resolvedTree])
      if (x.status !== 'done' || !x.incompleteDiff && x.changes && !affects(t, x.changes)) return integrations
      return [...integrations, [x.id, x.revision, x.changes?.base, x.changes?.current, x.delivery?.head]]
    })
    const unexpected = tasks.filter(a => unexpectedInput(t, a)).map(a => [a.id, a.changes?.current, a.resolvedTree])
    const extra = inputs.integrated?.filter(c => affects(t, c)).map(c => [c.base, c.current]) ?? []
    return { id: t.id, signature: hash([t.title, t.brief, t.key, t.dependsOn ?? [], t.reads ?? [], t.writes ?? [],
      t.resources ?? [], t.groupId, t.criteria ?? [], groups.map(g => [g.id, g.agent, g.model, g.effort, g.count]),
      relevant.map(c => [c.id, c.description, c.method, c.required, !!p.checks?.includes(c.description)]), changes, unexpected, extra]) }
  })
  return { version: 1, requirements, scopes }
}

/** Classify a proposed split without changing the saved run. Missing provenance
 * does not authorize discarding legacy work or redispatching started tasks. */
export function assignmentValidity(o: Orchestration, p: Phase, inputs: AssignmentInputs = {}): AssignmentValidity {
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
  const current = capture(o, p, inputs, states)
  const stale = saved && (current.requirements !== saved.requirements || p.issueStale || p.skipped ||
    inputs.issueRevision === null || inputs.integrated === null || p.stage && !o.workflow?.stages.some(s => s.type === p.stage))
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
