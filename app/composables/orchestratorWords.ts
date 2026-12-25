import type { Component } from 'vue'
import { Accessibility, Braces, Compass, FlaskConical, Gauge, GraduationCap, Hammer, PanelsTopLeft, ShieldCheck, UserRound } from 'lucide-vue-next'
import type { Orchestration, OrchestrationEvent, Persona, PersonaRole, Phase } from '~/types/orchestration'
import { STRICTNESS_LEVELS, strictnessOf, templateById, type Job } from '~/utils/orchestration'
import type { RunState } from '~/utils/orchestratorView'
import { graphTitle } from '~/utils/runGraph'
import { namedAfterStage, stageKey } from '~/utils/runStageNames'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { useOrchestrator } from '~/stores/orchestrator'
import { useModels } from '~/stores/models'
import type { AgentId } from '~/types/chat'
import { orchestratorTabId } from '~/utils/orchestratorTabs'

/**
 * The Orchestrator's words, shared by its views: a run's state, a persona's name and focus (a ready-made
 * persona shows its template's translation until it is edited), what a job is doing.
 */
export function useOrchestratorWords() {
  const { t } = useI18n()

  function stateText(s: RunState): string {
    if (s.key === 'phase') return t('orchestrator.state.phase', { n: s.n, total: s.total, doing: t(`orchestrator.state.doing.${s.doing}`) })
    return t(`orchestrator.state.${s.key}`)
  }

  const translated = (p: Pick<Persona, 'template'>) => (p.template && templateById(p.template) ? p.template : null)

  function personaName(p: Pick<Persona, 'name' | 'template'> | undefined): string {
    if (!p) return t('orchestrator.setup.unnamed')
    const tpl = translated(p)
    return tpl ? t(`orchestrator.templates.${tpl}.name`) : p.name.trim() || t('orchestrator.setup.unnamed')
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
  const models = useModels()
  const modelText = (agent: AgentId, model: string, where: string | null) =>
    (model === 'default' ? t('orchestrator.picker.default') : models.label(agent, model, where))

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

  return { t, stateText, stageName, phaseName, personaName, personaFocus, roleText, roleShown, strictnessText, modelText, jobText, eventText }
}

/** Each ready-made persona's icon, by template id (`PERSONA_TEMPLATES`, and `domain-expert`). */
const TEMPLATE_ICONS: Record<string, Component> = {
  'lead': Compass,
  'builder': Hammer,
  'ui-ux': PanelsTopLeft,
  'security': ShieldCheck,
  'code-quality': Braces,
  'qa': FlaskConical,
  'performance': Gauge,
  'accessibility': Accessibility,
  'domain-expert': GraduationCap,
}

/** A template's icon; a template added later without one gets the plain persona mark, never none. */
export const templateIcon = (id: string | undefined): Component => (id && TEMPLATE_ICONS[id]) || UserRound

/**
 * Show a project's Orchestrator tab. `enable`: turn it on as well (its current run, or a new draft).
 * A window that holds one chat has no tabs of its own: nothing happens there.
 */
export function openOrchestrator(projectPath?: string | null, opts: { enable?: boolean } = {}) {
  const ws = useWorkspace()
  const path = projectPath ?? ws.activeProjectPath
  if (!path) return
  if (opts.enable) void useOrchestrator().enable(path)
  if (ws.activeProjectPath !== path) ws.setActiveProject(path)
  useThreads().show(orchestratorTabId(path))
}
