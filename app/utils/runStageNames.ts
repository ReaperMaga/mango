/**
 * A workflow stage as the interface names it. `applyPlan` titles a stage's phase with the stage's own id ("visual
 * review"): what the agents, the issues and the log go by, but not a name to show. Plain TypeScript, runnable in Node
 * (`tests/runStageNames.test.ts`).
 */

import type { Phase } from '../types/orchestration.ts'
import { STAGES, stageTitle } from './runWorkflow.ts'

/** Where a stage's name is in the messages ("setupUI.visualReview"). Three share their word with something else there. */
export const stageKey = (type: string) =>
  'setupUI.' + (['plan', 'fix', 'review'].includes(type) ? type + 'Stage' : type.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()))

/** The stage a phase is only named after; null once it has a title of its own (a revised plan, the person's edit). */
export function namedAfterStage(p: Pick<Phase, 'title' | 'stage'>): string | null {
  return p.stage && STAGES.includes(p.stage) && p.title.trim().toLowerCase() === stageTitle(p.stage) ? p.stage : null
}
