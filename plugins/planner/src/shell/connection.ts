/** How it is with the planner server, in words, and what to do about it: the same in the sidebar, over a page and in the settings. */

import { computed, ref } from 'vue'
import type { Planner } from '../context.ts'
import type { ConnectionState } from '../data/connection.ts'
import { shell } from './strings.ts'

export type Tone = 'good' | 'warn' | 'bad' | 'busy' | 'idle'
export interface StateWords { readonly tone: Tone; readonly icon: string; readonly text: string }

const s = shell.connection

/** In a word or two. `unsent`: changes that wait on this computer; `saving`: some are on their way for a while. */
export function stateWords(state: ConnectionState, unsent = 0, saving = false): StateWords {
  switch (state) {
    case 'online':
      if (unsent) return { tone: 'busy', icon: 'cloud-upload', text: s.sending(unsent) }
      return saving ? { tone: 'busy', icon: 'cloud-upload', text: shell.saving } : { tone: 'good', icon: 'cloud', text: s.saved }
    case 'readonly': return { tone: 'idle', icon: 'cloud', text: shell.readonly }
    case 'offline': return { tone: 'warn', icon: 'cloud-off', text: unsent ? s.waiting(unsent) : shell.offline }
    case 'signedOut': return { tone: 'bad', icon: 'cloud-alert', text: s.signedOut }
    case 'outdated': return { tone: 'bad', icon: 'cloud-alert', text: s.outdated }
    default: return { tone: 'busy', icon: 'cloud', text: s.connecting }
  }
}

export interface Trouble { readonly icon: string; readonly title: string; readonly body: string; readonly action: string | null }

/** What is wrong and what becomes of the changes, as a sentence or two; null while there is nothing to say. */
export function troubleOf(planner: Planner): Trouble | null {
  const { server, store } = planner
  const state = server?.state.value
  if (!server || !state) return null
  const host = hostOf(server.url.value)
  const kept = store.unsent.value
  switch (state) {
    case 'offline': return { icon: 'cloud-off', title: shell.offline, body: kept ? s.keptWaiting(kept, host) : s.keptBody(host), action: s.tryNow }
    case 'signedOut': return {
      icon: 'cloud-alert', title: s.signedOutOf(host), body: kept ? s.signedOutWaiting(kept) : s.signedOutBody,
      action: server.viaMango.value ? s.connectAgain : s.enterToken,
    }
    case 'outdated': return { icon: 'cloud-alert', title: s.outdated, body: server.status.value?.message ?? '', action: null }
    default: return null
  }
}

export function hostOf(url: string | null): string {
  try {
    return url ? new URL(url).host : ''
  } catch {
    return url ?? ''
  }
}

/** The one button: tries the connection now, gets a new token, or shows where to paste one. */
export function useReconnect(planner: Planner) {
  const busy = ref(false)
  async function run() {
    const { server, mango } = planner
    if (!server || busy.value) return
    if (server.state.value === 'signedOut' && !server.viaMango.value) return mango.ui.openSettings('server')
    busy.value = true
    try {
      const problem = await server.retry()
      if (problem) {
        mango.ui.toast({ title: s.cannotConnect, body: problem, kind: 'error', action: { label: s.openSettings, run: () => mango.ui.openSettings('server') } })
        return
      }
      // It answers by its state, a moment later.
      const until = Date.now() + 4000
      while (Date.now() < until && !['online', 'readonly'].includes(server.state.value)) await new Promise(r => setTimeout(r, 100))
      if (server.state.value === 'offline') mango.ui.toast({ title: s.stillAway(hostOf(server.url.value)), body: s.keepsTrying, kind: 'info', timeout: 4000 })
    } finally {
      busy.value = false
    }
  }
  return { busy, run }
}

/** The Mango Cloud this computer is signed in to, when the planner could use its shared boards and uses none yet. */
export function useOffer(planner: Planner) {
  const { server, mango } = planner
  const busy = ref(false)
  const cloud = computed(() => (server && server.state.value === 'none' && !server.url.value ? mango.server?.current() ?? null : null))
  async function connect() {
    if (!server || busy.value) return
    busy.value = true
    try {
      const problem = await server.connectMango()
      if (problem) mango.ui.toast({ title: s.cannotConnect, body: problem, kind: 'error' })
    } finally {
      busy.value = false
    }
  }
  return { cloud, busy, connect }
}
