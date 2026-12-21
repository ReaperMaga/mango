import type { Orchestration, OrchestrationStatus, RunAttempt, RunOutcome } from '../types/orchestration.ts'
import { automaticPush, managed } from './executionPolicy.ts'
import { blocksAt, MAX_CHECKS, personaOf, reviewersOf, strictnessOf, waitingMessages } from './orchestration.ts'
import { managedReviewComplete, phaseBranch } from './orchestrationWorkflow.ts'
import { awaitingPlan, closureHolds } from './runDecisions.ts'
import { trimAttempts, validAttempt } from './runRecord.ts'

/** Only the driver allocates ids. Callers may supply the next id explicitly
 * or read it from the appended row. Never accept a replay of an old id. */
export function recordAttempt(o: Orchestration, attempt: Omit<RunAttempt, 'id'> & { id?: string }): boolean {
  const sequence = o.attemptSequence ?? 0
  const id = 'a' + sequence
  if (o.format !== 2 || attempt.id !== undefined && attempt.id !== id ||
    !Number.isSafeInteger(sequence + 1) || sequence < 0 || o.attempts?.some(a => a.id === id)) return false
  const row = { ...attempt, id }
  if (!validAttempt(row)) return false
  const rows = o.attempts ??= []
  rows.push(row)
  o.attemptSequence = sequence + 1
  trimAttempts(o)
  return rows.at(-1)?.id === id
}

export type RunResult = Exclude<OrchestrationStatus, 'done'> | 'stopped' | 'interrupted' | RunOutcome['kind']

/** Display only. The driver still schedules from the saved status, jobs and gates.
 * A legacy wrap can have reached "done" after a negative or missing check. */
export function runOutcome(o: Orchestration): RunResult {
  if (o.status === 'paused') {
    const code = o.noteCode?.code
    if (code === 'stopped' || !code && o.events.at(-1)?.kind === 'stopped') return 'stopped'
    if (code === 'closed' || code === 'coordinatorGone') return 'interrupted'
    return o.outcome?.kind === 'incomplete' ? 'incomplete' : 'paused'
  }
  if (o.status !== 'done') return o.status
  if (o.outcome?.kind === 'incomplete' || o.lastCheck === 'stuck' || o.lastCheck === 'added' ||
    o.phases.some(p => p.status !== 'done' || p.delivery?.integrating ||
      !p.skipped && (p.revisionRequested || p.tasks?.some(t => t.status === 'pending' || t.status === 'working' ||
        t.isolated && t.status === 'done' && t.integration !== 'integrated'))) ||
    o.decisions?.some(d => d.status === 'pending') || awaitingPlan(o) || o.plan?.request || waitingMessages(o).length ||
    o.tracker?.pushPending || o.tracker?.creating) return 'incomplete'
  if (!Number.isInteger(o.checks) || o.checks < 1 || o.checks > MAX_CHECKS || o.lastCheck !== 'complete' ||
    o.outcome?.kind === 'unverified' || o.phases.every(p => p.skipped)) return 'unverified'
  const policy = managed(o) ? o.policy : undefined
  const reviewers = reviewersOf(o)
  let exception = false
  for (const p of o.phases) {
    // Historical records cannot re-query the checkout or GitHub. Missing delivery
    // records are not proof that the required workflow finished.
    if (policy) {
      const d = p.delivery
      if (p.skipped || !d || policy.issues && !p.issue || policy.validation && !d.validation ||
        !managedReviewComplete(o, p) ||
        (o.settings.commit || policy.ci || policy.pullRequests || automaticPush(o)) && (!d.head || d.head === d.start) ||
        (policy.ci || policy.pullRequests || automaticPush(o)) && d.pushed !== d.head ||
        policy.ci && d.ciPassedHead !== d.head ||
        policy.pullRequests && (!d.pull || d.branch !== phaseBranch(p) || d.branch === d.base || policy.merge && !d.merged) ||
        policy.taskIssues && p.tasks?.some(t => !t.issue || !t.issueClosed)) return 'unverified'
    }
    if (p.skipped) {
      exception = true
      continue
    }
    if (p.closure?.revision === (p.revision ?? 0) && p.closure.exception) {
      exception = true
      if (!policy) continue
    }
    if (closureHolds(o, p).length) return 'unverified'
    if (o.settings.reviewRounds && reviewers.some(r => !p.rounds[0]?.reviews.some(v => v.persona === r.id))) return 'unverified'
    if (policy) continue // managedReviewComplete already checked every verdict and finding
    for (const round of p.rounds) for (const review of round.reviews) {
      if (review.verdict === 'incomplete') return 'unverified'
      const level = strictnessOf(personaOf(o, review.persona))
      if (review.findings.some(f => f.status !== 'fixed' && blocksAt(level, f.severity))) return 'unverified'
    }
  }
  if (o.outcome?.kind === 'exceptions' && !exception) return 'unverified'
  return exception ? 'exceptions' : 'complete'
}
