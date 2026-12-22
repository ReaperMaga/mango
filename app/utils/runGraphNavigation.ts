import type { Thread } from '../types/chat.ts'
import type { Orchestration } from '../types/orchestration.ts'
import type { GraphDestination, GraphViewport, RunGraph } from '../types/runGraph.ts'

const navigationGraphs = new WeakMap<RunGraph, RunGraph>()

/** Proposal assignments precede their phase. Keep their stable source ID for inspector lookups,
 * but give the outline, link grouping and keyboard navigation the same top-level membership as layout. */
export function navigationGraph(graph: RunGraph): RunGraph {
  const cached = navigationGraphs.get(graph)
  if (cached) return cached
  const result = graph.nodes.some(n => n.proposal && n.phaseId !== null)
    ? { ...graph, nodes: graph.nodes.map(n => n.proposal ? { ...n, phaseId: null } : n) }
    : graph
  navigationGraphs.set(graph, result)
  return result
}

type WorkspaceLink = Exclude<GraphDestination, { view: 'decision' | 'chat' }> | { view: 'overview' }
type Route =
  | { kind: 'chat'; id: string }
  | { kind: 'unavailable' }
  | { kind: 'inbox'; decisionId: string }
  | { kind: 'workspace'; location: WorkspaceLink; decisionId?: string }

/** Resolve against the latest run at click time. Synced chat IDs alone don't establish ownership. */
export function graphRoute(run: Orchestration, target: GraphDestination,
  byId: (id: string) => Pick<Thread, 'id' | 'projectPath' | 'team'> | null): Route | null {
  if (target.view === 'chat') {
    const id = run.chats[target.personaId]
    const chat = typeof id === 'string' && id && byId(id)
    return chat && chat.id === id && chat.team?.run === run.id &&
      chat.team.persona === target.personaId && chat.projectPath === run.projectPath
      ? { kind: 'chat', id } : { kind: 'unavailable' }
  }
  if (target.view === 'decision') {
    const { decisionId } = target
    const decision = run.decisions?.find(d => d.id === decisionId)
    if (!decision) return null
    if (decision.status === 'pending' && !run.archived) return { kind: 'inbox', decisionId: decision.id }
    if (decision.status === 'answered') return { kind: 'workspace', location: { view: 'overview' }, decisionId: decision.id }
    target = { view: decision.kind === 'plan' ? 'plan' : 'results', phase: decision.phase }
  }
  const { phase, task } = target
  if (phase !== undefined || task !== undefined) {
    const group = run.phases.find(p => p.id === phase)
    if (!group || (task !== undefined && !group.tasks?.some(t => t.id === task))) return null
  }
  return { kind: 'workspace', location: target.view === 'results' && !phase ? { view: 'overview' } : target }
}

export function shouldShowPendingPlan(id: string | undefined, current: { view: string; phase?: string }) {
  return !!id && !current.phase && current.view !== 'plan' && current.view !== 'graph'
}

/** Window-local camera memory. Never retain a projection or a run. */
export function createGraphCameras() {
  const cameras = new Map<string, GraphViewport>()
  return (pane: string, run: Pick<Orchestration, 'projectPath' | 'id'>, next?: GraphViewport) => {
    const key = JSON.stringify([pane, run.projectPath, run.id])
    const viewport = next ?? cameras.get(key)
    if (viewport) {
      cameras.delete(key)
      cameras.set(key, viewport)
      if (cameras.size > 12) cameras.delete(cameras.keys().next().value!)
    }
    return viewport
  }
}
