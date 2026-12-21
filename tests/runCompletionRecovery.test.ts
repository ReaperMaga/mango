import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import { addMessage, applyBuild, applyPlan, applyTasks, newOrchestration, nextJob, normalizeOrchestration, resume, startRun } from '../app/utils/orchestration.ts'
import { createControl, drive } from '../app/utils/orchestrationEngine.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'
import { ask } from '../app/utils/runDecisions.ts'
import { mockTeamReply } from '../app/utils/mockTeam.ts'

const model = { agent: 'codex' as const, model: 'default' }
function run(worker = false) {
  const o = newOrchestration('/app', model)
  o.goal = 'Support keyboard navigation'
  if (worker) assert.ok(setWorkerGroups(o, [{ ...model, id: 'group', count: 1 }]))
  startRun(o)
  applyPlan(o, { phases: [{ title: 'Focus', goal: o.goal }] })
  if (worker) applyTasks(o, 0, [{ key: 'widget', persona: '', title: 'Widget', brief: 'Add focus', writes: ['widget.ts'] }])
  else applyBuild(o, 0, 'Implemented')
  return o
}

for (const change of ['phase', 'criteria', 'limit', 'plan', 'model', 'persona', 'decision', 'goal', 'message'] as const) {
  test('a changed ' + change + ' supersedes both valid and malformed check replies', async () => {
    for (const malformed of [false, true]) {
      const o = run()
      assert.equal(nextJob(o).kind, 'check')
      let turns = 0
      const end = await drive(o, { control: createControl(), save() {}, async runTurn(_, prompt) {
        turns++
        switch (change) {
          case 'phase': o.phases[0]!.revision = 55; break
          case 'criteria': o.phases[0]!.checks = ['Also test focus']; break
          case 'limit': o.settings.reviewRounds++; break
          case 'plan': o.plan = { revision: 3, history: [] }; break
          case 'model': o.personas[0]!.model = 'other'; break
          case 'persona': o.personas[0] = { ...o.personas[0]! }; break
          case 'decision': ask(o, { kind: 'closure', revision: 0, question: 'Review?' }, Date.now()); break
          default: addMessage(o, 'Also support tabs', { goal: change === 'goal' })
        }
        return { status: 'done', text: malformed ? 'missing' : mockTeamReply(prompt)! }
      } })
      assert.equal(end.kind, 'paused')
      assert.equal(turns, 1)
      assert.equal(o.checks, 0)
      assert.equal(o.summary, undefined)
      if (change === 'goal' || change === 'message') {
        const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
        assert.equal(saved.messages![0]!.answered, undefined)
        assert.equal(nextJob(saved).kind, 'steer')
      }
    }
  })
}

test('a damaged check record without a summary cannot authorize a fresh check on recovery', async () => {
  for (const format of [undefined, 2]) {
    const saved = normalizeOrchestration({ ...run(), format, checks: 9, lastCheck: 'added' })!
    const restored = normalizeOrchestration(JSON.parse(JSON.stringify(saved)))!
    assert.equal(restored.outcome?.reason, 'verification')
    resume(restored)
    assert.equal(nextJob(restored).kind, 'hold')
    await drive(restored, { control: createControl(), save() {}, async runTurn() { assert.fail('Unexpected agent turn') } })
    assert.equal(restored.status, 'paused')
  }
})

test('checkpoint revocation prevents dispatch, and a replacement dispatch keeps its message', async () => {
  for (const before of [true, false]) {
    const o = run(true)
    const task = o.phases[0]!.tasks![0]!
    const message = addMessage(o, 'Check tab order', { recipient: o.personas[1]!.id })!
    let turns = 0
    const end = await drive(o, { control: createControl(), save() {},
      async checkpoint() { if (before) task.dispatch = 'new' },
      async runTurn() {
        turns++
        task.dispatch = 'new'
        return { status: 'done', text: 'Old report' }
      },
    })
    assert.equal(end.kind, 'paused')
    assert.equal(turns, before ? 0 : 1)
    assert.equal(task.report, undefined)
    assert.equal(message.delivered, undefined)
  }
})

test('a changed phase during wrap revokes the check through reload and Resume', async () => {
  const o = run()
  let turns = 0
  const driveRun = (record: Orchestration) => drive(record, { control: createControl(), save() {}, async runTurn(_, prompt) {
    if (++turns === 2) record.phases[0]!.revision = 55
    return { status: 'done', text: mockTeamReply(prompt)! }
  } })
  assert.equal((await driveRun(o)).kind, 'paused')
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.equal(saved.outcome?.kind, 'incomplete')
  assert.equal(saved.summary, undefined)
  resume(saved)
  assert.equal((await driveRun(saved)).kind, 'paused')
  assert.equal(turns, 2)
})

test('Pause while parsing the check prevents a repair turn', async () => {
  const control = createControl()
  let turns = 0
  const end = await drive(run(), { control, save() {}, async runTurn() {
    turns++
    control.pause()
    return { status: 'done', text: 'missing' }
  } })
  assert.equal(end.kind, 'paused')
  assert.equal(turns, 1)
})

test('a negative check retains a bounded, redacted explanation through reload', async () => {
  const o = run()
  const text = 'Keyboard focus is missing. token=private-value\n' + 'x'.repeat(800) +
    '\n```mango-check\n{"complete":false,"phases":[]}\n```'
  await drive(o, { control: createControl(), save() {}, async runTurn() { return { status: 'done', text } } })
  const detail = normalizeOrchestration(o)!.outcome!.detail!
  assert.match(detail, /^Keyboard focus is missing/)
  assert.ok(detail.length <= 600)
  assert.doesNotMatch(detail, /private-value|mango-check/)
})

test('interruption clears a saved wake-up while preserving the unanswered decision', () => {
  const o = run()
  o.waiting = true
  ask(o, { kind: 'question', phase: o.phases[0]!.id, revision: 1, question: 'Confirm?' }, Date.now())
  const recovered = normalizeOrchestration(o)!
  assert.equal(recovered.waiting, undefined)
  assert.equal(recovered.decisions![0]!.status, 'pending')
  assert.equal(nextJob(recovered).kind, 'hold')
})

test('a decision arriving at the publication checkpoint blocks the saved final push', async () => {
  const o = run()
  o.tracker = { kind: 'github', repo: 'team/app', push: true }
  o.settings.commit = true
  let pushes = 0
  const end = await drive(o, { control: createControl(), save() {},
    async runTurn(_, prompt) { return { status: 'done', text: mockTeamReply(prompt)! } },
    async checkpoint() {
      if (o.tracker?.pushPending) ask(o, { kind: 'closure', revision: 1, question: 'Approve?' }, Date.now())
    },
    async push() { pushes++ },
  })
  assert.equal(end.kind, 'paused')
  assert.equal(o.decisions?.at(-1)?.status, 'pending')
  assert.equal(pushes, 0)
  assert.ok(o.summary)
})
