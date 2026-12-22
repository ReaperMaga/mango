import test from 'node:test'
import assert from 'node:assert/strict'
import { answerDecision } from '../app/utils/runDecisions.ts'
import type { Message, Thread } from '../app/types/chat.ts'
import type { Orchestration, Persona } from '../app/types/orchestration.ts'
import {
  MAX_ADDED_PHASES, MAX_EVENTS, MAX_FINDINGS, MAX_GENERATED, MAX_PHASES, MAX_TASKS, PERSONA_TEMPLATES,
  activeMsOf, addMessage, applyBuild, applyCheck, applyFix, applyPlan, applyReview, applyTaskReport, applyTasks, applyWrap, beginJob,
  closePhase, demoDraft, demoOrchestration, domainExpert, fail, failTask, jobPersonas, newOrchestration, newPersona,
  nextJob, normalizeOrchestration, parseCheck, parsePlan, parseReview, parseTasks, parseTeam, pause, promptFor, proseOf,
  firstJobLead, jobInput, pushEvent, repairPrompt, replyTagOf, resume, settle, startRun, statsOf, systemPromptFor, taggedJson, teamPrompt,
  teamProblems, titleOf, validReview, reviewForRound, type Job, type ParsedReview,
} from '../app/utils/orchestration.ts'

const D = { agent: 'claude' as const, model: 'opus', effort: 'high' }
const block = (tag: string, v: unknown) => `Some prose first.\n\n\`\`\`${tag}\n${JSON.stringify(v, null, 2)}\n\`\`\`\n`

function team(workers: number, reviewers: number, settings: Partial<Orchestration['settings']> = {}): Orchestration {
  const o = newOrchestration('/p', { ...D, mode: 'auto' }, 1000)
  o.goal = 'Build an accounting app'
  for (let i = 0; i < workers; i++) o.personas.push({ ...newPersona('worker', D, 'builder'), id: `w${i}`, name: `Worker ${i}` })
  for (let i = 0; i < reviewers; i++) o.personas.push({ ...newPersona('reviewer', D), id: `r${i}`, name: `Reviewer ${i}`, focus: 'things' })
  o.personas[0]!.id = 'lead'
  Object.assign(o.settings, settings)
  return o
}

// -- templates and validation ---------------------------------------------------------------------------

test('a new orchestration is a draft with only a lead, which is enough to start once there is a goal', () => {
  const o = newOrchestration('/p', { ...D, mode: 'edits' }, 5)
  assert.equal(o.status, 'draft')
  assert.equal(o.personas.length, 1)
  assert.equal(o.personas[0]!.role, 'lead')
  assert.equal(o.personas[0]!.template, 'lead')
  assert.equal(o.personas[0]!.model, 'opus')
  assert.equal(o.settings.mode, 'edits')
  assert.deepEqual(teamProblems(o).map(p => p.code), ['no-goal'])
  o.goal = 'x'
  assert.deepEqual(teamProblems(o), [])
})

test('goal files survive saving and go to each new conversation, outside the system prompt', () => {
  const o = team(1, 1)
  o.goalAttachments = [
    { id: 'one', name: 'brief.pdf', path: 'C:\\Mango\\attachments\\one\\brief.pdf', size: 23, mime: 'application/pdf', kind: 'file' },
    { id: 'two', name: 'view.png', path: '/mango/attachments/two/view.png', size: 42, mime: 'image/png', kind: 'image', thumb: 'data:image/webp;base64,AAAA' },
  ]
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.deepEqual(saved.goalAttachments, o.goalAttachments)
  for (const persona of saved.personas) {
    assert.deepEqual(jobInput(saved, persona, 'Plan', true).attachments, o.goalAttachments)
    assert.equal(jobInput(saved, persona, 'Again', false).attachments, undefined)
    assert.doesNotMatch(systemPromptFor(saved, persona), /brief\.pdf|view\.png/)
  }
})

test('shared goals keep only environment copies and embedded previews', () => {
  const o = team(0, 0)
  o.projectPath = 'env://host/dev/work'
  const file = { id: 'one', name: 'brief.txt', size: 8, mime: 'text/plain', kind: 'file', path: '/home/agent/.local/share/mango/attachments/one/brief.txt' }
  const saved = normalizeOrchestration({ ...o, goalAttachments: [
    null, { ...file, path: '/local/attachments/one/brief.txt' }, { ...file, size: -1 },
    { ...file, thumb: 'https://example.org/track' }, file,
  ] })!
  assert.deepEqual(saved.goalAttachments, [file])
  const p = saved.personas[0]!
  const first = jobInput(saved, p, 'Plan', true)
  assert.ok(first.prompt.includes(file.path))
  assert.equal(first.attachments, undefined)
  assert.equal(jobInput(saved, p, 'Continue', false).prompt, 'Continue')
})

test('templates have stable ids, a role, and briefs without em dashes', () => {
  const ids = PERSONA_TEMPLATES.map(t => t.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const t of [...PERSONA_TEMPLATES, domainExpert('Accounting')]) {
    assert.ok(t.name && t.focus && t.brief.length > 80, t.id)
    assert.ok(!/—/.test(t.brief + t.focus), t.id)
  }
  assert.equal(PERSONA_TEMPLATES.filter(t => t.role === 'lead').length, 1)
  assert.equal(domainExpert('Accounting').name, 'Accounting expert')
  const p = newPersona('reviewer', D, 'security')
  assert.equal(p.name, 'Security')
  assert.equal(newPersona('worker', D).name, '')
})

test('teamProblems reports leads, names, models and providers in remote projects', () => {
  const o = team(1, 1)
  o.personas.push({ ...newPersona('lead', D), name: 'worker 0' })
  o.personas[2]!.name = '  '
  o.personas[1]!.model = ''
  const codes = teamProblems(o).map(p => p.code).sort()
  assert.deepEqual(codes, ['duplicate-name', 'many-leads', 'no-model', 'unnamed'])
  const r = team(0, 0)
  r.projectPath = 'env://h/i/dir'
  r.personas[0]!.agent = 'deepseek'
  assert.deepEqual(teamProblems(r).map(p => p.code), ['provider-remote'])
  r.personas = []
  assert.deepEqual(teamProblems(r).map(p => p.code), ['no-lead'])
})

test('titleOf falls back on the goal', () => {
  assert.equal(titleOf({ title: '', goal: '\n  Build it\nmore' }), 'Build it')
  assert.equal(titleOf({ title: ' T ', goal: 'x' }), 'T')
})

// -- parsing -------------------------------------------------------------------------------------------

test('taggedJson takes the last tagged block and forgives messy JSON', () => {
  const text = 'a\r\n```mango-plan\r\n{"phases":[{"title":"one"}]}\r\n```\r\nthen\n```mango-plan\n{"phases": [{"title": "two",},], // note\n}\n```'
  assert.deepEqual(taggedJson(text, 'mango-plan'), { phases: [{ title: 'two' }] })
  // A broken last block falls back on the one before.
  assert.deepEqual(taggedJson('```mango-x\n{"a":1}\n```\n```mango-x\n{oops\n```', 'mango-x'), { a: 1 })
  // A json block, then a bare object.
  assert.deepEqual(taggedJson('```json\n{"a":2}\n```', 'mango-x'), { a: 2 })
  assert.deepEqual(taggedJson('I think {this} is "odd". Result: {"a": {"b": "}"}} done', 'mango-x'), { a: { b: '}' } })
  // Unclosed fence at the end.
  assert.deepEqual(taggedJson('```mango-x\n{"a":3}', 'mango-x'), { a: 3 })
  // Tildes and longer fences, info string in another case.
  assert.deepEqual(taggedJson('~~~~MANGO-X\n{"a":4}\n~~~~', 'mango-x'), { a: 4 })
  assert.equal(taggedJson('nothing here', 'mango-x'), null)
  assert.equal(taggedJson('```mango-x\n[1,2]\n```', 'mango-x'), null)
  assert.equal(taggedJson(undefined as unknown as string, 'mango-x'), null)
})

test('proseOf strips only the mango blocks', () => {
  assert.equal(proseOf('Did it.\n\n```ts\nx\n```\n\n```mango-review\n{}\n```\n'), 'Did it.\n\n```ts\nx\n```')
})

test('parsePlan validates, trims and caps', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ title: `  P${i} `, goal: `g${i}` }))
  const plan = parsePlan(block('mango-plan', { phases: [...many] }))!
  assert.equal(plan.phases.length, MAX_PHASES)
  assert.deepEqual(plan.phases[0], { title: 'P0', goal: 'g0' })
  assert.deepEqual(parsePlan(block('mango-plan', { phases: [{ goal: 'only a goal' }, 'A string', 7, null] }))!.phases, [
    { title: 'only a goal', goal: 'only a goal' }, { title: 'A string', goal: 'A string' },
  ])
  assert.equal(parsePlan(block('mango-plan', { phases: [] })), null)
  assert.equal(parsePlan('no plan'), null)
  const phases = [{ title: 'test: cover retries', goal: 'Try again', checks: ['- [ ] It retries.\nOnly once.', 'x'.repeat(500), null, 123, 'extra'] }]
  const expected = ['It retries. Only once.', 'x'.repeat(239) + '…']
  assert.deepEqual(parsePlan(block('mango-plan', { phases }))!.phases[0]!.checks, expected)
  assert.deepEqual(parseCheck(block('mango-check', { complete: false, phases }))!.phases[0]!.checks, expected)
})

test('parseTasks resolves personas by id or name, unknown ones to the lead, never reviewers', () => {
  const o = team(2, 1)
  const tasks = parseTasks(block('mango-tasks', { tasks: [
    { persona: 'worker 1', title: 'A', brief: 'do a' },
    { persona: 'w0', title: 'B', brief: 'do b' },
    { persona: 'Reviewer 0', title: 'C', brief: 'do c' },
    { persona: 'nobody', title: 'D' },
    { title: '', brief: '' },
  ] }), o)!
  assert.deepEqual(tasks.map(t => [t.persona, t.title, t.brief]), [['w1', 'A', 'do a'], ['w0', 'B', 'do b'], ['lead', 'C', 'do c'], ['lead', 'D', 'D']])
  assert.deepEqual(parseTasks(block('mango-tasks', { tasks: [] }), o), [])
  assert.equal(parseTasks('nothing', o), null)
  const lots = parseTasks(block('mango-tasks', { tasks: Array.from({ length: 12 }, (_, i) => ({ persona: 'w0', title: `t${i}` })) }), o)!
  assert.equal(lots.length, MAX_TASKS)
})

test('parseReview reads verdicts, severities and references loosely', () => {
  const r = parseReview(block('mango-review', {
    verdict: 'Request changes', summary: ' meh ',
    findings: [
      { severity: 'Critical', title: 'Bad', detail: 'very', where: 'a.ts:3' },
      { severity: 'nit', title: 'Small' },
      { severity: 'weird', detail: 'no title' },
      { id: 'f-1', severity: 'major', title: 'Again' },
      'junk',
    ],
    fixed: ['f-2', 3, ' f-3 '],
  }))!
  assert.equal(r.verdict, 'changes')
  assert.equal(r.summary, 'meh')
  assert.deepEqual(r.findings.map(f => f.severity), ['blocker', 'minor', 'major', 'major'])
  assert.equal(r.findings[2]!.title, 'no title')
  assert.equal(r.findings[3]!.ref, 'f-1')
  assert.equal(r.findings[0]!.where, 'a.ts:3')
  assert.deepEqual(r.fixed, ['f-2', 'f-3'])
  // A blocker means changes whatever the verdict says; no verdict follows the findings.
  assert.equal(parseReview(block('mango-review', { verdict: 'approve', findings: [{ severity: 'blocker', title: 'x' }] }))!.verdict, 'changes')
  assert.equal(parseReview(block('mango-review', { findings: [{ severity: 'minor', title: 'x' }] }))!.verdict, 'approve')
  assert.equal(parseReview(block('mango-review', { verdict: 'LGTM' }))!.verdict, 'approve')
  const lots = parseReview(block('mango-review', { verdict: 'changes', findings: Array.from({ length: 30 }, (_, i) => ({ title: `f${i}` })) }))!
  assert.equal(lots.findings.length, MAX_FINDINGS)
  assert.equal(parseReview('```mango-review\n{"something": 1}\n```'), null)
  assert.equal(parseReview('no'), null)
})

test('parseCheck', () => {
  assert.equal(parseCheck(block('mango-check', { complete: true, phases: [{ title: 'x' }] })), null)
  assert.equal(parseCheck(block('mango-check', { complete: 'true', phases: [] })), null)
  assert.equal(parseCheck(block('mango-check', { complete: true, phases: 'pending' })), null)
  assert.deepEqual(parseCheck(block('mango-check', { complete: true })), { complete: true, phases: [] })
  assert.deepEqual(parseCheck(block('mango-check', { complete: false, phases: [{ title: 'More', goal: 'g' }] })), { complete: false, phases: [{ title: 'More', goal: 'g' }] })
  assert.deepEqual(parseCheck(block('mango-check', { complete: false })), { complete: false, phases: [] })
  assert.equal(parseCheck('nothing'), null)
})

test('parseTeam keeps exactly one lead, first, and dedupes names', () => {
  const t = parseTeam(block('mango-team', { personas: [
    { name: 'Ledger', role: 'worker', focus: 'books', brief: 'You keep the books.' },
    { name: 'Boss', role: 'lead', focus: 'leads', brief: 'You lead.' },
    { name: 'Boss', role: 'lead', focus: 'also', brief: 'You also lead.' },
    { name: 'Auditor', role: 'Reviewer', focus: 'audit\nlines', brief: 'You audit.' },
  ] }), D)!
  assert.deepEqual(t.map(p => [p.name, p.role]), [['Boss', 'lead'], ['Ledger', 'worker'], ['Boss 2', 'worker'], ['Auditor', 'reviewer']])
  assert.equal(t[3]!.focus, 'audit lines')
  assert.ok(t.every(p => p.agent === 'claude' && p.model === 'opus' && p.id))
  const none = parseTeam(block('mango-team', { personas: [{ name: 'A', role: 'reviewer', brief: 'x' }] }), D)!
  assert.deepEqual(none.map(p => p.role), ['lead', 'reviewer'])
  const many = parseTeam(block('mango-team', { personas: Array.from({ length: 12 }, (_, i) => ({ name: `R${i}`, role: 'reviewer' })) }), D)!
  assert.equal(many.length, MAX_GENERATED)
  assert.equal(many[0]!.role, 'lead')
  assert.equal(parseTeam('nope', D), null)
  assert.equal(parseTeam(block('mango-team', { personas: [{}] }), D), null)
})

// -- the whole run -------------------------------------------------------------------------------------

/** Plays a run through: `reply` answers each job (per persona), the loop applies it as the engine would. */
function drive(o: Orchestration, reply: (job: Job, persona: Persona, task?: string) => string, limit = 200, jobs: Job[] = [], start = true): Job[] {
  let now = 2000
  if (start) startRun(o, now)
  for (let n = 0; n < limit; n++) {
    now += 1000
    const job = nextJob(o)
    jobs.push(job)
    if (job.kind === 'done' || job.kind === 'hold') return jobs
    if (job.kind === 'close') { closePhase(o, job.phase, now); continue }
    beginJob(o, job, now)
    const lead = o.personas.find(p => p.role === 'lead')!
    const who = (id: string) => o.personas.find(p => p.id === id)!
    // Every prompt is well formed for whoever gets it.
    for (const id of jobPersonas(o, job)) assert.ok(promptFor(o, job, who(id)).length > 50, job.kind)
    switch (job.kind) {
      case 'plan': applyPlan(o, parsePlan(reply(job, lead))!, now); break
      case 'assign': applyTasks(o, job.phase, parseTasks(reply(job, lead), o)!, now); break
      case 'work':
        for (const id of job.tasks) {
          const t = o.phases[job.phase]!.tasks!.find(x => x.id === id)!
          const r = reply(job, who(t.persona), id)
          if (r === 'FAIL') failTask(o, job.phase, id, 'it broke', now)
          else applyTaskReport(o, job.phase, id, r, now)
        }
        break
      case 'build': applyBuild(o, job.phase, reply(job, lead), now); break
      case 'review': for (const id of job.personas) applyReview(o, job.phase, job.round, id, parseReview(reply(job, who(id)))!, now); break
      case 'fix': applyFix(o, job.phase, job.round, reply(job, lead), now); break
      case 'check': applyCheck(o, parseCheck(reply(job, lead))!, now); break
      case 'wrap': applyWrap(o, reply(job, lead), now); break
    }
  }
  throw new Error('the run did not end')
}

const kinds = (jobs: Job[]) => jobs.map(j => j.kind === 'review' ? `review${j.round}:${j.personas.join(',')}` : 'phase' in j ? `${j.kind}${j.phase}` : j.kind)

test('a lead alone: plan, build each phase, check, wrap', () => {
  const o = team(0, 0)
  const jobs = drive(o, job => {
    if (job.kind === 'plan') return block('mango-plan', { phases: [{ title: 'A', goal: 'a' }, { title: 'B', goal: 'b' }] })
    if (job.kind === 'check') return block('mango-check', { complete: true })
    return 'Built it.'
  })
  assert.deepEqual(kinds(jobs), ['plan', 'build0', 'build1', 'check', 'wrap', 'done'])
  assert.equal(o.status, 'done')
  assert.equal(o.summary, 'Built it.')
  assert.ok(o.phases.every(p => p.status === 'done' && p.endedAt))
  assert.ok(o.activeMs > 0)
})

test('workers, parallel limits, a failed task, reviews with a fix round and deferrals', () => {
  const o = team(2, 2, { parallel: 2, reviewRounds: 2, holdBlockers: false })
  let reviewsOf: Record<string, number> = {}
  const jobs = drive(o, (job, persona) => {
    switch (job.kind) {
      case 'plan': return block('mango-plan', { phases: [{ title: 'Core', goal: 'core' }, { title: 'UI', goal: 'ui' }] })
      case 'assign': return job.phase === 0
        ? block('mango-tasks', { tasks: [{ persona: 'Worker 0', title: 'a' }, { persona: 'Worker 0', title: 'b' }, { persona: 'w1', title: 'c' }] })
        : block('mango-tasks', { tasks: [] })
      case 'work': return persona.id === 'w1' ? 'FAIL' : 'did it'
      case 'review': {
        const n = (reviewsOf[`${job.phase}:${persona.id}`] = (reviewsOf[`${job.phase}:${persona.id}`] ?? 0) + 1)
        if (job.phase === 0 && persona.id === 'r0' && n === 1) return block('mango-review', { verdict: 'changes', findings: [{ severity: 'major', title: 'bug' }, { severity: 'minor', title: 'nit' }] })
        if (job.phase === 0 && persona.id === 'r0') {
          const open = o.phases[0]!.rounds[0]!.reviews.find(v => v.persona === 'r0')!.findings
          // Lists the bug again: still open after the last round, so it is deferred.
          return block('mango-review', { verdict: 'changes', findings: [{ id: open[0]!.id, severity: 'major', title: 'bug' }] })
        }
        return block('mango-review', { verdict: 'approve', findings: [] })
      }
      case 'fix': return 'f-1: fixed'
      case 'check': return block('mango-check', { complete: true })
      default: return 'Summary.\n\n```mango-plan\n{}\n```'
    }
  })
  assert.deepEqual(kinds(jobs), [
    // No diff is recorded here, so the approving r1 rechecks the fix too (runReviewImpact: unknown is broad).
    'plan', 'assign0', 'work0', 'work0', 'build0', 'review0:r0,r1', 'fix0', 'review1:r0,r1',
    'assign1', 'build1', 'review0:r0,r1', 'check', 'wrap', 'done',
  ])
  // Two at once, never two for one persona: a and c first, then b.
  const first = jobs[2] as Extract<Job, { kind: 'work' }>
  const tasks = o.phases[0]!.tasks!
  assert.deepEqual(first.tasks, [tasks[0]!.id, tasks[2]!.id])
  assert.deepEqual(tasks.map(t => t.status), ['done', 'done', 'failed'])
  assert.equal(o.phases[0]!.summary, 'Summary.')
  const findings = o.phases[0]!.rounds.flatMap(r => r.reviews.flatMap(v => v.findings))
  // Neither repeating a finding nor omitting it counts as explicit verification.
  assert.deepEqual(findings.map(f => [f.title, f.status]), [['bug', 'deferred'], ['nit', 'deferred']])
  assert.equal(o.phases[1]!.tasks!.length, 0)
  const stats = statsOf(o, [])
  assert.equal(stats.progress, 1)
  assert.deepEqual(stats.tasks, { total: 3, done: 2, failed: 1 })
  assert.equal(stats.findings.deferred, 2)
  assert.equal(stats.findings.fixed, 0)
  assert.equal(stats.findingsBy.r0!.total, 2)
  assert.equal(stats.rounds, 3)
})

test('a Strict major overrides approval until its owner explicitly verifies the fix', () => {
  const o = team(0, 2, { reviewRounds: 4 })
  startRun(o)
  applyPlan(o, { phases: [{ title: 'A', goal: 'a' }] })
  // A diff the fixes leave unchanged: only the finding's owner rechecks (runReviewImpact).
  o.phases[0]!.changes = { base: 'a'.repeat(40), current: 'b'.repeat(40), files: ['rows.ts'], patch: 'diff --git a/rows.ts b/rows.ts\n+rows\n' }
  applyBuild(o, 0, 'built')
  const p = o.phases[0]!
  const approval: ParsedReview = { verdict: 'approve', summary: 'Checked again', findings: [], fixed: [] }
  const bug = { title: 'Missing row', detail: 'Lost after refresh', severity: 'major' } as const
  applyReview(o, 0, 0, 'r0', { ...approval, findings: [bug] })
  applyReview(o, 0, 0, 'r1', approval)
  const review = p.rounds[0]!.reviews[0]!
  const finding = review.findings[0]!
  assert.equal(review.verdict, 'changes')
  // Neither a second verdict for the same turn nor a premature recheck can clear the defect.
  applyReview(o, 0, 0, 'r0', approval)
  applyReview(o, 0, 1, 'r0', { ...approval, fixed: [finding.id] })
  assert.equal(p.rounds.length, 1)
  assert.equal(finding.status, 'open')
  assert.equal(nextJob(o).kind, 'fix')
  applyFix(o, 0, 0, 'Restored rows')
  assert.deepEqual(nextJob(o), { kind: 'review', phase: 0, round: 1, personas: ['r0'] })
  const ref = finding.id
  const repeat = { ...bug, ref }
  for (const [owner, reply] of [
    ['r1', { fixed: [ref], findings: [] }],
    ['r1', { fixed: [], findings: [repeat] }],
    ['r0', { fixed: [ref, ref], findings: [] }],
    ['r0', { fixed: [], findings: [repeat, repeat] }],
    ['r0', { fixed: [ref], findings: [repeat] }],
  ] as const) {
    const parsed = { ...approval, fixed: [...reply.fixed], findings: [...reply.findings] }
    assert.equal(validReview(p, 1, owner, parsed), false)
    applyReview(o, 0, 1, owner, parsed)
    assert.equal(p.rounds.length, 1)
    assert.equal(finding.status, 'open')
  }
  applyReview(o, 0, 1, 'r0', { ...approval, findings: [{ ...repeat, severity: 'minor' }] })
  assert.equal(finding.severity, 'major')
  assert.deepEqual(p.rounds[1]!.reviews[0]!.findings, [])
  assert.equal(nextJob(o).kind, 'fix')
  applyFix(o, 0, 1, 'Retried')
  applyReview(o, 0, 2, 'r0', approval)
  assert.equal(finding.status, 'open')
  assert.equal(p.rounds[2]!.reviews[0]!.verdict, 'changes')
  assert.equal(nextJob(o).kind, 'fix')
  applyFix(o, 0, 2, 'Fixed persistence')
  applyReview(o, 0, 3, 'r0', { ...approval, fixed: [ref] }, 8000)
  assert.equal(finding.status, 'fixed')
  assert.deepEqual(finding.recheck, { at: 8000, round: 3, note: approval.summary })
  assert.equal(nextJob(o).kind, 'check')
})

test('omitting a blocker keeps it open and holds the phase after the final review', () => {
  const o = team(0, 1, { reviewRounds: 2 })
  startRun(o)
  applyPlan(o, { phases: [{ title: 'A', goal: 'a' }] })
  applyBuild(o, 0, 'built')
  applyReview(o, 0, 0, 'r0', { verdict: 'changes', summary: 'broken', findings: [{ severity: 'blocker', title: 'x', detail: 'x' }], fixed: [] })
  applyFix(o, 0, 0, 'fixed')
  applyReview(o, 0, 1, 'r0', { verdict: 'approve', summary: 'ok', findings: [], fixed: [] })
  assert.equal(nextJob(o).kind, 'hold')
  closePhase(o, 0)
  assert.equal(o.phases[0]!.rounds[0]!.reviews[0]!.findings[0]!.status, 'open')
  assert.notEqual(o.phases[0]!.status, 'done')
})

test('continuing a legacy run also needs an explicit recheck to resolve a blocker', () => {
  const o = team(0, 1, { reviewRounds: 3 })
  delete o.format
  let round = 0
  const jobs = drive(o, job => {
    if (job.kind === 'plan') return block('mango-plan', { phases: [{ title: 'A', goal: 'a' }] })
    if (job.kind === 'review') {
      round++
      return round === 1
        ? block('mango-review', { verdict: 'changes', findings: [{ severity: 'blocker', title: 'x' }] })
        : round === 2 ? block('mango-review', { verdict: 'approve', findings: [{ severity: 'minor', title: 'y' }] })
        : block('mango-review', { verdict: 'approve', summary: 'Rechecked the fix', fixed: [o.phases[0]!.rounds[0]!.reviews[0]!.findings[0]!.id] })
    }
    if (job.kind === 'check') return block('mango-check', { complete: true })
    return 'ok'
  })
  assert.deepEqual(kinds(jobs), ['plan', 'build0', 'review0:r0', 'fix0', 'review1:r0', 'fix0', 'review2:r0', 'check', 'wrap', 'done'])
  const f = o.phases[0]!.rounds.flatMap(r => r.reviews.flatMap(v => v.findings))
  assert.deepEqual(f.map(x => [x.title, x.status]), [['x', 'fixed'], ['y', 'deferred']])
})

test('one review round defers blockers only when holding them is explicitly disabled', () => {
  const o = team(0, 1, { reviewRounds: 1, holdBlockers: false })
  const jobs = drive(o, job => {
    if (job.kind === 'plan') return block('mango-plan', { phases: [{ title: 'A', goal: 'a' }] })
    if (job.kind === 'review') return block('mango-review', { verdict: 'changes', findings: [{ severity: 'blocker', title: 'x' }] })
    if (job.kind === 'check') return block('mango-check', { complete: true })
    return 'ok'
  })
  assert.deepEqual(kinds(jobs), ['plan', 'build0', 'review0:r0', 'check', 'wrap', 'done'])
  assert.equal(o.phases[0]!.rounds[0]!.reviews[0]!.findings[0]!.status, 'deferred')
})

test('no reviews when reviewRounds is 0', () => {
  const o = team(0, 2, { reviewRounds: 0 })
  const jobs = drive(o, job => job.kind === 'plan' ? block('mango-plan', { phases: [{ title: 'A' }] }) : job.kind === 'check' ? block('mango-check', { complete: true }) : 'ok')
  assert.deepEqual(kinds(jobs), ['plan', 'build0', 'check', 'wrap', 'done'])
})

test('completion checks add phases, at most MAX_ADDED_PHASES and two checks', () => {
  const o = team(0, 0)
  let checks = 0
  const jobs = drive(o, job => {
    if (job.kind === 'plan') return block('mango-plan', { phases: [{ title: 'A' }] })
    if (job.kind === 'check') {
      checks++
      return block('mango-check', { complete: false, phases: [{ title: `C${checks}a` }, { title: `C${checks}b` }] })
    }
    return 'ok'
  })
  assert.deepEqual(kinds(jobs.slice(0, -1)), ['plan', 'build0', 'check', 'build1', 'build2', 'check', 'build3'])
  assert.equal(jobs.at(-1)!.kind, 'hold')
  assert.equal(o.phases.filter(p => p.added).length, MAX_ADDED_PHASES)
  assert.equal(o.checks, 2)
  assert.equal(o.lastCheck, 'added')
})

test('a check that wants more with no room left cannot wrap up', () => {
  const o = team(0, 0)
  startRun(o, 1)
  applyPlan(o, { phases: [{ title: 'A', goal: 'a' }] }, 1)
  for (let i = 0; i < 3; i++) o.phases.push({ id: `x${i}`, title: 'x', goal: 'x', status: 'done', rounds: [], added: true })
  o.phases[0]!.status = 'done'
  applyCheck(o, { complete: false, phases: [{ title: 'More', goal: 'm' }] }, 2)
  assert.equal(o.lastCheck, 'stuck')
  assert.equal(o.phases.length, 4)
  assert.equal(nextJob(o).kind, 'hold')
  applyCheck(o, { complete: true, phases: [] }, 3)
  applyWrap(o, 'Late summary', 4)
  assert.equal(o.checks, 1)
  assert.equal(o.outcome?.reason, 'phaseLimit')
  assert.equal(o.summary, undefined)
  assert.equal(nextJob(o).kind, 'hold')
})

// -- pause and resume -------------------------------------------------------------------------------------

test('pausing at any point and resuming from the saved record gives the same run', () => {
  const script = (run: Orchestration) => (job: Job, persona: Persona): string => {
    switch (job.kind) {
      case 'plan': return block('mango-plan', { phases: [{ title: 'A' }, { title: 'B' }] })
      case 'assign': return block('mango-tasks', { tasks: [{ persona: 'w0', title: 't1' }, { persona: 'w1', title: 't2' }] })
      case 'review': return job.round === 0 && persona.id === 'r0'
        ? block('mango-review', { verdict: 'changes', findings: [{ severity: 'major', title: 'm' }] })
        : block('mango-review', { verdict: 'approve', summary: 'Verified', fixed: job.round
            ? run.phases[job.phase]!.rounds[0]!.reviews.find(v => v.persona === persona.id)!.findings.map(f => f.id) : [] })
      case 'check': return block('mango-check', { complete: true })
      default: return 'ok'
    }
  }
  const baseline = team(2, 2)
  const whole = drive(baseline, script(baseline))
  assert.deepEqual(kinds(whole), [
    // No diff is recorded here, so the approving r1 rechecks each fix too (runReviewImpact: unknown is broad).
    'plan', 'assign0', 'work0', 'build0', 'review0:r0,r1', 'fix0', 'review1:r0,r1',
    'assign1', 'work1', 'build1', 'review0:r0,r1', 'fix1', 'review1:r0,r1', 'check', 'wrap', 'done',
  ])
  // Stop after k jobs, save, load (as paused), resume, finish: the same jobs as the uninterrupted run.
  for (let k = 1; k < whole.length - 1; k++) {
    const o = team(2, 2)
    const before: Job[] = []
    assert.throws(() => drive(o, script(o), k, before))
    pause(o, 'turn failed', 99_000)
    const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
    assert.equal(saved.status, 'paused')
    assert.deepEqual(saved.phases, o.phases)
    resume(saved, 100_000)
    assert.equal(saved.status, 'running')
    const after = drive(saved, script(saved), 200, [], false)
    assert.deepEqual(kinds([...before, ...after]), kinds(whole), `k=${k}`)
    assert.equal(saved.status, 'done')
  }
})

test('a record saved while running loads paused; resume restarts working tasks', () => {
  const o = team(1, 0)
  startRun(o, 10)
  applyPlan(o, { phases: [{ title: 'A', goal: 'a' }] }, 20)
  applyTasks(o, 0, [{ persona: 'w0', title: 't', brief: 'b' }], 30)
  beginJob(o, nextJob(o), 40)
  assert.equal(o.phases[0]!.tasks![0]!.status, 'working')
  assert.deepEqual(nextJob(o), { kind: 'work', phase: 0, tasks: [] })
  const loaded = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.equal(loaded.status, 'paused')
  assert.ok(loaded.note)
  resume(loaded, 50)
  assert.equal(loaded.phases[0]!.tasks![0]!.status, 'pending')
  assert.deepEqual(nextJob(loaded), { kind: 'work', phase: 0, tasks: [loaded.phases[0]!.tasks![0]!.id] })
})

test('settings lowered while paused close the phase on resume', () => {
  const o = team(0, 1, { reviewRounds: 2 })
  applyPlan(o, { phases: [{ title: 'A', goal: 'a' }, { title: 'B', goal: 'b' }] }, 1)
  applyBuild(o, 0, 'built', 2)
  assert.equal(nextJob(o).kind, 'review')
  pause(o, 'x', 3)
  o.settings.reviewRounds = 0
  assert.deepEqual(nextJob(o), { kind: 'close', phase: 0 })
  resume(o, 4)
  assert.equal(o.phases[0]!.status, 'done')
  assert.deepEqual(nextJob(o), { kind: 'build', phase: 1 })
})

test('the clock counts only running time', () => {
  const o = team(0, 0)
  startRun(o, 1000)
  assert.equal(activeMsOf(o, 1500), 500)
  pause(o, '', 2000)
  assert.equal(o.activeMs, 1000)
  assert.equal(activeMsOf(o, 9000), 1000)
  resume(o, 10_000)
  fail(o, 'broke', 10_250)
  assert.equal(o.activeMs, 1250)
  assert.equal(o.status, 'failed')
  assert.equal(o.note, 'broke')
  assert.deepEqual(o.events.map(e => e.kind), ['started', 'paused', 'resumed', 'failed'])
})

// -- events, loading -----------------------------------------------------------------------------------

test('events are capped to the newest', () => {
  const o = team(0, 0)
  for (let i = 0; i < MAX_EVENTS + 50; i++) pushEvent(o, { kind: 'paused', at: i + 1, text: String(i) })
  assert.equal(o.events.length, MAX_EVENTS)
  assert.equal(o.events[0]!.text, '50')
})

test('normalizeOrchestration survives damaged data and clamps settings', () => {
  for (const bad of [null, 1, 'x', [], {}, { id: 'a' }]) assert.equal(normalizeOrchestration(bad), null)
  const o = normalizeOrchestration({
    id: 'o1', projectPath: '/p', status: 'weird',
    settings: { reviewRounds: 99, parallel: -3, mode: 'nope', commit: 'yes' },
    personas: [{ id: 'a', name: 'A', role: 'lead', agent: 'martian' }, { name: 'no id' }, null, { id: 'b', role: 'reviewer' }],
    phases: [{ title: 'P', tasks: [{ id: 't', persona: 'gone', status: 'odd' }, {}], rounds: [{ reviews: [{ persona: 'b', findings: [{ id: 'f', severity: 'x' }, {}] }, { persona: 'gone' }] }] }, 'junk'],
    events: [{ kind: 'started', at: 1 }, { kind: 'nonsense' }],
    chats: { a: 't1', gone: 't2', b: 3 },
    checks: 9,
    activeMs: -5,
  })!
  assert.equal(o.status, 'draft')
  assert.deepEqual(o.settings, { mode: 'auto', reviewRounds: 5, parallel: 1, commit: true, freshPhases: true, where: 'here' })
  assert.deepEqual(o.personas.map(p => [p.id, p.agent, p.model]), [['a', 'claude', 'default'], ['b', 'claude', 'default']])
  assert.equal(o.phases.length, 1)
  assert.deepEqual(o.phases[0]!.tasks!.map(t => [t.persona, t.status]), [['a', 'pending']])
  assert.equal(o.phases[0]!.rounds[0]!.reviews.length, 1)
  assert.deepEqual(o.phases[0]!.rounds[0]!.reviews[0]!.findings.map(f => f.severity), ['major'])
  assert.equal(o.planned, true)
  assert.deepEqual(o.chats, { a: 't1' })
  assert.equal(o.checks, 0)
  assert.equal(o.activeMs, 0)
  assert.equal(o.events.length, 1)
})

test('the demo round-trips through normalize and is mid-review', () => {
  const now = 10_000_000_000
  const demo = demoOrchestration('/p', now)
  const copy = normalizeOrchestration(JSON.parse(JSON.stringify(demo)))!
  assert.deepEqual(copy.phases, demo.phases)
  assert.deepEqual(copy.personas, demo.personas)
  assert.equal(copy.status, 'paused')
  assert.deepEqual(nextJob(demo), { kind: 'review', phase: 2, round: 1, personas: ['p-ux', 'p-acc'] })
  const statuses = new Set(demo.phases.flatMap(p => p.rounds.flatMap(r => r.reviews.flatMap(v => v.findings.map(f => f.status)))))
  assert.deepEqual([...statuses].sort(), ['deferred', 'fixed', 'open'])
  assert.ok(demo.events.length >= 20)
  assert.equal(new Set(demo.personas.map(p => p.agent)).size, 4)
  const d = demoDraft('/p', now)
  assert.equal(d.status, 'draft')
  assert.deepEqual(teamProblems(d), [])
  assert.equal(nextJob(d).kind, 'plan')
})

// -- prompts ---------------------------------------------------------------------------------------------

test('standing instructions stay short: a long brief or goal is cut there and goes whole with the first job', () => {
  const o = demoOrchestration('/p', 10_000_000)
  const lead = o.personas.find(p => p.id === 'p-lead')!
  // Short texts: nothing is cut and nothing goes along.
  assert.equal(firstJobLead(o, lead), '')
  assert.doesNotMatch(systemPromptFor(o, lead), /Cut here/)

  const goal = `Build the ledger. ${'Every sale has a VAT rate. '.repeat(400)}THE END OF THE GOAL`
  const brief = `You lead. ${'Check the sums twice. '.repeat(200)}THE END OF THE BRIEF`
  o.goal = goal
  lead.brief = brief
  for (let i = 0; o.personas.length < 12; i++) o.personas.push({ ...o.personas[1]!, id: `p-x${i}`, name: `Reviewer ${i}`, focus: 'f'.repeat(160) })
  const sys = systemPromptFor(o, lead)
  assert.ok(sys.length < 7000, `standing instructions are ${sys.length} characters`)
  assert.match(sys, /Cut here/)
  assert.doesNotMatch(sys, /THE END OF THE GOAL|THE END OF THE BRIEF/)
  const first = firstJobLead(o, lead)
  assert.match(first, /THE END OF THE GOAL/)
  assert.match(first, /THE END OF THE BRIEF/)
  // A persona with a short brief still gets the long goal.
  const other = o.personas[1]!
  assert.match(firstJobLead(o, other), /THE END OF THE GOAL/)
  assert.doesNotMatch(firstJobLead(o, other), /Your brief, in full/)
})

test('a run that was running when the app went keeps the time up to its last save', () => {
  const o = demoOrchestration('/p', 10_000_000)
  o.status = 'running'
  o.activeMs = 1000
  o.runningSince = 9_000_000
  o.updatedAt = 9_600_000
  const loaded = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.equal(loaded.status, 'paused')
  assert.equal(loaded.activeMs, 601_000)
  assert.equal(loaded.runningSince, undefined)
})

test('prompts carry what each persona needs and no em dashes', () => {
  const o = demoOrchestration('/p', 10_000_000)
  const by = (id: string) => o.personas.find(p => p.id === id)!
  const sys = systemPromptFor(o, by('p-sec'))
  assert.match(sys, /Never change, create or delete files/)
  assert.match(sys, /Security \(reviewer, you\)/)
  assert.match(sys, /invoicing app/)
  assert.match(systemPromptFor(o, by('p-lead')), /Conventional Commit/)
  assert.match(systemPromptFor(o, by('p-lead')), /use main for the first commit.*keep the current branch/)
  o.settings.commit = false
  assert.match(systemPromptFor(o, by('p-lead')), /Do not commit/)
  o.settings.commit = true

  const review = promptFor(o, { kind: 'review', phase: 2, round: 1, personas: ['p-acc'] }, by('p-acc'))
  assert.match(review, /\[f-5\]/)
  assert.match(review, /\[f-6\]/)
  assert.doesNotMatch(review, /\[f-4\]/)
  assert.match(review, /added the VAT number/)
  assert.match(review, /```mango-review/)

  const fix = promptFor(o, { kind: 'fix', phase: 2, round: 0 }, by('p-lead'))
  assert.match(fix, /Accounting expert/)
  assert.match(fix, /\[f-5\]/)

  const build = promptFor(o, { kind: 'build', phase: 2 }, by('p-lead'))
  assert.match(build, /FAILED/)
  assert.match(build, /commit the phase/)

  const work = promptFor(o, { kind: 'work', phase: 2, tasks: ['k-5'] }, by('p-api'))
  assert.match(work, /PDF rendering endpoint/)

  const all: Job[] = [{ kind: 'plan' }, { kind: 'assign', phase: 3 }, { kind: 'check' }, { kind: 'wrap' }]
  for (const job of all) {
    const text = promptFor(o, job, by('p-lead'))
    assert.ok(text.length > 100, job.kind)
    assert.ok(!/—/.test(text), job.kind)
    const tag = replyTagOf(job)
    if (tag) assert.ok(text.includes('```' + tag), job.kind)
  }
  assert.match(promptFor(o, { kind: 'assign', phase: 3 }, by('p-lead')), /- API builder/)
  assert.match(repairPrompt('mango-tasks'), /```mango-tasks/)
  const tp = teamPrompt('An app for dentists', 99)
  assert.match(tp, /Make 8 personas/)
  assert.match(tp, /dentists/)
  assert.ok(!/—/.test(sys + tp + review + fix + build + work))
})

// -- statistics ------------------------------------------------------------------------------------------

test('statsOf sums the team chats and reads persona states', () => {
  const now = 10_000_000_000
  const o = demoOrchestration('/p', now)
  const msg = (usage?: Message['usage'], elapsedMs = 1000): Message => ({ id: 'm', role: 'agent', parts: [], createdAt: 0, elapsedMs, ...(usage ? { usage } : {}) })
  const chat = (id: string, status: Thread['status'], messages: Message[], team?: Thread['team']) =>
    ({ id, status, messages, ...(team ? { team } : {}) }) as unknown as Thread
  const chats = [
    chat('t-demo-p-lead', 'running', [msg({ input: 100, output: 10, costUsd: 0.5 }), msg({ input: 50, output: 5 }), { id: 'u', role: 'user', parts: [], createdAt: 0 }]),
    chat('t-demo-p-api', 'error', [msg({ input: 10, output: 1 })]),
    chat('elsewhere', 'waiting', [msg()], { run: 'o-demo', persona: 'p-web' }),
  ]
  const s = statsOf(o, chats, now)
  assert.equal(s.phasesDone, 2)
  assert.equal(s.phasesTotal, 5)
  assert.ok(s.progress > 0.4 && s.progress < 0.6, String(s.progress))
  assert.deepEqual(s.job, { kind: 'review', phase: 2, round: 1, personas: ['p-ux', 'p-acc'] })
  assert.equal(s.phase, 2)
  assert.equal(s.turns, 4)
  assert.equal(s.tokensIn, 160)
  assert.equal(s.tokensOut, 16)
  assert.equal(s.costUsd, 0.5)
  assert.equal(s.busyMs, 4000)
  assert.equal(s.activeMs, o.activeMs + 6 * 60_000)
  assert.deepEqual(s.findings, { total: 6, open: 3, fixed: 2, deferred: 1, blocker: 2, major: 2, minor: 2 })
  assert.equal(s.findingsBy['p-acc']!.total, 3)
  assert.equal(s.rounds, 5)
  const p = Object.fromEntries(s.personas.map(x => [x.id, x]))
  assert.equal(p['p-lead']!.state, 'working')
  assert.equal(p['p-api']!.state, 'failed')
  assert.equal(p['p-web']!.state, 'waiting')
  assert.equal(p['p-web']!.chat, 'elsewhere')
  assert.equal(p['p-ux']!.state, 'idle')
  assert.equal(p['p-ux']!.costUsd, null)
  assert.equal(p['p-api']!.costUsd, null)
  assert.equal(p['p-acc']!.findings, 3)
  assert.equal(statsOf(o, [], now).costUsd, null)
  const draft = statsOf(demoDraft('/p'), [])
  assert.equal(draft.progress, 0)
  assert.equal(draft.job.kind, 'plan')
})

test('settle is a no-op mid-phase', () => {
  const o = team(1, 1)
  applyPlan(o, { phases: [{ title: 'A', goal: 'a' }] }, 1)
  settle(o, 2)
  assert.equal(o.phases[0]!.status, 'pending')
  assert.deepEqual(nextJob(o), { kind: 'assign', phase: 0 })
})

test('reports, summaries and the lead\'s answers keep their lines; the log counts in words', () => {
  const o = demoOrchestration('/p', 1_000)
  const p = o.phases[3]!
  p.tasks = [{ id: 'k-x', persona: 'p-api', title: 'Payments', brief: 'b', status: 'working' }]
  applyTaskReport(o, 3, 'k-x', 'Done.\n\n- Changed `pay.ts`\n- Tests pass', 2_000)
  assert.equal(p.tasks[0]!.report, 'Done.\n\n- Changed `pay.ts`\n- Tests pass')
  applyBuild(o, 3, 'Built payments.\n\nTry it with `pnpm dev`.', 3_000)
  assert.equal(p.summary, 'Built payments.\n\nTry it with `pnpm dev`.')
  const prompt = promptFor(o, { kind: 'build', phase: 3 }, o.personas[0]!)
  assert.match(prompt, /- API builder, "Payments":\n {2}Done\.\n\n {2}- Changed `pay\.ts`\n {2}- Tests pass/)

  // A round of one review asking for changes with two open findings: the fix is logged as a count, not the reply.
  applyReview(o, 3, 0, 'p-sec', { verdict: 'changes', summary: 's', fixed: [], findings: [
    { severity: 'major', title: 'A', detail: '' }, { severity: 'blocker', title: 'B', detail: '' },
  ] }, 4_000)
  assert.equal(o.events.at(-1)!.text, 'asked for changes, 2 new findings')
  applyFix(o, 3, 0, 'f-1: done\nf-2: done', 5_000)
  assert.equal(p.rounds[0]!.fixed, 'f-1: done\nf-2: done')
  assert.equal(o.events.at(-1)!.text, '2 findings addressed')
})

test('a run driven in its environment: what stops it, and where it may be', () => {
  const o = newOrchestration('env://h/i/home/agent/p', { agent: 'claude', model: 'opus', mode: 'auto' }, 1)
  o.goal = 'x'
  o.personas.push({ ...newPersona('worker', { agent: 'codex', model: 'default' }), id: 'w', name: 'W' })
  o.settings.where = 'environment'
  const ready = { node: 'v22.1.0', nodeOk: true, clis: { claude: true, codex: true, opencode: false }, gh: 'ready' as const }
  assert.deepEqual(teamProblems(o).map(p => p.code), ['environment-checking'])
  assert.deepEqual(teamProblems(o, { environment: ready }), [])
  assert.deepEqual(teamProblems(o, { environment: { ...ready, nodeOk: false, clis: { ...ready.clis, codex: false } } }).map(p => [p.code, p.persona]),
    [['environment-node', undefined], ['environment-cli', 'w']])
  o.settings.mode = 'edits'
  o.tracker = { kind: 'github' }
  assert.deepEqual(teamProblems(o, { environment: { ...ready, gh: 'signed-out' } }).map(p => p.code), ['environment-gh', 'environment-mode'])
  const local = { ...o, projectPath: '/p', settings: { ...o.settings, mode: 'auto' as const } }
  delete (local as Partial<typeof local>).tracker
  assert.deepEqual(teamProblems(local, { environment: ready }).map(p => p.code), ['environment-local'])
  assert.equal(normalizeOrchestration({ ...o })!.settings.where, 'environment')
  assert.equal(normalizeOrchestration({ ...o, projectPath: '/p' })!.settings.where, 'here')
  assert.equal(normalizeOrchestration({ ...o, settings: { ...o.settings, where: 'mars' } })!.settings.where, 'here')
})

test('plan splits retain independent scopes and reconnect replacements to saved keys after restart', () => {
  const o = team(2, 0)
  startRun(o)
  const task = (key: string, dependsOn: string[] = []) => ({ key, title: key, brief: key, writes: [key], dependsOn })
  applyPlan(o, parsePlan(block('mango-plan', { phases: [
    { title: 'First', goal: 'Initial change', tasks: [] },
    { title: 'Next', goal: 'Finish', tasks: [task('api'), task('web'), task('test', ['api'])] },
  ] }), o)!)
  assert.equal(nextJob(o).kind, 'build')
  const p = o.phases[1]!
  const web = p.tasks![1]!.id
  o.phases[0]!.changes = { base: 'a', current: 'b', files: ['API'], patch: '' }
  applyBuild(o, 0, 'Initial change')
  assert.equal(nextJob(o).kind, 'assign')
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.equal(nextJob(saved).kind, 'assign')
  assert.equal(parseTasks(block('mango-tasks', { tasks: [task('web')] }), saved), null)
  assert.equal(parseTasks(block('mango-tasks', { tasks: [task('test', ['api'])] }), saved), null)
  applyTasks(saved, 1, parseTasks(block('mango-tasks', { tasks: [task('api', ['web']), task('test', ['api'])] }), saved)!)
  assert.deepEqual(nextJob(saved), { kind: 'work', phase: 1, tasks: [web] })
  assert.deepEqual(saved.phases[1]!.tasks![1]!.dependsOn, [web])
  assert.deepEqual(nextJob(normalizeOrchestration(JSON.parse(JSON.stringify(saved)))!), nextJob(saved))
})

test('only an explicit positive check with delivery, usage, checks and limitations saves the wrap turn', () => {
  const summary = 'Changed the keyboard shortcuts in the editor.\nTry opening the command palette.\nChecked the focus order and ran 12 tests successfully.\nLimitations include untested accessibility on Linux.'
  const ready = () => {
    const o = team(0, 0, { commit: false })
    startRun(o)
    applyPlan(o, { phases: [{ title: 'Editor', goal: 'Keyboard shortcuts' }] })
    applyBuild(o, 0, 'Updated shortcuts')
    assert.equal(nextJob(o).kind, 'check')
    return o
  }
  const check = (finalSummary: string, complete = true) => parseCheck(block('mango-check', { complete, finalSummary }))!
  assert.equal(check(summary, false).finalSummary, undefined)
  assert.equal(check(summary.repeat(30)).finalSummary, undefined)
  for (const bad of ['Done', summary.split('\n').slice(0, 3).join('\n')]) {
    const o = ready()
    applyCheck(o, check(bad))
    assert.equal(nextJob(o).kind, 'wrap')
  }
  const steered = ready()
  addMessage(steered, 'Check the palette in a narrow window too.')
  applyCheck(steered, check(summary))
  assert.equal(steered.summary, undefined)
  assert.equal(nextJob(steered).kind, 'steer')
  const o = ready()
  o.settings.commit = true
  o.tracker = { kind: 'github', repo: 'org/repo', push: true }
  applyCheck(o, check(summary))
  assert.equal(o.status, 'running')
  assert.equal(o.tracker.pushPending, undefined)
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.equal(saved.summary, undefined)
  assert.equal(nextJob(saved).kind, 'wrap')
  const local = ready()
  applyCheck(local, check(summary))
  assert.equal(local.status, 'done')
  assert.equal(local.summary, summary)
})

test('a change to an approved input requires approval of the replacement graph, even after restart', () => {
  const o = team(1, 0, { planFirst: true })
  startRun(o)
  const task = { key: 'widget', title: 'Focus', brief: 'Focus widget', reads: ['types'], writes: ['widget'] }
  applyPlan(o, parsePlan(block('mango-plan', { phases: [
    { title: 'API', goal: 'Initial change', tasks: [] },
    { title: 'UI', goal: 'Finish', tasks: [task] },
  ] }), o)!)
  const first = o.decisions![0]!
  assert.ok(answerDecision(o, first.id, first.revision, '', 'approve'))
  o.phases[0]!.changes = { base: 'a', current: 'b', files: ['types'], patch: '' }
  applyBuild(o, 0, 'Changed interface')
  assert.equal(nextJob(o).kind, 'assign')
  beginJob(o, nextJob(o))
  applyTasks(o, 1, parseTasks(block('mango-tasks', { tasks: [{ ...task, brief: 'Use new interface' }] }), o)!)
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.equal(nextJob(saved).kind, 'hold')
  const second = saved.decisions!.at(-1)!
  assert.equal(answerDecision(saved, second.id, first.revision, '', 'approve'), false)
  assert.ok(answerDecision(saved, second.id, second.revision, '', 'approve'))
  resume(saved)
  assert.equal(nextJob(saved).kind, 'work')
})

test('historical references cannot grant approval, resolve a finding or cross reviewer boundaries', () => {
  const o = team(0, 2)
  startRun(o)
  applyPlan(o, { phases: [{ title: 'A', goal: 'a' }, { title: 'B', goal: 'b' }] })
  const p = o.phases[0]!
  p.status = 'done'
  const bug = { title: 'Missing row', severity: 'major', detail: 'Lost after refresh' } as const
  const reply: ParsedReview = { verdict: 'changes', findings: [bug], summary: 'Rechecked', fixed: ['abcd'] }
  p.rounds = [{ reviews: ['r0', 'r1'].map((persona, i) => ({
    persona, at: 1, verdict: 'changes', summary: '', findings: [
      { ...bug, id: i ? 'f-other-efgh' : 'f-mine-abcd', status: 'deferred' },
    ],
  })) }]
  const check = (edit: Partial<ParsedReview>) => reviewForRound(o, 1, 0, 'r0', { ...reply, ...edit })
  assert.deepEqual(check({}), { ...reply, fixed: [] })
  assert.equal(check({ verdict: 'approve' }), null)
  assert.equal(check({ findings: [] }), null)
  assert.equal(check({ findings: [{ ...bug, ref: 'abcd' }] }), null)
  assert.equal(check({ fixed: ['abcd', 'f-mine-abcd'] }), null)
  assert.equal(check({ fixed: ['efgh'] }), null)
  assert.equal(check({ fixed: ['abcd', 'unknown'] }), null)
  assert.equal(reviewForRound(o, 1, 1, 'r0', reply), null)
  p.rounds[0]!.reviews[1]!.findings[0]!.id = 'f-other-abcd'
  assert.equal(check({}), null)
})
