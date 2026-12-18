/**
 * The Orchestrator opens as a tab in the main pane beside the chats, one per project. Its id carries only
 * the project: the tab shows that project's current run (`useOrchestrator().current`), or the way to start
 * one, so it outlives any single run. Unlike the other view tabs it is kept with the layout (`isKeptTab`).
 */
const PREFIX = 'orchestrator\u0001'

export const orchestratorTabId = (projectPath: string) => `${PREFIX}${projectPath}`

export const isOrchestratorTab = (id: string | null | undefined): id is string => !!id && id.startsWith(PREFIX)

export function parseOrchestratorTab(id: string | null | undefined): { projectPath: string } | null {
  if (!isOrchestratorTab(id)) return null
  const projectPath = id.slice(PREFIX.length)
  return projectPath ? { projectPath } : null
}
