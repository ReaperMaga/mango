import type { Orchestration, OrchestrationDefaults, OrchestrationSettings, Persona, PersonaRole, WorkerGroup, Workflow } from '../types/orchestration.ts'
import type { RunSource } from '../types/orchestrationSource.ts'
import { MAX_TEAM, clampParallel, clampRounds, clampStrictness, newPersona, settle, type PersonaDefaults, type PersonaTemplate } from './orchestration.ts'
import { normalizeSource } from './orchestrationSource.ts'
import { MAX_CI_WAIT_MS } from './runRecord.ts'
import { validateWorkflow } from './runWorkflow.ts'

/**
 * Editing a run's record before it starts, and what may change while it rests: its goal, its settings and its team. The
 * desktop's store and the phone's setup both edit through here, so a run set up on either is the same. Each function
 * changes the record it is given and says whether it could; who may write the run, and saving it, is the caller's.
 * Plain TypeScript: tests run in Node.
 */

/** What `patchRun` takes. */
export type OrchestrationPatch = Partial<Pick<Orchestration, 'title' | 'goal' | 'goalAttachments'>> & {
  settings?: Partial<OrchestrationSettings>; source?: RunSource | null; workflow?: Workflow | null
}

/** What a persona edit takes. `role` only while a draft; `strictness` counts for reviewers only. */
export type PersonaPatch = Partial<Pick<Persona, 'name' | 'role' | 'focus' | 'brief' | 'agent' | 'model' | 'effort' | 'strictness'>>

/** Its settings and personas may change: nothing is running and it has not ended well. */
export const editable = (o: Pick<Orchestration, 'status'>) => o.status === 'draft' || o.status === 'paused' || o.status === 'failed'

/** Title, goal and settings, as far as the run's status allows. False when nothing could change. */
export function patchRun(o: Orchestration, patch: OrchestrationPatch, now = Date.now()): boolean {
  let changed = false
  if (o.status === 'draft' && 'source' in patch) {
    o.source = normalizeSource(patch.source)
    delete o.chatContext
    changed = true
  }
  if (o.status === 'draft' && 'workflow' in patch) {
    const workflow = validateWorkflow(patch.workflow)
    if (patch.workflow && !workflow) return false
    o.workflow = workflow ?? undefined
    if (o.workflow?.readOnly) {
      o.settings.commit = false
      o.settings.workspace = 'shared'
      delete o.tracker
    }
    changed = true
  }
  if (patch.title !== undefined) { o.title = patch.title.slice(0, 200); changed = true }
  if (patch.goal !== undefined && o.status === 'draft') { delete o.policy; o.goal = patch.goal; changed = true }
  if (patch.goalAttachments && o.status === 'draft') { o.goalAttachments = patch.goalAttachments; changed = true }
  if (patch.settings && editable(o)) {
    const s = patch.settings
    if (s.mode !== undefined) o.settings.mode = s.mode
    if (s.reviewRounds !== undefined) o.settings.reviewRounds = clampRounds(s.reviewRounds)
    if (s.continueBlockedReviews !== undefined) o.settings.continueBlockedReviews = s.continueBlockedReviews
    if (o.format === 2) {
      if (o.status === 'draft') {
        if (s.workspace && !o.workflow?.readOnly) o.settings.workspace = s.workspace
        if (s.planFirst !== undefined) o.settings.planFirst = s.planFirst
      }
      if (s.signOff !== undefined) o.settings.signOff = s.signOff
      if (s.unattended !== undefined) o.settings.unattended = s.unattended || undefined
      if (s.recheckApprovers !== undefined) o.settings.recheckApprovers = s.recheckApprovers
      if (Number.isSafeInteger(s.ciWaitMs) && s.ciWaitMs! >= 0 && s.ciWaitMs! <= MAX_CI_WAIT_MS) o.settings.ciWaitMs = s.ciWaitMs || undefined
      if (s.requireTests !== undefined) o.settings.requireTests = s.requireTests
      if (s.holdBlockers !== undefined) o.settings.holdBlockers = s.holdBlockers
      if (s.earlyReview !== undefined) o.settings.earlyReview = s.earlyReview
      if (s.extraTurns !== undefined) o.settings.extraTurns = s.extraTurns
    } else if (s.parallel !== undefined) o.settings.parallel = clampParallel(s.parallel)
    if (s.commit !== undefined) o.settings.commit = !o.workflow?.readOnly && s.commit
    if (!o.settings.commit && o.tracker) {
      delete o.tracker.push
      delete o.tracker.pushPending
    }
    if (s.freshPhases !== undefined) o.settings.freshPhases = s.freshPhases
    // Driven here or in the environment: a remote project's choice, while a draft or paused.
    if (s.where !== undefined) o.settings.where = s.where === 'environment' && o.projectPath.startsWith('env://') ? 'environment' : 'here'
    if (o.status !== 'draft') settle(o)
    changed = true
  }
  if (changed) o.updatedAt = now
  return changed
}

/** Pushing after each phase, for a run that plans on GitHub and commits. */
export function setRunPush(o: Orchestration, on: boolean, now = Date.now()): boolean {
  if (!o.tracker || !editable(o) || !o.settings.commit) return false
  if (on) o.tracker.push = true
  else {
    delete o.tracker.push
    delete o.tracker.pushPending
  }
  o.updatedAt = now
  return true
}

/** Plan on GitHub (or not): only while the run is a draft. */
export function setRunTracker(o: Orchestration, on: boolean, now = Date.now()): boolean {
  if (o.status !== 'draft' || on && o.workflow?.readOnly) return false
  if (on) o.tracker ??= { kind: 'github' }
  else delete o.tracker
  o.updatedAt = now
  return true
}

/** What new personas start on (drafts only). */
export function setRunDefaults(o: Orchestration, defaults: OrchestrationDefaults, now = Date.now()): boolean {
  if (o.status !== 'draft' || !defaults.model.trim()) return false
  o.defaults = { agent: defaults.agent, model: defaults.model, effort: defaults.effort ?? null }
  o.updatedAt = now
  return true
}

/** Puts every persona on the run's defaults (where personas may be edited: draft, paused, failed). */
export function applyRunDefaults(o: Orchestration, now = Date.now()): boolean {
  if (!o.defaults || !editable(o)) return false
  for (const p of o.personas) Object.assign(p, { agent: o.defaults.agent, model: o.defaults.model, effort: o.defaults.effort ?? null })
  if (o.workerGroups) for (const group of o.workerGroups) Object.assign(group, o.defaults)
  o.updatedAt = now
  return true
}

/* ---------- personas ---------- */

/**
 * Adds a persona (drafts only), optionally from a template, on the run's defaults (older runs: the lead's, else
 * `fallback`). The second lead is refused: a team has one. Workers of the current format are slots (`workerSlots`).
 */
export function addRunPersona(o: Orchestration, role: PersonaRole, template: string | PersonaTemplate | undefined, fallback: () => PersonaDefaults, now = Date.now()): Persona | null {
  if (o.status !== 'draft' || o.format && role !== 'reviewer' || o.personas.filter(p => p.role !== 'worker').length >= MAX_TEAM) return null
  if (role === 'lead' && o.personas.some(p => p.role === 'lead')) return null
  const defaults = o.defaults ?? o.personas.find(p => p.role === 'lead') ?? fallback()
  const p = newPersona(role, { agent: defaults.agent, model: defaults.model, effort: defaults.effort }, template)
  o.personas.push(p)
  o.updatedAt = now
  return o.personas[o.personas.length - 1] ?? p
}

/** Edits a persona. The role changes only in a draft; nothing changes while running or done. */
export function changeRunPersona(o: Orchestration, personaId: string, patch: PersonaPatch, now = Date.now()): boolean {
  const p = o.personas.find(x => x.id === personaId)
  if (!p || !editable(o) || o.format && (p.role === 'worker' || patch.role && patch.role !== p.role)) return false
  const { role, strictness, ...rest } = patch
  if (role !== undefined && o.status === 'draft') p.role = role
  Object.assign(p, rest)
  if (strictness !== undefined) {
    const level = clampStrictness(strictness)
    if (level) p.strictness = level
    else delete p.strictness
  }
  // Edited by hand: the interface stops translating the template's name and focus.
  if (patch.name !== undefined || patch.focus !== undefined) delete p.template
  o.updatedAt = now
  return true
}

/** Removes a persona (drafts only). */
export function removeRunPersona(o: Orchestration, personaId: string, now = Date.now()): boolean {
  if (o.status !== 'draft') return false
  const at = o.personas.findIndex(p => p.id === personaId)
  if (at < 0 || o.format && o.personas[at]?.role !== 'reviewer') return false
  o.personas.splice(at, 1)
  delete o.chats[personaId]
  o.updatedAt = now
  return true
}

/** Moves a persona to `index` in the team's order (any status: the order is only how it is shown and listed). */
export function moveRunPersona(o: Orchestration, personaId: string, index: number, now = Date.now()): boolean {
  const from = o.personas.findIndex(p => p.id === personaId)
  if (from < 0) return false
  const [p] = o.personas.splice(from, 1)
  o.personas.splice(Math.max(0, Math.min(o.personas.length, index)), 0, p!)
  o.updatedAt = now
  return true
}

/** Moves a reviewer one place (`by` -1 or 1) among the reviewers. False at either end. */
export function moveReviewer(o: Orchestration, personaId: string, by: number, now = Date.now()): boolean {
  const reviewers = o.personas.filter(p => p.role === 'reviewer')
  const from = reviewers.findIndex(p => p.id === personaId)
  const other = from < 0 ? undefined : reviewers[from + by]
  return !!other && moveRunPersona(o, personaId, o.personas.indexOf(other), now)
}

/* ---------- workers: slots of groups that run on the same model ---------- */

/** One worker of the setup: what it runs on and the group it is in. */
export interface WorkerSlot extends OrchestrationDefaults { group: string }

export const workerSlots = (groups: readonly WorkerGroup[] | undefined): WorkerSlot[] =>
  (groups ?? []).flatMap(g => Array.from({ length: g.count }, () => ({ agent: g.agent, model: g.model, effort: g.effort, group: g.id })))

/** Neighbours on the same model are one group again; a group keeps its id, so its workers keep their chats. `newId`: a valid id nothing has yet. */
export function slotGroups(slots: readonly WorkerSlot[], newId: () => string): WorkerGroup[] {
  const next: WorkerGroup[] = []
  for (const s of slots) {
    const last = next.at(-1)
    if (last && last.agent === s.agent && last.model === s.model && (last.effort ?? null) === (s.effort ?? null)) last.count++
    else next.push({ id: next.some(g => g.id === s.group) ? newId() : s.group, agent: s.agent, model: s.model, effort: s.effort ?? null, count: 1 })
  }
  return next
}

/** What another worker starts on: the run's defaults, else the last worker's, else the lead's. */
export const workerDefaults = (o: Orchestration): OrchestrationDefaults =>
  o.defaults ?? o.workerGroups?.at(-1) ?? o.personas.find(p => p.role === 'lead') ?? { agent: 'claude', model: 'default', effort: null }

/** The groups with one more worker, with worker `i` on something else, and without it. */
export const withWorker = (o: Orchestration, newId: () => string): WorkerGroup[] => {
  const { agent, model, effort } = workerDefaults(o)
  return slotGroups([...workerSlots(o.workerGroups), { agent, model, effort, group: newId() }], newId)
}
export const withWorkerOn = (o: Orchestration, i: number, on: OrchestrationDefaults, newId: () => string): WorkerGroup[] =>
  slotGroups(workerSlots(o.workerGroups).map((s, n) => (n === i ? { ...s, ...on } : s)), newId)
export const withoutWorker = (o: Orchestration, i: number, newId: () => string): WorkerGroup[] =>
  slotGroups(workerSlots(o.workerGroups).filter((_, n) => n !== i), newId)
