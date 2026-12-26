import { randomUUID } from 'expo-crypto'
import { create } from 'zustand'
import type { ServerPerson } from '~/types/mangoServer'
import { backend } from '@/remote'
import { createServerClient, readPerson, serverAddress, SignedOut, type Polled, type Seen, type ServerClient } from '@/remote/mangoServer'
import { mockServer, seedServer } from '@/remote/mockServer'
import { endpointFrom } from '@/remote/serverEnvs'
import type { Env } from '@/remote/types'
import { ssh } from '@/ssh'
import { useEnvs } from './envs'
import { secrets } from './secrets'

/**
 * This phone as a client of a Mango Server (Settings > Mango Server): signing it in, what the server has for it, and the
 * environments taken from there. The token and what a waiting sign-in needs are in the Keychain (`secrets`), never in
 * this state; the phone's one key for the server is `ssh`'s. Whoever draws this sees neither.
 */

const ACCOUNT = 'account'
const WAITING = 'waiting'

export interface ServerAccount {
  url: string
  me: ServerPerson
  /** This phone's key for the machines the server lets it in to. A new one with every sign-in. */
  keyId: string
  /** The server ended this phone's sign-in: revoked there, or its person is gone. */
  signedOut: boolean
}

export interface WaitingSignIn {
  url: string
  userCode: string
  /** unix ms, by this phone's clock */
  expiresAt: number
}

interface ServerState {
  loaded: boolean
  account: ServerAccount | null
  waiting: WaitingSignIn | null
  /** How the last sign-in ended without one, until the next is started. */
  ended: 'denied' | 'expired' | null
  /** What the server said last; null before that. */
  seen: Seen | null
  looking: boolean
  /** Why the server could not be asked, or the sign-in not be read or kept. In English, for `messageOf`. */
  problem: string | null
  /** The entry this phone is being let in to. */
  taking: string | null
  /** After disconnecting: the machines the server could not take this phone's key off yet. */
  left: string[]

  load(): Promise<void>
  /** Asks the server at `typed` to let this phone in; `waiting` then has the code to compare. */
  connect(typed: string): Promise<void>
  cancel(): Promise<void>
  /** The app went to the background: iOS stops it soon, and an answer that arrives then would be lost. */
  pause(): void
  resume(): void
  look(): Promise<void>
  /** Has this phone let in to an environment of the list, and saves it. */
  take(envId: string): Promise<Env>
  /** Ends this phone's sign-in there and forgets token and key. `anyway`: also when the server can't be told. */
  disconnect(anyway?: boolean): Promise<void>
  dismissLeft(): void
}

interface SavedAccount { url: string; token: string | null; deviceId: string; keyId: string; me: ServerPerson }
interface SavedWaiting extends WaitingSignIn { deviceCode: string; interval: number; keyId: string }

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

function parse(json: string | null): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(json ?? 'null')
    return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
  } catch { return null }
}
const strings = (v: Record<string, unknown>, ...names: string[]) => names.every(n => typeof v[n] === 'string' && v[n])

function readAccount(json: string | null): SavedAccount | null {
  const v = parse(json)
  const me = readPerson(v?.me)
  if (!v || !me || !strings(v, 'url', 'deviceId', 'keyId')) return null
  return { url: v.url as string, token: typeof v.token === 'string' ? v.token : null, deviceId: v.deviceId as string, keyId: v.keyId as string, me }
}

function readWaiting(json: string | null): SavedWaiting | null {
  const v = parse(json)
  if (!v || !strings(v, 'url', 'userCode', 'deviceCode', 'keyId') || typeof v.expiresAt !== 'number' || typeof v.interval !== 'number') return null
  return v as unknown as SavedWaiting
}

export interface ServerDeps {
  client: ServerClient
  /** Plain http to this device itself: development only. */
  loopback: boolean
  /** What this phone is called in the server's list of devices. */
  deviceName: () => string
}

export function createServerStore({ client, loopback, deviceName }: ServerDeps) {
  return create<ServerState>()((set, get) => {
    let account: SavedAccount | null = null
    let waiting: SavedWaiting | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let polling = false
    let paused = false
    /** One connect at a time, and one that was cancelled saves nothing. */
    let attempt = 0

    const shown = (a: SavedAccount | null): ServerAccount | null => a && { url: a.url, me: a.me, keyId: a.keyId, signedOut: a.token === null }
    const dropKey = (keyId: string) => ssh.deleteKey(keyId).catch(() => {})
    const signedIn = () => {
      if (!account?.token) throw new SignedOut()
      return { url: account.url, token: account.token }
    }

    async function keep(next: SavedAccount) {
      account = next
      set({ account: shown(next) })
      await secrets.set(ACCOUNT, JSON.stringify(next))
    }

    /** The server does not know this phone's token any more. What was taken from there stays, and says so. */
    async function ended(token: string) {
      if (account?.token !== token) return
      set({ seen: null, problem: null })
      await keep({ ...account, token: null }).catch(() => { /* asked again after a restart */ })
    }

    async function stopWaiting(why: 'denied' | 'expired' | null) {
      const was = waiting
      waiting = null
      if (timer) clearTimeout(timer)
      timer = null
      set({ waiting: null, ended: why, problem: null })
      await secrets.remove(WAITING).catch(() => {})
      if (was) await dropKey(was.keyId)
    }

    function schedule(seconds: number) {
      if (timer) clearTimeout(timer)
      timer = null
      if (waiting && !paused) timer = setTimeout(() => { void poll() }, seconds * 1000)
    }

    async function poll() {
      const now = waiting
      if (!now || polling || paused) return
      polling = true
      let answer: Polled | null = null
      try {
        answer = await client.poll(now.url, now.deviceCode)
      } catch (e) {
        // Out of reach for a moment, or asked too often: the code stays good until it runs out.
        if (waiting === now) set({ problem: messageOf(e) })
      } finally {
        polling = false
      }
      if (waiting !== now) {
        // Cancelled while the server said yes: this sign-in must not stay behind there.
        if (answer?.status === 'ok') await client.leave({ url: now.url, token: answer.token }, answer.deviceId).catch(() => {})
        return
      }
      if (answer?.status === 'ok') return finish(now, answer)
      if (answer?.status === 'denied') return stopWaiting('denied')
      if (answer?.status === 'expired' || Date.now() > now.expiresAt) return stopWaiting('expired')
      if (answer) set({ problem: null })
      schedule(answer ? now.interval : now.interval * 2)
    }

    async function finish(from: SavedWaiting, { token, deviceId, me }: Extract<Polled, { status: 'ok' }>) {
      const before = account
      const next: SavedAccount = { url: from.url, token, deviceId, keyId: from.keyId, me }
      try {
        await secrets.set(ACCOUNT, JSON.stringify(next))
      } catch (e) {
        // Nothing to come back to after a restart: better not signed in at all.
        await client.leave({ url: from.url, token }, deviceId).catch(() => {})
        await stopWaiting(null)
        set({ problem: `Could not keep the sign-in on this phone: ${messageOf(e)}` })
        return
      }
      account = next
      waiting = null
      set({ account: shown(next), waiting: null, ended: null, problem: null, seen: null, left: [] })
      await secrets.remove(WAITING).catch(() => {})
      if (before && before.keyId !== next.keyId) await letGo(before.keyId)
      await get().look()
    }

    /** A key that opens nothing any more goes, and with it the connections made with it. */
    async function letGo(keyId: string) {
      await Promise.all(useEnvs.getState().envs.filter(e => e.endpoint.keyId === keyId).map(e => backend.reset(e).catch(() => {})))
      await ssh.deleteKey(keyId)
    }

    let loading: Promise<void> | null = null
    let looking: Promise<void> | null = null

    return {
      loaded: false,
      account: null,
      waiting: null,
      ended: null,
      seen: null,
      looking: false,
      problem: null,
      taking: null,
      left: [],

      load() {
        loading ??= (async () => {
          try {
            account = readAccount(await secrets.get(ACCOUNT))
            waiting = readWaiting(await secrets.get(WAITING))
          } catch (e) {
            // Read again when it is next asked for.
            loading = null
            set({ loaded: true, problem: `Could not read the sign-in kept on this phone: ${messageOf(e)}` })
            return
          }
          const w = waiting
          set({ loaded: true, problem: null, account: shown(account), waiting: w && { url: w.url, userCode: w.userCode, expiresAt: w.expiresAt } })
          if (w) void poll()
        })()
        return loading
      },

      async connect(typed) {
        await get().load()
        if (account?.token) throw new Error('This phone is connected to a Mango Server already. Disconnect it first.')
        const url = serverAddress(typed, loopback)
        const mine = ++attempt
        if (waiting) await stopWaiting(null)
        set({ ended: null, problem: null, left: [] })
        await client.check(url)
        const keyId = `server-${randomUUID().slice(0, 8)}`
        const publicKey = await ssh.generateKey(keyId, 'mango-phone')
        try {
          const started = await client.start(url, deviceName(), publicKey)
          const next: SavedWaiting = {
            url, userCode: started.userCode, deviceCode: started.deviceCode, interval: started.interval, keyId, expiresAt: Date.now() + started.expiresIn * 1000,
          }
          if (mine !== attempt) { await dropKey(keyId); return }
          // The system may end the app while the browser is open: the sign-in goes on from here then.
          await secrets.set(WAITING, JSON.stringify(next))
          waiting = next
        } catch (e) {
          await dropKey(keyId)
          throw e
        }
        set({ waiting: { url, userCode: waiting.userCode, expiresAt: waiting.expiresAt } })
        schedule(waiting.interval)
      },

      async cancel() {
        attempt++
        await stopWaiting(null)
      },

      pause() {
        paused = true
        if (timer) clearTimeout(timer)
        timer = null
      },

      resume() {
        paused = false
        if (waiting) void poll()
      },

      look() {
        looking ??= (async () => {
          await get().load()
          const token = account?.token
          if (!token) return
          set({ looking: true })
          try {
            const seen = await client.look(signedIn())
            if (account?.token !== token) return
            const { me } = account
            if (me.name !== seen.me.name || me.role !== seen.me.role || me.handle !== seen.me.handle) await keep({ ...account, me: seen.me }).catch(() => {})
            set({ seen, problem: null })
          } catch (e) {
            if (account?.token !== token) return
            if (e instanceof SignedOut) await ended(token)
            else set({ problem: messageOf(e) })
          }
        })().finally(() => { looking = null; set({ looking: false }) })
        return looking
      },

      async take(envId) {
        const at = signedIn()
        const { keyId } = account!
        const data = get().seen?.envs?.find(e => e.id === envId)?.data
        if (!data) throw new Error('That environment is no longer on Mango Server. Pull down to refresh the list.')
        if (get().taking) throw new Error('Mango is still adding another environment.')
        set({ taking: envId })
        try {
          const access = await client.access(at, envId)
          const reached = endpointFrom(data, access, keyId)
          if (account?.token !== at.token) throw new SignedOut()
          return await useEnvs.getState().takeFromServer({ ...reached, name: data.name, fromServer: { url: at.url, envId, data } })
        } catch (e) {
          if (e instanceof SignedOut) await ended(at.token)
          throw e
        } finally {
          set({ taking: null })
        }
      },

      async disconnect(anyway = false) {
        const was = account
        if (!was) return
        let left: string[] = []
        if (was.token) {
          try {
            left = await client.leave({ url: was.url, token: was.token }, was.deviceId)
          } catch (e) {
            if (!anyway) throw e
          }
        }
        // The key first: should it fail, the sign-in is still here to try again with.
        await letGo(was.keyId)
        await secrets.remove(ACCOUNT)
        account = null
        set({ account: null, seen: null, problem: null, ended: null, left })
      },

      dismissLeft() { set({ left: [] }) },
    }
  })
}

const real = ssh.real

export const useServer = createServerStore({
  client: real ? createServerClient((input, init) => fetch(input, init)) : mockServer,
  loopback: !real || (typeof __DEV__ !== 'undefined' && __DEV__),
  deviceName: () => deviceLabel(),
})

/** Set by the root layout, which knows the device (`expo-constants`); this file stays runnable in plain Node. */
let deviceLabel = () => 'Phone'
export const nameDevice = (label: () => string) => { deviceLabel = label }

if (!real) void seedServer(secrets)

/**
 * An environment from Mango Server this phone can't open any more: it was disconnected, or signed in anew and not let in
 * again since. False while that is not known, and while a sign-in that ended may still be a door left open.
 */
export function isCutOff(env: Env, st: Pick<ServerState, 'loaded' | 'account'>): boolean {
  if (!env.fromServer || !st.loaded) return false
  return st.account?.keyId !== env.endpoint.keyId
}
