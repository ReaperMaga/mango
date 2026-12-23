import test from 'node:test'
import assert from 'node:assert/strict'
import type { Message, Thread } from '../app/types/chat.ts'
import { autoStartAllowed, canDelegate, chatAccess, chatContext, chatRun, linkedRun, orchestrationRequest } from '../app/utils/chatOrchestrator.ts'
import { firstJobLead, normalizeOrchestration, startRun, teamProblems } from '../app/utils/orchestration.ts'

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

test('a chat draft keeps permissions, a valid team, and only its original chat and project can read it', () => {
  const chat = { id: 'chat-1', title: 'Test', projectPath: '/scratch', agent: 'codex', model: 'default', effort: null, mode: 'ask' } as Thread
  const run = chatRun(chat, 'Improve the UI')
  assert.equal(run.status, 'draft')
  assert.equal(run.settings.mode, 'ask')
  assert.equal(run.settings.commit, false)
  assert.deepEqual(run.personas.map(p => p.role), ['lead', 'worker', 'reviewer'])
  assert.deepEqual(teamProblems(run), [])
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
