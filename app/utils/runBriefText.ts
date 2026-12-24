import type { Orchestration, Phase, PhaseTask } from '../types/orchestration.ts'
import type { OrchestrationStats } from './orchestration.ts'
import type { runBrief } from './runBrief.ts'
import { graphTitle, scrubText } from './runGraph.ts'
import type { RunLookup, RunWords } from './runWords.ts'

export interface RunBriefText {
  /** What a phase or a task is called here. */
  title: (item: Phase | PhaseTask) => string
  who: (persona: string) => string
  /** What goes on, in a few words; '' where the tasks under way say it themselves. */
  activity: string
  /** The last thing finished, as a sentence. */
  finished: string
  /** What goes on now, a sentence each: the most important first. */
  now: string[]
  /** What still waits its turn, as a sentence. */
  next: string
  /** All of it, in that order. */
  summary: string
}

/**
 * A run's progress in sentences (`OrchestratorBrief.vue`, and over the steps on the phone). Describes the recorded
 * assignments only: a scheduled task may still be waiting for a worker. Plain TypeScript, runnable in Node.
 */
export function runBriefText(
  run: Orchestration, stats: OrchestrationStats, brief: ReturnType<typeof runBrief>,
  { t, stateText, phaseName, personaName, jobText }: { t: RunLookup } & Pick<RunWords, 'stateText' | 'phaseName' | 'personaName' | 'jobText'>,
): RunBriefText {
  const { state, latest, active, waiting } = brief
  const { job } = stats
  const title = (item: Phase | PhaseTask) => 'persona' in item ? graphTitle(item.title) : phaseName(item)
  const who = (id: string) => personaName(run.personas.find(p => p.id === id))
  const activity = run.status !== 'running' || state.key === 'pausing' || state.key === 'needs-you' ? stateText(state)
    : active.length && job.kind === 'work' ? '' : jobText(run, job) || stateText(state)

  const finished = latest ? t('orchestrator.brief.completed', { name: title(latest) }) : ''
  const now: string[] = []
  let next = ''
  if (state.key === 'pausing') now.push(t('orchestrator.brief.pausing'))
  else if (state.key === 'paused') now.push(t('orchestrator.brief.paused'))
  else if (run.status === 'failed') now.push(t('orchestrator.brief.failedRun'))
  else if (run.status === 'running') {
    const working = active.filter(task => !waiting.has(task.persona))
    if (state.key === 'needs-you') now.push(t('orchestrator.brief.needs'))
    else if (job.kind === 'review') {
      now.push(t('orchestrator.brief.reviewing', {
        phase: phaseName(run.phases[job.phase]), round: job.round + 1,
        who: job.personas.map(id => scrubText(who(id), 60)).join(', '),
      }))
    } else if (job.kind === 'work') {
      if (!working.length) now.push(t('orchestrator.brief.preparing', { phase: phaseName(run.phases[job.phase]) }))
    } else if (activity) now.push(scrubText(activity, 220).replace(/[.]?$/, '.'))
    for (const [i, task] of working.slice(0, 2).entries()) {
      now.push(t(i ? 'orchestrator.brief.parallel' : 'orchestrator.brief.working', {
        who: scrubText(who(task.persona), 60), task: title(task),
      }))
    }
    if (working.length > 2) now.push(t('orchestrator.brief.more', { n: working.length - 2 }, working.length - 2))
    if (brief.next) next = t('orchestrator.brief.remaining', { name: title(brief.next) })
  } else if (state.key !== 'done' || !finished) now.push(stateText(state) + '.')
  return { title, who, activity, finished, now, next, summary: [finished, ...now, next].filter(Boolean).join(' ') }
}
