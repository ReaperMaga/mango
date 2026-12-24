import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { Orchestration, Persona, Phase, PhaseTask } from '../app/types/orchestration.ts'
import { graphNodeId } from '../app/types/runGraph.ts'
import { DEFAULT_SETTINGS } from '../app/utils/orchestration.ts'
import { projectRun, taskWait } from '../app/utils/runGraph.ts'

const T = 1_700_000_000_000
const persona = (id: string, role: Persona['role']): Persona => ({ id, name: id, role, focus: '', brief: '', agent: 'claude', model: 'sonnet' })
const task = (id: string, extra: Partial<PhaseTask> = {}): PhaseTask =>
  ({ id, key: id, persona: '', title: 'Task ' + id, brief: 'Do ' + id, status: 'pending', dependsOn: [], writes: ['src/' + id + '.ts'], ...extra })
const run = (tasks: PhaseTask[]): Orchestration => ({
  format: 2, id: 'r', projectPath: '/p', title: 'T', goal: 'G', status: 'running', planned: true, checks: 0, chats: {}, events: [],
  personas: [persona('lead', 'lead'), persona('w1', 'worker'), persona('w2', 'worker'), persona('w3', 'worker')],
  settings: { ...DEFAULT_SETTINGS, workspace: 'shared' },
  phases: [{ id: 'p', title: 'P', goal: 'G', status: 'working', rounds: [], tasks } as Phase],
  createdAt: T, updatedAt: T, startedAt: T, activeMs: 0,
})

test('a waiting task names its reason and the task holding the file, resource or prerequisite', () => {
  const o = run([
    task('a', { persona: 'w1', status: 'working', startedAt: T, writes: ['src/shared.ts'], resources: ['database'] }),
    task('files', { writes: ['src/shared.ts'] }),
    task('db', { writes: ['src/db.ts'], resources: ['database'] }),
    task('after', { writes: ['src/after.ts'], dependsOn: ['a'] }),
  ])
  const p = o.phases[0]!
  const wait = (id: string) => taskWait(o, p, p.tasks!.find(t => t.id === id)!)
  assert.deepEqual(wait('files'), { key: 'waitFiles', holder: { phase: 'p', task: 'a', title: 'Task a' }, label: 'src/shared.ts' })
  assert.deepEqual(wait('db'), { key: 'waitResource', holder: { phase: 'p', task: 'a', title: 'Task a' }, label: 'database' })
  assert.deepEqual(wait('after'), { key: 'waitDependency', holder: { phase: 'p', task: 'a', title: 'Task a' }, label: null })
  assert.equal(wait('a'), null, 'a working task does not wait')
  // The graph agrees about the holder.
  const { live } = projectRun(o, { now: T, freshness: 'local', observedAt: T })
  const reason = live.nodes.get(graphNodeId('task', 'p', 'files', null))?.reason
  assert.ok(reason && reason.code === 'file' && reason.heldByNodeId === graphNodeId('task', 'p', 'a', null))
})

test('a held label is scrubbed like graph text', () => {
  const o = run([
    task('a', { persona: 'w1', status: 'working', startedAt: T, resources: ['db password=CANARY'] }),
    task('b', { resources: ['db password=CANARY'] }),
  ])
  const p = o.phases[0]!
  assert.doesNotMatch(JSON.stringify(taskWait(o, p, p.tasks![1]!)), /CANARY/)
})

test('task details show the translated wait and link the holding task', () => {
  const src = readFileSync(new URL('../app/components/orchestrator/OrchestratorStepPanel.vue', import.meta.url), 'utf8')
  assert.match(src, /stepWait\(run\.value, facts\.value, props\.step, lookup\)/)
  assert.match(readFileSync(new URL('../app/utils/runStepDetail.ts', import.meta.url), 'utf8'), /taskWait\(run, phase, task\)/)
  assert.match(src, /@click="selectTask\(run, steps, wait\.holder\.task\)"/)
  for (const key of ['waitWorker', 'heldDependency', 'heldFiles', 'heldFilesOverlap', 'heldResource', 'heldResourceAny']) {
    assert.match(readFileSync(new URL('../app/i18n/messages/runUI.ts', import.meta.url), 'utf8'), new RegExp(`\\b${key}: \\[`))
  }
})
