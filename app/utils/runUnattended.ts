/**
 * "Decide for me" (`settings.unattended`): what a run does instead of waiting for the person. The engine calls `unblock`
 * where it would pause by itself (`drive` in `orchestrationEngine.ts`); the person's own Pause and Stop never come here.
 *
 * - A decision is answered: a plan or sign-off is approved, a worker's question goes back to the worker to decide, a
 *   failed prerequisite goes to the lead.
 * - A problem is repaired: the turn is sent again (with growing pauses for a usage limit), then in a new conversation; an
 *   unmet requirement goes back to the team with what is missing; a worker's change that does not apply goes to the lead.
 * - When repairs run out, an ordinary phase goes on with an exception that says what is not proven, so the run ends as
 *   "complete with exceptions", never as verified. A managed run never publishes or merges that way: it pauses.
 *
 * Everything is counted in the record (`o.unattended`), so neither a loop nor a restart gets more tries. Pure apart from the
 * record; `null` means there is nothing left to try and the run pauses with its reason, as it always did.
 * Plain Node: types only from `~/…`.
 */
import type { Decision, Orchestration, Phase, UnattendedState } from '../types/orchestration.ts'
import {
  addMessage, AFTER_PHASES, clampRounds, failTask, findingBlocks, incompleteReview, MAX_CHECKS, MAX_REVIEW_ROUNDS, nextJob,
  personaOf, reviewersOf,
} from './orchestration.ts'
import { criterionPasses } from './criterionEvidence.ts'
import { answerDecision, ask, awaitingPlan, canRequestRewrite, closureHolds, validProposal } from './runDecisions.ts'
import { managed } from './executionPolicy.ts'

const MINUTE = 60_000
/** Repairs in one run, whatever they are for. */
export const MAX_REPAIRS = 60
/** Pauses before a job blocked by a usage or rate limit is sent again: about ten hours in all, then the run pauses. */
export const LIMIT_WAITS = [5, 15, 30, 60, 60, 60, 60, 60, 60, 60, 60, 60].map(m => m * MINUTE)
/** Pauses before a failed job is sent again. */
export const RETRY_WAITS = [0, 30_000, 2 * MINUTE]
/** Times a phase goes back to the team for the same unmet requirement. */
const MAX_REWORK = 2

/** As the CLIs word it: “You've hit your 5-hour limit · resets 11:30pm”, “Codex usage limit reached”, or the provider's own error. */
const LIMIT = /usage limit|rate.?limit|hit (?:your|the)\b[^.\n]{0,40}\blimit|limit reached|quota|too many requests|\b429\b|\b529\b|overloaded|at capacity/i
/** Nothing here can sign in or install: one more try, then the person. */
const SIGN_IN = /not (?:logged|signed) in|log ?in again|sign ?in|authenticat|unauthori[sz]ed|invalid api key|no key for|\b401\b|enoent|not installed|not found on path/i

export const isLimitError = (text: string | undefined) => !!text && LIMIT.test(text)

/** Counts one try for `key`, unless it or the run has none left. */
function take(s: UnattendedState, key: string, max: number): boolean {
  if (s.total >= MAX_REPAIRS || (s.tries[key] ?? 0) >= max) return false
  s.tries[key] = (s.tries[key] ?? 0) + 1
  s.total++
  return true
}

/**
 * Changes a paused run so that it can go on, and says how long to wait first (ms). The caller resumes it.
 */
export function unblock(o: Orchestration, now: number): number | null {
  if (!o.settings.unattended || o.status !== 'paused' || o.archived) return null
  // An issue GitHub may or may not have made: trying again could make it twice.
  if (o.decisions?.some(d => d.status === 'pending' && d.kind === 'publication')) return null
  const s = o.unattended ??= { tries: {}, total: 0 }
  const i = o.phases.findIndex(p => p.status !== 'done')
  const p = o.phases[i]
  const scope = p?.id ?? 'end'
  const code = o.noteCode

  // A worker's change that does not apply: once more as it is, then the lead brings it in by hand.
  const conflict = p?.tasks?.find(t => t.integration === 'conflict')
  if (p && conflict) {
    if (take(s, 'merge:' + conflict.id, 1)) return 0
    if (!take(s, 'handover:' + conflict.id, 1)) return null
    const where = conflict.workspace?.path ? ` Its version is in ${conflict.workspace.path}.` : ''
    delete conflict.integration
    failTask(o, i, conflict.id, `The change could not be brought into the project${code?.detail ? `: ${code.detail}` : ''}.${where} ` +
      `Bring what is good of it into the project by hand and check it.\n${conflict.report ?? ''}`, now)
    return 0
  }
  if (code) return retry(o, s, scope, i, now)

  const pending = o.decisions?.filter(d => d.status === 'pending') ?? []
  if (pending.length) {
    // One that cannot be settled leaves the run to the person, whatever else could go on.
    let moved = false
    for (const d of pending) {
      if (d.status !== 'pending') continue
      if (!settleDecision(o, s, d, now)) return null
      moved = true
    }
    return moved ? 0 : null
  }
  if (o.plan && awaitingPlan(o)) return approvePlan(o, s, now) ? 0 : null
  if (p) {
    // Held without a question: a review is owed that the round limit leaves no room for.
    return p.status !== 'pending' && moreRounds(o, s, p) ? 0 : null
  }
  if (o.outcome?.kind === 'incomplete' && o.outcome.reason === 'noProgress' && o.checks < MAX_CHECKS && take(s, 'goal', 2)) {
    const gap = o.checkDetail ? ` What it said: ${o.checkDetail}` : ''
    return addMessage(o, 'Mango: the completion check said the goal is not met, but no work was added. Add the phase that closes the gap, ' +
      `or keep the plan if the goal is met after all.${gap}`, {}, now) ? 0 : null
  }
  return null
}

/**
 * What need not wait for the run to come to rest: a worker's question (while the others work on; an adviser goes first)
 * and, unless the person is pausing to look at it (`plan`), the plan.
 */
export function settleNow(o: Orchestration, now: number, plan: boolean) {
  if (!o.settings.unattended) return
  const s = o.unattended ??= { tries: {}, total: 0 }
  for (const d of o.decisions ?? []) if (d.status === 'pending' && (d.kind === 'question' && !d.adviser || d.kind === 'plan' && plan)) settleDecision(o, s, d, now)
}

/** How long after it was interrupted a run still goes on by itself. */
const REOPEN_MS = 24 * 60 * MINUTE

/**
 * Whether a run that Mango closing, or its environment's coordinator going away, interrupted goes on by itself. Counted in
 * the record, so a run that takes Mango down with it does not do so forever.
 */
export function reopens(o: Orchestration, now: number): boolean {
  const code = o.noteCode?.code
  if (!o.settings.unattended || o.status !== 'paused' || o.archived || now - o.updatedAt > REOPEN_MS) return false
  if (code !== 'closed' && code !== 'coordinatorGone') return false
  return take(o.unattended ??= { tries: {}, total: 0 }, `${code}:${o.phases.find(p => p.status !== 'done')?.id ?? 'end'}`, 3)
}

function decide(o: Orchestration, d: Decision, answer: string, action: NonNullable<Decision['action']>): boolean {
  if (!answerDecision(o, d.id, d.revision, answer, action)) return false
  d.auto = true
  return true
}

function settleDecision(o: Orchestration, s: UnattendedState, d: Decision, now: number): boolean {
  switch (d.kind) {
    case 'plan': return approvePlan(o, s, now, d)
    case 'question': return take(s, 'question:' + (d.task ?? d.phase), 5) && decide(o, d,
      'Nobody is there to ask. Decide yourself: take the option that serves the goal best and is easy to change later, go on, and name your choice and why in your report.', 'answer')
    case 'dependency': {
      if (!take(s, 'dependency:' + d.phase, 3)) return false
      if (decide(o, d, 'The lead takes the failed task over.', 'answer')) return true
      // Nothing failed, yet nobody can start these tasks: the lead does them.
      const i = o.phases.findIndex(p => p.id === d.phase)
      const stuck = o.phases[i]?.tasks?.filter(t => t.status === 'pending') ?? []
      if (!stuck.length) return false
      d.status = 'cancelled'
      for (const t of stuck) {
        failTask(o, i, t.id, `This task could not start: ${d.question}`.slice(0, 1000), now)
        // Not handed around again: the lead does it with the build.
        delete t.handoff
        t.status = 'failed'
        t.endedAt = now
      }
      return true
    }
    case 'closure': return closePhase(o, s, d, now)
    case 'publication': return false
  }
}

function approvePlan(o: Orchestration, s: UnattendedState, now: number, asked?: Decision): boolean {
  if (!o.plan || o.plan.refresh?.length) return false
  const d = asked ?? ask(o, { kind: 'plan', revision: o.plan.revision, question: 'Review and approve the proposed plan.' }, now)
  if (!d) return false
  if (validProposal(o, o.phases)) return decide(o, d, '', 'approve')
  return take(s, 'plan', 2) && decide(o, d,
    'This plan cannot be used as it is. Give every phase a goal and checks, name only team members, and leave no circular dependencies between tasks.', 'changes')
}

/** A phase that may not close yet: verified or repaired by the team first, then closed with what is not proven. */
function closePhase(o: Orchestration, s: UnattendedState, d: Decision, now: number): boolean {
  const p = o.phases.find(x => x.id === d.phase)
  if (!p) return false
  // The person's notes the lead has addressed: nobody is asked to confirm them.
  for (const b of o.batches ?? []) for (const item of b.items) if (item.status === 'addressed' && (!item.phase || item.phase === p.id)) item.status = 'verified'
  const holds = closureHolds(o, p, true)
  if (!holds.length) return decide(o, d, '', 'approve')
  if (repairable(o, p)) {
    if (moreRounds(o, s, p)) return true
    if (canRequestRewrite(o, p) && take(s, 'rework:' + p.id, MAX_REWORK)) {
      // Room for the review a rebuilt phase owes.
      if (reviewersOf(o).length && o.settings.reviewRounds) roundsFor(o, s, p, p.rounds.length + 1)
      return decide(o, d, `Mango cannot close this phase yet. Still missing:\n${holds.map(h => '- ' + h).join('\n')}`.slice(0, 4000), 'changes')
    }
  }
  if (managed(o) || !take(s, 'accept:' + p.id, 1)) return false
  return decide(o, d, `Mango went on by itself. Not proven: ${holds.join('; ')}`.slice(0, 4000), 'accept')
}

/** Whether the team can do anything about what holds the phase; a check only a person can confirm is not such a thing. */
function repairable(o: Orchestration, p: Phase): boolean {
  const checks = (p.criteria ?? []).filter(c => c.required || o.settings.requireTests && c.method === 'test')
  return checks.some(c => c.method !== 'manual' && !criterionPasses(p, c)) ||
    !!o.settings.requireTests && !p.criteria?.some(c => c.method === 'test') ||
    o.settings.holdBlockers !== false && p.rounds.some(r => r.reviews.some(v => v.findings.some(f => f.status === 'open' && findingBlocks(o, v.persona, f)))) ||
    !!o.batches?.some(b => b.items.some(item => item.status === 'open' && (!item.phase || item.phase === p.id)))
}

function roundsFor(o: Orchestration, s: UnattendedState, p: Phase, rounds: number) {
  const to = Math.min(MAX_REVIEW_ROUNDS, rounds)
  if (clampRounds(o.settings.reviewRounds) >= to) return
  if (s.rounds?.phase !== p.id) s.rounds = { phase: p.id, was: s.rounds?.was ?? o.settings.reviewRounds }
  o.settings.reviewRounds = to
}

/** One more review round for this phase only, when that is what it needs: the open findings get fixed and rechecked. */
function moreRounds(o: Orchestration, s: UnattendedState, p: Phase): boolean {
  if (!o.settings.reviewRounds || !reviewersOf(o).length || p.rounds.length >= MAX_REVIEW_ROUNDS) return false
  const settings = { ...o.settings, reviewRounds: p.rounds.length + 1 }
  const next = nextJob({ ...o, settings, decisions: o.decisions?.filter(d => !(d.kind === 'closure' && d.phase === p.id && d.status === 'pending')) })
  if ((next.kind !== 'fix' && next.kind !== 'review') || o.phases[next.phase] !== p || !take(s, 'rounds:' + p.id, 3)) return false
  roundsFor(o, s, p, p.rounds.length + 1)
  for (const d of o.decisions ?? []) if (d.kind === 'closure' && d.phase === p.id && d.status === 'pending') d.status = 'cancelled'
  return true
}

/** A failed job: again after a pause, then in a new conversation, then around it where the run can do without. */
function retry(o: Orchestration, s: UnattendedState, scope: string, i: number, now: number): number | null {
  const code = o.noteCode!
  const who = personaOf(o, code.persona)
  switch (code.code) {
    case 'daybreak': return withoutReviewer(o, s, i, [code.persona, ...(code.blockedReviewers ?? [])], now) ? 0 : null
    case 'turnError': case 'unreadable': case 'workflow': case 'trackerFailed': case 'pushFailed': break
    // The person stopped it, or there is nobody to go on with.
    default: return null
  }
  const key = `${code.code}:${code.persona ?? ''}:${scope}`
  if (isLimitError(code.detail)) {
    const n = s.tries['limit:' + scope] ?? 0
    return take(s, 'limit:' + scope, LIMIT_WAITS.length) ? LIMIT_WAITS[n]! : null
  }
  const n = s.tries[key] ?? 0
  if (take(s, key, SIGN_IN.test(code.detail ?? '') ? 1 : RETRY_WAITS.length)) {
    // A conversation that failed twice may be the cause.
    if (n > 0 && who && o.talks?.[who.id] !== undefined) o.talks[who.id] = o.talks[who.id] === -1 ? AFTER_PHASES : -1
    return SIGN_IN.test(code.detail ?? '') ? 30_000 : RETRY_WAITS[n]!
  }
  if (who?.role === 'reviewer') return withoutReviewer(o, s, i, [who.id], now) ? 0 : null
  // Delivery checks that keep failing (a red CI, a dirty checkout): the lead gets what they said.
  const p = o.phases[i]
  if (code.code === 'workflow' && p?.summary !== undefined && canRequestRewrite(o, p) && take(s, 'rework:' + p.id, MAX_REWORK)) {
    const d = ask(o, { kind: 'closure', revision: p.revision ?? 0, phase: p.id, question: (code.detail ?? 'The delivery check failed.').slice(0, 2000) }, now)
    if (!d) return null
    if (reviewersOf(o).length && o.settings.reviewRounds) roundsFor(o, s, p, p.rounds.length + 1)
    return decide(o, d, `Mango's check before delivery failed: ${code.detail ?? 'no detail'}\nFind the cause, fix it and verify it.`.slice(0, 4000), 'changes') ? 0 : null
  }
  return null
}

/** A reviewer that cannot answer: its review counts as incomplete, never as an approval. A managed run needs every review. */
function withoutReviewer(o: Orchestration, s: UnattendedState, i: number, ids: (string | undefined)[], now: number): boolean {
  const job = nextJob(o)
  if (managed(o) || job.kind !== 'review' || job.phase !== i) return false
  const gone = job.personas.filter(id => ids.includes(id))
  if (!gone.length || !take(s, `skip:${gone.join()}:${o.phases[i]!.id}`, MAX_REVIEW_ROUNDS)) return false
  for (const id of gone) incompleteReview(o, i, job.round, id, now)
  return true
}

