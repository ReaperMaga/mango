import type {
  GraphEdge, GraphLayout, GraphLiveState, GraphNode, GraphNodeState, GraphPoint, GraphRect, GraphStatus, GraphViewport, RunGraph,
} from '../types/runGraph.ts'

/*
 * Walking the run graph: ancestors and descendants, search, the work to focus or follow, fitting the view,
 * moving between nodes with the keyboard and the critical path. Plain Node (tests/runGraphLayout.test.ts):
 * only types are imported. Everything here reads; nothing feeds back into scheduling.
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

/** The edges inside a set of nodes plus a node: what highlighting ancestors or descendants lights up. */
export function edgesWithin(graph: RunGraph, ids: ReadonlySet<string>, also: string) {
  return graph.edges.filter(e => (ids.has(e.from) || e.from === also) && (ids.has(e.to) || e.to === also) && e.from !== e.to)
}

const fold = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase()

/**
 * The nodes matching a query, in node order: every word must appear in the node's text. The default text is
 * its title and kind; pass `textOf` for localized kind names, persona names or a status label.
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

/**
 * Follow mode's target. It stays on the current one while that is still active, so live updates do not move
 * the view; only when it finishes does it move to the first active node (or none: then the view stays put).
 */
export function followTarget(graph: RunGraph, live: GraphLiveState, current: string | null) {
  const active = focusNodes(graph, live, 'active')
  if (current && active.includes(current)) return current
  return active[0] ?? null
}

/**
 * The viewport after a structural update: a selection whose node is gone is cleared, expanded phases that no
 * longer exist are dropped. Offset, zoom, query, follow and highlight are kept: an update never recentres.
 * Returns the same object when nothing changed.
 */
export function reconcileViewport(viewport: GraphViewport, graph: RunGraph): GraphViewport {
  const index = graphIndex(graph)
  const phases = new Set(graph.nodes.filter(n => n.kind === 'phase' && n.phaseId !== null).map(n => n.phaseId!))
  const expandedPhaseIds = viewport.expandedPhaseIds.filter(id => phases.has(id))
  const selectedNodeId = viewport.selectedNodeId && index.order.has(viewport.selectedNodeId) ? viewport.selectedNodeId : null
  if (selectedNodeId === viewport.selectedNodeId && expandedPhaseIds.length === viewport.expandedPhaseIds.length) return viewport
  return { ...viewport, selectedNodeId, expandedPhaseIds }
}

/* Viewport geometry: a world point shows at `world * zoom + offset` in the view. */

/** The zoom range for manual zooming. Fit may go below `min` so that the whole graph shows. */
export const ZOOM = { min: 0.2, max: 2, step: 1.2 } as const

const clampZoom = (zoom: number, min: number = ZOOM.min, max: number = ZOOM.max) => Math.min(max, Math.max(min, zoom))

/**
 * The offset and zoom that fit a world rect into a view of this size, centred, never zoomed past `max` (1 by
 * default). The zoom goes below `ZOOM.min` when the rect needs it, so a fit always shows all of it.
 */
export function fitRect(rect: GraphRect, view: { width: number; height: number }, padding = 24, max = 1) {
  const w = Math.max(1, view.width - 2 * padding), h = Math.max(1, view.height - 2 * padding)
  const zoom = Math.min(rect.width > 0 ? w / rect.width : max, rect.height > 0 ? h / rect.height : max, max)
  return centred(rect, view, zoom > 0 && Number.isFinite(zoom) ? zoom : Math.min(max, ZOOM.min))
}

/** The offset that centres a world rect at this zoom, clamped to the manual range. */
export function centerOn(rect: GraphRect, view: { width: number; height: number }, zoom: number) {
  return centred(rect, view, clampZoom(zoom))
}

function centred(rect: GraphRect, view: { width: number; height: number }, zoom: number) {
  return {
    zoom,
    offset: { x: view.width / 2 - (rect.x + rect.width / 2) * zoom, y: view.height / 2 - (rect.y + rect.height / 2) * zoom },
  }
}

/**
 * Zoom around a view point (the pointer, or the view's centre), keeping that point still. Below `ZOOM.min`
 * (after a fit of a large graph) zooming out stays where it is and zooming in climbs back step by step.
 */
export function zoomAt(offset: GraphPoint, zoom: number, next: number, at: GraphPoint) {
  const z = clampZoom(next, zoom > 0 ? Math.min(ZOOM.min, zoom) : ZOOM.min)
  const wx = (at.x - offset.x) / zoom, wy = (at.y - offset.y) / zoom
  return { zoom: z, offset: { x: at.x - wx * z, y: at.y - wy * z } }
}

/** Whether a world rect is wholly in view: follow mode recentres only when its target is not. */
export function inView(rect: GraphRect, offset: GraphPoint, zoom: number, view: { width: number; height: number }, margin = 0) {
  const x = rect.x * zoom + offset.x, y = rect.y * zoom + offset.y
  return x >= margin && y >= margin && x + rect.width * zoom <= view.width - margin && y + rect.height * zoom <= view.height - margin
}

/** The rect around some laid-out nodes (those not laid out are skipped), or null when none is. */
export function rectOf(layout: GraphLayout, ids: Iterable<string>): GraphRect | null {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
  for (const id of ids) {
    const r = layout.nodes.get(id)
    if (!r) continue
    x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y)
    x2 = Math.max(x2, r.x + r.width); y2 = Math.max(y2, r.y + r.height)
  }
  return Number.isFinite(x1) ? { x: x1, y: y1, width: x2 - x1, height: y2 - y1 } : null
}

/**
 * Arrow-key navigation: the nearest laid-out node in a direction from the current one, preferring nodes in
 * line with it. Null when there is none that way. `from` measures from another rect than the node's own (an
 * expanded phase's header), `skip` leaves nodes out (its own members, or everything else).
 */
export function neighborIn(layout: GraphLayout, id: string, direction: 'left' | 'right' | 'up' | 'down',
  options: { from?: GraphRect | null; skip?: (id: string) => boolean } = {}) {
  const from = options.from ?? layout.nodes.get(id)
  if (!from) return null
  const cx = from.x + from.width / 2, cy = from.y + from.height / 2
  let best: string | null = null
  let score = Infinity
  for (const [other, r] of layout.nodes) {
    if (other === id || options.skip?.(other)) continue
    // A frame containing the node is not a neighbour of it.
    if (r.x <= from.x && r.y <= from.y && r.x + r.width >= from.x + from.width && r.y + r.height >= from.y + from.height) continue
    const dx = r.x + r.width / 2 - cx, dy = r.y + r.height / 2 - cy
    const along = direction === 'left' ? -dx : direction === 'right' ? dx : direction === 'up' ? -dy : dy
    const across = direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx)
    if (along <= 0) continue
    const s = along + 2 * across
    if (s < score) { score = s; best = other }
  }
  return best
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
