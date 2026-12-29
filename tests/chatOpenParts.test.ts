/**
 * What of a chat still goes on while another computer works in it (`openParts` in `app/types/chat.ts`): loading ends it, showing puts it back.
 *
 *   node --test tests/chatOpenParts.test.ts      (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { startTurn } from '../app/coordinator/turn.ts'
import { openParts, withOpenParts, type Message, type Part, type Thread } from '../app/types/chat.ts'

const say = (id: string, ...parts: Part[]): Message => ({ id, role: 'agent', createdAt: 1, parts })
const step = (target: string, status: 'running' | 'ok' | 'error'): Part => ({ type: 'tool', tool: 'bash', target, status })
/** As loading a chat leaves it. */
const ended = (messages: Message[]): Message[] => messages.map(m => ({ ...m, parts: m.parts.map((p): Part =>
  p.type === 'tool' && p.status === 'running' ? { ...p, status: 'error', summary: 'did not finish' } : p.type === 'approval' && p.state === 'pending' ? { ...p, state: 'cancelled' } : p) }))

test('steps under way and open questions come back where they were', () => {
  const asks: Part = { type: 'approval', command: 'rm x', reason: '', state: 'pending' }
  const raw = [say('a', step('one', 'ok')), say('b', step('two', 'error'), step('three', 'running')), say('c', { type: 'text', text: 'Hm' }, asks)]
  const here = ended(raw)
  assert.deepEqual(withOpenParts(here, openParts(raw, true)), raw)
  assert.deepEqual(withOpenParts(here, openParts(raw, false)), [raw[0], raw[1], here[2]], 'without what waits for the user')
  assert.equal((here[1]!.parts[1] as { status: string }).status, 'error', 'what is saved stays as it was loaded')
  // Messages with nothing open are the same ones, so nothing else is drawn again.
  assert.equal(withOpenParts(here, openParts(raw, true))[0], here[0])
  assert.equal(withOpenParts(here, {}), here)
  assert.equal(withOpenParts(here, { gone: { 0: asks } }), here)
})

test('a step stays under way when words were handed to the agent meanwhile', () => {
  const t = { id: 't', agent: 'claude', model: 'opus', status: 'idle', messages: [] } as unknown as Thread
  const turn = startTurn(t, { changed() {}, approval() {}, question() {} })
  turn.emit({ type: 'tool-start', id: 'x', tool: 'bash', target: 'pnpm test' })
  turn.steered('Also show the VAT')
  const shown = withOpenParts(ended(t.messages), openParts(t.messages, true))
  assert.deepEqual(shown.flatMap(m => m.parts).map(p => (p.type === 'tool' ? p.status : p.type)), ['running', 'text'])
})
