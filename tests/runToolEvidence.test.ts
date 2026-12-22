/**
 * Tool completion facts: the explicit exit, its finality and a measured duration go from an adapter's protocol through
 * the coordinator's turn reducer (`app/coordinator/turn.ts`) into the chat. A missing exit stays unknown, never zero.
 * Codex is driven with a recorded app-server protocol; no real CLI runs (real-CLI behaviour is unverified here).
 *
 *   node --test tests/runToolEvidence.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AgentEvent, AgentTransport, SpawnHandlers } from '../app/agents/types.ts'
import type { Message, Thread } from '../app/types/chat.ts'
import { codexAdapter } from '../app/agents/codex.ts'
import { startTurn } from '../app/coordinator/turn.ts'
import { observedChecks } from '../app/utils/runInbox.ts'

const MAIN = 'thr_main'

/** Codex's app-server answering one turn with the given command items. */
function codexTurn(items: object[]): Promise<AgentEvent[]> {
  const events: AgentEvent[] = []
  let handlers: SpawnHandlers = { onLine() {} }
  const send = (v: object) => setTimeout(() => handlers.onLine(JSON.stringify(v)), 0)
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(events), 5000)
    codexAdapter.run({
      cwd: '/p', prompt: 'hi', model: 'default', mode: 'ask', sessionId: null,
      async spawn(_args, h): Promise<AgentTransport> {
        handlers = h
        return {
          async write(line) {
            const m = JSON.parse(line)
            if (m.method === 'initialize') send({ id: m.id, result: {} })
            else if (m.method === 'account/read') send({ id: m.id, result: { account: { type: 'chatgpt' }, requiresOpenaiAuth: true } })
            else if (m.method === 'thread/start') send({ id: m.id, result: { thread: { id: MAIN } } })
            else if (m.method === 'turn/start') {
              send({ id: m.id, result: { turn: { id: 'turn_1' } } })
              send({ method: 'turn/started', params: { threadId: MAIN, turn: { id: 'turn_1' } } })
              for (const item of items) {
                send({ method: 'item/started', params: { threadId: MAIN, turnId: 'turn_1', item: { ...item, status: 'inProgress', exitCode: null, durationMs: null }, startedAtMs: 1 } })
                send({ method: 'item/completed', params: { threadId: MAIN, turnId: 'turn_1', item, completedAtMs: 2 } })
              }
              send({ method: 'turn/completed', params: { threadId: MAIN, turn: { id: 'turn_1', status: 'completed' } } })
            } else if (m.id !== undefined) send({ id: m.id, result: {} })
          },
          async closeStdin() { setTimeout(() => handlers.onExit?.(0), 0) },
          async kill() { setTimeout(() => handlers.onExit?.(137), 0) },
        }
      },
      emit(e) {
        events.push(e)
        if (e.type === 'turn-end') { clearTimeout(timer); setTimeout(() => resolve(events), 20) }
      },
    })
  })
}

const command = (id: string, status: string, exitCode: number | null, durationMs: number | null) => ({
  type: 'commandExecution', id, command: 'pnpm test', cwd: '/p', status, exitCode, aggregatedOutput: 'out', durationMs,
  commandActions: [], processId: null, source: 'agent', pluginId: null, scriptPath: null,
})

test('codex: the exit, its finality and the measured duration reach tool-end; a missing exit stays unknown', async () => {
  const events = await codexTurn([
    command('ok', 'completed', 0, 1234),
    command('bad', 'failed', 2, 50),
    command('lost', 'failed', null, null),
  ])
  const end = (id: string) => events.find(e => e.type === 'tool-end' && e.id === id) as Extract<AgentEvent, { type: 'tool-end' }>
  assert.deepEqual([end('ok').exitCode, end('ok').final, end('ok').durationMs], [0, true, 1234])
  assert.deepEqual([end('bad').exitCode, end('bad').final, end('bad').status], [2, true, 'error'])
  assert.equal(end('lost').exitCode, undefined)
  assert.equal(end('lost').final, undefined)
  assert.equal(end('lost').durationMs, undefined)
})

function reduce(events: AgentEvent[]): Message[] {
  const t = { id: 't', projectPath: '/p', title: 'x', agent: 'codex', model: 'default', mode: 'auto', effort: null, status: 'working', messages: [], createdAt: 0, updatedAt: 0, seen: true, branch: null } as unknown as Thread
  const turn = startTurn(t, { changed() {}, approval() {}, question() {} })
  for (const e of events) turn.emit(e)
  return t.messages
}

test('the coordinator reducer keeps the facts and invents none', () => {
  const messages = reduce([
    { type: 'tool-start', id: 'a', tool: 'bash', target: 'pnpm test' },
    { type: 'tool-end', id: 'a', status: 'ok', exitCode: 0, final: true, durationMs: 900 },
    { type: 'tool-start', id: 'b', tool: 'bash', target: 'pnpm test' },
    { type: 'tool-end', id: 'b', status: 'ok', summary: 'in background' },
    { type: 'turn-end', status: 'done' },
  ])
  const tools = messages.flatMap(m => m.parts).filter(p => p.type === 'tool')
  assert.deepEqual(tools.map(p => p.type === 'tool' && [p.exitCode, p.final, p.durationMs]), [[0, true, 900], [undefined, undefined, undefined]])
})

test('observed checks keep the measured duration and the tool call; without an explicit exit there is no check', () => {
  const turn = (part: object): Message[] => [{ id: 'm', role: 'agent', createdAt: 0, parts: [{ type: 'tool', id: 'x', tool: 'bash', target: 'pnpm test', status: 'ok', ...part }] }] as Message[]
  assert.deepEqual(observedChecks(undefined, turn({ exitCode: 0, final: true, durationMs: 5 })).map(c => [c.exit, c.durationMs, c.tool]), [[0, 5, 'x']])
  // Older chats kept no finality: their adapters only ever recorded a foreground exit.
  assert.equal(observedChecks(undefined, turn({ exitCode: 0 })).length, 1)
  assert.equal(observedChecks(undefined, turn({})).length, 0)
  assert.equal(observedChecks(undefined, turn({ summary: 'in background' })).length, 0)
})
