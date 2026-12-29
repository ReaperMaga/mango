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

/**
 * Show a project's Orchestrator tab.
 * A window that holds one chat has no tabs of its own: nothing happens there.
 */
export function openOrchestrator(projectPath?: string | null) {
  const ws = useWorkspace()
  const path = projectPath ?? ws.activeProjectPath
  if (!path) return
  if (ws.activeProjectPath !== path) ws.setActiveProject(path)
  useThreads().show(orchestratorTabId(path))
}
