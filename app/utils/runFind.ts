/** Finding something in a run: which steps a few words lead to. Plain TypeScript, runnable in Node. */

import type { GraphNode, RunGraph } from '../types/runGraph.ts'
import { stepOrder, type RunSteps } from './runSteps.ts'

const fold = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase()

/**
 * The nodes matching a query, in node order: every word must appear in the node's text. The default text is its title and
 * kind, masked by the projection; `textOf` gives what the views show instead (localized names, people, a status).
 */
export function searchGraph(graph: RunGraph, query: string, textOf: (node: GraphNode) => string = n => `${n.title ?? ''} ${n.kind}`) {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const seen = new Set<string>()
  const hits: string[] = []
  for (const node of graph.nodes) {
    if (seen.has(node.id)) continue
    seen.add(node.id)
    const text = fold(textOf(node))
    if (words.every(w => text.includes(w))) hits.push(node.id)
  }
  return hits
}

/** The steps those nodes are read at, each once, from the top of the graph down. Folded phases count too. */
export function findSteps(graph: RunGraph, steps: RunSteps, query: string, textOf: (node: GraphNode) => string): string[] {
  const at = new Map(stepOrder(steps, new Set(steps.phases.map(p => p.id))).map((id, i) => [id, i]))
  const found = new Set(searchGraph(graph, query, textOf).flatMap(id => steps.of.get(id) ?? []).filter(id => at.has(id)))
  return [...found].sort((a, b) => at.get(a)! - at.get(b)!)
}
