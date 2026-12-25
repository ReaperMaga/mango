import type { Orchestration } from '../types/orchestration.ts'

/** A draft nobody wrote in: opening the Orchestrator makes one, and dropping it loses nothing. */
export const blankDraft = (o: Orchestration): boolean =>
  o.status === 'draft' && !o.goal.trim() && !o.title.trim() && !o.goalAttachments?.length && !o.source && !o.chatContext && !Object.keys(o.chats).length

/**
 * The one run a project shows, of those not archived (`runs`, newest first): one that is working, else the newest. A
 * blank draft shows only when there is nothing else: another computer can make one before it has read the project's
 * runs, and once shared it would hide the real run on all of them.
 */
export const currentRun = (runs: Orchestration[]): Orchestration | null =>
  runs.find(o => o.status === 'running') ?? runs.find(o => !blankDraft(o)) ?? runs[0] ?? null
