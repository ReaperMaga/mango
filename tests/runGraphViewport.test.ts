/**
 * The Graph view's viewport (`app/utils/runGraphViewport.ts`): placing, panning and zooming, culling for large
 * runs, highlighting mapped onto collapsed phases, search and focus cycling, follow mode that never recentres
 * work already in view, and read-only behaviour (inputs are never mutated).
 *
 *   node --test tests/runGraphViewport.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { graphEdge, graphNodeId } from '../app/types/runGraph.ts'
import type { GraphEdge, GraphLiveState, GraphNode, GraphNodeKind, GraphNodeState, GraphStatus, GraphViewport, RunGraph } from '../app/types/runGraph.ts'
import { createLayoutCache, layoutRun } from '../app/utils/runGraphLayout.ts'
import { inView, ZOOM } from '../app/utils/runGraphTraversal.ts'
import {
  canZoomIn, canZoomOut, clockText, cycle, drawSet, edgePath, edgeStyle, elapsedMs, ensureVisible, fitViewport, followStep,
  highlightOf, initialViewport, isPlaced, placeViewport, READABLE_ZOOM, panViewport, readingOrder, RENDER_LIMITS, resetViewport, revealNode, setAllPhases,
  shownAs, statusTone, togglePhase, worldWindow, zoomPercent, zoomViewport,
} from '../app/utils/runGraphViewport.ts'

const node = (kind: GraphNodeKind, phaseId: string | null, entity: string | null, title: string | null = null): GraphNode =>
  ({ id: graphNodeId(kind, phaseId, entity, null), kind, phaseId, attempt: null, title })

const state = (status: GraphStatus, extra: Partial<GraphNodeState> = {}): GraphNodeState =>
  ({ status, reason: null, personaId: null, model: null, measurements: null, ...extra })

function liveOf(graph: RunGraph, states: Record<string, GraphNodeState>, extra: Partial<GraphLiveState> = {}): GraphLiveState {
  return {
    runId: graph.runId, freshness: 'local', observedAt: null, history: 'complete', measurements: null, criticalPath: null,
    attemptNodes: new Map(), plannedEdges: new Set(),
    nodes: new Map(Object.entries(states)), ...extra,
  } as GraphLiveState
}

/** goal -> plan -> phase A (t1 -> t2, t1 -> t3) -> phase B (t4) -> outcome. */
function sample(): RunGraph {
  const goal = node('goal', null, 'goal', 'Ship it')
  const plan = node('plan', null, 'plan', 'Plan')
  const a = node('phase', 'A', 'A', 'Build')
  const t1 = node('task', 'A', 't1', 'Parser')
  const t2 = node('task', 'A', 't2', 'Renderer')
  const t3 = node('task', 'A', 't3', 'Docs')
  const b = node('phase', 'B', 'B', 'Review')
  const t4 = node('review', 'B', 'r1', 'Security review')
  const out = node('outcome', null, 'outcome', null)
  const edges: GraphEdge[] = [
    graphEdge('history', goal.id, plan.id),
    graphEdge('dependency', plan.id, a.id),
    graphEdge('dependency', t1.id, t2.id),
    graphEdge('dependency', t1.id, t3.id),
    graphEdge('dependency', a.id, b.id),
    graphEdge('dependency', t2.id, t4.id),
    graphEdge('dependency', b.id, out.id),
  ]
  return { runId: 'run-1', nodes: [goal, plan, a, t1, t2, t3, b, t4, out], edges }
}

const ids = (g: RunGraph) => Object.fromEntries(g.nodes.map(n => [n.title ?? n.kind, n.id]))
const VIEW = { width: 960, height: 600 }

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const v of Object.values(value as object)) deepFreeze(v)
  }
  return value
}

test('a new viewport is unplaced until fitted once; fit shows the whole graph at most at 100 %', () => {
  const g = sample()
  const v = initialViewport()
  assert.equal(isPlaced(v), false)
  const layout = layoutRun(g, [])
  const fitted = fitViewport(v, layout, VIEW)
  assert.equal(isPlaced(fitted), true)
  assert.ok(fitted.zoom <= 1)
  assert.ok(inView(layout.bounds, fitted.offset, fitted.zoom, VIEW, 0))
  const reset = resetViewport({ ...fitted, zoom: 0.5 }, layout)
  assert.equal(reset.zoom, 1)
  assert.equal(zoomPercent(reset), 100)
  // An empty layout still places the view.
  assert.equal(isPlaced(fitViewport(v, layoutRun({ runId: 'x', nodes: [], edges: [] }, []), VIEW)), true)
})

test('the first placement stays readable: a small run fits, a long one starts at 100 % from its start, near active work', () => {
  const g = sample()
  const layout = layoutRun(g, [])
  const big = { width: 4000, height: 1200 }
  assert.deepEqual(placeViewport(initialViewport(), layout, big), fitViewport(initialViewport(), layout, big))
  const narrow = { width: 500, height: 400 }
  const placed = placeViewport(initialViewport(), layout, narrow)
  assert.equal(placed.zoom, 1)
  assert.ok(fitViewport(initialViewport(), layout, narrow).zoom < READABLE_ZOOM)
  assert.ok(inView(layout.nodes.get(ids(g)['Ship it']!)!, placed.offset, placed.zoom, narrow, 0), 'the run starts in view')
  const outcome = layout.nodes.get(ids(g).outcome!)!
  const near = placeViewport(initialViewport(), layout, narrow, outcome)
  assert.ok(inView(outcome, near.offset, near.zoom, narrow, 0), 'active work is brought into view')
})

test('pan and zoom are pure, keep the point under the pointer and respect the zoom range', () => {
  const v: GraphViewport = deepFreeze({ ...initialViewport(), zoom: 1, offset: { x: 10, y: 20 } })
  assert.equal(panViewport(v, 0, 0), v)
  assert.deepEqual(panViewport(v, 5, -5).offset, { x: 15, y: 15 })
  const at = { x: 300, y: 200 }
  const z = zoomViewport(v, 1.5, VIEW, at)
  const worldBefore = { x: (at.x - v.offset.x) / v.zoom, y: (at.y - v.offset.y) / v.zoom }
  const worldAfter = { x: (at.x - z.offset.x) / z.zoom, y: (at.y - z.offset.y) / z.zoom }
  assert.ok(Math.abs(worldBefore.x - worldAfter.x) < 1e-9 && Math.abs(worldBefore.y - worldAfter.y) < 1e-9)
  let big = v
  for (let i = 0; i < 40; i++) big = zoomViewport(big, 1.5, VIEW)
  assert.equal(big.zoom, ZOOM.max)
  assert.equal(canZoomIn(big), false)
  let small = v
  for (let i = 0; i < 40; i++) small = zoomViewport(small, 1 / 1.5, VIEW)
  assert.equal(small.zoom, ZOOM.min)
  assert.equal(canZoomOut(small), false)
  // After a fit below the manual minimum, zooming out stays put.
  const tiny = { ...v, zoom: 0.05 }
  assert.equal(zoomViewport(tiny, 0.5, VIEW).zoom, 0.05)
})

test('ensureVisible keeps a node already in view still and centres one out of view at the same zoom', () => {
  const g = sample()
  const layout = layoutRun(g, ['A'])
  const v = fitViewport(initialViewport(['A']), layout, VIEW)
  const rect = layout.nodes.get(ids(g).Parser!)!
  assert.equal(ensureVisible(v, rect, VIEW), v, 'in view: unchanged object, no recentring')
  const away = panViewport(v, -5000, -5000)
  const back = ensureVisible(away, rect, VIEW)
  assert.equal(back.zoom, away.zoom)
  assert.ok(inView(rect, back.offset, back.zoom, VIEW, 0))
})

test('tones cover every status and never colour a planned or unknown step as running or done', () => {
  const all: GraphStatus[] = ['unknown', 'planned', 'queued', 'ready', 'running', 'waiting', 'blocked', 'integrating', 'reviewing',
    'verifying', 'failed', 'skipped', 'paused', 'interrupted', 'stopped', 'incomplete', 'superseded', 'finished', 'unverified',
    'accepted-exception']
  for (const s of all) assert.ok(statusTone(s), s)
  assert.equal(statusTone('planned'), 'idle')
  assert.equal(statusTone('unknown'), 'idle')
  assert.equal(statusTone('ready'), 'queued')
  assert.equal(statusTone('unverified'), 'waiting')
  assert.equal(statusTone('incomplete'), 'error')
  assert.equal(statusTone('reviewing'), 'running')
  assert.equal(statusTone(undefined), 'idle')
})

test('edges are drawn by kind, planned ones from the live state', () => {
  const g = sample()
  const dep = g.edges[1]!
  const his = g.edges[0]!
  assert.equal(edgeStyle(dep, null), 'dependency')
  assert.equal(edgeStyle(his, null), 'history')
  assert.equal(edgeStyle(dep, liveOf(g, {}, { plannedEdges: new Set([dep.id]) } as Partial<GraphLiveState>)), 'planned')
  assert.equal(edgePath([{ x: 0, y: 0 }, { x: 10.04, y: 5 }]), 'M0 0 L10 5')
  assert.equal(edgePath([{ x: 0, y: 0 }]), '')
})

test('elapsed time counts from an observed start only for active work, else shows measured time', () => {
  const m = { startedAt: 1000, endedAt: null, wallMs: null, activeMs: null, agentMs: null, turns: null, tokens: null, costUsd: null, conflicts: null, duplicateChecksAvoided: null }
  assert.equal(elapsedMs(state('running', { measurements: m }), 61_000), 60_000)
  // A queued step with a start is not counted as running.
  assert.equal(elapsedMs(state('queued', { measurements: m }), 61_000), null)
  assert.equal(elapsedMs(state('finished', { measurements: { ...m, endedAt: 5000 } }), 99_999), 4000)
  assert.equal(elapsedMs(state('finished', { measurements: { ...m, wallMs: 7000 } }), 0), 7000)
  assert.equal(elapsedMs(state('finished', { measurements: { ...m, wallMs: 0 } }), 0), null, 'no 0:00 clock')
  assert.equal(elapsedMs(undefined, 0), null)
  assert.equal(clockText(65_000), '1:05')
  assert.equal(clockText(3_725_000), '1:02:05')
  assert.equal(clockText(null), '')
})

test('collapsed phases stand in for their members: reveal expands, toggle and expand-all are idempotent', () => {
  const g = sample()
  const n = ids(g)
  const v = initialViewport()
  assert.equal(shownAs(g, [], n.Parser!), n.Build)
  assert.equal(shownAs(g, ['A'], n.Parser!), n.Parser)
  assert.equal(shownAs(g, [], 'missing'), null)
  const revealed = revealNode(g, v, n.Parser!)
  assert.deepEqual(revealed.expandedPhaseIds, ['A'])
  assert.equal(revealed.selectedNodeId, n.Parser)
  assert.equal(revealNode(g, revealed, n.Parser!), revealed)
  assert.equal(revealNode(g, v, 'missing'), v)
  const open = togglePhase(g, v, 'A')
  assert.deepEqual(open.expandedPhaseIds, ['A'])
  assert.equal(togglePhase(g, open, 'A', true), open)
  assert.deepEqual(togglePhase(g, open, 'A').expandedPhaseIds, [])
  assert.equal(togglePhase(g, v, 'nope'), v)
  const all = setAllPhases(g, v, true)
  assert.deepEqual([...all.expandedPhaseIds].sort(), ['A', 'B'])
  assert.equal(setAllPhases(g, all, true), all)
  assert.deepEqual(setAllPhases(g, all, false).expandedPhaseIds, [])
})

test('ancestor and descendant highlighting maps hidden members onto their collapsed phase', () => {
  const g = sample()
  const n = ids(g)
  const collapsedLayout = layoutRun(g, [])
  const v = { ...initialViewport(), selectedNodeId: n['Security review']!, highlight: 'ancestors' as const }
  const h = highlightOf(g, collapsedLayout, v, null)
  // Its ancestors are Parser and Renderer (inside A, collapsed: lit as A); the review itself shows as B.
  assert.ok(h.nodes.has(n.Build!))
  assert.ok(h.nodes.has(n.Review!))
  assert.ok(!h.nodes.has(n.Plan!), 'no edge leads from the plan to the review itself')
  assert.ok(!h.nodes.has(n.outcome!))
  assert.ok(h.edges.size > 0)
  for (const id of h.edges) assert.ok(collapsedLayout.edges.has(id))

  const expandedLayout = layoutRun(g, ['A', 'B'])
  const d = highlightOf(g, expandedLayout, { ...v, expandedPhaseIds: ['A', 'B'], selectedNodeId: n.Parser!, highlight: 'descendants' }, null)
  assert.ok(d.nodes.has(n.Renderer!) && d.nodes.has(n.Docs!) && d.nodes.has(n['Security review']!))
  assert.ok(!d.nodes.has(n.Plan!))
  // Nothing selected or no highlight: nothing lit.
  assert.equal(highlightOf(g, collapsedLayout, { ...v, selectedNodeId: null }, null).nodes.size, 0)
  assert.equal(highlightOf(g, collapsedLayout, { ...v, highlight: 'none' }, null).nodes.size, 0)
})

test('the critical path lights only when the live state has one', () => {
  const g = sample()
  const n = ids(g)
  const layout = layoutRun(g, ['A'])
  const v = { ...initialViewport(['A']), highlight: 'critical-path' as const }
  assert.equal(highlightOf(g, layout, v, liveOf(g, {})).nodes.size, 0)
  const live = liveOf(g, {}, { criticalPath: { kind: 'estimate', basis: 'dependencies', nodeIds: [n.Parser!, n.Renderer!], durationMs: null } })
  const h = highlightOf(g, layout, v, live)
  assert.deepEqual([...h.nodes].sort(), [n.Parser!, n.Renderer!].sort())
  assert.equal(h.edges.size, 1)
})

test('search and focus cycle in order and wrap', () => {
  assert.equal(cycle([], null), null)
  assert.equal(cycle(['a', 'b', 'c'], null), 'a')
  assert.equal(cycle(['a', 'b', 'c'], null, -1), 'c')
  assert.equal(cycle(['a', 'b', 'c'], 'c'), 'a')
  assert.equal(cycle(['a', 'b', 'c'], 'a', -1), 'c')
  assert.equal(cycle(['a', 'b'], 'zzz'), 'a')
})

test('follow moves the view only when its target leaves view, and never selects or expands', () => {
  const g = sample()
  const n = ids(g)
  const layout = layoutRun(g, ['A'])
  const v = { ...fitViewport(initialViewport(['A']), layout, VIEW), follow: true }
  const live = liveOf(g, { [n.Parser!]: state('running') })
  const first = followStep(g, live, layout, v, VIEW, null)
  assert.equal(first.target, n.Parser)
  assert.equal(first.viewport, v, 'already in view: the same viewport')
  const away = panViewport(v, -4000, 0)
  const moved = followStep(g, live, layout, away, VIEW, first.target)
  assert.notEqual(moved.viewport, away)
  assert.equal(moved.viewport.selectedNodeId, away.selectedNodeId)
  assert.deepEqual(moved.viewport.expandedPhaseIds, away.expandedPhaseIds)
  // Off: nothing moves. Nothing active: nothing moves.
  assert.equal(followStep(g, live, layout, { ...away, follow: false }, VIEW, null).viewport.offset, away.offset)
  assert.equal(followStep(g, liveOf(g, {}), layout, away, VIEW, null).viewport, away)
  // A hidden member is followed on its collapsed phase.
  const collapsed = layoutRun(g, [])
  const hidden = followStep(g, live, collapsed, { ...panViewport(v, -4000, 0), expandedPhaseIds: [] }, VIEW, null)
  assert.ok(inView(collapsed.nodes.get(n.Build!)!, hidden.viewport.offset, hidden.viewport.zoom, VIEW, 0))
})

test('reading order follows the graph order over what is visible', () => {
  const g = sample()
  const n = ids(g)
  assert.deepEqual(readingOrder(g, layoutRun(g, [])), [n['Ship it'], n.Plan, n.Build, n.Review, n.outcome])
  assert.deepEqual(readingOrder(g, layoutRun(g, ['A'])).slice(2, 6), [n.Build, n.Parser, n.Renderer, n.Docs])
})

function wide(count: number): RunGraph {
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []
  for (let p = 0; p < count / 10; p++) {
    const phase = `P${p}`
    nodes.push(node('phase', phase, phase, `Phase ${p}`))
    for (let i = 0; i < 9; i++) {
      const task = node('task', phase, `${p}-${i}`, `Task ${p}.${i}`)
      nodes.push(task)
      if (i) edges.push(graphEdge('dependency', nodes[nodes.length - 2]!.id, task.id))
    }
    if (p) edges.push(graphEdge('dependency', nodes[(p - 1) * 10]!.id, nodes[p * 10]!.id))
  }
  return { runId: 'wide', nodes, edges }
}

test('large runs: drawing is culled to the window, bounded, and keeps the selection and focus', () => {
  const g = wide(600)
  const all = g.nodes.filter(x => x.kind === 'phase').map(x => x.phaseId!)
  const t0 = performance.now()
  const layout = createLayoutCache().layout(g, all)
  const laidOut = performance.now() - t0
  const v = { ...initialViewport(all), zoom: 1, offset: { x: 0, y: 0 } }
  const win = worldWindow(v, VIEW)
  const far = [...layout.nodes.keys()].at(-1)!
  const t1 = performance.now()
  const set = drawSet(g, layout, win, v.zoom, [far])
  const culled = performance.now() - t1
  assert.ok(set.nodes.length < layout.nodes.size, 'culled')
  assert.ok(set.nodes.includes(far), 'kept selection is drawn even off screen')
  assert.ok(set.nodes.length <= RENDER_LIMITS.maxNodes)
  // Frames come first so members sit on top of them.
  const firstMember = set.nodes.findIndex(id => !id.startsWith('["phase"'))
  assert.ok(set.nodes.slice(firstMember).every(id => !id.startsWith('["phase"')))
  // Zoomed far out everything is visible but compact and capped.
  const out = fitViewport(v, layout, VIEW)
  const whole = drawSet(g, layout, worldWindow(out, VIEW), out.zoom)
  assert.equal(whole.compact, true)
  assert.ok(whole.nodes.length <= RENDER_LIMITS.maxNodes)
  assert.ok(laidOut < 5000 && culled < 50, `layout ${laidOut.toFixed(1)} ms, cull ${culled.toFixed(1)} ms`)
})

test('the window snaps to tiles, so small pans and live updates do not change what is drawn', () => {
  const v = { ...initialViewport(), zoom: 1, offset: { x: 0, y: 0 } }
  const a = worldWindow(v, VIEW)
  const b = worldWindow(panViewport(v, -20, -10), VIEW)
  assert.deepEqual(a, b)
  const far = worldWindow(panViewport(v, -2000, 0), VIEW)
  assert.notDeepEqual(a, far)
})

test('read-only: no helper mutates the graph, layout, live state or viewport', () => {
  const g = deepFreeze(sample())
  const n = ids(g)
  const layout = layoutRun(g, ['A'])
  const live = liveOf(g, { [n.Parser!]: state('running') })
  const v = deepFreeze({ ...fitViewport(initialViewport(['A']), layout, VIEW), selectedNodeId: n.Parser!, follow: true, highlight: 'descendants' as const })
  const before = JSON.stringify([g, v])
  const keys = [...layout.nodes.keys()].join()
  fitViewport(v, layout, VIEW); resetViewport(v, layout); panViewport(v, 3, 4); zoomViewport(v, 2, VIEW)
  ensureVisible(v, layout.nodes.get(n.Docs!), VIEW); revealNode(g, v, n.Docs!); togglePhase(g, v, 'B'); setAllPhases(g, v, true)
  highlightOf(g, layout, v, live); followStep(g, live, layout, v, VIEW, null); drawSet(g, layout, worldWindow(v, VIEW), v.zoom)
  readingOrder(g, layout)
  assert.equal(JSON.stringify([g, v]), before)
  assert.equal([...layout.nodes.keys()].join(), keys)
  assert.equal(live.nodes.get(n.Parser!)!.status, 'running')
})

test('a revision 2 proposal is its own search target while its phase stays collapsed', () => {
  const assign = { ...node('assign', 'A', '2', 'Assign tasks'), proposal: true as const }
  const graph = { ...sample(), nodes: [assign, ...sample().nodes] }
  const viewport = revealNode(graph, initialViewport(), assign.id)
  assert.deepEqual(viewport.expandedPhaseIds, [])
  assert.equal(shownAs(graph, [], viewport.selectedNodeId!), assign.id)
  assert.ok(readingOrder(graph, layoutRun(graph, [])).includes(assign.id))
})
