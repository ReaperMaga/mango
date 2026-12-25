import { useEffect } from 'react'
import type { Env } from '@/remote/types'
import { useEnvs } from '@/state/envs'

/** Which instances a server has is known once it answered: ask those that have not, while `wanted`. */
export function useServersRead(envs: readonly Env[], wanted = true) {
  useEffect(() => {
    if (!wanted) return
    const now = useEnvs.getState()
    for (const e of envs) if (!e.joined && !now.instances[e.id] && now.status[e.id]?.state !== 'checking') void now.refresh(e.id).catch(() => {})
  }, [envs, wanted])
}
