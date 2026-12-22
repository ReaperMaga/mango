import type { GraphEdge, GraphLiveState, GraphNode, GraphNodeState, GraphStatus, RunGraph } from '../types/runGraph.ts'

/*
 * Walking the run graph: its adjacency and the critical path. Plain Node (tests/runGraphTraversal.test.ts): only
 * types are imported. Everything here reads; nothing feeds back into scheduling.
 *
 * Edges to unknown nodes and self-loops are ignored; cycles end the walk where it has already been.
 */

interface Index {
  order: Map<string, number>
  nodes: Map<string, GraphNode>
  out: Map<string, GraphEdge[]>
  in: Map<string, GraphEdge[]>
}

const indexes = new WeakMap<RunGraph, Index>()

/** Adjacency of a graph, computed once per graph object. */
export function graphIndex(graph: RunGraph): Index {
  const had = indexes.get(graph)
  if (had) return had
  const order = new Map<string, number>()
  const nodes = new Map<string, GraphNode>()
  graph.nodes.forEach((node, i) => {
    if (order.has(node.id)) return
    order.set(node.id, i)
    nodes.set(node.id, node)
  })
  const out = new Map<string, GraphEdge[]>()
  const into = new Map<string, GraphEdge[]>()
  for (const id of order.keys()) { out.set(id, []); into.set(id, []) }
  for (const edge of graph.edges) {
    if (edge.from === edge.to || !order.has(edge.from) || !order.has(edge.to)) continue
    out.get(edge.from)!.push(edge)
    into.get(edge.to)!.push(edge)
  }
  const index = { order, nodes, out, in: into }
  indexes.set(graph, index)
  return index
}

const UNWEIGHTED: readonly GraphStatus[] = ['skipped', 'superseded']

function measuredMs(state: GraphNodeState | undefined): number | null {
  const m = state?.measurements
  if (!m) return null
  if (m.wallMs !== null && Number.isFinite(m.wallMs) && m.wallMs >= 0) return m.wallMs
  if (m.startedAt !== null && m.endedAt !== null && m.endedAt >= m.startedAt) return m.endedAt - m.startedAt
  return null
}

/**
 * The critical path, always an estimate, over dependency edges including planned prerequisites.
 * Durations are its basis only when the history is complete and every node on the chain
 * has a measured duration (a running node's elapsed time so far counts; skipped and superseded ones weigh
 * nothing). Otherwise the basis is dependencies, the longest chain by steps, with no duration. Null when no
 * dependency edge exists. Cycles are cut where a depth-first walk in node order meets them; ties go to the
 * earlier node.
 */
export function criticalPath(graph: RunGraph, live: GraphLiveState): GraphLiveState['criticalPath'] {
  const index = graphIndex(graph)
  const ids = [...index.order.keys()]
  const deps = new Map<string, string[]>()
  let any = false
  for (const id of ids) {
    deps.set(id, index.out.get(id)!.filter(e => e.kind === 'dependency').map(e => e.to)
      .sort((a, b) => index.order.get(a)! - index.order.get(b)!))
    if (deps.get(id)!.length) any = true
  }
  if (!any) return null

  // Topological order of the dependency graph with back edges cut.
  const state = new Map<string, number>()
  const post: string[] = []
  const cut = new Set<string>()
  for (const root of ids) {
    if (state.get(root)) continue
    const stack: Array<[string, number]> = [[root, 0]]
    state.set(root, 1)
    while (stack.length) {
      const top = stack[stack.length - 1]!
      const next = deps.get(top[0])!
      if (top[1] >= next.length) { state.set(top[0], 2); post.push(top[0]); stack.pop(); continue }
      const w = next[top[1]++]!
      if (state.get(w) === 1) cut.add(JSON.stringify([top[0], w]))
      else if (!state.get(w)) { state.set(w, 1); stack.push([w, 0]) }
    }
  }
  const topo = post.reverse()
  // A phase frame or disconnected historical step may cover the whole run.
  // Only participants in a dependency can contribute to this estimate.
  const involved = ids.filter(id => deps.get(id)!.length || index.in.get(id)!.some(e => e.kind === 'dependency'))

  const solve = (weight: (id: string) => number) => {
    const best = new Map<string, number>()
    const prev = new Map<string, string | null>()
    for (const id of topo) { best.set(id, weight(id)); prev.set(id, null) }
    for (const id of topo) {
      for (const w of deps.get(id)!) {
        if (cut.has(JSON.stringify([id, w]))) continue
        const via = best.get(id)! + weight(w)
        const had = prev.get(w)
        if (via > best.get(w)! || (via === best.get(w)! && had !== null && had !== undefined && index.order.get(id)! < index.order.get(had)!)) {
          best.set(w, via)
          prev.set(w, id)
        }
      }
    }
    let end: string | null = null
    for (const id of involved) if (end === null || best.get(id)! > best.get(end)!) end = id
    const chain: string[] = []
    for (let at: string | null = end; at !== null; at = prev.get(at) ?? null) chain.push(at)
    return { chain: chain.reverse(), total: best.get(end!)! }
  }

  const weightOf = (id: string) => {
    const s = live.nodes.get(id)
    if (s && UNWEIGHTED.includes(s.status)) return 0
    return measuredMs(s)
  }
  if (live.history === 'complete') {
    const timed = solve(id => weightOf(id) ?? 0)
    if (timed.chain.length > 1 && timed.chain.every(id => weightOf(id) !== null) && timed.total > 0) {
      // The chain is only defensible when nothing unmeasured could be longer: every node with a dependency edge is measured.
      if (involved.every(id => weightOf(id) !== null))
        return { kind: 'estimate', basis: 'durations', nodeIds: timed.chain, durationMs: timed.total }
    }
  }
  const steps = solve(() => 1)
  if (steps.chain.length < 2) return null
  return { kind: 'estimate', basis: 'dependencies', nodeIds: steps.chain, durationMs: null }
}
