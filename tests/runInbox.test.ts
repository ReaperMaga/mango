import test from 'node:test'
import assert from 'node:assert/strict'
import type { Message, Part } from '../app/types/chat.ts'
import { addMessage, applyPlan, newOrchestration, startRun } from '../app/utils/orchestration.ts'
import { pausedComment, runIssue } from '../app/utils/orchestrationTracker.ts'
import { answerOutcome, applyInboxAction, runContext, observedChecks, validInboxFiles } from '../app/utils/runInbox.ts'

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

test('Ask Mango knows the whole run, resolves explicit phases and bounds previous turns without leaking private messages', () => {
  const o = planned()
  const phase = o.phases[0]!
  phase.summary = 'Done\npassword=hunter2'
  addMessage(o, 'Do not forward this message', { recipient: 'team' })
  const history = Array.from({ length: 5 }, (_, i) => ({ question: 'conversation-' + i, text: 'Phase 2\nToken: secret123' }))
  const result = runContext(o, 'What is Phase 1 doing?', o.phases[1]!.id, history)
  assert.equal(result.phaseId, phase.id)
  assert.match(result.prompt, /Export financial data/)
  assert.match(result.prompt, /conversation-4/)
  assert.match(result.prompt, /Build a shop/)
  assert.match(result.prompt, /Change email/)
  assert.match(result.prompt, /"askedAboutPhase":1/)
  assert.doesNotMatch(result.prompt, /hunter2|forward this message|secret123|conversation-0/)
  assert.equal(runContext(o, 'Phase 90', phase.id).phaseId, undefined)
})

test('Ask Mango keeps the reports of the phase asked about when a run is too long for all of them', () => {
  const o = planned()
  o.phases = Array.from({ length: 24 }, (_, i) => ({ ...structuredClone(o.phases[0]!), id: 'p' + i, title: 'Part ' + i, summary: `start-${i} ` + 'x'.repeat(2300) + ` end-${i}.` }))
  const { prompt } = runContext(o, 'How did it go?', 'p20')
  assert.ok(prompt.length < 50000)
  assert.match(prompt, /end-20\./)
  assert.match(prompt, /start-3 /)
  assert.doesNotMatch(prompt, /end-3\./)
})

test('Ask Mango distinguishes completion, exceptions, negative checks and stale proof', () => {
  const o = planned()
  o.status = 'done'
  o.checks = 1
  o.lastCheck = 'complete'
  for (const p of o.phases) p.status = 'done'
  const p = o.phases[0]!
  const prompt = () => runContext(o, 'Is the work verified?', p.id).prompt
  const state = (expected: string) => {
    assert.equal(answerOutcome(o).state, expected)
    assert.ok(prompt().includes('"state":"' + expected + '"'))
  }
  state('complete')
  p.closure = { at: 1, revision: p.revision ?? 0, exception: 'Skip visual review. password=private-value' }
  state('exceptions')
  assert.match(prompt(), /Skip visual review/)
  assert.doesNotMatch(prompt(), /private-value/)
  delete p.closure
  o.lastCheck = 'stuck'
  o.outcome = { kind: 'incomplete', reason: 'noProgress', at: 10, detail: 'Missing docs. token=private-key' }
  state('incomplete')
  assert.match(prompt(), /noProgress.*Missing docs/)
  assert.doesNotMatch(prompt(), /private-key/)
  o.lastCheck = 'complete'
  delete o.outcome
  p.revision = 2
  const c = p.criteria![0]!
  c.result = 'passed'
  c.required = true
  p.evidence = [{ id: 'old', source: 'tool', criterion: c.id, actor: 'agent', revision: 1, at: 1, exit: 0, summary: 'Old run' }]
  state('unverified')
  assert.match(prompt(), /"result":"unverified"/)
  assert.doesNotMatch(prompt(), /"result":"passed"/)
})

test('tool evidence requires a completed test command after the final file edit', () => {
  const phase = planned().phases[0]!
  const tool = (target: string, status: 'ok' | 'error' | 'running' = 'ok'): Part => ({ type: 'tool', target, tool: 'bash', status, exitCode: status === 'error' ? 1 : 0 })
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
    { type: 'tool', target: 'pnpm test', tool: 'bash', status: 'error', summary: 'exit 0', exitCode: 1 },
    { type: 'tool', target: 'pnpm test', tool: 'bash', status: 'ok', summary: 'exit 2', exitCode: 2 },
  ]
  assert.deepEqual(observedChecks(phase, turn).map(r => r.exit), [1, 2])
  const test = { type: 'tool', target: 'pnpm test', tool: 'bash', status: 'ok', exitCode: 0 } as const
  for (const row of [
    { ...test, exitCode: undefined }, { ...test, exitCode: undefined, summary: 'exit 0' },
    { ...test, exitCode: undefined, summary: '24 passed', output: '24 passed' },
    { ...test, exitCode: undefined, output: 'Started' }, { ...test, summary: 'partial output' },
    { ...test, exitCode: 0.1 }, { ...test, summary: 'still running' },
    { ...test, summary: 'in background' }, { ...test, summary: 'timed out' },
    { ...test, status: 'error' }, { ...test, target: 'vitest run --passWithNoTests' },
    { ...test, target: 'cargo test --no-run' }, { ...test, target: 'pytest --collect-only' },
    { ...test, target: 'sed -i s/ok/broken/ src/app.ts' }, { ...test, target: 'git apply patch' },
    { ...test, target: 'pnpm format' }, { ...test, target: 'delegate', tool: 'other' },
  ] as const) {
    turn[0]!.parts = [test, row]
    assert.deepEqual(observedChecks(phase, turn), [], JSON.stringify(row))
  }
  turn[0]!.parts = [test, { ...test, tool: 'read', target: 'a.ts' }]
  assert.equal(observedChecks(phase, turn)[0]?.exit, 0)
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

test('a check counts only in the start folder of a shell that keeps its folder', () => {
  const row = (target: string, status = 'ok') => ({ type: 'tool', id: 'x', tool: 'bash', target, status, exitCode: status === 'ok' ? 0 : 1, final: true, summary: '' })
  const say = (...parts: object[]) => [{ role: 'agent', parts }] as any
  const p = { criteria: [{ id: 'c1', description: 'pnpm test', method: 'test', required: true, result: 'pending' }] } as any
  const dir = 'C:\\work\\app'
  const count = (rows: object[], before: object[] = []) => observedChecks(p, say(...rows), { dir, before: say(...before) }).length
  const test = row('pnpm test')
  assert.equal(count([test]), 1)
  assert.equal(count([row('cd packages/tiny'), test]), 0)
  assert.equal(count([row('cd packages/tiny && ls'), test]), 0)
  assert.equal(count([test], [row('cd packages/tiny')]), 0, 'moved in an earlier turn')
  // Back by the full path, in the forms a Windows shell takes.
  for (const back of ['cd "C:/work/app"', 'cd /c/work/app/', "cd 'C:\\work\\app'", 'cd /c/work/app && git status']) {
    assert.equal(count([row('cd packages/tiny'), row(back), test]), 1, back)
  }
  for (const not of ['cd ..', 'cd -', 'cd /c/work/app && cd x', 'cd /c/work/app/x', 'popd']) assert.equal(count([row('cd packages/tiny'), row(not), test]), 0, not)
  assert.equal(count([row('cd packages/tiny'), row('cd /c/work/app', 'error'), test]), 0)
  // Each command has a shell of its own (Codex): nothing carries over.
  assert.equal(observedChecks(p, say(row('cd packages/tiny'), test)).length, 1)
})
