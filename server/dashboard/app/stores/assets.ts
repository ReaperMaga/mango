import { defineStore } from 'pinia'
import type { Component } from 'vue'
import type { Running } from '@/assets-host/running'
import { useSession } from '@/stores/session'

/**
 * The Asset Browser of the dashboard, loaded with the first visit to its page. It stays while other pages are open, as uploads go
 * on, and ends with the sign-in. Only types are imported here: this is in the first load, the Asset Browser is not.
 */
export const useAssets = defineStore('assets', () => {
  const account = useSession()
  const running = shallowRef<Running | null>(null)
  const app = shallowRef<Component | null>(null)
  /** Raised with every end: what was being loaded is then for nobody. */
  let turn = 0

  async function open() {
    if (running.value) return
    const mine = turn
    const { start, AssetsApp } = await import('@/assets-host/running')
    if (running.value || mine !== turn || !account.me) return
    app.value = markRaw(AssetsApp)
    running.value = markRaw(start(() => {
      const { me, state, host } = account
      return me && { host, url: state?.publicUrl || location.origin, me: { id: me.id, handle: me.handle, name: me.name } }
    }, () => account.admin))
  }
  function stop() {
    turn++
    const was = running.value
    running.value = null
    was?.stop()
  }
  // Someone else's collections, uploads and pictures must not be there for the next one.
  watch(() => account.me?.id, stop, { flush: 'sync' })

  const uploads = computed(() => running.value?.session.store.uploads.state.value ?? null)
  const uploading = computed(() => !!uploads.value?.active)
  /** Uploads or a download that this page is making: leaving it would cut them off. */
  const busy = computed(() => uploading.value || !!running.value?.session.saving.value)
  const percent = computed(() => {
    const u = uploads.value
    return u?.active ? Math.min(99, Math.floor(100 * u.sent / Math.max(1, u.total))) : null
  })

  const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
  watch(busy, (on) => {
    if (on) window.addEventListener('beforeunload', warn)
    else window.removeEventListener('beforeunload', warn)
  })

  return { running, app, open, stop, uploading, busy, percent }
})
