import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { restoreRun } from '~/slices/record'
import type { SliceTeam } from '@/remote/slices'

/** Whether a run lies in `where`: a project's path, or an environment's (it ends with `/`). */
const within = (path: string, where: string) => (where.endsWith('/') ? path.startsWith(where) : path === where)

interface SliceRuns {
  /** Runs of slices as they are shown, by run ID: the last copy read, with what the person just did on top. */
  runs: Record<string, SliceTeam>
  /** What was read of `where`. A run that is not in it is gone, and an older copy never replaces a newer one. */
  take: (where: string, list: readonly SliceTeam[]) => void
  put: (team: SliceTeam) => void
}

/** The runs in what was saved that this build can still read. */
export function savedRuns(saved: unknown): Record<string, SliceTeam> {
  const runs = (saved as { runs?: unknown } | null)?.runs
  if (!runs || typeof runs !== 'object') return {}
  return Object.fromEntries(Object.entries(runs).flatMap(([id, team]) => {
    const { run, held, rev } = (team ?? {}) as Partial<SliceTeam>
    const read = restoreRun(run)
    return read && read.id === id && typeof rev === 'number' ? [[id, { run: read, held: held === true, rev }]] : []
  }))
}

export const useSliceRuns = create<SliceRuns>()(persist(set => ({
  runs: {},
  take: (where, list) => set((s) => {
    const others = Object.entries(s.runs).filter(([, t]) => !within(t.run.projectPath, where))
    return { runs: { ...Object.fromEntries(others), ...Object.fromEntries(list.map(t => [t.run.id, (s.runs[t.run.id]?.rev ?? 0) > t.rev ? s.runs[t.run.id]! : t])) } }
  }),
  put: team => set(s => ({ runs: { ...s.runs, [team.run.id]: team } })),
}), {
  name: 'slice-runs.v1',
  storage: createJSONStorage(() => AsyncStorage),
  partialize: s => ({ runs: s.runs }),
  merge: (saved, now) => ({ ...now, runs: { ...savedRuns(saved), ...now.runs } }),
}))
