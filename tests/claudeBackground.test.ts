/**
 * Claude Code's background tasks after its answer: the run stays open for them, and `wrapUp` ends it. Plain Node, a
 * fake CLI speaking stream-json.
 *
 *   node --test tests/claudeBackground.test.ts     (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AgentEvent } from '../app/agents/types.ts'
import { claudeAdapter } from '../app/agents/claude.ts'

const wait = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms))

/** A CLI that starts `npm run dev` in the background, answers, and leaves the server running. */
function serverLeftRunning() {
  const got: any[] = []
  const events: AgentEvent[] = []
  let closed = false
  let ended!: () => void
  const over = new Promise<void>(r => (ended = r))
  const run = claudeAdapter.run({
    cwd: '/p', prompt: 'build it', model: 'default', mode: 'auto', sessionId: null,
    async spawn(_args, handlers) {
      const out = (o: unknown) => setTimeout(() => handlers.onLine(JSON.stringify(o)), 0)
      return {
        async write(line) {
          const m = JSON.parse(line)
          got.push(m)
          if (m.type === 'control_request') return out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: {} } })
          if (m.type !== 'user') return
          out({ type: 'user', isReplay: true, message: m.message })
          out({ type: 'system', subtype: 'init', session_id: 's1' })
          out({ type: 'assistant', message: { id: 'a1', content: [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'npm run dev', run_in_background: true } }] } })
          out({ type: 'system', subtype: 'task_started', task_id: 'b1', tool_use_id: 'tu1', task_type: 'local_bash', description: 'npm run dev', is_backgrounded: true })
          out({ type: 'user', tool_use_result: { exitCode: 0 }, message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'Started' }] } })
          out({ type: 'assistant', message: { id: 'a2', content: [{ type: 'text', text: 'Done.' }] } })
          out({ type: 'result', subtype: 'success', session_id: 's1', result: 'Done.' })
        },
        async closeStdin() { closed = true },
        async kill() {},
      }
    },
    emit(e) { events.push(e); if (e.type === 'turn-end') ended() },
  })
  return { run, got, events, over, get closed() { return closed } }
}

test('claude: a background task left running keeps the run open after the answer; wrapUp stops it and ends done', async () => {
  const t = serverLeftRunning()
  // Before the answer it does nothing.
  t.run.wrapUp!()
  for (let i = 0; i < 200 && !t.events.some(e => e.type === 'answered'); i++) await wait(5)
  assert.ok(t.events.some(e => e.type === 'answered'))
  const tool = t.events.find(e => e.type === 'tool-end')
  assert.equal(tool?.summary, 'in background')
  assert.equal(tool?.exitCode, undefined)
  await wait(50)
  assert.equal(t.events.some(e => e.type === 'turn-end'), false)

  t.run.wrapUp!()
  await t.over
  assert.ok(t.got.some(m => m.type === 'control_request' && m.request.subtype === 'stop_task' && m.request.task_id === 'b1'))
  assert.deepEqual(t.events.find(e => e.type === 'task-end'), { type: 'task-end', id: 'b1', status: 'stopped' })
  const end = t.events.at(-1)
  assert.equal(end?.type === 'turn-end' && end.status, 'done')
  assert.ok(t.closed)
  // Once ended, a second call changes nothing.
  t.run.wrapUp!()
  assert.equal(t.events.filter(e => e.type === 'turn-end').length, 1)
})
