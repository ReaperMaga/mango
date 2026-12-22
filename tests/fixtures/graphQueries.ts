import type { GraphEdge, GraphLiveState, GraphStatus, RunGraph } from '../../app/types/runGraph.ts'
import { graphIndex } from '../../app/utils/runGraphTraversal.ts'

/* Questions the tests ask a run's graph: what leads where, what is active or stuck. */

type Kinds = readonly GraphEdge['kind'][] | null | undefined

function walk(graph: RunGraph, start: string, forward: boolean, kinds: Kinds) {
  const index = graphIndex(graph)
  const found = new Set<string>()
  if (!index.order.has(start)) return found
  const queue = [start]
  for (let i = 0; i < queue.length; i++) {
    for (const edge of (forward ? index.out : index.in).get(queue[i]!)!) {
      if (kinds && !kinds.includes(edge.kind)) continue
      const next = forward ? edge.to : edge.from
      if (next === start || found.has(next)) continue
      found.add(next)
      queue.push(next)
    }
  }
  return found
}

/** Every node that leads to this one (not itself), optionally over some edge kinds only. */
export function ancestors(graph: RunGraph, id: string, kinds?: Kinds) {
  return walk(graph, id, false, kinds)
}

/** Every node this one leads to (not itself), optionally over some edge kinds only. */
export function descendants(graph: RunGraph, id: string, kinds?: Kinds) {
  return walk(graph, id, true, kinds)
}

/** Statuses that mean observed work under way. */
export const ACTIVE_STATUSES: readonly GraphStatus[] = ['running', 'integrating', 'reviewing', 'verifying']
/** Statuses that mean something cannot go on by itself. */
export const BLOCKED_STATUSES: readonly GraphStatus[] = ['blocked', 'waiting', 'failed', 'paused', 'interrupted', 'incomplete']

/** The nodes to focus, in node order: observed active work, or what is blocked or waiting. A phase group only stands in for itself. */
export function focusNodes(graph: RunGraph, live: GraphLiveState, which: 'active' | 'blocked') {
  const statuses = which === 'active' ? ACTIVE_STATUSES : BLOCKED_STATUSES
  return [...graphIndex(graph).nodes.values()]
    .filter(n => {
      const state = live.nodes.get(n.id)
      return n.kind !== 'phase' && state && !state.replaced && statuses.includes(state.status)
    })
    .map(n => n.id)
}
