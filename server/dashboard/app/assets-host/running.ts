import { CloudSource } from '@asset-browser/data/cloud'
import type { CloudAccount } from '@asset-browser/host'
import { createSession, type Session } from '@asset-browser/shell/session'
import { createAssetStore } from '@asset-browser/store/index'
import { watchers } from '@/api/http'
import { addressOf } from '@/utils/assetsAddress'
import { createDashboardHost } from './host'
import { useOwnWords } from './words'

export { default as AssetsApp } from '@asset-browser/App.vue'

export interface Running {
  readonly session: Session
  stop(): void
}

/** All there is behind the page: made with its first visit, and there until the person signs out, so uploads go on while another page is open. */
export function start(cloud: () => CloudAccount | null, admin: () => boolean): Running {
  // Not in the scope of the page: it outlives it.
  const scope = effectScope(true)
  return scope.run(() => {
    useOwnWords()
    const host = createDashboardHost(cloud, admin)
    const source = new CloudSource({
      base: '/api/assets',
      // The page's own cookie says who is asking.
      headers: () => ({}),
      credentials: 'same-origin',
      renew: async () => { watchers.signedOut(); return false },
    })
    const store = createAssetStore({ host, sources: shallowRef([source]) })
    const session = createSession({
      host,
      store,
      // It comes back by itself; what the button is on is read again by the store.
      retry: () => {},
      openTab: route => void window.open(addressOf({ ...route, own: undefined }), '_blank', 'noopener'),
    })
    return {
      session,
      stop() {
        session.saving.value?.cancel()
        store.dispose()
        source.dispose()
        host.dispose()
        scope.stop()
      },
    }
  })!
}
