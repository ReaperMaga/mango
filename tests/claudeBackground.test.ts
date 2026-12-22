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
function serverLeftRunning(foreground: (object | string)[] = []) {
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
          for (const [i, result] of foreground.entries()) {
            const id = 'bash-' + i
            out({ type: 'assistant', message: { id: 'm-' + i, content: [{ type: 'tool_use', id, name: 'Bash', input: { command: 'pnpm test' } }] } })
            out({ type: 'user', tool_use_result: result, message: { role: 'user', content: [
              { type: 'tool_result', tool_use_id: id, content: typeof result === 'string' ? result : '24 passed', is_error: typeof result === 'string' },
            ] } })
          }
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

test('foreground Bash needs an unambiguous process exit, regardless of stdout or turn success', async () => {
  // Synthetic stream-json examples. A plain foreground success has no exit field and is exit 0: a failure is an error result.
  const output = { stdout: '24 passed\n', stderr: '', interrupted: false, isImage: false }
  const zero = { ...output, exitCode: 0 }
  const t = serverLeftRunning([
    zero, { ...output, exit_code: 3 }, output, { ...zero, interrupted: true }, { ...zero, timedOut: true },
    { ...zero, backgroundTaskId: 'bg' }, { ...zero, partial: true }, { ...zero, exit_code: 1 }, { ...output, exitCode: '0' },
    { ...zero, status: 'running' },
    // Claude Code's own marks for a nonzero exit it does not call an error, and results that prove nothing.
    { ...output, returnCodeInterpretation: 'No matches found' }, { ...output, hiddenRunFailure: 'tests' }, { ...output, interrupted: true },
    { ...output, timedOutAfterMs: 1000 }, { ...output, backgroundTaskId: 'bg' }, { stdout: '24 passed\n' }, '24 passed',
  ])
  for (let i = 0; i < 200 && !t.events.some(e => e.type === 'answered'); i++) await wait(5)
  t.run.wrapUp!()
  await t.over
  const codes = t.events.flatMap(e => e.type === 'tool-end' && e.id.startsWith('bash-') ? [e.exitCode] : [])
  assert.deepEqual(codes, [0, 3, 0, ...Array(14).fill(undefined)])
  assert.ok(t.events.some(e => e.type === 'tool-end' && e.exitCode === 3 && e.status === 'error'))
})

test('Claude Bash failure envelopes record only an explicit foreground nonzero exit', async () => {
  const t = serverLeftRunning(['Error: Exit code 1\nassertion failed', 'Error: Exit code 0', 'Error: Exit code 2\nInterrupted',
    'Error: Exit code 3\nCommand timed out', 'Error: command cancelled', 'Output: Error: Exit code 4'])
  for (let i = 0; i < 200 && !t.events.some(e => e.type === 'answered'); i++) await wait(5)
  t.run.wrapUp!()
  await t.over
  const codes = t.events.flatMap(e => e.type === 'tool-end' && e.id.startsWith('bash-') ? [e.exitCode] : [])
  assert.deepEqual(codes, [1, undefined, undefined, undefined, undefined, undefined])
})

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
