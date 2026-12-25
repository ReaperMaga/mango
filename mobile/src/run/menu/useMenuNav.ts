import { useMemo } from 'react'
import { useRouter, type Href } from 'expo-router'

/** The pages behind a run's menu. A run's settings and a member's are shown by the team's route (`app/team-people.tsx`). */
export function useMenuNav(path: string, id: string) {
  const router = useRouter()
  return useMemo(() => {
    const go = (pathname: string, params: Record<string, string>) => router.push({ pathname, params } as unknown as Href)
    return {
      settings: () => go('/team-people', { path, id, show: 'settings' }),
      /** What a member runs on, and how strict a reviewer is. */
      member: (member: string) => go('/team-people', { path, id, member }),
      /** The project's runs, with the archived ones unfolded. */
      earlier: () => go('/team', { path, earlier: '1' }),
      /** The run these pages came from, not another one over it. */
      run: () => router.dismissTo({ pathname: '/team', params: { path, id } } as unknown as Href),
    }
  }, [router, path, id])
}
