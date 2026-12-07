/**
 * Pictures in a tool's result reach the tool's row: as the API's image blocks (an MCP server's
 * screenshot, a Read image file) and as MCP's own blocks (a Claude Code plugin's tool may answer with them).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AgentEvent, AgentRunOptions } from '../app/agents/types.ts'
import { claudeAdapter } from '../app/agents/claude.ts'

/** Claude Code answering one turn with a screenshot tool call whose result holds `content`. */
function cliAnswering(content: unknown[]): AgentRunOptions['spawn'] {
  return async (_args, handlers) => {
    const out = (o: unknown) => handlers.onLine(JSON.stringify(o))
    return {
      async write(line) {
        const m = JSON.parse(line)
        if (m.type === 'control_request') {
          out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: {} } })
          return
        }
        if (m.type !== 'user') return
        out({ type: 'system', subtype: 'init', session_id: 's1' })
        out({ type: 'user', isReplay: true, uuid: 'u0', message: m.message })
        out({ type: 'assistant', uuid: 'a1', message: { id: 'm1', content: [{ type: 'tool_use', id: 'shot1', name: 'mcp__screenshot__Screenshot', input: { window: 'Unity' } }] } })
        out({ type: 'user', uuid: 'u1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'shot1', content }] } })
        out({ type: 'assistant', uuid: 'a2', message: { id: 'm2', content: [{ type: 'text', text: 'Here it is.' }] } })
        out({ type: 'result', subtype: 'success', session_id: 's1', usage: { input_tokens: 1, output_tokens: 1 } })
      },
      async closeStdin() { handlers.onExit?.(0) },
      async kill() {},
    }
  }
}

function turn(content: unknown[]) {
  return new Promise<AgentEvent[]>((resolve) => {
    const events: AgentEvent[] = []
    claudeAdapter.run({
      cwd: '/p', prompt: 'take a screenshot', model: 'default', mode: 'ask', sessionId: null, spawn: cliAnswering(content),
      emit(e) { events.push(e); if (e.type === 'turn-end') setTimeout(() => resolve(events), 0) },
    })
  })
}

const ended = (events: AgentEvent[]) => events.find((e): e is Extract<AgentEvent, { type: 'tool-end' }> => e.type === 'tool-end' && e.id === 'shot1')

test('the API\'s image blocks reach the row, the text beside them its output', async () => {
  const end = ended(await turn([
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0K' } },
    { type: 'text', text: 'Screenshot of the window "Unity" (1600x900), saved as /tmp/screenshots/a.png' },
  ]))
  assert.deepEqual(end?.images, [{ mime: 'image/png', data: 'iVBORw0K' }])
  assert.match(end?.output ?? '', /saved as \/tmp\/screenshots\/a\.png/)
})

test('MCP\'s own image blocks reach it too; anything else that calls itself an image does not', async () => {
  const end = ended(await turn([
    { type: 'image', data: '/9j/4AAQ', mimeType: 'image/jpeg' },
    { type: 'image', data: 'PHN2Zz4=', mimeType: 'text/html' },
    { type: 'image', source: { type: 'url', url: 'https://example.com/a.png' } },
  ]))
  assert.deepEqual(end?.images, [{ mime: 'image/jpeg', data: '/9j/4AAQ' }])
})
