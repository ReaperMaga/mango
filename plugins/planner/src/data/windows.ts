/**
 * Mango's windows on this computer share the planner's storage. Two things need them to know of each other: only one may
 * ask for a new token at a time, and changes that wait belong to the window that made them for as long as it is open.
 *
 * Web Locks end with the window that holds them, however it went. Without them every window counts as gone, which is
 * safe: a change sent twice is made once (its mutation id).
 */

import { newId } from '../model.ts'

export interface Windows {
  /** This window, new each time it opens. */
  readonly id: string
  /** The other windows that are open now. */
  others(): Promise<ReadonlySet<string>>
  dispose(): void
}

const PREFIX = 'mango-planner-window:'
const locks = () => (typeof navigator === 'undefined' ? undefined : navigator.locks)

export function thisWindow(): Windows {
  const id = newId()
  let leave = () => {}
  const open = new Promise<void>((resolve) => { leave = resolve })
  void locks()?.request(PREFIX + id, () => open).catch(() => {})
  return {
    id,
    async others() {
      const held = (await locks()?.query().catch(() => null))?.held ?? []
      return new Set(held.flatMap(l => (l.name?.startsWith(PREFIX) ? [l.name.slice(PREFIX.length)] : [])).filter(w => w !== id))
    },
    dispose: () => leave(),
  }
}

/** One window at a time. */
export function oneAtATime<T>(what: string, work: () => Promise<T>): Promise<T> {
  const l = locks()
  return l ? l.request(`mango-planner:${what}`, work) as Promise<T> : work()
}
