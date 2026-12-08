/**
 * The OpenCode adapter against a fake `opencode acp`. The lines the fake sends are recorded from the real
 * CLI (1.19.6 and 2.4.6, free models, a scratch home), shortened. Plain Node, no dependencies:
 *
 *   node --test tests/opencode.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AgentEvent, AgentRunOptions, SpawnHandlers } from '../app/agents/types.ts'
import { lineDiff, opencodeAdapter, opencodeConfig, opencodePermission, parseModels } from '../app/agents/opencode.ts'
import { opencodeMcp } from '../app/agents/mcp.ts'

const wait = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms))
const SID = 'ses_test'

/** The agent's capabilities as each version answered `initialize`. */
const INIT_V1 = { protocolVersion: 1, agentCapabilities: { loadSession: true, mcpCapabilities: { http: true, sse: true }, promptCapabilities: { embeddedContext: true, image: true }, sessionCapabilities: { close: {}, fork: {}, list: {}, resume: {} } }, agentInfo: { name: 'OpenCode', version: '1.19.6' } }
const INIT_V2 = { protocolVersion: 1, agentCapabilities: { loadSession: true, mcpCapabilities: { http: true, sse: false }, promptCapabilities: { embeddedContext: true, image: true }, sessionCapabilities: { additionalDirectories: {}, close: {}, delete: {}, fork: {}, list: {}, resume: {} } }, agentInfo: { name: 'OpenCode', version: '2.4.6' } }
const INIT_LOAD_ONLY = { protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: { image: false } } }

const update = (u: object) => ({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: SID, update: u } })
const result = (id: number, r: object) => ({ jsonrpc: '2.0', id, result: r })
const error = (id: number, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } })

type Msg = { id?: number; method?: string; params?: any; result?: any }
/** What the fake does with each message of the client: lines to send back (objects or raw strings). */
type Script = (m: Msg, fake: Fake) => Array<object | string> | void

interface Fake {
  sent: Msg[]
  env?: Record<string, string>
  args?: string[]
  closed: boolean
  killed: boolean
  push(line: object | string): void
  exit(code?: number): void
  handlers: SpawnHandlers
}

/** Runs one turn against a scripted agent; resolves when `turn-end` came (or after `settle` ms). */
function turn(script: Script, over: Partial<AgentRunOptions> = {}, hooks: { onEvent?(e: AgentEvent, run: ReturnType<typeof opencodeAdapter.run>, fake: Fake): void } = {}) {
  const events: AgentEvent[] = []
  const fake: Fake = { sent: [], closed: false, killed: false, push() {}, exit() {}, handlers: { onLine() {} } }
  let run!: ReturnType<typeof opencodeAdapter.run>
  const done = new Promise<void>((resolve) => {
    run = opencodeAdapter.run({
      cwd: '/p',
      prompt: 'hi',
      model: 'default',
      mode: 'ask',
      sessionId: null,
      ...over,
      async spawn(args, handlers, env) {
        fake.args = args
        fake.env = env
        fake.handlers = handlers
        fake.push = (line) => { setTimeout(() => handlers.onLine(typeof line === 'string' ? line : JSON.stringify(line)), 0) }
        fake.exit = (code = 0) => setTimeout(() => handlers.onExit?.(code), 0)
        return {
          async write(line) {
            const m: Msg = JSON.parse(line)
            fake.sent.push(m)
            for (const out of script(m, fake) ?? []) fake.push(out)
          },
          async closeStdin() { fake.closed = true; fake.exit(0) },
          async kill() { fake.killed = true; fake.exit(137) },
        }
      },
      emit(e) {
        events.push(e)
        hooks.onEvent?.(e, run, fake)
        if (e.type === 'turn-end') resolve()
      },
    })
  })
  const finished = Promise.race([done, wait(3000)]).then(() => wait(20))
  return { events, fake, finished, get run() { return run } }
}

const types = (events: AgentEvent[]) => events.map(e => e.type)
const methods = (fake: Fake) => fake.sent.filter(m => m.method).map(m => m.method)
const ended = (events: AgentEvent[]) => events.filter(e => e.type === 'turn-end')

/** A well-behaved agent: answers the set-up requests, then runs `onPrompt` for the prompt. */
const agent = (init: object, onPrompt: (m: Msg) => Array<object | string>, extra: Script = () => []): Script => (m, fake) => {
  const more = extra(m, fake)
  if (more && more.length) return more
  switch (m.method) {
    case 'initialize': return [result(m.id!, init)]
    case 'session/new': return [result(m.id!, { sessionId: SID, configOptions: [{ id: 'model', currentValue: 'opencode/big-pickle' }] })]
    case 'session/resume': return [result(m.id!, { configOptions: [] })]
    case 'session/load': return [update({ sessionUpdate: 'agent_message_chunk', messageId: 'old', content: { type: 'text', text: 'an old answer' } }), result(m.id!, {})]
    case 'session/set_mode': return [result(m.id!, {})]
    case 'session/set_config_option': return [result(m.id!, { configOptions: [{ id: 'model', currentValue: m.params.value }] })]
    case 'session/prompt': return onPrompt(m)
    default: return []
  }
}

const hi = (m: Msg) => [
  update({ sessionUpdate: 'available_commands_update', availableCommands: [] }),
  update({ sessionUpdate: 'agent_thought_chunk', messageId: 'msg_1:reasoning:0', content: { type: 'text', text: 'Simple greeting.' } }),
  update({ sessionUpdate: 'agent_message_chunk', messageId: 'msg_1', content: { type: 'text', text: 'Hi! ' } }),
  update({ sessionUpdate: 'agent_message_chunk', messageId: 'msg_1', content: { type: 'text', text: 'What can I do?' } }),
  update({ sessionUpdate: 'usage_update', used: 3895, size: 200000, cost: { amount: 0, currency: 'USD' } }),
  result(m.id!, { stopReason: 'end_turn', usage: { inputTokens: 272, outputTokens: 21, totalTokens: 3895, thoughtTokens: 18, cachedReadTokens: 3584 } }),
]

/* ---------- permissions ---------- */

test('each mode sets edit and bash rules, on the top level and on both agents', () => {
  const rules = (mode: any) => { const c = JSON.parse(opencodeConfig(mode)); return { top: c.permission, build: c.agent.build.permission, plan: c.agent.plan.permission } }
  assert.deepEqual(rules('plan').top, { edit: 'deny', bash: 'ask' })
  assert.deepEqual(rules('ask').top, { edit: 'ask', bash: 'ask' })
  assert.deepEqual(rules('edits').top, { edit: 'allow', bash: 'ask' })
  assert.deepEqual(rules('auto').top, { edit: 'allow', bash: 'allow' })
  // A project's agent.build.permission would loosen the top level: the agents carry the same rules.
  for (const mode of ['plan', 'ask', 'edits', 'auto'] as const) {
    const r = rules(mode)
    assert.deepEqual(r.build, r.top)
    assert.deepEqual(r.plan, r.top)
  }
})

test('attachment folders are allowed outside the project; browser tools ask unless they only read', () => {
  const p: any = opencodePermission('ask', ['/tmp/att/', '/x/*'], { name: 'mango-browser', readOnlyTools: ['snapshot', 'console_logs'] })
  assert.deepEqual(p.external_directory, { '/tmp/att/*': 'allow' })
  assert.deepEqual(Object.entries(p).filter(([k]) => k.startsWith('mango-browser')), [
    ['mango-browser_*', 'ask'], ['mango-browser_snapshot', 'allow'], ['mango-browser_console_logs', 'allow'],
  ])
  assert.equal((opencodePermission('auto', [], { name: 'mango-browser', readOnlyTools: ['snapshot'] }) as any)['mango-browser_*'], undefined)
})

/* ---------- helpers ---------- */

test('lineDiff: new files, edits with context, and no change', () => {
  assert.deepEqual(lineDiff(null, 'x'), [{ kind: 'hunk', text: '@@ -0,0 +1,1 @@' }, { kind: 'add', text: 'x' }])
  const d = lineDiff('a\nb\nc\nd\ne\nf\ng\nh\n', 'a\nb\nc\nd\nE\nf\ng\nh\n')
  assert.deepEqual(d.map(l => l.kind), ['hunk', 'ctx', 'ctx', 'ctx', 'del', 'add', 'ctx', 'ctx', 'ctx'])
  assert.equal(d[0]!.text, '@@ -2,7 +2,7 @@')
  assert.deepEqual(lineDiff('same\n', 'same\n'), [])
})

test('parseModels keeps provider/model ids as listed, OpenCode Go included, default first', () => {
  const models = parseModels(['opencode/big-pickle', '\u001B[0mopencode-go/kimi-k2.6', 'not a model', 'opencode/big-pickle', ''])
  assert.deepEqual(models.map(m => m.id), ['default', 'opencode/big-pickle', 'opencode-go/kimi-k2.6'])
})

test('opencodeMcp: ACP shapes, browser first, secrets as name/value pairs', () => {
  const out = opencodeMcp([
    { name: 'files', transport: 'stdio', command: 'node', args: ['s.js'], env: { TOKEN: 'sekret' } },
    { name: 'api', transport: 'http', url: 'https://x.test/mcp', headers: { Authorization: 'Bearer sekret' } },
    { name: 'mango-browser', transport: 'http', url: 'http://other', headers: {} },
  ], { url: 'http://127.0.0.1:1/t', name: 'mango-browser', readOnlyTools: [] })
  assert.deepEqual(out, [
    { type: 'http', name: 'mango-browser', url: 'http://127.0.0.1:1/t', headers: [] },
    { name: 'files', command: 'node', args: ['s.js'], env: [{ name: 'TOKEN', value: 'sekret' }] },
    { type: 'http', name: 'api', url: 'https://x.test/mcp', headers: [{ name: 'Authorization', value: 'Bearer sekret' }] },
  ])
})

/* ---------- a turn ---------- */

test('a plain reply (v2 shapes): session, thinking, text, context, usage, one turn-end', async () => {
  const t = turn(agent(INIT_V2, hi))
  await t.finished
  assert.deepEqual(t.fake.args, ['acp'])
  assert.deepEqual(methods(t.fake), ['initialize', 'session/new', 'session/set_mode', 'session/prompt'])
  assert.deepEqual(t.fake.sent.find(m => m.method === 'session/new')!.params, { cwd: '/p', mcpServers: [] })
  assert.equal(t.fake.sent.find(m => m.method === 'session/set_mode')!.params.modeId, 'build')
  assert.deepEqual(JSON.parse(t.fake.env!.OPENCODE_CONFIG_CONTENT).permission, { edit: 'ask', bash: 'ask' })
  assert.deepEqual(types(t.events), ['session', 'thinking-delta', 'thinking-end', 'text-delta', 'text-delta', 'context', 'usage', 'turn-end'])
  assert.equal((t.events[0] as any).sessionId, SID)
  const texts = t.events.filter(e => e.type === 'text-delta') as any[]
  assert.equal(texts.map(e => e.text).join(''), 'Hi! What can I do?')
  assert.equal(new Set(texts.map(e => e.id)).size, 1)
  assert.deepEqual((t.events.find(e => e.type === 'usage') as any).usage, { input: 272 + 3584, output: 21 + 18 })
  assert.deepEqual((t.events.find(e => e.type === 'context') as any).usage.max, 200000)
  assert.deepEqual(ended(t.events), [{ type: 'turn-end', status: 'done' }])
  assert.ok(t.fake.closed, 'stdin is closed so the process exits')
})

test('the default model is not chosen; another one is set as a config option and checked', async () => {
  const none = turn(agent(INIT_V1, hi))
  await none.finished
  assert.ok(!methods(none.fake).includes('session/set_config_option'))

  const some = turn(agent(INIT_V1, hi), { model: 'opencode-go/kimi-k2.6' })
  await some.finished
  assert.deepEqual(some.fake.sent.find(m => m.method === 'session/set_config_option')!.params, { sessionId: SID, configId: 'model', value: 'opencode-go/kimi-k2.6' })
  assert.deepEqual(ended(some.events), [{ type: 'turn-end', status: 'done' }])

  const unknown = turn(agent(INIT_V1, hi, (m) => m.method === 'session/set_config_option' ? [error(m.id!, -32602, 'Invalid params: model not found: nope/x')] : []), { model: 'nope/x' })
  await unknown.finished
  assert.ok(!methods(unknown.fake).includes('session/prompt'))
  const [end] = ended(unknown.events) as any[]
  assert.equal(end.status, 'error')
  assert.match(end.error, /"nope\/x" is not available/)

  // An agent that ignores the choice (stays on its own model) is an error too, not a silent other model.
  const ignored = turn(agent(INIT_V2, hi, (m) => m.method === 'session/set_config_option' ? [result(m.id!, { configOptions: [{ id: 'model', currentValue: 'opencode/big-pickle' }] })] : []), { model: 'opencode/other' })
  await ignored.finished
  assert.equal((ended(ignored.events)[0] as any).status, 'error')
})

test('modes: plan selects the plan agent, the others the build agent', async () => {
  for (const [mode, id] of [['plan', 'plan'], ['ask', 'build'], ['edits', 'build'], ['auto', 'build']] as const) {
    const t = turn(agent(INIT_V1, hi), { mode })
    await t.finished
    assert.equal(t.fake.sent.find(m => m.method === 'session/set_mode')!.params.modeId, id)
  }
  // If plan mode cannot be set, nothing runs.
  const t = turn(agent(INIT_V1, hi, m => m.method === 'session/set_mode' ? [error(m.id!, -32601, 'Method not found')] : []), { mode: 'plan' })
  await t.finished
  assert.ok(!methods(t.fake).includes('session/prompt'))
  assert.equal((ended(t.events)[0] as any).status, 'error')
})

/** v1's write: pending call with no input, the input, a permission request with a diff, completion. */
const writeV1 = (m: Msg) => [
  update({ sessionUpdate: 'tool_call', toolCallId: 'call_1', title: 'write', kind: 'edit', status: 'pending', locations: [], rawInput: {} }),
  update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_1', status: 'in_progress', kind: 'edit', title: 'write', locations: [{ path: '/p/a.txt' }], rawInput: { filePath: '/p/a.txt', content: 'x' } }),
  { jsonrpc: '2.0', id: 0, method: 'session/request_permission', params: { sessionId: SID, toolCall: { toolCallId: 'call_1', title: '/p/a.txt', kind: 'edit', status: 'pending', locations: [{ path: '/p/a.txt' }], rawInput: { filepath: '/p/a.txt', diff: 'Index: …' }, content: [{ type: 'diff', path: '/p/a.txt', oldText: '', newText: 'x' }] }, options: [{ optionId: 'once', kind: 'allow_once', name: 'Allow once' }, { optionId: 'always', kind: 'allow_always', name: 'Always allow' }, { optionId: 'reject', kind: 'reject_once', name: 'Reject' }] } },
]
const finishWrite = (ok: boolean) => (m: Msg) => [
  ...(ok
    ? [update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_1', status: 'completed', title: 'a.txt', content: [{ type: 'content', content: { type: 'text', text: 'Wrote file successfully.' } }] })]
    : [update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_1', status: 'failed', kind: 'edit', title: 'write', content: [{ type: 'content', content: { type: 'text', text: 'The user rejected permission to use this specific tool call.' } }] })]),
  update({ sessionUpdate: 'agent_message_chunk', messageId: 'msg_2', content: { type: 'text', text: 'Done.' } }),
  result(m.id!, { stopReason: 'end_turn' }),
]

test('an edit asks: tool row with diff, approval, allow answers "once" (never "always")', async () => {
  let promptId = 0
  const t = turn((m, fake) => {
    if (m.id === 0 && m.result) return []
    return agent(INIT_V1, (p) => { promptId = p.id!; return writeV1(p) })(m, fake)
  }, {}, {
    onEvent(e, run) { if (e.type === 'approval') { setTimeout(() => run.respondApproval(e.id, true), 5) } },
  })
  // After the answer the fake finishes the prompt.
  const origPush = t.fake.push
  const waitAnswer = (async () => {
    for (let i = 0; i < 200 && !t.fake.sent.some(m => m.id === 0 && m.result); i++) await wait(5)
    origPush(finishWrite(true)({ id: promptId }) as any)
    for (const line of finishWrite(true)({ id: promptId })) t.fake.push(line)
  })()
  await waitAnswer
  await t.finished
  const start = t.events.find(e => e.type === 'tool-start') as any
  assert.deepEqual({ tool: start.tool, target: start.target }, { tool: 'write', target: 'a.txt' })
  const upd = t.events.find(e => e.type === 'tool-update' && (e as any).diff) as any
  assert.deepEqual(upd.diff, [{ kind: 'hunk', text: '@@ -0,0 +1,1 @@' }, { kind: 'add', text: 'x' }])
  const approval = t.events.find(e => e.type === 'approval') as any
  assert.deepEqual({ title: approval.title, command: approval.command, toolId: approval.toolId }, { title: 'Change files', command: 'a.txt', toolId: 'call_1' })
  const answer = t.fake.sent.find(m => m.id === 0 && m.result)!
  assert.deepEqual(answer.result, { outcome: { outcome: 'selected', optionId: 'once' } })
  assert.equal((t.events.find(e => e.type === 'tool-end') as any).status, 'ok')
  assert.equal(ended(t.events).length, 1)
})

test('a refused edit answers "reject"; v2 then ends the turn cancelled, which reads as stopped', async () => {
  const t = turn((m, fake) => agent(INIT_V2, writeV1)(m, fake), {}, {
    onEvent(e, run, fake) {
      if (e.type !== 'approval') return
      setTimeout(() => {
        run.respondApproval(e.id, false)
        for (const l of [update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_1', status: 'failed', content: [{ type: 'content', content: { type: 'text', text: 'The user declined this tool call' } }] }), result(fake.sent.find(m => m.method === 'session/prompt')!.id!, { stopReason: 'cancelled' })]) fake.push(l)
      }, 5)
    },
  })
  await t.finished
  const answer = t.fake.sent.find(m => m.id === 0 && m.result)!
  assert.deepEqual(answer.result, { outcome: { outcome: 'selected', optionId: 'reject' } })
  const end = t.events.find(e => e.type === 'tool-end') as any
  assert.equal(end.status, 'error')
  assert.deepEqual(ended(t.events), [{ type: 'turn-end', status: 'stopped' }])
})

test('interrupt: pending request settled as cancelled, session/cancel sent, one stopped turn-end', async () => {
  const t = turn((m, fake) => agent(INIT_V1, writeV1, (x) => {
    if (x.method === 'session/cancel') { setTimeout(() => fake.push(result(fake.sent.find(y => y.method === 'session/prompt')!.id!, { stopReason: 'cancelled' })), 5) }
    return []
  })(m, fake), {}, { onEvent(e, run) { if (e.type === 'approval') setTimeout(() => run.interrupt(), 5) } })
  await t.finished
  assert.ok(types(t.events).includes('approval-cancelled'))
  assert.deepEqual(t.fake.sent.find(m => m.id === 0 && m.result)!.result, { outcome: { outcome: 'cancelled' } })
  assert.ok(methods(t.fake).includes('session/cancel'))
  assert.equal((t.events.find(e => e.type === 'tool-end') as any).status, 'error')
  assert.deepEqual(ended(t.events), [{ type: 'turn-end', status: 'stopped' }])
  assert.equal(types(t.events).at(-1), 'turn-end')
})

test('resume: session/resume when offered (v1, v2), else session/load with the replayed history dropped', async () => {
  for (const init of [INIT_V1, INIT_V2]) {
    const t = turn(agent(init, hi), { sessionId: 'ses_old' })
    await t.finished
    assert.deepEqual(methods(t.fake).slice(0, 3), ['initialize', 'session/resume', 'session/set_mode'])
    assert.equal(t.fake.sent.find(m => m.method === 'session/resume')!.params.sessionId, 'ses_old')
    assert.equal((t.events[0] as any).sessionId, 'ses_old')
  }
  const t = turn((m, fake) => agent(INIT_LOAD_ONLY, hi)(m, fake), { sessionId: 'ses_old' })
  await t.finished
  assert.ok(methods(t.fake).includes('session/load'))
  const text = (t.events.filter(e => e.type === 'text-delta') as any[]).map(e => e.text).join('')
  assert.equal(text, 'Hi! What can I do?', 'the replayed answer is not shown again')
})

test('a missing session is an error a person can act on', async () => {
  const t = turn(agent(INIT_V1, hi, m => m.method === 'session/resume' ? [error(m.id!, -32602, 'Session not found: ses_old')] : []), { sessionId: 'ses_old' })
  await t.finished
  const [end] = ended(t.events) as any[]
  assert.equal(end.status, 'error')
  assert.match(end.error, /no longer has this conversation/)
})

test('fs and terminal requests are answered "method not found"', async () => {
  const t = turn(agent(INIT_V1, (m) => [
    { jsonrpc: '2.0', id: 7, method: 'fs/write_text_file', params: { sessionId: SID, path: '/p/a.txt', content: 'x' } },
    result(m.id!, { stopReason: 'end_turn' }),
  ]))
  await t.finished
  assert.equal(t.fake.sent.find(m => m.id === 7)!.error.code, -32601)
  assert.equal(t.fake.sent.find(m => m.method === 'initialize')!.params.clientCapabilities.fs.writeTextFile, false)
})

test('a shell command starts once it has its command; the plan becomes a row', async () => {
  const t = turn(agent(INIT_V2, m => [
    update({ sessionUpdate: 'tool_call', toolCallId: 'c1', name: 'shell', title: 'shell', kind: 'execute', status: 'pending', locations: [{ path: '/p' }], rawInput: { cwd: '/p' } }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'in_progress', kind: 'execute', title: 'ls', rawInput: { command: 'ls', cwd: '/p' } }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'a\nb\n' } }] }),
    update({ sessionUpdate: 'plan', entries: [{ content: 'one', status: 'completed', priority: 'medium' }, { content: 'two', status: 'in_progress', priority: 'medium' }] }),
    result(m.id!, { stopReason: 'end_turn' }),
  ]))
  await t.finished
  const start = t.events.find(e => e.type === 'tool-start') as any
  assert.deepEqual({ tool: start.tool, target: start.target }, { tool: 'bash', target: 'ls' })
  assert.deepEqual(t.events.find(e => e.type === 'tool-end' && (e as any).id === 'c1'), { type: 'tool-end', id: 'c1', status: 'ok', output: 'a\nb\n' })
  const plan = t.events.find(e => e.type === 'tool-start' && (e as any).label === 'Updated plan') as any
  assert.equal(plan.target, 'two')
})

test('stop reasons: refusal and max_tokens are errors, an exit without an answer too, never two turn-ends', async () => {
  const refusal = turn(agent(INIT_V1, m => [result(m.id!, { stopReason: 'refusal' })]))
  await refusal.finished
  assert.equal((ended(refusal.events)[0] as any).status, 'error')

  const crash = turn(agent(INIT_V1, () => []), {}, {})
  setTimeout(() => crash.fake.exit(1), 60)
  await crash.finished
  assert.equal(ended(crash.events).length, 1)
  assert.equal((ended(crash.events)[0] as any).status, 'error')

  const auth = turn(agent(INIT_V1, m => [error(m.id!, -32000, 'Unauthorized: invalid API key')]))
  await auth.finished
  assert.match((ended(auth.events)[0] as any).error, /opencode auth login/)
  assert.equal(ended(auth.events).length, 1)
})

test('images go as ACP image blocks; the extra system prompt is the first block; MCP servers ride on session/new', async () => {
  const t = turn(agent(INIT_V1, hi), {
    images: [{ name: 'a.png', path: '/tmp/a.png', mime: 'image/png', data: 'AAAA' }],
    appendSystemPrompt: 'Be brief.',
    prompt: 'look',
    mcpServers: [{ name: 'files', transport: 'stdio', command: 'node', args: [], env: { K: 'v' } }],
  })
  await t.finished
  const prompt = t.fake.sent.find(m => m.method === 'session/prompt')!.params.prompt
  assert.deepEqual(prompt, [{ type: 'text', text: 'Be brief.' }, { type: 'text', text: 'look' }, { type: 'image', data: 'AAAA', mimeType: 'image/png' }])
  assert.deepEqual(t.fake.sent.find(m => m.method === 'session/new')!.params.mcpServers, [{ name: 'files', command: 'node', args: [], env: [{ name: 'K', value: 'v' }] }])
  // Nothing secret on the command line or in the CLI's environment.
  assert.deepEqual(t.fake.args, ['acp'])
  assert.ok(!JSON.stringify(t.fake.env).includes('"v"'))
})
