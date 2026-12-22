import type {
  GraphEdge, GraphLayout, GraphLiveState, GraphNodeState, GraphPoint, GraphRect, GraphStatus, GraphViewport, RunGraph,
} from '../types/runGraph.ts'
import { expandedPhases, phaseGroups, phasesToReveal } from './runGraphLayout.ts'
import {
  ACTIVE_STATUSES, centerOn, fitRect, followTarget, graphIndex, inView, ZOOM, zoomAt,
} from './runGraphTraversal.ts'
import { linkedNeighbours, linkStyle, scopeAncestors, scopeDescendants, scopeOf } from './runGraphLinks.ts'

/*
 * The run graph's view state as the canvas uses it: placing, panning and zooming, what to draw (culling for
 * large runs), what to highlight, following live work and the keyboard order. Plain Node
 * (tests/runGraphViewport.test.ts): only types and the pure layout and traversal helpers are imported.
 *
 * Everything here returns a new viewport or a value and never mutates its inputs. The viewport is
 * window-local and disposable: nothing here saves it, touches the run or schedules anything.
 */

/** A viewport the canvas has not placed yet: it fits the graph once, as soon as it knows its own size. */
export const UNPLACED_ZOOM = 0

/** Where the canvas starts for a run it has not shown before. */
export function initialViewport(expandedPhaseIds: readonly string[] = []): GraphViewport {
  return {
    offset: { x: 0, y: 0 }, zoom: UNPLACED_ZOOM, expandedPhaseIds: [...expandedPhaseIds],
    selectedNodeId: null, query: '', follow: false, highlight: 'none',
  }
}

export const isPlaced = (v: GraphViewport) => Number.isFinite(v.zoom) && v.zoom > 0

export interface ViewSize { readonly width: number; readonly height: number }

/** Padding around the graph when fitting and resetting, in view pixels. */
export const VIEW_PADDING = 24

/** The whole graph in view, never past 100 %. */
export function fitViewport(v: GraphViewport, layout: GraphLayout, view: ViewSize): GraphViewport {
  if (!layout.nodes.size || view.width <= 0 || view.height <= 0) return { ...v, zoom: 1, offset: { x: VIEW_PADDING, y: VIEW_PADDING } }
  const { zoom, offset } = fitRect(layout.bounds, view, VIEW_PADDING, 1)
  return { ...v, zoom, offset }
}

/** The smallest zoom the first placement uses: below it a node's words are too small to read. */
export const READABLE_ZOOM = 0.8

/**
 * The first placement of a run: the whole graph when it fits at a readable zoom, else 100 % from the run's start
 * (left), centred vertically when it fits that way, with `focus` (active work) brought into view. Used once per
 * run and window; later updates never call it.
 */
export function placeViewport(v: GraphViewport, layout: GraphLayout, view: ViewSize, focus?: GraphRect | null): GraphViewport {
  const fitted = fitViewport(v, layout, view)
  if (!layout.nodes.size || fitted.zoom >= READABLE_ZOOM) return fitted
  const b = layout.bounds
  const zoom = 1
  const y = b.height * zoom <= view.height - 2 * VIEW_PADDING
    ? view.height / 2 - (b.y + b.height / 2) * zoom
    : VIEW_PADDING - b.y * zoom
  return ensureVisible({ ...v, zoom, offset: { x: VIEW_PADDING - b.x * zoom, y } }, focus, view)
}

/** 100 %, the graph's start (top left) at the view's top left. Expansion, selection and search stay. */
export function resetViewport(v: GraphViewport, layout: GraphLayout): GraphViewport {
  const b = layout.bounds
  return { ...v, zoom: 1, offset: { x: VIEW_PADDING - b.x, y: VIEW_PADDING - b.y } }
}

export function panViewport(v: GraphViewport, dx: number, dy: number): GraphViewport {
  if (!dx && !dy) return v
  return { ...v, offset: { x: v.offset.x + dx, y: v.offset.y + dy } }
}

/** Zoom by a factor around a view point (the pointer), or the view's centre. */
export function zoomViewport(v: GraphViewport, factor: number, view: ViewSize, at?: GraphPoint): GraphViewport {
  const zoom = isPlaced(v) ? v.zoom : 1
  const next = zoomAt(v.offset, zoom, zoom * factor, at ?? { x: view.width / 2, y: view.height / 2 })
  if (next.zoom === v.zoom && next.offset.x === v.offset.x && next.offset.y === v.offset.y) return v
  return { ...v, ...next }
}

export const zoomPercent = (v: GraphViewport) => Math.round((isPlaced(v) ? v.zoom : 1) * 100)
export const canZoomIn = (v: GraphViewport) => !isPlaced(v) || v.zoom < ZOOM.max - 1e-6
export const canZoomOut = (v: GraphViewport) => !isPlaced(v) || v.zoom > ZOOM.min + 1e-6

/**
 * The viewport that shows a world rect: unchanged while it is already wholly in view (so nothing moves
 * that the person placed), else centred on it at the current zoom.
 */
export function ensureVisible(v: GraphViewport, rect: GraphRect | null | undefined, view: ViewSize, margin = VIEW_PADDING): GraphViewport {
  if (!rect || !isPlaced(v) || view.width <= 0 || view.height <= 0) return v
  if (inView(rect, v.offset, v.zoom, view, Math.min(margin, view.width / 4, view.height / 4))) return v
  // Below the manual minimum (after a fit) keep the zoom: centring alone must not zoom.
  const { offset } = v.zoom < ZOOM.min ? { offset: centerAt(rect, view, v.zoom) } : centerOn(rect, view, v.zoom)
  return { ...v, offset }
}

function centerAt(rect: GraphRect, view: ViewSize, zoom: number): GraphPoint {
  return { x: view.width / 2 - (rect.x + rect.width / 2) * zoom, y: view.height / 2 - (rect.y + rect.height / 2) * zoom }
}

// ---------------------------------------------------------------------------------------------------------
// Live state as shown

/** The ripeness mark a status shows: colour and fill, never the only signal (the status text goes beside it). */
export type GraphTone = 'running' | 'waiting' | 'error' | 'done' | 'queued' | 'idle' | 'archived'

const TONES: Record<GraphStatus, GraphTone> = {
  running: 'running', integrating: 'running', reviewing: 'running', verifying: 'running',
  waiting: 'waiting', blocked: 'waiting', paused: 'waiting', interrupted: 'waiting',
  failed: 'error', incomplete: 'error',
  finished: 'done', 'accepted-exception': 'done',
  ready: 'queued', queued: 'queued',
  // Nothing failed and nobody is asked: there is no proof. Neutral, as the overview lists it.
  planned: 'idle', unknown: 'idle', unverified: 'idle',
  skipped: 'archived', superseded: 'archived', stopped: 'archived',
}

export function statusTone(status: GraphStatus | undefined | null): GraphTone {
  return (status && TONES[status]) || 'idle'
}

export const isActiveStatus = (status: GraphStatus | undefined | null) => !!status && ACTIVE_STATUSES.includes(status)

/**
 * How an edge is drawn: a dependency (solid), history (what happened, dashed) or a planned step that has not
 * happened (dotted).
 */
export function edgeStyle(edge: GraphEdge, live: GraphLiveState | null | undefined): 'dependency' | 'history' | 'planned' {
  return linkStyle(edge, live)
}

/** An SVG path through a route's points. */
export function edgePath(points: readonly GraphPoint[]): string {
  if (points.length < 2) return ''
  return points.map((p, i) => `${i ? 'L' : 'M'}${round(p.x)} ${round(p.y)}`).join(' ')
}

const round = (n: number) => Math.round(n * 10) / 10

/**
 * Elapsed or measured time in milliseconds, or null when it is not known. Running work counts from its observed
 * start to `now`; anything else shows its measured wall time. A clock tick changes only this value.
 */
export function elapsedMs(state: GraphNodeState | undefined | null, now: number): number | null {
  const m = state?.measurements
  if (!m) return null
  if (isActiveStatus(state!.status) && m.startedAt !== null && Number.isFinite(m.startedAt) && m.endedAt === null)
    return Math.max(0, now - m.startedAt)
  // Under a second of finished work is not worth a clock: shown as unknown rather than as 0:00.
  if (m.wallMs !== null && Number.isFinite(m.wallMs) && m.wallMs >= 1000) return m.wallMs
  if (m.startedAt !== null && m.endedAt !== null && m.endedAt - m.startedAt >= 1000) return m.endedAt - m.startedAt
  return null
}

/** A compact clock: 0:42, 12:05, 1:02:09. Language-neutral, so it needs no translation. */
export function clockText(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return ''
  const s = Math.floor(ms / 1000)
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  const two = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`
}

// ---------------------------------------------------------------------------------------------------------
// What to draw

/** Above this many visible items the canvas draws compact nodes; it never draws more than `maxNodes`. */
export const RENDER_LIMITS = { compactZoom: 0.55, compactAbove: 240, maxNodes: 900, tile: 512 } as const

/**
 * The world rect the view shows, grown by a margin and snapped outward to tiles, so panning changes the drawn
 * set only when it crosses a tile and a live update never changes it at all.
 */
export function worldWindow(v: GraphViewport, view: ViewSize, tile: number = RENDER_LIMITS.tile): GraphRect {
  const zoom = isPlaced(v) ? v.zoom : 1
  const x1 = (-v.offset.x) / zoom - tile / 2, y1 = (-v.offset.y) / zoom - tile / 2
  const x2 = (view.width - v.offset.x) / zoom + tile / 2, y2 = (view.height - v.offset.y) / zoom + tile / 2
  const sx = Math.floor(x1 / tile) * tile, sy = Math.floor(y1 / tile) * tile
  return { x: sx, y: sy, width: Math.ceil(x2 / tile) * tile - sx, height: Math.ceil(y2 / tile) * tile - sy }
}

const overlaps = (a: GraphRect, b: GraphRect) =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height

function routeBox(points: readonly GraphPoint[]): GraphRect {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
  for (const p of points) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y) }
  return Number.isFinite(x1) ? { x: x1, y: y1, width: x2 - x1, height: y2 - y1 } : { x: 0, y: 0, width: 0, height: 0 }
}

export interface DrawSet {
  /** Laid-out node IDs to draw, in the graph's order (phase frames first, so members sit on top). */
  readonly nodes: readonly string[]
  readonly edges: readonly string[]
  /** Whether the node limit cut some visible nodes (the outline still lists them all). */
  readonly capped: boolean
  /** Draw titles and details, or only the mark and kind. */
  readonly compact: boolean
}

/**
 * What the canvas draws: the laid-out nodes and routes inside the window, plus `keep` (the selection and the
 * keyboard focus, so focus is never lost to culling), bounded by `RENDER_LIMITS.maxNodes`.
 */
export function drawSet(graph: RunGraph, layout: GraphLayout, window: GraphRect, zoom: number, keep: Iterable<string> = []): DrawSet {
  const index = graphIndex(graph)
  const kept = new Set([...keep].filter(id => layout.nodes.has(id)))
  const frames: string[] = []
  const nodes: string[] = []
  let capped = false
  const ordered = [...layout.nodes.keys()].sort((a, b) => (index.order.get(a) ?? 0) - (index.order.get(b) ?? 0))
  for (const id of ordered) {
    const rect = layout.nodes.get(id)!
    if (!kept.has(id) && !overlaps(rect, window)) continue
    if (frames.length + nodes.length >= RENDER_LIMITS.maxNodes && !kept.has(id)) { capped = true; continue }
    ;(index.nodes.get(id)?.kind === 'phase' ? frames : nodes).push(id)
  }
  const drawn = new Set([...frames, ...nodes])
  const edges: string[] = []
  for (const [id, points] of layout.edges) {
    if (points.length < 2) continue
    if (!overlaps(routeBox(points), window)) continue
    if (capped) {
      // Over the limit, a route is drawn only between nodes that are: no arrow points at nothing.
      const edge = edgeById(graph).get(id)
      if (!edge || !drawn.has(visibleEnd(graph, layout, edge.from)) || !drawn.has(visibleEnd(graph, layout, edge.to))) continue
    }
    edges.push(id)
  }
  const visible = frames.length + nodes.length
  return {
    nodes: [...frames, ...nodes], edges, capped,
    compact: zoom < RENDER_LIMITS.compactZoom || visible > RENDER_LIMITS.compactAbove,
  }
}

/** A route's end as drawn: the node itself, or the collapsed phase group standing in for it. */
function visibleEnd(graph: RunGraph, layout: GraphLayout, id: string) {
  if (layout.nodes.has(id)) return id
  const node = graphIndex(graph).nodes.get(id)
  const group = !node?.proposal && node?.phaseId !== null && node?.phaseId !== undefined ? groupsOf(graph).get(node.phaseId) : undefined
  return group?.id ?? id
}

const groupMaps = new WeakMap<RunGraph, ReturnType<typeof phaseGroups>>()
/** `phaseGroups`, computed once per graph object. */
function groupsOf(graph: RunGraph) {
  let map = groupMaps.get(graph)
  if (!map) { map = phaseGroups(graph); groupMaps.set(graph, map) }
  return map
}

/** `visibleNodeId` in constant time per call, for loops over every edge. */
function visibleMapper(graph: RunGraph, expanded: readonly string[]) {
  const index = graphIndex(graph)
  const groups = groupsOf(graph)
  const open = new Set(expanded)
  return (id: string): string | null => {
    const node = index.nodes.get(id)
    if (!node) return null
    const group = !node.proposal && node.phaseId !== null ? groups.get(node.phaseId) : undefined
    if (!group || group === node || open.has(node.phaseId!)) return node.id
    return group.id
  }
}

const edgeMaps = new WeakMap<RunGraph, Map<string, GraphEdge>>()
function edgeById(graph: RunGraph) {
  let map = edgeMaps.get(graph)
  if (!map) {
    map = new Map()
    for (const e of graph.edges) if (!map.has(e.id)) map.set(e.id, e)
    edgeMaps.set(graph, map)
  }
  return map
}

// ---------------------------------------------------------------------------------------------------------
// Highlighting, search, focus and follow

export interface Highlight {
  /** Visible node IDs lit up (a hidden member lights its collapsed phase). Empty: nothing is highlighted. */
  readonly nodes: ReadonlySet<string>
  /** Drawn route IDs (layout edge keys) lit up. */
  readonly edges: ReadonlySet<string>
}

const NONE: Highlight = { nodes: new Set(), edges: new Set() }

/**
 * What the highlight mode lights up, mapped onto what is visible: the selection's ancestors or descendants
 * (with the selection; a phase group's are its members', `scopeAncestors`), or the critical path when the live state has one. The critical path is always an
 * estimate; the caller labels it with its basis.
 */
export function highlightOf(graph: RunGraph, layout: GraphLayout,
  v: Pick<GraphViewport, 'expandedPhaseIds' | 'selectedNodeId' | 'highlight'>, live: GraphLiveState | null | undefined): Highlight {
  const rep = visibleMapper(graph, v.expandedPhaseIds)
  const edges = edgeById(graph)
  const lit = new Set<string>()
  const pairs = new Set<string>()
  if (v.highlight === 'ancestors' || v.highlight === 'descendants') {
    const sel = v.selectedNodeId
    if (!sel || !graphIndex(graph).order.has(sel)) return NONE
    // A phase group stands for its members: their ancestors or descendants are the phase's.
    const found = v.highlight === 'ancestors' ? scopeAncestors(graph, sel) : scopeDescendants(graph, sel)
    const all = new Set([...found, ...scopeOf(graph, sel)])
    for (const id of all) { const r = rep(id); if (r) lit.add(r) }
    for (const e of graph.edges) {
      if (!all.has(e.from) || !all.has(e.to)) continue
      const a = rep(e.from), b = rep(e.to)
      if (a && b && a !== b) pairs.add(JSON.stringify([a, b]))
    }
  } else if (v.highlight === 'critical-path') {
    const path = live?.criticalPath?.nodeIds ?? []
    if (path.length < 2) return NONE
    const reps = path.map(rep)
    for (const r of reps) if (r) lit.add(r)
    for (let i = 1; i < reps.length; i++) {
      const a = reps[i - 1], b = reps[i]
      if (a && b && a !== b) pairs.add(JSON.stringify([a, b]))
    }
  } else return NONE
  const litEdges = new Set<string>()
  for (const id of layout.edges.keys()) {
    const e = edges.get(id)
    if (!e) continue
    const a = rep(e.from), b = rep(e.to)
    if (a && b && pairs.has(JSON.stringify([a, b]))) litEdges.add(id)
  }
  return { nodes: lit, edges: litEdges }
}

/** The next search hit (or focus target) after `current`, wrapping, in the list's order; backwards with `step = -1`. */
export function cycle(list: readonly string[], current: string | null, step: 1 | -1 = 1): string | null {
  if (!list.length) return null
  const at = current === null ? -1 : list.indexOf(current)
  if (at < 0) return step > 0 ? list[0]! : list[list.length - 1]!
  return list[(at + step + list.length) % list.length]!
}

/**
 * The viewport that reveals a node: its phase expanded (when it is a hidden member) and the node selected. The
 * canvas centres it once the new layout is known (`ensureVisible`), so a node already in view does not move.
 */
export function revealNode(graph: RunGraph, v: GraphViewport, id: string): GraphViewport {
  if (!graphIndex(graph).order.has(id)) return v
  const open = phasesToReveal(graph, v.expandedPhaseIds, [id])
  if (!open.length && v.selectedNodeId === id) return v
  return { ...v, selectedNodeId: id, expandedPhaseIds: open.length ? [...v.expandedPhaseIds, ...open] : v.expandedPhaseIds }
}

/** Expand or collapse one phase. Collapsing keeps the selection: it then shows on the phase's group. */
export function togglePhase(graph: RunGraph, v: GraphViewport, phaseId: string, open?: boolean): GraphViewport {
  if (!groupsOf(graph).has(phaseId)) return v
  const isOpen = v.expandedPhaseIds.includes(phaseId)
  const want = open ?? !isOpen
  if (want === isOpen) return v
  return { ...v, expandedPhaseIds: want ? [...v.expandedPhaseIds, phaseId] : v.expandedPhaseIds.filter(id => id !== phaseId) }
}

export function setAllPhases(graph: RunGraph, v: GraphViewport, open: boolean): GraphViewport {
  const next = open ? [...groupsOf(graph).keys()] : []
  const same = expandedPhases(graph, v.expandedPhaseIds).join('\n') === [...next].sort().join('\n')
  return same ? v : { ...v, expandedPhaseIds: next }
}

/**
 * Follow mode's step after a live update: the node to keep in view (the one followed while it stays active, else
 * the first active one), shown on its collapsed phase when hidden, and the viewport, which moves only when that
 * node is not already in view. With nothing active the view stays put. Never selects or expands anything.
 */
export function followStep(graph: RunGraph, live: GraphLiveState, layout: GraphLayout, v: GraphViewport, view: ViewSize, current: string | null) {
  if (!v.follow) return { target: current, viewport: v }
  const target = followTarget(graph, live, current)
  if (!target) return { target: null, viewport: v }
  const shown = visibleMapper(graph, v.expandedPhaseIds)(target)
  return { target, viewport: ensureVisible(v, shown ? layout.nodes.get(shown) : null, view) }
}

/**
 * The keyboard and outline order of what is visible: the graph's own order (goal, planning, phases in
 * order, outcome), which the projection keeps stable. Members follow their phase's group.
 */
export function readingOrder(graph: RunGraph, layout: GraphLayout): string[] {
  const index = graphIndex(graph)
  return [...layout.nodes.keys()].sort((a, b) => (index.order.get(a) ?? 0) - (index.order.get(b) ?? 0))
}

/** Where a node shows under this expansion: itself or its collapsed phase group. Null for an unknown ID. */
export function shownAs(graph: RunGraph, expanded: readonly string[], id: string) {
  return visibleMapper(graph, expanded)(id)
}

/**
 * Inputs and dependents of a node (graph IDs, one per node), for labels and the outline. A phase group's are its
 * members' links to and from outside the phase (`nodeLinks` in `runGraphLinks.ts`), never its internal ones.
 */
export function neighbours(graph: RunGraph, id: string) {
  return linkedNeighbours(graph, id)
}
