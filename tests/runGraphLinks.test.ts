/**
 * What a run graph node links to (`app/utils/runGraphLinks.ts`) and where its links lead: a collapsed or expanded
 * phase's boundary edges (never invented, never its internal ones) for highlighting, the inspector and the canvas
 * outline; link kinds and planned styling; names that tell parallel reviewers apart; and a conflicted integration's
 * Changes link opening the worker's proposal the inspector lists, not the phase's integrated snapshot.
 *
 *   node --test tests/runGraphLinks.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { graphEdge, graphNodeId } from '../app/types/runGraph.ts'
import type { GraphEdge, GraphLiveState, GraphNode, GraphNodeKind, GraphViewport, RunGraph } from '../app/types/runGraph.ts'
import { layoutRun } from '../app/utils/runGraphLayout.ts'
import { highlightOf, initialViewport, neighbours, shownAs } from '../app/utils/runGraphViewport.ts'
import {
  boundaryEdges, distinctLabels, linkedNeighbours, nodeLabeler, nodeLinks, reviewerOf, scopeAncestors, scopeDescendants, scopeOf,
  type LinkWords,
} from '../app/utils/runGraphLinks.ts'
import { changeSnapshot } from '../app/utils/runWorkspace.ts'
import { inspectRunNode } from '../app/utils/runGraphInspector.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { mockRunGraph } from '../app/utils/mockRunGraph.ts'

const node = (kind: GraphNodeKind, phaseId: string | null, entity: string | null, title: string | null = null): GraphNode =>
  ({ id: graphNodeId(kind, phaseId, entity, null), kind, phaseId, attempt: null, title })

function liveOf(graph: RunGraph, planned: Iterable<string> = []): GraphLiveState {
  return {
    runId: graph.runId, freshness: 'local', observedAt: null, history: 'complete', measurements: null, criticalPath: null,
    attemptNodes: new Map(), plannedEdges: new Set(planned), nodes: new Map(),
  } as GraphLiveState
}

/**
 * goal -> plan -> phase A: t1 -> t2, t1 -> t3 (dependencies inside A) -> verify (history inside A)
 * plan -> t1 (dependency into A), plan -> t3 (history into A, same outside node)
 * verify -> phase B's t4 (dependency out of A), t2 -> t4 (history out of A), t4 -> outcome
 */
function sample() {
  const goal = node('goal', null, 'goal', 'Ship it')
  const plan = node('plan', null, 'plan', 'Plan')
  const a = node('phase', 'A', 'A', 'Build')
  const t1 = node('task', 'A', 't1', 'Parser')
  const t2 = node('task', 'A', 't2', 'Renderer')
  const t3 = node('task', 'A', 't3', 'Tests')
  const verify = node('verification', 'A', null)
  const b = node('phase', 'B', 'B', 'Ship')
  const t4 = node('task', 'B', 't4', 'Docs')
  const outcome = node('outcome', null, null)
  const edges: GraphEdge[] = [
    graphEdge('history', goal.id, plan.id),
    graphEdge('dependency', plan.id, t1.id),
    graphEdge('history', plan.id, t3.id),
    graphEdge('dependency', t1.id, t2.id),
    graphEdge('dependency', t1.id, t3.id),
    graphEdge('history', t2.id, verify.id),
    graphEdge('history', t3.id, verify.id),
    graphEdge('dependency', verify.id, t4.id),
    graphEdge('history', t2.id, t4.id),
    graphEdge('dependency', t4.id, outcome.id),
    graphEdge('history', t1.id, t1.id),
  ]
  const graph: RunGraph = { runId: 'run', nodes: [goal, plan, a, t1, t2, t3, verify, b, t4, outcome], edges }
  return { graph, goal, plan, a, t1, t2, t3, verify, b, t4, outcome }
}

test('a phase group stands for its members; other nodes for themselves', () => {
  const s = sample()
  assert.deepEqual([...scopeOf(s.graph, s.a.id)].sort(), [s.a.id, s.t1.id, s.t2.id, s.t3.id, s.verify.id].sort())
  assert.deepEqual([...scopeOf(s.graph, s.t1.id)], [s.t1.id])
  assert.equal(scopeOf(s.graph, 'nope').size, 0)
})

test('a phase’s links are its members’ boundary edges, aggregated per outside node, never internal ones', () => {
  const s = sample()
  const { into, out } = boundaryEdges(s.graph, s.a.id)
  assert.deepEqual(into.map(e => [e.from, e.to]), [[s.plan.id, s.t1.id], [s.plan.id, s.t3.id]])
  assert.deepEqual(out.map(e => [e.from, e.to]), [[s.verify.id, s.t4.id], [s.t2.id, s.t4.id]])

  const links = nodeLinks(s.graph, s.a.id)
  // One link per outside node; a prerequisite wins over history behind the same link.
  assert.deepEqual(links.into.map(l => [l.id, l.kind, l.edges.length]), [[s.plan.id, 'dependency', 2]])
  assert.deepEqual(links.out.map(l => [l.id, l.kind, l.edges.length]), [[s.t4.id, 'dependency', 2]])
  // Nothing invented: every edge behind a link exists in the graph and crosses the phase's boundary.
  const ids = new Set(s.graph.edges.map(e => e.id))
  for (const l of [...links.into, ...links.out]) for (const e of l.edges) assert.ok(ids.has(e))
  assert.ok(![...links.into, ...links.out].some(l => scopeOf(s.graph, s.a.id).has(l.id)))

  // A member keeps its own links, internal ones included, but never a self-link.
  const member = nodeLinks(s.graph, s.t1.id)
  assert.deepEqual(member.into.map(l => l.id), [s.plan.id])
  assert.deepEqual(member.out.map(l => l.id), [s.t2.id, s.t3.id])
  assert.deepEqual(linkedNeighbours(s.graph, s.t1.id), { inputs: [s.plan.id], dependents: [s.t2.id, s.t3.id] })
})

test('planned styling shows only while every edge behind a link is still planned, and ranks last', () => {
  const s = sample()
  const planIntoT1 = JSON.stringify([s.plan.id, s.t1.id])
  const planIntoT3 = JSON.stringify([s.plan.id, s.t3.id])
  const partly = nodeLinks(s.graph, s.a.id, liveOf(s.graph, [planIntoT1]))
  assert.equal(partly.into[0]!.kind, 'history')
  const all = nodeLinks(s.graph, s.a.id, liveOf(s.graph, [planIntoT1, planIntoT3]))
  assert.equal(all.into[0]!.kind, 'planned')
  // Another run's live state never styles this one.
  const other = { ...liveOf(s.graph, [planIntoT1, planIntoT3]), runId: 'other' } as GraphLiveState
  assert.equal(nodeLinks(s.graph, s.a.id, other).into[0]!.kind, 'dependency')
  // Order: prerequisites, then history, then planned.
  const t2 = JSON.stringify([s.t1.id, s.t2.id])
  const member = nodeLinks(s.graph, s.t1.id, liveOf(s.graph, [t2]))
  assert.deepEqual(member.out.map(l => [l.id, l.kind]), [[s.t3.id, 'dependency'], [s.t2.id, 'planned']])
})

test('ancestors and descendants of a phase come from its members, outside the phase only', () => {
  const s = sample()
  assert.deepEqual([...scopeAncestors(s.graph, s.a.id)].sort(), [s.goal.id, s.plan.id].sort())
  assert.deepEqual([...scopeDescendants(s.graph, s.a.id)].sort(), [s.t4.id, s.outcome.id].sort())
  assert.deepEqual([...scopeAncestors(s.graph, s.t3.id)].sort(), [s.goal.id, s.plan.id, s.t1.id].sort())
  assert.deepEqual([...scopeDescendants(s.graph, s.b.id)], [s.outcome.id])
})

function lit(graph: RunGraph, v: GraphViewport) {
  const layout = layoutRun(graph, v.expandedPhaseIds)
  const h = highlightOf(graph, layout, v, liveOf(graph))
  const edges = new Map(graph.edges.map(e => [e.id, e]))
  const pairs = [...h.edges].map(id => {
    const e = edges.get(id)!
    return [shownAs(graph, v.expandedPhaseIds, e.from), shownAs(graph, v.expandedPhaseIds, e.to)].join(' > ')
  })
  return { nodes: h.nodes, pairs: new Set(pairs), layout }
}

test('highlighting a collapsed phase lights what feeds it and what it feeds, with their routes', () => {
  const s = sample()
  const v = { ...initialViewport(), selectedNodeId: s.a.id }
  const up = lit(s.graph, { ...v, highlight: 'ancestors' })
  assert.deepEqual([...up.nodes].sort(), [s.goal.id, s.plan.id, s.a.id].sort())
  assert.ok(up.pairs.has(`${s.plan.id} > ${s.a.id}`), 'the route Plan draws into the phase is lit')
  assert.ok(up.pairs.has(`${s.goal.id} > ${s.plan.id}`))
  assert.ok(![...up.pairs].some(p => p === `${s.a.id} > ${s.a.id}`), 'no self-link inside the group')

  const down = lit(s.graph, { ...v, highlight: 'descendants' })
  assert.deepEqual([...down.nodes].sort(), [s.a.id, s.b.id, s.outcome.id].sort())
  assert.ok(down.pairs.has(`${s.a.id} > ${s.b.id}`))
  assert.ok(down.pairs.has(`${s.b.id} > ${s.outcome.id}`))
})

test('highlighting an expanded phase lights its members and their outside links', () => {
  const s = sample()
  const v = { ...initialViewport(['A']), selectedNodeId: s.a.id, highlight: 'ancestors' as const }
  const up = lit(s.graph, v)
  for (const id of [s.goal.id, s.plan.id, s.a.id, s.t1.id, s.t2.id, s.t3.id, s.verify.id]) assert.ok(up.nodes.has(id), id)
  assert.ok(!up.nodes.has(s.b.id))
  assert.ok(up.pairs.has(`${s.plan.id} > ${s.t1.id}`))
  assert.ok(up.pairs.has(`${s.plan.id} > ${s.t3.id}`))
  // A member's own highlight is unchanged by the group: only its real ancestors.
  const member = lit(s.graph, { ...v, selectedNodeId: s.t2.id })
  assert.deepEqual([...member.nodes].sort(), [s.goal.id, s.plan.id, s.t1.id, s.t2.id].sort())
})

test('the outline’s neighbours give a phase its boundary inputs and dependents, collapsed or expanded', () => {
  const s = sample()
  assert.deepEqual(neighbours(s.graph, s.a.id), { inputs: [s.plan.id], dependents: [s.t4.id] })
  // As the canvas outline maps them: onto what is visible, never the row itself.
  for (const expanded of [[], ['A'], ['B'], ['A', 'B']]) {
    const shown = (id: string) => [...new Set(neighbours(s.graph, id).inputs
      .map(i => shownAs(s.graph, expanded, i)).filter(x => x && x !== id))]
    assert.deepEqual(shown(s.a.id), [s.plan.id])
    assert.deepEqual(shown(s.b.id), expanded.includes('A') ? [s.verify.id, s.t2.id] : [s.a.id])
  }
})

const words: LinkWords = {
  kind: k => k === 'review' ? 'Review' : k === 'recheck' ? 'Recheck' : k,
  round: n => `Round ${n}`,
  attempt: n => `Try ${n}`,
  revision: n => `Revision ${n}`,
  persona: id => ({ quality: 'Quality', accessibility: 'Accessibility' } as Record<string, string>)[id] ?? null,
}

test('parallel reviewers’ links read apart by reviewer and round; other phases by phase', () => {
  const run = mockRunGraph('review-loop')
  const { graph, live } = projectRun(run, { now: run.updatedAt, freshness: 'local', observedAt: null })
  const reviews = graph.nodes.filter(n => n.kind === 'review' || n.kind === 'recheck')
  assert.ok(reviews.length >= 2, 'the fixture has parallel reviews')
  const phaseId = reviews[0]!.phaseId!
  const inPhase = graph.nodes.find(n => n.phaseId === phaseId && n.kind === 'build')?.id ?? reviews[0]!.id
  const label = nodeLabeler(graph, live, words, inPhase)
  const names = reviews.map(n => label(n.id))
  assert.equal(new Set(names).size, names.length, names.join(' | '))
  for (const n of reviews) {
    assert.equal(reviewerOf(graph, n.id, live), JSON.parse(n.id)[2])
    assert.match(label(n.id), new RegExp(`${n.kind === 'review' ? 'Review' : 'Recheck'} · (Quality|Accessibility) · Round ${n.attempt!.round! + 1}`))
  }
  // Without a context (the run's timing) a phase's node names its phase too.
  const phase = graph.nodes.find(n => n.kind === 'phase' && n.phaseId === phaseId)!
  assert.ok(phase.title)
  assert.ok(nodeLabeler(graph, live, words)(reviews[0]!.id).endsWith(' · ' + phase.title))
  // The implementation's inspector names each review it leads to apart.
  const build = graph.nodes.find(n => n.phaseId === phaseId && n.kind === 'build')
  assert.ok(build)
  const outs = nodeLinks(graph, build.id, live).out.map(l => l.id)
  assert.equal(outs.length, 2)
  const shown = distinctLabels(outs, label)
  assert.deepEqual([...shown.values()].sort(), ['Review · Accessibility · Round 1', 'Review · Quality · Round 1'])
  // An unknown persona names nobody rather than an ID.
  const unknown = nodeLabeler(graph, live, { ...words, persona: () => null }, inPhase)(reviews[0]!.id)
  assert.ok(!unknown.includes('quality') && !unknown.includes('accessibility'), unknown)
})

test('links that would still read alike are numbered in list order', () => {
  const names = distinctLabels(['a', 'b', 'c', 'a'], id => id === 'c' ? 'Other' : 'Review · Round 1')
  assert.deepEqual([...names], [['a', 'Review · Round 1 (1)'], ['b', 'Review · Round 1 (2)'], ['c', 'Other']])
})

test('a conflicted integration’s Changes link opens the worker proposal it lists, not the integrated snapshot', () => {
  const run = mockRunGraph('conflict')
  const phase = run.phases[0]!
  const [t0, , t2] = phase.tasks!
  assert.equal(t2!.integration, 'conflict')
  // Earlier tasks are integrated into the phase's snapshot; the conflicted one's proposal is saved apart.
  phase.changes = { base: 'a'.repeat(40), current: 'b'.repeat(40), patch: '', files: ['tables/0/0.ts', 'tables/0/1.ts'] }
  t2!.changes = { base: 'b'.repeat(40), current: 'c'.repeat(40), patch: '', files: ['tables/0/2.ts'] }
  const { graph } = projectRun(run, { now: run.updatedAt, freshness: 'local', observedAt: null })

  const conflicted = graph.nodes.find(n => n.kind === 'integration' && JSON.parse(n.id)[2] === t2!.id)
  assert.ok(conflicted, 'the fixture draws the conflicted integration')
  const details = inspectRunNode(run, graph, conflicted.id)!
  const listed = details.entries.filter(e => e.kind === 'change' && e.text !== t2!.title).map(e => e.text)
  assert.deepEqual(listed, ['tables/0/2.ts'])
  const changes = details.destinations.filter(d => d.view === 'changes')
  assert.deepEqual(changes, [{ view: 'changes', phase: phase.id, task: t2!.id }])
  assert.deepEqual(changeSnapshot(phase, changes[0]!.task)?.changes.files, listed, 'the destination shows the files listed')
  assert.ok(details.destinations.some(d => d.view === 'tasks' && d.task === t2!.id))

  // A pending or conflicted integration without a saved proposal never links the phase's other files.
  delete t2!.changes
  const bare = inspectRunNode(run, projectRun(run, { now: run.updatedAt, freshness: 'local', observedAt: null }).graph, conflicted.id)!
  assert.ok(!bare.destinations.some(d => d.view === 'changes'))
  assert.ok(bare.destinations.some(d => d.view === 'tasks' && d.task === t2!.id), 'falls back to its task')

  // An integrated task's work is in the phase snapshot, which is then the truthful link.
  const integrated = graph.nodes.find(n => n.kind === 'integration' && JSON.parse(n.id)[2] === t0!.id)
  assert.ok(integrated)
  const d = inspectRunNode(run, graph, integrated.id)!
  assert.deepEqual(d.destinations.filter(x => x.view === 'changes'), [{ view: 'changes', phase: phase.id }])
  assert.deepEqual(changeSnapshot(phase, d.destinations.find(x => x.view === 'changes')?.task)?.changes.files, ['tables/0/0.ts', 'tables/0/1.ts'])
})

test('reading links never changes the graph or the run', () => {
  const run = mockRunGraph('review-loop')
  const { graph, live } = projectRun(run, { now: run.updatedAt, freshness: 'local', observedAt: null })
  const before = JSON.stringify([run, graph])
  for (const n of graph.nodes) {
    nodeLinks(graph, n.id, live)
    scopeAncestors(graph, n.id)
    scopeDescendants(graph, n.id)
    nodeLabeler(graph, live, words, n.id)(n.id)
  }
  assert.equal(JSON.stringify([run, graph]), before)
})

test('hundreds of nodes: a phase group’s links and highlight stay quick', () => {
  const nodes: GraphNode[] = [node('plan', null, 'plan', 'Plan')]
  const edges: GraphEdge[] = []
  for (let p = 0; p < 20; p++) {
    nodes.push(node('phase', 'P' + p, 'P' + p, 'Phase ' + p))
    for (let i = 0; i < 25; i++) {
      const id = graphNodeId('task', 'P' + p, `t${p}-${i}`, null)
      nodes.push({ id, kind: 'task', phaseId: 'P' + p, attempt: null, title: `Task ${p}.${i}` })
      edges.push(graphEdge('dependency', p ? graphNodeId('task', 'P' + (p - 1), `t${p - 1}-${i}`, null) : nodes[0]!.id, id))
    }
  }
  const graph: RunGraph = { runId: 'big', nodes, edges }
  const middle = graphNodeId('phase', 'P10', 'P10', null)
  const started = performance.now()
  const links = nodeLinks(graph, middle)
  const v = { ...initialViewport(), selectedNodeId: middle, highlight: 'ancestors' as const }
  const h = highlightOf(graph, layoutRun(graph, []), v, liveOf(graph))
  const ms = performance.now() - started
  assert.equal(links.into.length, 25)
  assert.equal(links.out.length, 25)
  assert.equal(h.nodes.size, 12) // plan, P0..P9 and P10 itself, as collapsed groups
  assert.ok(ms < 1500, `took ${ms} ms`)
})
