/**
 * The planner server this computer is connected to, if any: its address and access token (kept in the plugin's
 * storage), and the `RemoteSource` that the routed source reads it through.
 *
 * Mango's windows share the one that is saved: what one of them connects, renews or disconnects, the others follow. A
 * Mango Cloud gives a computer one token at a time, so a window that asked for its own would end everybody else's.
 */

import { computed, shallowRef, watch, type ComputedRef, type ShallowRef } from 'vue'
import type { MangoPluginApi } from '../host.ts'
import { isObject } from '../patch.ts'
import { browserCache, type DocCache } from './cache.ts'
import { hello, personOf, RemoteSource, serverUrl, spaceKey, spaceLabel, type RemoteConfig, type RemoteHello, type RemoteOptions } from './remote.ts'
import { SourceError, type PresenceAt, type Present, type SourceStatus } from './source.ts'
import { oneAtATime } from './windows.ts'
import type { People, Person } from '../model.ts'
import type { RoutedSource } from './routed.ts'

const KEY = 'server'
/** What is kept for a space is under the key it began with, which may be from before the server said who this is. By the full one. */
const KEYS = 'serverKeys'
const RENEW_MS = 5000
const RENEW_MOST_MS = 5 * 60_000

/** How it is with the server, in one word. */
export type ConnectionState = 'none' | 'connecting' | 'online' | 'readonly' | 'offline' | 'signedOut' | 'outdated'

export interface ServerConnection {
  /** The address connected to, or null. Never the token. */
  readonly url: Readonly<ShallowRef<string | null>>
  /** What the server said when it was connected. */
  readonly space: Readonly<ShallowRef<RemoteHello | null>>
  /** The person this computer is in the space, as the server says now; null before it said or on an older server. */
  readonly me: Readonly<ShallowRef<Person | null>>
  readonly state: ComputedRef<ConnectionState>
  readonly status: Readonly<ShallowRef<SourceStatus | null>>
  /** Since when it cannot be reached; null while it can. */
  readonly away: Readonly<ShallowRef<number | null>>
  /** Everyone's windows there, this one too. Null when the server does not tell. */
  readonly present: Readonly<ShallowRef<readonly Present[] | null>>
  /** Everyone in the space, for their names; null before it said. */
  readonly people: Readonly<ShallowRef<People | null>>
  /** This window among them. */
  readonly client: Readonly<ShallowRef<string | null>>
  /** Says where this window is, for the others; only ever something of the server's. */
  here(at: PresenceAt | null): void
  /** Checks the address and token with the server, then connects. The reason it could not, or null. */
  connect(address: string, token: string): Promise<string | null>
  /**
   * The same with what Mango Cloud gives this computer (`mango.server`), nothing to paste. Asked for again by itself
   * once that token is refused: signing the computer in anew ends the old one.
   */
  connectMango(): Promise<string | null>
  /** Connected through the Mango Cloud this computer is signed in to. */
  readonly viaMango: Readonly<ShallowRef<boolean>>
  /** Tries now: the connection, or a new token where Mango Cloud gives one. The reason it cannot, or null. */
  retry(): Promise<string | null>
  disconnect(): void
  /** Gives this computer's person a new name, for everyone in the space. The reason it could not, or null. */
  rename(name: string): Promise<string | null>
  dispose(): void
}

type Host = Pick<MangoPluginApi, 'storage' | 'log'> & Partial<Pick<MangoPluginApi, 'server'>>
type Saved = RemoteConfig & { hello?: RemoteHello; via?: 'mango-cloud' }

function keysOf(host: Host): Record<string, unknown> {
  const v = host.storage.get<unknown>(KEYS)
  return isObject(v) ? v : {}
}
function keyOf(host: Host, c: Saved): string {
  const key = spaceKey(c.url, c.hello)
  const first = keysOf(host)[key]
  return typeof first === 'string' ? first : key
}

function saved(host: Host): Saved | null {
  const v = host.storage.get<unknown>(KEY)
  if (!isObject(v) || typeof v.url !== 'string' || typeof v.token !== 'string') return null
  const url = serverUrl(v.url)
  return url ? { url, token: v.token, ...(v.via === 'mango-cloud' ? { via: v.via } : {}), ...(isObject(v.hello) ? { hello: v.hello as unknown as RemoteHello } : {}) } : null
}

export interface ConnectionOptions {
  readonly cache?: DocCache | null
  readonly remote?: Pick<RemoteOptions, 'retryMs' | 'maxRetryMs' | 'silenceMs' | 'connectMs' | 'timeoutMs' | 'presenceMs'>
  readonly renewMs?: number
}

export function createConnection(host: Host, routed: RoutedSource, options: ConnectionOptions = {}): ServerConnection {
  const cache = options.cache === undefined ? browserCache((...a) => host.log.warn(...a)) : options.cache
  const renewMs = options.renewMs ?? RENEW_MS
  const url = shallowRef<string | null>(null)
  const space = shallowRef<RemoteHello | null>(null)
  const me = shallowRef<Person | null>(null)
  const viaMango = shallowRef(false)
  const status = shallowRef<SourceStatus | null>(null)
  const away = shallowRef<number | null>(null)
  const present = shallowRef<readonly Present[] | null>(null)
  const people = shallowRef<People | null>(null)
  const client = shallowRef<string | null>(null)
  let remote: RemoteSource | null = null
  /** The token in use, to tell a new one another window got. */
  let token = ''
  let at: PresenceAt | null = null
  let unlisten: Array<() => void> = []
  let renewTimer: ReturnType<typeof setTimeout> | undefined
  let renewals = 0

  const state = computed<ConnectionState>(() => {
    const s = status.value
    if (!url.value || !s) return 'none'
    if (s.online) return s.readonly ? 'readonly' : 'online'
    return s.state ?? 'offline'
  })

  function drop() {
    clearTimeout(renewTimer)
    unlisten.forEach(u => u())
    unlisten = []
    remote = null
    token = ''
    url.value = null
    space.value = null
    me.value = null
    status.value = null
    away.value = null
    present.value = null
    people.value = null
    client.value = null
    viaMango.value = false
  }

  function heard(s: SourceStatus) {
    status.value = s
    if (s.online) {
      away.value = null
      renewals = 0
      greeted()
    } else if (s.state !== 'connecting') away.value ??= Date.now()
    clearTimeout(renewTimer)
    if (s.state === 'signedOut') renewSoon()
  }

  /** The space was renamed, or this computer may do more or less than when it was connected: that is what counts. */
  function greeted() {
    const said = remote?.said
    if (!said) return
    const full = spaceKey(url.value!, said)
    // It began before the server said who this is: another token for the same person finds it too, also after disconnecting.
    if (remote!.key.endsWith('#') && remote!.key !== full && keysOf(host)[full] !== remote!.key) host.storage.set(KEYS, { ...keysOf(host), [full]: remote!.key })
    const what = (h: RemoteHello | null | undefined) => h && JSON.stringify([h.space?.id, h.space?.name, h.role, h.me?.id, h.me?.name])
    if (what(said) !== what(space.value)) space.value = said
    const now = saved(host)
    if (now && now.url === url.value && now.token === token && what(said) !== what(now.hello)) host.storage.set(KEY, { ...now, hello: said })
  }

  function use(config: Saved, said: RemoteHello | null) {
    drop()
    const r = new RemoteSource(config, { storage: host.storage, log: host.log }, { ...options.remote, cache, said, key: keyOf(host, config) })
    remote = r
    token = config.token
    viaMango.value = config.via === 'mango-cloud'
    // Saved by an older version, `me` may be something else.
    const saidMe = said ? personOf(said.me) : null
    if (said) {
      r.label = spaceLabel(config.url, said.space)
      r.knownAs(saidMe?.id ?? null)
    }
    me.value = saidMe
    unlisten = [
      r.onPeople(() => {
        const now = r.peopleOf()
        people.value = now
        me.value = now?.all.find(p => p.id === now.me) ?? null
      }),
      r.onStatus(heard),
      r.onPresence((list) => { present.value = list.length ? list : null }),
    ]
    url.value = config.url
    space.value = said
    client.value = r.client
    r.here(at)
    heard(r.status())
    routed.setServer(r)
  }

  /** Goes on with what is saved: a new token for the same space and person changes nothing else. */
  function follow() {
    const now = saved(host)
    if (!now) {
      if (!remote) return
      drop()
      routed.setServer(null)
      return
    }
    if (remote?.key !== keyOf(host, now) || url.value !== now.url) return use(now, now.hello ?? null)
    viaMango.value = now.via === 'mango-cloud'
    space.value = now.hello ?? space.value
    // The same one, taken again: the server had refused it for a while.
    if (now.token === token && status.value?.state !== 'signedOut') return
    token = now.token
    remote.renew(now.token)
  }

  const onStorage = (e: StorageEvent) => { if (e.key === null || e.key.endsWith(`.${KEY}`)) follow() }
  const hasWindow = typeof window !== 'undefined'
  if (hasWindow) window.addEventListener('storage', onStorage)
  follow()

  async function connect(address: string, secret: string, via?: 'mango-cloud') {
    const where = serverUrl(address)
    if (!where) return 'That is not a web address. It looks like https://planner.example.com.'
    const key = secret.trim()
    if (!key) return 'Paste the access token the server gave you.'
    let said: RemoteHello
    try {
      said = await hello({ url: where, token: key })
    } catch (e) {
      if (e instanceof SourceError && (e.kind === 'signedOut' || e.kind === 'refused')) return 'The server did not accept that access token.'
      return e instanceof Error ? e.message : String(e)
    }
    host.storage.set(KEY, { url: where, token: key, hello: said, ...(via ? { via } : {}) })
    follow()
    return null
  }

  const cloud = () => (viaMango.value ? host.server?.current() ?? null : null)

  /** One window asks; the others wait, and find that it is done. */
  function connectMango(refused?: string) {
    return oneAtATime('token', async () => {
      if (refused !== undefined && saved(host)?.token !== refused) {
        follow()
        return null
      }
      if (!host.server?.current()) return 'Connect this computer in Settings > Mango Cloud first.'
      try {
        const access = await host.server.plannerAccess()
        // Signed in to another Mango Cloud since: moving the planner there is for the person to say.
        if (refused !== undefined && serverUrl(access.url) !== url.value) return `This computer is signed in to another Mango Cloud now. Connect the Planner to it in Settings > Mango Cloud.`
        return await connect(access.url, access.token, 'mango-cloud')
      } catch (e) {
        return e instanceof Error ? e.message : String(e)
      }
    })
  }

  /** The token is not good any more: Mango Cloud gives this computer another. At once, then less and less often. */
  function renewSoon() {
    clearTimeout(renewTimer)
    if (!cloud()) return
    if (!renewals) return void renew()
    renewTimer = setTimeout(() => void renew(), Math.min(RENEW_MOST_MS, renewMs * 3 ** (renewals - 1)))
  }

  async function renew(): Promise<string | null> {
    clearTimeout(renewTimer)
    if (!cloud()) return null
    renewals++
    const refused = token
    const problem = await connectMango(refused)
    if (problem && status.value?.state === 'signedOut' && token === refused) {
      host.log.warn('A new token for the planner server:', problem)
      renewSoon()
    }
    return problem
  }

  // Signed in to Mango Cloud again: that is what it waited for.
  const stop = watch(() => {
    const now = host.server?.current()
    return now ? `${now.url} ${now.person.id}` : null
  }, () => {
    renewals = 0
    if (status.value?.state === 'signedOut') void renew()
  })

  return {
    viaMango,
    url,
    space,
    me,
    state,
    status,
    away,
    present,
    people,
    client,
    here(next) {
      at = next
      remote?.here(next)
    },
    connect: (address, secret) => connect(address, secret),
    connectMango: () => connectMango(),
    async retry() {
      if (status.value?.state !== 'signedOut') {
        remote?.retry()
        return null
      }
      if (!viaMango.value) return 'Paste a new access token in Settings > Planner server.'
      renewals = 0
      return cloud() ? renew() : 'Connect this computer in Settings > Mango Cloud first.'
    },
    async rename(name) {
      const r = remote
      if (!r) return 'Connect to a planner server first.'
      const trimmed = name.trim()
      if (!trimmed) return 'Type the name everyone in the space should see.'
      if (trimmed.startsWith('@')) return 'A name does not start with @.'
      try {
        await r.rename(trimmed)
      } catch (e) {
        return e instanceof Error ? e.message : String(e)
      }
      const all = r.peopleOf()
      const me = all?.all.find(p => p.id === all.me)
      const saved = host.storage.get<unknown>(KEY)
      if (me && space.value && isObject(saved)) {
        space.value = { ...space.value, me: { id: me.id, name: me.name } }
        host.storage.set(KEY, { ...saved, hello: space.value })
      }
      return null
    },
    disconnect() {
      const key = remote?.key
      host.storage.delete(KEY)
      drop()
      routed.setServer(null)
      if (key) void cache?.forget(key)
    },
    dispose() {
      clearTimeout(renewTimer)
      stop()
      if (hasWindow) window.removeEventListener('storage', onStorage)
      unlisten.forEach(u => u())
    },
  }
}
