/**
 * The OpenCode adapter against a fake `opencode acp`. The lines the fake sends are recorded from the real
 * CLI (1.19.6 and 2.4.6, free models, a scratch home), shortened. Plain Node, no dependencies:
 *
 *   node --test tests/opencode.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AgentEvent, AgentRunOptions, SpawnFn, SpawnHandlers } from '../app/agents/types.ts'
import { effortLevels, lineDiff, opencodeAdapter, opencodeConfig, opencodePermission, parseModels, usageFromLimits } from '../app/agents/opencode.ts'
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
  const q: any = opencodePermission('edits', [], undefined, [{ name: 'kit', readOnlyTools: ['look'] }])
  assert.deepEqual([Object.keys(q).slice(-2), q['kit_*'], q.kit_look], [['kit_*', 'kit_look'], 'ask', 'allow'])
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

test('effort is a per-model session option: set when chosen, and put back to "default" when not', async () => {
  const levels = ['low', 'high', 'max', 'default']
  /** A session whose model offers `levels`: `current` is the level it is at. */
  const withEffort = (current: string, given: string[] = levels): Script => (m) => {
    const option = (now: string) => ({ id: 'effort', name: 'Effort', category: 'thought_level', type: 'select', currentValue: now, options: given.map(v => ({ value: v, name: v })) })
    const model = (v: string) => ({ id: 'model', currentValue: v })
    switch (m.method) {
      case 'initialize': return [result(m.id!, INIT_V2)]
      case 'session/new': return [result(m.id!, { sessionId: SID, configOptions: [model('opencode/x'), option(current)] })]
      case 'session/resume': return [result(m.id!, { configOptions: [model('opencode/x'), option(current)] })]
      case 'session/set_mode': return [result(m.id!, {})]
      case 'session/set_config_option': return [result(m.id!, { configOptions: [
        model(m.params.configId === 'model' ? m.params.value : 'opencode/x'),
        option(m.params.configId === 'effort' ? m.params.value : current),
      ] })]
      case 'session/prompt': return hi(m)
      default: return []
    }
  }
  const setEffort = (fake: Fake) => fake.sent.filter(m => m.method === 'session/set_config_option' && m.params.configId === 'effort')

  // A chosen level is set after the model, before the prompt.
  const chosen = turn(withEffort('default'), { model: 'opencode/x', effort: 'max' })
  await chosen.finished
  assert.deepEqual(setEffort(chosen.fake).map(m => m.params.value), ['max'])
  const sent = methods(chosen.fake)
  assert.ok(sent.indexOf('session/set_config_option') < sent.indexOf('session/prompt'))
  assert.deepEqual(ended(chosen.events), [{ type: 'turn-end', status: 'done' }])

  // A resumed session keeps the last level: no level in the chat puts the model's own back.
  const reset = turn(withEffort('high'), { sessionId: 'ses_old', effort: null })
  await reset.finished
  assert.deepEqual(setEffort(reset.fake).map(m => m.params.value), ['default'])
  assert.deepEqual(ended(reset.events), [{ type: 'turn-end', status: 'done' }])

  // Already at the model's own level: nothing is sent.
  const idle = turn(withEffort('default'), { sessionId: 'ses_old', effort: null })
  await idle.finished
  assert.deepEqual(setEffort(idle.fake), [])

  // A level this model does not take is left alone (the composer drops it when the list says so).
  const stale = turn(withEffort('default'), { model: 'opencode/x', effort: 'xhigh' })
  await stale.finished
  assert.deepEqual(setEffort(stale.fake), [])
  assert.deepEqual(ended(stale.events), [{ type: 'turn-end', status: 'done' }])

  // Asking for a level the agent then refuses is worth an error; a reset that fails is not.
  const refused = turn((m, fake) => {
    if (m.method === 'session/set_config_option' && m.params.configId === 'effort') return [error(m.id!, -32602, 'Invalid params: effort not found: max')]
    return withEffort('default')(m, fake) ?? []
  }, { model: 'opencode/x', effort: 'max' })
  await refused.finished
  assert.equal((ended(refused.events)[0] as any).status, 'error')
  assert.match((ended(refused.events)[0] as any).error, /effort level "max"/)
})

test('effortLevels reads the thought_level option and drops "default"', () => {
  const options = [
    { id: 'model', category: 'model', currentValue: 'opencode/x' },
    { id: 'effort', category: 'thought_level', currentValue: 'default', options: [{ value: 'low' }, { value: 'high' }, { value: 'default' }] },
  ]
  assert.deepEqual(effortLevels(options), ['low', 'high'])
  assert.deepEqual(effortLevels([{ id: 'model' }]), [])
  assert.deepEqual(effortLevels(undefined), [])
})

/**
 * A CLI that lists `ids`. `api`: what each `api model.list` in turn answers (none: there is no such command, as in 1.x),
 * `levels`: each model's effort levels as a session tells them (none: it opens no session), `runs`: what a session starts with.
 */
function lists(ids: string[], { api = [] as object[][], levels, runs = ids[0] }: { api?: object[][]; levels?: Record<string, string[]>; runs?: string } = {}) {
  const calls: { args: string[]; sent: Msg[] }[] = []
  const answers = [...api]
  const later = (fn: () => void) => setTimeout(fn, 0)
  const spawn: SpawnFn = async (args, handlers) => {
    const call: { args: string[]; sent: Msg[] } = { args, sent: [] }
    calls.push(call)
    const quiet = { async write() {}, async closeStdin() {}, async kill() {} }
    if (args[0] === 'models') {
      later(() => { for (const id of ids) handlers.onLine(id); handlers.onExit?.(0) })
      return quiet
    }
    if (args[0] === 'api') {
      const data = answers.shift()
      later(() => { if (data) handlers.onLine(JSON.stringify({ location: {}, data })); handlers.onExit?.(data ? 0 : 1) })
      return quiet
    }
    const send = (obj: object) => later(() => handlers.onLine(JSON.stringify(obj)))
    return {
      ...quiet,
      async write(line: string) {
        const m: Msg = JSON.parse(line)
        call.sent.push(m)
        if (m.method === 'initialize') send(result(m.id!, { protocolVersion: 1, agentCapabilities: {} }))
        else if (m.method === 'session/new') send(levels ? result(m.id!, { sessionId: SID, configOptions: [{ id: 'model', currentValue: runs }] }) : error(m.id!, -32000, 'nope'))
        else if (m.method === 'session/set_config_option') {
          const own = levels![m.params.value] ?? []
          send(result(m.id!, { configOptions: [
            { id: 'model', currentValue: m.params.value },
            ...(own.length ? [{ id: 'effort', category: 'thought_level', currentValue: 'default', options: [...own, 'default'].map(v => ({ value: v })) }] : []),
          ] }))
        }
        else if (m.method === 'session/close') send(result(m.id!, {}))
      },
    }
  }
  const sent = () => calls.find(c => c.args[0] === 'acp')?.sent ?? []
  return { spawn, sent, calls, switched: () => sent().filter(m => m.method === 'session/set_config_option').map(m => m.params.value) }
}
/** One model as `api model.list` has it. */
const info = (id: string, name: string, released: string | null, efforts: string[] = []) =>
  ({ id: id.slice(id.indexOf('/') + 1), providerID: id.slice(0, id.indexOf('/')), name, settings: { apiKey: 'secret' }, variants: efforts.map(e => ({ id: e })), time: { released: released ? Date.parse(released) : 0 } })

test('listModels without the api command: levels from one session, families together, the newest version first', async () => {
  const c = lists(['opencode/glm-5.3', 'opencode/big-pickle', 'opencode/glm-5.4-free'], { levels: { 'opencode/glm-5.3': ['low', 'max'], 'opencode/glm-5.4-free': ['none', 'high'] }, runs: 'opencode/glm-5.3' })
  const models = await opencodeAdapter.listModels!(c.spawn, '/p')
  assert.deepEqual(models.map(m => [m.id, m.label, m.efforts]), [
    ['default', 'Default', ['low', 'max']],
    ['opencode/big-pickle', 'Big Pickle', undefined],
    ['opencode/glm-5.4-free', 'GLM 5.4 Free', ['none', 'high']],
    ['opencode/glm-5.3', 'GLM 5.3', ['low', 'max']],
  ])
  assert.deepEqual([models[0]!.runs, models[0]!.hint], ['opencode/glm-5.3', 'OpenCode\'s choice: GLM 5.3'])
  assert.deepEqual(c.sent().find(m => m.method === 'session/new')!.params, { cwd: '/p', mcpServers: [] })
  assert.ok(c.sent().some(m => m.method === 'session/close'), 'the lookup session is closed')
})

test('listModels with it: names, levels and dates in one answer, the latest first inside each provider', async () => {
  const c = lists(['go/a-1', 'zen/x', 'go/a-2', 'go/b-3', 'go/old'], {
    api: [[info('go/a-1', 'A 1', '2026-12-22', ['low', 'high']), info('go/a-2', 'A 2', '2026-12-22'), info('go/b-3', 'B 3', '2026-12-24'), info('go/old', 'Old', null), info('zen/x', 'X', '2026-12-30'), info('zen/unlisted', 'Y', '2026-12-30')]],
    levels: {}, runs: 'go/a-1',
  })
  const models = await opencodeAdapter.listModels!(c.spawn, '/p')
  assert.deepEqual(models.map(m => m.id), ['default', 'go/b-3', 'go/a-2', 'go/a-1', 'go/old', 'zen/x'])
  assert.deepEqual(models.find(m => m.id === 'go/a-1'), { id: 'go/a-1', label: 'A 1', efforts: ['low', 'high'] })
  assert.deepEqual([models[0]!.runs, models[0]!.efforts], ['go/a-1', ['low', 'high']])
  assert.deepEqual(c.calls.map(x => x.args), [['models'], ['api', 'model.list', '--param', 'location[directory]=/p'], ['acp']])
  assert.deepEqual(c.switched(), [], 'no model is asked about by itself')
  assert.ok(!JSON.stringify(models).includes('secret'))
})

test('listModels: what the api leaves out at first is asked for again, and then of the session', async () => {
  const c = lists(['go/a', 'go/b', 'go/c'], { api: [[info('go/a', 'A', '2026-01-01')], [info('go/a', 'A', '2026-01-01'), info('go/b', 'B', '2026-02-01', ['low'])]], levels: { 'go/c': ['max'] } })
  const models = await opencodeAdapter.listModels!(c.spawn, '/p')
  assert.deepEqual(models.slice(1).map(m => [m.label, m.efforts]), [['B', ['low']], ['A', undefined], ['C', ['max']]])
  assert.deepEqual(c.switched(), ['go/c'])
})

test('listModels stands without a session, and without a folder asks for none', async () => {
  const api = [[info('go/a', 'A', '2026-01-01', ['low'])]]
  const broken = await opencodeAdapter.listModels!(lists(['go/a'], { api }).spawn, '/p')
  assert.deepEqual(broken.map(m => [m.id, m.efforts, m.runs]), [['default', undefined, undefined], ['go/a', ['low'], undefined]])
  const home = lists(['go/a'], { api, levels: {} })
  assert.deepEqual((await opencodeAdapter.listModels!(home.spawn, ''))[1]!.efforts, ['low'])
  assert.deepEqual(home.calls.map(x => x.args), [['models'], ['api', 'model.list']])
  // Neither of them: the ids, by their names.
  assert.deepEqual((await opencodeAdapter.listModels!(lists(['go/a-1']).spawn, '/p')).map(m => m.label), ['Default', 'A 1'])
  // A session that starts with a model nobody lists says nothing.
  assert.equal('runs' in (await opencodeAdapter.listModels!(lists(['go/a'], { api, levels: {}, runs: 'go/gone' }).spawn, '/p'))[0]!, false)
})

test('usageFromLimits: OpenCode Go meters and Console budgets as windows', () => {
  const usage = usageFromLimits({
    workspace: { id: 'ws', name: 'Studio', usageURL: 'https://opencode.ai/console' },
    go: {
      rolling: { percent: 41, limited: false, resetsAt: 1000 },
      weekly: { percent: 85.4, limited: true, resetsAt: 2000 },
      monthly: { percent: 150, limited: false, resetsAt: 3000 },
    },
    budgets: [
      { id: 'b1', limit: 10, spent: 2.5, scope: 'combined', per: 'set', coverage: 'all', models: [], vendors: [], picked: false, shared: true, resetsAt: 4000 },
      { id: 'b2', limit: 0, spent: 0, scope: 'each', per: 'model', coverage: 'models', models: [], vendors: [], picked: false, shared: false, resetsAt: 5000 },
    ],
  })
  assert.equal(usage.plan, null)
  assert.deepEqual(usage.windows.map(w => [w.id, w.label, Math.round(w.percent), w.resetsAt]), [
    ['rolling', 'Rolling', 41, 1000],
    ['weekly', 'Weekly', 85, 2000],
    ['monthly', 'Monthly', 100, 3000], // a percentage is shown between 0 and 100
    ['budget:b1', 'Budget', 25, 4000], // a $0 budget has nothing to use up
  ])
  assert.equal(usage.note, 'Console budgets: $2.50 of $10.00.')
  assert.equal(usage.url, 'https://opencode.ai/console')
  // A model's own budget is named after it.
  const one = usageFromLimits({ budgets: [{ id: 'b3', limit: 20, spent: 5, models: [{ name: 'GPT-6 Luna' }], resetsAt: null }] })
  assert.deepEqual(one.windows.map(w => [w.id, w.label, w.percent]), [['budget:b3', 'Budget · GPT-6 Luna', 25]])
  assert.equal(one.url, 'https://opencode.ai/console')
  // A workspace link is used only when it is a web address.
  assert.equal(usageFromLimits({ workspace: { usageURL: 'https://console.example/usage' } }).url, 'https://console.example/usage')
  assert.equal(usageFromLimits({ workspace: { usageURL: 'javascript:alert(1)' } }).url, 'https://opencode.ai/console')
})

test('readUsage asks OpenCode\'s API; with no account connected it says where the Go allowance comes from', async () => {
  const answer = (body: object) => {
    const sent: string[][] = []
    const spawn: SpawnFn = async (args, handlers) => {
      sent.push(args)
      setTimeout(() => { handlers.onLine(JSON.stringify(body)); handlers.onExit?.(0) }, 0)
      return { async write() {}, async closeStdin() {}, async kill() {} }
    }
    return { spawn, sent }
  }

  const signedIn = answer({ location: { directory: '/p' }, data: { workspace: { id: 'ws' }, go: { rolling: { percent: 10, limited: false, resetsAt: 1 }, weekly: { percent: 20, limited: false, resetsAt: 2 }, monthly: { percent: 30, limited: false, resetsAt: 3 } }, budgets: [] } })
  const usage = await opencodeAdapter.readUsage!(signedIn.spawn)
  assert.deepEqual(signedIn.sent, [['api', 'experimental.usage.limits', '--standalone']])
  assert.deepEqual(usage.windows.map(w => w.id), ['rolling', 'weekly', 'monthly'])

  const signedOut = answer({ location: { directory: '/p' }, data: null })
  const none = await opencodeAdapter.readUsage!(signedOut.spawn)
  assert.deepEqual(none.windows, [])
  assert.match(none.note!, /OpenCode account/)
  assert.equal(none.connect, true)
  assert.equal(none.url, 'https://opencode.ai/console')

  // An answer that is not JSON (an older CLI treats `api` as a folder) is an error, so the usage window hides it.
  const broken: SpawnFn = async (_args, handlers) => {
    setTimeout(() => handlers.onExit?.(0), 0)
    return { async write() {}, async closeStdin() {}, async kill() {} }
  }
  await assert.rejects(opencodeAdapter.readUsage!(broken), /usage limits/)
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
  assert.deepEqual(approval.ask, { kind: 'write', files: [{ path: '/p/a.txt', create: true }] })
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

test('only a foreground shell completion with an explicit exit reports the exit code', async () => {
  for (const [metadata, expected] of [[{ exit: 0 }, 0], [{ exit: 1 }, 1], [{ status: 'running', exit: 0 }, undefined], [{}, undefined]] as const) {
    const t = turn(agent(INIT_V2, m => [
      update({ sessionUpdate: 'tool_call', toolCallId: 'c1', name: 'shell', title: 'pnpm test', kind: 'execute', status: 'in_progress', rawInput: { command: 'pnpm test' } }),
      update({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'completed', rawOutput: { metadata } }),
      result(m.id!, { stopReason: 'end_turn' }),
    ]))
    await t.finished
    const end = t.events.find(e => e.type === 'tool-end')
    assert.ok(end)
    assert.equal(end.exitCode, expected)
  }
})

test('pictures a tool hands back reach its row; anything else that calls itself an image does not', async () => {
  const t = turn(agent(INIT_V2, m => [
    update({ sessionUpdate: 'tool_call', toolCallId: 'shot', title: 'execute', kind: 'other', status: 'pending', locations: [], rawInput: { code: 'screenshot()' } }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'shot', status: 'completed', locations: [], content: [
      { type: 'content', content: { type: 'text', text: 'Screenshot of the whole screen' } },
      { type: 'content', content: { type: 'image', mimeType: 'image/png', data: 'iVBORw0K' } },
      { type: 'content', content: { type: 'image', mimeType: 'text/html', data: 'PHN2Zz4=' } },
    ] }),
    result(m.id!, { stopReason: 'end_turn' }),
  ]))
  await t.finished
  const end = t.events.find(e => e.type === 'tool-end') as any
  assert.deepEqual(end.images, [{ mime: 'image/png', data: 'iVBORw0K' }])
  assert.equal(end.output, 'Screenshot of the whole screen')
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

test('a shell command\'s own description travels with its row, when it comes, and only then', async () => {
  const t = turn(agent(INIT_V2, m => [
    update({ sessionUpdate: 'tool_call', toolCallId: 'c1', name: 'bash', title: 'bash', kind: 'execute', status: 'pending', locations: [], rawInput: {} }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'in_progress', kind: 'execute', title: 'git status', rawInput: { command: 'git status' } }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'in_progress', kind: 'execute', rawInput: { command: 'git status', description: '  Show  the working tree  ' } }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'clean' } }] }),
    update({ sessionUpdate: 'tool_call', toolCallId: 'c2', name: 'bash', title: 'ls', kind: 'execute', status: 'in_progress', locations: [], rawInput: { command: 'ls', description: 'List the files' } }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'c2', status: 'completed', content: [] }),
    result(m.id!, { stopReason: 'end_turn' }),
  ]))
  await t.finished
  const starts = t.events.filter(e => e.type === 'tool-start') as any[]
  assert.equal(starts[0].description, undefined)
  assert.deepEqual(t.events.find(e => e.type === 'tool-update' && (e as any).id === 'c1' && (e as any).description), { type: 'tool-update', id: 'c1', description: 'Show the working tree' })
  assert.equal(starts[1].description, 'List the files')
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
