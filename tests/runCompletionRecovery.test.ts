import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import { addMessage, applyBuild, applyCheck, applyPlan, applyTasks, canRecheck, newOrchestration, nextJob, normalizeOrchestration, requestRecheck, resume, startRun } from '../app/utils/orchestration.ts'
import { createControl, drive } from '../app/utils/orchestrationEngine.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'
import { ask } from '../app/utils/runDecisions.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { unwrapRun, wrapRun } from '../app/utils/sharedRuns.ts'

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

for (const change of ['phase', 'criteria', 'title', 'limit', 'plan', 'model', 'persona', 'decision', 'goal'] as const) {
  test('a changed ' + change + ' supersedes both valid and malformed check replies', async () => {
    for (const malformed of [false, true]) {
      const o = run()
      assert.equal(nextJob(o).kind, 'check')
      let turns = 0
      const end = await drive(o, { control: createControl(), save() {}, async runTurn(_, prompt) {
        turns++
        switch (change) {
          case 'phase': o.phases[0]!.revision = 55; break
          case 'title': o.phases[0]!.title = 'New requirements'; break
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
      if (change === 'goal') {
        const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
        assert.equal(saved.messages![0]!.answered, undefined)
        assert.equal(nextJob(saved).kind, 'steer')
      }
    }
  })
}

test('a follow-up quietly supersedes the completion reply without repair or an extra check', async () => {
  for (const repeat of [false, true]) {
    let o = run()
    const jobs: string[] = []
    const control = createControl()
    const execute = () => drive(o, { control: jobs.length ? createControl() : control, save() {},
      async runTurn(_, prompt, _opts, current) {
        const job = mockJobOf(prompt)!
        jobs.push(job)
        assert.ok(jobs.length <= 4)
        if (job === 'check' && (repeat || jobs.length === 1)) {
          addMessage(o, 'Please also mention the README')
          return { status: 'done', text: repeat ? mockTeamReply(prompt)! : 'missing' }
        }
        assert.ok(current?.())
        if (repeat && jobs.length === 2) control.pause()
        return { status: 'done', text: mockTeamReply(prompt)! }
      },
    })
    let end = await execute()
    if (repeat) {
      assert.deepEqual(end, { kind: 'paused', by: 'person' })
      delete o.attempts // optional telemetry is never the budget
      o = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
      resume(o)
      end = await execute()
    }
    assert.deepEqual(jobs, repeat ? ['check', 'steer', 'check', 'steer'] : ['check', 'steer', 'check', 'wrap'])
    assert.equal(end.kind, repeat ? 'paused' : 'done', o.note)
    assert.equal(o.checks, 2)
    assert.equal(o.noteCode, undefined)
    assert.equal(o.outcome?.kind, repeat ? 'incomplete' : 'complete')
  }
})

test('a follow-up received before the check starts leaves its budget intact', async () => {
  const o = run()
  const jobs: string[] = []
  const end = await drive(o, { control: createControl(), save() {},
    async runTurn(_, prompt, _opts, current) {
      jobs.push(mockJobOf(prompt)!)
      if (jobs.length === 1) addMessage(o, 'Please mention the README')
      if (!current?.()) return { status: 'stopped', notStarted: true, text: '' }
      return { status: 'done', text: mockTeamReply(prompt)! }
    },
  })
  assert.deepEqual(jobs, ['check', 'steer', 'check', 'wrap'])
  assert.equal(o.checks, 1)
  assert.equal(end.kind, 'done', o.note)
})

test('work added by the replacement check cannot buy a third check', async () => {
  const o = run()
  let checks = 0
  await drive(o, { control: createControl(), save() {},
    async runTurn(_, prompt) {
      if (mockJobOf(prompt) === 'check') {
        if (++checks === 1) addMessage(o, 'Please mention the README')
        return { status: 'done', text: '```mango-check\n{"complete":false,"phases":[{"title":"Tabs","goal":"Test tabs"}]}\n```' }
      }
      return { status: 'done', text: mockTeamReply(prompt)! }
    },
  })
  assert.equal(checks, 2)
  assert.equal(o.phases.length, 2)
  assert.equal(o.outcome?.reason, 'checkLimit', o.note)
  assert.equal(o.status, 'paused')
})

test('Pause before dispatch restores a worker without reporting a stopped chat', async () => {
  for (const inDriver of [false, true]) {
    const o = run(true)
    const control = createControl()
    let starts = 0
    const end = await drive(o, { control, save() {},
      async checkpoint() { if (!inDriver) control.pause() },
      async runTurn(_, _prompt, _opts, current) {
        starts++
        control.pause()
        assert.equal(current?.(), false)
        return { status: 'stopped', text: '', notStarted: true }
      },
    })
    assert.deepEqual(end, { kind: 'paused', by: 'person' })
    assert.equal(o.noteCode, undefined)
    assert.equal(o.phases[0]!.tasks![0]!.status, 'pending')
    assert.equal(starts, Number(inDriver))
  }
})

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
    if (++turns === 1) return { status: 'done', text: '{"complete":true}' }
    if (turns === 2) record.phases[0]!.revision = 55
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
  const o = run()
  const end = await drive(o, { control, save() {}, async runTurn() {
    turns++
    control.pause()
    return { status: 'done', text: 'missing' }
  } })
  assert.deepEqual(end, { kind: 'paused', by: 'person' })
  assert.equal(o.noteCode, undefined)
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

const reload = (o: Orchestration) => normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
const checkBlock = (complete: boolean, add = false) => '\x60\x60\x60mango-check\n' +
  JSON.stringify({ complete, phases: add ? [{ title: 'More', goal: 'More testing' }] : [] }) + '\n\x60\x60\x60'

test('checkLimit keeps the last explanation after a restart during added work', async () => {
  let o = run()
  const ctl = createControl()
  await drive(o, { control: ctl, save() { if (o.checks === 2) ctl.pause() },
    async runTurn(_, prompt) {
      if (mockJobOf(prompt) !== 'check') return { status: 'done', text: mockTeamReply(prompt)! }
      return { status: 'done', text: (o.checks ? 'Missing keyboard tests. password=private-value\n' + 'x'.repeat(800) : 'First') +
        '\n' + checkBlock(false, true) }
    } })
  assert.equal(o.lastCheck, 'added')
  assert.equal(o.checks, 2)
  o = reload(o)
  resume(o)
  const end = await drive(o, { control: createControl(), save() {}, async runTurn(_, prompt) {
    assert.equal(mockJobOf(prompt), 'build')
    return { status: 'done', text: mockTeamReply(prompt)! }
  } })
  assert.equal(end.kind, 'paused')
  const result = reload(o)
  assert.equal(result.outcome?.reason, 'checkLimit')
  assert.match(result.outcome!.detail!, /^Missing keyboard tests/)
  assert.ok(result.outcome!.detail!.length <= 600)
  assert.doesNotMatch(result.outcome!.detail!, /private-value|mango-check/)
  assert.equal(requestRecheck(result), false)
})

test('the checked revision survives a change of remote host alias but cannot be rebuilt from a changed checkpoint', async () => {
  const o = run()
  o.projectPath = 'env://host/dev/app'
  o.goal += ' in ' + o.projectPath
  applyCheck(o, { complete: true, phases: [] })
  assert.ok(o.checkedRevision)
  const copy = unwrapRun(wrapRun(JSON.stringify(o), null, { hostId: 'host', instance: 'dev' }), { hostId: 'elsewhere', instance: 'dev' })!
  const same = normalizeOrchestration(copy.raw)!
  assert.equal(nextJob(same).kind, 'wrap')
  for (const change of ['phase', 'goal', 'summary']) {
    const saved = structuredClone(o)
    if (change === 'phase') saved.phases[0]!.revision = 100
    if (change === 'goal') saved.goal = 'Do something else'
    if (change === 'summary') saved.phases[0]!.summary = 'Another implementation'
    const changed = reload(saved)
    assert.equal(changed.outcome?.reason, 'verification')
    resume(changed)
    let turns = 0
    const end = await drive(changed, { control: createControl(), save() {}, async runTurn() { turns++; throw Error() } })
    assert.equal(end.kind, 'paused')
    assert.equal(turns, 0)
    assert.equal(changed.summary, undefined)
  }
})

test('a sign-off hold during reload keeps the failed final push until it succeeds', async () => {
  let o = run()
  o.tracker = { kind: 'github', repo: 'team/app', push: true }
  o.settings.commit = true
  const jobs: string[] = []
  let pushes = 0
  const execute = () => drive(o, { control: createControl(), save() {},
    async runTurn(_, prompt) { jobs.push(mockJobOf(prompt)!); return { status: 'done', text: mockTeamReply(prompt)! } },
    async push() { if (++pushes === 1) throw Error('offline') },
  })
  assert.equal((await execute()).kind, 'paused')
  assert.equal(o.tracker.pushPending, true)
  o.settings.signOff = true
  o = reload(o)
  assert.equal(nextJob(o).kind, 'hold')
  assert.equal(o.tracker?.pushPending, true)
  o.settings.signOff = false
  resume(o)
  assert.equal((await execute()).kind, 'done', o.note)
  assert.equal(pushes, 2)
  assert.deepEqual(jobs, ['check', 'wrap'])
  assert.ok(!o.tracker?.pushPending)
})

for (const legacy of [false, true]) {
  test((legacy ? 'legacy missing verdict' : 'no progress') + ' requires explicit consent for one remaining check', async () => {
    const base = run()
    if (legacy) { delete base.format; base.checks = 1 }
    else applyCheck(base, { complete: false, phases: [] })
    const held = reload(base)
    assert.equal(held.outcome?.reason, legacy ? 'verification' : 'noProgress')
    assert.equal(nextJob(held).kind, 'hold')
    assert.equal(canRecheck(held), true)
    const blocked = reload(held)
    ask(blocked, { kind: 'question', phase: blocked.phases[0]!.id, revision: 1, question: 'Pending?' }, 1)
    assert.equal(requestRecheck(blocked), false)
    addMessage(held, 'New requirements')
    assert.equal(requestRecheck(held), false)
    for (const reply of ['missing', checkBlock(false, true), checkBlock(true)]) {
      let o = reload(base)
      assert.equal(requestRecheck(o), true)
      assert.equal(requestRecheck(o), false)
      o = reload(o)
      resume(o)
      const jobs: string[] = []
      const end = await drive(o, { control: createControl(), save() {}, async runTurn(_, prompt) {
        jobs.push(mockJobOf(prompt)!)
        return { status: 'done', text: jobs.length === 1 ? reply : mockTeamReply(prompt)! }
      } })
      const success = reply === checkBlock(true)
      assert.deepEqual(jobs, success ? ['check', 'wrap'] : ['check'])
      assert.equal(end.kind, success ? 'done' : 'paused')
      assert.equal(o.checks, 2)
      assert.equal(o.phases.length, 1)
      assert.equal(canRecheck(reload(o)), false)
    }
  })
}

test('a failed manual recheck cannot buy a retry on ordinary Resume', async () => {
  const o = run()
  applyCheck(o, { complete: false, phases: [] })
  const held = reload(o)
  assert.ok(requestRecheck(held))
  resume(held)
  let turns = 0
  const execute = () => drive(held, { control: createControl(), save() {}, async runTurn() {
    turns++
    return { status: 'error', text: '', error: 'failed' }
  } })
  assert.equal((await execute()).kind, 'paused')
  assert.equal(held.checks, 2)
  assert.equal(canRecheck(held), false)
  resume(held)
  assert.equal((await execute()).kind, 'paused')
  assert.equal(turns, 1)
})

test('Stop, a stale reply, a thrown turn and a crash cannot replay a paid manual recheck', async () => {
  for (const action of ['stop', 'stale', 'throw', 'crash']) {
    const o = run()
    applyCheck(o, { complete: false, phases: [] })
    let held = reload(o)
    assert.ok(requestRecheck(held))
    resume(held)
    const control = createControl()
    let saved: Orchestration | undefined
    let calls = 0
    await drive(held, { control, save() {}, async checkpoint() { saved = structuredClone(held) },
      async runTurn(_, prompt, opts, current, observer) {
        calls++
        observer!.started()
        if (action === 'stop') control.stop()
        if (action === 'stale') held.personas[0]!.model = 'different'
        if (action === 'throw' || action === 'crash') throw new Error('unavailable')
        return { status: 'done', text: checkBlock(true) }
      } })
    assert.ok(saved?.recheckInFlight)
    held = reload(action === 'crash' ? saved : held)
    resume(held)
    const end = await drive(held, { control: createControl(), save() {}, async runTurn() {
      calls++
      throw new Error('unrequested turn')
    } })
    assert.equal(end.kind, 'paused', action)
    assert.equal(calls, 1, action)
    assert.equal(held.outcome?.kind, 'incomplete', action)
    assert.equal(held.checks, 2, action)
  }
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

test('a rejected checkpoint leaves the paid recheck available on Resume', async () => {
  let o = run()
  applyCheck(o, { complete: false, phases: [] })
  o = reload(o)
  assert.ok(requestRecheck(o))
  resume(o)
  let calls = 0
  await drive(o, { control: createControl(), save() {},
    async checkpoint() { if (o.recheckInFlight) throw Error('disk full') },
    async runTurn() { calls++; throw Error('unexpected dispatch') },
  })
  assert.equal(calls, 0)
  assert.equal(o.checks, 1)
  assert.equal(o.recheckInFlight, undefined)
  o = reload(o)
  assert.equal(o.recheckRequested, true)
  resume(o)
  await drive(o, { control: createControl(), save() {}, async runTurn() {
    calls++
    return { status: 'done', text: checkBlock(false) }
  } })
  assert.equal(calls, 1)
  assert.equal(o.checks, 2)
  assert.equal(canRecheck(o), false)
})
