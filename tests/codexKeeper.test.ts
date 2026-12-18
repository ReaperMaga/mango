/**
 * Codex app-server kept between turns: the next turn uses the same process and thread, while
 * settings, model, effort, mode or session changes start a new one that resumes the thread.
 * Plain Node, no dependencies:
 *
 *   node --test tests/codexKeeper.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AgentEvent, AgentRun, AgentRunOptions, SpawnFn, SpawnHandlers } from '../app/agents/types.ts'
import { KeptProcesses } from '../app/agents/keeper.ts'
import { codexAdapter } from '../app/agents/codex.ts'

const wait = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms))
const MAIN = 'thr_main'
const owner = { chat: 'c', agent: 'codex', folder: '/p' }

interface Msg { id?: number; method?: string; params?: any; result?: any; error?: any }

class FakeCli {
  sent: Msg[] = []
  closed = false
  killed = false
  exited = false
  readonly handlers: SpawnHandlers
  constructor(handlers: SpawnHandlers) { this.handlers = handlers }
  reply(id: number | undefined, result: any) {
    if (id === undefined) return
    this.handlers.onLine(JSON.stringify({ id, result }))
  }
  fail(id: number | undefined, error: any) {
    if (id === undefined) return
    this.handlers.onLine(JSON.stringify({ id, error }))
  }
  emit(method: string, params: any) {
    if (this.exited) return
    this.handlers.onLine(JSON.stringify({ method, params }))
  }
  raw(line: string) {
    if (!this.exited) this.handlers.onLine(line)
  }
  exit(code: number | null = 0) {
    if (this.exited) return
    this.exited = true
    this.handlers.onExit?.(code)
  }
}

/** Enough of `codex app-server` for turns with the keeper; turns complete in a moment. */
class FakeCodex {
  clis: FakeCli[] = []
  holdExit = false
  busyResumes = 0
  turnMode: 'ok' | 'hang' | 'fail' = 'ok'
  threadId = MAIN
  turnSeq = 0
  input = 0
  output = 0
  turnByThread = new Map<string, string>()

  readonly spawn: SpawnFn = async (args, handlers) => {
    const cli = new FakeCli(handlers)
    this.clis.push(cli)
    return {
      write: async (line) => {
        const m: Msg = JSON.parse(line)
        cli.sent.push(m)
        this.handle(cli, m)
      },
      closeStdin: async () => {
        cli.closed = true
        if (!this.holdExit) setTimeout(() => cli.exit(0), 0)
      },
      kill: async () => {
        cli.killed = true
        setTimeout(() => cli.exit(null), 0)
      },
    }
  }

  private handle(cli: FakeCli, m: Msg) {
    if (!m.method) return
    switch (m.method) {
      case 'initialize': return cli.reply(m.id, {})
      case 'account/read': return cli.reply(m.id, { account: { type: 'chatgpt' }, requiresOpenaiAuth: true })
      case 'config/read': return cli.reply(m.id, { config: { model: 'gpt-default', model_reasoning_effort: 'medium' } })
      case 'model/list':
        return cli.reply(m.id, { data: [{
          model: 'gpt-default', displayName: 'Default', isDefault: true, defaultReasoningEffort: 'medium',
          supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'medium' }, { reasoningEffort: 'high' }],
        }] })
      case 'thread/start': return cli.reply(m.id, { thread: { id: this.threadId } })
      case 'thread/resume':
        if (this.busyResumes > 0) {
          this.busyResumes--
          return cli.fail(m.id, { code: -32600, message: `thread ${m.params.threadId} already has an active writer` })
        }
        return cli.reply(m.id, { thread: { id: m.params.threadId }, model: 'gpt-default' })
      case 'turn/steer': return cli.reply(m.id, {})
      case 'skills/list': return cli.reply(m.id, { data: [] })
      case 'thread/backgroundTerminals/list': return cli.reply(m.id, { data: [], nextCursor: null })
      case 'thread/backgroundTerminals/clean': return cli.reply(m.id, {})
      case 'turn/interrupt': {
        cli.reply(m.id, {})
        const turnId = this.turnByThread.get(m.params.threadId)
        if (turnId) cli.emit('turn/completed', { threadId: m.params.threadId, turn: { id: turnId, status: 'interrupted' } })
        return
      }
      case 'turn/start': {
        const threadId = String(m.params.threadId)
        const turnId = `turn_${++this.turnSeq}`
        this.turnByThread.set(threadId, turnId)
        cli.reply(m.id, { turn: { id: turnId } })
        setTimeout(() => {
          if (cli.exited) return
          cli.emit('turn/started', { threadId, turn: { id: turnId, status: 'inProgress' } })
          if (this.turnMode === 'hang') return
          const input = this.turnSeq === 1 ? 100 : 150
          const output = this.turnSeq === 1 ? 20 : 30
          this.input += input
          this.output += output
          cli.emit('thread/tokenUsage/updated', {
            threadId,
            tokenUsage: {
              total: { totalTokens: this.input + this.output, inputTokens: this.input, cachedInputTokens: 60, outputTokens: this.output, reasoningOutputTokens: 0 },
              last: { totalTokens: input + output, inputTokens: input, cachedInputTokens: 50, outputTokens: output, reasoningOutputTokens: 0 },
              modelContextWindow: 258400,
            },
          })
          if (this.turnMode === 'fail') {
            cli.emit('turn/completed', { threadId, turn: { id: turnId, status: 'failed', error: { message: 'boom' } } })
            return
          }
          cli.emit('item/completed', { threadId, turnId, item: { type: 'agentMessage', id: `msg_${turnId}`, text: 'ok' }, completedAtMs: 2 })
          cli.emit('turn/completed', { threadId, turn: { id: turnId, status: 'completed' } })
        }, 0)
        return
      }
      default:
        cli.fail(m.id, { message: `unhandled ${m.method}` })
    }
  }
}

function chat(codex: FakeCodex) {
  const kept = new KeptProcesses({ keepMs: 5000 })
  const start = (over: Partial<AgentRunOptions> = {}) => {
    const events: AgentEvent[] = []
    let run!: AgentRun
    const done = new Promise<AgentEvent[]>((resolve) => {
      run = codexAdapter.run({
        cwd: '/p', prompt: 'hi', model: 'gpt-5', mode: 'ask', effort: 'high', sessionId: null,
        spawn: codex.spawn,
        keeper: kept.keeperFor(owner, '', () => ''),
        emit(e) {
          events.push(e)
          if (e.type === 'turn-end') setTimeout(() => resolve(events), 0)
        },
        ...over,
      })
    })
    return { run, events, done }
  }
  return { kept, start }
}

const lastUsage = (events: AgentEvent[]) => events.flatMap(e => (e.type === 'usage' ? [e.usage] : [])).at(-1)
const endings = (events: AgentEvent[]) => events.flatMap(e => (e.type === 'turn-end' ? [e.status] : []))
const methods = (cli: FakeCli) => cli.sent.filter(m => m.method).map(m => m.method)

test('codex: the next turn goes to the kept app-server and counts only its own tokens', async () => {
  const cli = new FakeCodex()
  const { kept, start } = chat(cli)
  const first = await start({ sessionId: null }).done
  assert.equal(kept.size, 1)
  assert.equal(cli.clis.length, 1)
  const p = cli.clis[0]!
  assert.equal(p.closed, false)
  assert.deepEqual(endings(first), ['done'])
  assert.deepEqual(lastUsage(first), { input: 100, output: 20 })

  const second = await start({ sessionId: MAIN }).done
  assert.equal(cli.clis.length, 1)
  assert.equal(p.closed, false)
  assert.deepEqual(methods(p).filter(m => m === 'initialize').length, 1)
  assert.equal(methods(p).filter(m => m === 'thread/start').length, 1)
  assert.equal(methods(p).filter(m => m === 'thread/resume').length, 0)
  const turns = p.sent.filter(m => m.method === 'turn/start')
  assert.equal(turns.length, 2)
  assert.deepEqual(
    { threadId: turns[1]!.params.threadId, model: turns[1]!.params.model, effort: turns[1]!.params.effort },
    { threadId: MAIN, model: 'gpt-5', effort: 'high' },
  )
  assert.deepEqual(endings(second), ['done'])
  assert.deepEqual(lastUsage(second), { input: 150, output: 30 })
  assert.deepEqual(second.filter(e => e.type === 'session').map(e => (e as any).sessionId), [MAIN])
  kept.killAll()
})

test('codex: changed settings, model, effort, mode or session start a new process that resumes the thread', async () => {
  const cases: [string, Partial<AgentRunOptions>, string | null][] = [
    ['mode', { mode: 'auto' }, MAIN],
    ['model', { model: 'gpt-other' }, MAIN],
    ['effort', { effort: 'medium' }, MAIN],
    ['cwd', { cwd: '/q' }, MAIN],
    ['system prompt', { appendSystemPrompt: 'x' }, MAIN],
    ['mcp servers', { mcpServers: [{ name: 'm', transport: 'http', url: 'https://example.com', headers: { A: 'b' } }] }, MAIN],
    ['browser tools', { browserMcp: { name: 'mango-browser', url: 'http://127.0.0.1:1/mcp/t', readOnlyTools: [] } }, MAIN],
    ['session', { sessionId: 'thr_other' }, 'thr_other'],
    ['clear', { sessionId: null }, null],
  ]
  for (const [what, over, resumed] of cases) {
    const cli = new FakeCodex()
    const { kept, start } = chat(cli)
    await start({ sessionId: null }).done
    const events = await start({ sessionId: MAIN, ...over }).done
    assert.equal(cli.clis.length, 2, what)
    assert.ok(cli.clis[0]!.closed || cli.clis[0]!.killed, what)
    assert.equal(cli.clis[1]!.closed, false, what)
    assert.deepEqual(endings(events), ['done'], what)
    const resume = cli.clis[1]!.sent.find(m => m.method === 'thread/resume')
    if (resumed) {
      assert.ok(resume, what)
      assert.equal(resume!.params.threadId, resumed, what)
    }
    else {
      assert.equal(resume, undefined, what)
      assert.ok(cli.clis[1]!.sent.some(m => m.method === 'thread/start'), what)
    }
    kept.killAll()
  }
})

test('codex: a turn without a keeper, or one stopped or failed, leaves no process running', async () => {
  {
    const cli = new FakeCodex()
    const { kept, start } = chat(cli)
    await start({ sessionId: null, keeper: undefined }).done
    assert.equal(kept.size, 0)
    assert.equal(cli.clis[0]!.closed, true)
  }
  {
    const cli = new FakeCodex()
    const { kept, start } = chat(cli)
    await start({ sessionId: null }).done
    cli.turnMode = 'hang'
    const stopped = start({ sessionId: MAIN })
    await wait(20)
    stopped.run.interrupt()
    const events = await stopped.done
    assert.deepEqual(endings(events), ['stopped'])
    assert.equal(kept.size, 0)
    assert.equal(cli.clis[0]!.closed, true)
    cli.turnMode = 'ok'
    const next = await start({ sessionId: MAIN }).done
    assert.deepEqual(endings(next), ['done'])
    assert.equal(cli.clis.length, 2)
    assert.ok(cli.clis[1]!.sent.some(m => m.method === 'thread/resume'))
    kept.killAll()
  }
  {
    const cli = new FakeCodex()
    const { kept, start } = chat(cli)
    cli.turnMode = 'fail'
    const events = await start({ sessionId: null }).done
    assert.deepEqual(endings(events), ['error'])
    assert.equal(kept.size, 0)
    assert.equal(cli.clis[0]!.closed, true)
  }
})

test('codex: a stop waits for the interrupted writer to exit before the next message', async () => {
  for (const remote of [false, true]) {
    const cli = new FakeCodex()
    const { kept, start } = chat(cli)
    cli.turnMode = 'hang'
    cli.holdExit = true
    const first = start({ remote })
    await wait()
    const writer = cli.clis[0]!
    first.run.interrupt()
    await wait()
    assert.ok(writer.closed)
    assert.deepEqual(endings(first.events), [])
    cli.holdExit = false
    writer.exit()
    assert.deepEqual(endings(await first.done), ['stopped'])
    cli.turnMode = 'ok'
    const next = await start({ remote, sessionId: MAIN, prompt: 'also check Windows' }).done
    assert.deepEqual(endings(next), ['done'])
    const second = cli.clis[1]!
    assert.equal(second.sent.find(m => m.method === 'thread/resume')?.params.threadId, MAIN)
    assert.deepEqual(second.sent.filter(m => m.method === 'turn/start').map(m => m.params.input[0].text), ['also check Windows'])
    kept.killAll()
  }
})

test('codex: a transient active writer retries only the resume, never the prompt', async () => {
  const cli = new FakeCodex()
  const { kept, start } = chat(cli)
  cli.busyResumes = 1
  assert.deepEqual(endings(await start({ sessionId: MAIN }).done), ['done'])
  const sent = methods(cli.clis[0]!)
  assert.deepEqual(sent.filter(m => m === 'thread/resume' || m === 'turn/start'), ['thread/resume', 'thread/resume', 'turn/start'])
  assert.equal(cli.turnSeq, 1)
  kept.killAll()
})

test('codex: stopping while a writer is busy cancels the pending resume', async () => {
  const cli = new FakeCodex()
  const { start } = chat(cli)
  cli.busyResumes = 1
  const pending = start({ sessionId: MAIN })
  await wait()
  pending.run.interrupt()
  assert.deepEqual(endings(await pending.done), ['stopped'])
  await wait(250)
  assert.equal(methods(cli.clis[0]!).filter(m => m === 'thread/resume').length, 1)
  assert.equal(cli.turnSeq, 0)
})

test('codex: a persistent writer ends with one error and never submits the prompt', async () => {
  const cli = new FakeCodex()
  const { start } = chat(cli)
  cli.busyResumes = Infinity
  const events = await start({ sessionId: MAIN }).done
  assert.deepEqual(endings(events), ['error'])
  assert.equal(cli.turnSeq, 0)
  assert.equal(cli.clis.length, 1)
  assert.ok(!methods(cli.clis[0]!).includes('thread/start'))
})

test('codex: steering adds context to the same turn without interrupting or resuming', async () => {
  const cli = new FakeCodex()
  const { kept, start } = chat(cli)
  cli.turnMode = 'hang'
  const first = start()
  await wait()
  assert.equal(await first.run.steer!({ prompt: 'also check Windows', images: [], readDirs: [] }), true)
  const writer = cli.clis[0]!
  const steer = writer.sent.find(m => m.method === 'turn/steer')!
  assert.equal(steer.params.expectedTurnId, 'turn_1')
  assert.equal(steer.params.input[0].text, 'also check Windows')
  assert.ok(!methods(writer).includes('turn/interrupt'))
  assert.ok(!methods(writer).includes('thread/resume'))
  writer.emit('turn/completed', { threadId: MAIN, turn: { id: 'turn_1', status: 'completed' } })
  assert.deepEqual(endings(await first.done), ['done'])
  kept.killAll()
})

test('codex: a kept process that starts working by itself is killed; a late reply is not work', async () => {
  const cli = new FakeCodex()
  const { kept, start } = chat(cli)
  await start({ sessionId: null }).done
  const p = cli.clis[0]!
  p.raw(JSON.stringify({ id: 999, result: {} }))
  await wait(20)
  assert.equal(kept.size, 1)
  assert.equal(p.killed, false)
  p.emit('turn/started', { threadId: MAIN, turn: { id: 'self', status: 'inProgress' } })
  await wait(20)
  assert.equal(p.killed, true)
  assert.equal(kept.size, 0)
})

test('codex: a kept process that exits while idle is forgotten, and the next turn resumes in a new one', async () => {
  const cli = new FakeCodex()
  const { kept, start } = chat(cli)
  await start({ sessionId: null }).done
  assert.equal(kept.size, 1)
  cli.clis[0]!.exit(0)
  await wait(20)
  assert.equal(kept.size, 0)
  const events = await start({ sessionId: MAIN }).done
  assert.deepEqual(endings(events), ['done'])
  assert.equal(cli.clis.length, 2)
  assert.ok(cli.clis[1]!.sent.some(m => m.method === 'thread/resume' && m.params.threadId === MAIN))
  kept.killAll()
})
