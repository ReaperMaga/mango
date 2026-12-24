/**
 * What a run made, worked out for the views that list it: the desktop's `OrchestratorMade.vue` and the phone's
 * `run/RunResults.tsx`. One phase or all of them, newest first. Text from agents is masked here or, for what the views
 * shorten themselves, by them (`evidenceTitle`). Plain TypeScript, runnable in Node.
 */

import type { Evidence, Orchestration, Phase, PhaseTask } from '../types/orchestration.ts'
import { criterionState } from './criterionEvidence.ts'
import { findingsOf } from './orchestration.ts'
import { plainLine, withFindingTitles } from './orchestratorView.ts'
import { redactCredentials } from './runRedaction.ts'
import { reportTasks, type Capture } from './runWorkspace.ts'

export interface ResultCheck {
  key: string
  phase: Phase
  text: string
  /** `passed`, `failed`, `pending`, `unverified`. */
  state: string
}
export interface ResultEvidence { p: Phase; e: Evidence }
export interface RunResults {
  /** The phases there is something to ask about: what the filter offers. */
  begun: Phase[]
  /** The one phase shown; undefined for all. */
  only: Phase | undefined
  phases: Phase[]
  /** Pictures of the same thing, before and after. */
  pictures: Capture[][]
  /** How many pictures those are. */
  count: number
  checks: ResultCheck[]
  proven: number
  /** What a tool ran. */
  tests: ResultEvidence[]
  reports: { p: Phase; task: PhaseTask }[]
  /** What was reported or confirmed apart from a task's report. */
  documents: ResultEvidence[]
  /** Changed files, each once. */
  files: string[]
  /** Phases that ended in a commit; `head` where it is recorded. */
  commits: { phase: Phase; head: string | null }[]
  /** The run's last word, once it is over and all phases are shown. */
  summary: string
}

/** Each check with how far it is proven. Older runs only have the lead's word for it. */
export const phaseChecks = (p: Phase): ResultCheck[] => (p.criteria?.length
  ? p.criteria.map(c => ({ key: p.id + c.id, phase: p, text: redactCredentials(c.description), state: criterionState(p, c) }))
  : (p.checks ?? []).map((text, i) => ({ key: `${p.id}:${i}`, phase: p, text: redactCredentials(text), state: 'unverified' })))

/** `only`: a phase's id, or '' for all. One that has not begun, or is gone, counts as all. */
export function runResults(run: Orchestration, groups: readonly Capture[][], only: string): RunResults {
  const begun = run.phases.filter(p => p.status !== 'pending' || p.evidence?.length)
  const one = begun.find(p => p.id === only)
  const phases = one ? [one] : [...begun].reverse()
  const pictures = phases.flatMap(p => groups.filter(g => g[0]!.phase === p.id))
  const checks = phases.flatMap(phaseChecks)
  const evidence = (keep: (e: Evidence) => boolean) =>
    phases.flatMap(p => (p.evidence ?? []).filter(e => e.file?.kind !== 'image' && keep(e)).map(e => ({ p, e })))
  return {
    begun, only: one, phases, pictures, checks,
    count: pictures.reduce((n, g) => n + g.length, 0),
    proven: checks.filter(c => c.state === 'passed').length,
    tests: evidence(e => e.source === 'tool'),
    reports: phases.flatMap(p => reportTasks(p).map(task => ({ p, task }))),
    documents: evidence(e => e.source !== 'tool'),
    files: [...new Set(phases.flatMap(p => p.changes?.files ?? []))],
    commits: phases.flatMap((p) => {
      const d = p.delivery
      const head = d?.head && d.head !== d.start ? d.head : null
      return head || p.status === 'done' && !p.skipped && run.settings.commit ? [{ phase: p, head }] : []
    }),
    summary: run.status === 'done' && run.summary && !one ? run.summary : '',
  }
}

/** What a piece of evidence is called: its file, its task, its criterion or its first line; '' when it has none. Not masked. */
export const evidenceTitle = (p: Phase, e: Evidence): string => e.file?.name || p.tasks?.find(x => x.id === e.task)?.title
  || p.criteria?.find(c => c.id === e.criterion)?.description || plainLine(withFindingTitles(e.summary.split('\n')[0] ?? '', findingsOf(p)))
