import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import {
  AFTER_PHASES, MAX_CHECKS, MAX_MESSAGES, MAX_PHASES, addMessage, applyCheck, applyPlan, applySteer, beginJob, canMessage, closePhase, liveMessagePrompt,
  messageLines, newOrchestration, newPersona, nextJob, normalizeOrchestration, parseSteer, promptFor, replyTagOf, startRun,
  resume, talkKey, waitingMessages,
} from '../app/utils/orchestration.ts'
import { phaseToRead, phasesToRewrite } from '../app/utils/orchestrationTracker.ts'
import { createControl, drive, type TurnResult } from '../app/utils/orchestrationEngine.ts'
import type { TrackerDeps } from '../app/utils/orchestrationTracker.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { runOutcome } from '../app/utils/runFacts.ts'

const D = { agent: 'claude' as const, model: 'opus', effort: 'high' }
const block = (tag: string, v: unknown) => `Some prose first.\n\n\`\`\`${tag}\n${JSON.stringify(v, null, 2)}\n\`\`\`\n`

function team(workers = 0, reviewers = 0): Orchestration {
  const o = newOrchestration('/p', { ...D, mode: 'auto' }, 1000)
  o.goal = 'Build an invoicing web app'
  o.personas[0]!.id = 'lead'
  for (let i = 0; i < workers; i++) o.personas.push({ ...newPersona('worker', D, 'builder'), id: `w${i}`, name: `Worker ${i}` })
  for (let i = 0; i < reviewers; i++) o.personas.push({ ...newPersona('reviewer', D), id: `r${i}`, name: `Reviewer ${i}`, focus: 'things' })
  return o
}

/** A started run, planned with phases A..D (none begun). */
function planned(workers = 0, reviewers = 0): Orchestration {
  const o = team(workers, reviewers)
  startRun(o, 2000)
  applyPlan(o, { phases: ['A', 'B', 'C', 'D'].map(t => ({ title: t, goal: `${t} goal` })) }, 2100)
  return o
}

const steerOf = (o: Orchestration) => {
  const j = nextJob(o)
  assert.equal(j.kind, 'steer')
  return j as Extract<ReturnType<typeof nextJob>, { kind: 'steer' }>
}

test('messages are taken once a run has started and until it is archived', () => {
  const o = team()
  assert.equal(canMessage(o), false)
  assert.equal(addMessage(o, 'hi'), null)
  startRun(o, 1)
  assert.equal(canMessage(o), true)
  assert.equal(addMessage(o, '   '), null)
  const m = addMessage(o, '  Use Postgres  ', {}, 5)!
  assert.equal(m.text, 'Use Postgres')
  assert.deepEqual(waitingMessages(o), [m.id])
  assert.equal(o.events.at(-1)!.kind, 'message')
  o.status = 'done'
  assert.equal(canMessage(o), true)
  o.archived = true
  assert.equal(addMessage(o, 'too late'), null)
})

test('a goal message replaces the goal at once; the same goal again is refused', () => {
  const o = planned()
  assert.equal(addMessage(o, o.goal, { goal: true }), null)
  const m = addMessage(o, 'A booking app instead', { goal: true }, 9)!
  assert.equal(o.goal, 'A booking app instead')
  assert.equal(m.goal, true)
  const p = promptFor(o, steerOf(o), o.personas[0]!)
  assert.match(p, /They changed the team's goal\. The new goal:\nA booking app instead/)
})

test('a message given before the plan goes into the plan and is answered by it', () => {
  const o = team()
  startRun(o, 1)
  const m = addMessage(o, 'Keep it to one page', {}, 2)!
  const job = nextJob(o)
  assert.deepEqual(job, { kind: 'plan', messages: [m.id] })
  assert.match(promptFor(o, job, o.personas[0]!), /also wrote[^\n]*\n- Keep it to one page/)
  applyPlan(o, { phases: [{ title: 'A', goal: 'a' }] }, 3, { messages: [m.id], answer: 'One page it is.' })
  assert.equal(o.messages![0]!.answered, 3)
  assert.equal(o.messages![0]!.answer, 'One page it is.')
  assert.equal(nextJob(o).kind, 'build')
})

test('a waiting message comes before the next job, but after closing a phase', () => {
  const o = planned()
  beginJob(o, { kind: 'build', phase: 0 }, 3000)
  o.phases[0]!.summary = 'built'
  // No reviewers: the phase closes (no turn) before the lead takes the message.
  const m = addMessage(o, 'Add CSV export', {}, 3100)!
  assert.deepEqual(nextJob(o), { kind: 'close', phase: 0 })
  closePhase(o, 0, 3200)
  const j = steerOf(o)
  assert.deepEqual(j, { kind: 'steer', at: 1, messages: [m.id] })
  assert.equal(talkKey(j), 1)
  assert.equal(replyTagOf(j), 'mango-steer')
  // Every phase done: the steer belongs after them.
  for (const p of o.phases) p.status = 'done'
  assert.equal(steerOf(o).at, AFTER_PHASES)
  // A summary cannot hide a waiting message.
  o.summary = 'done'
  assert.equal(steerOf(o).at, AFTER_PHASES)
})

test('parseSteer reads a kept plan, a change, titles alone, and refuses no block', () => {
  assert.deepEqual(parseSteer(block('mango-steer', { change: false })), { change: false, phases: [] })
  assert.deepEqual(parseSteer(block('mango-steer', { change: true, phases: [{ title: 'X', goal: 'x' }, 'Y'] })), { change: true, phases: [{ title: 'X', goal: 'x' }, { title: 'Y', goal: '' }] })
  assert.deepEqual(parseSteer(block('mango-steer', { phases: [{ title: 'X' }] })), { change: true, phases: [{ title: 'X', goal: '' }] })
  assert.deepEqual(parseSteer(block('mango-steer', { change: true, phases: [] })), { change: true, phases: [] })
  assert.equal(parseSteer('no block here'), null)
  assert.equal(parseSteer(block('mango-steer', { verdict: 'x' })), null)
  assert.equal(parseSteer(block('mango-steer', { change: true, phases: Array.from({ length: 40 }, (_, i) => `P${i}`) }))!.phases.length, MAX_PHASES * 2)
})

test('applySteer keeps the plan when asked, and marks the messages answered', () => {
  const o = planned()
  const m = addMessage(o, 'Nice', {}, 3000)!
  const before = JSON.stringify(o.phases)
  const out = applySteer(o, steerOf(o), { change: false, phases: [] }, 'Noted.', 3100)
  assert.deepEqual(out, { changed: 0, added: 0, dropped: 0 })
  assert.equal(JSON.stringify(o.phases), before)
  assert.equal(o.messages![0]!.answer, 'Noted.')
  assert.equal(m.answered, 3100)
  assert.equal(o.events.at(-1)!.text, 'plan kept')
  assert.notEqual(nextJob(o).kind, 'steer')
})

test('applySteer revises what is not started: match by title, then in order; the phase under way stays first', () => {
  const o = planned()
  beginJob(o, { kind: 'build', phase: 0 }, 3000)
  const ids = o.phases.map(p => p.id)
  o.tracker = { kind: 'github', repo: 'me/p' }
  o.phases.forEach((p, i) => { p.issue = { number: 10 + i, url: `https://github.com/me/p/issues/${10 + i}` } })
  addMessage(o, 'Do D before C, rename B, and add F', {}, 3100)
  const out = applySteer(o, steerOf(o), {
    change: true,
    phases: [{ title: 'A', goal: 'A goal, with CSV' }, { title: 'D', goal: '' }, { title: 'C', goal: 'C goal' }, { title: 'E', goal: 'e' }, { title: 'F', goal: 'f' }],
  }, 'Done so.', 3200)
  assert.deepEqual(o.phases.map(p => p.title), ['A', 'D', 'C', 'E', 'F'])
  assert.equal(o.phases[0]!.id, ids[0])
  assert.equal(o.phases[0]!.goal, 'A goal, with CSV')
  assert.equal(o.phases[0]!.status, 'working')
  // D kept its goal and issue (moved up), C unchanged; E matched no title, so it is B reworded (B's issue rewritten); F new.
  assert.equal(o.phases[1]!.id, ids[3])
  assert.equal(o.phases[1]!.goal, 'D goal')
  assert.equal(o.phases[2]!.id, ids[2])
  assert.equal(o.phases[3]!.id, ids[1])
  assert.equal(o.phases[4]!.issue, undefined)
  assert.deepEqual(out, { changed: 2, added: 1, dropped: 0 })
  assert.equal(o.tracker.dropped, undefined)
  assert.equal(o.tracker.stale, true)
  assert.deepEqual(phasesToRewrite(o), [0, 3])
  assert.match(o.events.at(-1)!.text!, /plan revised: 2 phases changed, 1 added$/)
})

test('a change to checks alone rewrites the phase, a title alone preserves them', () => {
  const o = planned()
  o.tracker = { kind: 'github', repo: 'me/p' }
  o.phases[0]!.issue = { number: 10, url: 'https://github.com/me/p/issues/10' }
  for (const p of o.phases) p.checks = ['First check']
  addMessage(o, 'Test the empty state too', {}, 3100)
  const revision = parseSteer(block('mango-steer', { change: true, phases: [
    { title: 'A', checks: ['First check', 'Empty state'] }, 'B', { title: 'C', goal: 'Different work' }, 'D',
  ] }))!
  applySteer(o, steerOf(o), revision, 'Added.', 3200)
  assert.deepEqual(phasesToRewrite(o), [0])
  assert.deepEqual(o.phases[0]!.checks, ['First check', 'Empty state'])
  assert.deepEqual(o.phases[1]!.checks, ['First check'])
  assert.equal(o.phases[2]!.checks, undefined)
})

test('applySteer drops the phases not started that the lead leaves out, and their open issues close', () => {
  const o = planned()
  o.tracker = { kind: 'github', repo: 'me/p' }
  o.phases.forEach((p, i) => { p.issue = { number: 10 + i, url: `https://github.com/me/p/issues/${10 + i}` } })
  o.phases[3]!.issueClosed = true
  addMessage(o, 'Only A and C', {}, 3100)
  // Nothing started: the list is every phase.
  const out = applySteer(o, steerOf(o), { change: true, phases: [{ title: 'A', goal: '' }, { title: 'C', goal: '' }] }, '', 3200)
  assert.deepEqual(o.phases.map(p => p.title), ['A', 'C'])
  assert.deepEqual(out, { changed: 0, added: 0, dropped: 2 })
  // D's issue was closed already: only B's is left to close.
  assert.deepEqual(o.tracker.dropped!.map(i => i.number), [11])
  assert.equal(o.tracker.stale, true)
  assert.deepEqual(phasesToRewrite(o), [])
})

test('a stale phase issue is not read back over the revision', () => {
  const o = planned()
  o.tracker = { kind: 'github', repo: 'me/p' }
  o.phases.forEach((p, i) => { p.issue = { number: 10 + i, url: 'https://github.com/me/p/issues/1' } })
  assert.equal(phaseToRead(o), 0)
  addMessage(o, 'Reword A', {}, 3000)
  applySteer(o, steerOf(o), { change: true, phases: [{ title: 'A2', goal: 'new' }, { title: 'B', goal: '' }, { title: 'C', goal: '' }, { title: 'D', goal: '' }] }, '', 3100)
  assert.equal(o.phases[0]!.issueStale, true)
  assert.equal(phaseToRead(o), null)
  delete o.phases[0]!.issueStale
  assert.equal(phaseToRead(o), 0)
})

test('phases added after the completion check bring the check back', () => {
  const o = planned()
  for (const p of o.phases) { p.status = 'done'; p.summary = 's' }
  o.checks = 1
  o.lastCheck = 'complete'
  addMessage(o, 'One more thing', {}, 3000)
  applySteer(o, steerOf(o), { change: true, phases: [{ title: 'More', goal: 'more' }] }, '', 3100)
  assert.equal(o.phases.length, 5)
  assert.equal(o.checks, 0)
  assert.equal(nextJob(o).kind, 'build')
})

test('answering a follow-up cannot turn a negative check into success, adding work requires a fresh check', async () => {
  let o = planned()
  for (const p of o.phases) { p.status = 'done'; p.summary = 's' }
  const jobs: Array<string | null> = []
  const runTurn = async (_persona: string, prompt: string): Promise<TurnResult> => {
    const job = mockJobOf(prompt)
    jobs.push(job)
    if (job === 'check' && o.phases.length === 4) return { status: 'done', text: block('mango-check', { complete: false }) }
    return { status: 'done', text: mockTeamReply(prompt) ?? 'ok' }
  }
  const run = () => drive(o, { runTurn, save() {}, control: createControl() })
  assert.equal((await run()).kind, 'paused')
  assert.deepEqual(jobs.splice(0), ['check'])
  o = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  addMessage(o, 'What is missing?')
  resume(o)
  assert.equal((await run()).kind, 'paused')
  assert.deepEqual(jobs.splice(0), ['steer'])
  assert.equal(runOutcome(o), 'incomplete')
  assert.equal(o.checks, 1)
  addMessage(o, 'Add a phase for CSV export')
  resume(o)
  assert.equal((await run()).kind, 'done')
  assert.deepEqual(jobs, ['steer', 'build', 'check', 'wrap'])
  assert.equal(runOutcome(o), 'complete')
})

test('the steer prompt says what may change, and later prompts carry what was said', () => {
  const o = planned(1, 1)
  addMessage(o, 'Use Postgres, not SQLite', {}, 3000)
  const job = steerOf(o)
  const p = promptFor(o, job, o.personas[0]!)
  assert.match(p, /^The person who set the goal sent the team a message/)
  assert.match(p, /Use Postgres, not SQLite/)
  assert.match(p, /every phase not started yet/)
  assert.match(p, /```mango-steer/)
  assert.match(promptFor(o, job, o.personas[0]!, { fresh: true }), /You start this in a new conversation/)
  // Waiting messages are not yet anyone's instruction.
  assert.equal(messageLines(o), '')
  applySteer(o, job, { change: false, phases: [] }, 'ok', 3100)
  assert.match(messageLines(o), /- Use Postgres, not SQLite/)
  o.phases[0]!.tasks = [{ id: 't1', persona: 'w0', title: 'T', brief: 'b', status: 'pending' }]
  assert.match(promptFor(o, { kind: 'work', phase: 0, tasks: ['t1'] }, o.personas[1]!), /Use Postgres/)
  o.phases[0]!.summary = 's'
  assert.match(promptFor(o, { kind: 'review', phase: 0, round: 0, personas: ['r0'] }, o.personas[2]!), /Use Postgres/)
  assert.match(promptFor(o, { kind: 'build', phase: 1 }, o.personas[0]!, { fresh: true }), /Use Postgres/)
  assert.match(liveMessagePrompt({ text: 'Hurry' }), /while you work:\n\nHurry\n\n.*asks you separately/)
})

test('messages are capped, oldest answered first, and survive saving', () => {
  const o = planned()
  const first = addMessage(o, 'first', {}, 1)!
  for (let i = 0; i < MAX_MESSAGES + 5; i++) {
    const m = addMessage(o, `m${i}`, {}, 10 + i)!
    if (i < 3) { m.answered = 20; m.answer = 'ok' }
  }
  assert.equal(o.messages!.length, MAX_MESSAGES)
  // Nothing answered was left among the first: the oldest waiting ones went last.
  assert.ok(o.messages!.every(m => m.answered === undefined))
  assert.ok(!o.messages!.some(m => m.id === first.id))
  o.messages![0]!.steered = 99
  const back = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.deepEqual(back.messages, o.messages)
  const junk = normalizeOrchestration({ ...JSON.parse(JSON.stringify(o)), messages: [{ id: '', text: 'x' }, { id: 'a', text: '' }, 5, { id: 'b', text: 'ok', goal: 'yes', answer: 'no' }] })!
  assert.deepEqual(junk.messages, [{ id: 'b', text: 'ok', at: 0 }])
})

test('addMessage keeps an id given from another computer, unless it is unusable or taken', () => {
  const o = planned()
  assert.equal(addMessage(o, 'a', { id: 'msg-abc' })!.id, 'msg-abc')
  assert.notEqual(addMessage(o, 'b', { id: 'msg-abc' })!.id, 'msg-abc')
  assert.notEqual(addMessage(o, 'c', { id: '../x' })!.id, '../x')
})

// -- the engine -------------------------------------------------------------------------------------------

test('follow-ups during wrap-up and after completion only repeat work when the lead adds a phase', async () => {
  let o = planned()
  for (const p of o.phases) p.status = 'done'
  o.checks = 1
  o.lastCheck = 'complete'
  const jobs: Array<string | null> = []
  const runTurn = async (_persona: string, prompt: string): Promise<TurnResult> => {
    const job = mockJobOf(prompt)
    jobs.push(job)
    if (job === 'wrap' && !o.messages?.length) {
      addMessage(o, 'How do I run the tests?')
      return { status: 'done', text: 'Original summary' }
    }
    return { status: 'done', text: mockTeamReply(prompt) ?? 'ok' }
  }
  const run = () => drive(o, { runTurn, save() {}, control: createControl() })
  assert.equal((await run()).kind, 'done')
  assert.deepEqual(jobs.splice(0), ['wrap', 'steer'])
  assert.ok(o.messages![0]!.answered)
  assert.equal(addMessage(o, '  '), null)
  assert.equal(addMessage(o, o.goal, { goal: true }), null)
  assert.equal(o.status, 'done')

  const question = addMessage(o, 'What did you verify?')!
  assert.equal(o.status, 'paused')
  assert.equal(o.endedAt, undefined)
  o = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.deepEqual(waitingMessages(o), [question.id])
  resume(o)
  assert.equal((await run()).kind, 'done')
  assert.deepEqual(jobs.splice(0), ['steer'])
  assert.equal(o.summary, 'Original summary')

  const built = structuredClone(o.phases)
  addMessage(o, 'Add a phase for CSV export')
  resume(o)
  assert.equal((await run()).kind, 'done')
  assert.deepEqual(jobs, ['steer', 'build', 'check', 'wrap'])
  assert.deepEqual(o.phases.slice(0, built.length), built)
  assert.equal(o.phases.length, built.length + 1)
  assert.notEqual(o.summary, 'Original summary')
  assert.deepEqual(waitingMessages(o), [])
})

test('the engine: a message during worker setup waits for both launched tasks, then the lead revises the plan', async () => {
  const o = team(2, 0)
  startRun(o, 1)
  const prompts: Array<{ persona: string; job: string | null; prompt: string }> = []
  let sent = false
  const runTurn = async (persona: string, prompt: string, _opts?: unknown, current?: () => boolean): Promise<TurnResult> => {
    const job = mockJobOf(prompt)
    prompts.push({ persona, job, prompt })
    await new Promise(r => setTimeout(r, 0))
    // The first task's turn: the person writes meanwhile.
    if (job === 'work' && !sent) {
      sent = true
      addMessage(o, 'Also add a phase for CSV export')
      assert.equal(nextJob(o).kind, 'steer')
    }
    if (!current?.()) return { status: 'stopped', text: '', notStarted: true }
    return { status: 'done', text: mockTeamReply(prompt) ?? 'ok' }
  }
  const end = await drive(o, { runTurn, save() {}, control: createControl() })
  assert.deepEqual(end, { kind: 'done' })
  const order = prompts.map(p => p.job)
  const steerAt = order.indexOf('steer')
  assert.equal(order.slice(0, steerAt).filter(job => job === 'work').length, 2)
  assert.ok(steerAt > order.indexOf('work'), 'the steer comes after the task in flight')
  assert.equal(prompts[steerAt]!.persona, 'lead')
  assert.match(prompts[steerAt]!.prompt, /Also add a phase for CSV export/)
  // The simulated lead added a phase for it, which ran.
  assert.equal(o.phases.at(-1)!.title, 'What you asked for')
  assert.equal(o.phases.at(-1)!.status, 'done')
  assert.ok(o.messages![0]!.answered)
  assert.match(o.messages![0]!.answer!, /added a phase/)
  assert.ok(o.events.some(e => e.kind === 'steered'))
})

test('the engine: after a revised plan, changed issues are rewritten, dropped ones closed as not planned, the run issue rewritten', async () => {
  const o = team(0, 0)
  o.tracker = { kind: 'github', repo: 'me/p' }
  startRun(o, 1)
  const calls: string[] = []
  let n = 100
  const tracker: TrackerDeps = {
    async create(title) { calls.push(`create ${title}`); n++; return { number: n, url: `https://github.com/me/p/issues/${n}` } },
    async comment(num, body) { calls.push(`comment ${num}${/dropped/.test(body) ? ' dropped' : ''}`) },
    async close(num, notPlanned) { calls.push(`close ${num}${notPlanned ? ' not-planned' : ''}`) },
    async edit(num, _body, title) { calls.push(`edit ${num}${title ? ` "${title}"` : ''}`) },
    async read(num) { return { number: num, url: '', title: o.phases.find(p => p.issue?.number === num)?.title ?? '', body: '', state: 'open', comments: [] } },
  }
  let steered = false
  const runTurn = async (_persona: string, prompt: string): Promise<TurnResult> => {
    const job = mockJobOf(prompt)
    if (job === 'plan') return { status: 'done', text: block('mango-plan', { phases: [{ title: 'A', goal: 'a' }, { title: 'B', goal: 'b' }, { title: 'C', goal: 'c' }] }) }
    if (job === 'build' && !steered) {
      steered = true
      addMessage(o, 'Skip B; reword C')
    }
    // A is done by then: the plan from B on is B dropped and C reworded (taking B's place, as the first not matched).
    if (prompt.startsWith('The person who set the goal')) return { status: 'done', text: block('mango-steer', { change: true, phases: [{ title: 'C2', goal: 'c, reworded' }] }) }
    if (job === 'check') return { status: 'done', text: block('mango-check', { complete: true }) }
    return { status: 'done', text: 'ok' }
  }
  const end = await drive(o, { runTurn, save() {}, control: createControl(), tracker })
  assert.deepEqual(end, { kind: 'done' })
  assert.deepEqual(o.phases.map(p => p.title), ['A', 'C2'])
  // B (#102) and C (#103) were matched in order: C2 took B's issue, which was rewritten with its new title; C's closed.
  const after = calls.slice(calls.findIndex(c => c.startsWith('edit 102')))
  assert.equal(after[0], 'edit 102 "feat: C2"')
  assert.ok(calls.includes('comment 103 dropped'))
  assert.ok(calls.includes('close 103 not-planned'))
  assert.ok(calls.indexOf('edit 104') > calls.indexOf('close 103 not-planned'), 'the run issue is rewritten after')
  assert.equal(o.tracker!.dropped, undefined)
  assert.equal(o.tracker!.stale, undefined)
  assert.ok(o.phases.every(p => !p.issueStale))
})

// ---------------------------------------------------------------------------------------------------------
// A positive check may carry the final summary and save the wrap turn (`tests/runTurnReuse.test.ts`). The person's
// messages still come first: a summary never lets a run finish past a message the lead has not answered.

const FIRST_SUMMARY = 'Invoices are saved and edited with validation; pnpm test covers both phases and nothing is left open.'
const SECOND_SUMMARY = 'Invoices are saved and edited with validation, and the CSV export the person asked about is described in the guide. Try it via Export. Tests covered CSV and storage. No known issues remain.'

test('a message during a summarized check discards that check and its summary; the lead answers it before the run ends', async () => {
  const o = team()
  o.settings.commit = false
  startRun(o, 1)
  const jobs: Array<string | null> = []
  let checks = 0
  const runTurn = async (_persona: string, prompt: string): Promise<TurnResult> => {
    const job = mockJobOf(prompt)
    jobs.push(job)
    if (job === 'check') {
      checks++
      if (checks === 1) addMessage(o, 'Please also mention the CSV export.')
      return { status: 'done', text: block('mango-check', { complete: true, phases: [], summary: checks === 1 ? FIRST_SUMMARY : SECOND_SUMMARY }) }
    }
    return { status: 'done', text: mockTeamReply(prompt) ?? 'ok' }
  }
  assert.deepEqual(await drive(o, { runTurn, save() {}, control: createControl() }), { kind: 'done' })
  // The check the message overtook is set aside, the lead answers, the next check stands and its summary is final.
  assert.deepEqual(jobs.slice(jobs.indexOf('check')), ['check', 'steer', 'check'])
  assert.ok(o.checks <= MAX_CHECKS)
  assert.match(o.summary!, /CSV export the person asked about/)
  assert.doesNotMatch(o.summary!, /nothing is left open/)
  assert.ok(o.messages![0]!.answered)
  assert.equal(runOutcome(o), 'complete')
})

test('a waiting message keeps a summarized check from being taken, so it can neither summarize nor finish the run', async () => {
  const o = team()
  startRun(o, 1)
  const control = createControl()
  const jobs: Array<string | null> = []
  const runTurn = async (_persona: string, prompt: string): Promise<TurnResult> => {
    const job = mockJobOf(prompt)
    if (job === 'check') {
      control.pause()
      return { status: 'stopped', text: '', notStarted: true }
    }
    jobs.push(job)
    return { status: 'done', text: mockTeamReply(prompt) ?? 'ok' }
  }
  await drive(o, { runTurn, save() {}, control })
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  resume(saved, 5000)
  assert.equal(nextJob(saved).kind, 'check')
  const m = addMessage(saved, 'Wait, keep the old export format.', {}, 5100)!
  assert.deepEqual(nextJob(saved), { kind: 'steer', at: AFTER_PHASES, messages: [m.id] })
  applyCheck(saved, { complete: true, phases: [], summary: FIRST_SUMMARY } as Parameters<typeof applyCheck>[1], 5200)
  assert.equal(saved.checks, 0)
  assert.equal(saved.summary, undefined)
  assert.equal(saved.status, 'running')
  assert.equal(saved.lastCheck, undefined)
  assert.ok(!jobs.includes('wrap'))
})
