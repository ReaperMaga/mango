/**
 * Whether an acceptance criterion is proven by evidence that still counts, by the same rules as the closure gate
 * (`closureHolds` in `runDecisions.ts`): the latest evidence linked to the criterion at the phase's current revision,
 * not marked stale, and of a kind the criterion's method accepts (a tool run that exited 0, a person's confirmation for
 * a manual criterion, a reviewer's for a review criterion). An interrupted or unknown observation is never a pass.
 * The stored `result` alone is not proof: a later revision or an outdated run leaves it saying `passed`.
 * Plain TypeScript, runnable in Node and shared by the desktop and the phone.
 */

import type { Criterion, Evidence, Phase } from '../types/orchestration.ts'
import { validRunId } from './runWorkflow.ts'

type ProcessResult = Pick<Evidence, 'observation' | 'exit' | 'command' | 'stale'> & { id?: string; summary?: string }

/** The same conservative test command grammar for planned checks, live tools and saved unlinked results. */
export function observedTestCommand(command: string): boolean {
  return typeof command === 'string' && /^(?:(?:npm|pnpm|yarn|bun|cargo|go) (?:run )?test|node --test|pytest|python -m pytest|vitest run)(?: [\w./:=@-]+)*$/.test(command)
}

const samePath = (a: string, b: string) => {
  const plain = (p: string) => {
    const x = p.trim().replace(/\\/g, '/').replace(/^\/([a-z])(?=\/|$)/i, '$1:').replace(/\/+$/, '')
    return /^[a-z]:/i.test(x) ? x.toLowerCase() : x
  }
  return plain(a) === plain(b)
}

/**
 * Whether a shell that keeps its folder between commands (Claude Code's) is somewhere else than `dir` after `command`,
 * so a plain `pnpm test` there would check another package. Only going back to `dir` by its full path clears it;
 * anything else that may change folders sets it.
 */
export function leftFolder(moved: boolean, command: string, ok: boolean, dir: string): boolean {
  const changes = command.match(/(?:^|[\s;&|({])(?:cd|pushd|popd|chdir)(?=[\s;&|)]|$)/g)
  if (!changes) return moved
  const back = /^cd (?:"([^"]+)"|'([^']+)'|([^\s"';&|]+))\s*(?:$|&&|;)/.exec(command.trim())
  return !(ok && changes.length === 1 && back && samePath(back[1] ?? back[2] ?? back[3]!, dir))
}

/** Validate provenance before using a live result and before restoring it from disk. */
export function validProcessResult(e: ProcessResult) {
  const v = e.observation
  if (e.stale !== undefined && typeof e.stale !== 'boolean' || e.exit !== undefined && !Number.isSafeInteger(e.exit) ||
    e.command !== undefined && (typeof e.command !== 'string' || !e.command.trim() || e.command.length > 2000)) return false
  if (v === undefined) return true
  return !!v && Object.keys(v).every(k => ['attempt', 'durationMs', 'state', 'fingerprint', 'reusedFrom'].includes(k)) &&
    validRunId(v.attempt) && (v.durationMs === undefined || Number.isSafeInteger(v.durationMs) && v.durationMs >= 0) &&
    (v.state === 'exited' ? e.exit !== undefined : ['interrupted', 'unknown'].includes(v.state) && e.exit === undefined) &&
    (v.fingerprint === undefined || typeof v.fingerprint === 'string' && /^[a-f0-9]{64}$/.test(v.fingerprint)) &&
    (v.reusedFrom === undefined || validRunId(v.reusedFrom) && v.reusedFrom !== e.id && !!v.fingerprint && e.exit === 0)
}

/** A tool's run that really ended with an exit code (older records have no observation). */
export function exitedRun(e: ProcessResult): boolean {
  return validProcessResult(e) && e.exit !== undefined &&
    !unfinishedCheck(e.command ?? '', e.summary)
}

/** Some older drivers inferred zero from a tool acknowledgement. Reject known
 * non-results at read time too, including checks configured to run no tests. */
export function unfinishedCheck(command: string, summary?: string) {
  return summary !== command && /(?:in (?:the )?background|timed? out|timeout|did not finish|interrupted|stopped|cancelled|canceled|partial (?:result|output)|still running|no tests? (?:ran|found))/i.test(summary ?? '') ||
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
  return !/^(?:(?:npm|pnpm|yarn|bun|cargo|node|python3?|npx|dotnet|mvn|gradle)\s+|(?:go|make)\s+test|(?:pytest|vitest|jest|ctest|mocha)(?:\s|$)|\.\/|\w+=\S+\s+)/.test(description) ||
    typeof e.command === 'string' && description === e.command.trim()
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
  if (c.result === 'failed' && c.method === 'test' && e && e.source === 'tool' && matchesTest(c, e) && exitedRun(e) && e.exit !== 0) return 'failed'
  return 'unverified'
}

/** How many of a phase's criteria are shown as passed, out of how many. */
export function criteriaPassed(p: Pick<Phase, 'evidence' | 'revision' | 'criteria'>): { passed: number; total: number } {
  const list = p.criteria ?? []
  return { passed: list.filter(c => criterionPasses(p, c)).length, total: list.length }
}
