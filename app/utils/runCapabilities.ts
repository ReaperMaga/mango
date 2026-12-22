/**
 * Which turns are read-only because the driver enforces it, not because a prompt asks for it. Both drivers run a
 * `readOnly` turn as Codex in plan mode (its sandbox refuses writes) and refuse one on any other agent
 * (`stores/orchestrator.ts` `runTurn`, `coordinator.ts` `runTurn`). Anything else, including a task that declares no
 * `writes`, may write the checkout. Plain Node: types only from `~/…`.
 */
import type { Orchestration, Persona } from '../types/orchestration.ts'

/** The agents whose read-only turns the drivers enforce. */
export const READ_ONLY_AGENTS: readonly Persona['agent'][] = ['codex']

/** Whether a `readOnly` turn of this persona is enforced by its driver. Unknown personas are not. */
export function enforcesReadOnly(p: Pick<Persona, 'agent'> | undefined): boolean {
  return !!p && READ_ONLY_AGENTS.includes(p.agent)
}

/** A read-only workflow every persona of which runs enforced: its tasks can never write, so they reserve no files. */
export function readOnlyRun(o: Orchestration): boolean {
  return !!o.workflow?.readOnly && o.personas.length > 0 && o.personas.every(enforcesReadOnly)
}
