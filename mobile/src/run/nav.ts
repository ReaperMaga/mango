import { useMemo } from 'react'
import { useRouter, type Href } from 'expo-router'
import type { RunData } from './data'
import type { TeamState } from './useTeam'

/** What every part of a run's page takes. */
export interface RunPartProps {
  data: RunData
  /** The live state behind it: `act`, `busy`, `error`, `reload`. */
  team: TeamState
}

/** The screens around a run. */
export function useRunNav(path: string, id: string) {
  const router = useRouter()
  return useMemo(() => {
    const go = (pathname: string, params: Record<string, string>) => router.push({ pathname, params } as unknown as Href)
    return {
      /** A step's page, or a phase's (`phase:<id>`). */
      step: (step: string) => go('/team-step', { path, id, step }),
      people: () => go('/team-people', { path, id }),
      chat: (chat: string) => go('/chat/[id]', { id: chat }),
      run: (run: string) => go('/team', { path, id: run }),
      runs: () => go('/team', { path }),
      /** The project's runs, with the ones put away unfolded. */
      earlier: () => go('/team', { path, earlier: '1' }),
      setup: () => go('/team-setup', { path }),
    }
  }, [router, path, id])
}
