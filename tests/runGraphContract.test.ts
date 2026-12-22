import test from 'node:test'
import assert from 'node:assert/strict'
import { graphDetailLimits, graphEdge, graphNodeId } from '../app/types/runGraph.ts'
import { collapsed, expanded, incompleteHistory } from './fixtures/runGraph.ts'

test('phase expansion preserves topology, live observations and distinct review attempts', () => {
  assert.deepEqual(expanded.graph, collapsed.graph)
  assert.deepEqual(expanded.live, collapsed.live)
  assert.notDeepEqual(expanded.viewport.expandedPhaseIds, collapsed.viewport.expandedPhaseIds)
  const { nodes, edges } = expanded.graph
  const review = nodes.find(n => n.kind === 'review')!
  const fix = nodes.find(n => n.kind === 'fix')!
  const recheck = nodes.find(n => n.kind === 'recheck')!
  assert.notEqual(review.attempt?.id, recheck.attempt?.id)
  assert.ok(edges.some(e => e.kind === 'dependency' && e.from === fix.id && e.to === recheck.id))
  assert.equal(expanded.live.nodes.get(recheck.id)?.status, 'blocked')
  assert.equal(expanded.live.nodes.get(fix.id)?.measurements?.endedAt, null)
  assert.equal(expanded.live.nodes.get(fix.id)?.measurements?.costUsd, null)
})

test('node and directed edge identities distinguish retries and tuple boundaries, independent of edge style', () => {
  const a = graphNodeId('task', 'a', 'b-c', '1')
  const b = graphNodeId('task', 'a-b', 'c', '1')
  assert.notEqual(a, b)
  assert.notEqual(graphNodeId('plan', null, null, null), graphNodeId('plan', 'null', null, null))
  assert.equal(new Set(Array.from({ length: 512 }, (_, i) => graphNodeId('task', 'a', 'b-c', String(i)))).size, 512)
  assert.notEqual(graphEdge('dependency', a, b).id, graphEdge('dependency', b, a).id)
  assert.equal(graphEdge('dependency', a, b).id, graphEdge('history', a, b).id)
})

test('every edge, inspector and live observation belongs to its projection', () => {
  for (const { graph, live, inspector, viewport } of [expanded, collapsed, incompleteHistory]) {
    const ids = new Set(graph.nodes.map(n => n.id))
    assert.equal(graph.runId, live.runId)
    assert.equal(ids.size, graph.nodes.length)
    assert.deepEqual(ids, new Set(live.nodes.keys()))
    assert.equal(graph.edges.length, new Set(graph.edges.map(e => e.id)).size)
    for (const e of graph.edges) {
      assert.ok(ids.has(e.from) && ids.has(e.to))
      assert.deepEqual(e, graphEdge(e.kind, e.from, e.to))
    }
    assert.equal(inspector.nodeId, viewport.selectedNodeId)
    assert.ok(ids.has(inspector.nodeId))
    assert.ok(inspector.destinations.length <= graphDetailLimits.destinations)
    assert.ok(inspector.entries.length <= graphDetailLimits.entries)
    assert.ok(inspector.entries.every(entry => entry.text.length <= graphDetailLimits.excerptChars))
    assert.ok(graph.nodes.every(n => !n.title || n.title.length <= graphDetailLimits.titleChars))
  }
})

test('incomplete remote history has no invented clock, passing check or critical path', () => {
  const { live, inspector } = incompleteHistory
  assert.equal(live.freshness, 'remote-stale')
  assert.equal(live.observedAt, null)
  assert.equal(live.criticalPath, null)
  assert.equal(live.nodes.get(inspector.nodeId)?.status, 'incomplete')
  assert.ok(inspector.entries.some(e => e.kind === 'evidence' && e.result === 'reported'))
  assert.ok([...live.nodes.values()].every(s => s.measurements === null))
})
