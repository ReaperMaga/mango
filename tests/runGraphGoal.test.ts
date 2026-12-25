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

test('the goal check says what it is, never "Unknown"', async () => {
  const { readFileSync } = await import('node:fs')
  const words = readFileSync(new URL('../app/utils/runWords.ts', import.meta.url), 'utf8')
  assert.match(words, /case 'goal':[\s\S]{0,240}teamUI\.goalNotMet' : 'teamUI\.goalCheck'/)
  assert.doesNotMatch(words, /status\.unknown/)
})

test('a step tried again keeps room for its title: how often is in the panel', async () => {
  const { readFileSync } = await import('node:fs')
  const read = (name: string) => readFileSync(new URL('../app/components/orchestrator/' + name + '.vue', import.meta.url), 'utf8')
  assert.match(read('OrchestratorStepPanel'), /stepNumbers\(/)
  assert.match(readFileSync(new URL('../app/utils/runStepDetail.ts', import.meta.url), 'utf8'), /t\('graphUI\.attempts'\), s\.earlier/)
  assert.doesNotMatch(read('OrchestratorStep'), /earlier/)
})
