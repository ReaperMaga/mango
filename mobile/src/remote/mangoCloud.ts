import type { ServerPerson, SyncedEnv } from '~/types/mangoCloud'
import { readEntries } from '~/utils/serverEnvs'
import { hasControl } from './shell'

/**
 * Mango Cloud as the phone asks it (docs/development/mango-cloud.md): signing the phone in, who is signed in, the
 * environments' list and access to one. Plain requests, no state: that is `state/server.ts`.
 *
 * The token goes nowhere but to the server's own address: over https only (plain http is for this device itself, in
 * development), and a redirect is refused, because it could carry the token elsewhere. Nothing here logs, and no error holds a token or a code.
 */

/** The server's own word that this phone is not signed in there (any more). */
export class SignedOut extends Error {
  constructor() { super('This phone is no longer signed in to Mango Cloud.') }
}

/** Where the server is, and the token that opens it. */
export interface Signed { url: string; token: string }

/** A sign-in that waits to be allowed in the browser. `deviceCode` is a secret: whoever has it gets the token. */
export interface Started { deviceCode: string; userCode: string; expiresIn: number; interval: number }

export type Polled =
  | { status: 'pending' | 'denied' | 'expired' }
  | { status: 'ok'; token: string; deviceId: string; me: ServerPerson }

export interface Seen {
  me: ServerPerson
  version: string
  /** Lore's address while its server runs there. */
  lore: string | null
  /** One's own and those one is let in to. Null from an older server, for someone who is not an admin there. */
  envs: SyncedEnv[] | null
}

/** How to reach a machine the server let this phone in to. `hostKeys`: `ssh-ed25519 AAAA…` lines. */
export interface Access { user: string; hostKeys: string[] }

export interface ServerClient {
  /** Whether a Mango Cloud answers there, at this very address. */
  check(url: string): Promise<void>
  start(url: string, name: string, publicKey: string): Promise<Started>
  poll(url: string, deviceCode: string): Promise<Polled>
  look(at: Signed): Promise<Seen>
  access(at: Signed, envId: string): Promise<Access>
  /** Signs this phone out there: its token ends and its key leaves the machines. The names of those the server could not reach. */
  leave(at: Signed, deviceId: string): Promise<string[]>
}

const ANSWER_MAX = 4 * 1024 * 1024
const LOOPBACK = /^(?:localhost|127\.0\.0\.1|\[::1\])$/

/**
 * The server's address from what a person typed or copied out of a browser: `https://` may be left out, a page's path goes.
 * `loopback`: plain http to this device itself is fine (development only).
 */
export function serverAddress(typed: string, loopback = false): string {
  const text = typed.trim()
  const m = /^(?:(https?):\/\/)?([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?|\[[0-9a-f:.]+\])(?::(\d{1,5}))?(?:[/?#]\S*)?$/i.exec(text)
  const port = m?.[3] ? Number(m[3]) : null
  if (!m || text.length > 500 || (port !== null && (port < 1 || port > 65535))) throw new Error('That is not an address. Use one like https://mango.example.com.')
  const scheme = (m[1] ?? 'https').toLowerCase()
  const host = m[2]!.toLowerCase()
  if (scheme === 'http' && !(loopback && LOOPBACK.test(host))) throw new Error('Mango Cloud needs https here, so that nobody can read the sign-in on its way.')
  return `${scheme}://${host}${port === null || port === (scheme === 'https' ? 443 : 80) ? '' : `:${port}`}`
}

/** `mango.example.com:8443`: the address as it is shown. */
export const hostOf = (url: string) => url.replace(/^https?:\/\//, '')

/** The page where the person allows this phone. Made here from the code alone: an answer never says which page to open. */
export const allowPage = (url: string, userCode: string) => `${url}/device?code=${encodeURIComponent(userCode)}`

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isText = (v: unknown, max = 500): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && !hasControl(v)

export function readPerson(v: unknown): ServerPerson | null {
  if (!isObject(v) || !isText(v.id) || !isText(v.handle) || !isText(v.name)) return null
  // A role this build does not know may do the least.
  const role = v.role === 'owner' || v.role === 'admin' ? v.role : 'member'
  return { id: v.id, handle: v.handle, name: v.name, role }
}

export const isAdmin = (me: Pick<ServerPerson, 'role'>) => me.role === 'owner' || me.role === 'admin'

export function createServerClient(send: typeof fetch): ServerClient {
  async function ask(url: string, path: string, { method = 'GET', body, token, seconds = 20 }: { method?: string; body?: unknown; token?: string; seconds?: number } = {}): Promise<{ status: number; json: unknown }> {
    const host = hostOf(url)
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), seconds * 1000)
    let status: number
    let text: string
    try {
      const response = await send(url + path, {
        method,
        headers: { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: stop.signal,
      })
      status = response.status
      // Some fetches follow a redirect whatever they are told.
      if (response.url && !response.url.startsWith(`${url}/`)) throw new Error('redirected')
      text = await response.text()
    } catch {
      // Why is not said: the system's words may hold the address with its query, and help nobody.
      throw new Error(`Could not reach ${host}. Check the address and this phone's connection.`)
    } finally {
      clearTimeout(timer)
    }
    let json: unknown = null
    try { json = text.length <= ANSWER_MAX ? JSON.parse(text) : null } catch { /* said below */ }
    if (token && status === 401) throw new SignedOut()
    if (status >= 200 && status < 300 && json !== null) return { status, json }
    const said = isObject(json) && isObject(json.error) && typeof json.error.message === 'string' ? json.error.message.trim().slice(0, 500) : ''
    if (said) throw Object.assign(new Error(said), { status })
    if (status >= 500) throw Object.assign(new Error(`${host} answered with an error (${status}). Try again in a moment.`), { status })
    throw Object.assign(notMango(url), { status })
  }

  const notMango = (url: string) => new Error(`${hostOf(url)} is not a Mango Cloud.`)
  const odd = (url: string) => new Error(`${hostOf(url)} gave an answer this version of Mango does not understand. Update Mango.`)
  const refused = (e: unknown, ...statuses: number[]) => statuses.includes((e as { status?: number }).status ?? 0)

  async function state(url: string, token?: string) {
    const { json } = await ask(url, '/api/state', { token })
    if (!isObject(json) || !isText(json.version) || !isText(json.publicUrl) || typeof json.needsSetup !== 'boolean') throw notMango(url)
    return { version: json.version, publicUrl: json.publicUrl.replace(/\/$/, ''), needsSetup: json.needsSetup, me: readPerson(json.me) }
  }

  return {
    async check(url) {
      const s = await state(url)
      if (s.needsSetup) throw new Error(`${hostOf(url)} is not set up yet. Open it in a browser first.`)
      if (s.publicUrl !== url) throw new Error(`This Mango Cloud is reached at ${s.publicUrl}. Use that address.`)
    },

    async start(url, name, publicKey) {
      const { json } = await ask(url, '/api/device/start', { method: 'POST', body: { name, kind: 'phone', publicKey } })
      if (!isObject(json) || !isText(json.deviceCode) || !isText(json.userCode, 20) || !/^[A-Z0-9]+(?:-[A-Z0-9]+)+$/.test(json.userCode)) throw odd(url)
      const number = (v: unknown, min: number, max: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : or)
      return { deviceCode: json.deviceCode, userCode: json.userCode, expiresIn: number(json.expiresIn, 30, 3600, 600), interval: number(json.interval, 1, 60, 5) }
    },

    async poll(url, deviceCode) {
      const { json } = await ask(url, '/api/device/poll', { method: 'POST', body: { deviceCode } })
      if (!isObject(json)) throw odd(url)
      if (json.status === 'pending' || json.status === 'denied' || json.status === 'expired') return { status: json.status }
      const me = readPerson(json.me)
      if (json.status !== 'ok' || !isText(json.token) || !isText(json.deviceId) || !me) throw odd(url)
      return { status: 'ok', token: json.token, deviceId: json.deviceId, me }
    },

    async look({ url, token }) {
      const { me, version } = await state(url, token)
      if (!me) throw new SignedOut()
      const [envs, lore] = await Promise.all([
        ask(url, '/api/sync/envs?since=0', { token }).then(({ json }) => {
          if (!isObject(json) || !Array.isArray(json.envs)) throw odd(url)
          return readEntries(json.envs)
        }, (e) => {
          // Before entries had owners, a server had none for its members.
          if (refused(e, 403)) return null
          throw e
        }),
        // What it is for is said without it too.
        ask(url, '/api/lore', { token }).then(({ json }) => (isObject(json) && json.state === 'running' && isText(json.url) && /^lores?:\/\/\S+$/.test(json.url) ? json.url : null), (e) => {
          if (e instanceof SignedOut) throw e
          return null
        }),
      ])
      return { me, version, lore, envs }
    },

    async access({ url, token }, envId) {
      // The server signs in to the machine for this.
      const { json } = await ask(url, `/api/sync/envs/${encodeURIComponent(envId)}/access`, { method: 'POST', token, seconds: 90 })
      if (!isObject(json) || !isText(json.user, 100) || !Array.isArray(json.hostKeys)) throw odd(url)
      return { user: json.user, hostKeys: json.hostKeys.filter((k): k is string => isText(k, 5000)) }
    },

    async leave({ url, token }, deviceId) {
      try {
        const { json } = await ask(url, `/api/devices/${encodeURIComponent(deviceId)}`, { method: 'DELETE', token, seconds: 90 })
        return isObject(json) && Array.isArray(json.unreachable) ? json.unreachable.filter((n): n is string => isText(n)) : []
      } catch (e) {
        // Ended there already.
        if (e instanceof SignedOut || refused(e, 404)) return []
        throw e
      }
    },
  }
}
