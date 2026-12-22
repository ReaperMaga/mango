import type { Evidence, Phase } from '../types/orchestration.ts'
import type { Message } from '../types/chat.ts'
import { exitedRun, outdatedEvidence } from './criterionEvidence.ts'
import { validRunId, recordId } from './runWorkflow.ts'

/**
 * Reusing an observed check (both drivers, `stores/orchestrator.ts` and `coordinator/coordinator.ts`).
 *
 * Mango never runs a check. An agent ran it in a turn, and the driver saw its tool row end with an explicit exit; the
 * workspace protocol then identified what it ran against (`verify`, `coordinator/verificationContext.ts`). Reuse means
 * only this: the next job is told that this exact command already passed on this exact content, by whom and when, so
 * it need not run it again; a reviewer is told it may still reproduce it. The command shown is one the agent ran, from
 * the fixed check grammar, never one taken from prose, workflow JSON or task text, and Mango never executes it.
 *
 * A candidate is a tool observation that exited 0, final, with an identity, of the phase's current revision and not
 * stale. It is offered only when the identity computed right before the job is the same; a changed or unknown input
 * (no identity) offers nothing. A duplicate counts as avoided only when measured: the job was told, did not run the
 * command, and the identity right after the job is still the same. That is recorded as evidence with `reusedFrom`.
 */

export interface ObservedCheck {
  criterion: string
  command: string
  exit: number
  summary: string
  durationMs?: number
  /** The tool call's id in the chat. */
  tool?: string
}

/** What a driver hands the engine: the evidence fields of a check, nothing else. */
export interface CheckResult {
  criterion: string
  command: string
  exit: number
  summary: string
  observation?: NonNullable<Evidence['observation']>
}

const MAX_OFFERED = 10

/** The latest eligible observation per command: the checks a job may be told about. */
export function reusableEvidence(p: Pick<Phase, 'evidence' | 'revision'> | undefined): Evidence[] {
  const byCommand = new Map<string, Evidence>()
  for (const e of p?.evidence ?? []) {
    if (e.source !== 'tool' || !e.command || outdatedEvidence(p!, e)) continue
    const v = e.observation
    // A later run of the command that failed, was cut short or has no identity replaces what came before.
    if (e.exit !== 0 || !exitedRun(e) || !v || v.state !== 'exited' || !v.fingerprint) byCommand.delete(e.command)
    else byCommand.set(e.command, e)
  }
  return [...byCommand.values()].slice(-MAX_OFFERED)
}

/** The commands whose identities a driver asks the workspace protocol for, at most ten. */
export function verifyCommands(...lists: Array<Array<{ command?: string }>>): string[] {
  return [...new Set(lists.flat().flatMap(c => (c.command ? [c.command] : [])))].slice(0, MAX_OFFERED)
}

/** The candidates still valid for the content as it is now (`identities` from the protocol). */
export function matchingEvidence(candidates: Evidence[], identities: Record<string, string> | undefined): Evidence[] {
  return candidates.filter(e => !!identities && identities[e.command!] === e.observation!.fingerprint)
}

/** The lines a job's prompt gets for checks that already passed on this exact content. Empty when there are none. */
export function reuseNote(matching: Evidence[], nameOf: (persona: string) => string, review: boolean): string {
  if (!matching.length) return ''
  const lines = matching.map(e => '- `' + e.command + '` exited 0 (run by ' + nameOf(e.actor) + ' at ' + new Date(e.at).toISOString() +
    (e.observation?.durationMs !== undefined ? ', took ' + Math.round(e.observation.durationMs / 1000) + ' s' : '') + ')')
  return ['Mango observed these checks pass on exactly the current content (same command, files, dependencies, configuration, folder and environment):',
    ...lines,
    review
      ? 'You may rely on them, or reproduce any of them independently if you doubt the result.'
      : 'You need not run them again unless you change files. Run any other check you need.'].join('\n')
}

/** The id an observation names: the tool call's when it is a valid id, else a new one. */
const attemptOf = (tool: string | undefined) => (validRunId(tool) ? tool : recordId('tool'))

/**
 * A turn's observed checks as evidence for the engine: each with its identity when the protocol proved one for the
 * content after the turn (`observedChecks` keeps only checks after the turn's last edit), else without one.
 */
export function observedResults(checks: ObservedCheck[], identities: Record<string, string> | undefined): CheckResult[] {
  return checks.map(c => {
    const fingerprint = identities?.[c.command]
    return {
      criterion: c.criterion, command: c.command, exit: c.exit, summary: c.summary,
      observation: { attempt: attemptOf(c.tool), state: 'exited' as const, ...(c.durationMs !== undefined ? { durationMs: c.durationMs } : {}),
        ...(fingerprint ? { fingerprint } : {}) },
    }
  })
}

/**
 * The measured duplicates avoided: offered checks the job did not run itself (no tool row with that command), whose
 * identity right after the job is still the original's. Each becomes evidence pointing at its source.
 */
export function reusedResults(offered: Evidence[], turn: Message[], identities: Record<string, string> | undefined): CheckResult[] {
  const ran = new Set(turn.flatMap(m => m.parts).flatMap(p => (p.type === 'tool' && p.tool === 'bash' ? [p.target.trim()] : [])))
  return offered.filter(e => !ran.has(e.command!) && identities?.[e.command!] === e.observation!.fingerprint).map(e => ({
    criterion: e.criterion ?? '', command: e.command!, exit: 0,
    summary: 'Reused: passed on identical content (evidence ' + (e.observation!.reusedFrom ?? e.id) + ')',
    observation: { attempt: recordId('reuse'), state: 'exited' as const, fingerprint: e.observation!.fingerprint!, reusedFrom: e.observation!.reusedFrom ?? e.id },
  }))
}

/** Measured duplicate checks avoided in a run. */
export function avoidedChecks(phases: Array<Pick<Phase, 'evidence'>>): number {
  return phases.reduce((n, p) => n + (p.evidence ?? []).filter(e => e.observation?.reusedFrom).length, 0)
}
