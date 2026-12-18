import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Message } from '../app/types/chat.ts'
import { activeResponse, replyPreview, replyPrompt, steerReply } from '../app/utils/replies.ts'
import { transcript } from '../app/utils/transcript.ts'

const ask: Message = { id: 'a', createdAt: 1, role: 'user', parts: [{ type: 'text', text: 'Add search' }] }
const answer: Message = {
  id: 'b', createdAt: 2, role: 'agent',
  parts: [
    { type: 'text', text: 'Checking the list.' },
    { type: 'thinking', text: 'private', seconds: 1 },
    { type: 'tool', tool: 'read', target: 'list.ts', output: 'private', status: 'ok' },
    { type: 'text', text: 'Search added.\nTry it now.' },
  ],
}
const messages = [ask, answer]

test('ordinary messages wait, only an explicit reply steers a supported turn', () => {
  for (const agent of ['claude', 'codex', 'deepseek'] as const) {
    assert.equal(steerReply(agent, false, 'Later'), false)
    assert.equal(steerReply(agent, true, 'Add a filter'), true)
    assert.equal(steerReply(agent, true, '/compact'), false)
  }
  assert.equal(steerReply('opencode', true, 'Add a filter'), false)
})

test('steering keeps the current step visible until work continues below the addition', () => {
  const empty = { ...answer, id: 'next', parts: [] }
  const during = [...messages, ask, empty]
  assert.equal(activeResponse(during), undefined)
  assert.equal(activeResponse(during, 0), answer)
  assert.equal(activeResponse(during, 2), undefined)
  const next = { ...answer, id: 'next' }
  assert.equal(activeResponse([...during, next], 0), next)
})

test('reply context distinguishes authors, quotes each line and leaves the new text separate', () => {
  assert.equal(replyPreview(answer), 'Search added. Try it now.')
  assert.equal(replyPrompt(messages, 'Also folders', 'a'), '[Quoted user message for context only]\n> Add search\n\n[User reply]\nAlso folders')
  assert.equal(replyPrompt(messages, 'Thanks', 'b'), '[Quoted assistant message for context only]\n> Checking the list.\n> \n> Search added.\n> Try it now.\n\n[User reply]\nThanks')
})

test('old chats, missing original messages and slash commands keep their prompt', () => {
  assert.equal(replyPrompt(messages, 'Hello'), 'Hello')
  assert.equal(replyPrompt(messages, 'Hello', 'gone'), 'Hello')
  assert.equal(replyPrompt(messages, '/compact', 'a'), '/compact')
  assert.equal(replyPrompt(messages, '/review changes', 'b'), '/review changes')
})

test('a reply to an attachment uses the name without sending the file again', () => {
  const attachment = { id: 'f', name: 'shot.png', path: '/private/shot.png', kind: 'image' as const, size: 3, mime: 'image/png' }
  const source = { ...ask, parts: [], attachments: [attachment] }
  assert.equal(replyPreview(source), 'shot.png')
  assert.match(replyPrompt([source], 'This one', 'a'), /> shot.png\n/)
})

test('long quotes keep the start and conclusion, with a shorter single-line preview', () => {
  const source: Message = { ...answer, parts: [{ type: 'text', text: 'Start\n' + 'x'.repeat(10000) + 'End' }] }
  assert.equal(replyPreview(source).length, 200)
  assert.match(replyPreview(source), /^Start x+…$/)
  const prompt = replyPrompt([source], 'Follow up', 'b')
  assert.ok(prompt.length < 6200)
  assert.match(prompt, /> Start\n> x+\n> …\n> x+End/)
})

test('branch and edit transcripts preserve the reference without nesting quotations', () => {
  const reply = { ...ask, id: 'c', replyTo: 'b', parts: [{ type: 'text' as const, text: 'Change it' }] }
  assert.match(transcript([...messages, reply])!, /User: \[Reply to Assistant: .*Search added\. Try it now\.\]\nChange it/)
  assert.doesNotMatch(replyPrompt([...messages, reply], 'Again', 'c'), /Search added/)
})
