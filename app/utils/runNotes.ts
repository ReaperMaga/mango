import type { Attachment } from '../types/chat.ts'
import type { Orchestration, TeamMessage } from '../types/orchestration.ts'
import { leadOf } from './orchestration.ts'
import { redactCredentials } from './runRedaction.ts'
import { phaseAt, type PhaseSteps, type RunSteps } from './runSteps.ts'
import type { RunLookup, RunWords } from './runWords.ts'

/**
 * What stands between the steps of a run when it is read as a page: who planned it, what the person said to the team and
 * what came back, and which phases are open. The desktop draws it in `OrchestratorRunGraph.vue`, the phone in
 * `mobile/src/run/RunSteps.tsx`. Plain TypeScript, runnable in Node (`tests/runNotes.test.ts`).
 */

export interface RunNote {
  id: string
  /** `goal`: the person changed it; `review`: a batch of their remarks; else words to someone. */
  kind: 'plan' | 'goal' | 'review' | 'message'
  /** Sanitized. */
  text: string
  /** What came of it: the answer, who has it, or when it is read. */
  under: string
  /** The step whose details say more. */
  step?: string
  files: Attachment[]
}

export interface RunNoteWords {
  t: RunLookup
  personaName: RunWords['personaName']
}

/** A plan waits for the person's approval. */
export const planWaits = (run: Pick<Orchestration, 'decisions'>): boolean =>
  run.decisions?.some(d => d.kind === 'plan' && d.status === 'pending') ?? false

/** The phase the work is in is open; while a plan waits (`planning`), its first ones are. The person's own choice (`folds`) holds. */
export function phaseOpen(p: PhaseSteps, folds: Readonly<Record<string, boolean>>, planning: boolean): boolean {
  if (!p.layers.length) return false
  return folds[p.id] ?? (planning ? p.index < 2 : !['done', 'plan', 'skip'].includes(p.state))
}

/** A goal too long to stand whole over the run. */
export const longGoal = (goal: string): boolean => goal.length > 600 || goal.split('\n').length > 8

/** The plan in a line, once there is one and nobody has to approve it: who planned or approved it, and how much it is. */
export function planNote(run: Orchestration, steps: RunSteps, { t, personaName }: RunNoteWords): RunNote | null {
  const step = steps.before.find(s => s.kind === 'plan')
  if (!run.phases.length || step && step.state !== 'done') return null
  const d = run.decisions?.findLast(x => x.kind === 'plan')
  if (d?.status === 'pending') return null
  const tasks = steps.phases.reduce((n, p) => n + p.tasks, 0)
  const phases = run.phases.length
  return {
    id: 'plan', kind: 'plan', files: [],
    text: d?.status === 'answered' ? t(d.auto ? 'teamUI.mangoApproved' : 'teamUI.youApproved') : t('teamUI.leadPlanned', { lead: personaName(leadOf(run)) }),
    under: [t('teamUI.phases', { n: phases }, phases), tasks ? t('teamUI.tasks', { n: tasks }, tasks) : ''].filter(Boolean).join(', '),
    ...(step ? { step: step.id } : {}),
  }
}

/**
 * What was said to the team, by the phase that was going on when it was sent (`null`: before the first). `sending`:
 * messages on their way that the record does not have yet.
 */
export function messageNotes(run: Orchestration, sending: readonly TeamMessage[], { t, personaName }: RunNoteWords): Map<string | null, RunNote[]> {
  const out = new Map<string | null, RunNote[]>()
  const person = (id: string) => personaName(run.personas.find(p => p.id === id))
  const lead = personaName(leadOf(run))
  const said = [...(run.messages ?? []).map(m => ({ m, onItsWay: false })), ...sending.map(m => ({ m, onItsWay: true }))]
  for (const { m, onItsWay } of said) {
    const from = m.sender ? person(m.sender) : t('orchestrator.messages.you')
    const to = m.recipient === 'team' ? t('runUI.announcement') : m.recipient ? person(m.recipient) : lead
    const under = m.answer ? redactCredentials(`${to}: ${m.answer}`)
      : m.delivered?.length ? `${t('runUI.delivered')} · ${m.delivered.map(person).join(', ')}`
        : onItsWay ? t('orchestrator.messages.state.sending')
          : m.recipient ? t('runUI.direct')
            : m.steered && m.answered === undefined ? t('teamUI.readingNow', { lead })
              : m.answered !== undefined ? t('orchestrator.messages.state.answered', { lead })
                : run.status === 'running' ? t('teamUI.readsAfter', { lead }) : t('orchestrator.messages.hintPaused', { lead })
    const at = phaseAt(run.phases, m.at)
    if (!out.has(at)) out.set(at, [])
    out.get(at)!.push({
      id: m.id, kind: m.goal ? 'goal' : m.batch ? 'review' : 'message', under, files: m.attachments ?? [],
      text: m.goal ? t('teamUI.youChangedGoal') : m.batch ? t('teamUI.yourReview') : redactCredentials(`${m.recipient || m.sender ? `${from} → ${to}` : from}: ${m.text}`),
    })
  }
  return out
}
