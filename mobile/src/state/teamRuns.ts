import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { TeamRun } from '@/remote/teams'

interface TeamRuns {
  /** The last copy read from an environment, by run ID. Lets a run open while offline or still loading. */
  runs: Record<string, TeamRun>
  save: (list: readonly TeamRun[]) => void
}

export const useTeamRuns = create<TeamRuns>()(persist(set => ({
  runs: {},
  save(list) {
    if (!list.length) return
    set(s => ({ runs: { ...s.runs, ...Object.fromEntries(list.map(t => [t.run.id, t])) } }))
  },
}), { name: 'team-runs.v1', storage: createJSONStorage(() => AsyncStorage) }))
