import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { LIMITS } from '~/slices/contract'
import { newRun, refusedIn } from '~/slices/record'
import { branchFrom } from '~/slices/view'
import type { AgentId, Attachment } from '~/types/chat'
import type { Choice, SliceRun, SliceSettings } from '~/types/slices'
import { reviewerFor } from '~/utils/sliceRules'

/**
 * A goal being set up on this phone, one per project, kept here until it starts. What nobody chose stays null and follows the
 * project's last run, or the phone's own settings.
 */
export interface SliceDraft {
  goal: string
  attachments: Attachment[]
  builder: Choice | null
  reviewer: Choice | null
  atOnce: number | null
  askFirst: boolean | null
  /** A new branch by this name; '' takes one from the goal. Null: the branch that is checked out. */
  branch: string | null
}
export const EMPTY_DRAFT: SliceDraft = { goal: '', attachments: [], builder: null, reviewer: null, atOnce: null, askFirst: null, branch: null }

export interface DraftDefaults {
  /** What new chats start with here. */
  builder: Choice
  /** The agents that can be used there now. */
  agents: readonly AgentId[]
  models: (agent: AgentId) => readonly { id: string }[]
  /** The project's newest run of slices. */
  last?: SliceRun
}

/** What the run starts with. */
export function settingsOf(draft: SliceDraft, { builder: usual, agents, models, last }: DraftDefaults): SliceSettings {
  const before = last?.settings
  const builder = draft.builder ?? before?.builder ?? usual
  // The last run's reviewer was chosen beside its builder: another builder gets another model beside it.
  const kept = before && !draft.builder ? before.reviewer : null
  return {
    builder,
    reviewer: draft.reviewer ?? kept ?? reviewerFor(builder, agents, models),
    planner: before?.planner ?? null,
    atOnce: draft.atOnce ?? before?.atOnce ?? 3,
    askFirst: draft.askFirst ?? before?.askFirst ?? true,
    newBranch: draft.branch === null ? null : draft.branch.trim() || branchFrom(draft.goal),
    mode: 'auto',
  }
}

/** The record that is handed over. */
export const runFrom = (id: string, path: string, draft: SliceDraft, settings: SliceSettings, last: SliceRun | undefined, now: number): SliceRun => newRun({
  id, projectPath: path, goal: draft.goal.trim(), attachments: draft.attachments, settings,
  setup: last?.setup, project: last?.project.filter(p => p.state !== 'broken').map(p => p.command), refused: refusedIn(last),
}, now)

/** A draft from whatever was saved. */
export function readDraft(saved: unknown): SliceDraft {
  const v = (saved && typeof saved === 'object' ? saved : {}) as Partial<SliceDraft>
  const choice = (c: unknown): Choice | null => {
    const { agent, model, effort } = (c ?? {}) as Partial<Choice>
    return typeof agent === 'string' && typeof model === 'string' ? { agent, model, effort: typeof effort === 'string' ? effort : null } : null
  }
  return {
    goal: typeof v.goal === 'string' ? v.goal.slice(0, LIMITS.words) : '',
    attachments: Array.isArray(v.attachments) ? v.attachments : [],
    builder: choice(v.builder), reviewer: choice(v.reviewer),
    atOnce: typeof v.atOnce === 'number' ? v.atOnce : null,
    askFirst: typeof v.askFirst === 'boolean' ? v.askFirst : null,
    branch: typeof v.branch === 'string' ? v.branch : null,
  }
}

interface SliceDrafts {
  /** What was saved has been read (or could not be). */
  ready: boolean
  drafts: Record<string, SliceDraft>
  edit: (path: string, change: Partial<SliceDraft>) => void
  drop: (path: string) => void
}

export const useSliceDrafts = create<SliceDrafts>()(persist(set => ({
  ready: false,
  drafts: {},
  edit: (path, change) => set(s => ({ drafts: { ...s.drafts, [path]: { ...EMPTY_DRAFT, ...s.drafts[path], ...change } } })),
  drop: path => set(({ drafts: { [path]: _, ...drafts } }) => ({ drafts })),
}), {
  name: 'slice-drafts.v1',
  storage: createJSONStorage(() => AsyncStorage),
  partialize: s => ({ drafts: s.drafts }),
  merge: (saved, now) => {
    const drafts = (saved as { drafts?: Record<string, unknown> } | null)?.drafts ?? {}
    return { ...now, drafts: { ...Object.fromEntries(Object.entries(drafts).map(([path, d]) => [path, readDraft(d)])), ...now.drafts } }
  },
  onRehydrateStorage: () => () => { useSliceDrafts.setState({ ready: true }) },
}))
