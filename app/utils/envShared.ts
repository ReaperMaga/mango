import type { EnvRemote } from '~/types/ipc'
import { parseEnvPath } from './envPath.ts'

/**
 * What the copies kept inside an environment share (`utils/remoteChats.ts` for chats, `utils/remoteRuns.ts` for
 * Orchestrator runs): their place written as `env://@/…`. The server's id differs from one computer to the next
 * (a joined environment has its own), so each computer puts its own back in. Plain TypeScript: Node tests import it.
 */

export const SHARED = 'env://@'

const here = (e: EnvRemote) => `env://${e.hostId}/${e.instance}`
export const envKey = (e: EnvRemote) => `${e.hostId}/${e.instance}`

/** The environment a project is in; null for a folder on this computer. */
export function envOf(path: string | null | undefined): EnvRemote | null {
  const loc = parseEnvPath(path)
  return loc ? { hostId: loc.hostId, instance: loc.instance } : null
}

/** JSON as the environment keeps it: this computer's id for the server taken out. */
export function toShared(json: string, e: EnvRemote): string {
  const p = here(e)
  return json.split(`${p}/`).join(`${SHARED}/`).split(`${p}"`).join(`${SHARED}"`)
}

/** The other way: the shared form with this computer's place for the environment put in. */
export function fromShared(json: string, e: EnvRemote): string {
  const p = here(e)
  return json.split(`${SHARED}/`).join(`${p}/`).split(`${SHARED}"`).join(`${p}"`)
}

/** `path` is a folder inside environment `e` (never one on this computer, nor in another environment). */
export function insideEnv(path: unknown, e: EnvRemote): boolean {
  const at = typeof path === 'string' ? envOf(path) : null
  return !!at && envKey(at) === envKey(e)
}
