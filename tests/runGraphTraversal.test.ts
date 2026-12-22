/** Walking a run's graph: the critical path (`app/utils/runGraphTraversal.ts`), safe on cycles and missing ends. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { graphEdge, graphNodeId } from '../app/types/runGraph.ts'
import type { GraphLiveState, GraphNode, GraphNodeKind, GraphNodeState, GraphStatus, RunGraph } from '../app/types/runGraph.ts'
import { criticalPath } from '../app/utils/runGraphTraversal.ts'
import { ancestors, descendants } from './fixtures/graphQueries.ts'
import { expanded, incompleteHistory } from './fixtures/runGraph.ts'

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
    attemptNodes: new Map(), plannedEdges: new Set(), runId: graph.runId, freshness: 'local', observedAt: 0, history, measurements: null, criticalPath: null,
    nodes: new Map(graph.nodes.map((n, i) => [n.id, statusOf(n, i)])),
  }
}

const byKind = (graph: RunGraph, kind: GraphNodeKind, entity?: string) =>
  graph.nodes.find(n => n.kind === kind && (entity === undefined || n.id.includes(`"${entity}"`)))!

test('cycles, missing ends and self-loops end the walk', () => {
  const [a, b, c] = ['a', 'b', 'c'].map(k => node('task', null, k)) as [GraphNode, GraphNode, GraphNode]
  const graph: RunGraph = { runId: 'odd', nodes: [a, b, c, a], edges: [
    graphEdge('dependency', a.id, b.id), graphEdge('dependency', b.id, c.id), graphEdge('dependency', c.id, a.id),
    graphEdge('dependency', a.id, a.id), graphEdge('dependency', a.id, 'missing'),
  ] }
  assert.deepEqual(descendants(graph, a.id), new Set([b.id, c.id]))
  assert.deepEqual(ancestors(graph, a.id), new Set([b.id, c.id]))
  assert.deepEqual(criticalPath(graph, liveOf(graph, () => state('finished', 5))),
    { kind: 'estimate', basis: 'durations', nodeIds: [a.id, b.id, c.id], durationMs: 15 })
  assert.equal(criticalPath(incompleteHistory.graph, incompleteHistory.live), null)
})

test('the critical path is an estimate: durations only when all are measured, else steps', () => {
  const { graph, live } = expanded
  const steps = criticalPath(graph, live)!
  assert.equal(steps.kind, 'estimate')
  assert.equal(steps.basis, 'dependencies')
  assert.equal(steps.durationMs, null)
  assert.deepEqual(steps.nodeIds, ['finding', 'fix', 'recheck', 'completion', 'outcome'].map(k => byKind(graph, k as GraphNodeKind).id))
  // Every dependency node measured: the longer task wins on durations.
  const ms: Record<string, number> = { plan: 10, writer: 50, tests: 80, integration: 5, finding: 1, fix: 20, recheck: 30, completion: 2, outcome: 0 }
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
