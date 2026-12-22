/** How a step's reason for waiting reads (`app/utils/runGraphReasons.ts`). */
import assert from 'node:assert/strict'
import test from 'node:test'
import { mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { reasonWords } from '../app/utils/runGraphReasons.ts'

const project = (scenario: Parameters<typeof mockRunGraph>[0]) =>
  projectRun(mockRunGraph(scenario), { now: null, freshness: 'local', observedAt: null })

test('a closed phase names the step that decided it, a pending step waits for one', () => {
  const has = () => true
  assert.deepEqual(reasonWords({ code: 'prerequisite', nodeId: 'v' }, 'unverified', has), { key: 'because', nodeId: 'v', label: '' })
  assert.deepEqual(reasonWords({ code: 'prerequisite', nodeId: 'v' }, 'failed', has), { key: 'because', nodeId: 'v', label: '' })
  assert.deepEqual(reasonWords({ code: 'prerequisite', nodeId: 'v' }, 'queued', has), { key: 'waitFor', nodeId: 'v', label: '' })
  // A node not in the graph is not named.
  assert.deepEqual(reasonWords({ code: 'prerequisite', nodeId: 'gone' }, 'finished', () => false), { key: 'reason.prerequisite', nodeId: null, label: '' })
  assert.deepEqual(reasonWords({ code: 'decision', nodeId: 'd' }, 'waiting', has), { key: 'reason.decision', nodeId: null, label: '' })
  assert.deepEqual(reasonWords({ code: 'decision', nodeId: 'd' }, 'finished', has), { key: 'because', nodeId: 'd', label: '' })
  assert.deepEqual(reasonWords({ code: 'file', label: 'a.ts', heldByNodeId: 'w' }, 'blocked', has), { key: 'fileBy', nodeId: 'w', label: 'a.ts' })
  assert.deepEqual(reasonWords({ code: 'file', label: 'a.ts', heldByNodeId: null }, 'blocked', has), { key: 'inspect.r_file', nodeId: null, label: 'a.ts' })
  assert.deepEqual(reasonWords({ code: 'limit' }, 'incomplete', has), { key: 'reason.limit', nodeId: null, label: '' })
  assert.equal(reasonWords(null, 'finished', has), null)
})

test('closed phases of a finished mock run never read as waiting', () => {
  for (const scenario of ['historical', 'incomplete', 'large'] as const) {
    const { graph, live } = project(scenario)
    const ids = new Set(graph.nodes.map(n => n.id))
    for (const n of graph.nodes.filter(x => x.kind === 'phase')) {
      const s = live.nodes.get(n.id)
      const words = reasonWords(s?.reason, s?.status, id => ids.has(id))
      if (!words || s?.reason?.code !== 'prerequisite') continue
      assert.equal(words.key, 'because', `${scenario}: ${n.id} is ${s.status}`)
      assert.ok(words.nodeId && ids.has(words.nodeId))
    }
  }
})
