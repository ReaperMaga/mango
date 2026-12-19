/**
 * OpenCode background tasks and sub-agents: child session updates (`opencode/child-session-updates`),
 * `subagent` tool calls, and commands moved to the background. Plain Node, no dependencies.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AgentEvent, AgentRunOptions, SpawnHandlers } from '../app/agents/types.ts'
import { opencodeAdapter } from '../app/agents/opencode.ts'

const wait = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms))
const SID = 'ses_test'
const INIT = { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {}, close: {} }, promptCapabilities: { image: true } }, agentInfo: { name: 'OpenCode', version: '2.4.6' } }

type Msg = { id?: number; method?: string; params?: any; result?: any }
type Script = (m: Msg, fake: { sent: Msg[] }) => Array<object | string> | void

function turn(script: Script, over: Partial<AgentRunOptions> = {}) {
  const events: AgentEvent[] = []
  const sent: Msg[] = []
  let run!: ReturnType<typeof opencodeAdapter.run>
  let onLine: ((line: string) => void) | null = null
  const later = (line: object | string) => { setTimeout(() => onLine?.(typeof line === 'string' ? line : JSON.stringify(line)), 0) }
  const done = new Promise<void>((resolve) => {
    run = opencodeAdapter.run({
      cwd: '/p',
      prompt: 'hi',
      model: 'default',
      mode: 'ask',
      sessionId: null,
      ...over,
      async spawn(_args, handlers: SpawnHandlers) {
        onLine = handlers.onLine
        const push = later
        return {
          async write(line) {
            const m: Msg = JSON.parse(line)
            sent.push(m)
            for (const out of script(m, { sent }) ?? []) push(out)
          },
          async closeStdin() { setTimeout(() => handlers.onExit?.(0), 0) },
          async kill() { setTimeout(() => handlers.onExit?.(137), 0) },
        }
      },
      emit(e) {
        events.push(e)
        if (e.type === 'turn-end') resolve()
      },
    })
  })
  let timeout: ReturnType<typeof setTimeout> | undefined
  const finished = Promise.race([done, new Promise<void>((resolve) => { timeout = setTimeout(resolve, 20000) })])
    .then(() => { clearTimeout(timeout); return wait(20) })
  return { events, sent, finished, get run() { return run }, push: later }
}

const until = async (fn: () => boolean, ms = 15000) => {
  const end = Date.now() + ms
  while (!fn()) {
    if (Date.now() > end) throw new Error('timed out waiting for events')
    await wait(10)
  }
}

const update = (u: object) => ({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: SID, update: u } })
const childUpdate = (p: object) => ({ jsonrpc: '2.0', method: 'opencode/session/child_update', params: { rootSessionId: SID, ...p } })
const result = (id: number, r: object) => ({ jsonrpc: '2.0', id, result: r })

const agent = (onPrompt: (m: Msg) => Array<object | string>): Script => (m) => {
  switch (m.method) {
    case 'initialize': return [result(m.id!, INIT)]
    case 'session/new': return [result(m.id!, { sessionId: SID, configOptions: [] })]
    case 'session/set_mode': return [result(m.id!, {})]
    case 'session/prompt': return onPrompt(m)
    default: return []
  }
}

test('OpenCode: a subagent gets its own chat and background task, then wakes the parent', async () => {
  const t = turn(agent((m) => [
    update({ sessionUpdate: 'tool_call', toolCallId: 'call_sa', name: 'subagent', title: 'subagent', kind: 'think', status: 'pending', locations: [], rawInput: {} }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_sa', status: 'in_progress', kind: 'think', title: 'subagent', rawInput: { agent: 'explore', description: 'Say hi', prompt: 'Reply SUBDONE' } }),
    childUpdate({ childSessionId: 'ses_child', parentSessionId: SID, depth: 1, title: 'Say hi', type: 'status', status: 'created' }),
    update({
      sessionUpdate: 'tool_call_update', toolCallId: 'call_sa', status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: 'The subagent is working in the background (sessionID: ses_child).' } }],
      rawOutput: { metadata: { sessionID: 'ses_child', status: 'running' } },
    }),
    childUpdate({ childSessionId: 'ses_child', parentSessionId: SID, depth: 1, title: 'Say hi', type: 'status', status: 'running' }),
    update({ sessionUpdate: 'agent_message_chunk', messageId: 'msg_1', content: { type: 'text', text: 'STARTED' } }),
    result(m.id!, { stopReason: 'end_turn', usage: { inputTokens: 10, outputTokens: 2 } }),
    childUpdate({
      childSessionId: 'ses_child', parentSessionId: SID, depth: 1, title: 'Say hi', type: 'update',
      update: { sessionUpdate: 'agent_message_chunk', messageId: 'msg_c', content: { type: 'text', text: 'SUBDONE' } },
    }),
    childUpdate({ childSessionId: 'ses_child', parentSessionId: SID, depth: 1, title: 'Say hi', type: 'status', status: 'completed' }),
    update({ sessionUpdate: 'agent_message_chunk', messageId: 'msg_2', content: { type: 'text', text: 'DONE' } }),
  ]))
  await t.finished

  const init = t.sent.find(m => m.method === 'initialize')!
  assert.deepEqual(init.params.clientCapabilities.subagents, {})
  assert.equal(init.params.clientCapabilities._meta['opencode/child-session-updates'], true)

  const types = t.events.map(e => e.type)
  const start = t.events.find(e => e.type === 'tool-start') as any
  assert.deepEqual({ id: start.id, label: start.label, target: start.target, tool: start.tool }, { id: 'call_sa', label: 'Delegated', target: 'Say hi', tool: 'other' })
  const subStart = t.events.find(e => e.type === 'subagent-start') as any
  assert.deepEqual(
    { id: subStart.id, title: subStart.title, agentType: subStart.agentType, prompt: subStart.prompt, background: subStart.background },
    { id: 'call_sa', title: 'Say hi', agentType: 'explore', prompt: 'Reply SUBDONE', background: true },
  )
  const taskStart = t.events.find(e => e.type === 'task-start') as any
  assert.deepEqual({ id: taskStart.id, kind: taskStart.kind, title: taskStart.title, toolId: taskStart.toolId }, { id: 'ses_child', kind: 'agent', title: 'Say hi', toolId: 'call_sa' })
  assert.ok(types.includes('answered'), 'the main answer waits on the running child')
  const childText = t.events.find(e => e.type === 'text-delta' && (e as any).agent === 'call_sa') as any
  assert.equal(childText.text, 'SUBDONE')
  const taskEnd = t.events.find(e => e.type === 'task-end') as any
  assert.deepEqual({ id: taskEnd.id, status: taskEnd.status }, { id: 'ses_child', status: 'done' })
  const subEnd = t.events.find(e => e.type === 'subagent-end') as any
  assert.deepEqual({ id: subEnd.id, status: subEnd.status }, { id: 'call_sa', status: 'done' })
  const resume = t.events.find(e => e.type === 'resume') as any
  assert.match(resume.reason, /Sub-agent finished: Say hi/)
  const resumedText = t.events.findLast(e => e.type === 'text-delta' && !(e as any).agent) as any
  assert.equal(resumedText.text, 'DONE')
  assert.ok(types.indexOf('answered') < types.indexOf('resume'))
  assert.deepEqual(t.events.at(-1), { type: 'turn-end', status: 'done' })
  assert.equal(t.events.filter(e => e.type === 'turn-end').length, 1)
})

test('OpenCode: a shell command moved to the background is listed, stopped as a task, and its turn resumes', async () => {
  const t = turn(agent((m) => [
    update({ sessionUpdate: 'tool_call', toolCallId: 'call_sh', name: 'shell', title: 'shell', kind: 'execute', status: 'pending', locations: [], rawInput: {} }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_sh', status: 'in_progress', kind: 'execute', title: 'sleep 4; echo BGDONE', rawInput: { command: 'sleep 4; echo BGDONE', background: true } }),
    update({
      sessionUpdate: 'tool_call_update', toolCallId: 'call_sh', status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: 'Command moved to the background (shell ID: sh_bg).' } }],
      rawOutput: { metadata: { status: 'running', shellID: 'sh_bg', pid: 123 } },
    }),
    update({ sessionUpdate: 'agent_message_chunk', messageId: 'msg_1', content: { type: 'text', text: 'STARTED' } }),
    result(m.id!, { stopReason: 'end_turn' }),
    update({ sessionUpdate: 'agent_message_chunk', messageId: 'msg_2', content: { type: 'text', text: 'BGDONE' } }),
  ]))
  await t.finished

  const taskStart = t.events.find(e => e.type === 'task-start') as any
  assert.deepEqual({ id: taskStart.id, kind: taskStart.kind, title: taskStart.title, toolId: taskStart.toolId }, { id: 'sh_bg', kind: 'command', title: 'sleep 4; echo BGDONE', toolId: 'call_sh' })
  const toolEnd = t.events.find(e => e.type === 'tool-end') as any
  assert.equal(toolEnd.summary, 'in background')
  assert.ok(t.events.some(e => e.type === 'answered'))
  const taskEnd = t.events.find(e => e.type === 'task-end') as any
  assert.deepEqual({ id: taskEnd.id, status: taskEnd.status }, { id: 'sh_bg', status: 'done' })
  const resume = t.events.find(e => e.type === 'resume') as any
  assert.match(resume.reason, /Background command finished: sleep 4; echo BGDONE/)
  assert.ok(t.events.findLast(e => e.type === 'text-delta' && !(e as any).agent))
  assert.deepEqual(t.events.at(-1), { type: 'turn-end', status: 'done' })
})


test('OpenCode: a resumed reply that goes quiet while another task runs answers again', async () => {
  const t = turn(agent((m) => [
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_1', status: 'in_progress', kind: 'think', rawInput: { agent: 'explore', description: 'One', prompt: 'Reply ONE' } }),
    childUpdate({ childSessionId: 'ses_c1', parentSessionId: SID, depth: 1, title: 'One', type: 'status', status: 'created' }),
    childUpdate({ childSessionId: 'ses_c1', parentSessionId: SID, depth: 1, title: 'One', type: 'status', status: 'running' }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_2', status: 'in_progress', kind: 'think', rawInput: { agent: 'explore', description: 'Two', prompt: 'Reply TWO' } }),
    childUpdate({ childSessionId: 'ses_c2', parentSessionId: SID, depth: 1, title: 'Two', type: 'status', status: 'created' }),
    childUpdate({ childSessionId: 'ses_c2', parentSessionId: SID, depth: 1, title: 'Two', type: 'status', status: 'running' }),
    update({ sessionUpdate: 'agent_message_chunk', messageId: 'msg_1', content: { type: 'text', text: 'STARTED' } }),
    result(m.id!, { stopReason: 'end_turn' }),
  ]))
  await until(() => t.events.some(e => e.type === 'answered'))
  t.push(childUpdate({ childSessionId: 'ses_c1', parentSessionId: SID, depth: 1, title: 'One', type: 'status', status: 'completed' }))
  t.push(update({ sessionUpdate: 'agent_message_chunk', messageId: 'msg_r1', content: { type: 'text', text: 'ONE DONE' } }))
  await until(() => t.events.some(e => e.type === 'resume'))
  await until(() => t.events.filter(e => e.type === 'answered').length === 2, 10000)
  assert.ok(!t.events.some(e => e.type === 'turn-end'), 'the run waits on the second sub-agent')
  t.push(childUpdate({ childSessionId: 'ses_c2', parentSessionId: SID, depth: 1, title: 'Two', type: 'status', status: 'completed' }))
  t.push(update({ sessionUpdate: 'agent_message_chunk', messageId: 'msg_r2', content: { type: 'text', text: 'TWO DONE' } }))
  await until(() => t.events.filter(e => e.type === 'resume').length === 2)
  await t.finished
  assert.equal(t.events.filter(e => e.type === 'task-end').length, 2)
  assert.deepEqual(t.events.at(-1), { type: 'turn-end', status: 'done' })
})

test('OpenCode: stopTask cancels a background shell, reports it stopped and keeps what output it had', async () => {
  const t = turn(agent((m) => [
    update({ sessionUpdate: 'tool_call', toolCallId: 'call_sh', name: 'shell', title: 'shell', kind: 'execute', status: 'pending', locations: [], rawInput: {} }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_sh', status: 'in_progress', kind: 'execute', title: 'sleep 9', rawInput: { command: 'sleep 9', background: true } }),
    update({
      sessionUpdate: 'tool_call_update', toolCallId: 'call_sh', status: 'completed',
      rawOutput: { metadata: { status: 'running', shellID: 'sh_stop', pid: 7 }, output: 'partial' },
    }),
    result(m.id!, { stopReason: 'end_turn' }),
  ]))
  await until(() => t.events.some(e => e.type === 'answered'))
  t.run.stopTask('sh_stop')
  t.run.interrupt()
  await t.finished
  await t.finished
  const cancel = t.sent.find(m => m.method === 'session/cancel')
  assert.deepEqual(cancel?.params, { sessionId: SID })
  assert.deepEqual(t.events.find(e => e.type === 'task-end'), { type: 'task-end', id: 'sh_stop', status: 'stopped' })
  assert.equal(await t.run.taskOutput('sh_stop'), 'partial')
  assert.deepEqual(t.events.at(-1), { type: 'turn-end', status: 'stopped' })
})

test('OpenCode: wrapUp after the answer ends the turn done and stops what still runs; it does nothing before', async () => {
  const t = turn(agent((m) => [
    update({ sessionUpdate: 'tool_call', toolCallId: 'call_sh', name: 'shell', title: 'shell', kind: 'execute', status: 'pending', locations: [], rawInput: {} }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_sh', status: 'in_progress', kind: 'execute', title: 'npm run dev', rawInput: { command: 'npm run dev', background: true } }),
    update({
      sessionUpdate: 'tool_call_update', toolCallId: 'call_sh', status: 'completed',
      rawOutput: { metadata: { status: 'running', shellID: 'sh_dev', pid: 7 }, output: 'ready on :5173' },
    }),
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done.' } }),
    result(m.id!, { stopReason: 'end_turn' }),
  ]))
  t.run.wrapUp!()
  await until(() => t.events.some(e => e.type === 'answered'))
  assert.equal(t.events.some(e => e.type === 'turn-end'), false)
  t.run.wrapUp!()
  await t.finished
  assert.deepEqual(t.events.find(e => e.type === 'task-end'), { type: 'task-end', id: 'sh_dev', status: 'stopped' })
  assert.deepEqual(t.events.at(-1), { type: 'turn-end', status: 'done' })
})
