import test from 'node:test'
import assert from 'node:assert/strict'
import type { Evidence, Orchestration, Phase } from '../app/types/orchestration.ts'
import { evidenceView } from '../app/utils/runEvidenceView.ts'

const FP = 'a'.repeat(64)
const row = (id: string, extra: Partial<Evidence> = {}): Evidence =>
  ({ id, actor: 'lead', at: 10, revision: 0, source: 'tool', summary: 'Ran', command: 'pnpm test', exit: 0, ...extra })
const phase = (evidence: Evidence[], extra: Partial<Phase> = {}): Phase => ({
  id: 'p1', title: 'P', goal: 'G', status: 'done', rounds: [], evidence,
  criteria: [{ id: 'c', description: 'pnpm test', method: 'test', required: true, result: 'passed' },
    { id: 'm', description: 'Looks right', method: 'manual', required: false, result: 'passed' }],
  ...extra,
})
const view = (p: Phase, o: Pick<Orchestration, 'phases'> = { phases: [p] }) => (id: string) => evidenceView(o, p, p.evidence!.find(e => e.id === id)!)

test('each provenance reads apart, and only a current exited zero run carries a pass mark', () => {
  const p = phase([
    row('observed', { criterion: 'c', observation: { attempt: 'a1', state: 'exited', durationMs: 4200 } }),
    row('failed', { command: 'pnpm lint', exit: 2, observation: { attempt: 'a2', state: 'exited', durationMs: 900 } }),
    row('reported', { source: 'agent', command: undefined, exit: undefined, summary: 'All tests pass' }),
    row('reviewer', { source: 'reviewer', command: undefined, exit: undefined, summary: 'Looks fine' }),
    row('manual', { source: 'manual', criterion: 'm', command: undefined, exit: undefined, summary: 'Checked by hand' }),
    row('stale', { command: 'pnpm build', revision: 0, stale: true }),
    row('interrupted', { command: 'pnpm e2e', exit: undefined, observation: { attempt: 'a3', state: 'interrupted', durationMs: 50 } }),
    row('unknown', { command: 'cargo test', exit: undefined, observation: { attempt: 'a4', state: 'unknown' } }),
    row('orphan', { command: 'go test ./...', criterion: 'gone' }),
  ])
  const v = view(p)
  const expected: Record<string, [string, boolean]> = {
    observed: ['observed', true], failed: ['failed', false], reported: ['reported', false], reviewer: ['reported', false],
    manual: ['manual', false], stale: ['stale', false], interrupted: ['interrupted', false], unknown: ['unavailable', false],
    orphan: ['unavailable', false],
  }
  for (const [id, [kind, pass]] of Object.entries(expected)) {
    assert.equal(v(id).kind, kind, id)
    assert.equal(v(id).pass, pass, id)
  }
  assert.equal(v('observed').durationMs, 4200)
  assert.equal(v('observed').exit, 0)
  assert.equal(v('failed').exit, 2)
  assert.equal(v('interrupted').exit, null, 'no exit for a run that did not end')
  assert.equal(v('interrupted').durationMs, 50)
  assert.equal(v('reported').command, null)
})

test('a reused observation links to the evidence it was taken from, and is not a pass once outdated', () => {
  const earlier = phase([row('src', { at: 5, observation: { attempt: 'a1', state: 'exited', durationMs: 3000, fingerprint: FP } })], { id: 'p0' })
  const p = phase([row('copy', { criterion: 'c', observation: { attempt: 'a2', state: 'exited', fingerprint: FP, reusedFrom: 'src' } })])
  const o = { phases: [earlier, p] }
  const reused = view(p, o)('copy')
  assert.equal(reused.kind, 'reused')
  assert.equal(reused.pass, true)
  assert.deepEqual(reused.source, { phase: 'p0', evidence: 'src', at: 5 })
  // The source pruned from the record: still reused, no link.
  assert.equal(view(p, { phases: [p] })('copy').source, null)
  const later = phase(p.evidence!, { revision: 1 })
  assert.equal(view(later, { phases: [earlier, later] })('copy').kind, 'stale')
  assert.equal(view(later, { phases: [earlier, later] })('copy').pass, false)
})

test('a rerun displaces the earlier result of the same command; a newer note displaces a criterion pass', () => {
  const p = phase([row('first', { command: 'pnpm lint' }), row('second', { command: 'pnpm lint', exit: 1 }),
    row('pass', { criterion: 'c' }), row('note', { criterion: 'c', source: 'agent', command: undefined, exit: undefined, summary: 'Fine' })])
  const v = view(p)
  assert.equal(v('first').kind, 'stale')
  assert.equal(v('second').kind, 'failed')
  assert.equal(v('pass').kind, 'stale')
  assert.equal(v('pass').pass, false)
})

test('commands and summaries are redacted and bounded', () => {
  const p = phase([row('secret', { command: 'curl -u admin:CANARYONE https://example.invalid', summary: 'password: CANARYTWO ' + 'x'.repeat(5000) })])
  const v = view(p)('secret')
  assert.doesNotMatch(JSON.stringify(v), /CANARY/)
  assert.ok(v.summary.length <= 2000)
  assert.match(v.command!, /^curl/)
})

test('results render every evidence row through the redacted view, never raw commands or summaries', async () => {
  const { readFileSync } = await import('node:fs')
  const read = (name: string) => readFileSync(new URL('../app/components/orchestrator/' + name + '.vue', import.meta.url), 'utf8')
  const results = read('OrchestratorChecks')
  assert.match(results, /<OrchestratorEvidence v-for="e in evidence"/)
  assert.match(results, /<OrchestratorEvidence v-for="e in others"/)
  assert.doesNotMatch(results, /\be\.(?:command|summary)\b/)
  const made = read('OrchestratorMade')
  const drawn = made.slice(made.indexOf('<template>'))
  assert.equal(drawn.match(/evidenceTitle\(/g)?.length, drawn.match(/redactCredentials\([^)]*evidenceTitle\(/g)?.length)
  const row = read('OrchestratorEvidence')
  assert.match(row, /evidenceView\(props\.run, props\.phase, props\.evidence\)/)
  assert.doesNotMatch(row, /evidence\.(?:command|summary)/)
})
