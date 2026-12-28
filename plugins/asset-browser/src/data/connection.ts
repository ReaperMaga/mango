/**
 * The Mango Cloud this computer is signed in to, as a place for collections. It connects by itself: there is nothing to paste and
 * nothing to press. The token is only ever in memory; Mango gives a new one when this one was refused.
 */

import { shallowRef, watch, type ShallowRef } from 'vue'
import { words } from '../store/words.ts'
import { CloudSource, type CloudOptions } from './cloud.ts'
import { SourceError, type SourceStatus } from './source.ts'

/** What is used of `mango.server`. */
export interface CloudServer {
  current(): { url: string; person: { id: string } } | null
  /** One token for all windows; another one only for a refused one. Missing in a Mango older than assets. */
  assetsAccess?(refused?: string): Promise<{ url: string; token: string }>
}

export interface CloudConnection {
  /** Null while there is none: not signed in, on its way, or `status` says why not. */
  readonly source: Readonly<ShallowRef<CloudSource | null>>
  /** Null when this computer is not signed in to a Mango Cloud. Once there is a source, that one says how it is. */
  readonly status: Readonly<ShallowRef<SourceStatus | null>>
  /** Now, instead of when the next try is due. */
  retry(): void
  dispose(): void
}

/** The server answers an address it does not know with 404, of which Mango passes on the message. */
const isTooOld = (message: string) => /\b404\b|nothing at this address/i.test(message)

export function createConnection(host: { server?: CloudServer; log(message: string, error?: unknown): void }, options: CloudOptions = {}): CloudConnection {
  const source = shallowRef<CloudSource | null>(null)
  const status = shallowRef<SourceStatus | null>(null)
  const retryMs = options.retryMs ?? 1000
  /** Of the sign-in that is current: an answer for an earlier one is dropped. */
  let turn = 0
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function drop() {
    turn++
    clearTimeout(timer)
    const s = source.value
    source.value = null
    s?.dispose()
  }

  async function connect() {
    const mine = ++turn
    clearTimeout(timer)
    status.value = { online: false, message: words.connecting }
    const server = host.server
    if (!server?.assetsAccess) {
      status.value = { online: false, message: words.mangoTooOld }
      return
    }
    try {
      let access = await server.assetsAccess()
      if (mine !== turn) return
      failures = 0
      const base = access.url.replace(/\/+$/, '')
      const made = new CloudSource({
        base,
        headers: () => ({ Authorization: `Bearer ${access.token}` }),
        async renew() {
          try {
            const next = await server.assetsAccess!(access.token)
            // The token is only for the server it came from.
            if (mine !== turn || next.url.replace(/\/+$/, '') !== base) return false
            access = next
            return true
          } catch (e) {
            // Perhaps only out of reach: the source tries again later.
            throw new SourceError('offline', e instanceof Error ? e.message : String(e))
          }
        },
      }, options)
      source.value = made
      status.value = made.status()
    } catch (e) {
      if (mine !== turn) return
      const message = e instanceof Error ? e.message : String(e)
      const old = isTooOld(message)
      host.log('No assets from Mango Cloud', e)
      status.value = { online: false, message: old ? words.tooOld : message }
      // Too old stays so until someone updates it.
      timer = setTimeout(() => void connect(), old ? 600 * retryMs : Math.min(60 * retryMs, retryMs * 2 ** failures++))
    }
  }

  const stop = watch(() => {
    const now = host.server?.current()
    return now ? `${now.url} ${now.person.id}` : null
  }, (now) => {
    drop()
    failures = 0
    if (now) void connect()
    else status.value = null
  }, { immediate: true, flush: 'sync' })

  return {
    source,
    status,
    retry() {
      if (status.value && !source.value) void connect()
    },
    dispose() {
      stop()
      drop()
    },
  }
}
