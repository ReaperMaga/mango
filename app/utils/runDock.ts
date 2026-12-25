import type { Attachment, ThreadStatus } from '../types/chat.ts'
import type { Decision, DecisionAction, Orchestration, Persona, Phase } from '../types/orchestration.ts'
import { canMessage, canRecheck, daybreakPause, leadOf, personaOf, type Job, type OrchestrationStats } from './orchestration.ts'
import {
  closureWait, followUpNeeded, followUpQueued, formatCost, recoveryAdvice, recoveryFailure, resumable, reviewCap, reviewLimitPhase,
  reviewRequired, runOutcomeView, runRipeness, runTone, type RunState,
} from './orchestratorView.ts'
import { closureHolds } from './runDecisions.ts'
import { graphNote } from './runGraph.ts'
import { redactCredentials } from './runRedaction.ts'
import { firstQuestion, phaseStepId, type RunSteps } from './runSteps.ts'
import type { RunLookup, RunWords } from './runWords.ts'
import { timeTexts } from './timeText.ts'

/**
 * What stands under a run: where it is, the one thing to do about it, and what may be said to its team. The desktop draws it
 * in `OrchestratorDock.vue`, the phone in `mobile/src/run/RunDock.tsx`. Reads the record, never changes it. Plain
 * TypeScript, runnable in Node (`tests/runDock.test.ts`).
 */

/** A message's recipient that is everyone (`TeamMessage.recipient`). */
export const WHOLE_TEAM = 'team'

export interface DockWords extends Pick<RunWords, 'personaName' | 'stateText'> {
  t: RunLookup
  /** A persona's name by id, as the graph may show it. */
  who: (id: string | null) => string
}

/* ---------- the question ---------- */

/** The question the run waits with; none in a run put away. */
export const dockQuestion = (run: Orchestration): Decision | null => (run.archived ? null : firstQuestion(run))

/** What words in the field can be for a question: an answer, a question back, a change, or the reason for an exception. */
export type ReplyKind = Extract<DecisionAction, 'answer' | 'clarify' | 'changes' | 'accept'>

export interface QuestionRules {
  /** The phase a sign-off is about. */
  phase: Phase | null
  /** All review rounds are used: what is left to do (`runUI.<cap>`). */
  cap: 'reviewCap' | 'mandatoryCap' | null
  /** It can be signed off as it is. */
  canSign: boolean
  /** What may be written back, the usual one first; none where only a new run helps, or in a run of the first format. */
  replies: ReplyKind[]
}

/** What a question allows, as `answerDecision` will take it. */
export function questionRules(run: Orchestration, d: Decision | null): QuestionRules {
  const phase = d?.kind === 'closure' ? run.phases.find(p => p.id === d.phase) ?? null : null
  const cap = phase ? reviewCap(run, phase) : null
  const mandatory = !!phase && reviewRequired(run, phase)
  return {
    phase, cap,
    canSign: !!phase && !mandatory && !closureHolds(run, phase, true).length,
    replies: !d || run.format !== 2 ? []
      : d.kind === 'plan' ? ['changes']
        : d.kind === 'publication' ? ['answer']
          : d.kind !== 'closure' ? ['answer', 'clarify']
            : phase ? [...(cap ? [] : ['changes' as const]), ...(mandatory ? [] : ['accept' as const])] : [],
  }
}

/** A first plan to approve: there is nothing to look at but the plan. */
export const planUnstarted = (run: Orchestration): boolean =>
  dockQuestion(run)?.kind === 'plan' && run.phases.every(p => p.status === 'pending')

/* ---------- what to do ---------- */

/** It rests with its goal not met, and nothing was said about it yet. */
export const goalNotMet = (run: Orchestration): boolean =>
  !dockQuestion(run) && run.status !== 'running' && run.outcome?.kind === 'incomplete' && !followUpQueued(run)

export type DockAction =
  /** Back to the project's current run. */
  | 'back'
  | 'approve' | 'sign' | 'options'
  /** Look at what is asked about; `answer`: to answer there. */
  | 'show' | 'answer'
  /** A member's chat waits for a permission or an answer. */
  | 'chat'
  | 'recheck' | 'addPhase' | 'newRun' | 'pause' | 'resume'

export interface DockActionsInput {
  run: Orchestration
  /** The next job of the record. */
  next: Job | null | undefined
  archived: boolean
  /** What is done here reaches the run. */
  mine: boolean
  /** The question on show was answered, and the copy does not have it yet. */
  sent?: boolean
  /** A member's own chat waits for the person. */
  prompted?: boolean
}

/** The one thing to do about the run, or the few a question leaves, the usual one last. */
export function dockActions({ run, next, archived, mine, sent, prompted }: DockActionsInput): DockAction[] {
  if (archived) return ['back']
  const d = dockQuestion(run)
  if (d && mine && !sent) {
    if (d.kind === 'plan') return ['approve']
    if (d.kind === 'closure') {
      return [
        // A raised review limit gave a run that waited only on closure decisions work again: it can go on instead of an answer.
        ...(closureWait(run) && resumable(run, next) ? ['resume' as const] : []),
        'show',
        ...(questionRules(run, d).canSign ? ['sign' as const] : []),
      ]
    }
    return [d.options?.length && d.options.length <= 3 ? 'options' : 'answer']
  }
  if (prompted) return ['chat']
  if (goalNotMet(run) && mine) return [...(canRecheck(run) ? ['recheck' as const] : []), 'addPhase']
  if (run.status === 'done') return ['newRun']
  if (!mine) return []
  return [run.status === 'running' ? 'pause' : 'resume']
}

/** What Resume does and spends, before it is pressed. */
export function resumeHint(run: Orchestration, next: Job | null | undefined, { t, personaName }: Pick<DockWords, 't' | 'personaName'>): string {
  if (followUpNeeded(run)) return t(canRecheck(run) ? 'runUI.recheckHint' : 'runUI.reviseHint')
  if (!resumable(run, next)) return t(reviewLimitPhase(run) ? 'runUI.reviewLimitHint' : 'runUI.resumeHeld')
  if (followUpQueued(run)) return t('runUI.followUpQueued')
  return runOutcomeView(run, next)?.checkOnResume ? t('runUI.checkQuota', { lead: personaName(leadOf(run)) }) : t('orchestrator.overview.resume')
}

/* ---------- how it stands ---------- */

/** `short` is what it says where the whole line does not fit; `wrap`: a question, to be read whole. */
export interface DockStrip { dot: ThreadStatus | 'idle'; text: string; short?: string; more: string; tone?: string; wrap?: boolean }

export interface DockStripInput {
  run: Orchestration
  steps: RunSteps
  stats: Pick<OrchestrationStats, 'activeMs' | 'costUsd'> | null
  state: RunState
  archived: boolean
  /** The member whose own chat waits for the person, and for what. */
  prompt?: { person: Persona; kind: string } | null
}

/** Where the run is, in a line: a dot, the words and how long. */
export function dockStrip({ run: o, steps, stats, state, archived, prompt }: DockStripInput, { t, personaName, who, stateText }: DockWords): DockStrip {
  const { formatDuration } = timeTexts((key, values) => (typeof values === 'number' ? t(key, {}, values) : t(key, values ?? {})), () => 'en')
  if (archived) return { dot: runRipeness(state), text: t('orchestrator.history.viewing'), more: stateText(state) }
  const time = stats && stats.activeMs >= 1000 ? formatDuration(stats.activeMs) : ''
  const total = o.phases.length
  const d = dockQuestion(o)
  if (d?.kind === 'plan') {
    const tasks = o.phases.reduce((n, p) => n + (p.tasks?.length ?? 0), 0)
    return { dot: 'waiting', text: t('teamUI.planReady'), more: [t('teamUI.phases', { n: total }, total), tasks ? t('teamUI.tasks', { n: tasks }, tasks) : ''].filter(Boolean).join(', ') }
  }
  if (d) return { dot: 'waiting', text: redactCredentials(d.persona ? `${who(d.persona)}: ${d.question}` : d.question), more: '', wrap: true }
  if (prompt) return { dot: 'waiting', text: t(prompt.kind === 'approval' ? 'teamUI.asksPermission' : 'teamUI.asks', { name: personaName(prompt.person) }), more: '' }
  if (goalNotMet(o)) return { dot: 'error', text: t('teamUI.notMet'), more: '' }
  if (o.status === 'done') return { dot: runRipeness(state), text: stateText(state), more: [time, stats && formatCost(stats.costUsd)].filter(Boolean).join(' · ') }
  const p = steps.phases.find(x => ['run', 'rest', 'wait', 'fail'].includes(x.state))
  if (o.status === 'paused' && p) return { dot: 'idle', text: t('teamUI.pausedAt', { n: p.index + 1, total }), short: stateText(state), more: time }
  const at = p && state.key === 'phase' ? t('shell.sidebar.phase', { n: p.index + 1, total }) : undefined
  const doing = (text: string): DockStrip => ({ dot: 'running', text: t('teamUI.phaseDoing', { n: p!.index + 1, total, doing: text }), short: at, more: time })
  const fix = p?.layers.flat().find(s => s.kind === 'fix' && s.state === 'run')
  if (p && fix?.findings.length) return doing(t('teamUI.fixingLow', { n: fix.findings.length }, fix.findings.length))
  const tasks = p?.layers.flat().filter(s => s.kind === 'task' && s.state === 'run').length
  if (p && tasks) return doing(t('teamUI.tasksRunning', { n: tasks, total: p.tasks }))
  return { dot: runRipeness(state), text: stateText(state), short: at, more: time, tone: runTone(state) === 'error' ? 'is-fail' : undefined }
}

/** The step the line talks about: the question's, the one under way, or the end. */
export function dockStep(run: Orchestration, steps: RunSteps): string | undefined {
  const all = [...steps.all.values()]
  const d = dockQuestion(run)
  const at = (d && (all.find(s => s.decision === d.id) ?? all.find(s => s.kind === 'plan' && d.kind === 'plan')))
    || all.find(s => s.state === 'wait') || all.find(s => s.state === 'run')
    || (goalNotMet(run) || run.status === 'done' ? steps.end : all.find(s => s.state === 'fail' || s.state === 'rest')) || steps.end
  return d?.phase && !at?.decision ? phaseStepId(d.phase) : at?.id
}

/** When a run that settles things by itself tries again, and why it waits: the agent's, git's or GitHub's own words. */
export function dockRetry(run: Orchestration, t: RunLookup, locale: string): string[] {
  const at = run.status === 'running' ? run.unattended?.retryAt : undefined
  if (!at) return []
  return [
    t('runUI.retryAt', { time: new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) }),
    redactCredentials(run.unattended?.waiting ?? '').split('\n')[0]!.slice(0, 200),
  ].filter(Boolean)
}

/** What is shown is a copy that may lag behind. */
export function dockStale(live: { freshness: string; observedAt: number | null }, t: RunLookup, locale: string): string {
  if (live.freshness !== 'remote-stale') return ''
  return live.observedAt
    ? t('graphUI.inspect.stale', { at: new Date(live.observedAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }) })
    : t('graphUI.inspect.staleUnknown')
}

/** The engine's note (why it paused or failed) in the person's language, by its code; null when it has none. Not masked. */
export function runNote(o: Orchestration, t: RunLookup): string | null {
  const c = o.noteCode
  if (!o.note || !c) return o.note ?? null
  const say = (key: string, values?: Record<string, string>) => t(`orchestrator.engine.notes.${key}`, values)
  const member = personaOf(o, c.persona)
  const persona = member?.name || t('orchestrator.engine.someone')
  const detail = c.detail?.replace(/\.$/, '')
  if (daybreakPause(o)) {
    return say('daybreak', { persona }) + (member?.role === 'reviewer' ? ' ' + say(o.settings.continueBlockedReviews ? 'daybreakContinue' : 'daybreakOption') : '')
  }
  switch (c.code) {
    case 'workflow': return o.note
    case 'turnError': return detail ? say('turnError', { persona, detail }) : say('turnErrorPlain', { persona })
    case 'trackerFailed': return detail ? say('trackerFailed', { detail }) : say('trackerFailedPlain')
    case 'pushFailed': return say('pushFailed', { detail: c.detail ?? '' })
    case 'unreadable': return say('unreadable', { persona, tag: c.tag ?? '' })
    default: return say(c.code, { persona })
  }
}

/**
 * Why a run paused or failed, masked like the graph's text; '' for nothing to say. The incomplete gate's own note is the
 * engine's English hold text, so its reasons stand in the graph instead, and no note advises a Resume that would only hold.
 * `takeOver`: what Resume would mean for a run that stopped on another computer.
 */
export function dockNote(o: Orchestration, next: Job | null | undefined, t: RunLookup, takeOver = ''): string {
  if (o.archived) return ''
  const why = (): string | null => {
    const advice = recoveryAdvice(o, next)
    const failure = recoveryFailure(o)
    if (failure && (o.outcome?.kind === 'incomplete' || advice === 'queued')) return [t(`runUI.${failure.message}`), failure.detail].filter(Boolean).join(' ')
    if (advice === 'queuedHeld') return t('runUI.queuedHeld')
    if (advice === 'queued') return t('runUI.followUpQueued')
    if (advice === 'reviewCap' || advice === 'mandatoryCap' || advice === 'reviewLimit') return t(`runUI.${advice === 'reviewLimit' ? 'reviewLimitHint' : advice}`)
    if (o.outcome?.kind === 'incomplete' && !o.noteCode) return null
    if (followUpNeeded(o) && ['stopped', 'closed', 'coordinatorGone'].includes(o.noteCode?.code ?? '')) return null
    return runNote(o, t)
  }
  return [
    o.waiting && dockQuestion(o) ? '' : graphNote(why()),
    graphNote(o.tracker?.problem),
    takeOver,
    o.format ? '' : t('runUI.legacy'),
  ].filter(Boolean).join('\n')
}

/* ---------- the message ---------- */

export interface Recipient { value: string; label: string; hint: string }

/** Who a message can go to: the lead (''), each member, everyone. Runs of the first format only have the lead. */
export function dockRecipients(run: Orchestration, { t, personaName }: Pick<DockWords, 't' | 'personaName'>): Recipient[] {
  if (!canMessage(run)) return []
  const people = run.format === 2 ? run.personas.filter(p => p.role !== 'lead') : []
  return [
    { value: '', label: personaName(leadOf(run)), hint: t('teamUI.to.leadHint') },
    ...people.map(p => ({ value: p.id, label: personaName(p), hint: t(p.role === 'worker' ? 'teamUI.to.workerHint' : 'teamUI.to.reviewerHint') })),
    ...(people.length ? [{ value: WHOLE_TEAM, label: t('runUI.announcement'), hint: t('teamUI.to.teamHint') }] : []),
  ]
}

/** A message can go into the turn under way: only the lead's, while the run goes on. */
export const canSteerNow = (run: Orchestration, to: string): boolean => run.status === 'running' && !to && canMessage(run)

/** What the empty field asks for. `answers`: what is written there answers the question. */
export function dockPlaceholder(run: Orchestration, answers: boolean, t: RunLookup): string {
  if (dockQuestion(run)?.kind === 'plan') return t('teamUI.say.plan')
  if (answers) return t('teamUI.say.answer')
  if (goalNotMet(run)) return t('teamUI.say.instead')
  return t(run.status === 'done' ? 'teamUI.say.done' : 'teamUI.say.team')
}

export interface DockMessage { to: string; now: boolean; files: readonly Attachment[] }

/** What happens to a message, once something is written. */
export function messageHint(run: Orchestration, { to, now, files }: DockMessage, { t, personaName }: Pick<DockWords, 't' | 'personaName'>): string {
  if (files.length && now && canSteerNow(run, to)) return t('runUI.filesLater')
  if (to) return t('runUI.direct')
  const lead = personaName(leadOf(run))
  if (run.status === 'done') return t('orchestrator.messages.hintDone', { lead })
  return run.status === 'running' ? '' : t('orchestrator.messages.hintPaused', { lead })
}
