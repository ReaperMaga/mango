/**
 * What one saved evidence row proves, as the results and the graph inspector show it: where it came from (a tool run
 * observed here, one reused from an earlier identical run, an agent's or reviewer's report, a person's confirmation),
 * whether it still counts (stale, interrupted, unavailable) and, for a tool run, its exit and measured duration. Only
 * a current tool run that exited 0 is a pass: everything else is shown as what it is, never with a pass mark.
 * Text is redacted before it is returned. Plain TypeScript, runnable in Node.
 */

import type { Evidence, Orchestration, Phase } from '../types/orchestration.ts'
import { currentEvidence, exitedRun, matchesTest, outdatedEvidence } from './criterionEvidence.ts'
import { redactCredentials } from './runRedaction.ts'

export type EvidenceKind = 'observed' | 'failed' | 'reused' | 'reported' | 'manual' | 'stale' | 'interrupted' | 'unavailable'

export interface EvidenceView {
  readonly kind: EvidenceKind
  /** A current, observed (or reused) tool run that exited 0. */
  readonly pass: boolean
  readonly by: Evidence['source']
  readonly at: number
  readonly revision: number
  /** Redacted and bounded. */
  readonly command: string | null
  readonly summary: string
  /** Only for a run that really exited. */
  readonly exit: number | null
  readonly durationMs: number | null
  /** The evidence a reused observation was taken from, when the record still holds it. */
  readonly source: { readonly phase: string; readonly evidence: string; readonly at: number } | null
}

const COMMAND_CHARS = 300
const SUMMARY_CHARS = 2000

function bounded(text: string, limit: number) {
  const clean = redactCredentials(text).trim()
  return clean.length > limit ? clean.slice(0, limit - 1).trimEnd() + '…' : clean
}

/** The kind alone (the graph inspector's chip). */
export function evidenceKind(p: Phase, e: Evidence): EvidenceKind {
  if (outdatedEvidence(p, e)) return 'stale'
  if (e.observation?.state === 'interrupted') return 'interrupted'
  if (e.source === 'manual') return 'manual'
  if (e.source !== 'tool') return 'reported'
  if (e.criterion) {
    // Linked to a criterion: only the newest current row for it counts, and only for a matching test criterion.
    if (currentEvidence(p, { id: e.criterion }) !== e) return 'stale'
    const criterion = p.criteria?.find(c => c.id === e.criterion)
    if (!criterion || criterion.method !== 'test' || !matchesTest(criterion, e)) return 'unavailable'
  } else {
    // A rerun of the same command displaces an earlier result.
    const latest = p.evidence?.findLast(x => x.source === 'tool' && !x.criterion && !outdatedEvidence(p, x) && x.command === e.command)
    if (latest !== e) return 'stale'
  }
  if (!e.command?.trim() || !exitedRun(e) || e.observation && e.observation.state !== 'exited') return 'unavailable'
  if (e.exit !== 0) return 'failed'
  return e.observation?.reusedFrom ? 'reused' : 'observed'
}

export function evidenceView(o: Pick<Orchestration, 'phases'>, p: Phase, e: Evidence): EvidenceView {
  const kind = evidenceKind(p, e)
  const exited = e.source === 'tool' && exitedRun(e) && (!e.observation || e.observation.state === 'exited')
  const duration = e.observation?.durationMs
  let source: EvidenceView['source'] = null
  const from = e.observation?.reusedFrom
  if (from) {
    for (const q of o.phases) {
      const hit = q.evidence?.find(x => x.id === from)
      if (hit) { source = { phase: q.id, evidence: hit.id, at: hit.at }; break }
    }
  }
  return {
    kind,
    pass: kind === 'observed' || kind === 'reused',
    by: e.source,
    at: e.at,
    revision: e.revision,
    command: e.source === 'tool' && e.command ? bounded(e.command, COMMAND_CHARS) || null : null,
    summary: bounded(e.summary ?? '', SUMMARY_CHARS),
    exit: exited ? e.exit ?? null : null,
    durationMs: typeof duration === 'number' && Number.isSafeInteger(duration) && duration >= 0 ? duration : null,
    source,
  }
}
