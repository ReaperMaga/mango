/**
 * "Decide for me" (`settings.unattended`): what a run does instead of waiting for the person. The engine calls `unblock`
 * where it would pause by itself (`drive` in `orchestrationEngine.ts`); the person's own Pause and Stop never come here.
 *
 * - A decision is answered: a plan or sign-off is approved, a worker's question goes back to the worker to decide, a
 *   failed prerequisite goes to the lead.
 * - A problem is repaired: the turn is sent again (with growing pauses for a usage limit), then in a new conversation; an
 *   unmet requirement goes back to the team with what is missing; a worker's change that does not apply goes to the lead.
 * - When repairs run out, the phase goes on with an exception that says what is not proven (`closure.exception`, or `waive`
 *   where reviews are owed), so the run ends as "complete with exceptions", never as verified. A managed run leaves that
 *   phase's pull request open and never merges it. Delivery that cannot work is given up (`giveUpDelivery`), not the work.
 * - What only time or the person can change (a sign-in, a usage limit, no network) is tried again, at most an hour apart,
 *   without end (`waitLonger`). The run says what it waits for and stays running: only the person pauses it.
 *
 * Everything is counted in the record (`o.unattended`), so neither a loop nor a restart gets more tries in a row; each long
 * wait gives back a few. Pure apart from the record; `null` means the run is the person's: they stopped it or a turn of it.
 * Plain Node: types only from `~/…`.
 */
import type { Decision, Orchestration, OrchestrationNote, Phase, PhaseTask, UnattendedState } from '../types/orchestration.ts'
import {
  addMessage, AFTER_PHASES, canRecheck, clampRounds, dropQueued, failTask, findingBlocks, incompleteReview, MAX_CHECKS, MAX_REVIEW_ROUNDS, nextJob,
  personaOf, requestRecheck, reviewersOf, unconfirmed,
} from './orchestration.ts'
import { managedReviewComplete } from './orchestrationWorkflow.ts'
import { criterionPasses } from './criterionEvidence.ts'
import { answerDecision, ask, awaitingPlan, canRequestRewrite, closureHolds, rewriteBlocked, validProposal } from './runDecisions.ts'
import { managed } from './executionPolicy.ts'

const MINUTE = 60_000
/** Repairs in one run, whatever they are for. After that each needs a long wait first (`waitLonger`). */
export const MAX_REPAIRS = 60
/** Repairs a long wait gives back. */
const REFILL = 5
/** Waits before a run tries again what it could not repair; the last one repeats. */
export const LONG_WAITS = [5, 15, 30, 60].map(m => m * MINUTE)
/** Pauses before a job blocked by a usage or rate limit is sent again: about ten hours in all, then hourly (`waitLonger`). */
export const LIMIT_WAITS = [5, 15, 30, 60, 60, 60, 60, 60, 60, 60, 60, 60].map(m => m * MINUTE)
/** Pauses before a failed job is sent again. */
export const RETRY_WAITS = [0, 30_000, 2 * MINUTE]
/** Times a phase goes back to the team for the same unmet requirement. */
const MAX_REWORK = 2

/** As the CLIs word it: “You've hit your 5-hour limit · resets 11:30pm”, “Codex usage limit reached”, or the provider's own error. */
const LIMIT = /usage limit|rate.?limit|hit (?:your|the)\b[^.\n]{0,40}\blimit|limit reached|quota|too many requests|\b429\b|\b529\b|overloaded|at capacity/i
/** Nothing here can sign in or install: one more try, then at long intervals until someone did. */
const SIGN_IN = /not (?:logged|signed) in|log ?in again|sign ?in|authenticat|unauthori[sz]ed|invalid api key|no key for|\b401\b|enoent|not installed|not found on path/i

/** GitHub or the network, not the work: it may be back later. */
const OUTSIDE = /could not resolve|resolve host|timed? ?out|timeout|network|connection|offline|unreachable|HTTP 5\d\d|\b50[234]\b|temporarily|try again later/i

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
  // The person stopped the run, or a turn in its chat.
  if (o.noteCode?.code === 'stopped' || o.noteCode?.code === 'turnStopped') return null
  return goOn(o, o.unattended ??= { tries: {}, total: 0 }, now) ?? waitLonger(o)
}

/**
 * Nothing to repair or decide right now: the same job again after a while, at most an hour apart and without end. A
 * sign-in, a reset limit or a returned network then lets the run go on by itself.
 */
export function waitLonger(o: Orchestration): number {
  const s = o.unattended ??= { tries: {}, total: 0 }
  const key = 'wait:' + (o.phases.find(p => p.status !== 'done')?.id ?? 'end')
  const n = s.tries[key] ?? 0
  s.tries[key] = Math.min(n + 1, 1000)
  s.total = Math.min(s.total, MAX_REPAIRS - REFILL)
  delete s.tries.plan
  const who = personaOf(o, o.noteCode?.persona)
  if (who) forget(o, who.id)
  return LONG_WAITS[Math.min(n, LONG_WAITS.length - 1)]!
}

/** The persona's next job starts a new conversation. */
function forget(o: Orchestration, id: string) {
  if (o.talks?.[id] !== undefined) o.talks[id] = o.talks[id] === -1 ? AFTER_PHASES : -1
}

/** Settles or repairs what holds the run, and how long to wait first; null when there is nothing to do about it now. */
function goOn(o: Orchestration, s: UnattendedState, now: number): number | null {
  // Used up: a long wait comes before the next repair, so nothing irreversible is decided for want of tries.
  if (s.total >= MAX_REPAIRS) return null
  // GitHub may or may not have made an issue: the engine looks for it (`reconcileCreation`) before anything is sent again.
  const sent = o.tracker?.creating
  if (sent && sent.candidate === undefined) {
    for (const d of o.decisions ?? []) if (d.kind === 'publication' && d.status === 'pending') d.status = 'cancelled'
    const key = 'issue:' + (sent.task ?? sent.phase ?? 'run')
    const n = s.tries[key] ?? 0
    if (take(s, key, LONG_WAITS.length + 1)) return n ? LONG_WAITS[n - 1]! : MINUTE
    return giveUpDelivery(o, `GitHub did not say whether it made the issue “${sent.title}”.`)
  }
  const i = o.phases.findIndex(p => p.status !== 'done')
  const p = o.phases[i]
  const scope = p?.id ?? 'end'
  const code = o.noteCode

  // A worker's change that does not apply: once more as it is, then the lead brings it in by hand.
  const conflict = p?.tasks?.find(t => t.integration === 'conflict')
  if (p && conflict) {
    if (take(s, 'merge:' + conflict.id, 1)) return 0
    const where = conflict.workspace?.path ? ` Its version is in ${conflict.workspace.path}.` : ''
    leadTakes(o, i, conflict, `The change could not be brought into the project${code?.detail ? `: ${code.detail}` : ''}.${where} ` +
      `Bring what is good of it into the project by hand and check it.\n${conflict.report ?? ''}`, now)
    return 0
  }
  if (code) return retry(o, s, scope, i, now)

  const pending = o.decisions?.filter(d => d.status === 'pending') ?? []
  if (pending.length) {
    let moved = false
    for (const d of pending) {
      if (d.status !== 'pending') continue
      moved = settleDecision(o, s, d, now) || moved
    }
    return moved ? 0 : null
  }
  if (o.plan && awaitingPlan(o)) return approvePlan(o, s, now) ? 0 : null
  if (p) {
    // Held without a question: a review is owed that the round limit leaves no room for.
    if (p.status !== 'pending' && moreRounds(o, s, p)) return 0
    const next = nextJob(o)
    // Ready to close but for tasks a rebuild left queued (records of older builds).
    if (next.kind === 'close' && dropQueued(o, p, now)) return 0
    if (next.kind !== 'hold') return null
    if (rewriteBlocked(o, p) || p.summary !== undefined && (managed(o) && !managedReviewComplete(o, p) || !!p.rounds.at(-1)?.rewritten)) {
      waive(o, p, 'Not every change was reviewed: the review rounds are used up or a reviewer could not answer.')
      return 0
    }
    if (o.lastCheck === 'added' && o.checks >= MAX_CHECKS && !unconfirmed(o)) {
      endUnconfirmed(o, 'The last goal check added this work, and no further check is left to confirm it.')
      waive(o, p, 'The last goal check added this phase, and no further check is left to confirm it.')
      return 0
    }
    return null
  }
  if (o.outcome?.kind === 'incomplete' && o.outcome.reason === 'noProgress' && o.checks < MAX_CHECKS && take(s, 'goal', 2)) {
    const gap = o.checkDetail ? ` What it said: ${o.checkDetail}` : ''
    return addMessage(o, 'Mango: the completion check said the goal is not met, but no work was added. Add the phase that closes the gap, ' +
      `or keep the plan if the goal is met after all.${gap}`, {}, now) ? 0 : null
  }
  if (canRecheck(o) && take(s, 'recheck:' + (o.completionCycle ?? 0), 1) && requestRecheck(o)) return 0
  // Every phase is done: the run ends and says what nobody could confirm.
  if (nextJob(o).kind !== 'hold') return null
  const open = o.phases.filter(x => closureHolds(o, x).length || managed(o) && !managedReviewComplete(o, x))
  for (const x of open) waive(o, x, 'Not proven: ' + (closureHolds(o, x).join('; ') || 'its review is incomplete'))
  if (unconfirmed(o)) return open.length ? 0 : null
  endUnconfirmed(o, o.checkDetail ? 'The goal check found work missing: ' + o.checkDetail : 'No goal check could confirm that the goal is met.')
  return 0
}

/** The run may end without a confirmed goal, as unverified. New work or a new goal from the person clears it. */
function endUnconfirmed(o: Orchestration, why: string) {
  (o.unattended ??= { tries: {}, total: 0 }).unconfirmed = why.slice(0, 1000)
  delete o.outcome
}

/** The phase goes on without the reviews and proof it still owes. */
function waive(o: Orchestration, p: Phase, why: string) {
  p.waived = why.slice(0, 2000)
  for (const d of o.decisions ?? []) if (d.kind === 'closure' && d.phase === p.id && d.status === 'pending') d.status = 'cancelled'
}

/** Mango stops delivering through Git and GitHub; the team goes on with the work itself. Nothing is pushed or merged after it. */
function giveUpDelivery(o: Orchestration, why: string): number | null {
  if (!o.policy || o.policy.dropped !== undefined) return null
  o.policy.dropped = why.replace(/\s+/g, ' ').trim().slice(0, 500) || 'GitHub could not be used.'
  if (o.tracker) {
    delete o.tracker.creating
    delete o.tracker.pushPending
    o.tracker.problem = o.policy.dropped
  }
  for (const p of o.phases) if (p.delivery?.integrating) delete p.delivery.integrating
  for (const d of o.decisions ?? []) if (d.kind === 'publication' && d.status === 'pending') d.status = 'cancelled'
  return 0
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
const REOPEN_MS = 7 * 24 * 60 * MINUTE
/** One that ran this long before the interruption, or rested this long after it, did not cause it. */
const REOPEN_CALM_MS = 30 * MINUTE
const MAX_REOPENS = 20

/** Whether something other than the person or the work stopped the run, not too long ago. */
export function interrupted(o: Orchestration, now: number): boolean {
  const code = o.noteCode?.code
  return !!o.settings.unattended && o.status === 'paused' && !o.archived && now - o.updatedAt <= REOPEN_MS && (code === 'closed' || code === 'coordinatorGone')
}

/**
 * Whether a run that Mango closing, or its environment's coordinator going away, interrupted goes on by itself. Counted in
 * the record when it follows quickly, so a run that takes Mango down with it does not do so forever.
 */
export function reopens(o: Orchestration, now: number): boolean {
  if (!interrupted(o, now)) return false
  const code = o.noteCode!.code
  if (now - o.updatedAt > REOPEN_CALM_MS) return true
  return take(o.unattended ??= { tries: {}, total: 0 }, `${code}:${o.phases.find(p => p.status !== 'done')?.id ?? 'end'}`, MAX_REOPENS)
}

function decide(o: Orchestration, d: Decision, answer: string, action: NonNullable<Decision['action']>): boolean {
  if (!answerDecision(o, d.id, d.revision, answer, action)) return false
  d.auto = true
  return true
}

function settleDecision(o: Orchestration, s: UnattendedState, d: Decision, now: number): boolean {
  switch (d.kind) {
    case 'plan': return approvePlan(o, s, now, d)
    case 'question': {
      if (take(s, 'question:' + (d.task ?? d.phase), 5) && decide(o, d,
        'Nobody is there to ask. Decide yourself: take the option that serves the goal best and is easy to change later, go on, and name your choice and why in your report.', 'answer')) return true
      // One that only asks: the lead does the task.
      const i = o.phases.findIndex(p => p.id === d.phase)
      const t = o.phases[i]?.tasks?.find(x => x.id === d.task && x.status !== 'done')
      d.status = 'cancelled'
      if (t) leadTakes(o, i, t, `The worker could not go on without an answer to: ${d.question}\nDecide it yourself and finish the task.`, now)
      return true
    }
    case 'dependency': {
      if (take(s, 'dependency:' + d.phase, 3) && decide(o, d, 'The lead takes the failed task over.', 'answer')) return true
      // Nothing failed, yet nobody can start these tasks: the lead does them.
      const i = o.phases.findIndex(p => p.id === d.phase)
      const stuck = o.phases[i]?.tasks?.filter(t => t.status === 'pending') ?? []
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
    // Asked by a driver that cannot look for the issue itself.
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
  if (!p || p.status === 'done' || d.revision !== (p.revision ?? 0)) {
    // Asked about something that is over: what still holds the phase is asked again.
    d.status = 'cancelled'
    return true
  }
  // The person's notes the lead has addressed: nobody is asked to confirm them.
  for (const b of o.batches ?? []) for (const item of b.items) if (item.status === 'addressed' && (!item.phase || item.phase === p.id)) item.status = 'verified'
  const holds = closureHolds(o, p, true)
  if (!holds.length && decide(o, d, '', 'approve')) return true
  if (moreRounds(o, s, p)) return true
  if (repairable(o, p)) {
    if (canRequestRewrite(o, p) && take(s, 'rework:' + p.id, MAX_REWORK)) {
      // Room for the review a rebuilt phase owes.
      if (reviewersOf(o).length && o.settings.reviewRounds) roundsFor(o, s, p, p.rounds.length + 1)
      return decide(o, d, `Mango cannot close this phase yet. Still missing:\n${holds.map(h => '- ' + h).join('\n')}`.slice(0, 4000), 'changes')
    }
  }
  const why = `Mango went on by itself. Not proven: ${holds.join('; ') || 'its review is incomplete'}`.slice(0, 2000)
  if (!managed(o) && decide(o, d, why, 'accept') && !closureHolds(o, p).length) return true
  waive(o, p, why)
  return true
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

/**
 * A worker's task whose folder or result cannot be used goes to the lead, in the project folder itself: the same worktree
 * would only be refused again. What the worker made stays where it is.
 */
function leadTakes(o: Orchestration, i: number, t: PhaseTask, note: string, now: number) {
  // A record keeps these only for a task with a worktree of its own (`runRecord.ts`).
  delete t.integration
  delete t.changes
  delete t.workspace
  delete t.resolvedTree
  t.isolated = false
  failTask(o, i, t.id, note, now)
}

/** A failed job: again after a pause, then in a new conversation, then around it where the run can do without. */
function retry(o: Orchestration, s: UnattendedState, scope: string, i: number, now: number): number | null {
  const code = o.noteCode!
  const who = personaOf(o, code.persona)
  switch (code.code) {
    case 'daybreak':
      if (withoutReviewer(o, s, i, [code.persona, ...(code.blockedReviewers ?? [])], now)) return 0
      break
    case 'turnError': case 'unreadable': case 'workflow': case 'trackerFailed': case 'pushFailed': break
    // There is nobody to go on with.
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
    if (who && (n > 0 || code.code === 'daybreak')) forget(o, who.id)
    return SIGN_IN.test(code.detail ?? '') ? 30_000 : RETRY_WAITS[n]!
  }
  if (who?.role === 'reviewer') return withoutReviewer(o, s, i, [who.id], now) ? 0 : null
  // A worker whose turn could not begin or be collected. An ordinary failed turn went to the lead at once.
  if (who?.role === 'worker') {
    const at = o.phases.findIndex(x => x.tasks?.some(t => t.persona === who.id && t.status === 'working'))
    const t = o.phases[at]?.tasks?.find(x => x.persona === who.id && x.status === 'working')
    if (!t || !take(s, 'handover:' + t.id, 1)) return null
    const where = t.workspace?.path ? ` What the worker made is in ${t.workspace.path}.` : ''
    leadTakes(o, at, t, `The worker could not finish: ${code.detail ?? 'no detail'}.${where} Do the task in the project folder. ` +
      'Uncommitted changes there that are not the team\'s are the person\'s: leave them as they are and out of your commits.', now)
    return 0
  }
  return code.code === 'workflow' || code.code === 'trackerFailed' || code.code === 'pushFailed' ? delivery(o, s, code, o.phases[i], now) : null
}

/** Git or GitHub refused what a delivery needs, again and again: the lead repairs it, or the run goes on without. */
function delivery(o: Orchestration, s: UnattendedState, code: OrchestrationNote, p: Phase | undefined, now: number): number | null {
  const detail = code.detail ?? 'The delivery check failed.'
  // Saving the run itself failed: that is not GitHub's doing, and nothing may go on unsaved.
  if (/could not save|active driver|disk space/i.test(detail)) return null
  // The person said they push themselves, and is not here to: nothing for the lead to repair.
  if (o.policy?.push === false && /^Publish \S+ at the verified commit/.test(detail)) return giveUpDelivery(o, detail)
  const scope = p?.id ?? 'end'
  const outside = OUTSIDE.test(detail) || SIGN_IN.test(detail)
  // Before the phase has a result the lead has nothing to repair: the person may only be on another branch for a moment.
  if (outside || code.code === 'workflow' && p && p.summary === undefined) {
    const n = s.tries['outside:' + scope] ?? 0
    if (take(s, 'outside:' + scope, outside ? LONG_WAITS.length : 2)) return LONG_WAITS[n]!
    return giveUpDelivery(o, detail)
  }
  if (code.code === 'workflow' && p?.summary !== undefined && p.waived === undefined && canRequestRewrite(o, p) && take(s, 'rework:' + p.id, MAX_REWORK)) {
    const d = ask(o, { kind: 'closure', revision: p.revision ?? 0, phase: p.id, question: detail.slice(0, 2000) }, now)
    if (d) {
      if (reviewersOf(o).length && o.settings.reviewRounds) roundsFor(o, s, p, p.rounds.length + 1)
      if (decide(o, d, `Mango's check before delivery failed: ${detail}\nFind the cause, fix it and verify it.`.slice(0, 4000), 'changes')) return 0
    }
  }
  if (managed(o) && p?.summary !== undefined && p.waived === undefined) {
    waive(o, p, 'Mango\'s check before delivery kept failing: ' + detail)
    return 0
  }
  return giveUpDelivery(o, detail)
}

/** A reviewer that cannot answer: its review counts as incomplete, never as an approval (`waive` in a managed run). */
function withoutReviewer(o: Orchestration, s: UnattendedState, i: number, ids: (string | undefined)[], now: number): boolean {
  const job = nextJob(o)
  if (job.kind !== 'review' || job.phase !== i) return false
  const gone = job.personas.filter(id => ids.includes(id))
  if (!gone.length || !take(s, `skip:${gone.join()}:${o.phases[i]!.id}`, MAX_REVIEW_ROUNDS)) return false
  for (const id of gone) incompleteReview(o, i, job.round, id, now)
  return true
}

