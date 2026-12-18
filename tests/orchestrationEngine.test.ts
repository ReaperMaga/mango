import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import { newOrchestration, newPersona, nextJob, normalizeOrchestration, resume, startRun } from '../app/utils/orchestration.ts'
import { createControl, drive, type Control, type TurnResult } from '../app/utils/orchestrationEngine.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'

const D = { agent: 'claude' as const, model: 'opus', effort: 'high' }

function team(workers: number, reviewers: number, settings: Partial<Orchestration['settings']> = {}): Orchestration {
  const o = newOrchestration('/p', { ...D, mode: 'auto' }, 1000)
  o.goal = 'Build an invoicing web app'
  o.personas[0]!.id = 'lead'
  for (let i = 0; i < workers; i++) o.personas.push({ ...newPersona('worker', D, 'builder'), id: `w${i}`, name: `Worker ${i}` })
  for (let i = 0; i < reviewers; i++) o.personas.push({ ...newPersona('reviewer', D), id: `r${i}`, name: `Reviewer ${i}`, focus: 'things' })
  Object.assign(o.settings, settings)
  return o
}

const tick = () => new Promise(r => setTimeout(r, 0))

/**
 * A scripted team: every persona answers as the preview's simulated one does (`mockTeamReply`), after a tick,
 * unless `script` says otherwise. Records each turn, how many ran at once, and whether a persona ever had two.
 */
function fakeTeam(o: Orchestration, script: (persona: string, prompt: string, n: number) => TurnResult | 'hold' | null = () => null) {
  const log: Array<{ persona: string; prompt: string; job: string | null }> = []
  const running = new Set<string>()
  let maxWorkers = 0
  let twice = false
  const held: Array<{ persona: string; release: (r?: TurnResult) => void }> = []
  const runTurn = async (persona: string, prompt: string): Promise<TurnResult> => {
    if (running.has(persona)) twice = true
    running.add(persona)
    const workers = [...running].filter(p => p.startsWith('w')).length
    maxWorkers = Math.max(maxWorkers, workers)
    log.push({ persona, prompt, job: mockJobOf(prompt) })
    try {
      const scripted = script(persona, prompt, log.length)
      const reply = (): TurnResult => ({ status: 'done', text: mockTeamReply(prompt) ?? 'ok' })
      if (scripted === 'hold') return await new Promise<TurnResult>(resolve => held.push({ persona, release: r => resolve(r ?? reply()) }))
      await tick()
      return scripted ?? reply()
    } finally {
      running.delete(persona)
    }
  }
  return { runTurn, log, held, get maxWorkers() { return maxWorkers }, get twice() { return twice } }
}

function deps(f: { runTurn: (p: string, s: string) => Promise<TurnResult> }, control: Control = createControl()) {
  let saves = 0
  return { runTurn: f.runTurn, save: () => { saves++ }, control, get saves() { return saves } }
}

test('a whole run with workers and reviewers ends done, in parallel within its limit', async () => {
  const o = team(3, 2, { parallel: 2, reviewRounds: 2 })
  startRun(o, 1)
  const f = fakeTeam(o)
  const d = deps(f)
  const end = await drive(o, d)
  assert.deepEqual(end, { kind: 'done' })
  assert.equal(o.status, 'done')
  assert.equal(o.phases.length, 4)
  assert.ok(o.phases.every(p => p.status === 'done'))
  assert.equal(nextJob(o).kind, 'done')
  // Every phase: one round asking for changes, a fix, then approval; the minors are deferred.
  for (const p of o.phases) {
    assert.equal(p.rounds.length, 2)
    assert.ok(p.rounds[0]!.fixed)
    assert.ok(p.rounds[1]!.reviews.every(v => v.verdict === 'approve'))
  }
  assert.ok(o.summary)
  assert.equal(f.maxWorkers, 2)
  assert.equal(f.twice, false)
  assert.ok(d.saves > 10)
  // Workers' tasks went to workers, and reviewers only reviewed.
  assert.ok(f.log.filter(l => l.job === 'review').every(l => l.persona.startsWith('r')))
  assert.ok(f.log.filter(l => l.job === 'work').every(l => l.persona.startsWith('w')))
})

test('parallel 1 runs one task at a time; a team of only the lead builds alone', async () => {
  const o = team(3, 0, { parallel: 1 })
  startRun(o, 1)
  const f = fakeTeam(o)
  assert.deepEqual(await drive(o, deps(f)), { kind: 'done' })
  assert.equal(f.maxWorkers, 1)

  const solo = team(0, 0)
  startRun(solo, 1)
  const g = fakeTeam(solo)
  assert.deepEqual(await drive(solo, deps(g)), { kind: 'done' })
  assert.deepEqual([...new Set(g.log.map(l => l.persona))], ['lead'])
  assert.deepEqual(g.log.map(l => l.job), ['plan', 'build', 'build', 'build', 'build', 'check', 'wrap'])
})

test('reviews of one round run at the same time', async () => {
  const o = team(0, 3, { reviewRounds: 1 })
  startRun(o, 1)
  let reviewsAtOnce = 0
  let now = 0
  const f = fakeTeam(o, (p, prompt) => {
    if (mockJobOf(prompt) === 'review') { now++; reviewsAtOnce = Math.max(reviewsAtOnce, now) }
    return null
  })
  const wrapped = { runTurn: async (p: string, s: string) => { try { return await f.runTurn(p, s) } finally { if (mockJobOf(s) === 'review') now-- } } }
  assert.deepEqual(await drive(o, deps(wrapped)), { kind: 'done' })
  assert.equal(reviewsAtOnce, 3)
  // One round only: the findings could not be fixed and looked at again, so they were deferred.
  assert.ok(o.phases.every(p => p.rounds.length === 1 && !p.rounds[0]!.fixed))
})

test('pause lets the turns going finish and applies them, then resume goes on to the end', async () => {
  const o = team(2, 0, { parallel: 2 })
  startRun(o, 1)
  const control = createControl()
  const f = fakeTeam(o, (p, prompt) => (mockJobOf(prompt) === 'work' ? 'hold' : null))
  const running = drive(o, deps(f, control))
  while (f.held.length < 2) await tick()
  control.pause()
  await tick()
  assert.equal(o.status, 'running', 'still running while its turns go on')
  for (const h of f.held.splice(0)) h.release()
  const end = await running
  assert.deepEqual(end, { kind: 'paused', by: 'person' })
  assert.equal(o.status, 'paused')
  assert.equal(o.note, undefined)
  // Both reports were applied, and nothing new started (the build waits).
  assert.ok(o.phases[0]!.tasks!.every(t => t.status === 'done' && t.report))
  assert.equal(o.phases[0]!.summary, undefined)
  const turns = f.log.length

  resume(o, 2)
  const g = fakeTeam(o)
  assert.deepEqual(await drive(o, deps(g)), { kind: 'done' })
  assert.equal(g.log[0]!.job, 'build')
  assert.ok(turns > 0)
})

test('stop discards the turns in flight, puts their tasks back, and resume sends them again', async () => {
  const o = team(2, 0, { parallel: 2 })
  startRun(o, 1)
  const control = createControl()
  const f = fakeTeam(o, (p, prompt) => (mockJobOf(prompt) === 'work' ? 'hold' : null))
  const running = drive(o, deps(f, control))
  while (f.held.length < 2) await tick()
  control.stop()
  // The store interrupts the chats: one turn says stopped, the other had finished meanwhile. Both are dropped.
  f.held[0]!.release({ status: 'stopped', text: '' })
  f.held[1]!.release()
  assert.deepEqual(await running, { kind: 'stopped' })
  assert.equal(o.status, 'paused')
  assert.equal(o.noteCode?.code, 'stopped')
  assert.equal(o.events.at(-1)!.kind, 'stopped')
  assert.ok(o.phases[0]!.tasks!.every(t => t.status === 'pending' && !t.report))

  resume(o, 2)
  const g = fakeTeam(o)
  assert.deepEqual(await drive(o, deps(g)), { kind: 'done' })
  assert.deepEqual(g.log.slice(0, 2).map(l => l.job), ['work', 'work'])
})

test('a failed turn pauses the run with a note naming the persona; resume sends the job again', async () => {
  const o = team(0, 1)
  startRun(o, 1)
  let failed = false
  const f = fakeTeam(o, (p, prompt) => {
    if (!failed && mockJobOf(prompt) === 'build') { failed = true; return { status: 'error', text: '', error: 'Rate limited.' } }
    return null
  })
  assert.deepEqual(await drive(o, deps(f)), { kind: 'paused', by: 'engine' })
  assert.equal(o.status, 'paused')
  assert.deepEqual(o.noteCode, { code: 'turnError', persona: 'lead', detail: 'Rate limited.' })
  assert.match(o.note!, /^Lead's turn failed: Rate limited\. Resume/)
  const n = f.log.length
  // No retry of its own.
  assert.equal(f.log.filter(l => l.job === 'build').length, 1)

  resume(o, 2)
  assert.deepEqual(await drive(o, deps(f)), { kind: 'done' })
  assert.equal(f.log[n]!.job, 'build')
  assert.equal(o.noteCode, undefined)
})

test('a turn stopped in its chat pauses; another turn going at the time still lands', async () => {
  const o = team(2, 0, { parallel: 2 })
  startRun(o, 1)
  const f = fakeTeam(o, (p, prompt) => (mockJobOf(prompt) === 'work' && p === 'w0' ? { status: 'stopped', text: '' } : null))
  assert.deepEqual(await drive(o, deps(f)), { kind: 'paused', by: 'engine' })
  assert.deepEqual(o.noteCode, { code: 'turnStopped', persona: 'w0' })
  const tasks = o.phases[0]!.tasks!
  assert.equal(tasks.find(t => t.persona === 'w1')!.status, 'done')
  assert.equal(tasks.find(t => t.persona === 'w0')!.status, 'working')
  resume(o, 2)
  assert.equal(tasks.find(t => t.persona === 'w0')!.status, 'pending')
})

test("a worker's failed turn fails its task and the run goes on to the lead's build", async () => {
  const o = team(2, 0, { parallel: 2 })
  startRun(o, 1)
  let once = false
  const f = fakeTeam(o, (p, prompt) => {
    if (!once && p === 'w1' && mockJobOf(prompt) === 'work') { once = true; return { status: 'error', text: '', error: 'CLI crashed' } }
    return null
  })
  assert.deepEqual(await drive(o, deps(f)), { kind: 'done' })
  const t = o.phases[0]!.tasks!.find(x => x.persona === 'w1')!
  assert.equal(t.status, 'failed')
  assert.match(t.report!, /CLI crashed/)
  const build = f.log.find(l => l.job === 'build')!.prompt
  assert.match(build, /FAILED\.\n {2}The worker's turn failed: CLI crashed/)
})

test('a reply without its block is asked for once more in the same chat; twice is a pause', async () => {
  const o = team(0, 0)
  startRun(o, 1)
  let first = true
  const f = fakeTeam(o, (p, prompt) => {
    if (first && mockJobOf(prompt) === 'plan') { first = false; return { status: 'done', text: 'I planned it but forgot the block.' } }
    return null
  })
  assert.deepEqual(await drive(o, deps(f)), { kind: 'done' })
  assert.deepEqual(f.log.slice(0, 2).map(l => [l.persona, l.job]), [['lead', 'plan'], ['lead', 'repair']])
  assert.match(f.log[1]!.prompt, /`mango-plan`/)

  const r = team(0, 1)
  startRun(r, 1)
  const g = fakeTeam(r, (p, prompt) => (p === 'r0' ? { status: 'done', text: 'Looks fine to me.' } : null))
  assert.deepEqual(await drive(r, deps(g)), { kind: 'paused', by: 'engine' })
  assert.deepEqual(r.noteCode, { code: 'unreadable', persona: 'r0', tag: 'mango-review' })
  assert.match(r.note!, /Reviewer 0 replied twice without a readable mango-review block/)
  assert.equal(g.log.filter(l => l.persona === 'r0').length, 2)
})

test('the block is also found earlier in the turn, before its last step', async () => {
  const o = team(0, 0)
  startRun(o, 1)
  const f = fakeTeam(o, (p, prompt) => (mockJobOf(prompt) === 'plan' ? { status: 'done', text: 'Done.', full: mockTeamReply(prompt)! + '\n\nDone.' } : null))
  assert.deepEqual(await drive(o, deps(f)), { kind: 'done' })
  assert.ok(!f.log.some(l => l.job === 'repair'))
})

test('a run saved mid-way loads paused and resumes after a restart', async () => {
  const o = team(2, 1)
  startRun(o, 1)
  const control = createControl()
  const f = fakeTeam(o, (p, prompt) => (mockJobOf(prompt) === 'review' ? 'hold' : null))
  const running = drive(o, deps(f, control))
  while (!f.held.length) await tick()
  // The app closes: what was last saved is the record as it is now.
  const saved = JSON.parse(JSON.stringify(o))
  control.stop()
  f.held[0]!.release({ status: 'stopped', text: '' })
  await running

  const back = normalizeOrchestration(saved)!
  assert.equal(back.status, 'paused')
  assert.equal(back.noteCode?.code, 'closed')
  resume(back, 5)
  const g = fakeTeam(back)
  assert.deepEqual(await drive(back, deps(g)), { kind: 'done' })
  assert.equal(g.log[0]!.job, 'review')
  assert.equal(g.twice, false)
})

test('a run whose turn throws pauses, and a run with no lead fails', async () => {
  const o = team(0, 0)
  startRun(o, 1)
  assert.deepEqual(await drive(o, { runTurn: () => Promise.reject(new Error('chat gone')), save() {}, control: createControl() }), { kind: 'paused', by: 'engine' })
  assert.equal(o.noteCode?.detail, 'chat gone')

  const n = team(1, 0)
  n.personas = n.personas.filter(p => p.role !== 'lead')
  startRun(n, 1)
  assert.deepEqual(await drive(n, deps(fakeTeam(n))), { kind: 'failed' })
  assert.equal(n.status, 'failed')
  assert.equal(n.noteCode?.code, 'noLead')
})

test('the simulated team answers every job with a readable block', () => {
  const o = team(2, 1)
  const reply = mockTeamReply('Design a team of AI agents that will build the software described below together.\n\nWhat to build:\nAn invoicing web app with logins\n\nMake 5 personas.')!
  assert.match(reply, /```mango-team/)
  assert.equal(mockJobOf('Plan the work for the team\'s goal.'), 'plan')
  assert.equal(mockJobOf('something else'), null)
  void o
})
