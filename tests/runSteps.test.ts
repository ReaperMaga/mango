/** A run as steps (`app/utils/runSteps.ts`) and finding something in them (`app/utils/runFind.ts`). */
import assert from 'node:assert/strict'
import test from 'node:test'
import type { GraphNode, RunGraph } from '../app/types/runGraph.ts'
import { graphScenarios, mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { findSteps, searchGraph } from '../app/utils/runFind.ts'
import { closeId, phaseAt, phaseStepId, placeShots, runSteps, stepBeside, stepOrder } from '../app/utils/runSteps.ts'

const project = (scenario: Parameters<typeof mockRunGraph>[0]) => {
  const run = mockRunGraph(scenario)
  const { graph, live } = projectRun(run, { now: run.updatedAt, freshness: 'local', observedAt: null })
  return { run, graph, live, steps: runSteps(run, graph, live) }
}
const words = (n: GraphNode) => `${n.title ?? ''} ${n.kind}`

for (const scenario of graphScenarios) {
  test(`every piece of the record belongs to one step in ${scenario}`, () => {
    const { run, graph, steps } = project(scenario)
    const before = JSON.stringify(run)
    for (const n of graph.nodes) if (n.kind !== 'goal') assert.ok(steps.of.has(n.id), n.id)
    assert.deepEqual(steps.phases.map(p => p.id), run.phases.map(p => p.id))
    for (const p of steps.phases) {
      const ids = p.layers.flat().map(s => s.id)
      assert.equal(new Set(ids).size, ids.length, 'a step is drawn once')
      const layer = new Map(p.layers.flatMap((l, i) => l.map(s => [s.id, i] as const)))
      for (const [from, to] of p.edges) assert.ok(layer.get(from)! < layer.get(to)!, 'what comes later is below')
      for (const l of p.layers) if (l.some(s => s.wide)) assert.equal(l.length, 1, 'a step of the lead has the width to itself')
      if (ids.length) assert.equal(ids.at(-1), closeId(p.id), 'a phase ends with its checks')
    }
    assert.equal(JSON.stringify(run), before)
  })
}

test('a run that failed at a task does not show its goal as failed', () => {
  const { steps } = project('failed')
  assert.equal(steps.end?.state, 'plan')
  assert.ok([...steps.all.values()].some(s => s.kind === 'task' && s.state === 'fail'))
  assert.equal(project('incomplete').steps.end?.state, 'fail')
})

test('bringing one task into the project is told apart from putting the phase together', () => {
  const joins = [...project('conflict').steps.all.values()].filter(s => s.kind === 'join')
  assert.deepEqual(joins.map(s => s.title), ['Round-trip tests', null])
})

test('the arrow keys walk the steps shown, and the steps beside them', () => {
  const { steps } = project('review-loop')
  const p = steps.phases.find(x => x.layers.length)!
  const folded = stepOrder(steps, new Set())
  assert.ok(folded.includes(phaseStepId(p.id)))
  assert.ok(!folded.includes(p.layers[0]![0]!.id))
  assert.ok(stepOrder(steps, new Set([p.id])).includes(p.layers[0]![0]!.id))
  const below = stepBeside(p, p.layers[0]![0]!.id, 'ArrowDown')
  assert.ok(p.layers[1]!.some(s => s.id === below))
  assert.equal(stepBeside(p, p.layers[0]![0]!.id, 'ArrowUp'), null)
})

test('a message lies after the phase that went on when it was sent', () => {
  const phases = [{ id: 'a', startedAt: 10 }, { id: 'b', startedAt: 20 }, { id: 'c' }]
  assert.deepEqual([5, 10, 25].map(at => phaseAt(phases, at)), [null, 'a', 'b'])
})

test('a picture is shown at the step it was taken at, whoever took it', () => {
  const { run, steps } = project('review-loop')
  const phase = run.phases[0]!
  const task = phase.tasks![0]!
  const at = placeShots(steps, [{ id: 'one', phase: phase.id, task: task.id }, { id: 'lost', phase: 'gone' }])
  assert.deepEqual([...at.values()].flat().map(s => s.id), ['one'])
  assert.equal(steps.all.get([...at.keys()][0]!)?.task, task.id)
})

test('searching a replacement assignment finds it, not its phase (f-mxxikslcy6ay)', () => {
  const graph = { runId: 'r', edges: [], nodes: [
    { id: 'assign-r2', kind: 'assign', proposal: true, phaseId: 'editor', title: 'Assign tasks', attempt: null },
    { id: 'phase-editor', kind: 'phase', phaseId: 'editor', title: 'Editor', attempt: null },
    { id: 'task', kind: 'task', phaseId: 'editor', title: 'Form', attempt: null },
  ] } as RunGraph
  assert.deepEqual(searchGraph(graph, 'Assign tasks'), ['assign-r2'])
  // In the projection it stands before the phase it is for, as a step of its own.
  const { run } = project('review-loop')
  const phase = run.phases[0]!
  const id = JSON.stringify(['assign', phase.id, null, null])
  const drawn: RunGraph = { runId: run.id, edges: [], nodes: [
    { id, kind: 'assign', proposal: true, phaseId: null, title: 'Assign tasks', attempt: null } as GraphNode,
    { id: 'phase', kind: 'phase', phaseId: phase.id, title: phase.title, attempt: null },
  ] }
  const { live } = projectRun(run, { now: null, freshness: 'local', observedAt: null })
  assert.deepEqual(findSteps(drawn, runSteps(run, drawn, live), 'assign tasks', words), [id])
})

test('a hit is a step, once, from the top down, folded or not', () => {
  const { graph, steps } = project('review-loop')
  const all = findSteps(graph, steps, 'e', words)
  const order = stepOrder(steps, new Set(steps.phases.map(p => p.id)))
  assert.deepEqual(all, order.filter(id => all.includes(id)))
  assert.ok(all.length > 2)
  // A finding is read at the review that raised it.
  const finding = graph.nodes.find(n => n.kind === 'finding')!
  assert.deepEqual(findSteps(graph, steps, finding.title!, words).map(id => steps.all.get(id)?.kind), ['review'])
  assert.deepEqual(findSteps(graph, steps, '  ', words), [])
})
