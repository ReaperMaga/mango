/**
 * Whether an acceptance criterion is proven by evidence that still counts, by the same rules as the closure gate
 * (`closureHolds` in `runDecisions.ts`): the latest evidence linked to the criterion at the phase's current revision,
 * not marked stale, and of a kind the criterion's method accepts (a tool run that exited 0, a person's confirmation for
 * a manual criterion, a reviewer's for a review criterion). An interrupted or unknown observation is never a pass.
 * The stored `result` alone is not proof: a later revision or an outdated run leaves it saying `passed`.
 * Plain TypeScript with type-only imports, runnable in Node and shared by the desktop and the phone.
 */

import type { Criterion, Evidence, Phase } from '../types/orchestration.ts'

/** A tool's run that really ended with an exit code (older records have no observation). */
export function exitedRun(e: Pick<Evidence, 'observation' | 'exit' | 'command'> & { summary?: string }): boolean {
  return Number.isSafeInteger(e.exit) && (e.observation === undefined || e.observation?.state === 'exited') &&
    !unfinishedCheck(e.command ?? '', e.summary)
}

/** Some older drivers inferred zero from a tool acknowledgement. Reject known
 * non-results at read time too, including checks configured to run no tests. */
export function unfinishedCheck(command: string, summary?: string) {
  return summary !== command && /(?:in background|timed? out|timeout|did not finish|interrupted|stopped|cancelled|no tests? (?:ran|found))/i.test(summary ?? '') ||
    /(?:^|\s)(?:--(?:pass-?with-?no-?tests|dry-?run|no-?run|list(?:-?tests(?:-?only)?)?|collect-?only|help|version|watch(?:all)?|update(?:snapshot)?|fix)|-[hu])(?:[=\s]|$)/i.test(command)
}

/** The latest evidence linked to the criterion that is still current: this revision, not stale. */
export function currentEvidence(p: Pick<Phase, 'evidence' | 'revision'>, c: Pick<Criterion, 'id'>): Evidence | undefined {
  return p.evidence?.findLast(e => e.criterion === c.id && !outdatedEvidence(p, e))
}

export function outdatedEvidence(p: Pick<Phase, 'revision'>, e: Evidence): boolean {
  return !!e.stale || e.revision !== (p.revision ?? 0)
}

/** Whether the evidence is of a kind that proves the criterion passed. */
export function matchesTest(c: Pick<Criterion, 'description'>, e: Pick<Evidence, 'command'>) {
  const description = c.description.trim()
  // Only command-shaped criteria can be matched literally. Older records also
  // have manually named tests such as "keyboard navigation".
  return !/^(?:(?:npm|pnpm|yarn|bun|cargo|go) (?:run )?test|node --test|pytest|python -m pytest|vitest run)(?:\s|$)/.test(description) ||
    description === e.command?.trim()
}

export function provesPass(c: Pick<Criterion, 'method' | 'description'>, e: Evidence): boolean {
  return c.method === 'test' && e.source === 'tool' && matchesTest(c, e) && exitedRun(e) && e.exit === 0 ||
    c.method === 'manual' && e.source === 'manual' ||
    c.method === 'review' && e.source === 'reviewer'
}

/** A passed criterion with current evidence proving it: what the closure gate accepts. */
export function criterionPasses(p: Pick<Phase, 'evidence' | 'revision'>, c: Criterion): boolean {
  const e = currentEvidence(p, c)
  return c.result === 'passed' && !!e && provesPass(c, e)
}

/**
 * The state a criterion is shown in: `passed` only when current evidence proves it, `failed` only when a current tool
 * run exited non-zero, `pending` when nothing was ever reported, else `unverified` (a stored pass or failure whose
 * evidence is outdated, missing, interrupted or of the wrong kind).
 */
export function criterionState(p: Pick<Phase, 'evidence' | 'revision'>, c: Criterion): Criterion['result'] {
  if (criterionPasses(p, c)) return 'passed'
  if (c.result === 'pending') return 'pending'
  const e = currentEvidence(p, c)
  if (c.result === 'failed' && e && e.source === 'tool' && matchesTest(c, e) && exitedRun(e) && e.exit !== 0) return 'failed'
  return 'unverified'
}

/** How many of a phase's criteria are shown as passed, out of how many. */
export function criteriaPassed(p: Pick<Phase, 'evidence' | 'revision' | 'criteria'>): { passed: number; total: number } {
  const list = p.criteria ?? []
  return { passed: list.filter(c => criterionPasses(p, c)).length, total: list.length }
}
