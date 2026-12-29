import type { Orchestration, OrchestrationSettings, Persona } from '../types/orchestration.ts'
import { clampParallel, clampRounds, clampStrictness, settle } from './orchestration.ts'
import { MAX_CI_WAIT_MS } from './runRecord.ts'

/**
 * What may change on a run of the earlier kind while it rests: its title, its settings and its members. The desktop's
 * store and the phone's menu both edit through here. Each function changes the record it is given and says whether it
 * could; who may write the run, and saving it, is the caller's. Plain TypeScript: tests run in Node.
 */

/** What `patchRun` takes. */
export type OrchestrationPatch = Partial<Pick<Orchestration, 'title'>> & { settings?: Partial<OrchestrationSettings> }

/** What a persona edit takes. `strictness` counts for reviewers only. */
export type PersonaPatch = Partial<Pick<Persona, 'name' | 'focus' | 'brief' | 'agent' | 'model' | 'effort' | 'strictness'>>

/** Its settings and personas may change: nothing is running and it has not ended well. */
const editable = (o: Pick<Orchestration, 'status'>) => o.status === 'paused' || o.status === 'failed'

/** Title and settings, as far as the run's status allows. False when nothing could change. */
export function patchRun(o: Orchestration, patch: OrchestrationPatch, now = Date.now()): boolean {
  let changed = false
  if (patch.title !== undefined) { o.title = patch.title.slice(0, 200); changed = true }
  if (patch.settings && editable(o)) {
    const s = patch.settings
    if (s.mode !== undefined) o.settings.mode = s.mode
    if (s.reviewRounds !== undefined) o.settings.reviewRounds = clampRounds(s.reviewRounds)
    if (s.continueBlockedReviews !== undefined) o.settings.continueBlockedReviews = s.continueBlockedReviews
    if (o.format === 2) {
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
    // Driven here or in the environment: a remote project's choice.
    if (s.where !== undefined) o.settings.where = s.where === 'environment' && o.projectPath.startsWith('env://') ? 'environment' : 'here'
    settle(o)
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

/** Edits a persona. Nothing changes while running or done; a worker of the current format is a slot (`setWorkerGroups`). */
export function changeRunPersona(o: Orchestration, personaId: string, patch: PersonaPatch, now = Date.now()): boolean {
  const p = o.personas.find(x => x.id === personaId)
  if (!p || !editable(o) || o.format && p.role === 'worker') return false
  const { strictness, ...rest } = patch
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
