/**
 * Calling another agent from a chat (`app/utils/callAgent.ts`): `/ask` parsing, the reply that goes back, and the
 * text that carries the exchange to the caller's own agent. Plain Node:
 *
 *   node --test tests/callAgent.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Message } from '../app/types/chat.ts'
import { addCarry, agentList, askFor, calledHistory, callLabel, carryEntry, failureOf, finalReply, findAgent, isAsk, parseAsk, type CallableAgent } from '../app/utils/callAgent.ts'

const agents: CallableAgent[] = [
  { id: 'claude', name: 'Claude Code' },
  { id: 'codex', name: 'Codex' },
  { id: 'opencode', name: 'OpenCode' },
  { id: 'zai', name: 'GLM Coding Plan' },
  { id: 'custom', name: 'Custom provider' },
]

test('/ask is recognised only as a command', () => {
  for (const yes of ['/ask', '/ask codex hi', '  /ASK codex hi  ', '/ask\ncodex\nhi']) assert.ok(isAsk(yes), yes)
  for (const no of ['ask codex', '/asking codex', '/ask-me', 'please /ask codex', '/handoff']) assert.ok(!isAsk(no), no)
  assert.equal(parseAsk('/handoff', agents), null)
})

test('the agent by id, name or an unambiguous prefix, case-insensitive', () => {
  assert.deepEqual(parseAsk('/ask codex is this migration safe?', agents), { ok: true, agent: 'codex', model: null, question: 'is this migration safe?' })
  assert.deepEqual(parseAsk('/ask Codex x', agents), { ok: true, agent: 'codex', model: null, question: 'x' })
  assert.equal((parseAsk('/ask cod x', agents) as { agent: string }).agent, 'codex')
  assert.equal((parseAsk('/ask cl x', agents) as { agent: string }).agent, 'claude')
  // A word of a name counts.
  assert.equal((parseAsk('/ask glm x', agents) as { agent: string }).agent, 'zai')
  assert.equal((parseAsk('/ask open x', agents) as { agent: string }).agent, 'opencode')
  assert.deepEqual(findAgent('c', agents), { matches: ['claude', 'codex', 'custom'] })
})

test('a model after a colon, and the question across lines', () => {
  assert.deepEqual(parseAsk('/ask codex:gpt-5.5 why?', agents), { ok: true, agent: 'codex', model: 'gpt-5.5', question: 'why?' })
  assert.deepEqual(parseAsk('/ask opencode:anthropic/claude-x look\n\nhere', agents), { ok: true, agent: 'opencode', model: 'anthropic/claude-x', question: 'look\n\nhere' })
  assert.equal((parseAsk('/ask codex: why?', agents) as { model: string | null }).model, null)
})

test('problems the chat explains', () => {
  assert.deepEqual(parseAsk('/ask', agents), { ok: false, problem: 'noAgent' })
  assert.deepEqual(parseAsk('/ask   ', agents), { ok: false, problem: 'noAgent' })
  assert.deepEqual(parseAsk('/ask gemini hi', agents), { ok: false, problem: 'unknown', word: 'gemini' })
  assert.deepEqual(parseAsk('/ask c hi', agents), { ok: false, problem: 'ambiguous', word: 'c', matches: ['claude', 'codex', 'custom'] })
  assert.deepEqual(parseAsk('/ask codex', agents), { ok: false, problem: 'noQuestion', word: 'codex' })
  // Only the agents offered count: a provider left out (a remote project) is unknown.
  assert.equal((parseAsk('/ask glm hi', agents.filter(a => a.id !== 'zai')) as { problem: string }).problem, 'unknown')
  // The chat's own agent may be asked too (another model, a fresh look).
  assert.equal((parseAsk('/ask claude:opus hi', agents) as { ok: boolean }).ok, true)
})

const msg = (id: string, role: 'user' | 'agent', parts: Message['parts'], extra: Partial<Message> = {}): Message =>
  ({ id, role, parts, createdAt: 0, ...extra })

test('the final reply is what the agent wrote after its last step', () => {
  const messages = [
    msg('q', 'user', [{ type: 'text', text: 'is it safe?' }]),
    msg('a', 'agent', [
      { type: 'text', text: 'Let me look.' },
      { type: 'tool', tool: 'read', target: 'a.ts', status: 'ok' },
      { type: 'thinking', text: 'hm', seconds: 1 },
      { type: 'text', text: 'Yes,' },
      { type: 'text', text: 'it is safe.' },
    ]),
  ]
  assert.equal(finalReply(messages, 0), 'Yes,\n\nit is safe.')
  // Nothing after the last step: all it wrote.
  const ended = [messages[0]!, msg('a', 'agent', [{ type: 'text', text: 'Looking.' }, { type: 'tool', tool: 'bash', target: 'x', status: 'ok' }])]
  assert.equal(finalReply(ended, 0), 'Looking.')
  assert.equal(finalReply([messages[0]!], 0), '')
  // Only what came after the question.
  assert.equal(finalReply([msg('o', 'agent', [{ type: 'text', text: 'old' }]), ...messages], 1), 'Yes,\n\nit is safe.')
  assert.ok(finalReply([messages[0]!, msg('l', 'agent', [{ type: 'text', text: 'x'.repeat(70_000) }])], 0).length < 61_000)
  assert.equal(failureOf([messages[0]!, msg('e', 'agent', [{ type: 'notice', level: 'error', text: 'Codex is not signed in.' }])], 0), 'Codex is not signed in.')
  assert.equal(failureOf(messages, 0), null)
})

test('what the called agent and the caller\'s own agent are told', () => {
  const lead = calledHistory({ title: 'Fix login', agentName: 'Claude Code' }, 'User: hi\n\nAssistant: hello')
  assert.ok(lead.includes('"Fix login"') && lead.includes('Claude Code') && lead.includes('User: hi') && lead.endsWith('The question:'))
  assert.ok(!calledHistory({ title: 'x', agentName: 'Codex' }, null).includes('That chat so far'))

  const first = carryEntry('Codex · GPT-5.5', 'is it safe?', 'Yes.', 'done')
  assert.ok(first.includes('Codex · GPT-5.5') && first.includes('is it safe?') && first.includes('Yes.'))
  assert.ok(carryEntry('Codex', 'q', '', 'stopped').includes('stopped'))
  assert.ok(carryEntry('Codex', 'q', 'not signed in', 'error').includes('not signed in'))
  const both = addCarry(addCarry(undefined, first), carryEntry('OpenCode', 'and you?', 'Also yes.', 'done'))
  assert.ok(both.startsWith('In this chat I asked Codex') && both.includes('Also yes.'))
  // Capped, newest kept.
  let big: string | undefined
  for (let i = 0; i < 10; i++) big = addCarry(big, carryEntry(`Agent ${i}`, 'q', 'y'.repeat(5000), 'done'))
  assert.ok(big!.length <= 12_010 && big!.includes('Agent 9') && !big!.includes('Agent 0'))
})

test('labels, the composer text and the list for list_agents', () => {
  assert.equal(callLabel('Codex', 'GPT-5.5'), 'Codex · GPT-5.5')
  assert.equal(callLabel('Codex', 'Default'), 'Codex')
  assert.equal(callLabel('Codex', null), 'Codex')
  assert.equal(askFor('codex'), '/ask codex ')
  assert.equal(askFor('codex', 'gpt-5.5'), '/ask codex:gpt-5.5 ')
  const list = agentList([{ id: 'codex', name: 'Codex', models: [{ id: 'default', label: 'Default' }, { id: 'gpt-5.5', label: 'GPT-5.5' }] }, { id: 'claude', name: 'Claude Code', current: true, models: [] }])
  assert.ok(list.includes('- codex: Codex. Models: default (Default), gpt-5.5 (GPT-5.5)'))
  assert.ok(list.includes('(the agent of this chat)'))
  assert.ok(agentList([]).startsWith('No agent'))
})
