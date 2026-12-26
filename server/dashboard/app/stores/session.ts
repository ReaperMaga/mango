import { defineStore } from 'pinia'
import { api, ApiError, watchers } from '@/api/http'
import { closeEvents } from '@/api/events'
import type { Account, ServerInfo, ServerState } from '@/api/types'

/** Who is signed in, what the server says about itself, and whether it is there at all. */
export const useSession = defineStore('session', () => {
  const state = ref<ServerState | null>(null)
  const info = ref<ServerInfo | null>(null)
  /** The server does not answer. `back` counts how often it came back, for pages that read again. */
  const down = ref(false)
  const back = ref(0)
  /** The first page's own code did not arrive: there is nothing to show until it does (`plugins/3.chunks.ts`). */
  const stuck = ref(false)
  /** They were signed in and the server no longer knows them. */
  const ended = ref(false)

  const me = computed(() => state.value?.me ?? null)
  const admin = computed(() => me.value?.role === 'owner' || me.value?.role === 'admin')
  /** "mango.example.com" */
  const host = computed(() => {
    try { return new URL(state.value?.publicUrl || location.origin).host } catch { return location.host }
  })

  async function load() {
    state.value = await api<ServerState>('GET', '/api/state', undefined, { quiet: true, timeout: 10_000 })
    down.value = false
  }
  async function loadInfo() {
    info.value = await api<ServerInfo>('GET', '/api/server')
    return info.value
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  let tries = 0
  async function check() {
    clearTimeout(timer)
    try {
      await load()
      tries = 0
      back.value++
    } catch (e) {
      if (e instanceof ApiError && e.status !== 0) { down.value = false; return }
      down.value = true
      timer = setTimeout(check, Math.min(2000 + tries++ * 1000, 10_000))
    }
  }
  watchers.unreachable = () => {
    if (down.value) return
    tries = 0
    down.value = true
    timer = setTimeout(check, 1000)
  }
  watchers.signedOut = () => {
    if (!state.value?.me) return
    ended.value = true
    left()
  }

  /** Not there on the first try: `app.vue` shows that, and starts the page once `check` got an answer. */
  const boot = () => { watchers.unreachable() }

  function left() {
    closeEvents()
    info.value = null
    if (state.value) state.value = { ...state.value, me: null }
  }
  function entered(person: Account) {
    ended.value = false
    if (state.value) state.value = { ...state.value, me: person, needsSetup: false }
    if (down.value) down.value = false
  }
  const setMe = (person: Account) => { if (state.value) state.value = { ...state.value, me: person } }

  async function signOut() {
    await api('POST', '/api/logout')
    left()
  }

  return { state, info, down, back, stuck, ended, me, admin, host, boot, load, loadInfo, check, entered, setMe, signOut }
})
