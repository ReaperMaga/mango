/**
 * What a persona starting a fresh conversation may take from the saved run, each line with its source: what Mango
 * observed itself (exited test commands, criterion results, changed files, the person's own decisions), what agents
 * claimed (the lead's summaries, advisory answers) and what is open or unknown. Only the current revision of a phase
 * counts: evidence from before a revision is counted as stale and left out. Bounded and redacted.
 *
 * Never read here: the person's messages to the team or to one persona (they have their own, addressed path), Ask Mango
 * (not in the record), issue comments, worker reports, attachments, raw diffs or tool output. Plain Node: no Vue.
 */
import type { Orchestration, Phase } from '../types/orchestration.ts'
import { maskCredentials } from './runWorkflow.ts'
import { exitedRun } from './criterionEvidence.ts'
import { approverImpact } from './runReviewImpact.ts'

export interface KnowledgeLine { text: string; source: string }
export interface RunKnowledge {
  observed: KnowledgeLine[]
  interpreted: KnowledgeLine[]
  limits: KnowledgeLine[]
  /** Observations left out because their phase changed after them. */
  stale: number
}

/** Lines per section, characters per line, files per phase, characters in all. */
export const KNOWLEDGE = { lines: 8, line: 220, files: 8, all: 2400 }

const text = (s: string | undefined) => maskCredentials((s ?? '').replace(/\s+/g, ' ').trim(), KNOWLEDGE.line)

/** One phase's part, newest facts first. `finished`: summaries count only once a phase is done. */
function phaseKnowledge(o: Orchestration, p: Phase, n: number, out: RunKnowledge) {
  const at = `phase ${n + 1}`
  const revision = p.revision ?? 0
  for (const e of [...(p.evidence ?? [])].reverse()) {
    if (e.stale || e.revision !== revision) { out.stale++; continue }
    if (e.source === 'tool' && e.command && exitedRun(e)) {
      out.observed.push({ text: `${text(e.command)} exited ${e.exit}`, source: `${at}, ${e.id}` })
    } else if (e.source === 'manual') {
      out.observed.push({ text: `The person confirmed: ${text(e.summary)}`, source: `${at}, ${e.id}` })
    }
  }
  for (const c of p.criteria ?? []) {
    if (c.result === 'passed' || c.result === 'failed') out.observed.push({ text: `${text(c.description)}: ${c.result}`, source: `${at}, ${c.id}` })
    else if (c.required) out.limits.push({ text: `${text(c.description)}: ${c.result === 'pending' ? 'not checked yet' : 'unverified'}`, source: `${at}, ${c.id}` })
  }
  const files = p.changes?.files
  if (files?.length) {
    const shown = files.slice(0, KNOWLEDGE.files).map(f => text(f)).join(', ')
    out.observed.push({ text: `Changed ${files.length} file${files.length === 1 ? '' : 's'}: ${shown}${files.length > KNOWLEDGE.files ? ', …' : ''}`, source: `${at}, diff` })
  }
  if (p.incompleteDiff) out.limits.push({ text: 'The diff of this phase is incomplete: what changed is not fully known.', source: at })
  for (const t of p.tasks ?? []) if (t.status === 'failed') out.limits.push({ text: `Task failed: ${text(t.title)}`, source: `${at}, ${t.id}` })
  for (const r of p.rounds) for (const v of r.reviews) {
    if (v.verdict === 'incomplete') out.limits.push({ text: 'A review could not be completed and gave no approval.', source: `${at}, review` })
    for (const f of v.findings) {
      if (f.status === 'deferred') out.limits.push({ text: `Open ${f.severity} finding: ${text(f.title)}${f.where ? ` (${text(f.where)})` : ''}`, source: `${at}, ${f.id}` })
    }
  }
  if (p.status === 'done' && !p.skipped && p.summary?.trim()) out.interpreted.push({ text: text(p.summary), source: `${at}, lead summary` })
  if (p.skipped) out.limits.push({ text: 'Skipped: the person closed its issue.', source: at })
  if (!o.settings.recheckApprovers && p.rounds.length) {
    // Known files only: an approval the fixes changed under it, with nobody asked to look again.
    const changed = [...new Set(approverImpact(o, p, p.rounds.length).flatMap(x => x.files ?? []))]
    if (changed.length) {
      const shown = changed.slice(0, KNOWLEDGE.files).map(f => text(f)).join(', ')
      out.limits.push({ text: `Fixes changed approved files without a recheck: ${shown}${changed.length > KNOWLEDGE.files ? ', …' : ''}`, source: `${at}, review` })
    }
  }
  for (const d of o.decisions ?? []) {
    if (d.phase !== p.id || d.status !== 'answered' || !d.answer?.trim() || d.kind === 'plan' || d.kind === 'publication') continue
    // An adviser's answer is a teammate's opinion; anything else answered is the person's decision.
    if (d.adviser) out.interpreted.push({ text: `Advice on "${text(d.question)}": ${text(d.answer)}`, source: `${at}, ${d.id}` })
    else out.observed.push({ text: `The person decided on "${text(d.question)}": ${text(d.answer)}`, source: `${at}, ${d.id}` })
  }
}

/**
 * `scope` `run`: the finished phases before `at` and phase `at` itself (a fresh lead's orientation); `phase`: phase `at`
 * alone (a review). Newest phases first, so the bound drops the oldest.
 */
export function runKnowledge(o: Orchestration, at: number, scope: 'run' | 'phase' = 'run'): RunKnowledge {
  const out: RunKnowledge = { observed: [], interpreted: [], limits: [], stale: 0 }
  const from = scope === 'phase' ? at : 0
  for (let n = Math.min(at, o.phases.length - 1); n >= from; n--) {
    const p = o.phases[n]!
    if (n < at && p.status !== 'done') continue
    phaseKnowledge(o, p, n, out)
  }
  return out
}

/** The prompt text: '' when there is nothing to say. Each section and the whole stay within `KNOWLEDGE`. */
export function knowledgeLines(k: RunKnowledge): string {
  let room = KNOWLEDGE.all
  const section = (title: string, lines: KnowledgeLine[]) => {
    const shown: string[] = []
    for (const l of lines.slice(0, KNOWLEDGE.lines)) {
      const line = `- ${l.text} [${l.source}]`
      if (line.length > room) break
      shown.push(line)
      room -= line.length
    }
    if (!shown.length) return ''
    const more = lines.length - shown.length
    return `${title}\n${shown.join('\n')}${more > 0 ? `\n- and ${more} more` : ''}`
  }
  return [
    section('Observed by Mango in the record (source in brackets):', k.observed),
    section('What the finished phases built, as the lead summarized it (claims, not checked by Mango):', k.interpreted),
    section('Limits and open points:', k.limits),
    k.stale ? `${k.stale} earlier observation${k.stale === 1 ? ' is' : 's are'} stale: the phase changed after ${k.stale === 1 ? 'it' : 'them'}, so ${k.stale === 1 ? 'it is' : 'they are'} left out.` : '',
  ].filter(Boolean).join('\n\n')
}
