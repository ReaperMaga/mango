import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import { graphScenarios, mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { mockTeamReply } from '../app/utils/mockTeam.ts'
import { newOrchestration, newPersona, nextJob, startRun } from '../app/utils/orchestration.ts'
import { createControl, drive } from '../app/utils/orchestrationEngine.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { inspectRunNode } from '../app/utils/runGraphInspector.ts'
import { createLayoutCache } from '../app/utils/runGraphLayout.ts'
import { focusNodes, searchGraph } from '../app/utils/runGraphTraversal.ts'
import { fitViewport, highlightOf, initialViewport, revealNode, setAllPhases } from '../app/utils/runGraphViewport.ts'
import { runEnvelope } from '../app/utils/sharedRuns.ts'
import { validGraph } from '../app/utils/runTasks.ts'

function freeze(value: unknown) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return
  Object.freeze(value)
  for (const child of Object.values(value)) freeze(child)
}

for (const scenario of graphScenarios) {
  test(`Graph leaves scheduling and the saved record intact for ${scenario}`, () => {
    const run = mockRunGraph(scenario)
    const remote = scenario === 'interrupted' || scenario === 'parallel'
    if (remote) run.projectPath = 'env://@/project'
    const serialize = () => runEnvelope(JSON.stringify(run), remote ? 'another-computer' : null, run.format)
    const before = serialize()
    const next = structuredClone(nextJob(run))
    for (const phase of run.phases) {
      assert.ok(phase.tasks?.every(task => task.key))
      assert.ok(validGraph(phase.tasks!))
    }
    if (scenario === 'interrupted') {
      assert.deepEqual(next, { kind: 'work', phase: 0, tasks: [run.phases[0]!.tasks![0]!.id] })
    }
    if (scenario === 'decision' || scenario === 'failed') {
      assert.equal(next.kind, 'hold')
      assert.equal(next.phase, 0)
      assert.match(next.reason, scenario === 'decision' ? /Which separator/ : /Failed prerequisite: Encode rows/)
    }
    freeze(run)
    const input = {
      now: run.archived ? null : run.updatedAt,
      observedAt: run.updatedAt,
      freshness: remote ? 'remote-stale' as const : 'local' as const,
    }
    const projected = projectRun(run, input)
    const { graph, live } = projected
    const cache = createLayoutCache()
    const expanded = setAllPhases(graph, initialViewport(), true)
    const layout = cache.layout(graph, expanded.expandedPhaseIds)
    const view = fitViewport(expanded, layout, { width: 640, height: 360 })
    for (const node of graph.nodes) assert.ok(inspectRunNode(run, graph, node.id), node.id)
    for (const id of [...focusNodes(graph, live, 'active'), ...focusNodes(graph, live, 'blocked'), ...searchGraph(graph, 'export')]) {
      const selected = revealNode(graph, view, id)
      highlightOf(graph, layout, { ...selected, highlight: 'ancestors' }, live)
    }
    const tick = projectRun(run, { ...input, now: run.archived ? null : run.updatedAt + 5000 }, projected)
    assert.equal(tick.graph, graph)
    assert.equal(cache.layout(tick.graph, view.expandedPhaseIds), layout)
    assert.deepEqual(nextJob(run), next)
    assert.equal(serialize(), before)
  })
}

test('projecting every save during a full mock run preserves prompts, saves and outcomes', async t => {
  const defaults = { agent: 'claude', model: 'haiku', mode: 'auto' } as const
  const seed = newOrchestration('/simulation', defaults, 1000)
  seed.goal = 'Export accessible tables'
  seed.personas.push(newPersona('worker', defaults), newPersona('reviewer', defaults))
  seed.settings.planFirst = false
  startRun(seed, 1000)
  // The engine assigns ids from wall time and random numbers. Repeat the same
  // sequence so that the comparison includes ids, revisions and dispatches.
  t.mock.method(Date, 'now', () => 1000)
  let sequence = 0
  t.mock.method(Math, 'random', () => (++sequence * 0.61803398875) % 1)
  async function simulate(run: Orchestration, open: boolean) {
    sequence = 0
    let clock = 1000
    const prompts: [string, string][] = []
    const saves: string[] = []
    await drive(run, {
      control: createControl(),
      now: () => ++clock,
      async runTurn(id, prompt) {
        prompts.push([id, prompt])
        return { status: 'done', text: mockTeamReply(prompt) ?? 'ok' }
      },
      save() {
        if (open) {
          const { graph } = projectRun(run, { now: clock, freshness: 'local', observedAt: null })
          for (const node of graph.nodes) inspectRunNode(run, graph, node.id)
        }
        saves.push(JSON.stringify(run))
      },
    })
    assert.equal(run.status, 'done')
    for (const person of run.personas) assert.ok(prompts.some(([id]) => id === person.id))
    assert.ok(saves.length > 0)
    return { prompts, saves, run }
  }
  const closed = await simulate(structuredClone(seed), false)
  assert.deepEqual(await simulate(structuredClone(seed), true), closed)
})
