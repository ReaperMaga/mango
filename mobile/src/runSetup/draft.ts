import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { Orchestration } from '~/types/orchestration'
import { normalizeOrchestration } from '~/utils/orchestration'

/**
 * Drafts of the earlier kind somebody left on this phone, one per project. Nothing makes one any more: the setup of a new
 * run takes over what was written in it (`slices/setup/SliceSetup.tsx`) and drops it.
 */
export interface RunDraft { run: Orchestration }

/** A draft from whatever was saved; null for anything this build cannot read. */
export function readDraft(path: string, saved: unknown): RunDraft | null {
  const v = saved as RunDraft | null
  const run = v && typeof v === 'object' ? normalizeOrchestration(v.run) : null
  return run && run.projectPath === path && run.status === 'draft' ? { run } : null
}

interface RunDrafts {
  /** What was saved has been read (or could not be): only then is a missing draft none. */
  ready: boolean
  drafts: Record<string, RunDraft>
  drop: (path: string) => void
}

export const useRunDrafts = create<RunDrafts>()(persist(set => ({
  ready: false,
  drafts: {},
  drop(path) {
    set((s) => {
      const { [path]: _, ...drafts } = s.drafts
      return { drafts }
    })
  },
}), {
  name: 'run-drafts.v1',
  storage: createJSONStorage(() => AsyncStorage),
  partialize: s => ({ drafts: s.drafts }),
  merge: (saved, now) => {
    const drafts: Record<string, RunDraft> = {}
    const all = (saved as { drafts?: unknown } | undefined)?.drafts
    for (const [path, value] of Object.entries(all && typeof all === 'object' ? all : {})) {
      const draft = readDraft(path, value)
      if (draft) drafts[path] = draft
    }
    return { ...now, drafts: { ...drafts, ...now.drafts } }
  },
  // Also when what was saved is unreadable: the setup then starts from nothing.
  onRehydrateStorage: () => () => useRunDrafts.setState({ ready: true }),
}))
