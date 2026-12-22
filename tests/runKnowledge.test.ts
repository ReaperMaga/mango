/**
 * Source-linked context for fresh conversations (`utils/runKnowledge.ts`) and where prompts use it.
 *
 *   node --test tests/runKnowledge.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import { addMessage, applyBuild, applyPlan, newOrchestration, newPersona, promptFor, startRun } from '../app/utils/orchestration.ts'
import { invalidate } from '../app/utils/runDecisions.ts'
import { KNOWLEDGE, knowledgeLines, runKnowledge } from '../app/utils/runKnowledge.ts'

const model = { agent: 'claude' as const, model: 'default' }
const SECRET = 'ghp_' + 'A'.repeat(36)

/** Two phases: the first done with a test run, a person's decision and a summary; the second under way. */
function run(): Orchestration {
  const o = newOrchestration('/app', model)
  o.goal = 'Build invoices'
  o.personas.push({ ...newPersona('reviewer', model), id: 'r-1', name: 'Reviewer' })
  startRun(o)
  applyPlan(o, { phases: [{ title: 'Storage', goal: 'Save invoices' }, { title: 'List', goal: 'List invoices' }] })
  const [a, b] = o.phases
  a!.status = 'done'
  a!.summary = 'Invoices are saved in SQLite through server/store.ts.'
  a!.changes = { base: 'a'.repeat(40), current: 'b'.repeat(40), files: ['server/store.ts'], patch: '' }
  a!.evidence = [{ id: 'e-test', source: 'tool', actor: 'lead', at: 1, revision: 0, summary: 'ok', command: 'pnpm test', exit: 0,
    observation: { attempt: 'a-1', state: 'exited' } }]
  o.decisions = [
    { id: 'd-1', kind: 'question', revision: 0, phase: a!.id, question: 'Which database?', at: 1, status: 'answered', answer: 'SQLite' },
    { id: 'd-2', kind: 'question', revision: 0, phase: a!.id, question: 'Index?', at: 1, status: 'answered', answer: 'Use an index', adviser: 'w-1' },
  ]
  b!.status = 'working'
  return o
}

test('observed facts, claims and limits stay apart, each with its source', () => {
  const o = run()
  const k = runKnowledge(o, 1)
  assert.deepEqual(k.observed.map(l => [l.text, l.source]), [
    ['pnpm test exited 0', 'phase 1, e-test'],
    ['Changed 1 file: server/store.ts', 'phase 1, diff'],
    ['The person decided on "Which database?": SQLite', 'phase 1, d-1'],
  ])
  assert.deepEqual(k.interpreted.map(l => l.source), ['phase 1, lead summary', 'phase 1, d-2'])
  const text = knowledgeLines(k)
  assert.match(text, /^Observed by Mango[\s\S]*claims, not checked by Mango[\s\S]*Advice on "Index\?"/)
})

test('a run with nothing to say adds nothing, and missing history is no error', () => {
  const o = newOrchestration('/app', model)
  assert.equal(knowledgeLines(runKnowledge(o, 0)), '')
  startRun(o)
  applyPlan(o, { phases: [{ title: 'One', goal: 'g' }] })
  assert.equal(knowledgeLines(runKnowledge(o, 0)), '')
  assert.equal(knowledgeLines(runKnowledge(o, 5)), '')
})

test('evidence from before a revision is counted as stale and left out', () => {
  const o = run()
  invalidate(o.phases[0]!)
  const k = runKnowledge(o, 1)
  assert.ok(!k.observed.some(l => l.text.includes('pnpm test')))
  assert.equal(k.stale, 1)
  assert.match(knowledgeLines(k), /1 earlier observation is stale/)
})

test('credentials are masked and the person\'s messages never appear', () => {
  const o = run()
  o.phases[0]!.evidence![0]!.command = `curl -H "Authorization: Bearer ${SECRET}" https://api.example.com`
  o.phases[0]!.summary = `Deployed with token ${SECRET}.`
  assert.ok(addMessage(o, 'Private note for the reviewer only: PRIVATE-CANARY', { recipient: 'r-1' }))
  assert.ok(addMessage(o, 'Team note TEAM-CANARY'))
  const text = knowledgeLines(runKnowledge(o, 1))
  assert.ok(text.length > 0)
  assert.ok(!text.includes(SECRET), text)
  assert.ok(!text.includes('PRIVATE-CANARY') && !text.includes('TEAM-CANARY'))
})

test('every section and the whole are bounded; the newest phases win', () => {
  const o = run()
  const p = o.phases[0]!
  p.changes!.files = Array.from({ length: 50 }, (_, i) => `src/file${i}.ts`)
  p.evidence = Array.from({ length: 40 }, (_, i) => ({ id: 'e-' + i, source: 'tool' as const, actor: 'lead', at: i, revision: 0,
    summary: 'x', command: 'pnpm test ' + 'x'.repeat(400) + i, exit: 0, observation: { attempt: 'a', state: 'exited' as const } }))
  const text = knowledgeLines(runKnowledge(o, 1))
  assert.ok(text.length <= KNOWLEDGE.all + 400, String(text.length))
  assert.match(text, /- and \d+ more/)
  assert.ok(text.split('\n').every(l => l.length <= KNOWLEDGE.line + 40))
})

test('fresh leads and reviewers get it; a phase with nothing observed adds nothing to the review', () => {
  const o = run()
  const lead = o.personas.find(p => p.role === 'lead')!
  const reviewer = o.personas.find(p => p.role === 'reviewer')!
  const fresh = promptFor(o, { kind: 'build', phase: 1 }, lead, { fresh: true })
  assert.match(fresh, /remember nothing[\s\S]*Observed by Mango[\s\S]*pnpm test exited 0 \[phase 1, e-test\]/)
  // A continuing conversation already knows it.
  assert.doesNotMatch(promptFor(o, { kind: 'build', phase: 1 }, lead), /Observed by Mango/)
  applyBuild(o, 1, 'Listed')
  const quiet = promptFor(o, { kind: 'review', phase: 1, round: 0, personas: [reviewer.id] }, reviewer)
  assert.doesNotMatch(quiet, /Observed by Mango|Limits and open points/)
  o.phases[1]!.changes = { base: 'a'.repeat(40), current: 'c'.repeat(40), files: ['web/list.vue'], patch: '' }
  const told = promptFor(o, { kind: 'review', phase: 1, round: 0, personas: [reviewer.id] }, reviewer)
  assert.match(told, /Changed 1 file: web\/list\.vue \[phase 2, diff\]/)
  // A review sees its own phase only.
  assert.doesNotMatch(told, /server\/store\.ts|SQLite/)
})
