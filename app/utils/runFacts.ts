import type { Orchestration, OrchestrationStatus, Phase, RunAttempt, RunOutcome } from '../types/orchestration.ts'
import { automaticPush, managed, runRepository } from './executionPolicy.ts'
import { findingBlocks, MAX_CHECKS, parseRepo, reviewersOf, unconfirmed, waitingMessages } from './orchestration.ts'
import { managedReviewComplete, phaseBranch } from './orchestrationWorkflow.ts'
import { awaitingPlan, closureHolds } from './runDecisions.ts'
import { trimAttempts, validAttempt } from './runRecord.ts'
import { fingerprint } from './chatSaves.ts'
import { envOf, toShared } from './envShared.ts'

/** Match the saved work reviewed by a completion turn. Excludes mutable controls,
 * publication receipts, wall clocks and chat history. */
export function completionRevision(o: Orchestration) {
  const inputs = JSON.stringify([o.goal, o.plan?.revision, o.plan?.approved,
    o.phases.map(p => [p.id, p.revision ?? 0, p.title, p.goal, p.checks ?? [], p.summary, !!p.skipped,
      // Work that joins a branch after the check is still the work the check saw.
      p.undelivered ? undefined : p.delivery?.head, p.undelivered ? undefined : p.delivery?.branch, p.criteria?.map(c => [c.id, c.description, c.method, c.required]) ?? [],
      p.tasks?.map(t => [t.id, t.status, t.dispatch, t.integration, t.workspace?.result]) ?? []])])
  const env = envOf(o.projectPath)
  return fingerprint(env ? toShared(inputs, env) : inputs)
}

export function checkSuperseded(o: Orchestration) {
  return o.lastCheck === 'complete' && o.checkedRevision !== undefined && o.checkedRevision !== completionRevision(o)
}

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

/**
 * Whether a phase's saved pull request is the run's own: in the run's repository, its number in the URL, from the
 * phase's dedicated branch. Shared by the outcome and the graph, so neither calls a foreign pull request delivered.
 */
export function ownPull(o: Orchestration, p: Phase): boolean {
  const d = p.delivery
  const repo = parseRepo(runRepository(o))
  if (!repo || !d?.pull || !Number.isSafeInteger(d.pull.number) || d.pull.number < 1 ||
    d.pull.url !== `https://${repo.host}/${repo.owner}/${repo.repo}/pull/${d.pull.number}`) return false
  try {
    return d.branch === phaseBranch(p)
  } catch {
    return false // Invalid historical branch input. Live validation throws.
  }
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
  if (o.outcome?.kind === 'incomplete' || checkSuperseded(o) || !unconfirmed(o) && (o.lastCheck === 'stuck' || o.lastCheck === 'added') ||
    o.phases.some(p => p.status !== 'done' || p.delivery?.integrating ||
      !p.skipped && (p.revisionRequested || p.tasks?.some(t => t.status === 'pending' || t.status === 'working' ||
        t.isolated && t.status === 'done' && t.integration !== 'integrated'))) ||
    o.decisions?.some(d => d.status === 'pending') || awaitingPlan(o) || o.plan?.request || waitingMessages(o).length ||
    o.tracker?.pushPending || o.tracker?.creating) return 'incomplete'
  if (!Number.isInteger(o.checks) || o.checks < 1 || o.checks > MAX_CHECKS || o.lastCheck !== 'complete' ||
    o.outcome?.kind === 'unverified' || o.phases.every(p => p.skipped)) return 'unverified'
  const policy = managed(o) ? o.policy : undefined
  const reviewers = reviewersOf(o)
  let exception = !!o.policy?.dropped
  for (const [i, p] of o.phases.entries()) {
    // Historical records cannot re-query the checkout or GitHub. Missing delivery
    // records are not proof that the required workflow finished.
    if (policy) {
      const d = p.delivery
      // Its commits are part of the branch a later phase delivered, which is checked there.
      if (p.undelivered && !d && !p.skipped && o.phases.slice(i + 1).some(x => x.delivery)) continue
      if (p.skipped || !d || policy.issues && !p.issue || policy.validation && !d.validation && p.waived === undefined ||
        !managedReviewComplete(o, p) ||
        (o.settings.commit || policy.ci || policy.pullRequests || automaticPush(o)) && (!d.head || d.head === d.start && !p.undelivered) ||
        (policy.ci || policy.pullRequests || automaticPush(o)) && d.pushed !== d.head ||
        policy.ci && d.ciPassedHead !== d.head && p.waived === undefined ||
        policy.pullRequests && (!d.pull || d.branch === d.base || policy.merge && !d.merged && p.waived === undefined) ||
        policy.taskIssues && !p.undelivered && p.tasks?.some(t => !t.issue || !t.issueClosed)) return 'unverified'
      if (policy.pullRequests && !ownPull(o, p)) return 'unverified'
    }
    if (p.skipped) {
      exception = true
      continue
    }
    if (p.waived !== undefined) {
      exception = true
      continue
    }
    if (p.closure?.revision === (p.revision ?? 0) && p.closure.exception) {
      exception = true
      if (!policy) continue
    }
    if (closureHolds(o, p).length) return 'unverified'
    const first = p.rounds.findLastIndex(r => r.rewritten) + 1
    if (o.settings.reviewRounds && reviewers.some(r => !p.rounds[first]?.reviews.some(v => v.persona === r.id))) return 'unverified'
    if (policy) continue // managedReviewComplete already checked every verdict and finding
    for (const round of p.rounds) for (const review of round.reviews) {
      if (review.verdict === 'incomplete') return 'unverified'
      if (review.findings.some(f => f.status !== 'fixed' && findingBlocks(o, review.persona, f))) return 'unverified'
    }
  }
  if (o.outcome?.kind === 'exceptions' && !exception) return 'unverified'
  return exception ? 'exceptions' : 'complete'
}
