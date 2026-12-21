/**
 * What the coordinator reads and writes (`coordinator.ts`): the run, the team's chats, and its own `.alive` and
 * `.control`. On disk in the environment (`shared.ts`, `diskStore`), and against the mock's environment in the browser
 * preview (`preview.ts`). Revisions and answers as the SSH scripts in `src-tauri/src/chats_remote.rs` have them.
 */

import type { Attachment } from '../types/chat.ts'

export type Kind = 'chats' | 'runs'
/** `busy`: the run's lock was held past the wait (another save); nothing was written, try again with the next save. */
export type PutResult = 'ok' | 'stale' | 'gone' | 'busy'

export interface CoordinatorStore {
  saveScreenshot?(dir: string, path: string): Promise<Attachment>
  read(kind: Kind, id: string): { text: string; rev: number } | null
  rev(kind: Kind, id: string): number | null
  /**
   * `PUT`: saves `data` as revision `rev`, unless the copy there is newer than `base` (`stale`) or was deleted (`gone`).
   * A run's save keeps the copy it replaces as a checkpoint as `RUN_PUT` does, and always when `checkpoint` is set.
   */
  put(kind: Kind, id: string, base: number, rev: number, data: string, checkpoint?: boolean): PutResult
  /**
   * Makes this process the run's only coordinator (`<runId>.owner`, its pid): false while another live process holds
   * it. `release` gives it up (only if it is still this process's).
   */
  claim?(): boolean
  /** Read the existing owner without trying to acquire it again. */
  owns?(): boolean
  release?(): void
  /** The newest event of the copy the coordinator last saved (`historyTip`), kept beside the run (`<id>.tip`). */
  readTip?(): string | null
  writeTip?(tip: string | null): void
  /** The run's checkpoints, newest first, as saved (the envelope's text). */
  checkpoints?(): string[]
  /** `<runId>.alive`: touched while it runs, removed at the end. */
  alive(on: boolean): void
  /** The word in `<runId>.control`, removed once read; null when there is none. */
  takeControl(): string | null
  /**
   * The person's messages in `<runId>.inbox/` (`coordinator_message`), oldest first, each removed once read. Raw: the
   * coordinator checks them (`inboxMessage`).
   */
  takeMessages?(): unknown[]
}

/** Revisions that only rise: now, but always past the base and the last one handed out. */
export function revisions(now: () => number = Date.now) {
  let last = 0
  return (base: number) => (last = Math.max(now(), base + 1, last + 1))
}
