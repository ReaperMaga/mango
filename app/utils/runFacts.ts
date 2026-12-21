import type { Orchestration, OrchestrationStatus, RunAttempt, RunOutcome } from '../types/orchestration.ts'
import { automaticPush, managed } from './executionPolicy.ts'
import { blocksAt, personaOf, reviewersOf, strictnessOf, waitingMessages } from './orchestration.ts'
import { awaitingPlan, closureHolds } from './runDecisions.ts'
import { MAX_ATTEMPTS, validAttempt } from './runRecord.ts'

/** Call at dispatch, never from a view. Keep live intervals when trimming history. */
export function recordAttempt(o: Orchestration, attempt: RunAttempt): boolean {
  if (o.format !== 2 || !validAttempt(attempt) || o.attempts?.some(a => a.id === attempt.id)) return false
  const rows = o.attempts ??= []
  if (rows.length >= MAX_ATTEMPTS) {
    const index = rows.findIndex(a => a.status !== 'running')
    o.attemptsTruncated = true
    if (index < 0) return false
    rows.splice(index, 1)
  }
  rows.push(attempt)
  return true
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
      p.tasks?.some(t => t.status === 'pending' || t.status === 'working' ||
        t.isolated && t.status === 'done' && t.integration !== 'integrated')) ||
    o.decisions?.some(d => d.status === 'pending') || awaitingPlan(o) || waitingMessages(o).length ||
    o.tracker?.pushPending || o.tracker?.creating) return 'incomplete'
  if (!o.checks || o.lastCheck !== 'complete' || o.outcome?.kind === 'unverified' || !o.phases.length) return 'unverified'
  const policy = managed(o) ? o.policy : undefined
  const reviewers = reviewersOf(o)
  let exception = false
  for (const p of o.phases) {
    // Historical records cannot re-query the checkout or GitHub. Missing delivery
    // records are not proof that the required workflow finished.
    if (policy) {
      const d = p.delivery
      if (p.skipped || !d || policy.issues && !p.issue || policy.validation && !d.validation ||
        policy.review && (!reviewers.length || !o.settings.reviewRounds) ||
        (o.settings.commit || policy.ci || policy.pullRequests || automaticPush(o)) && (!d.head || d.head === d.start) ||
        policy.pullRequests && (!d.pull || d.pushed !== d.head || policy.merge && !d.merged) ||
        policy.taskIssues && p.tasks?.some(t => !t.issue || !t.issueClosed)) return 'unverified'
    }
    if (p.skipped) continue
    if (p.closure?.revision === (p.revision ?? 0) && p.closure.exception) {
      exception = true
      if (!policy) continue
    }
    if (closureHolds(o, p).length) return 'unverified'
    if (o.settings.reviewRounds && reviewers.some(r => !p.rounds[0]?.reviews.some(v => v.persona === r.id))) return 'unverified'
    for (const round of p.rounds) for (const review of round.reviews) {
      if (review.verdict === 'incomplete') return 'unverified'
      const level = strictnessOf(personaOf(o, review.persona))
      if (review.findings.some(f => f.status !== 'fixed' && (policy || blocksAt(level, f.severity)))) return 'unverified'
    }
  }
  if (o.outcome?.kind === 'exceptions' && !exception) return 'unverified'
  return exception ? 'exceptions' : 'complete'
}
