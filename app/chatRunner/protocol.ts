/**
 * What Mango and a chat's runner say to each other. The runner (`runner.ts`, `main.ts`) is a small Node program that
 * runs one turn of a remote project's chat inside its environment: it drives the agent's CLI there with the same
 * adapters as the desktop, and writes every event to its standard output, a file of the detached run script
 * (`RUN_SCRIPT`). So the turn needs nobody connected: Mango on any device attaches to that file, applies the events
 * from where it stopped (`Thread.run`), and goes away again whenever it likes. `agents/relay.ts` is Mango's side.
 *
 * One JSON object per line, both ways. To the runner: the handoff (a provider's key, `coordinator/providers.ts`),
 * then `RunnerBegin`, then `RunnerAction`s. From it: `RunnerLine`s. Types only: imported by the desktop, the phone and
 * the runner.
 */
import type { AgentEvent, AgentRunOptions, SteerInput } from '~/agents/types'
import type { CliAgentId, QuestionAnswers } from '~/types/chat'
import type { RuleSets } from '~/utils/approvalRules'

/** The parts of a turn's options that are data: everything but the callbacks and what only a local run has. */
export type RunnerOptions = Omit<AgentRunOptions, 'spawn' | 'emit' | 'onSteerReady' | 'keeper' | 'readTranscript'>

export interface RunnerBegin {
  v: 1
  /** Acknowledged like an action, and sent again when it may not have arrived. */
  n: string
  /** The device that starts it, and so the first to hold it. */
  device: string
  agent: CliAgentId
  /** The provider whose entry in the handoff the CLI runs with. */
  provider?: string
  options: RunnerOptions
  /** The person's approval rules, so what they allow goes on while nobody is connected. */
  rules: RuleSets
}

/** `n` names each action: the runner acknowledges it, does it once, and gets it again when that is in doubt. */
export type RunnerAction = { n: string } & (
  | { do: 'approval'; id: string; allow: boolean }
  | { do: 'answer'; id: string; answers: QuestionAnswers | null }
  | { do: 'steer'; input: SteerInput }
  | { do: 'interrupt' }
  | { do: 'wrapUp' }
  | { do: 'stopTask'; id: string }
  | { do: 'taskOutput'; id: string }
  | { do: 'rules'; rules: RuleSets }
  /** A device attached to a run it had not followed live: what is still open is said again. */
  | { do: 'hello' }
  /** The turn's end is saved: the run's files may go. */
  | { do: 'bye' }
)

/** Sent every `HOLD_EVERY_MS` by the device that has the run, without `n`. */
export interface RunnerHold { do: 'hold'; device: string }

/** `i` counts the lines from 1. */
export type RunnerLine = { i: number } & (
  /** `at`: when the turn ended (Unix ms), with its `turn-end`: it may be read much later. */
  | { e: AgentEvent; at?: number }
  /** The person answered an approval or a question, on whichever device: what waits elsewhere for it is settled. */
  | { settled: string; allow: boolean }
  | { ack: string }
  /** The turn takes steering messages now. */
  | { ready: true }
  | { steered: string; ok: boolean }
  | { output: string; text: string | null }
  /** The device that has the run from now on (any other lets go of it). */
  | { by: string }
)

export const HOLD_EVERY_MS = 20_000
