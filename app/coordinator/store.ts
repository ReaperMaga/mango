/**
 * What the coordinator reads and writes (`coordinator.ts`): the run, the team's chats, and its own `.alive` and
 * `.control`. On disk in the environment (`shared.ts`, `diskStore`), and against the mock's environment in the browser
 * preview (`preview.ts`). Revisions and answers as the SSH scripts in `src-tauri/src/chats_remote.rs` have them.
 */

import type { Attachment } from '../types/chat.ts'

export type Kind = 'chats' | 'runs'
export type PutResult = 'ok' | 'stale' | 'gone'

export interface CoordinatorStore {
  saveScreenshot?(dir: string, path: string): Promise<Attachment>
  read(kind: Kind, id: string): { text: string; rev: number } | null
  rev(kind: Kind, id: string): number | null
  /** `PUT`: saves `data` as revision `rev`, unless the copy there is newer than `base` (`stale`) or was deleted (`gone`). */
  put(kind: Kind, id: string, base: number, rev: number, data: string): PutResult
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
