import assert from 'node:assert/strict'
import test from 'node:test'
import { mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { inspectRunNode } from '../app/utils/runGraphInspector.ts'

test('a finding\'s details give its description once, not its title again under the heading', () => {
  const run = mockRunGraph('review-loop')
  const { graph } = projectRun(run, { now: run.updatedAt, observedAt: null, freshness: 'local' })
  const node = graph.nodes.find(n => n.kind === 'finding')!
  const finding = run.phases.flatMap(p => p.rounds).flatMap(r => r.reviews).flatMap(v => v.findings).find(f => f.title === node.title)!
  const texts = inspectRunNode(run, graph, node.id)!.entries.filter(e => e.kind === 'finding').map(e => 'text' in e ? e.text : '')
  assert.deepEqual(texts, [finding.detail])
})
