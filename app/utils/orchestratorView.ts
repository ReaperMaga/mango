/**
 * How the interface reads an orchestration: its state in one word or phrase (as stable keys the components
 * translate), the ripeness it shows, and the segments of its progress meter. Plain TypeScript, runnable in
 * Node (`tests/orchestratorView.test.ts`).
 */

import type { ThreadStatus } from '../types/chat.ts'
import type { CiWait, Finding, Orchestration, OrchestrationStatus, Phase, PhaseDelivery } from '../types/orchestration.ts'
import type { EnvironmentCheck, Job, OrchestrationStats, PersonaState } from './orchestration.ts'
import { clampRounds, dueReviewers, findingBlocks, ISSUE_PREFIX, MAX_CHECKS, reviewersOf, roundNeedsFix, waitingMessages } from './orchestration.ts'
import { owedRechecks } from './runReviewImpact.ts'
import { canRequestRewrite, rewriteBlocked } from './runDecisions.ts'
import { instructions, managed } from './executionPolicy.ts'
import { managedReviewComplete } from './orchestrationWorkflow.ts'
import { criterionState } from './criterionEvidence.ts'
import { redactCredentials } from './runRedaction.ts'
import { baseName } from './paths.ts'
import { runOutcome, type RunResult } from './runFacts.ts'

/** The header has room for a name and a one-line preview, without repeating the goal as both. */
export function runHeader(run: Pick<Orchestration, 'title' | 'goal' | 'tracker' | 'projectPath'>) {
  const goal = redactCredentials(run.goal).trim()
  const first = goal.split('\n', 1)[0]!.trim()
  const subject = run.tracker?.issueTitle?.replace(ISSUE_PREFIX, '').trim()
  const title = run.title.trim() || (first.length <= 48 ? first : subject || baseName(run.projectPath))
  const preview = first === title ? goal.slice(first.length).trim() : goal
  return { title, preview: preview.replace(/\s+/g, ' ') }
}

/** What a phase is busy with, by the job that runs in it. */
export type PhaseDoing = 'assigning' | 'working' | 'building' | 'reviewing' | 'fixing' | 'closing'

export type RunState =
  | { key: 'draft' }
  | { key: 'planning' }
  | { key: 'phase'; n: number; total: number; doing: PhaseDoing }
  | { key: 'checking' }
  | { key: 'steering' }
  | { key: 'wrapping' }
  | { key: 'pausing' }
  | { key: 'needs-you' }
  | { key: 'paused' }
  | { key: 'stopped' }
  | { key: 'interrupted' }
  | { key: 'incomplete' }
  | { key: 'unverified' }
  | { key: 'exceptions' }
  | { key: 'done' }
  | { key: 'failed' }

const DOING: Partial<Record<Job['kind'], PhaseDoing>> = {
  assign: 'assigning', work: 'working', build: 'building', review: 'reviewing', fix: 'fixing', close: 'closing',
}

/**
 * The run's state as the person reads it. While it runs: Pausing once asked to, "Needs you" while a persona's
 * chat waits for an approval or an answer, else what the next job is. Once it rests, the shared classification
 * (`runOutcome`) decides: a pause the person asked for with Stop reads as stopped, one Mango's closing left as
 * interrupted, and an ending only reads as done when the saved record proves it; otherwise incomplete, unverified
 * or done with accepted exceptions.
 */
export function runState(o: Orchestration, stats: Pick<OrchestrationStats, 'job' | 'personas'> | null, pausing = false): RunState {
  switch (o.status) {
    case 'draft': return { key: 'draft' }
    case 'failed': return { key: 'failed' }
    case 'done': case 'paused': {
      const result = runOutcome(o)
      if (result === 'complete') return { key: 'done' }
      if (result === 'stopped' || result === 'interrupted' || result === 'incomplete' || result === 'unverified' || result === 'exceptions' || result === 'paused') return { key: result }
      return { key: 'paused' }
    }
  }
  if (pausing) return { key: 'pausing' }
  if (stats?.personas.some(p => p.state === 'waiting')) return { key: 'needs-you' }
  const job = stats?.job
  if (job?.kind === 'hold') return { key: 'needs-you' }
  if (!job || job.kind === 'plan') return { key: 'planning' }
  if ('phase' in job) return { key: 'phase', n: job.phase + 1, total: o.phases.length, doing: DOING[job.kind] ?? 'working' }
  if (job.kind === 'check') return { key: 'checking' }
  if (job.kind === 'steer') return { key: 'steering' }
  return { key: 'wrapping' }
}

/** The ripeness dot a run shows: half and breathing while it works, full blush when it needs the person. An ending the
 * record cannot prove (incomplete, unverified) needs the person too; accepted exceptions are an ending. */
export function runRipeness(state: RunState): ThreadStatus {
  switch (state.key) {
    case 'planning': case 'phase': case 'checking': case 'steering': case 'wrapping': case 'pausing': return 'running'
    case 'needs-you': case 'incomplete': case 'unverified': return 'waiting'
    case 'done': case 'exceptions': return 'done'
    case 'failed': return 'error'
    default: return 'working'
  }
}

/** The text grade a state's words take ('' for the quiet ones). */
export function runTone(state: RunState): '' | 'running' | 'waiting' | 'done' | 'error' {
  if (state.key === 'exceptions') return 'waiting'
  const r = runRipeness(state)
  return r === 'working' || r === 'queued' ? '' : r
}

export interface MeterSegment {
  /** Index into `phases`. */
  phase: number
  /** `skipped`: the person closed the phase's issue before it started (a quiet full mark, not a done one). */
  state: 'done' | 'skipped' | 'current' | 'pending'
  /** 0..1 of the segment filled. */
  fill: number
}

/**
 * The meter's segments: one per phase, done ones full, the current one filled as far as the run is within it,
 * pending ones empty. Empty while there is no plan.
 */
export function meterSegments(o: Orchestration, stats: Pick<OrchestrationStats, 'phase' | 'phasesDone' | 'progress'> | null): MeterSegment[] {
  const total = o.phases.length
  if (!total) return []
  const done = stats?.phasesDone ?? o.phases.filter(p => p.status === 'done').length
  // `statsOf` spreads 92% of the bar over the phases: what is left past the done ones is the current phase's share.
  const within = stats ? Math.max(0, Math.min(1, (stats.progress * total) / 0.92 - done)) : 0
  return o.phases.map((p, i): MeterSegment => {
    if (p.skipped) return { phase: i, state: 'skipped', fill: 1 }
    if (p.status === 'done') return { phase: i, state: 'done', fill: 1 }
    if (i === stats?.phase && o.status !== 'draft') return { phase: i, state: 'current', fill: Math.max(0.08, within) }
    return { phase: i, state: 'pending', fill: 0 }
  })
}

/** Follow the live phase unless a specific phase is being inspected. A lead can revise the plan
 * between jobs, so an explicit selection follows the phase id, never its position. */
export function selectedPhaseIndex(phases: Pick<Phase, 'id'>[], current: number | null, chosen: string | null): number {
  const match = chosen === null ? -1 : phases.findIndex(phase => phase.id === chosen)
  if (match >= 0) return match
  return current !== null && phases[current] ? current : phases.length - 1
}

/** What a phase reads as: its status, or `skipped` when the person closed its issue before it started. */
export const phaseState = (p: Pick<Phase, 'status' | 'skipped'>): Phase['status'] | 'skipped' => (p.skipped ? 'skipped' : p.status)

/** Ids of the runs that exist: their team chats are listed under the run, not among the project's chats. */
export const runIds = (runs: readonly Pick<Orchestration, 'id'>[]): Set<string> => new Set(runs.map(o => o.id))

/** A cost in dollars, as short as it reads well; null for unknown. */
export function formatCost(usd: number | null): string | null {
  if (usd === null || !Number.isFinite(usd)) return null
  if (usd > 0 && usd < 0.01) return '<$0.01'
  return `$${usd.toFixed(usd >= 100 ? 0 : 2)}`
}

/**
 * Whether a sidebar filter (lower-cased, trimmed; empty matches) finds the run: by its title (or goal's first
 * line), a persona's name, or a team chat's title. `names`: limit the names to the visible group, including translations.
 */
export function runMatches(o: Orchestration, chats: readonly { title: string }[], query: string, names?: readonly string[]): boolean {
  if (!query) return true
  const has = (s: string) => s.toLocaleLowerCase().includes(query)
  return has(runHeader(o).title) || has(redactCredentials(o.goal).split('\n')[0] ?? '') || (names ? names.some(has) : o.personas.some(p => has(redactCredentials(p.name)))) || chats.some(c => has(c.title))
}

/** What a persona's dot shows: `idle` is the quiet hollow mark (`RipenessDot`'s own `idle`). */
export type PersonaRipeness = ThreadStatus | 'idle'

/**
 * A persona's ripeness, the same in the sidebar and the overview: from its state in the run while the run is live
 * (idle quiet, working active, needs you, failed), settled once the run is done. Only without a state (no stats
 * yet) does its chat's own status stand in; a chat rests at `working` after every turn, so it says little here.
 */
export function personaRipeness(state: PersonaState | null | undefined, runStatus: OrchestrationStatus, chatStatus?: ThreadStatus | null): PersonaRipeness {
  if (runStatus === 'done') return 'done'
  switch (state) {
    case 'working': return 'running'
    case 'waiting': return 'waiting'
    case 'failed': return 'error'
    case 'idle': return 'idle'
    default: return chatStatus ?? 'idle'
  }
}

/**
 * The lead's answer (or an older log line) as the person reads it: each finding id it names (`f-…`) replaced by
 * the finding's title, quoted. Ids nobody knows stay as they are. The agents' prompts keep the ids.
 */
export function withFindingTitles(text: string, findings: readonly Pick<Finding, 'id' | 'title'>[]): string {
  if (!findings.length) return text
  const titles = new Map(findings.map(f => [f.id, f.title]))
  return text.replace(/\[?\b(f-[a-z0-9]+)\b\]?/gi, (whole, id: string) => {
    const title = titles.get(id)
    return title ? `“${title}”` : whole
  })
}

/** One line of the log as plain text: markdown's marks (emphasis, code, links, headings) taken out. */
export function plainLine(text: string): string {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(`+)([^`]+)\1/g, '$2')
    .replace(/(\*\*|__|~~)(?=\S)([^]*?\S)\1/g, '$2')
    // Single * or _ only around words, so snake_case and 2*3 stay.
    .replace(/(^|[^\w*])\*(?=\S)([^*]*?\S)\*(?!\w)/g, '$1$2')
    .replace(/(^|\W)_(?=\S)([^_]*?\S)_(?!\w)/g, '$1$2')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Why a GitHub repository name will not do, as the backend checks it (`github.rs` `valid_repo_name`): `empty`, or
 * `chars` (letters, digits, `.`, `-` and `_`, at most 100, not `.`/`..`, not ending in `.git`); null when it will.
 */
export function repoNameProblem(name: string): 'empty' | 'chars' | null {
  const n = name.trim()
  if (!n) return 'empty'
  if (n.length > 100 || n === '.' || n === '..' || !/^[A-Za-z0-9._-]+$/.test(n) || n.toLowerCase().endsWith('.git')) return 'chars'
  return null
}

/** A repository name from the project's folder name, made valid: other characters become `-`. */
export function repoNameFrom(projectPath: string): string {
  const folder = projectPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? ''
  let n = folder.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-{2,}/g, '-')
  n = n.replace(/^[-.]+|[-.]+$/g, '').replace(/\.git$/i, '').slice(0, 100).replace(/[-.]+$/, '')
  return n && n !== '.' && n !== '..' ? n : 'project'
}

/** What `coordinator_check` found in an environment (`EnvironmentCheck`, the engine's). */
export type CoordinatorCheck = EnvironmentCheck

/** One thing a run in the environment needs, and whether it is there. */
export type WhereCheck =
  | { id: 'node'; ok: boolean; version: string | null }
  | { id: 'cli'; ok: boolean; cli: 'claude' | 'codex' | 'opencode' }
  | { id: 'gh'; ok: boolean; gh: CoordinatorCheck['gh'] }
  | { id: 'mode'; ok: boolean }

/**
 * What a run driven in the environment needs, as the setup lists it: Node 20 or newer, each team agent's CLI (a
 * provider runs Claude Code), `gh` signed in there when it plans on GitHub, and Full auto (nobody is there to answer).
 * Without a check yet only the mode is known.
 */
export function whereChecks(o: Pick<Orchestration, 'personas' | 'settings' | 'tracker'>, check: CoordinatorCheck | null): WhereCheck[] {
  const out: WhereCheck[] = []
  if (check) {
    out.push({ id: 'node', ok: !!check.node && check.nodeOk, version: check.node })
    const clis = [...new Set(o.personas.map(p => (p.agent === 'codex' || p.agent === 'opencode' ? p.agent : 'claude')))]
    for (const cli of clis) out.push({ id: 'cli', ok: !!check.clis[cli], cli })
    if (o.tracker) out.push({ id: 'gh', ok: check.gh === 'ready', gh: check.gh })
  }
  out.push({ id: 'mode', ok: o.settings.mode === 'auto' })
  return out
}

/** Why a run that rests is not simply done, as stable keys (`runUI.why_<key>`). */
export type OutcomeReason =
  | 'noProgress' | 'checkLimit' | 'phaseLimit' | 'noCheck' | 'verification' | 'outstanding' | 'decisions' | 'messages' | 'publication'
  | 'stopped' | 'interrupted' | 'failed' | 'exception'

export interface OutcomeItem {
  /** The phase's id (for navigation) and title. */
  phase: string
  title: string
  /** What is left or open in it. */
  kind: 'phase' | 'tasks' | 'integration' | 'skipped' | 'accepted' | 'criterion' | 'finding' | 'review'
  /** The phase's state for `phase`; the criterion's result for `criterion`. */
  state?: string
  /** A count (`tasks`, `integration`, `finding`, `review`), or the words it is about (`accepted`, `criterion`). */
  n?: number
  text?: string
}

export interface RunOutcomeView {
  result: RunResult
  /** Most telling first, without repeats. */
  reasons: OutcomeReason[]
  /** The engine's own words on the ending (`outcome.detail`), plain text. */
  detail?: string
  outstanding: OutcomeItem[]
  exceptions: OutcomeItem[]
  unverified: OutcomeItem[]
  /** Items left out of each list past `limit`. */
  more: { outstanding: number; exceptions: number; unverified: number }
  /** Resume would start another completion check: one more turn of the lead, on its model. */
  checkOnResume: boolean
}

/**
 * What a phase leaves unverified, from its record: acceptance criteria not proven by current evidence (with the state shown), findings
 * still open at or above their reviewer's strictness (`blocksAt`), and reviews that came back incomplete. A skipped
 * phase has none: it is an exception, not a check.
 */
export function phaseUnverified(o: Orchestration, p: Phase): OutcomeItem[] {
  if (p.skipped) return []
  const at = { phase: p.id, title: p.title }
  const out: OutcomeItem[] = []
  // Shown from current evidence (`criterionState`), never the stored result alone: a pass from an earlier revision,
  // an outdated or interrupted run reads as unverified.
  for (const c of p.criteria ?? []) {
    const state = criterionState(p, c)
    if (state !== 'passed') out.push({ ...at, kind: 'criterion', state, text: c.description })
  }
  let findings = 0
  let reviews = 0
  for (const round of p.rounds) for (const review of round.reviews) {
    if (review.verdict === 'incomplete') reviews++
    findings += review.findings.filter(f => f.status !== 'fixed' && findingBlocks(o, review.persona, f)).length
  }
  if (findings) out.push({ ...at, kind: 'finding', n: findings })
  if (reviews) out.push({ ...at, kind: 'review', n: reviews })
  return out
}

const RESTING: RunResult[] = ['incomplete', 'unverified', 'exceptions', 'stopped', 'interrupted', 'failed', 'paused']

/**
 * What a run's ending (or rest) says beyond its one word: why it is not simply done, what is left, what was accepted
 * as an exception and what stays unverified, each kept apart. Read only from the saved record (the same one every
 * computer and the phone load), so a reload, the history and a mirrored copy show the same thing. Null while it runs
 * or when it is plainly complete. `next`: the job the record gives next (`stats.job`), to say whether Resume asks for
 * another check.
 */
export function runOutcomeView(o: Orchestration, next?: Job | null, limit = 6): RunOutcomeView | null {
  if (o.status === 'draft' || o.status === 'running') return null
  const result = runOutcome(o)
  if (!RESTING.includes(result)) return null
  const reasons = new Set<OutcomeReason>()
  if (result === 'stopped' || result === 'interrupted' || result === 'failed') reasons.add(result)
  const r = o.outcome?.reason
  if (r === 'noProgress' || o.lastCheck === 'stuck') reasons.add(r === 'phaseLimit' ? 'phaseLimit' : 'noProgress')
  if (r === 'checkLimit' || o.lastCheck === 'added' && o.checks >= MAX_CHECKS) reasons.add('checkLimit')
  if (r === 'phaseLimit') reasons.add('phaseLimit')

  const outstanding: OutcomeItem[] = []
  const exceptions: OutcomeItem[] = []
  const unverified: OutcomeItem[] = []
  for (const p of o.phases) {
    const at = { phase: p.id, title: p.title }
    if (p.skipped) {
      exceptions.push({ ...at, kind: 'skipped' })
      continue
    }
    if (p.closure?.exception && p.closure.revision === (p.revision ?? 0)) exceptions.push({ ...at, kind: 'accepted', text: p.closure.exception })
    if (p.status !== 'done') outstanding.push({ ...at, kind: 'phase', state: p.status })
    else {
      const open = p.tasks?.filter(t => t.status === 'pending' || t.status === 'working').length ?? 0
      if (open) outstanding.push({ ...at, kind: 'tasks', n: open })
      const unmerged = p.tasks?.filter(t => t.isolated && t.status === 'done' && t.integration !== 'integrated').length ?? 0
      if (unmerged || p.delivery?.integrating) outstanding.push({ ...at, kind: 'integration', n: unmerged })
    }
    unverified.push(...phaseUnverified(o, p))
  }
  if (outstanding.length) reasons.add('outstanding')
  if (o.decisions?.some(d => d.status === 'pending')) reasons.add('decisions')
  if (waitingMessages(o).length) reasons.add('messages')
  if (o.tracker?.pushPending || o.tracker?.creating) reasons.add('publication')
  if (result === 'unverified' || result === 'incomplete' || o.outcome?.kind === 'incomplete') {
    if ((r === 'verification' || o.status === 'done') && (!o.checks || o.lastCheck !== 'complete')) reasons.add('noCheck')
    if (result === 'unverified' || unverified.length) reasons.add('verification')
  }
  if (exceptions.length && (result === 'exceptions' || reasons.size === 0)) reasons.add('exception')
  if (result === 'incomplete' && !reasons.size) reasons.add('outstanding')
  const cut = (list: OutcomeItem[]) => list.slice(0, limit)
  return {
    result,
    reasons: [...reasons],
    detail: o.outcome?.detail?.trim() || undefined,
    outstanding: cut(outstanding), exceptions: cut(exceptions), unverified: cut(unverified),
    more: { outstanding: Math.max(0, outstanding.length - limit), exceptions: Math.max(0, exceptions.length - limit), unverified: Math.max(0, unverified.length - limit) },
    checkOnResume: o.status !== 'done' && next?.kind === 'check',
  }
}

/**
 * The saved completion gate asks for a follow-up: the last check found the goal unmet (or the limit was reached) and
 * nothing new is queued. True whatever the displayed state (an interruption or a stop on top of it keeps it), so Resume
 * is never advised while it would only hold again.
 */
export function followUpNeeded(o: Pick<Orchestration, 'status' | 'outcome' | 'messages' | 'archived'>): boolean {
  return o.status !== 'done' && o.status !== 'draft' && o.outcome?.kind === 'incomplete' && !waitingMessages(o as Orchestration).length
}

/** A goal edit resets completion before its steering message reaches the lead. */
export function followUpQueued(o: Pick<Orchestration, 'status' | 'outcome' | 'messages'>): boolean {
  return (o.status === 'paused' || o.status === 'failed') &&
    waitingMessages(o as Orchestration).length > 0
}

/**
 * A paused run that waits only on closure decisions (sign-off, or what the review limit left open). Its settings stay
 * editable, so raising the review limit lets another repair and recheck happen without accepting an exception; Resume
 * is legitimate only once the record gives a job other than the hold (`resumable`).
 */
export function closureWait(o: Orchestration): boolean {
  const pending = o.decisions?.filter(d => d.status === 'pending') ?? []
  return o.status === 'paused' && !!o.waiting && pending.length > 0 && pending.every(d => d.kind === 'closure')
}

/** Required review after a rewrite and managed review cannot be waived at sign-off. */
export function reviewRequired(o: Orchestration, p: Phase) {
  const first = p.rounds.findLastIndex(r => r.rewritten) + 1
  return rewriteBlocked(o, p) || managed(o) && !managedReviewComplete(o, p) || owedRechecks(o, p, r => dueReviewers(o, p, r)).length > 0 ||
    first > 0 && reviewersOf(o).some(w => !p.rounds[first]?.reviews.some(v => v.persona === w.id))
}

export function reviewCap(o: Orchestration, p: Phase) {
  if (canRequestRewrite(o, p)) return null
  return reviewRequired(o, p) ? 'mandatoryCap' : 'reviewCap'
}

/** Preserve diagnostic data without the engine's default instruction to retry a consumed check. */
export function recoveryFailure(o: Orchestration) {
  if ((o.status !== 'failed' && o.status !== 'paused') || !o.noteCode) return null
  const { code, detail, tag, persona } = o.noteCode
  if (code !== 'turnError' && code !== 'turnStopped' && code !== 'unreadable') return null
  const message = code === 'turnStopped' ? 'stoppedTurn' : code === 'unreadable' ? 'unreadableTurn' : 'turnFailed'
  return { message, detail: [o.personas.find(p => p.id === persona)?.name, detail || tag].filter(Boolean).join(' · ') } as const
}

/** The unfinished phase a pending closure decision holds after its last allowed review round. */
export function reviewLimitPhase(o: Orchestration): Phase | null {
  if (!reviewersOf(o).length) return null
  const max = clampRounds(o.settings.reviewRounds)
  const phase = o.phases.find(p => p.status !== 'done')
  if (!phase || !phase.rounds.length || phase.rounds.length < max) return null
  const cappedClosure = !canRequestRewrite(o, phase) && o.decisions?.some(d =>
    d.kind === 'closure' && d.status === 'pending' && d.phase === phase.id)
  return cappedClosure || reviewRequired(o, phase) || roundNeedsFix(phase, phase.rounds.length - 1, o) ? phase : null
}

/** Whether Resume would do something: not while the record's next job is a hold on a decision or a follow-up. */
export function resumable(o: Orchestration, next: Job | null | undefined): boolean {
  if (o.status !== 'paused' && o.status !== 'failed') return false
  if (o.archived || followUpNeeded(o)) return false
  return !(next?.kind === 'hold' && (reviewLimitPhase(o) || o.decisions?.some(d => d.status === 'pending')))
}

/** What the outcome panel advises (`runUI.advice_<key>`), '' for nothing. */
export type RecoveryAdvice = '' | 'followUp' | 'queued' | 'queuedHeld' | 'reviewLimit' | 'mandatoryCap' | 'reviewCap' | 'check' | 'resume' | 'ended'

/**
 * The one piece of recovery advice a resting run shows, from the saved record and its next job, independent of the
 * displayed state: an interrupted or stopped run whose completion gate is incomplete still needs the follow-up first.
 * Never advises Resume while Resume would only hold again.
 */
export function recoveryAdvice(o: Orchestration, next: Job | null | undefined, view: RunOutcomeView | null = runOutcomeView(o, next)): RecoveryAdvice {
  if (o.status === 'done') return view && view.result !== 'exceptions' ? 'ended' : ''
  if (o.status !== 'paused' && o.status !== 'failed') return ''
  if (followUpNeeded(o)) return 'followUp'
  const phase = next?.kind === 'hold' && reviewLimitPhase(o)
  if (phase) return reviewCap(o, phase) ?? 'reviewLimit'
  if (!resumable(o, next)) return !o.archived && followUpQueued(o) ? 'queuedHeld' : ''
  if (followUpQueued(o)) return 'queued'
  if (view?.checkOnResume) return 'check'
  return view && (view.outstanding.length || view.result === 'incomplete') ? 'resume' : ''
}

/** The waits Settings offers for pending CI, in minutes (`settings.ciWaitMs`; 0 is off, the default). */
export const CI_WAIT_MINUTES = [0, 5, 10, 20, 30] as const

/** Whether the run checks GitHub CI on its commits: its policy says so, or (a draft) its goal asks for it. */
export function checksCi(o: Pick<Orchestration, 'policy' | 'goal' | 'status'>): boolean {
  if (o.policy) return !!o.policy.ci
  return o.status === 'draft' && !!instructions(o.goal).ci
}

export interface CiWaitView {
  readonly state: CiWait['state']
  /** First 12 characters of the commit the wait is for. */
  readonly head: string
  /** Whether it is the phase's current commit; a wait for an older one no longer says anything about it. */
  readonly current: boolean
  readonly elapsedMs: number
  readonly limitMs: number
  readonly total: number | null
  readonly pending: number | null
  /** Names of failed checks, redacted and bounded. */
  readonly failed: readonly string[]
}

/** A phase's saved CI wait as the interface shows it. A pending wait's clock stops at its deadline. */
export function ciWaitView(d: Pick<PhaseDelivery, 'ci' | 'head'> | undefined, now: number): CiWaitView | null {
  const w = d?.ci
  if (!w || typeof w.head !== 'string' || !Number.isFinite(w.startedAt) || !Number.isFinite(w.deadline)) return null
  const end = w.state === 'pending' ? Math.min(now, w.deadline) : w.checkedAt ?? Math.min(now, w.deadline)
  const count = (n: number | undefined) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null
  return {
    state: w.state,
    head: w.head.slice(0, 12),
    current: !d!.head || d!.head === w.head,
    elapsedMs: Math.max(0, end - w.startedAt),
    limitMs: Math.max(0, w.deadline - w.startedAt),
    total: count(w.total),
    pending: count(w.pending),
    failed: (w.failed ?? []).slice(0, 10).map(name => plainLine(redactCredentials(String(name))).slice(0, 120)).filter(Boolean),
  }
}
