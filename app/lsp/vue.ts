import type { LspServerId } from '../types/ipc.ts'
import type { RequestOptions } from './rpc.ts'

/**
 * Vue single-file components take two servers. The TypeScript server reads them through Vue's
 * plugin (the backend finds it beside the Vue server, `LspStarted.plugins`) and answers for their
 * TypeScript, template expressions included; the Vue server answers for the template and asks the
 * TypeScript server what it needs to know (`tsserver/request`), which the client carries across.
 * Runs in plain Node.
 */

/** Servers that answer for a language beside its own server, which they need to be there. */
export const ALSO_SERVED: Partial<Record<string, LspServerId>> = { vue: 'typescript' }

/** Long enough for the TypeScript server to load a large project before the Vue server gets a null. */
export const TS_READY_WAIT_MS = 60_000
/** A request tsserver answers slowly (a whole project's component names) still gets through. */
const TS_REQUEST_TIMEOUT_MS = 30_000

/** One request of the Vue server's, as it sends it: `[[id, command, args]]`. */
export interface TsserverRequest { id: number; command: string; args: unknown }

/**
 * The request in a `tsserver/request` notification. The Vue server sends commands of its plugin's,
 * all named `_vue:…`; anything else is not carried to tsserver.
 */
export function parseTsserverRequest(params: unknown): TsserverRequest | null {
  const inner = Array.isArray(params) && Array.isArray(params[0]) ? params[0] : params
  if (!Array.isArray(inner) || inner.length < 2) return null
  const [id, command, args] = inner
  if (typeof id !== 'number' || !Number.isSafeInteger(id)) return null
  if (typeof command !== 'string' || !/^_vue:[\w-]{1,64}$/.test(command)) return null
  return { id, command, args }
}

/** What the bridge needs of a session (`Session`). */
export interface BridgeSession {
  notify(method: string, params: unknown): void
  whenReady(timeout: number): Promise<boolean>
  send<T>(method: string, params: unknown, options?: RequestOptions): Promise<T | null>
}

/**
 * Carry one `tsserver/request` of the Vue server's to the TypeScript server and its answer back. The
 * Vue server waits on every request it makes, so each is answered: with null where there is no
 * TypeScript server, it is not ready in time, or it fails.
 */
export async function forwardTsserver(
  vue: Pick<BridgeSession, 'notify'>,
  typescript: () => BridgeSession | null,
  params: unknown,
  wait = TS_READY_WAIT_MS,
): Promise<void> {
  const request = parseTsserverRequest(params)
  if (!request) {
    // A request it would wait on forever, if it carries an id at all.
    const id = Array.isArray(params) && Array.isArray(params[0]) ? params[0][0] : null
    if (typeof id === 'number') vue.notify('tsserver/response', [[id, null]])
    return
  }
  let body: unknown = null
  try {
    const ts = typescript()
    if (ts && await ts.whenReady(wait)) {
      const result = await ts.send<{ body?: unknown }>('workspace/executeCommand', {
        command: 'typescript.tsserverRequest',
        arguments: [request.command, request.args],
      }, { timeout: TS_REQUEST_TIMEOUT_MS })
      body = result && typeof result === 'object' && 'body' in result ? result.body ?? null : null
    }
  } catch {
    body = null
  } finally {
    vue.notify('tsserver/response', [[request.id, body]])
  }
}
