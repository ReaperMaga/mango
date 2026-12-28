import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runTool, serverOf, toolsProblem } from '../app/plugin-host/agentTools.ts'
import type { PluginAgentTool, PluginAgentTools } from '../app/plugin-host/types.ts'

const tool = (over: Partial<PluginAgentTool> = {}): PluginAgentTool => ({ name: 'look', description: 'Looks.', input: { type: 'object' }, run: () => 'seen', ...over })
const server = (over: Partial<PluginAgentTools> = {}): PluginAgentTools => ({ name: 'shelf', tools: [tool()], ...over })
const run = { threadId: 't', agent: 'claude' as const, projectPath: '/p', workdir: '/p/w' }

function start(over: Partial<PluginAgentTool>, waitMs = 60_000) {
  const stop = new AbortController()
  const errors: unknown[] = []
  return { stop, errors, answer: runTool({ tool: tool(over), args: { a: 1 }, run, waitMs, stop: stop.signal, onError: e => errors.push(e) }) }
}

test('what can be registered', () => {
  assert.equal(toolsProblem(server()), null)
  const bad: [string, PluginAgentTools][] = [
    ['reserved name', server({ name: 'mango-agents' })],
    ['name', server({ name: 'a b' })],
    ['no tools', server({ tools: [] })],
    ['twice', server({ tools: [tool(), tool()] })],
    ['tool name', server({ tools: [tool({ name: 'a.b' })] })],
    ['long words', server({ instructions: 'ü'.repeat(1001) })],
    ['schema', server({ tools: [tool({ input: { type: 'string' } })] })],
    ['no run', server({ tools: [tool({ run: undefined as never })] })],
  ]
  for (const [what, s] of bad) assert.equal(typeof toolsProblem(s), 'string', what)
})

test('the backend hears of a tool that changes things', () => {
  const s = serverOf(server({ tools: [tool({ readOnly: true }), tool({ name: 'put' })] }))
  assert.deepEqual(s.tools.map(t => t.readOnly), [true, false])
  assert.equal(s.title, 'shelf')
})

test('text and pictures come out in their order', async () => {
  let got: unknown
  const { answer } = start({ run: (args, call) => { got = [args, call.workdir]; return ['one', { image: new Blob([new Uint8Array([1, 2, 3])]) }, 'two'] } })
  assert.deepEqual(await answer, { content: [{ type: 'text', text: 'one' }, { type: 'image', data: 'AQID' }, { type: 'text', text: 'two' }] })
  assert.deepEqual(got, [{ a: 1 }, '/p/w'])
})

test('pictures too large are named, not sent', async () => {
  const picture = (n: number) => ({ image: new Blob([new Uint8Array(n)]) })
  const one = await start({ run: () => [picture(4_000_000), 'after'] }).answer
  assert.ok('content' in one)
  assert.match((one.content[0] as { text: string }).text, /too large/)
  const many = await start({ run: () => Array.from({ length: 5 }, () => picture(3_000_000)) }).answer
  assert.ok('content' in many)
  assert.deepEqual(many.content.map(c => c.type), ['image', 'image', 'image', 'text', 'text'])
})

test('a throw is logged and becomes an error', async () => {
  const { answer, errors } = start({ run: () => { throw new Error('no shelf') } })
  assert.deepEqual(await answer, { error: 'no shelf' })
  assert.equal(errors.length, 1)
})

test('a stopped turn ends a tool that never answers', async () => {
  let aborted = false
  const { answer, stop, errors } = start({ run: (_a, { signal }) => new Promise(() => signal.addEventListener('abort', () => { aborted = true })) })
  stop.abort('The turn was stopped.')
  assert.deepEqual(await answer, { error: 'The turn was stopped.' })
  assert.ok(aborted)
  assert.equal(errors.length, 0)
})

test('time that is over: what there is still arrives, and silence ends too', async () => {
  const partial = await start({ run: (_a, { signal }) => new Promise(done => signal.addEventListener('abort', () => done('half'))) }, 200).answer
  assert.deepEqual(partial, { content: [{ type: 'text', text: 'half' }] })
  const silent = await start({ run: () => new Promise(() => {}) }, 200).answer
  assert.match((silent as { error: string }).error, /did not finish/)
})
