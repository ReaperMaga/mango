import test from 'node:test'
import assert from 'node:assert/strict'
import type { Attachment, Part, Thread } from '../app/types/chat.ts'
import type { Orchestration, Phase, PhaseTask } from '../app/types/orchestration.ts'
import { askChoice, askFirst, askTarget, captureGroups, capturesOf, graphError, liveTool, matchCaptures, questionScope, reportTasks, splitPatch, taskColumns } from '../app/utils/runWorkspace.ts'
import { taskComplete, taskState } from '../app/utils/runTasks.ts'
import { demoOrchestration, statsOf } from '../app/utils/orchestration.ts'

const task = (id: string, dependsOn?: string[]): PhaseTask => ({ id, dependsOn, persona: '', title: id, brief: id, status: 'pending' })
const phases = ['Foundation', 'Credentials', 'Sign-in'].map((title, i): Phase => ({
  id: 'phase-' + i, title, goal: title, rounds: [], status: 'pending',
}))

test('phase progress, usage and task rows all wait for isolated work to integrate', () => {
  const run = demoOrchestration('/app')
  const phase = run.phases[0]!
  const row = phase.tasks![0]!
  const original = statsOf(run, []).tasks.done
  row.isolated = true
  for (const integration of ['pending', 'conflict', 'integrated'] as const) {
    row.integration = integration
    const done = integration === 'integrated'
    assert.equal(taskComplete(row), done)
    assert.equal(taskState(run, phase, row).status === 'done', done)
    assert.equal(statsOf(run, []).tasks.done, original - Number(!done))
  }
})

test('a model to ask is kept with its agent, a Claude model by its id alone', () => {
  for (const [choice, agent, model] of [['sonnet', 'claude', 'sonnet'], ['codex:gpt-6.3-astra', 'codex', 'gpt-6.3-astra'],
    ['codex:default', 'codex', 'default'], ['opencode:org/llama-5:free', 'opencode', 'org/llama-5:free']] as const) {
    assert.deepEqual(askTarget(choice), { agent, model })
    assert.equal(askChoice(agent, model), choice)
  }
})

test('until a model is chosen the first agent on this computer is asked', () => {
  const here = (...ids: string[]) => ['claude', 'codex', 'opencode'].map(id => ({ id, installed: ids.includes(id) }))
  assert.equal(askFirst(here('claude', 'codex')), 'claude')
  assert.equal(askFirst(here('codex', 'opencode')), 'codex')
  assert.equal(askFirst(here('opencode')), 'opencode')
  // Nothing is here, or Mango has not looked yet.
  assert.equal(askFirst(here()), 'claude')
  assert.equal(askFirst([]), 'claude')
})

test('the gallery counts a task report already in evidence once', () => {
  const phase = demoOrchestration('/app').phases[0]!
  const [first, second] = phase.tasks!
  assert.equal(reportTasks(phase).length, 2)
  phase.evidence = [{ id: 'report', source: 'agent', actor: first!.persona, task: first!.id, summary: first!.report!, at: 1, revision: 1 }]
  assert.deepEqual(reportTasks(phase), [second])
})

test('graph and list use the same identities and never mutate the proposal', () => {
  const tasks = [task('a'), task('b', ['a']), task('c', ['a']), task('d', ['b', 'c'])]
  const original = structuredClone(tasks)
  assert.deepEqual(taskColumns(tasks).map(column => column.map(x => x.id)), [['a'], ['b','c'], ['d']])
  assert.deepEqual(tasks, original)
  assert.equal(graphError(tasks), undefined)
  assert.equal(graphError([task('a', ['b']), task('b', ['a'])]), 'cycle')
  assert.equal(graphError([task('a', ['a'])]), 'cycle')
  assert.equal(graphError([task('a', ['b'])]), 'missing')
  assert.equal(graphError([task('a'), task('a')]), 'duplicate')
})

test('Ask uses explicit phase, all-run and missing references before the viewed phase', () => {
  assert.equal(questionScope(phases, 'What did Phase 1 do?', 'phase-2'), 'phase-0')
  assert.equal(questionScope(phases, 'Phase 99 screenshots', 'phase-2'), null)
  assert.equal(questionScope(phases, 'Этап 2', 'phase-2'), 'phase-1')
  assert.equal(questionScope(phases, 'Screenshots, Credentials', 'phase-2'), 'phase-1')
  assert.equal(questionScope(phases, 'Show all screenshots', 'phase-2'), '')
  assert.equal(questionScope(phases, 'Show screenshots', 'phase-2'), 'phase-2')
})

test('captures deduplicate report references, group sides by phase and keep missing evidence visible', () => {
  const file = (id: string): Attachment => ({ id, name: id + '.png', mime: 'image/png', path: '/attachments/' + id + '/file.png', kind: 'image', size: 12 })
  const run = { phases: structuredClone(phases) } as Orchestration
  const p = run.phases[0]!
  p.evidence = [2,1].map(n => ({ id: 'e' + n, source: 'agent', actor: 'lead', at: n, revision: n, stale: n === 1,
    summary: n === 1 ? 'Login before' : 'Login after', file: file('f' + n) }))
  p.screenshot = { file: file('f2'), caption: 'Login', round: 1 }
  run.phases[1]!.screenshot = { caption: 'Login', round: 1 }
  const shots = capturesOf(run)
  assert.equal(shots.length, 3)
  const groups = captureGroups(shots)
  assert.equal(groups.length, 2)
  assert.deepEqual(groups[0]!.map(s => s.id), ['e1','e2'])
  assert.equal(groups[0]![0]!.stale, true)
  assert.equal(groups[1]![0]!.file, undefined)
})

test('Ask filters named screens and devices, identifies missing captures and preserves older pairs', () => {
  const rows = ['Checkout phone before', 'Checkout phone after', 'Login desktop'].map((title, i) => ({
    title, group: i === 2 ? 'login' : 'checkout', phase: 'p', id: 's' + i, round: i, revision: i, file: { name: 'capture.png' } as Attachment,
  }))
  assert.deepEqual(matchCaptures(rows, 'Show checkout screenshots for mobile and desktop'), { ids: ['s0', 's1'], missing: ['desktop'] })
  assert.deepEqual(matchCaptures(rows, 'Latest phone screenshot').ids, ['s1'])
  assert.deepEqual(matchCaptures(rows, 'Screenshot round 0').ids, ['s0'])
  assert.deepEqual(matchCaptures(rows, 'Screenshots r2').ids, ['s2'])
  assert.deepEqual(matchCaptures(rows, 'Screenshot for tablet').ids, [])
})

test('activity shows only a basename or a known action, never a command or old activity', () => {
  const thread = (tool: 'edit' | 'bash', target: string) => ({
    status: 'running', messages: [{ role: 'agent', parts: [{ type: 'tool', target, tool, status: 'running' } as Part] }],
  }) as Thread
  assert.deepEqual(liveTool(thread('edit', 'C:\\work\\Login.vue')), { key: 'editing', name: 'Login.vue' })
  assert.deepEqual(liveTool(thread('edit', 'C:\\work\\.env')), { key: 'working' })
  const chat = thread('bash', 'TOKEN=private pnpm test')
  assert.deepEqual(liveTool(chat), { key: 'testing' })
  chat.messages[0]!.outcome = 'done'
  assert.equal(liveTool(chat), undefined)
  assert.equal(liveTool({ ...chat, status: 'waiting' }), undefined)
})

test('diff links only match names supplied with the snapshot, including spaces, and skip binary line counts', () => {
  const patch = ['diff --git a/file name b/file name', '--- a/file name', '+++ b/file name', '@@ -1 +1 @@', '-old', '+new',
    'diff --git a/other b/other', 'Binary files a/other and b/other differ'].join('\n')
  const result = splitPatch({ base: 'a', current: 'b', files: ['file name'], patch })
  assert.deepEqual(result.map(({ file, added, deleted }) => [file, added, deleted]), [['file name', 1, 1], [undefined, 0, 0]])
})
