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

test('the goal card and inspector name the goal instead of reading "Unknown"', async () => {
  const { readFileSync } = await import('node:fs')
  const read = (name: string) => readFileSync(new URL('../app/components/orchestrator/' + name + '.vue', import.meta.url), 'utf8')
  const canvas = read('OrchestratorGraphCanvas')
  assert.match(canvas, /const stateText = \(node: GraphNode, status: GraphStatus\) => node\.kind === 'goal' && status === 'unknown' \? kindText\('goal'\)/)
  assert.doesNotMatch(canvas, /const status = s\.state \? statusText\(/)
  assert.match(read('OrchestratorGraphInspector'), /node\.kind === 'goal' && status === 'unknown' \? kindText\('goal'\)/)
})

test('a retry card keeps room for its title: the long retry label stays in the accessible name', async () => {
  const { readFileSync } = await import('node:fs')
  const canvas = readFileSync(new URL('../app/components/orchestrator/OrchestratorGraphCanvas.vue', import.meta.url), 'utf8')
  assert.match(canvas, /t\(a\.retry && !short \? 'graphUI\.retryAttempt' : 'graphUI\.attempt'/)
  assert.match(canvas, /attempt: attemptText\(s\.node, true\)/)
  // On the status line, never beside the title.
  assert.doesNotMatch(canvas, /class="graph__title">[^\n]*\n\s*<span v-if="words\.get\(s\.id\)\?\.attempt"/)
})
