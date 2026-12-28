/** How the components reach what they run in. Whoever mounts them provides it once. */

import { inject, type InjectionKey } from 'vue'
import type { AssetHost } from '../host.ts'

export const ASSET_HOST: InjectionKey<AssetHost> = Symbol('asset host')

export function useHost(): AssetHost {
  const host = inject(ASSET_HOST)
  if (!host) throw new Error('No host was provided.')
  return host
}
