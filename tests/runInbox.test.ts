import test from 'node:test'
import assert from 'node:assert/strict'
import type { Message, Part } from '../app/types/chat.ts'
import { addMessage, applyPlan, newOrchestration, startRun } from '../app/utils/orchestration.ts'
import { pausedComment, runIssue } from '../app/utils/orchestrationTracker.ts'
import { applyInboxAction, runContext, observedChecks, validInboxFiles } from '../app/utils/runInbox.ts'

function planned() {
  const run = newOrchestration('/work/repo', { agent: 'codex', model: 'default' })
  run.goal = 'Build a shop'
  startRun(run)
  applyPlan(run, { phases: [
    { title: 'Receipts', goal: 'Export financial data', checks: ['pnpm test'] },
    { title: 'Settings', goal: 'Change email' },
  ] })
  return run
}

test('Ask Mango resolves explicit phases and bounds previous turns without leaking private messages', () => {
  const o = planned()
  const phase = o.phases[0]!
  phase.summary = 'Done\npassword=hunter2'
  addMessage(o, 'Do not forward this message', { recipient: 'team' })
  const history = Array.from({ length: 5 }, (_, i) => ({ question: 'conversation-' + i, text: 'Phase 2\nToken: secret123' }))
  const result = runContext(o, 'What is Phase 1 doing?', o.phases[1]!.id, history)
  assert.equal(result.phaseId, phase.id)
  assert.match(result.prompt, /Export financial data/)
  assert.match(result.prompt, /conversation-4/)
  assert.doesNotMatch(result.prompt, /hunter2|forward this message|secret123|conversation-0|Change email/)
  assert.equal(runContext(o, 'Phase 90', phase.id).phaseId, undefined)
})

test('tool evidence requires a completed test command after the final file edit', () => {
  const phase = planned().phases[0]!
  const tool = (target: string, status: 'ok' | 'error' | 'running' = 'ok'): Part => ({ type: 'tool', target, tool: 'bash', status })
  const turn: Message[] = [{ id: 'm', createdAt: 0, role: 'agent', parts: [
    tool('pnpm test'), { type: 'tool', tool: 'edit', target: 'checkout.ts', status: 'ok' },
    { type: 'text', text: 'pnpm test passed' }, tool('pnpm test', 'running'), tool('pnpm test && echo ok'),
    tool('pnpm test', 'error'),
  ] }]
  const rows = observedChecks(phase, turn)
  assert.equal(rows.length, 1)
  assert.equal(rows[0]!.exit, 1)
  assert.equal(rows[0]!.criterion, phase.criteria![0]!.id)
  turn[0]!.parts = [
    { type: 'tool', target: 'pnpm test', tool: 'bash', status: 'error', summary: 'exit 0' },
    { type: 'tool', target: 'pnpm test', tool: 'bash', status: 'ok', summary: 'exit 2' },
  ]
  assert.deepEqual(observedChecks(phase, turn).map(r => r.exit), [1, 2])
})

test('coordinator feedback validates the recipient and cannot inject a prior response or arbitrary paths', () => {
  const run = planned()
  const item = { id: 'one', text: 'Change contrast', priority: 'normal', status: 'verified', response: 'already done',
    responseAttachments: [{ path: '/private/data' }] } as const
  assert.equal(validInboxFiles([{ path: '../secret' }] as never, false), null)
  assert.equal(applyInboxAction(run, { kind: 'review', items: [{ ...item, responseAttachments: [], task: 'unknown' }] }, 'bad'), false)
  assert.ok(applyInboxAction(run, { kind: 'review', items: [item as never] }, 'batch'))
  const saved = run.batches![0]!.items[0]!
  assert.equal(saved.status, 'open')
  assert.equal(saved.response, undefined)
  assert.equal(saved.responseAttachments, undefined)
  assert.equal(applyInboxAction(run, { kind: 'review', items: [saved] }, 'batch'), false)
})

test('tracker output omits private decision text, credentials and absolute paths', () => {
  const o = planned()
  o.goal = 'Clean /home/somebody/project/tests\npassword=hunter2'
  o.note = 'Should we halt the shipment?'
  addMessage(o, 'Private context')
  assert.doesNotMatch(runIssue(o).body, /somebody|hunter2/)
  assert.doesNotMatch(pausedComment(o), /shipment|Private context/)
})
