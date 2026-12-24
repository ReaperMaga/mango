import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { inspectRunNode } from '../app/utils/runGraphInspector.ts'

test('a completion check that found the goal not met is the lead\'s report, not an unknown result', () => {
  const run = mockRunGraph('incomplete')
  const { graph } = projectRun(run, { now: run.updatedAt, observedAt: null, freshness: 'local' })
  const check = graph.nodes.filter(n => n.kind === 'completion').at(-1)!
  const entry = inspectRunNode(run, graph, check.id).entries.find(e => e.kind === 'evidence')
  assert.ok(entry && 'result' in entry)
  assert.equal(entry.result, 'reported')
})

test('the step panel names which completion check it is in words', () => {
  const src = readFileSync(new URL('../app/components/orchestrator/OrchestratorStepPanel.vue', import.meta.url), 'utf8')
  assert.match(src, /stepNumbers\(/)
  assert.match(readFileSync(new URL('../app/utils/runStepDetail.ts', import.meta.url), 'utf8'), /graphUI\.detail\.checkOf/)
  assert.match(readFileSync(new URL('../app/i18n/messages/graphUI.ts', import.meta.url), 'utf8'), /checkOf: \['Check \{n\} of \{max\}'/)
})

test('an outcome the check left without progress names that reason, not an unknown one', () => {
  const run = mockRunGraph('incomplete')
  assert.equal(run.outcome?.reason, 'noProgress')
  const { live } = projectRun(run, { now: run.updatedAt, observedAt: null, freshness: 'local' })
  const outcome = [...live.nodes.entries()].find(([id]) => id.startsWith('["outcome"'))?.[1]
  assert.equal(outcome?.status, 'incomplete')
  assert.deepEqual(outcome?.reason, { code: 'no-progress' })
})
