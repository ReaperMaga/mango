/**
 * The screenshot tool of environments with a desktop (`app/agents/screen.ts`): when a run gets it, how each CLI is
 * told, and the MCP server itself (`claude-plugins/screenshot/bin/mango-screenshot --mcp`) spoken to over a pipe.
 */
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claudeMcp, codexMcp, opencodeMcp } from '../app/agents/mcp.ts'
import { SCREEN_LAUNCHER, screenFinder, screenServer } from '../app/agents/screen.ts'

test('an environment is asked once in a while, each on its own; a failed look is no answer', async () => {
  let time = 0
  let asked = 0
  const find = screenFinder(() => time)
  const has = (answer: boolean) => async () => { asked++; return answer }
  assert.deepEqual(await find('h/a', has(true)), screenServer())
  assert.deepEqual(await find('h/a', has(false)), screenServer())
  assert.equal(await find('h/b', has(false)), undefined)
  assert.equal(asked, 2)
  // A desktop installed meanwhile is found.
  time += 6 * 60_000
  assert.deepEqual(await find('h/b', has(true)), screenServer())
  assert.equal(asked, 3)
  assert.equal(await find('h/c', async () => { throw new Error('offline') }), undefined)
  assert.deepEqual(await find('h/c', has(true)), screenServer())
})

test('every CLI is told about it, and Claude Code need not ask before a picture', () => {
  const { args } = claudeMcp([screenServer()])
  assert.deepEqual(JSON.parse(args[1]!), { mcpServers: { 'mango-screen': { type: 'stdio', command: SCREEN_LAUNCHER, args: [] } } })
  assert.deepEqual(args.slice(2), ['--allowedTools', 'mcp__mango-screen__screenshot'])
  assert.deepEqual(codexMcp([screenServer()]).args, ['-c', `mcp_servers.mango-screen={ command = "${SCREEN_LAUNCHER}", args = [] }`])
  assert.deepEqual(opencodeMcp([screenServer()]), [{ name: 'mango-screen', command: SCREEN_LAUNCHER, args: [], env: [] }])
})

const python = spawnSync('python3', ['--version']).status === 0

test('the server answers what a client asks, and a capture that fails is the tool\'s answer', { skip: !python && 'needs python3' }, () => {
  const script = new URL('../claude-plugins/screenshot/bin/mango-screenshot', import.meta.url).pathname
  const lines = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {} } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 'two', method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'screenshot', arguments: { window: 'no such window' } } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'other' } },
    { jsonrpc: '2.0', id: 5, method: 'resources/list' },
  ].map(m => JSON.stringify(m))
  const r = spawnSync('python3', [script, '--mcp'], { input: [lines[0], 'not json', ...lines.slice(1), ''].join('\n'), encoding: 'utf8', timeout: 60_000 })
  assert.equal(r.status, 0, r.stderr)
  const [init, junk, list, call, unknown, method, ...rest] = r.stdout.trim().split('\n').map(l => JSON.parse(l))
  assert.deepEqual(rest, [])
  assert.equal(init.result.protocolVersion, '2025-03-26')
  assert.deepEqual([junk.id, junk.error.code], [null, -32700])
  assert.equal(list.id, 'two')
  // The name `screenServer` lets through, marked read-only so Codex does not ask either.
  assert.deepEqual(list.result.tools.map((t: any) => [t.name, t.annotations.readOnlyHint]), [['screenshot', true]])
  assert.equal(call.result.isError, true)
  assert.match(call.result.content[0].text, /^Screenshot failed: /)
  assert.equal(unknown.error.code, -32602)
  assert.equal(method.error.code, -32601)
})
