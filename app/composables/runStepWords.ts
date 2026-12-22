import type { AgentId, ThreadStatus } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { reasonWords } from '~/utils/runGraphReasons'
import { graphTitle, scrubText } from '~/utils/runGraph'
import { runOutcomeView } from '~/utils/orchestratorView'
import { liveTool, type Capture } from '~/utils/runWorkspace'
import type { PhaseSteps, RunSteps, Step, StepState } from '~/utils/runSteps'
import { formatDuration } from '~/utils/time'
import { useThreads } from '~/stores/threads'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

export interface Said { text: string; tone?: 'is-run' | 'is-wait' | 'is-fail' | 'is-done' }

/** The ripeness each step shows. */
export const stepDot = (s: StepState): ThreadStatus | 'idle' =>
  ({ done: 'done', run: 'running', wait: 'waiting', fail: 'error', hold: 'idle', plan: 'idle', rest: 'idle', skip: 'idle' } as const)[s]

const TONES: Partial<Record<StepState, Said['tone']>> = { run: 'is-run', wait: 'is-wait', fail: 'is-fail' }

/** How the steps of a run read: their names, and what each says about itself in a few words. */
export function useStepWords(source: () => { run: Orchestration; steps: RunSteps; taken: Map<string, Capture[]> }) {
  const words = useOrchestratorWords()
  const { t, personaName, phaseName } = words
  const threads = useThreads()

  const person = (id: string | null) => (id ? source().run.personas.find(p => p.id === id) : undefined)
  /** A persona's name as the graph may show it. */
  const who = (id: string | null) => {
    const p = person(id)
    return p ? scrubText(personaName(p), 120) : ''
  }
  const agent = (id: string | null): AgentId | null => person(id)?.agent ?? null
  const leadId = () => source().run.personas.find(p => p.role === 'lead')?.id ?? null
  /** Who does it: the lead does what nobody is named for, except what Mango does itself. */
  const doer = (s: Step) => s.who ?? (['question', 'publish', 'close', 'checks'].includes(s.kind) ? null : leadId())

  function title(s: Step): string {
    switch (s.kind) {
      case 'task': return s.title || t('runUI.task')
      case 'review': case 'again': return who(s.who) || t('graphUI.kind.review')
      case 'fix': return s.joins ? t('teamUI.joinFixes') : s.findings.length ? t('teamUI.fixN', { n: s.findings.length }, s.findings.length) : t('teamUI.fix')
      case 'join': {
        // Bringing one task's own copy into the project.
        if (s.title) return t('teamUI.merge', { title: s.title })
        if (s.label && s.label !== 'build' && s.label !== 'integration') return t('graphUI.kind.' + s.label)
        const phase = source().steps.phases.find(p => p.id === s.phase)
        return t(phase?.tasks ? 'teamUI.join' : 'teamUI.build')
      }
      case 'close': return t(s.operation ? 'graphUI.operation.' + s.operation : source().run.settings.commit ? 'teamUI.closeCommit' : 'teamUI.close')
      case 'goal': {
        if (s.state === 'done') return t('teamUI.goalMet')
        const o = source().run
        return t(o.outcome?.kind === 'incomplete' && o.status !== 'running' ? 'teamUI.goalNotMet' : 'teamUI.goalCheck')
      }
      case 'publish': return t(s.operation ? 'graphUI.operation.' + s.operation : 'teamUI.publish')
      case 'question': {
        const d = source().run.decisions?.find(x => x.id === s.decision)
        return d ? graphTitle(d.question) : t('teamUI.question')
      }
      default: return s.title || t('teamUI.' + s.kind)
    }
  }
  /** A step's name where it stands apart from its phase. */
  function fullTitle(s: Step): string {
    if (s.kind === 'review') return t('teamUI.reviewBy', { name: title(s) })
    if (s.kind === 'again') return t('teamUI.reviewByAgain', { name: title(s) })
    return title(s)
  }

  /** Why a step cannot go on yet, naming what it waits for. */
  function reason(s: Step): string {
    const { steps } = source()
    const w = reasonWords(s.reason, s.status ?? undefined, id => steps.of.has(id))
    if (!w) return ''
    const held = w.nodeId ? steps.all.get(steps.of.get(w.nodeId) ?? '') : undefined
    const phase = w.nodeId && !held ? steps.phases.find(p => 'phase:' + p.id === steps.of.get(w.nodeId!)) : undefined
    return t('graphUI.' + w.key, { label: w.label, node: held ? fullTitle(held) : phaseName(phase) })
  }

  /** What the agent on it does right now, in a few words. */
  function doing(s: Step): string {
    const o = source().run
    const id = doer(s)
    const chat = id ? threads.byId(o.chats[id]) : null
    const tool = liveTool(chat && threads.shown(chat))
    if (tool) return t('runUI.' + tool.key, { name: tool.name ?? '' })
    return t('teamUI.now.' + (['review', 'again', 'early'].includes(s.kind) ? 'review' : s.kind === 'fix' ? 'fix' : s.kind === 'checks' || s.kind === 'goal' ? 'check' : 'work'))
  }

  const took = (ms: number | null) => (ms !== null && ms >= 1000 ? formatDuration(ms) : '')

  /** What it says beside or under its name: what it is doing, what it found, or how long it took. */
  function says(s: Step): Said[] {
    const o = source().run
    const review = s.kind === 'review' || s.kind === 'again'
    const by: Said[] = !review && who(doer(s)) ? [{ text: who(doer(s)) }] : []
    const tone = TONES[s.state]
    const pics = s.kind === 'task' ? source().taken.get(s.id)?.filter(c => c.file).length ?? 0 : 0
    switch (s.state) {
      case 'plan': return review ? [{ text: t(s.kind === 'again' ? 'teamUI.looksAgain' : 'teamUI.reviews') }] : by
      case 'skip': return [...by, { text: t('graphUI.status.skipped') }]
      case 'hold': return [{ text: reason(s) || t('graphUI.status.' + (s.status ?? 'waiting')) }]
      case 'run': return [...by, { text: doing(s), tone }]
      case 'wait': return [...by, { text: s.decision ? t('teamUI.hasQuestion') : reason(s) || t('runUI.waitDecision'), tone }]
      case 'rest': return [...by, { text: s.incomplete ? t('orchestrator.overview.incompleteReview') : t('graphUI.status.' + (s.status ?? 'paused')) }]
      case 'fail': return review && s.open
        ? [{ text: t('teamUI.findings', { n: s.open }, s.open), tone }, ...(took(s.ms) ? [{ text: took(s.ms) }] : [])]
        : [...by, { text: t('graphUI.status.' + (s.status === 'incomplete' ? 'incomplete' : 'failed')), tone }]
    }
    const time: Said[] = took(s.ms) ? [{ text: took(s.ms) }] : []
    if (review) {
      const text = s.found
        ? s.open ? t('teamUI.findings', { n: s.found }, s.found) : t('teamUI.findingsFixed', { n: s.found }, s.found)
        : t(s.kind === 'again' ? 'teamUI.approvedFix' : 'orchestrator.overview.verdict.approve')
      return [{ text }, ...time]
    }
    if (s.kind === 'close' && !s.nodes.length && !o.settings.commit) return time
    return [...by, ...time, ...(s.status === 'unverified' ? [{ text: t('graphUI.status.unverified'), tone: 'is-wait' as const }] : []),
      ...(s.status === 'accepted-exception' ? [{ text: t('graphUI.status.accepted-exception'), tone: 'is-wait' as const }] : []),
      ...(pics ? [{ text: t('teamUI.pictures', { n: pics }, pics) }] : [])]
  }

  /** Under a phase's name: what goes on in it, or how it ended. */
  function phaseSays(p: PhaseSteps): Said {
    const o = source().run
    const phase = o.phases.find(x => x.id === p.id)
    const tasks = p.tasks ? t('teamUI.tasks', { n: p.tasks }, p.tasks) : ''
    if (phase?.skipped) return { text: t('graphUI.status.skipped') }
    if (p.state === 'plan') return { text: tasks }
    const steps = p.layers.flat()
    if (phase?.status === 'done') {
      const open = phase.rounds.flatMap(r => r.reviews.flatMap(v => v.findings)).filter(f => f.status !== 'fixed').length
      const end = phase.closure?.exception ? { text: t('runUI.exception'), tone: 'is-wait' as const }
        : open ? { text: t('teamUI.leftOpen', { n: open }, open), tone: 'is-wait' as const } : null
      if (end) return end
      const reviewed = steps.some(s => s.kind === 'review')
      return { text: [tasks, reviewed ? t(steps.some(s => s.kind === 'fix') ? 'teamUI.approvedAfterFix' : 'teamUI.approved') : ''].filter(Boolean).join(', ') || t('orchestrator.overview.phaseState.done') }
    }
    const tone = TONES[p.state]
    const now = steps.filter(s => s.state === 'run' || s.state === 'wait')
    const waits = now.find(s => s.state === 'wait')
    if (waits) return { text: waits.decision ? t('teamUI.asks', { name: who(waits.who) || t('orchestrator.roles.lead') }) : says(waits).at(-1)?.text ?? '', tone: 'is-wait' }
    const lead = now.find(s => s.wide)
    if (lead) return { text: lead.kind === 'fix' && lead.findings.length ? t('teamUI.fixing', { n: lead.findings.length }, lead.findings.length) : title(lead), tone }
    if (now.some(s => s.kind !== 'task')) return { text: t('orchestrator.overview.phaseState.reviewing'), tone }
    if (now.length) return { text: t('teamUI.tasksRunning', { n: now.length, total: p.tasks }), tone }
    if (phase?.status === 'reviewing' || phase?.status === 'fixing') return { text: t('orchestrator.overview.phaseState.' + phase.status) }
    return { text: p.tasks ? t('teamUI.tasksDone', { n: p.done, total: p.tasks }) : t('orchestrator.overview.phaseState.' + (phase?.status ?? 'pending')) }
  }

  /** Under the goal check: why it is not met, or what it still rests on. */
  function endSays(): string {
    const { run: o, steps } = source()
    const end = steps.end
    if (!end) return ''
    if (end.state === 'run') return doing(end)
    const v = runOutcomeView(o, null)
    const why = v?.reasons.find(x => x !== 'outstanding') ?? v?.reasons[0]
    if (why && ['incomplete', 'unverified', 'exceptions', 'done'].includes(v?.result ?? '')) return t(`runUI.why_${why}`)
    return t(end.state === 'done' ? 'teamUI.checkedByLead' : 'teamUI.goalCheckHint')
  }

  return { ...words, person, who, agent, doer, title, fullTitle, reason, doing, says, phaseSays, endSays, took }
}
