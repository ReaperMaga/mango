/**
 * The run graph's layout and traversal (`app/utils/runGraphLayout.ts`, `app/utils/runGraphTraversal.ts`): pure,
 * deterministic, structural only, safe on malformed input, and fast on narrow, wide and 500-node runs with
 * repeated live updates.
 *
 *   node --test tests/runGraphLayout.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { graphEdge, graphNodeId } from '../app/types/runGraph.ts'
import type { GraphEdge, GraphLayout, GraphLiveState, GraphNode, GraphNodeKind, GraphNodeState, GraphRect, GraphStatus, RunGraph } from '../app/types/runGraph.ts'
import {
  createLayoutCache, expandedPhases, GRAPH_FRAME, layoutKey, layoutRun, phasesToReveal, visibleNodeId,
} from '../app/utils/runGraphLayout.ts'
import {
  ancestors, centerOn, criticalPath, descendants, fitRect, focusNodes, followTarget, inView, neighborIn,
  reconcileViewport, rectOf, searchGraph, zoomAt,
} from '../app/utils/runGraphTraversal.ts'
import { collapsed, expanded, incompleteHistory } from './fixtures/runGraph.ts'

const node = (kind: GraphNodeKind, phaseId: string | null, entity: string | null, title: string | null = null): GraphNode =>
  ({ id: graphNodeId(kind, phaseId, entity, null), kind, phaseId, attempt: null, title })

const state = (status: GraphStatus, wallMs: number | null = null): GraphNodeState => ({
  status, reason: null, personaId: null, model: null,
  measurements: wallMs === null ? null : {
    startedAt: null, endedAt: null, wallMs, activeMs: null, agentMs: null, turns: null, tokens: null,
    costUsd: null, conflicts: null, duplicateChecksAvoided: null,
  },
})

function liveOf(graph: RunGraph, statusOf: (n: GraphNode, i: number) => GraphNodeState, history: GraphLiveState['history'] = 'complete'): GraphLiveState {
  return {
    runId: graph.runId, freshness: 'local', observedAt: 0, history, measurements: null, criticalPath: null,
    nodes: new Map(graph.nodes.map((n, i) => [n.id, statusOf(n, i)])),
  }
}

/** A realistic run: goal, plan, phases of parallel tasks with dependencies, integration, review rounds with
 * findings, fixes and rechecks, then completion and outcome. */
function bigRun(phases: number, tasks: number): RunGraph {
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []
  const goal = node('goal', null, null, 'Goal')
  const plan = node('plan', null, null)
  nodes.push(goal, plan)
  edges.push(graphEdge('history', goal.id, plan.id))
  let prev = plan
  for (let p = 0; p < phases; p++) {
    const id = `p${p}`
    const group = node('phase', id, null, `Phase ${p}`)
    nodes.push(group)
    edges.push(graphEdge('history', prev.id, group.id))
    const ts = Array.from({ length: tasks }, (_, t) => node('task', id, `t${t}`, `Task ${p}.${t}`))
    nodes.push(...ts)
    ts.forEach((t, i) => {
      if (i >= 2) edges.push(graphEdge('dependency', ts[i - 2]!.id, t.id))
      else edges.push(graphEdge('dependency', prev.id, t.id))
    })
    const integration = node('integration', id, null)
    nodes.push(integration)
    for (const t of ts.slice(-2)) edges.push(graphEdge('dependency', t.id, integration.id))
    let last = integration
    for (let round = 0; round < 2; round++) {
      const review = node('review', id, `r${round}`)
      const finding = node('finding', id, `f${round}`, `Finding ${round}`)
      const fix = node('fix', id, `x${round}`)
      nodes.push(review, finding, fix)
      edges.push(graphEdge('history', last.id, review.id), graphEdge('history', review.id, finding.id), graphEdge('dependency', finding.id, fix.id))
      last = fix
    }
    const recheck = node('recheck', id, 'rc')
    nodes.push(recheck)
    edges.push(graphEdge('dependency', last.id, recheck.id))
    prev = recheck
  }
  const completion = node('completion', null, null)
  const outcome = node('outcome', null, null)
  nodes.push(completion, outcome)
  edges.push(graphEdge('planned', prev.id, completion.id), graphEdge('planned', completion.id, outcome.id))
  return { runId: 'big', nodes, edges }
}

function chain(n: number): RunGraph {
  const nodes = Array.from({ length: n }, (_, i) => node('task', null, `t${i}`))
  return { runId: 'narrow', nodes, edges: nodes.slice(1).map((t, i) => graphEdge('dependency', nodes[i]!.id, t.id)) }
}

function wide(n: number): RunGraph {
  const plan = node('plan', null, null)
  const group = node('phase', 'w', null)
  const integration = node('integration', 'w', null)
  const tasks = Array.from({ length: n }, (_, i) => node('task', 'w', `t${i}`))
  return {
    runId: 'wide',
    nodes: [plan, group, ...tasks, integration],
    edges: [graphEdge('history', plan.id, group.id), ...tasks.flatMap(t => [graphEdge('dependency', plan.id, t.id), graphEdge('dependency', t.id, integration.id)])],
  }
}

const overlaps = (a: GraphRect, b: GraphRect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const contains = (outer: GraphRect, inner: GraphRect) =>
  outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.width >= inner.x + inner.width && outer.y + outer.height >= inner.y + inner.height

/** No two laid-out rects overlap unless one is the frame holding the other; every route is orthogonal. */
function assertSound(graph: RunGraph, layout: GraphLayout) {
  const groups = new Map(graph.nodes.filter(n => n.kind === 'phase').map(n => [n.id, n.phaseId]))
  const entries = [...layout.nodes]
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const [a, ra] = entries[i]!, [b, rb] = entries[j]!
      if (!overlaps(ra, rb)) continue
      const framed = (groups.has(a) && contains(ra, rb)) || (groups.has(b) && contains(rb, ra))
      assert.ok(framed, `${a} overlaps ${b}`)
    }
  }
  for (const [id, points] of layout.edges) {
    assert.ok(points.length >= 2, id)
    for (let i = 1; i < points.length; i++) assert.ok(points[i]!.x === points[i - 1]!.x || points[i]!.y === points[i - 1]!.y, `${id} has a diagonal`)
    for (const p of points) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y))
  }
  for (const r of layout.nodes.values()) assert.ok(contains(layout.bounds, r))
}

/** A forward route leaves its source's right side and enters its target's left side. */
function assertDirected(layout: GraphLayout, edge: GraphEdge, from: string, to: string) {
  const points = layout.edges.get(edge.id)!
  const a = layout.nodes.get(from)!, b = layout.nodes.get(to)!
  assert.deepEqual(points[0], { x: a.x + a.width, y: a.y + a.height / 2 })
  assert.deepEqual(points.at(-1), { x: b.x, y: b.y + b.height / 2 })
  assert.ok(b.x > a.x)
}

const byKind = (graph: RunGraph, kind: GraphNodeKind, entity?: string) =>
  graph.nodes.find(n => n.kind === kind && (entity === undefined || n.id.includes(`"${entity}"`)))!

test('a collapsed phase is one node that gathers its members\' outside connections', () => {
  const { graph } = collapsed
  const layout = layoutRun(graph, collapsed.viewport.expandedPhaseIds)
  const group = byKind(graph, 'phase')
  const members = graph.nodes.filter(n => n.phaseId === group.phaseId && n !== group)
  for (const m of members) assert.equal(layout.nodes.has(m.id), false)
  for (const id of [byKind(graph, 'goal').id, byKind(graph, 'plan').id, group.id, byKind(graph, 'completion').id, byKind(graph, 'outcome').id])
    assert.ok(layout.nodes.has(id))
  // plan -> writer and plan -> tests both meet the group: drawn once, under the lowest dependency edge ID.
  const planEdges = graph.edges.filter(e => e.from === byKind(graph, 'plan').id).sort((x, y) => (x.id < y.id ? -1 : 1))
  assert.deepEqual(planEdges.filter(e => layout.edges.has(e.id)).map(e => e.id), [planEdges[0]!.id])
  assertDirected(layout, planEdges[0]!, byKind(graph, 'plan').id, group.id)
  // Edges inside the phase have no route; recheck -> completion meets the group.
  const inside = graph.edges.filter(e => members.some(m => m.id === e.from) && members.some(m => m.id === e.to))
  for (const e of inside) assert.equal(layout.edges.has(e.id), false)
  const out = graph.edges.find(e => e.to === byKind(graph, 'completion').id)!
  assertDirected(layout, out, group.id, byKind(graph, 'completion').id)
  assertSound(graph, layout)
})

test('an expanded phase frames its members, with parallel tasks as lanes of one layer', () => {
  const { graph } = expanded
  const layout = layoutRun(graph, expanded.viewport.expandedPhaseIds)
  const group = byKind(graph, 'phase')
  const frame = layout.nodes.get(group.id)!
  const members = graph.nodes.filter(n => n.phaseId === group.phaseId && n !== group)
  for (const m of members) assert.ok(contains(frame, layout.nodes.get(m.id)!), m.id)
  for (const m of members) assert.ok(layout.nodes.get(m.id)!.y >= frame.y + GRAPH_FRAME.header)
  const writer = layout.nodes.get(byKind(graph, 'task', 'writer').id)!
  const tests = layout.nodes.get(byKind(graph, 'task', 'tests').id)!
  assert.equal(writer.x, tests.x)
  assert.notEqual(writer.y, tests.y)
  // Every edge has a route now, each one directed, left to right.
  for (const e of graph.edges) {
    assert.ok(layout.edges.has(e.id), e.id)
    assertDirected(layout, e, e.from, e.to)
  }
  // Review round 0, its finding, the fix and the recheck (round 1) advance in that order.
  const xs = ['review', 'finding', 'fix', 'recheck'].map(k => layout.nodes.get(byKind(graph, k as GraphNodeKind).id)!.x)
  assert.deepEqual([...xs].sort((a, b) => a - b), xs)
  assertSound(graph, layout)
})

test('the layout is deterministic and reads structure only', () => {
  const graph = bigRun(6, 7)
  const open = ['p1', 'p3']
  const a = layoutRun(graph, open)
  assert.deepEqual(layoutRun(graph, open), a)
  // Edge order, expansion order and unknown expansions change nothing.
  const shuffled = { ...graph, edges: [...graph.edges].reverse() }
  assert.equal(layoutKey(shuffled, ['p3', 'nope', 'p1', 'p1']), layoutKey(graph, open))
  assert.deepEqual(layoutRun(shuffled, ['p3', 'nope', 'p1']), a)
  // Titles are not structure.
  const retitled = { ...graph, nodes: graph.nodes.map(n => ({ ...n, title: `${n.title ?? ''} (renamed)` })) }
  assert.equal(layoutKey(retitled, open), layoutKey(graph, open))
  assert.deepEqual(layoutRun(retitled, open), a)
  // Expansion, a new node or a new edge is structure.
  assert.notEqual(layoutKey(graph, ['p1']), layoutKey(graph, open))
  const grown = { ...graph, nodes: [...graph.nodes, node('steer', null, 'm1')] }
  assert.notEqual(layoutKey(grown, open), layoutKey(graph, open))
  const linked = { ...graph, edges: [...graph.edges, graphEdge('history', graph.nodes[0]!.id, graph.nodes.at(-1)!.id)] }
  assert.notEqual(layoutKey(linked, open), layoutKey(graph, open))
  assert.deepEqual(expandedPhases(graph, ['p3', 'x', 'p1']), ['p1', 'p3'])
})

test('malformed graphs lay out safely: missing ends, self-loops, cycles, duplicate IDs, orphan phases', () => {
  const a = node('task', null, 'a'), b = node('task', null, 'b'), c = node('task', null, 'c'), d = node('task', 'ghost', 'd')
  const graph: RunGraph = {
    runId: 'bad',
    nodes: [a, b, c, d, { ...a, title: 'duplicate' }],
    edges: [
      graphEdge('dependency', a.id, b.id), graphEdge('dependency', b.id, c.id), graphEdge('dependency', c.id, a.id),
      graphEdge('history', a.id, a.id), graphEdge('dependency', a.id, 'missing'), graphEdge('planned', 'missing', c.id),
    ],
  }
  const layout = layoutRun(graph, ['ghost'])
  assert.deepEqual([...layout.nodes.keys()], [a.id, b.id, c.id, d.id])
  assert.equal(layout.edges.size, 3)
  // The back edge closing the cycle is drawn right to left.
  const back = layout.edges.get(graph.edges[2]!.id)!
  assert.ok(back[0]!.x > back.at(-1)!.x)
  assertSound(graph, layout)
  assert.deepEqual(layoutRun({ runId: 'empty', nodes: [], edges: [] }, []), { bounds: { x: 0, y: 0, width: 0, height: 0 }, nodes: new Map(), edges: new Map() })
  // Traversal ends cycles where it has been, and skips missing ends.
  assert.deepEqual(descendants(graph, a.id), new Set([b.id, c.id]))
  assert.deepEqual(ancestors(graph, a.id), new Set([b.id, c.id]))
  assert.deepEqual(descendants(graph, 'missing'), new Set())
  const path = criticalPath(graph, liveOf(graph, () => state('finished', 5)))
  assert.deepEqual(path, { kind: 'estimate', basis: 'durations', nodeIds: [a.id, b.id, c.id], durationMs: 15 })
})

test('an expanded phase with history only in the fixture keeps the incomplete outcome and no invented path', () => {
  const { graph, live } = incompleteHistory
  const layout = layoutRun(graph, [])
  assert.equal(layout.nodes.size, graph.nodes.length)
  assertSound(graph, layout)
  assert.equal(criticalPath(graph, live), null)
})

test('ancestors, descendants and search follow the edges', () => {
  const { graph } = expanded
  const fix = byKind(graph, 'fix'), finding = byKind(graph, 'finding'), recheck = byKind(graph, 'recheck')
  const up = ancestors(graph, fix.id)
  for (const k of ['goal', 'plan', 'review', 'integration', 'finding'] as const) assert.ok(up.has(byKind(graph, k).id), k)
  assert.equal(up.has(recheck.id), false)
  assert.deepEqual(ancestors(graph, fix.id, ['dependency']), new Set([finding.id]))
  assert.deepEqual(descendants(graph, fix.id), new Set([recheck.id, byKind(graph, 'completion').id, byKind(graph, 'outcome').id]))
  assert.deepEqual(searchGraph(graph, '  QUOTES escape '), [finding.id])
  assert.deepEqual(searchGraph(graph, 'task'), [byKind(graph, 'task', 'writer').id, byKind(graph, 'task', 'tests').id])
  assert.deepEqual(searchGraph(graph, 'Überprüfung', n => (n.kind === 'recheck' ? 'Erneute Uberprufung' : n.kind)), [recheck.id])
  assert.deepEqual(searchGraph(graph, '   '), [])
  // A hit in a collapsed phase shows on its group until the phase is revealed.
  assert.equal(visibleNodeId(graph, [], finding.id), byKind(graph, 'phase').id)
  assert.equal(visibleNodeId(graph, ['export'], finding.id), finding.id)
  assert.equal(visibleNodeId(graph, [], 'nope'), null)
  assert.deepEqual(phasesToReveal(graph, [], [finding.id, fix.id, byKind(graph, 'goal').id]), ['export'])
  assert.deepEqual(phasesToReveal(graph, ['export'], [finding.id]), [])
})

test('the critical path is an estimate: durations only when all are measured, else steps', () => {
  const { graph, live } = expanded
  const steps = criticalPath(graph, live)!
  assert.equal(steps.kind, 'estimate')
  assert.equal(steps.basis, 'dependencies')
  assert.equal(steps.durationMs, null)
  assert.deepEqual(steps.nodeIds, [byKind(graph, 'plan').id, byKind(graph, 'task', 'writer').id, byKind(graph, 'integration').id])
  // Every dependency node measured: the longer task wins on durations.
  const ms: Record<string, number> = { plan: 10, writer: 50, tests: 80, integration: 5, finding: 1, fix: 20, recheck: 30 }
  const timed = liveOf(graph, n => state('finished', ms[JSON.parse(n.id)[2] ?? JSON.parse(n.id)[0]] ?? ms[n.kind] ?? null))
  const path = criticalPath(graph, timed)!
  assert.equal(path.basis, 'durations')
  assert.deepEqual(path.nodeIds, [byKind(graph, 'plan').id, byKind(graph, 'task', 'tests').id, byKind(graph, 'integration').id])
  assert.equal(path.durationMs, 95)
  const framed = liveOf(graph, n => n.kind === 'phase' ? state('finished', 1000) : timed.nodes.get(n.id)!)
  assert.deepEqual(criticalPath(graph, framed), path)
  // Partial history never claims durations.
  assert.equal(criticalPath(graph, { ...timed, history: 'partial' })!.basis, 'dependencies')
  // A skipped node weighs nothing and needs no measurement.
  const skipped = liveOf(graph, n => (n.id === byKind(graph, 'task', 'tests').id ? state('skipped') : timed.nodes.get(n.id)!))
  assert.deepEqual(criticalPath(graph, skipped)!.nodeIds, [byKind(graph, 'plan').id, byKind(graph, 'task', 'writer').id, byKind(graph, 'integration').id])
  assert.equal(criticalPath({ runId: 'x', nodes: graph.nodes, edges: graph.edges.filter(e => e.kind !== 'dependency') }, live), null)
})

test('focus and follow keep to observed work and do not jump on every update', () => {
  const { graph, live } = expanded
  const fix = byKind(graph, 'fix').id
  assert.deepEqual(focusNodes(graph, live, 'active'), [fix])
  assert.deepEqual(focusNodes(graph, live, 'blocked'), [byKind(graph, 'finding').id, byKind(graph, 'recheck').id])
  assert.equal(followTarget(graph, live, null), fix)
  // A queued or ready job is never treated as running.
  const queued = liveOf(graph, n => state(n.kind === 'fix' ? 'queued' : n.kind === 'recheck' ? 'ready' : 'finished'))
  assert.deepEqual(focusNodes(graph, queued, 'active'), [])
  assert.equal(followTarget(graph, queued, fix), null)
  // Two active nodes: follow stays where it is.
  const two = liveOf(graph, n => state(n.kind === 'fix' || n.kind === 'review' ? 'running' : 'finished'))
  assert.equal(followTarget(graph, two, fix), fix)
  assert.equal(followTarget(graph, two, null), byKind(graph, 'review').id)
})

test('viewport geometry: fit, centre, zoom at a point, keyboard neighbours and reconciliation', () => {
  const { graph } = expanded
  const layout = layoutRun(graph, ['export'])
  const view = { width: 800, height: 400 }
  const fit = fitRect(layout.bounds, view)
  assert.ok(fit.zoom <= 1 && fit.zoom >= 0.2)
  assert.ok(inView(layout.bounds, fit.offset, fit.zoom, view, 23.9))
  const small = fitRect({ x: 0, y: 0, width: 10, height: 10 }, view)
  assert.equal(small.zoom, 1)
  const centred = centerOn(layout.nodes.get(byKind(graph, 'fix').id)!, view, 1)
  const r = layout.nodes.get(byKind(graph, 'fix').id)!
  assert.equal(r.x + r.width / 2 + centred.offset.x, 400)
  const zoomed = zoomAt({ x: 10, y: 20 }, 1, 2, { x: 100, y: 100 })
  assert.deepEqual(zoomed, { zoom: 2, offset: { x: -80, y: -60 } })
  assert.equal(zoomAt({ x: 0, y: 0 }, 1, 99, { x: 0, y: 0 }).zoom, 2)
  assert.deepEqual(rectOf(layout, ['missing']), null)
  assert.deepEqual(rectOf(layout, [byKind(graph, 'fix').id]), r)
  // Arrow keys: from the writer, right is integration, down is its parallel lane; the frame around it is never a neighbour.
  const writer = byKind(graph, 'task', 'writer').id
  assert.equal(neighborIn(layout, writer, 'right'), byKind(graph, 'integration').id)
  assert.equal(neighborIn(layout, writer, 'down') === byKind(graph, 'task', 'tests').id || neighborIn(layout, writer, 'up') === byKind(graph, 'task', 'tests').id, true)
  assert.notEqual(neighborIn(layout, writer, 'up'), byKind(graph, 'phase').id)
  assert.equal(neighborIn(layout, 'missing', 'left'), null)
  // An update keeps offset, zoom and a valid selection; a vanished node or phase is dropped.
  const viewport = { ...expanded.viewport, offset: { x: 5, y: 6 }, zoom: 0.5 }
  assert.equal(reconcileViewport(viewport, graph), viewport)
  const smaller = { ...graph, nodes: graph.nodes.filter(n => n.kind !== 'fix' && n.kind !== 'phase') }
  assert.deepEqual(reconcileViewport(viewport, smaller), { ...viewport, selectedNodeId: null, expandedPhaseIds: [] })
})

const time = (f: () => void) => { const t = performance.now(); f(); return performance.now() - t }

test('narrow, wide and 500-node runs lay out quickly and soundly', t => {
  const cases: Array<[string, RunGraph, string[]]> = [
    ['narrow 500', chain(500), []],
    ['wide 500', wide(498), ['w']],
    ['run 500 collapsed', bigRun(25, 13), []],
    ['run 500 expanded', bigRun(25, 13), Array.from({ length: 25 }, (_, i) => `p${i}`)],
  ]
  for (const [name, graph, open] of cases) {
    assert.ok(graph.nodes.length >= 500, `${name}: ${graph.nodes.length}`)
    let layout!: GraphLayout
    const ms = time(() => { layout = layoutRun(graph, open) })
    t.diagnostic(`${name}: ${graph.nodes.length} nodes, ${graph.edges.length} edges, ${layout.nodes.size} laid out in ${ms.toFixed(1)} ms`)
    assertSound(graph, layout)
    assert.ok(ms < 3000, `${name} took ${ms} ms`)
  }
  const wideLayout = layoutRun(wide(498), ['w'])
  const tasks = [...wideLayout.nodes].filter(([id]) => id.startsWith('["task"'))
  assert.equal(new Set(tasks.map(([, r]) => r.x)).size, 1, 'parallel tasks share one layer')
  const narrow = layoutRun(chain(500), [])
  assert.equal(new Set([...narrow.nodes.values()].map(r => r.y)).size, 1, 'a chain stays on one row')
})

test('500 nodes: live clock and token updates keep identity and never relayout', t => {
  const graph = bigRun(25, 13)
  const open = ['p0', 'p12', 'p24']
  const cache = createLayoutCache()
  const first = cache.layout(graph, open)
  const ids = graph.nodes.map(n => n.id)
  let live = liveOf(graph, (_, i) => state(i % 7 ? 'finished' : 'running', i))
  let paths = 0
  const ms = time(() => {
    for (let tick = 0; tick < 300; tick++) {
      // A projection rebuilt each tick: new arrays and objects, same structure, new status, timing and tokens.
      const rebuilt: RunGraph = { runId: graph.runId, nodes: graph.nodes.map(n => ({ ...n })), edges: graph.edges.map(e => ({ ...e })) }
      live = liveOf(rebuilt, (n, i) => ({
        ...state(i % (tick % 5 + 2) ? 'finished' : 'running', i + tick),
        measurements: { ...state('running', i + tick).measurements!, tokens: tick * 1000 + i, startedAt: 1, endedAt: null },
      }))
      assert.equal(cache.layout(rebuilt, [...open].reverse()), first)
      followTarget(rebuilt, live, null)
      if (criticalPath(rebuilt, live)) paths++
    }
  })
  t.diagnostic(`300 live updates over ${graph.nodes.length} nodes in ${ms.toFixed(1)} ms (${(ms / 300).toFixed(2)} ms each), ${cache.runs} layout`)
  assert.equal(cache.runs, 1)
  assert.equal(paths, 300)
  assert.deepEqual(graph.nodes.map(n => n.id), ids)
  // Expanding a phase is structural: one more layout, and every node keeps its ID.
  const next = cache.layout(graph, [...open, 'p5'])
  assert.notEqual(next, first)
  assert.equal(cache.runs, 2)
  for (const id of first.nodes.keys()) assert.ok(next.nodes.has(id) || graph.nodes.find(n => n.id === id)?.phaseId === 'p5', id)
})
