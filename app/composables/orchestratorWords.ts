import type { Component } from 'vue'
import { Accessibility, Braces, Compass, FlaskConical, Gauge, GraduationCap, Hammer, PanelsTopLeft, ShieldCheck, UserRound } from 'lucide-vue-next'
import { runWords, type RunLookup } from '~/utils/runWords'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { useOrchestrator } from '~/stores/orchestrator'
import { useModels } from '~/stores/models'
import { orchestratorTabId } from '~/utils/orchestratorTabs'

/**
 * The Orchestrator's words, shared by its views: a run's state, a persona's name and focus (a ready-made
 * persona shows its template's translation until it is edited), what a job is doing.
 */
export function useOrchestratorWords() {
  const { t } = useI18n()

  const models = useModels()
  const lookup: RunLookup = (key, values = {}, count) => (count === undefined ? t(key, values) : t(key, values, count))
  return { t, lookup, ...runWords({ t: lookup, modelLabel: (agent, model, where) => models.label(agent, model, where) }) }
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
