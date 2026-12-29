import type { AgentTransport, SpawnHandlers } from '~/agents/types'
import type { AgentId } from '~/types/chat'
import type { EnvRemote } from './types'

/**
 * Turns that run in their environment by themselves (`~/chatRunner/protocol.ts`), as the phone starts and follows them:
 * the desktop's `chat_runs.rs`, with the same scripts and the same runner (embedded by `metro.config.js`).
 */

/** The runner, the start of its hash, and the scripts of `src-tauri/resources/chat-run/`. */
export interface ChatRunCode {
  runner: string
  hash: string
  node: string
  prepare: string
  upload: string
  install: string
  launch: string
  claim: string
}

/** A run being followed: `leave` lets go of it, and it goes on. */
export interface FollowedRun { transport: AgentTransport; leave(): void }

export interface ChatRuns {
  /** `unavailable`: why this environment cannot run chats by itself. */
  start(projectPath: string, runId: string, agent: AgentId, h: SpawnHandlers): Promise<FollowedRun | { unavailable: string }>
  /** Take the run for `device` (`force`: whoever has it) and follow its output from byte `out`. */
  attach(at: EnvRemote, runId: string, device: string, out: number, force: boolean, h: SpawnHandlers): Promise<FollowedRun | 'held' | 'gone'>
  /** The device that has the run now; null when it is not there. */
  holder(at: EnvRemote, runId: string): Promise<string | null>
  /** End the run. Rejects when it did not get there. */
  stop(at: EnvRemote, runId: string): Promise<void>
}

/** Prints the device that has a run (`chat_runs.rs`, `HOLDER`). */
export const HOLDER = 'cat "$HOME/.cache/mango/runs/$1/by" 2>/dev/null; echo ok'

export const validDevice = (id: string) => /^[A-Za-z0-9-]{1,64}$/.test(id)

/** What a script said last: a login profile may print before it. */
export const lastLine = (out: string) => out.split('\n').map(l => l.trim()).filter(Boolean).at(-1) ?? ''
