/**
 * Which reviewers recheck after a fix. Finding owners always do (`dueReviewers`). A reviewer who approved rechecks too
 * when the fix changed a file in the diff it approved: each round keeps one hash per file of the phase diff it
 * reviewed (`ReviewRound.scope`), and the diff after the fix is compared with it. A diff that cannot be read (none, a
 * truncated or binary one, too many files, an older record) is uncertain, and every approver rechecks. Files the fix
 * only added are new to every approver and are covered by the finding owners' recheck. Approvers recheck only when the run
 * opts in (`settings.recheckApprovers`); otherwise only finding owners do, and the run knowledge names what changed under
 * an approval. Plain Node: no Vue.
 */
import type { Orchestration, Phase, ReviewScope } from '../types/orchestration.ts'
import { fingerprint } from './chatSaves.ts'
import { findingBlocks, findingsOf, reviewersOf } from './orchestration.ts'

/** Files a round's saved scope may list; a larger diff is kept as uncertain. */
export const MAX_SCOPE_FILES = 200

/** One hash per file of the phase diff, or undefined when the diff cannot tell what a file holds. */
export function reviewScope(p: Phase): ReviewScope | undefined {
  const c = p.changes
  if (!c || p.incompleteDiff || !Array.isArray(c.files) || c.files.length > MAX_SCOPE_FILES || typeof c.patch !== 'string') return
  if (!c.files.length) return c.base === c.current ? { files: [] } : undefined
  const sections = new Map<string, string>()
  for (const part of c.patch.split(/^(?=diff --git )/m)) {
    const head = /^diff --git a\/(.+?) b\/(.+)$/m.exec(part)
    if (!head) continue
    // A binary change says nothing about its content: uncertain.
    if (/^(?:Binary files |GIT binary patch)/m.test(part)) return
    sections.set(head[2]!, part)
    if (head[1] !== head[2]) sections.set(head[1]!, '')
  }
  const files: ReviewScope['files'] = []
  for (const path of c.files) {
    const text = sections.get(path)
    // Listed but missing from the patch: the patch was cut short.
    if (text === undefined) return
    files.push({ path, hash: fingerprint(text) })
  }
  return { files }
}

/** A saved scope, checked on load. An invalid one is dropped, which only makes the next recheck broader. */
export function validReviewScope(s: unknown): s is ReviewScope {
  const v = s as ReviewScope
  return !!v && typeof v === 'object' && Object.keys(v).length === 1 && Array.isArray(v.files) && v.files.length <= MAX_SCOPE_FILES &&
    v.files.every(f => !!f && Object.keys(f).length === 2 && typeof f.path === 'string' && f.path.length > 0 && f.path.length <= 300 &&
      typeof f.hash === 'string' && /^\d{1,10}:\d{1,10}:\d{1,10}$/.test(f.hash))
}

/** Paths whose reviewed content changed or went away since `before`; null when either side is uncertain. */
export function changedSince(before: ReviewScope | undefined, after: ReviewScope | undefined): string[] | null {
  if (!before || !after) return null
  const now = new Map(after.files.map(f => [f.path, f.hash]))
  return before.files.filter(f => now.get(f.path) !== f.hash).map(f => f.path)
}

/** The scope a round's reviews saw; for the round under way, the phase as it is. */
function scopeAt(p: Phase, round: number) {
  return round < p.rounds.length ? p.rounds[round]?.scope : reviewScope(p)
}

/**
 * Reviewers whose last verdict before `round` was an approval with nothing of theirs left blocking, and whose approved
 * files the fixes since changed (or nobody can tell), whether or not the run rechecks them.
 */
export function approverImpact(o: Orchestration, p: Phase, round: number): { persona: string; files: string[] | null }[] {
  const out: { persona: string; files: string[] | null }[] = []
  for (const w of reviewersOf(o)) {
    const last = p.rounds.slice(0, round).findLastIndex(r => r.reviews.some(v => v.persona === w.id))
    const review = p.rounds[last]?.reviews.find(v => v.persona === w.id)
    if (!review || review.verdict !== 'approve' ||
      findingsOf(p, w.id).some(f => f.status === 'open' && findingBlocks(o, w.id, f))) continue
    // A rewrite already brings every reviewer back.
    if (p.rounds.slice(last, round).some(r => r.rewritten)) continue
    const files = changedSince(p.rounds[last]!.scope, scopeAt(p, round))
    if (files === null || files.length) out.push({ persona: w.id, files })
  }
  return out
}

/** The approvers who review again in `round`, within the configured rounds: none unless the run opts in. */
export function affectedApprovers(o: Orchestration, p: Phase, round: number): { persona: string; files: string[] | null }[] {
  return o.settings.recheckApprovers ? approverImpact(o, p, round) : []
}

/** Rechecks a fixed last round still owes with no round left to give them (the limit was lowered): a hold, never a pass. */
export function owedRechecks(o: Orchestration, p: Phase, due: (round: number) => string[]): string[] {
  if (!o.settings.recheckApprovers) return []
  const r = p.rounds.length - 1
  const last = p.rounds[r]
  if (!last || last.fixed === undefined || last.rewritten) return []
  return due(r + 1)
}
