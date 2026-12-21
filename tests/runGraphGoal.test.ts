import assert from 'node:assert/strict'
import test from 'node:test'
import { graphScenarios, mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { projectRun } from '../app/utils/runGraph.ts'

test('a recorded goal never signals successful completion', () => {
  for (const scenario of graphScenarios) {
    const run = mockRunGraph(scenario)
    const { graph, live } = projectRun(run, { now: run.updatedAt, observedAt: null, freshness: 'local' })
    const goal = graph.nodes.find(n => n.kind === 'goal')!
    assert.equal(live.nodes.get(goal.id)?.status, 'unknown', scenario)
  }
})
