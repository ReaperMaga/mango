/**
 * Which place a project dialog starts at. Nothing is remembered: it follows the projects the user has, and the
 * dialog shows it under Where before anything happens. Pure, so `tests/projectPlace.test.ts` runs it in plain Node.
 */
import type { EnvRemote } from '~/types/ipc'
import { parseEnvPath } from './envPath.ts'

type Usable = (place: EnvRemote) => boolean

function placeOf(path: string | null | undefined): EnvRemote | null {
  const loc = parseEnvPath(path)
  return loc && { hostId: loc.hostId, instance: loc.instance }
}

/** New project and Clone: beside the project in view, or null for this computer. */
export function placeForNew(active: string | null, usable: Usable): EnvRemote | null {
  const at = placeOf(active)
  return at && usable(at) ? at : null
}

/**
 * Open folder in environment: the environment of the project in view, else of the latest remote project, else the
 * only one there is. Null when the user has to choose.
 */
export function placeToBrowse(active: string | null, recent: readonly string[], known: readonly EnvRemote[], usable: Usable): EnvRemote | null {
  for (const path of [active, ...recent]) {
    const at = placeOf(path)
    if (at && usable(at)) return at
  }
  return known.length === 1 ? known[0]! : null
}
