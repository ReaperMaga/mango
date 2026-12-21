import type {
  GraphLayout, GraphNode, GraphReason, GraphRect, GraphStatus, GraphViewport, RunGraph,
} from '../types/runGraph.ts'
import { entityOf } from './runGraph.ts'
import { GRAPH_FRAME, GRAPH_NODE, GRAPH_PHASE } from './runGraphLayout.ts'
import { graphIndex, inView, neighborIn } from './runGraphTraversal.ts'
import { fitViewport, READABLE_ZOOM, VIEW_PADDING, type DrawSet, type ViewSize } from './runGraphViewport.ts'

/*
 * What the Graph view's canvas decides without drawing: attempt labels, how a reason reads for a status, keeping
 * the drawn set stable across pans, the keyboard path into and out of an expanded phase's header, handing keyboard
 * focus over when Follow moves the view, and Fit for runs too large to read at once. Plain Node
 * (tests/runGraphCanvas.test.ts): pure, never mutates its inputs, and nothing here reaches the run.
 */

// ---------------------------------------------------------------------------------------------------------
// Attempts

/**
 * How a node's attempt reads. `attempt` is the try number to show (null: none), `retry` marks the logical step that
 * follows earlier tries (the pending or current retry), `round` the review round (1-based) when there is one.
 */
export interface AttemptLabel {
  readonly round: number | null
  readonly attempt: number | null
  readonly retry: boolean
}

const NO_ATTEMPT: AttemptLabel = { round: null, attempt: null, retry: false }
const attemptMaps = new WeakMap<RunGraph, ReadonlyMap<string, AttemptLabel>>()

/**
 * Attempt labels for a graph, computed once per graph object. A step tried more than once shows each saved try as
 * its own attempt (Attempt 1 included) and the logical step after them as the retry with the next number, so an
 * interrupted try and its pending retry never read the same. A step tried once keeps the earlier rule: only a try
 * number above 1 shows (a first completion check is not called a retry).
 */
export function attemptLabels(graph: RunGraph): ReadonlyMap<string, AttemptLabel> {
  const had = attemptMaps.get(graph)
  if (had) return had
  const groups = new Map<string, GraphNode[]>()
  for (const node of graphIndex(graph).nodes.values()) {
    if (node.kind === 'phase') continue
    const key = JSON.stringify([node.kind, node.phaseId, entityOf(node.id), node.attempt?.round ?? null])
    const list = groups.get(key)
    if (list) list.push(node)
    else groups.set(key, [node])
  }
  const map = new Map<string, AttemptLabel>()
  for (const list of groups.values()) {
    const tries = list.filter(n => n.attempt?.tryNumber !== null && n.attempt?.tryNumber !== undefined)
    const logical = list.filter(n => !tries.includes(n))
    const several = list.length > 1 && tries.length > 0
    const last = Math.max(0, ...tries.map(n => n.attempt!.tryNumber!))
    for (const node of list) {
      const round = node.attempt?.round !== null && node.attempt?.round !== undefined && node.attempt.round >= 0 ? node.attempt.round + 1 : null
      const t = node.attempt?.tryNumber ?? null
      let label: AttemptLabel
      if (t !== null) label = { round, attempt: several || t > 1 ? t : null, retry: false }
      else if (several && logical.length === 1) label = { round, attempt: last + 1, retry: true }
      else label = { round, attempt: null, retry: false }
      map.set(node.id, label.round === null && label.attempt === null ? NO_ATTEMPT : label)
    }
  }
  attemptMaps.set(graph, map)
  return map
}

// ---------------------------------------------------------------------------------------------------------
// Reasons

/** Statuses where a reason is something still to happen; otherwise it explains a result. Same as the inspector. */
export const PENDING_STATUSES: readonly GraphStatus[] = ['planned', 'queued', 'ready', 'waiting', 'blocked', 'paused']

/**
 * The `graphUI` key a reason reads as for a status, with the node it names (null: none) and its label. A pending
 * step waits for its prerequisite; a closed phase or finished step names the child that decided it ("because of"),
 * never an ongoing wait. Mirrors the inspector so the canvas, the outline and the inspector say the same.
 */
export function reasonWords(reason: GraphReason | null | undefined, status: GraphStatus | undefined, has: (id: string) => boolean):
  { key: string; nodeId: string | null; label: string } | null {
  if (!reason) return null
  const pending = !!status && PENDING_STATUSES.includes(status)
  switch (reason.code) {
    case 'prerequisite': {
      const at = reason.nodeId && has(reason.nodeId) ? reason.nodeId : null
      return { key: at ? (pending ? 'waitFor' : 'because') : 'reason.prerequisite', nodeId: at, label: '' }
    }
    case 'decision':
    case 'approval':
    case 'integration': {
      const at = !pending && reason.nodeId && has(reason.nodeId) ? reason.nodeId : null
      return { key: at ? 'because' : `reason.${reason.code}`, nodeId: at, label: '' }
    }
    case 'file':
    case 'resource': {
      const label = reason.label ?? ''
      const at = reason.heldByNodeId && has(reason.heldByNodeId) ? reason.heldByNodeId : null
      return { key: !label ? `reason.${reason.code}` : at ? `${reason.code}By` : `inspect.r_${reason.code}`, nodeId: at, label }
    }
    default:
      return { key: `reason.${reason.code}`, nodeId: null, label: '' }
  }
}

// ---------------------------------------------------------------------------------------------------------
// Keeping the drawn set stable

const sameRect = (a: GraphRect, b: GraphRect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

/** The previous window while the tile-snapped one is equal, so a pan inside a tile changes nothing downstream. */
export function stableWindow(prev: GraphRect | undefined, next: GraphRect): GraphRect {
  return prev && sameRect(prev, next) ? prev : next
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** The previous draw set while it draws the same nodes and routes the same way: routes and nodes are not rebuilt. */
export function stableDraw(prev: DrawSet | undefined, next: DrawSet): DrawSet {
  return prev && prev.capped === next.capped && prev.compact === next.compact && sameList(prev.nodes, next.nodes) && sameList(prev.edges, next.edges)
    ? prev : next
}

// ---------------------------------------------------------------------------------------------------------
// Keyboard: phase headers

/** The expanded phase frame a node is a member of (its phase node ID), or null. */
export function frameOf(graph: RunGraph, layout: GraphLayout, expanded: readonly string[], id: string): string | null {
  const node = graphIndex(graph).nodes.get(id)
  if (!node || node.kind === 'phase' || node.phaseId === null || !expanded.includes(node.phaseId)) return null
  for (const n of graphIndex(graph).nodes.values()) {
    if (n.kind === 'phase' && n.phaseId === node.phaseId) return layout.nodes.has(n.id) ? n.id : null
  }
  return null
}

/** Whether a laid-out phase node is drawn as an expanded frame (with a header) rather than a collapsed group. */
export function isFrame(graph: RunGraph, layout: GraphLayout, expanded: readonly string[], id: string) {
  const node = graphIndex(graph).nodes.get(id)
  return !!node && node.kind === 'phase' && node.phaseId !== null && expanded.includes(node.phaseId) && layout.nodes.has(id)
}

/** Where a node takes keyboard focus: an expanded phase's header at the frame's top left, else its own rect. */
export function keyboardRect(graph: RunGraph, layout: GraphLayout, expanded: readonly string[], id: string): GraphRect | undefined {
  const box = layout.nodes.get(id)
  if (!box) return undefined
  return isFrame(graph, layout, expanded, id)
    ? { x: box.x, y: box.y, width: Math.min(box.width, Math.max(GRAPH_NODE.width, GRAPH_PHASE.width)), height: GRAPH_FRAME.header }
    : box
}

/**
 * Arrow-key navigation that reaches phase headers. From a member, Up leaves the frame only through its header: when
 * the nearest step above is outside the frame (or there is none), the header is next. From a header, Down enters
 * the frame (at `remembered`, the member last focused there, when it is still laid out), Up, Left and Right go to
 * steps outside it. Everything else is the nearest node in that direction.
 */
export function keyboardNeighbor(graph: RunGraph, layout: GraphLayout, expanded: readonly string[], id: string,
  direction: 'left' | 'right' | 'up' | 'down', remembered?: string | null): string | null {
  if (isFrame(graph, layout, expanded, id)) {
    const phaseId = graphIndex(graph).nodes.get(id)!.phaseId
    const member = (other: string) => graphIndex(graph).nodes.get(other)?.phaseId === phaseId
    if (direction === 'down') {
      if (remembered && remembered !== id && layout.nodes.has(remembered) && member(remembered)) return remembered
      return neighborIn(layout, id, direction, { from: keyboardRect(graph, layout, expanded, id), skip: other => !member(other) })
    }
    return neighborIn(layout, id, direction, { from: keyboardRect(graph, layout, expanded, id), skip: member })
  }
  const next = neighborIn(layout, id, direction)
  const frame = frameOf(graph, layout, expanded, id)
  if (frame && direction === 'up' && (next === null || frameOf(graph, layout, expanded, next) !== frame)) return frame
  return next
}

// ---------------------------------------------------------------------------------------------------------
// Follow and keyboard focus

/**
 * The node keyboard focus moves to after Follow moved the view, or null to leave it. Focus on a node that is still
 * in view stays; focus left outside the new view moves to the followed node, so Enter never opens a step nobody sees.
 */
export function followFocus(focused: GraphRect | null | undefined, before: GraphViewport, after: GraphViewport, view: ViewSize, followed: string | null) {
  if (!followed || !focused || after === before) return null
  return inView(focused, after.offset, after.zoom, view) ? null : followed
}

// ---------------------------------------------------------------------------------------------------------
// Fit

/** Match the minimum used for the initial camera placement. */
export const REGION_ZOOM = READABLE_ZOOM

/**
 * Fit. A run that fits at a readable zoom fits whole, as before. A larger one centres the anchor (the selection,
 * the keyboard focus or active work, else the run's start). The region notice offers a whole-run overview.
 */
export function fitOrRegion(v: GraphViewport, layout: GraphLayout, view: ViewSize, anchor: GraphRect | null | undefined, whole = false):
  { viewport: GraphViewport; region: boolean } {
  const full = fitViewport(v, layout, view)
  if (whole || full.zoom >= REGION_ZOOM || !layout.nodes.size) return { viewport: full, region: false }
  const b = layout.bounds
  const at = anchor ?? { x: b.x, y: b.y, width: GRAPH_NODE.width, height: GRAPH_NODE.height }
  const zoom = REGION_ZOOM
  // Centre the anchor, but never leave empty space before the run's start or after its end.
  const x = Math.max(view.width - VIEW_PADDING - (b.x + b.width) * zoom,
    Math.min(VIEW_PADDING - b.x * zoom, view.width / 2 - (at.x + at.width / 2) * zoom))
  const y = b.height * zoom <= view.height - 2 * VIEW_PADDING
    ? view.height / 2 - (b.y + b.height / 2) * zoom
    : Math.min(VIEW_PADDING - b.y * zoom, view.height / 2 - (at.y + at.height / 2) * zoom)
  const region = { ...v, zoom, offset: { x, y } }
  return { viewport: region, region: true }
}
