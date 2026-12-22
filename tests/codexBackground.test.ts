/**
 * Codex background tasks and sub-agents: collab tool calls, child threads streaming on the same
 * connection, and background terminals (`thread/backgroundTerminals/list`). Plain Node, no dependencies.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AgentEvent, AgentRunOptions, AgentTransport, SpawnFn, SpawnHandlers } from '../app/agents/types.ts'
import { codexAdapter } from '../app/agents/codex.ts'

const wait = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms))
const MAIN = 'thr_main'
const CHILD = 'thr_child'

type Msg = { id?: number; method?: string; params?: any; result?: any }
interface Fake {
  sent: Msg[]
  terminals: any[]
  reply(id: number, result: any): void
  emit(method: string, params: any): void
  later(ms: number, fn: () => void): void
  exit(code?: number): void
  handlers: SpawnHandlers
}
type Script = (m: Msg, fake: Fake) => void | Promise<void>

function turn(script: Script, over: Partial<AgentRunOptions> = {}, onEvent?: (e: AgentEvent, run: ReturnType<typeof codexAdapter.run>, fake: Fake) => void) {
  const events: AgentEvent[] = []
  const fake: Fake = {
    sent: [],
    terminals: [],
    reply(id, result) { fake.emit('__reply', { id, result }) },
    emit(method, params) {
      const line = method === '__reply' ? params : { method, params }
      setTimeout(() => fake.handlers.onLine(JSON.stringify(line)), 0)
    },
    later(ms, fn) { setTimeout(fn, ms) },
    exit(code = 0) { setTimeout(() => fake.handlers.onExit?.(code), 0) },
    handlers: { onLine() {} },
  }
  let run!: ReturnType<typeof codexAdapter.run>
  const done = new Promise<void>((resolve) => {
    run = codexAdapter.run({
      cwd: '/p',
      prompt: 'hi',
      model: 'default',
      mode: 'ask',
      sessionId: null,
      ...over,
      async spawn(args, handlers): Promise<AgentTransport> {
        assert.equal(args.at(-1), 'app-server')
        fake.handlers = handlers
        return {
          async write(line) {
            const m: Msg = JSON.parse(line)
            fake.sent.push(m)
            await script(m, fake)
          },
          async closeStdin() { fake.exit(0) },
          async kill() { fake.exit(137) },
        }
      },
      emit(e) {
        events.push(e)
        onEvent?.(e, run, fake)
        if (e.type === 'turn-end') resolve()
      },
    })
  })
  let timeout: ReturnType<typeof setTimeout> | undefined
  const finished = Promise.race([done, new Promise<void>((resolve) => { timeout = setTimeout(resolve, 7000) })])
    .then(() => { clearTimeout(timeout); return wait(30) })
  return { events, fake, finished, get run() { return run } }
}

const agent = (onTurn: (m: Msg, fake: Fake) => void | Promise<void>): Script => async (m, fake) => {
  switch (m.method) {
    case 'initialize': return fake.reply(m.id!, {})
    case 'account/read': return fake.reply(m.id!, { account: { type: 'chatgpt' }, requiresOpenaiAuth: true })
    case 'thread/start': return fake.reply(m.id!, { thread: { id: MAIN } })
    case 'turn/start': return onTurn(m, fake)
    case 'thread/backgroundTerminals/list': return fake.reply(m.id!, { data: fake.terminals, nextCursor: null })
    case 'thread/backgroundTerminals/terminate': return fake.reply(m.id!, { terminated: true })
    case 'thread/backgroundTerminals/clean': return fake.reply(m.id!, {})
    case 'turn/interrupt': return fake.reply(m.id!, {})
  }
}

const started = (threadId: string, turnId: string) => ({ method: 'turn/started', params: { threadId, turn: { id: turnId, status: 'inProgress' } } })
const completed = (threadId: string, turnId: string, status = 'completed') => ({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status } } })
const itemStarted = (threadId: string, turnId: string, item: any) => ({ method: 'item/started', params: { threadId, turnId, item, startedAtMs: 1 } })
const itemCompleted = (threadId: string, turnId: string, item: any) => ({ method: 'item/completed', params: { threadId, turnId, item, completedAtMs: 2 } })

test('a Daybreak refusal keeps the full access guidance and ends the turn once', async () => {
  const message = 'This content was flagged for possible cybersecurity risk. ' + 'Guidance. '.repeat(28) + 'Daybreak access details.'
  const t = turn(agent((m, fake) => {
    fake.reply(m.id!, { turn: { id: 'turn_1' } })
    fake.emit('turn/started', started(MAIN, 'turn_1').params)
    fake.emit('turn/completed', { threadId: MAIN, turn: { id: 'turn_1', status: 'failed', error: { message } } })
  }))
  await t.finished
  assert.deepEqual(t.events.filter(e => e.type === 'turn-end'), [{ type: 'turn-end', status: 'error', error: `Codex error: ${message}` }])
})

test('Codex accepts an early addition on the original turn as soon as its id is available', async () => {
  const script = agent((m, fake) => {
    fake.reply(m.id!, { turn: { id: 'turn_1' } })
    fake.emit('turn/started', started(MAIN, 'turn_1').params)
  })
  let accepted: Promise<boolean> | undefined
  const t = turn((m, fake) => {
    if (m.method !== 'turn/steer') return script(m, fake)
    fake.reply(m.id!, {})
    fake.emit('turn/completed', completed(MAIN, 'turn_1').params)
  }, {
    onSteerReady() { accepted = t.run.steer!({ prompt: 'also this' }) },
  })
  await t.finished
  assert.equal(await accepted, true)
  assert.deepEqual(t.fake.sent.filter(m => m.method?.startsWith('turn/')).map(m => m.method), ['turn/start', 'turn/steer'])
  assert.equal(t.fake.sent.find(m => m.method === 'turn/steer')?.params.expectedTurnId, 'turn_1')
  assert.equal(t.events.filter(e => e.type === 'turn-end').length, 1)
})

test('Codex: a sub-agent gets a chat of its own, a background task, and wakes the parent when done', async () => {
  const t = turn(agent((m, fake) => {
    fake.reply(m.id!, { turn: { id: 'turn_1' } })
    fake.emit('turn/started', { threadId: MAIN, turn: { id: 'turn_1' } })
    fake.emit('item/started', itemStarted(MAIN, 'turn_1', {
      type: 'collabAgentToolCall', id: 'call_spawn', tool: 'spawnAgent', status: 'inProgress',
      senderThreadId: MAIN, receiverThreadIds: [], prompt: 'Map the repo', model: null, reasoningEffort: null, agentsStates: {},
    }).params)
    fake.emit('item/completed', itemCompleted(MAIN, 'turn_1', {
      type: 'subAgentActivity', id: 'call_spawn', kind: 'started', agentThreadId: CHILD, agentPath: '/root/mapper', model: null, reasoningEffort: null,
    }).params)
    fake.emit('item/completed', itemCompleted(MAIN, 'turn_1', {
      type: 'collabAgentToolCall', id: 'call_spawn', tool: 'spawnAgent', status: 'completed',
      senderThreadId: MAIN, receiverThreadIds: [CHILD], prompt: 'Map the repo', model: null, reasoningEffort: null,
      agentsStates: { [CHILD]: { status: 'running', message: null } },
    }).params)
    fake.emit('turn/started', { threadId: CHILD, turn: { id: 'turn_c1' } })
    fake.emit('item/completed', itemCompleted(CHILD, 'turn_c1', { type: 'agentMessage', id: 'msg_c', text: 'Child says hi' }).params)
    fake.emit('item/completed', itemCompleted(MAIN, 'turn_1', { type: 'agentMessage', id: 'msg_main', text: 'Started' }).params)
    fake.emit('turn/completed', { threadId: MAIN, turn: { id: 'turn_1', status: 'completed' } })
    fake.later(25, () => {
      fake.emit('turn/completed', { threadId: CHILD, turn: { id: 'turn_c1', status: 'completed' } })
      fake.emit('turn/started', { threadId: MAIN, turn: { id: 'turn_2' } })
      fake.emit('item/completed', itemCompleted(MAIN, 'turn_2', { type: 'agentMessage', id: 'msg_2', text: 'Child done' }).params)
      fake.emit('turn/completed', { threadId: MAIN, turn: { id: 'turn_2', status: 'completed' } })
    })
  }))
  await t.finished

  const settings = t.fake.sent.find(m => m.method === 'thread/start')!
  assert.equal(settings.params.config['features.wake_on_agent_messages'], true)

  const types = t.events.map(e => e.type)
  const tool = t.events.find(e => e.type === 'tool-start' && (e as any).id === 'call_spawn') as any
  assert.deepEqual({ label: tool.label, target: tool.target, tool: tool.tool }, { label: 'Delegated', target: 'Map the repo', tool: 'other' })
  const subStart = t.events.find(e => e.type === 'subagent-start') as any
  assert.deepEqual(
    { id: subStart.id, title: subStart.title, prompt: subStart.prompt, background: subStart.background },
    { id: 'call_spawn', title: 'mapper', prompt: 'Map the repo', background: true },
  )
  const taskStart = t.events.find(e => e.type === 'task-start') as any
  assert.deepEqual({ id: taskStart.id, kind: taskStart.kind, title: taskStart.title, toolId: taskStart.toolId }, { id: `${CHILD}:turn_c1`, kind: 'agent', title: 'mapper', toolId: 'call_spawn' })
  const childText = t.events.find(e => e.type === 'text' && (e as any).agent === 'call_spawn') as any
  assert.equal(childText.text, 'Child says hi')
  assert.ok(types.includes('answered'))
  const taskEnd = t.events.find(e => e.type === 'task-end') as any
  assert.deepEqual({ id: taskEnd.id, status: taskEnd.status }, { id: `${CHILD}:turn_c1`, status: 'done' })
  const subEnd = t.events.find(e => e.type === 'subagent-end') as any
  assert.deepEqual({ id: subEnd.id, status: subEnd.status }, { id: 'call_spawn', status: 'done' })
  const resume = t.events.find(e => e.type === 'resume') as any
  assert.match(resume.reason, /Sub-agent finished: mapper/)
  assert.ok(t.events.some(e => e.type === 'text' && !(e as any).agent && (e as any).text === 'Child done'))
  assert.ok(types.indexOf('answered') < types.indexOf('resume'))
  assert.deepEqual(t.events.at(-1), { type: 'turn-end', status: 'done' })
  assert.equal(t.events.filter(e => e.type === 'turn-end').length, 1)
})

test('Codex: a background terminal is listed, ended on item/completed, and its output kept', async () => {
  let shell = true
  const t = turn(agent((m, fake) => {
    fake.reply(m.id!, { turn: { id: 'turn_1' } })
    fake.emit('turn/started', { threadId: MAIN, turn: { id: 'turn_1' } })
    const cmd = {
      type: 'commandExecution', id: 'cmd_1', command: "bash -lc 'sleep 30'", cwd: '/p',
      status: 'inProgress', exitCode: null, aggregatedOutput: null, durationMs: null,
      commandActions: [], processId: '42', source: 'agent', pluginId: null, scriptPath: null,
    }
    fake.emit('item/started', itemStarted(MAIN, 'turn_1', cmd).params)
    fake.emit('item/completed', itemCompleted(MAIN, 'turn_1', { type: 'agentMessage', id: 'msg_1', text: 'Running' }).params)
    fake.emit('turn/completed', { threadId: MAIN, turn: { id: 'turn_1', status: 'completed' } })
    fake.terminals = shell ? [{ itemId: 'cmd_1', processId: '42', command: "bash -lc 'sleep 30'", cwd: '/p', osPid: null, cpuPercent: null, rssKb: null }] : []
  }), {}, (e, _run, fake) => {
    if (e.type === 'answered') {
      fake.later(20, () => {
        shell = false
        fake.terminals = []
        fake.emit('item/completed', itemCompleted(MAIN, 'turn_1', {
          type: 'commandExecution', id: 'cmd_1', command: "bash -lc 'sleep 30'", cwd: '/p',
          status: 'completed', exitCode: 0, aggregatedOutput: 'BGDONE', durationMs: 30000,
          commandActions: [], processId: '42', source: 'agent', pluginId: null, scriptPath: null,
        }).params)
      })
    }
  })
  await t.finished

  const taskStart = t.events.find(e => e.type === 'task-start') as any
  assert.deepEqual({ id: taskStart.id, kind: taskStart.kind, title: taskStart.title, toolId: taskStart.toolId }, { id: '42', kind: 'command', title: 'sleep 30', toolId: 'cmd_1' })
  assert.ok(t.events.some(e => e.type === 'answered'))
  const taskEnd = t.events.find(e => e.type === 'task-end') as any
  assert.deepEqual({ id: taskEnd.id, status: taskEnd.status }, { id: '42', status: 'done' })
  const toolEnd = t.events.find(e => e.type === 'tool-end' && (e as any).id === 'cmd_1') as any
  assert.equal(toolEnd.output, 'BGDONE')
  assert.equal(toolEnd.exitCode, 0)
  assert.equal(await t.run.taskOutput('42'), 'BGDONE')
  assert.equal(await t.run.taskOutput('cmd_1'), 'BGDONE')
  assert.deepEqual(t.events.at(-1), { type: 'turn-end', status: 'done' })
})

test('Codex: stopTask terminates a background terminal', async () => {
  const t = turn(agent((m, fake) => {
    fake.reply(m.id!, { turn: { id: 'turn_1' } })
    fake.emit('turn/started', { threadId: MAIN, turn: { id: 'turn_1' } })
    fake.emit('item/started', itemStarted(MAIN, 'turn_1', {
      type: 'commandExecution', id: 'cmd_1', command: "bash -lc 'sleep 30'", cwd: '/p',
      status: 'inProgress', exitCode: null, aggregatedOutput: null, durationMs: null,
      commandActions: [], processId: '42', source: 'agent', pluginId: null, scriptPath: null,
    }).params)
    fake.emit('turn/completed', { threadId: MAIN, turn: { id: 'turn_1', status: 'completed' } })
    fake.terminals = [{ itemId: 'cmd_1', processId: '42', command: "bash -lc 'sleep 30'", cwd: '/p', osPid: null, cpuPercent: null, rssKb: null }]
  }), {}, (e, run, fake) => {
    if (e.type === 'answered') fake.later(10, () => run.stopTask('42'))
  })
  await t.finished

  const stop = t.fake.sent.find(m => m.method === 'thread/backgroundTerminals/terminate')!
  assert.deepEqual(stop.params, { threadId: MAIN, processId: '42' })
  const taskEnd = t.events.find(e => e.type === 'task-end') as any
  assert.deepEqual({ id: taskEnd.id, status: taskEnd.status }, { id: '42', status: 'stopped' })
  assert.deepEqual(t.events.at(-1), { type: 'turn-end', status: 'done' })
})


test('Codex: a v2 sub-agent reported only by sub-agent activity gets a Delegated row and buffered child events', async () => {
  const t = turn(agent((m, fake) => {
    fake.reply(m.id!, { turn: { id: 'turn_1' } })
    fake.emit('turn/started', { threadId: MAIN, turn: { id: 'turn_1' } })
    // The child starts before the parent activity item maps it: hold its events until then.
    fake.emit('turn/started', { threadId: CHILD, turn: { id: 'turn_c1' } })
    fake.emit('item/completed', itemCompleted(CHILD, 'turn_c1', {
      type: 'userMessage', id: 'msg_u', clientId: null, content: [{ type: 'text', text: 'Map v2 repo' }],
    }).params)
    fake.emit('item/completed', itemCompleted(CHILD, 'turn_c1', { type: 'agentMessage', id: 'msg_c', text: 'Scouting' }).params)
    fake.emit('item/completed', itemCompleted(MAIN, 'turn_1', {
      type: 'subAgentActivity', id: 'call_v2', kind: 'started', agentThreadId: CHILD, agentPath: '/root/scout', model: null, reasoningEffort: null,
    }).params)
    fake.emit('item/completed', itemCompleted(MAIN, 'turn_1', { type: 'agentMessage', id: 'msg_main', text: 'Started' }).params)
    fake.emit('turn/completed', { threadId: MAIN, turn: { id: 'turn_1', status: 'completed' } })
    fake.later(25, () => {
      fake.emit('turn/completed', { threadId: CHILD, turn: { id: 'turn_c1', status: 'completed' } })
      fake.emit('turn/started', { threadId: MAIN, turn: { id: 'turn_2' } })
      fake.emit('item/completed', itemCompleted(MAIN, 'turn_2', { type: 'agentMessage', id: 'msg_2', text: 'Scouted' }).params)
      fake.emit('turn/completed', { threadId: MAIN, turn: { id: 'turn_2', status: 'completed' } })
    })
  }))
  await t.finished

  const tool = t.events.find(e => e.type === 'tool-start' && (e as any).id === 'call_v2') as any
  assert.deepEqual({ label: tool.label, target: tool.target, tool: tool.tool }, { label: 'Delegated', target: 'Map v2 repo', tool: 'other' })
  const subStart = t.events.find(e => e.type === 'subagent-start') as any
  assert.deepEqual({ id: subStart.id, title: subStart.title, prompt: subStart.prompt }, { id: 'call_v2', title: 'scout', prompt: 'Map v2 repo' })
  const childText = t.events.find(e => e.type === 'text' && (e as any).agent === 'call_v2') as any
  assert.equal(childText.text, 'Scouting')
  assert.ok(t.events.some(e => e.type === 'task-start' && (e as any).id === `${CHILD}:turn_c1` && (e as any).toolId === 'call_v2'))
  assert.ok(t.events.some(e => e.type === 'answered'))
  assert.ok(t.events.some(e => e.type === 'resume'))
  assert.deepEqual(t.events.at(-1), { type: 'turn-end', status: 'done' })
})

test('Codex: steering while idle starts a new turn, and interrupting stops background tasks', async () => {
  let answered = 0
  let steered: any = null
  const t = turn(agent((m, fake) => {
    if (m.method === 'turn/start') {
      const turnId = m.params.input?.[0]?.text === 'also this' ? 'turn_2' : 'turn_1'
      if (turnId === 'turn_2') steered = m.params
      fake.reply(m.id!, { turn: { id: turnId } })
      fake.emit('turn/started', { threadId: MAIN, turn: { id: turnId } })
      if (turnId === 'turn_1') {
        fake.emit('item/started', itemStarted(MAIN, turnId, {
          type: 'commandExecution', id: 'cmd_1', command: "bash -lc 'sleep 30'", cwd: '/p',
          status: 'inProgress', exitCode: null, aggregatedOutput: null, durationMs: null,
          commandActions: [], processId: '42', source: 'agent', pluginId: null, scriptPath: null,
        }).params)
        fake.terminals = [{ itemId: 'cmd_1', processId: '42', command: "bash -lc 'sleep 30'", cwd: '/p', osPid: null, cpuPercent: null, rssKb: null }]
      }
      fake.emit('item/completed', itemCompleted(MAIN, turnId, { type: 'agentMessage', id: `msg_${turnId}`, text: turnId === 'turn_1' ? 'Started' : 'Steered' }).params)
      fake.emit('turn/completed', { threadId: MAIN, turn: { id: turnId, status: 'completed' } })
    }
  }), {}, (e, run) => {
    if (e.type !== 'answered') return
    answered++
    if (answered === 1) {
      void run.steer!({ prompt: 'also this', images: [], readDirs: [] })
    }
    else if (answered === 2) setTimeout(() => run.interrupt(), 0)
  })
  await t.finished

  assert.equal(steered.threadId, MAIN)
  assert.equal(steered.input[0].text, 'also this')
  assert.equal(answered, 2)
  assert.ok(t.fake.sent.some(m => m.method === 'thread/backgroundTerminals/terminate' && m.params.processId === '42'))
  assert.ok(t.fake.sent.some(m => m.method === 'thread/backgroundTerminals/clean'))
  assert.deepEqual(t.events.find(e => e.type === 'task-end'), { type: 'task-end', id: '42', status: 'stopped' })
  assert.deepEqual(t.events.at(-1), { type: 'turn-end', status: 'stopped' })
})

test('Codex: wrapUp after the answer terminates background terminals and ends the turn done', async () => {
  let early = true
  const t = turn(agent((m, fake) => {
    fake.reply(m.id!, { turn: { id: 'turn_1' } })
    fake.emit('turn/started', { threadId: MAIN, turn: { id: 'turn_1' } })
    fake.emit('item/started', itemStarted(MAIN, 'turn_1', {
      type: 'commandExecution', id: 'cmd_1', command: "bash -lc 'npm run dev'", cwd: '/p',
      status: 'inProgress', exitCode: null, aggregatedOutput: null, durationMs: null,
      commandActions: [], processId: '42', source: 'agent', pluginId: null, scriptPath: null,
    }).params)
    fake.emit('item/completed', itemCompleted(MAIN, 'turn_1', { type: 'agentMessage', id: 'msg_1', text: 'Done.' }).params)
    fake.emit('turn/completed', { threadId: MAIN, turn: { id: 'turn_1', status: 'completed' } })
    fake.terminals = [{ itemId: 'cmd_1', processId: '42', command: "bash -lc 'npm run dev'", cwd: '/p', osPid: null, cpuPercent: null, rssKb: null }]
  }), {}, (e, run, fake) => {
    // Before the answer it does nothing.
    if (e.type === 'task-start' && early) { early = false; run.wrapUp!() }
    if (e.type === 'answered') fake.later(10, () => run.wrapUp!())
  })
  await t.finished

  assert.equal(early, false)
  // The early call ended nothing: the turn still answered.
  assert.ok(t.events.some(e => e.type === 'answered'))
  assert.ok(t.fake.sent.some(m => m.method === 'thread/backgroundTerminals/terminate' && m.params.processId === '42'))
  assert.deepEqual(t.events.find(e => e.type === 'task-end'), { type: 'task-end', id: '42', status: 'stopped' })
  assert.deepEqual(t.events.at(-1), { type: 'turn-end', status: 'done' })
})
