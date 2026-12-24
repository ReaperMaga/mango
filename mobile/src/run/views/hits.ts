import type { GraphNode } from '~/types/runGraph'
import { findSteps, searchGraph } from '~/utils/runFind'
import type { RunData } from '../data'

/** A step or a phase (`phase:<id>`) a few words lead to, and what in it matched where its own row does not say it. */
export interface Hit { id: string; inside: string }

/** The hits from the top of the run down, folded phases included. A finding or a question is named: its step's row shows neither. */
export function hitsOf({ projection: { graph }, steps }: Pick<RunData, 'projection' | 'steps'>, query: string, textOf: (n: GraphNode) => string): Hit[] {
  if (!query.trim()) return []
  const inside = new Map<string, string>()
  const nodes = new Map(graph.nodes.map(n => [n.id, n]))
  for (const id of searchGraph(graph, query, textOf)) {
    const node = nodes.get(id)
    const step = steps.of.get(id)
    if (step && node?.kind === 'finding' && node.title && !inside.has(step)) inside.set(step, node.title)
  }
  return findSteps(graph, steps, query, textOf).map(id => ({ id, inside: inside.get(id) ?? '' }))
}
