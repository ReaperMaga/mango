import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import { scopeOf } from '../app/utils/runGraphLinks.ts'
import { frameOf, keyboardNeighbor } from '../app/utils/runGraphCanvas.ts'
import { layoutRun } from '../app/utils/runGraphLayout.ts'
import { navigationGraph, createGraphCameras, graphRoute, shouldShowPendingPlan } from '../app/utils/runGraphNavigation.ts'
import { initialViewport, shownAs } from '../app/utils/runGraphViewport.ts'
import { searchGraph } from '../app/utils/runGraphTraversal.ts'

const run = {
  id: 'run', projectPath: '/project', chats: { reader: 'chat' },
  phases: [{ id: 'phase', tasks: [{ id: 'task' }] }, { id: 'other' }],
  decisions: [
    { id: 'first', kind: 'plan', status: 'pending' },
    { id: 'second', kind: 'question', phase: 'phase', status: 'pending' },
    { id: 'old', kind: 'question', status: 'answered' },
    { id: 'gone', kind: 'question', status: 'cancelled', phase: 'deleted' },
  ],
} as Orchestration

test('chat ownership requires an exact mapping, run, persona and project', () => {
  const target = { view: 'chat', personaId: 'reader' } as const
  const chat = { id: 'chat', team: { run: 'run', persona: 'reader' }, projectPath: '/project' }
  assert.deepEqual(graphRoute(run, target, id => id === chat.id ? chat : null), { kind: 'chat', id: chat.id })
  for (const other of [null, { ...chat, id: 'other' }, { ...chat, team: undefined },
    { ...chat, projectPath: '/Project' }, { ...chat, team: { ...chat.team, run: 'other' } },
    { ...chat, team: { ...chat.team, persona: 'writer' } }]) {
    assert.deepEqual(graphRoute(run, target, () => other), { kind: 'unavailable' })
  }
  assert.deepEqual(graphRoute({ ...run, chats: {} }, target, () => chat), { kind: 'unavailable' })
})

test('links preserve the exact pending question and answered detail, archives never open the inbox', () => {
  const decision = (decisionId: string, archived?: true) =>
    graphRoute({ ...run, archived }, { view: 'decision', decisionId }, () => null)
  assert.deepEqual(decision('second'), { kind: 'inbox', decisionId: 'second' })
  assert.deepEqual(decision('first', true), { kind: 'workspace', location: { view: 'plan', phase: undefined } })
  assert.deepEqual(decision('second', true), { kind: 'workspace', location: { view: 'results', phase: 'phase' } })
  for (const archived of [undefined, true] as const) {
    assert.deepEqual(decision('old', archived), { kind: 'workspace', location: { view: 'overview' }, decisionId: 'old' })
  }
  assert.equal(decision('missing'), null)
  assert.equal(decision('gone'), null)
})

test('workspace targets must still exist in the requested phase', () => {
  const target = { view: 'tasks', phase: 'phase', task: 'task' } as const
  const none = () => null
  assert.deepEqual(graphRoute(run, target, none), { kind: 'workspace', location: target })
  assert.equal(graphRoute(run, { ...target, task: 'deleted' }, none), null)
  assert.equal(graphRoute(run, { ...target, phase: 'other' }, none), null)
  assert.equal(graphRoute(run, { view: 'changes', phase: 'deleted' }, none), null)
  assert.equal(graphRoute(run, { view: 'changes', task: 'task' }, none), null)
  assert.deepEqual(graphRoute(run, { view: 'results' }, none), { kind: 'workspace', location: { view: 'overview' } })
})

test('a pending plan cannot pull someone out of Graph or their selected phase', () => {
  assert.equal(shouldShowPendingPlan('new', { view: 'graph' }), false)
  assert.equal(shouldShowPendingPlan('new', { view: 'plan' }), false)
  assert.equal(shouldShowPendingPlan('new', { view: 'tasks', phase: 'phase' }), false)
  assert.equal(shouldShowPendingPlan(undefined, { view: 'tasks' }), false)
  assert.equal(shouldShowPendingPlan('new', { view: 'tasks' }), true)
})

test('camera memory isolates panes, projects and runs and keeps the twelve most recently used', () => {
  const camera = createGraphCameras()
  const first = initialViewport(['phase'])
  camera('0', run, first)
  assert.equal(camera('1', run), undefined)
  assert.equal(camera('0', { ...run, id: 'other' }), undefined)
  assert.equal(camera('0', { ...run, projectPath: '/other' }), undefined)
  for (let i = 1; i < 12; i++) camera(String(i), run, initialViewport())
  assert.equal(camera('0', run), first)
  camera('12', run, initialViewport())
  assert.equal(camera('1', run), undefined)
  assert.equal(camera('0', run), first)
  for (let i = 2; i <= 12; i++) assert.ok(camera(String(i), run))
})

test('proposal keeps its identity outside the inspector group and keyboard frame', () => {
  const source = { runId: 'r', edges: [], nodes: [
    { id: 'proposal', kind: 'assign', proposal: true, phaseId: 'p', title: null, attempt: null },
    { id: 'phase', kind: 'phase', phaseId: 'p', title: null, attempt: null },
    { id: 'task', kind: 'task', phaseId: 'p', title: null, attempt: null },
  ] } as const
  const graph = navigationGraph(source)
  const layout = layoutRun(graph, ['p'])
  assert.deepEqual([...scopeOf(graph, 'phase')], ['phase', 'task'])
  assert.equal(frameOf(graph, layout, ['p'], 'proposal'), null)
  assert.equal(keyboardNeighbor(graph, layout, ['p'], 'phase', 'down', 'proposal'), 'task')
  assert.equal(source.nodes[0].phaseId, 'p')
  assert.equal(navigationGraph(source), graph, 'clock updates keep structural identity')
  assert.equal(navigationGraph(graph), graph)
})

test('searching a replacement assignment selects it, not its collapsed phase (f-mxxikslcy6ay)', () => {
  const graph = navigationGraph({ runId: 'r', edges: [], nodes: [
    { id: 'assign-r2', kind: 'assign', proposal: true, phaseId: 'editor', title: 'Assign tasks', attempt: null },
    { id: 'phase-editor', kind: 'phase', phaseId: 'editor', title: 'Editor', attempt: null },
    { id: 'task', kind: 'task', phaseId: 'editor', title: 'Form', attempt: null },
  ] } as never)
  const hits = searchGraph(graph, 'Assign tasks')
  assert.deepEqual(hits, ['assign-r2'])
  assert.equal(shownAs(graph, [], 'assign-r2'), 'assign-r2')
  assert.ok(![...scopeOf(graph, 'phase-editor')].includes('assign-r2'))
})
