/**
 * A criterion shown as passed only from current evidence, by the closure gate's rules.
 *
 *   node --test tests/criterionEvidence.test.ts      (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { criteriaPassed, criterionPasses, criterionState, currentEvidence } from '../app/utils/criterionEvidence.ts'
import type { Criterion, Evidence, Phase } from '../app/types/orchestration.ts'

const crit = (method: Criterion['method'], result: Criterion['result'] = 'passed'): Criterion =>
  ({ id: 'c1', description: 'check', method, required: true, result })
const ev = (x: Partial<Evidence>): Evidence => ({ id: 'e', criterion: 'c1', actor: 'a', at: 1, source: 'tool', revision: 0, summary: 's', ...x })
const phase = (evidence: Evidence[], revision = 0) => ({ evidence, revision }) as Pick<Phase, 'evidence' | 'revision'>

test('a pass needs current, unstale evidence of an accepted kind', () => {
  const c = crit('test')
  assert.equal(criterionState(phase([ev({ exit: 0, command: 'pnpm test' })]), c), 'passed')
  // Earlier revision, stale, or nothing at all: unverified.
  assert.equal(criterionState(phase([ev({ exit: 0, revision: 1 })], 2), c), 'unverified')
  assert.equal(criterionState(phase([ev({ exit: 0, stale: true })]), c), 'unverified')
  assert.equal(criterionState(phase([]), c), 'unverified')
  // An agent's prose never proves a test.
  assert.equal(criterionState(phase([ev({ source: 'agent' })]), c), 'unverified')
  // Interrupted or unknown observations are not exits.
  assert.equal(criterionState(phase([ev({ observation: { attempt: 'a1', state: 'interrupted' } })]), c), 'unverified')
  assert.equal(criterionState(phase([ev({ exit: 0, observation: { attempt: 'a1', state: 'unknown' } })]), c), 'unverified')
  assert.equal(criterionState(phase([ev({ exit: 0, observation: { attempt: 'a1', state: 'exited' } })]), c), 'passed')
  // The latest current evidence decides.
  assert.equal(criterionState(phase([ev({ exit: 0 }), ev({ exit: 1 })]), { ...c, result: 'failed' }), 'failed')
})

test('manual and review criteria accept their own sources only', () => {
  for (const method of ['manual', 'review'] as const) {
    assert.equal(criterionPasses(phase([ev({ exit: 0 })]), crit(method)), false)
  }
  assert.equal(criterionPasses(phase([ev({ source: 'manual' })]), crit('manual')), true)
  assert.equal(criterionPasses(phase([ev({ source: 'reviewer' })]), crit('manual')), false)
  assert.equal(criterionPasses(phase([ev({ source: 'reviewer' })]), crit('review')), true)
  assert.equal(criterionPasses(phase([ev({ source: 'manual' })]), crit('review', 'unverified')), false)
})

test('pending stays pending, a failure without current evidence reads unverified, counts follow the shown state', () => {
  assert.equal(criterionState(phase([]), crit('test', 'pending')), 'pending')
  assert.equal(criterionState(phase([ev({ exit: 1, revision: 0 })], 1), crit('test', 'failed')), 'unverified')
  const p = { revision: 1, evidence: [ev({ exit: 0, revision: 0 }), ev({ criterion: 'c2', exit: 0, revision: 1 })],
    criteria: [crit('test'), { ...crit('test'), id: 'c2' }] } as Pick<Phase, 'evidence' | 'revision' | 'criteria'>
  assert.deepEqual(criteriaPassed(p), { passed: 1, total: 2 })
  assert.equal(currentEvidence(p, { id: 'c1' }), undefined)
})
