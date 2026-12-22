import type { GraphEdge, GraphLiveState, GraphNode, GraphNodeKind, RunGraph } from '../types/runGraph.ts'
import { entityOf } from './runGraph.ts'
import { phaseGroups } from './runGraphLayout.ts'
import { graphIndex } from './runGraphTraversal.ts'

/*
 * What a node of the run graph connects to, as the inspector, the canvas's outline and highlighting all show it,
 * and the names its links read by. Plain Node (tests/runGraphLinks.test.ts): only types and the pure layout and
 * traversal helpers are imported. Everything here reads the projection; nothing feeds back into scheduling.
 *
 * A phase group stands for its members: their edges to and from nodes outside the phase are the group's own
 * (aggregated per outside node, never invented), and edges between members stay inside it.
 */

/** How a link is drawn and named: a prerequisite, what happened before or after, or a planned step not yet taken. */
export type LinkStyle = 'dependency' | 'history' | 'planned'

export interface GraphLink {
  /** The node at the other end: the real node, never the collapsed group standing in for it. */
  readonly id: string
  /** The graph edges behind this link, in graph order; more than one when a phase's members share an outside node. */
  readonly edges: readonly string[]
  readonly kind: LinkStyle
}

const groupMaps = new WeakMap<RunGraph, Map<string, GraphNode>>()
function groupsOf(graph: RunGraph) {
  let map = groupMaps.get(graph)
  if (!map) { map = phaseGroups(graph); groupMaps.set(graph, map) }
  return map
}

const scopes = new WeakMap<RunGraph, Map<string, ReadonlySet<string>>>()
/**
 * The nodes one node stands for: itself, plus every member when it is a phase's group. Unknown IDs stand for
 * nothing. Computed once per graph and node.
 */
export function scopeOf(graph: RunGraph, id: string): ReadonlySet<string> {
  let byId = scopes.get(graph)
  if (!byId) { byId = new Map(); scopes.set(graph, byId) }
  const had = byId.get(id)
  if (had) return had
  const index = graphIndex(graph)
  const node = index.nodes.get(id)
  const scope = new Set<string>()
  if (node) {
    scope.add(id)
    if (node.kind === 'phase' && node.phaseId !== null && groupsOf(graph).get(node.phaseId) === node) {
      for (const n of index.nodes.values()) if (n.phaseId === node.phaseId) scope.add(n.id)
    }
  }
  byId.set(id, scope)
  return scope
}

/** The edges crossing a node's scope (see `scopeOf`), into it and out of it, in graph order. Self-links and internal ones never. */
export function boundaryEdges(graph: RunGraph, id: string): { into: GraphEdge[]; out: GraphEdge[] } {
  const index = graphIndex(graph)
  const scope = scopeOf(graph, id)
  const into: GraphEdge[] = []
  const out: GraphEdge[] = []
  for (const m of scope) {
    for (const e of index.in.get(m) ?? []) if (!scope.has(e.from)) into.push(e)
    for (const e of index.out.get(m) ?? []) if (!scope.has(e.to)) out.push(e)
  }
  const order = edgeOrder(graph)
  const byGraph = (a: GraphEdge, b: GraphEdge) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)
  return { into: into.sort(byGraph), out: out.sort(byGraph) }
}

const edgeOrders = new WeakMap<RunGraph, Map<string, number>>()
function edgeOrder(graph: RunGraph) {
  let map = edgeOrders.get(graph)
  if (!map) {
    map = new Map()
    graph.edges.forEach((e, i) => { if (!map!.has(e.id)) map!.set(e.id, i) })
    edgeOrders.set(graph, map)
  }
  return map
}

/** One edge as drawn: a planned step (live state) over its structural kind, as `edgeStyle` in `runGraphViewport.ts`. */
export function linkStyle(edge: GraphEdge, live: GraphLiveState | null | undefined): LinkStyle {
  return live?.plannedEdges.has(edge.id) ? 'planned' : edge.kind
}

const RANK: Record<LinkStyle, number> = { dependency: 0, history: 1, planned: 2 }

/**
 * Inputs and dependents of a node, one link per node at the other end: prerequisites first, then history, then
 * planned steps, each in graph order. For a phase group the links are its members' boundary edges. A link
 * over several edges takes the strongest of them: a prerequisite over history, anything that happened over a
 * planned step, so a planned style shows only when every edge behind it is still planned.
 */
export function nodeLinks(graph: RunGraph, id: string, live?: GraphLiveState | null): { into: GraphLink[]; out: GraphLink[] } {
  const { into, out } = boundaryEdges(graph, id)
  const usable = live && live.runId === graph.runId ? live : null
  const fold = (edges: GraphEdge[], end: (e: GraphEdge) => string) => {
    const by = new Map<string, { id: string; edges: string[]; kind: LinkStyle; first: number }>()
    edges.forEach((e, i) => {
      const other = end(e)
      const kind = linkStyle(e, usable)
      const had = by.get(other)
      if (!had) by.set(other, { id: other, edges: [e.id], kind, first: i })
      else {
        had.edges.push(e.id)
        if (RANK[kind] < RANK[had.kind]) had.kind = kind
      }
    })
    return [...by.values()]
      .sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.first - b.first)
      .map(({ id, edges, kind }): GraphLink => ({ id, edges, kind }))
  }
  return { into: fold(into, e => e.from), out: fold(out, e => e.to) }
}

/** Inputs and dependents by node ID, for labels and the outline. */
export function linkedNeighbours(graph: RunGraph, id: string) {
  const { into, out } = nodeLinks(graph, id)
  return { inputs: into.map(l => l.id), dependents: out.map(l => l.id) }
}

function reach(graph: RunGraph, id: string, forward: boolean) {
  const index = graphIndex(graph)
  const scope = scopeOf(graph, id)
  const found = new Set<string>()
  const queue = [...scope]
  for (let i = 0; i < queue.length; i++) {
    for (const e of (forward ? index.out : index.in).get(queue[i]!) ?? []) {
      const next = forward ? e.to : e.from
      if (scope.has(next) || found.has(next)) continue
      found.add(next)
      queue.push(next)
    }
  }
  return found
}

/** Every node leading to this one, from outside what it stands for: a phase group's are its members'. */
export function scopeAncestors(graph: RunGraph, id: string): Set<string> {
  return reach(graph, id, false)
}

/** Every node this one leads to, outside what it stands for: a phase group's are its members'. */
export function scopeDescendants(graph: RunGraph, id: string): Set<string> {
  return reach(graph, id, true)
}

// ---------------------------------------------------------------------------------------------------------
// Names for links to nodes

/** The localized words a node's link name is made of. Persona names come back already scrubbed by the caller. */
export interface LinkWords {
  kind(kind: NonNullable<GraphNode['label']>): string
  /** One-based. */
  round(n: number): string
  attempt(n: number): string
  revision(n: number): string
  /** A persona's display name, or null when the run has none by that ID. */
  persona(id: string): string | null
}

/** Kinds whose node ID names the reviewer (`graphNodeId(kind, phase, persona, round)` in `runGraph.ts`). */
const REVIEWER_KINDS: readonly GraphNodeKind[] = ['review', 'recheck']

/** Who did the work a node shows, when its name should say so: a review's or recheck's reviewer. */
export function reviewerOf(graph: RunGraph, id: string, live?: GraphLiveState | null): string | null {
  const node = graphIndex(graph).nodes.get(id)
  if (!node || !REVIEWER_KINDS.includes(node.kind)) return null
  return entityOf(id) ?? (live && live.runId === graph.runId ? live.nodes.get(id)?.personaId ?? null : null)
}

/**
 * A function naming nodes for links: the title (else the localized kind), the reviewer for reviews and rechecks,
 * the round, try or revision, and the phase when the node belongs to another one than `context` (or there is no
 * context, as in the run's timing). Parallel reviewers in one round thus read apart; two links that would still
 * read alike are told apart by their place in the graph. Names never carry anything but these sanitized parts.
 */
export function nodeLabeler(graph: RunGraph, live: GraphLiveState | null | undefined, words: LinkWords, context?: string | null) {
  const index = graphIndex(graph)
  const groups = groupsOf(graph)
  const here = context ? index.nodes.get(context)?.phaseId ?? null : null
  return (id: string): string => {
    const n = index.nodes.get(id)
    if (!n) return ''
    const parts = [n.title || words.kind(n.label ?? n.kind)]
    const reviewer = reviewerOf(graph, id, live)
    const name = reviewer ? words.persona(reviewer) : null
    if (name) parts.push(name)
    const a = n.attempt
    if (a) {
      if (a.round !== null) parts.push(words.round(a.round + 1))
      if (a.tryNumber !== null && (a.round === null || a.tryNumber > 1)) parts.push(words.attempt(a.tryNumber))
      else if (a.round === null && a.revision !== null) parts.push(words.revision(a.revision))
    }
    if (n.kind !== 'phase' && n.phaseId !== null && n.phaseId !== here) {
      const phase = groups.get(n.phaseId)
      if (phase?.title) parts.push(phase.title)
    }
    return parts.filter(Boolean).join(' · ')
  }
}

/**
 * Names for a list of links that must read apart (accessible names of buttons side by side): each `label(id)`,
 * and where two different nodes still share one, a one-based place among them in the list's order.
 */
export function distinctLabels(ids: readonly string[], label: (id: string) => string): Map<string, string> {
  const names = new Map<string, string>()
  const byName = new Map<string, string[]>()
  for (const id of new Set(ids)) {
    const name = label(id)
    names.set(id, name)
    byName.set(name, [...byName.get(name) ?? [], id])
  }
  for (const [name, same] of byName) {
    if (same.length < 2) continue
    same.forEach((id, i) => names.set(id, `${name} (${i + 1})`))
  }
  return names
}
