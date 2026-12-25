import type { AgentId, Thread, ThreadStatus } from '../types/chat.ts'
import type { Orchestration, OrchestrationEvent, Persona, PersonaRole, Phase } from '../types/orchestration.ts'
import type { GraphNode } from '../types/runGraph.ts'
import { STRICTNESS_LEVELS, strictnessOf, templateById, type Job } from './orchestration.ts'
import { runOutcomeView, type RunState } from './orchestratorView.ts'
import { graphTitle, scrubText } from './runGraph.ts'
import { parseNodeId } from './runGraphInspector.ts'
import { reasonWords } from './runGraphReasons.ts'
import { redactCredentials } from './runRedaction.ts'
import { namedAfterStage, stageKey } from './runStageNames.ts'
import type { PhaseSteps, RunSteps, Step, StepState } from './runSteps.ts'
import { liveTool, type Capture } from './runWorkspace.ts'
import { timeTexts } from './timeText.ts'

/**
 * The Orchestrator's words, made from any `t`: a run's state, its team, its steps and what finding in it reads. The
 * desktop wraps them in `composables/orchestratorWords.ts` and `composables/runStepWords.ts`, the phone in
 * `mobile/src/run/words.ts`. Plain TypeScript, runnable in Node.
 */

/** Looks a message up by the desktop's key; the count picks the plural. */
export type RunLookup = (key: string, values?: Record<string, string | number>, count?: number) => string

export interface RunWordsOptions {
  t: RunLookup
  /** What a model is called; never asked for `default`. */
  modelLabel: (agent: AgentId, model: string, where: string | null) => string
  /** What a member nobody named is called ("Worker 2"); without it the name stays as it was saved. */
  workerName?: (n: number) => string
}

/** A run's state, a persona's name and focus (a ready-made persona shows its template's translation until it is edited), what a job is doing. */
export function runWords({ t, modelLabel, workerName }: RunWordsOptions) {
  function stateText(s: RunState): string {
    if (s.key === 'phase') return t('orchestrator.state.phase', { n: s.n, total: s.total, doing: t(`orchestrator.state.doing.${s.doing}`) })
    return t(`orchestrator.state.${s.key}`)
  }

  const translated = (p: Pick<Persona, 'template'>) => (p.template && templateById(p.template) ? p.template : null)

  function personaName(p: Pick<Persona, 'name' | 'template'> | undefined): string {
    if (!p) return t('orchestrator.setup.unnamed')
    const tpl = translated(p)
    if (tpl) return t(`orchestrator.templates.${tpl}.name`)
    const name = p.name.trim()
    // As `setWorkerGroups` numbers them.
    const own = workerName && /^Worker (\d+)$/.exec(name)
    return own ? workerName(Number(own[1])) : name || t('orchestrator.setup.unnamed')
  }

  function personaFocus(p: Pick<Persona, 'focus' | 'template'>): string {
    const tpl = translated(p)
    return tpl ? t(`orchestrator.templates.${tpl}.focus`) : p.focus
  }

  const stageName = (type: string) => t(stageKey(type))

  /** A phase as every Orchestrator view names it: sanitized, and one named only after its workflow stage in the stage's own words. */
  function phaseName(p: Pick<Phase, 'title' | 'stage'> | undefined): string {
    if (!p) return ''
    const stage = namedAfterStage(p)
    return stage ? stageName(stage) : graphTitle(p.title)
  }

  const roleText = (r: PersonaRole) => t(`orchestrator.roles.${r}`)

  /** The role beside a name, or '' where it would only repeat it ("Lead" the lead). */
  function roleShown(p: Pick<Persona, 'name' | 'template' | 'role'> | undefined): string {
    if (!p) return ''
    const role = roleText(p.role)
    return personaName(p).trim().toLocaleLowerCase() === role.toLocaleLowerCase() ? '' : role
  }

  /** A reviewer's strictness in a word ("Strict"); '' for the lead and workers, who have none. */
  function strictnessText(p: Pick<Persona, 'role' | 'strictness'> | undefined): string {
    if (p?.role !== 'reviewer') return ''
    const id = STRICTNESS_LEVELS.find(l => l.level === strictnessOf(p))?.id
    return id ? t(`orchestrator.strictness.levels.${id}.name`) : ''
  }

  /** A model as every Orchestrator view names it: the CLI's choice reads "Default" for every agent. */
  const modelText = (agent: AgentId, model: string, where: string | null) =>
    (model === 'default' ? t('orchestrator.picker.default') : modelLabel(agent, model, where))

  /** "Security reviewing PDF export, round 2": what a job does (null for none). */
  function jobText(o: Orchestration, job: Job): string | null {
    const lead = personaName(o.personas.find(p => p.role === 'lead'))
    const phaseTitle = 'phase' in job ? phaseName(o.phases[job.phase]) : ''
    const names = (ids: string[]) => [...new Set(ids)].map(id => personaName(o.personas.find(p => p.id === id))).join(', ')
    switch (job.kind) {
      case 'hold': return job.reason
      case 'plan': return t('orchestrator.overview.job.plan', { lead })
      case 'assign': return t('orchestrator.overview.job.assign', { lead, phase: phaseTitle })
      case 'work': {
        const tasks = o.phases[job.phase]?.tasks ?? []
        const who = tasks.filter(x => x.status === 'working' || job.tasks.includes(x.id)).map(x => x.persona)
        return t('orchestrator.overview.job.work', { who: who.length ? names(who) : t('orchestrator.overview.job.waiting'), phase: phaseTitle })
      }
      case 'build': return t('orchestrator.overview.job.build', { lead, phase: phaseTitle })
      case 'review': return t('orchestrator.overview.job.review', { who: names(job.personas), phase: phaseTitle, round: job.round + 1 })
      case 'fix': return t('orchestrator.overview.job.fix', { lead, phase: phaseTitle, round: job.round + 1 })
      case 'close': return t('orchestrator.overview.job.close', { phase: phaseTitle })
      case 'check': return t('orchestrator.overview.job.check', { lead })
      case 'wrap': return t('orchestrator.overview.job.wrap', { lead })
      case 'steer': return t('orchestrator.overview.job.steer', { lead, n: job.messages.length }, job.messages.length)
      default: return null
    }
  }

  const eventText = (e: OrchestrationEvent) => t(`orchestrator.events.${e.kind}`)

  return { stateText, stageName, phaseName, personaName, personaFocus, roleText, roleShown, strictnessText, modelText, jobText, eventText }
}
export type RunWords = ReturnType<typeof runWords>

/** A few words a step says about itself. `tone` is the desktop's class for their ink. */
export interface StepSaid { text: string; tone?: 'is-run' | 'is-wait' | 'is-fail' | 'is-done' }

/** The ripeness each step shows. */
export const stepRipeness = (s: StepState): ThreadStatus | 'idle' =>
  ({ done: 'done', run: 'running', wait: 'waiting', fail: 'error', hold: 'idle', plan: 'idle', rest: 'idle', skip: 'idle' } as const)[s]

const TONES: Partial<Record<StepState, StepSaid['tone']>> = { run: 'is-run', wait: 'is-wait', fail: 'is-fail' }

export interface StepWordsOptions {
  t: RunLookup
  words: RunWords
  /** The run as shown now: asked for each time, so the words follow it. */
  source: () => { run: Orchestration; steps: RunSteps; taken: Map<string, Capture[]> }
  /** A persona's chat as shown, with the turn a run driven elsewhere has under way. */
  chatOf: (run: Orchestration, persona: string) => Thread | null | undefined
}

/** How the steps of a run read: their names, and what each says about itself in a few words. */
export function runStepWords({ t, words, source, chatOf }: StepWordsOptions) {
  const { personaName, phaseName } = words
  const { formatDuration } = timeTexts((key, values) => (typeof values === 'number' ? t(key, {}, values) : t(key, values ?? {})), () => 'en')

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
    const tool = liveTool(id ? chatOf(o, id) : null)
    if (tool) return t('runUI.' + tool.key, { name: tool.name ?? '' })
    return t('teamUI.now.' + (['review', 'again', 'early'].includes(s.kind) ? 'review' : s.kind === 'fix' ? 'fix' : s.kind === 'checks' || s.kind === 'goal' ? 'check' : 'work'))
  }

  const took = (ms: number | null) => (ms !== null && ms >= 1000 ? formatDuration(ms) : '')

  /** What it says beside or under its name: what it is doing, what it found, or how long it took. */
  function says(s: Step): StepSaid[] {
    const o = source().run
    const review = s.kind === 'review' || s.kind === 'again'
    const by: StepSaid[] = !review && who(doer(s)) ? [{ text: who(doer(s)) }] : []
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
    const time: StepSaid[] = took(s.ms) ? [{ text: took(s.ms) }] : []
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
  function phaseSays(p: PhaseSteps): StepSaid {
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

  /** What finding in a run reads of a node: the words the views show, so nothing masked can be found. */
  function textOf(n: GraphNode): string {
    const { steps, run } = source()
    const id = parseNodeId(n.id)
    const words = [n.title, t('graphUI.kind.' + n.kind)]
    if (n.kind === 'phase') {
      const p = steps.phases.find(x => x.id === n.phaseId)
      if (p) words.push(phaseName(p), phaseSays(p).text)
    } else if (n.kind === 'decision') {
      const d = run.decisions?.find(x => x.id === id?.entity)
      if (d) words.push(redactCredentials(d.question), redactCredentials(d.answer ?? ''), who(d.persona ?? null))
    } else if (n.kind === 'finding') {
      const raised = run.phases.find(p => p.id === n.phaseId)?.rounds.flatMap(r => r.reviews).find(v => v.findings.some(f => f.id === id?.entity))
      const f = raised?.findings.find(x => x.id === id?.entity)
      if (f) words.push(graphTitle(f.title), t('orchestrator.overview.severity.' + f.severity), t('orchestrator.overview.findingState.' + f.status), who(raised!.persona))
    } else {
      const s = steps.all.get(steps.of.get(n.id) ?? '')
      if (s) words.push(title(s), fullTitle(s), who(doer(s)), ...says(s).map(x => x.text))
    }
    return words.filter(Boolean).join(' ')
  }

  return { person, who, agent, doer, title, fullTitle, reason, doing, says, phaseSays, endSays, took, textOf }
}
