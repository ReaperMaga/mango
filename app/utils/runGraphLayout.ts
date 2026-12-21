import type { GraphEdge, GraphLayout, GraphNode, GraphPoint, GraphRect, RunGraph } from '../types/runGraph.ts'

/*
 * The run graph's layout: a pure, layered (Sugiyama-style) placement of the visible nodes, left to right,
 * with directed routes. Plain Node (tests/runGraphLayout.test.ts): only types are imported.
 *
 * It reads structure only: node IDs, phases, edges, their order and which phases are expanded. Titles,
 * live status, timing, usage and tokens never reach it, so a clock or token update cannot move a node, and
 * `createLayoutCache` hands back the same layout object while `layoutKey` is unchanged.
 *
 * A collapsed phase is one node (its `phase` group); its members are hidden and their outside connections
 * meet the group. An expanded phase is a frame (the group's rect) around a layered layout of its members.
 * Parallel work lands in one layer, stacked as lanes. Ties are broken by the graph's node order, never by
 * IDs, positions or state: the projection must list nodes in a stable order.
 */

/** Node sizes in world units. Fixed per kind so a title never changes the layout. */
export const GRAPH_NODE = { width: 176, height: 44 } as const
export const GRAPH_PHASE = { width: 208, height: 56 } as const
/** An expanded phase's frame: room for its header above the members, padding around them. */
export const GRAPH_FRAME = { header: 32, padding: 16 } as const
export const GRAPH_GAP = { layer: 64, row: 16, lane: 6 } as const

const RANK: Record<GraphEdge['kind'], number> = { dependency: 0, history: 1, planned: 2 }

type Expanded = Iterable<string> | null | undefined

/** The phase groups of a graph: a phase ID to its group node. Nodes of a phase without one stay top-level. */
export function phaseGroups(graph: RunGraph) {
  const groups = new Map<string, GraphNode>()
  for (const node of graph.nodes) if (node.kind === 'phase' && node.phaseId !== null && !groups.has(node.phaseId)) groups.set(node.phaseId, node)
  return groups
}

function isMember(node: GraphNode, groups: Map<string, GraphNode>) {
  return node.phaseId !== null && groups.has(node.phaseId) && groups.get(node.phaseId) !== node
}

/** The expanded phases that exist in this graph, sorted: the only part of `expanded` that matters. */
export function expandedPhases(graph: RunGraph, expanded: Expanded) {
  const groups = phaseGroups(graph)
  return [...new Set(expanded ?? [])].filter(id => groups.has(id)).sort()
}

/**
 * Where a node shows: itself, or its phase group while that phase is collapsed. `null` for an unknown ID.
 * Use it to keep a selection or a search hit visible after a phase collapses.
 */
export function visibleNodeId(graph: RunGraph, expanded: Expanded, id: string) {
  const node = graph.nodes.find(n => n.id === id)
  if (!node) return null
  const groups = phaseGroups(graph)
  if (!isMember(node, groups)) return node.id
  return new Set(expanded ?? []).has(node.phaseId!) ? node.id : groups.get(node.phaseId!)!.id
}

/** The phases to expand so that these nodes show, in node order. */
export function phasesToReveal(graph: RunGraph, expanded: Expanded, ids: Iterable<string>) {
  const groups = phaseGroups(graph)
  const open = new Set(expanded ?? [])
  const wanted = new Set(ids)
  const phases: string[] = []
  for (const node of graph.nodes) {
    if (!wanted.has(node.id) || !isMember(node, groups) || open.has(node.phaseId!) || phases.includes(node.phaseId!)) continue
    phases.push(node.phaseId!)
  }
  return phases
}

/**
 * The layout's whole structural input. Equal keys give identical layouts. Edge order and the order of
 * `expanded` do not matter; node order does (it breaks ties). Titles and live state are not part of it.
 */
export function layoutKey(graph: RunGraph, expanded: Expanded) {
  const ids = new Set(graph.nodes.map(n => n.id))
  const edges = graph.edges.filter(e => ids.has(e.from) && ids.has(e.to)).map(e => e.id).sort()
  return JSON.stringify([graph.runId, graph.nodes.map(n => n.id), edges, expandedPhases(graph, expanded)])
}

/** Remembers the last layout and returns that same object while the structure is unchanged. */
export function createLayoutCache() {
  let key: string | null = null
  let last: GraphLayout | null = null
  let runs = 0
  return {
    layout(graph: RunGraph, expanded: Expanded): GraphLayout {
      const next = layoutKey(graph, expanded)
      if (next !== key || !last) {
        last = layoutRun(graph, expanded)
        key = next
        runs++
      }
      return last
    },
    /** How many times the layout was computed: for tests and measurements. */
    get runs() { return runs },
    clear() { key = null; last = null },
  }
}

interface Item { id: string; width: number; height: number }
interface Pair { from: string; to: string }
/** One horizontal stretch of a long edge through a layer it skips: the lane it reserved there. */
interface Span { x1: number; x2: number; y: number }
interface Placed {
  rects: Map<string, GraphRect>
  /** Per pair key (`pairKey`): the lanes through skipped layers, in the pair's direction, and whether layering reversed it. */
  paths: Map<string, { spans: Span[]; reversed: boolean }>
  width: number
  height: number
}

const pairKey = (from: string, to: string) => JSON.stringify([from, to])

/**
 * Layered placement of items in their given order: cycles broken by depth-first search (back edges reversed),
 * longest-path layers, a dummy lane per skipped layer, barycentre ordering sweeps, and rows that follow their
 * neighbours (isotonic regression keeps the order and the gaps). Coordinates start at 0,0.
 */
function layered(items: Item[], pairs: Pair[]): Placed {
  const index = new Map(items.map((item, i) => [item.id, i]))
  const n = items.length
  const seen = new Set<string>()
  const edges: Array<[number, number]> = []
  for (const p of pairs) {
    const a = index.get(p.from), b = index.get(p.to)
    if (a === undefined || b === undefined || a === b) continue
    const k = pairKey(p.from, p.to)
    if (seen.has(k)) continue
    seen.add(k)
    edges.push([a, b])
  }
  edges.sort((x, y) => x[0] - y[0] || x[1] - y[1])
  const out: number[][] = Array.from({ length: n }, () => [])
  edges.forEach(([a], e) => out[a]!.push(e))
  for (const list of out) list.sort((x, y) => edges[x]![1] - edges[y]![1])

  // Break cycles: an edge back to a node still on the depth-first stack is reversed for layering only.
  const reversed = new Array<boolean>(edges.length).fill(false)
  const state = new Uint8Array(n)
  for (let root = 0; root < n; root++) {
    if (state[root]) continue
    const stack: Array<[number, number]> = [[root, 0]]
    state[root] = 1
    while (stack.length) {
      const top = stack[stack.length - 1]!
      const [v, i] = top
      if (i >= out[v]!.length) {
        state[v] = 2
        stack.pop()
        continue
      }
      top[1]++
      const e = out[v]![i]!
      const w = edges[e]![1]
      if (state[w] === 1) reversed[e] = true
      else if (!state[w]) {
        state[w] = 1
        stack.push([w, 0])
      }
    }
  }
  const dag = edges.map(([a, b], e) => (reversed[e] ? [b, a] : [a, b]) as [number, number])
  const preds: number[][] = Array.from({ length: n }, () => [])
  const succs: number[][] = Array.from({ length: n }, () => [])
  for (const [a, b] of dag) {
    succs[a]!.push(b)
    preds[b]!.push(a)
  }

  // Longest-path layers in topological order; a source with successors moves right, next to them.
  const indeg = preds.map(p => p.length)
  const order: number[] = []
  for (let v = 0; v < n; v++) if (!indeg[v]) order.push(v)
  for (let i = 0; i < order.length; i++) for (const w of succs[order[i]!]!) if (!--indeg[w]!) order.push(w)
  const layer = new Array<number>(n).fill(0)
  for (const v of order) for (const w of succs[v]!) layer[w] = Math.max(layer[w]!, layer[v]! + 1)
  for (let i = order.length - 1; i >= 0; i--) {
    const v = order[i]!
    if (preds[v]!.length || !succs[v]!.length) continue
    layer[v] = Math.min(...succs[v]!.map(w => layer[w]!)) - 1
  }
  const layerCount = n ? Math.max(...layer) + 1 : 0

  // Virtual nodes: real items first, then one dummy per layer a dag edge skips.
  interface V { real: number; layer: number; rank: number; height: number }
  const vs: V[] = items.map((item, i) => ({ real: i, layer: layer[i]!, rank: i, height: item.height }))
  const vPreds: number[][] = preds.map(() => [])
  const vSuccs: number[][] = succs.map(() => [])
  const chains: number[][] = []
  dag.forEach(([a, b]) => {
    const chain: number[] = []
    let prev = a
    for (let l = layer[a]! + 1; l < layer[b]!; l++) {
      const id = vs.length
      vs.push({ real: -1, layer: l, rank: a + (l - layer[a]!) / (layerCount + 1), height: 0 })
      vPreds.push([prev])
      vSuccs.push([])
      vSuccs[prev]!.push(id)
      chain.push(id)
      prev = id
    }
    vSuccs[prev]!.push(b)
    vPreds[b]!.push(prev)
    chains.push(chain)
  })

  // Ordering: initial by rank, then alternating barycentre sweeps; ties keep the current order.
  const layers: number[][] = Array.from({ length: layerCount }, () => [])
  vs.forEach((v, id) => layers[v.layer]!.push(id))
  for (const list of layers) list.sort((x, y) => vs[x]!.rank - vs[y]!.rank)
  const pos = new Float64Array(vs.length)
  const index0 = () => { for (const list of layers) list.forEach((id, i) => { pos[id] = i }) }
  index0()
  const sweep = (l: number, adj: number[][]) => {
    const list = layers[l]!
    const bary = new Map<number, number>()
    for (const id of list) {
      const ns = adj[id]!
      bary.set(id, ns.length ? ns.reduce((s, x) => s + pos[x]!, 0) / ns.length : pos[id]!)
    }
    list.sort((x, y) => bary.get(x)! - bary.get(y)! || pos[x]! - pos[y]!)
    list.forEach((id, i) => { pos[id] = i })
  }
  for (let iter = 0; iter < 4; iter++) {
    for (let l = 1; l < layerCount; l++) sweep(l, vPreds)
    for (let l = layerCount - 2; l >= 0; l--) sweep(l, vSuccs)
  }

  // Columns: each layer as wide as its widest item, items centred in it.
  const colX: number[] = []
  const colW: number[] = []
  let x = 0
  for (let l = 0; l < layerCount; l++) {
    const w = Math.max(0, ...layers[l]!.filter(id => vs[id]!.real >= 0).map(id => items[vs[id]!.real]!.width))
    colX.push(x)
    colW.push(w)
    x += w + GRAPH_GAP.layer
  }

  // Rows: each item's centre wants its neighbours' mean; the layer's order and gaps are kept exactly.
  const top = new Float64Array(vs.length)
  const gapAfter = (list: number[], k: number) => (vs[list[k]!]!.real < 0 && vs[list[k + 1]!]!.real < 0 ? GRAPH_GAP.lane : GRAPH_GAP.row)
  const stack = (l: number) => {
    let y = 0
    const list = layers[l]!
    list.forEach((id, k) => { top[id] = y; y += vs[id]!.height + (k < list.length - 1 ? gapAfter(list, k) : 0) })
  }
  const place = (l: number, adj: (id: number) => number[], fresh: boolean) => {
    const list = layers[l]!
    const offsets: number[] = []
    let off = 0
    list.forEach((id, k) => { offsets.push(off); off += vs[id]!.height + (k < list.length - 1 ? gapAfter(list, k) : 0) })
    const targets: number[] = []
    let last: number | null = null
    list.forEach((id, k) => {
      const ns = adj(id)
      let want: number
      if (ns.length) want = ns.reduce((s, w) => s + top[w]! + vs[w]!.height / 2, 0) / ns.length - vs[id]!.height / 2
      else if (!fresh) want = top[id]!
      else want = last === null ? 0 : last + offsets[k]! - offsets[k - 1]!
      last = want
      targets.push(want - offsets[k]!)
    })
    // Pool adjacent violators: the closest non-decreasing sequence to the targets.
    const blocks: Array<{ sum: number; count: number }> = []
    for (const t of targets) {
      blocks.push({ sum: t, count: 1 })
      while (blocks.length > 1) {
        const b = blocks[blocks.length - 1]!, a = blocks[blocks.length - 2]!
        if (a.sum / a.count <= b.sum / b.count) break
        a.sum += b.sum
        a.count += b.count
        blocks.pop()
      }
    }
    let k = 0
    for (const b of blocks) for (let c = 0; c < b.count; c++, k++) top[list[k]!] = b.sum / b.count + offsets[k]!
  }
  if (layerCount) stack(0)
  for (let l = 1; l < layerCount; l++) place(l, id => vPreds[id]!, true)
  for (let l = layerCount - 2; l >= 0; l--) place(l, id => vSuccs[id]!, false)
  for (let l = 1; l < layerCount; l++) place(l, id => [...vPreds[id]!, ...vSuccs[id]!], false)

  let minY = Infinity, maxY = -Infinity
  vs.forEach((v, id) => { minY = Math.min(minY, top[id]!); maxY = Math.max(maxY, top[id]! + v.height) })
  if (!Number.isFinite(minY)) minY = maxY = 0
  const rects = new Map<string, GraphRect>()
  items.forEach((item, i) => {
    const l = layer[i]!
    rects.set(item.id, { x: colX[l]! + (colW[l]! - item.width) / 2, y: top[i]! - minY, width: item.width, height: item.height })
  })
  const paths = new Map<string, { spans: Span[]; reversed: boolean }>()
  edges.forEach(([a, b], e) => {
    const spans = chains[e]!.map(id => ({ x1: colX[vs[id]!.layer]!, x2: colX[vs[id]!.layer]! + colW[vs[id]!.layer]!, y: top[id]! - minY }))
    if (reversed[e]) spans.reverse().forEach(s => { const t = s.x1; s.x1 = s.x2; s.x2 = t })
    paths.set(pairKey(items[a]!.id, items[b]!.id), { spans, reversed: reversed[e]! })
  })
  return { rects, paths, width: layerCount ? x - GRAPH_GAP.layer : 0, height: maxY - minY }
}

const round = (v: number) => Math.round(v * 100) / 100

/** A directed orthogonal route: out of one side, through the reserved lanes, into the other; bends sit in the gaps. */
function route(from: GraphRect, to: GraphRect, spans: Span[], reversed: boolean): GraphPoint[] {
  const start = { x: reversed ? from.x : from.x + from.width, y: from.y + from.height / 2 }
  const end = { x: reversed ? to.x + to.width : to.x, y: to.y + to.height / 2 }
  const stops: GraphPoint[] = [start]
  for (const s of spans) stops.push({ x: s.x1, y: s.y }, { x: s.x2, y: s.y })
  stops.push(end)
  const points: GraphPoint[] = [stops[0]!]
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!, b = stops[i]!
    if (a.y !== b.y) {
      const mx = (a.x + b.x) / 2
      points.push({ x: mx, y: a.y }, { x: mx, y: b.y })
    }
    points.push(b)
  }
  const clean: GraphPoint[] = []
  for (const p of points) {
    const q = { x: round(p.x), y: round(p.y) }
    const last = clean[clean.length - 1]
    if (last && last.x === q.x && last.y === q.y) continue
    const prev = clean[clean.length - 2]
    if (last && prev && ((prev.x === last.x && last.x === q.x) || (prev.y === last.y && last.y === q.y))) clean.pop()
    clean.push(q)
  }
  return clean
}

/**
 * Lays out the visible part of a run graph. Edges to unknown nodes and self-loops are dropped; cycles are
 * drawn with their back edges routed right to left. Several edges between the same two visible nodes (a
 * collapsed phase gathers many) are drawn once, under the strongest kind's lowest edge ID (dependency, then
 * history, then planned); the others have no route. An edge between an expanded group and its own member
 * has none either: the frame shows that relation.
 */
export function layoutRun(graph: RunGraph, expanded: Expanded): GraphLayout {
  const groups = phaseGroups(graph)
  const open = new Set(expandedPhases(graph, expanded))
  const byId = new Map<string, GraphNode>()
  for (const node of graph.nodes) if (!byId.has(node.id)) byId.set(node.id, node)
  const nodes = [...byId.values()]

  // Top-level items: run steps, phase groups and members of phases without a group.
  const topOf = (node: GraphNode) => (isMember(node, groups) ? groups.get(node.phaseId!)!.id : node.id)
  const shown = (node: GraphNode) => !isMember(node, groups) || open.has(node.phaseId!)
  const repOf = (node: GraphNode) => (shown(node) ? node.id : groups.get(node.phaseId!)!.id)

  const inner = new Map<string, Placed>()
  for (const phase of open) {
    const group = groups.get(phase)!
    const members = nodes.filter(n => n !== group && n.phaseId === phase)
    const ids = new Set(members.map(n => n.id))
    const pairs = graph.edges.filter(e => ids.has(e.from) && ids.has(e.to))
    inner.set(group.id, layered(members.map(n => ({ id: n.id, ...GRAPH_NODE })), pairs))
  }

  const topItems: Item[] = []
  for (const node of nodes) {
    if (isMember(node, groups)) continue
    const placed = inner.get(node.id)
    if (placed) {
      const pad = GRAPH_FRAME.padding
      topItems.push({
        id: node.id,
        width: Math.max(GRAPH_PHASE.width, placed.width + 2 * pad),
        height: Math.max(GRAPH_PHASE.height, GRAPH_FRAME.header + (placed.height ? placed.height + pad : 0)),
      })
    }
    else topItems.push({ id: node.id, ...(node.kind === 'phase' ? GRAPH_PHASE : GRAPH_NODE) })
  }

  // The drawn edges: one per pair of visible ends, the strongest kind first.
  const drawn = new Map<string, { edge: GraphEdge; from: GraphNode; to: GraphNode; rank: number }>()
  const sorted = [...graph.edges].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
  for (const edge of sorted) {
    const from = byId.get(edge.from), to = byId.get(edge.to)
    if (!from || !to || from === to) continue
    const a = repOf(from), b = repOf(to)
    if (a === b) continue
    if (topOf(from) === topOf(to) && (a === topOf(from) || b === topOf(to)) && open.has(byId.get(topOf(from))!.phaseId!)) continue
    const k = pairKey(a, b)
    const rank = RANK[edge.kind] ?? 3
    const had = drawn.get(k)
    if (!had || rank < had.rank) drawn.set(k, { edge, from: byId.get(a)!, to: byId.get(b)!, rank })
  }
  const topPairs: Pair[] = []
  for (const { from, to } of drawn.values()) {
    const a = topOf(from), b = topOf(to)
    if (a !== b) topPairs.push({ from: a, to: b })
  }
  const top = layered(topItems, topPairs)

  const rects = new Map<string, GraphRect>()
  for (const node of nodes) {
    if (!shown(node)) continue
    if (!isMember(node, groups)) {
      rects.set(node.id, top.rects.get(node.id)!)
      continue
    }
    const group = groups.get(node.phaseId!)!
    const frame = top.rects.get(group.id)!
    const placed = inner.get(group.id)!
    const r = placed.rects.get(node.id)!
    const dx = frame.x + (frame.width - placed.width) / 2
    rects.set(node.id, { x: dx + r.x, y: frame.y + GRAPH_FRAME.header + r.y, width: r.width, height: r.height })
  }

  const routes = new Map<string, GraphPoint[]>()
  for (const { edge, from, to } of drawn.values()) {
    const a = topOf(from), b = topOf(to)
    let spans: Span[] = []
    let reversed = false
    if (a === b) {
      const placed = inner.get(a)!
      const frame = top.rects.get(a)!
      const path = placed.paths.get(pairKey(from.id, to.id))
      const dx = frame.x + (frame.width - placed.width) / 2, dy = frame.y + GRAPH_FRAME.header
      if (path) {
        reversed = path.reversed
        spans = path.spans.map(s => ({ x1: s.x1 + dx, x2: s.x2 + dx, y: s.y + dy }))
      }
    }
    else {
      const path = top.paths.get(pairKey(a, b))
      if (path) {
        reversed = path.reversed
        spans = path.spans
      }
    }
    routes.set(edge.id, route(rects.get(from.id)!, rects.get(to.id)!, spans, reversed))
  }

  return { bounds: boundsOf([...rects.values()], [...routes.values()].flat()), nodes: rects, edges: routes }
}

/** The rectangle around some rects and points; an empty one at 0,0 when there are none. */
export function boundsOf(rects: Iterable<GraphRect>, points: Iterable<GraphPoint> = []): GraphRect {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
  for (const r of rects) {
    x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y)
    x2 = Math.max(x2, r.x + r.width); y2 = Math.max(y2, r.y + r.height)
  }
  for (const p of points) {
    x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y)
    x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y)
  }
  if (!Number.isFinite(x1)) return { x: 0, y: 0, width: 0, height: 0 }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 }
}
