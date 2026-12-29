import test from 'node:test'
import assert from 'node:assert/strict'
import type { Message } from '../app/types/chat.ts'
import { autoStartAllowed, canDelegate, chatAccess, chatContext, linkedRun, orchestrationRequest, sliceDraft, sliceRunReport } from '../app/utils/chatOrchestrator.ts'
import { demoDraft } from './fixtures/earlierRuns.ts'
import { firstJobLead, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'

test('only explicit Orchestrator requests route directly', () => {
  for (const prefix of ['/orchestrator', 'Mach ein Orchestrator', 'Bitte erstelle dafür einen Mango Orchestrator', 'Use the Mango Orchestrator', 'Запусти оркестратор']) {
    assert.equal(orchestrationRequest(prefix + ' Fix UI'), 'Fix UI')
  }
  for (const other of ['/orchestrators', '/ask codex use the orchestrator', 'Wie starte ich den Orchestrator?', 'Starte den Orchestrator nicht', 'Starte den Orchestrator bitte noch nicht!', 'Use the orchestrator?', 'Explain "use the orchestrator"', 'Mach einen OrchestratorTest']) {
    assert.equal(orchestrationRequest(other), null)
  }
})

test('access is opt-in and limited to top-level chats', () => {
  for (const v of [undefined, true, 'yes', 'AUTO']) assert.equal(chatAccess(v), 'off')
  assert.equal(chatAccess('ask'), 'ask')
  assert.equal(chatAccess('auto'), 'auto')
  assert.ok(canDelegate({}))
  assert.ok(!canDelegate({ parentId: 'p' }))
  assert.ok(!canDelegate({ callOf: 'p' }))
  assert.ok(!canDelegate({ team: { run: 'a', persona: 'b' } }))
})

test('only direct composer requests may start automatically in the project folder', () => {
  const chat = { mode: 'ask' as const }
  assert.ok(autoStartAllowed(chat, 'auto', true))
  assert.ok(!autoStartAllowed(chat, 'ask', true))
  assert.ok(!autoStartAllowed(chat, 'off', true))
  assert.ok(!autoStartAllowed(chat, 'auto', false))
  assert.ok(!autoStartAllowed({ mode: 'plan' }, 'auto', true))
  assert.ok(!autoStartAllowed({ ...chat, worktree: '/linked' }, 'auto', true))
  assert.ok(!autoStartAllowed({ ...chat, awaitingWorktree: true }, 'auto', true))
})

test('a run a chat started keeps what was said there, and only that chat in its project shows it', () => {
  const chat = { id: 'chat-1', projectPath: '/scratch' }
  const run = demoDraft(chat.projectPath)
  run.source = { kind: 'chat', id: chat.id, title: 'Test' }
  run.chatContext = 'user: previous topic\nAlways create pull requests'
  const restored = normalizeOrchestration(JSON.parse(JSON.stringify(run)))!
  assert.equal(linkedRun(chat, restored)?.id, run.id)
  assert.match(firstJobLead(restored, restored.personas[0]!), /previous topic/)
  assert.doesNotMatch(firstJobLead(restored, restored.personas[1]!), /previous topic/)
  startRun(restored)
  assert.equal(restored.policy?.pullRequests, false)
  assert.equal(linkedRun({ ...chat, projectPath: '/other' }, run), null)
  assert.equal(linkedRun({ ...chat, id: 'other' }, run), null)
})

test('goals omit tool output, credentials and history before /clear', () => {
  const msg = (text: string): Message => ({ id: text, role: 'user', parts: [{ type: 'text', text }], createdAt: 0 })
  const goal = chatContext([msg('private'), msg('/clear'), msg('Fix the sidebar\npassword: hidden')])
  assert.match(goal, /Fix the sidebar/)
  assert.doesNotMatch(goal, /private|hidden/)
  assert.equal(chatContext([]), '')
})

test('a chat starts a run of slices with its agent and permissions, and hears how far it is', () => {
  const chat = { id: 't-1', title: 'Cards', branch: 'main', agent: 'codex' as const, model: 'gpt-5.5', effort: 'high', mode: 'plan' as const }
  const draft = sliceDraft(chat, 'Pay by card\nwith a saved one', false)
  assert.equal(draft.title, 'Pay by card')
  assert.deepEqual(draft.builder, { agent: 'codex', model: 'gpt-5.5', effort: 'high' })
  assert.equal(draft.mode, 'ask', 'a run cannot only plan')
  assert.equal(sliceDraft(chat, 'x', true).mode, 'auto', 'nobody answers an approval in an environment')
  const run = { title: 'Cards', status: 'running', projectPath: '/p', source: draft.source, slices: [{ state: 'merged' }, { state: 'dropped' }, { state: 'waiting' }] } as never
  assert.equal(linkedRun({ id: 't-1', projectPath: '/p' }, run), run)
  assert.equal(linkedRun({ id: 't-2', projectPath: '/p' }, run), null)
  assert.deepEqual(JSON.parse(sliceRunReport(run, 'at work')), { title: 'Cards', status: 'running', now: 'at work', slices: 2, completed: 1, result: '' })
})
