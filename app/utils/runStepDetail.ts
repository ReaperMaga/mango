/**
 * What the record holds about one step of a run, worked out for whoever shows it: the desktop's Run tool window
 * (`components/orchestrator/OrchestratorStepPanel.vue`) and the phone's step page (`mobile/src/run/StepPage.tsx`). Text is
 * redacted; words come from the caller's `t`. Plain TypeScript, runnable in Node.
 */

import type { Decision, Finding, Orchestration, Persona, Phase, PhaseTask, Review, ReviewRound, RunChanges } from '../types/orchestration.ts'
import type { GraphDetail, GraphLiveState } from '../types/runGraph.ts'
import { formatTokens } from '../agents/context.ts'
import { findingsOf, MAX_CHECKS } from './orchestration.ts'
import { formatCost, withFindingTitles } from './orchestratorView.ts'
import { taskWait, type RunProjection } from './runGraph.ts'
import { inspectRunNode } from './runGraphInspector.ts'
import { redactCredentials } from './runRedaction.ts'
import type { RunSteps, Step, StepKind } from './runSteps.ts'
import type { RunLookup, StepSaid } from './runWords.ts'
import { changeSnapshot, type Capture } from './runWorkspace.ts'

/** The run as a view has it. */
export interface StepSource {
  run: Orchestration
  projection: RunProjection
  steps: RunSteps
  taken: Map<string, Capture[]>
}
export interface RaisedFinding { persona: string; finding: Finding }

export interface StepFacts {
  phase: Phase | undefined
  task: PhaseTask | undefined
  round: ReviewRound | undefined
  isReview: boolean
  review: Review | undefined
  /** Somebody was on it. */
  begun: boolean
  /** The question it waits for, and those already answered about it. */
  decision: Decision | undefined
  decided: Decision[]
  findings: RaisedFinding[]
  /** Redacted; '' when nothing is recorded. */
  brief: string
  report: string
  changes: RunChanges | undefined
  /** The commit its phase ended with. */
  commit: Phase['delivery'] | null
  /** Its phase's checks, or its task's own (`only`), are shown with it. */
  checks: { only: string[] | undefined } | null
  before: Step[]
  after: Step[]
  /** Its pictures; a review without any shows those it looked at. */
  shots: Capture[]
  critical: boolean
}

const GENERIC: readonly StepKind[] = ['split', 'steer', 'publish', 'repair', 'question', 'wrap', 'plan', 'checks', 'close']

export function stepFacts({ run, projection, steps, taken }: StepSource, step: Step): StepFacts {
  const phase = run.phases.find(p => p.id === step.phase)
  const task = phase?.tasks?.find(x => x.id === step.task)
  const round = step.round ? phase?.rounds[step.round - 1] : undefined
  const isReview = step.kind === 'review' || step.kind === 'again'
  const review = isReview ? round?.reviews.find(r => r.persona === step.who) : undefined
  const begun = !['plan', 'hold', 'skip'].includes(step.state)
  const decisions = run.decisions ?? []
  const decision = decisions.find(d => d.status === 'pending' && d.id === step.decision)
  const decided = decisions.filter(d => d.status === 'answered' &&
    (d.id === step.decision || !!step.task && d.task === step.task || step.kind === 'plan' && d.kind === 'plan' ||
      step.kind === 'close' && d.phase === step.phase && !d.task))
  const edges = steps.phases.find(p => p.id === step.phase)?.edges ?? []
  const before = edges.filter(e => e[1] === step.id).flatMap(e => steps.all.get(e[0]) ?? [])
  const after = edges.filter(e => e[0] === step.id).flatMap(e => steps.all.get(e[1]) ?? [])
  const own = taken.get(step.id) ?? []

  // The sanitized detail of the bookkeeping this step stands for, where nothing better is recorded.
  let kept: GraphDetail[] | undefined
  const told = (...kinds: GraphDetail['kind'][]) => {
    if (!kept) {
      const seen = new Set<string>()
      kept = step.nodes.flatMap(id => inspectRunNode(run, projection.graph, id)?.entries ?? [])
        .filter(e => { const k = e.kind + e.text; return !seen.has(k) && !!seen.add(k) })
    }
    return kept.filter(e => kinds.includes(e.kind)).map(e => e.text)
  }
  const brief = task ? redactCredentials(task.brief || task.title)
    : step.kind === 'goal' ? redactCredentials(run.goal)
      : GENERIC.includes(step.kind) && step.kind !== 'close' && !decision && !decided.length ? told('brief', 'scope').join('\n') : ''
  const said = task ? task.report : review ? review.summary
    : step.kind === 'fix' ? round?.fixed && withFindingTitles(round.fixed, findingsOf(phase!))
      : step.kind === 'join' ? phase?.summary : step.kind === 'early' ? phase?.earlyReview?.notes
        : step.kind === 'goal' ? run.summary
          : step.kind === 'close' ? phase?.delivery?.validation : told('report').join('\n\n')

  const delivery = phase?.delivery
  return {
    phase, task, round, isReview, review, begun, decision, decided, before, after, brief,
    report: said ? redactCredentials(said) : '',
    findings: findingsAt(phase, review, step),
    changes: !phase || isReview ? undefined
      : task ? task.changes ?? undefined
        : ['join', 'fix', 'close'].includes(step.kind) && begun ? changeSnapshot(phase)?.changes : undefined,
    commit: step.kind === 'close' && delivery?.head && delivery.head !== delivery.start ? delivery : null,
    checks: phase && (step.kind === 'close' || step.kind === 'checks' || task?.criteria?.length) ? { only: task ? task.criteria : undefined } : null,
    shots: own.length || !isReview ? own : before.flatMap(s => taken.get(s.id) ?? []),
    critical: step.nodes.some(id => projection.live.criticalPath?.nodeIds.includes(id)),
  }
}

/** What a review raised, or what a fix answers, each with who raised it. */
function findingsAt(phase: Phase | undefined, review: Review | undefined, step: Step): RaisedFinding[] {
  if (review) return review.findings.map(finding => ({ persona: review.persona, finding }))
  if (!phase || !step.findings.length) return []
  const ids = new Set(step.findings.map(f => f.id))
  return phaseFindings(phase).filter(f => ids.has(f.finding.id))
}

/** Every finding raised in a phase, with who raised it. */
export const phaseFindings = (p: Phase): RaisedFinding[] =>
  p.rounds.flatMap(r => r.reviews.flatMap(v => v.findings.map(finding => ({ persona: v.persona, finding }))))

const ORDER = { open: 0, deferred: 1, fixed: 2 } as const
/** What is still open first. */
export const byState = (list: readonly RaisedFinding[]): RaisedFinding[] =>
  [...list].sort((a, b) => ORDER[a.finding.status] - ORDER[b.finding.status])

/** The file a finding names, without its line. */
export const findingFile = (where?: string): string | undefined => where?.replace(/:\d+(?::\d+)?$/, '')

/** What a task was given to run on, which can differ from what its persona has now. */
export const ranOn = (owner: Persona, task: PhaseTask | undefined): Pick<Persona, 'agent' | 'model'> => task?.assigned ?? owner

/** The task that holds a waiting one, inside the sentence that says so. */
export interface StepWait { before: string; holder: { phase: string; task: string; title: string }; after: string }

export function stepWait(run: Orchestration, { phase, task }: Pick<StepFacts, 'phase' | 'task'>, step: Step, t: RunLookup): StepWait | null {
  const w = phase && task && step.state === 'hold' ? taskWait(run, phase, task) : null
  if (!w?.holder) return null
  const key = w.key === 'waitFiles' ? (w.label ? 'heldFiles' : 'heldFilesOverlap')
    : w.key === 'waitResource' ? (w.label ? 'heldResource' : 'heldResourceAny') : 'heldDependency'
  const [before = '', after = ''] = t('runUI.' + key, { task: '\u0000', label: w.label ?? '' }).split('\u0000')
  return { before, holder: w.holder, after }
}

/** How a step stands, where its dot does not say enough. */
export function stepNow(run: Orchestration, step: Step, decision: Decision | undefined, t: RunLookup, words: { doing: (s: Step) => string; reason: (s: Step) => string }): StepSaid | null {
  const status = (fallback: string) => t('graphUI.status.' + (step.status ?? fallback))
  if (step.state === 'run') return { text: words.doing(step) }
  // Resume alone does not get past a goal that is not met: why, and what helps, say it below.
  if (step.id === 'end' && run.outcome?.kind === 'incomplete') return null
  if (step.state === 'rest') return { text: step.incomplete ? t('orchestrator.overview.incompleteReview') : run.status === 'paused' ? t('teamUI.side.paused') : status('paused') }
  if (step.state === 'hold') return { text: words.reason(step) || status('waiting') }
  if (step.state === 'wait' && !decision) return { text: words.reason(step) || t('runUI.waitDecision'), tone: 'is-wait' }
  if (step.state === 'fail' && step.kind !== 'review' && step.kind !== 'again' && step.id !== 'end') {
    return { text: words.reason(step) || t('graphUI.status.' + (step.status === 'incomplete' ? 'incomplete' : 'failed')), tone: 'is-fail' }
  }
  if (step.state === 'skip') return { text: t('graphUI.status.skipped') }
  if (step.status === 'unverified' || step.status === 'accepted-exception') return { text: status(''), tone: 'is-wait' }
  return null
}

export interface NumberWords {
  t: RunLookup
  formatDuration: (ms: number) => string
  /** A time of day. */
  clock: (at: number) => string
}

/** What was measured of a step, each with its name; nothing where nothing was. */
export function stepNumbers({ run, projection }: Pick<StepSource, 'run' | 'projection'>, s: Step, task: PhaseTask | undefined, { t, formatDuration, clock }: NumberWords): [name: string, value: string][] {
  const checks = s.id === 'end' ? run.checks : 0
  if (!s.startedAt && !s.ms && !s.tokens && !checks) return []
  const ids = new Set(s.nodes)
  const waits = new Map<string, number>()
  for (const r of projection.timings.intervals) if (r.wait && ids.has(r.nodeId) && r.durationMs >= 1000) waits.set(r.wait, (waits.get(r.wait) ?? 0) + r.durationMs)
  const all: [string, string][] = [
    [t('graphUI.metric.startedAt'), s.startedAt ? clock(s.startedAt) : ''],
    [t(s.state === 'run' ? 'teamUI.side.running' : 'teamUI.side.took'), s.ms !== null && s.ms >= 1000 ? formatDuration(s.ms) : ''],
    ...[...waits].map(([k, ms]): [string, string] => [t('graphUI.wait.' + k), formatDuration(ms)]),
    [t('graphUI.metric.tokens'), s.tokens ? formatTokens(s.tokens) : ''],
    [t('orchestrator.overview.cost'), formatCost(s.cost) ?? ''],
    [t('graphUI.attempts'), s.earlier ? String(s.earlier + 1) : ''],
    [t('teamUI.goalCheck'), checks ? t('graphUI.detail.checkOf', { n: checks, max: MAX_CHECKS }) : ''],
    [t('teamUI.side.branch'), task?.workspace ? `${task.workspace.branch} · ${task.workspace.head.slice(0, 8)}` : ''],
  ]
  return all.filter(n => n[1])
}

/** That what is shown may be behind, or was never recorded; '' when neither. */
export function stepFresh(live: Pick<GraphLiveState, 'freshness' | 'observedAt'>, step: Step | null, t: RunLookup, dateTime: (at: number) => string): string {
  if (live.freshness === 'remote-stale') return live.observedAt ? t('graphUI.inspect.stale', { at: dateTime(live.observedAt) }) : t('graphUI.inspect.staleUnknown')
  return step?.reason?.code === 'missing-history' ? t('graphUI.inspect.partial') : ''
}
