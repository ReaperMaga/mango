import type { Criterion, Evidence, Orchestration, Phase, PhaseTask, RunChanges } from '~/types/orchestration'
import { criterionState } from '~/utils/criterionEvidence'
import { canMessage } from '~/utils/orchestration'
import { baseName } from '~/utils/paths'
import { dockQuestion } from '~/utils/runDock'
import { evidenceView } from '~/utils/runEvidenceView'
import type { PhaseSteps, Step } from '~/utils/runSteps'
import { splitPatch } from '~/utils/runWorkspace'
import type { RunData } from '../data'
import type { RunDraft } from '../view'

/** What a step's page shows of a phase's checks and files, and what the person may do from it. No React. */

export interface CheckRow {
  criterion: Criterion
  evidence: Evidence[]
  state: Criterion['result']
  /** How it was proven, or not (`teamUI.proof`, `teamUI.check`). */
  says: string
}
export interface ProvenChecks {
  rows: CheckRow[]
  /** Checks a plan of an older format only names. */
  named: string[]
  /** What Mango saw the team run that belongs to no check. */
  others: Evidence[]
  proven: number
}

/** As the desktop's `OrchestratorChecks.vue`: current evidence alone counts. `only`: a task's own checks. */
export function provenChecks(run: Orchestration, phase: Phase, only?: readonly string[]): ProvenChecks {
  const rows = (phase.criteria ?? []).filter(c => !only || only.includes(c.id)).map((criterion): CheckRow => {
    const evidence = (phase.evidence ?? []).filter(e => e.criterion === criterion.id)
    const state = criterionState(phase, criterion)
    const last = evidence.at(-1)
    return { criterion, evidence, state, says: last && (state === 'passed' || state === 'unverified') ? `teamUI.proof.${evidenceView(run, phase, last).kind}` : `teamUI.check.${state}` }
  })
  return {
    rows,
    named: only || phase.criteria?.length ? [] : phase.checks ?? [],
    others: only ? [] : (phase.evidence ?? []).filter(e => !e.file && e.source === 'tool' && !phase.criteria?.some(c => c.id === e.criterion)),
    proven: rows.filter(r => r.state === 'passed').length,
  }
}

export interface FileRow { path: string; name: string; folder: string; kind: 'A' | 'M' | 'D'; patch: string }

/** The files a snapshot holds, each with its own part of the patch ('' when none was saved). */
export function fileRows(changes: RunChanges | undefined): FileRow[] {
  if (!changes) return []
  const patches = splitPatch(changes)
  return [...new Set([...changes.files, ...patches.flatMap(p => p.file ?? [])])].map((path) => {
    const patch = patches.find(p => p.file === path)?.patch ?? ''
    const name = baseName(path)
    return {
      path, name, patch,
      folder: path.slice(0, -name.length).replace(/[\\/]$/, ''),
      kind: /^new file mode /m.test(patch) ? 'A' : /^deleted file mode /m.test(patch) ? 'D' : 'M',
    }
  })
}

/** What was saved of one file, in each of `phases` that changed it. */
export const filePatches = (phases: readonly Phase[], path: string): { phase: Phase; patch: string }[] =>
  phases.flatMap(phase => fileRows(phase.changes).filter(f => f.path === path).map(f => ({ phase, patch: f.patch })))

type Steered = Pick<RunData, 'run' | 'team' | 'mine'>

/** This phone can write to the run now: the environment drives it, or it rests and nobody does. */
export const canSteer = ({ run, team, mine }: Steered): boolean =>
  mine && !!run.format && canMessage(run) && (run.status !== 'running' || team.driver === 'environment')

/** A check only a person can make, in a phase that is not over. */
export const canConfirm = (data: Steered, phase: Phase, c: Criterion): boolean =>
  c.method === 'manual' && phase.status !== 'done' && canSteer(data)

/** Who a message about a step is for: a review's reviewer, else the lead (''). */
const readerOf = (step: Step | undefined): string => (step?.kind === 'review' || step?.kind === 'again' ? step.who ?? '' : '')

/** A message about a step can be written in the run's dock (`RunDock.tsx`). While a question waits, what the lead gets there answers it. */
export const canComment = (data: Steered, step?: Step): boolean => canSteer(data) && (!dockQuestion(data.run) || !!readerOf(step))

/**
 * The message begun about a step. A task goes with it by itself, and the dock shows it; anything else is named in the
 * words. What was already written stays.
 */
export function draftAbout(draft: RunDraft, step: Step | undefined, name: string): RunDraft {
  return { text: draft.text.trim() || step?.task ? draft.text : `${name}: `, to: readerOf(step), task: step?.task ?? '', now: false }
}

export interface PlannedTask { step: Step; task: PhaseTask; after: PhaseTask[] }

/** A phase's tasks in the order they can start, each with those it comes after. */
export function plannedTasks(at: PhaseSteps, phase: Phase): PlannedTask[] {
  const tasks = new Map((phase.tasks ?? []).map(x => [x.id, x]))
  return at.layers.flat().flatMap((step) => {
    const task = step.task ? tasks.get(step.task) : undefined
    return task ? [{ step, task, after: (task.dependsOn ?? []).flatMap(id => tasks.get(id) ?? []) }] : []
  })
}
