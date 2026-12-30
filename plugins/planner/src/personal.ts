/**
 * How someone looks at a view of a shared collection: their filters and sorting, which groups are folded, how wide the
 * columns are. Kept on their computer and laid over what the collection says, so nobody's board changes because someone
 * else looks for something. Filters and sorting can be saved for everyone; the rest never leaves.
 *
 * Collections on this computer have no need of it: there is nobody else.
 */

import type { PluginStorageApi } from './host.ts'
import { entriesById, isObject, isSafeKey, type JsonObject } from './patch.ts'

/** What can be saved for everyone. */
export const SHARED_ON_REQUEST = ['filter', 'sorts'] as const
/** What is only how it looks right now. */
export const LAYOUT = ['collapsedGroups', 'widths'] as const
const PERSONAL: ReadonlySet<string> = new Set([...SHARED_ON_REQUEST, ...LAYOUT])

export type ViewSettings = Readonly<Record<string, JsonObject>>
export const isPersonal = (field: string) => PERSONAL.has(field)

export class PersonalViews {
  private readonly storage: Pick<PluginStorageApi, 'get' | 'set' | 'delete'>

  constructor(storage: Pick<PluginStorageApi, 'get' | 'set' | 'delete'>) {
    this.storage = storage
  }

  private key = (collectionId: string) => `myViews:${collectionId}`

  /** By view id. Read each time: another window may have written it. */
  of(collectionId: string): ViewSettings {
    const v = this.storage.get<unknown>(this.key(collectionId))
    if (!isObject(v)) return {}
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, JsonObject] => isSafeKey(e[0]) && isObject(e[1])))
  }

  /** `undefined` for a field: as the collection has it again. */
  set(collectionId: string, viewId: string, change: Readonly<Record<string, unknown>>) {
    const all = this.of(collectionId)
    const next = Object.fromEntries(Object.entries({ ...all[viewId], ...change }).filter(([k, v]) => isPersonal(k) && v !== undefined))
    const { [viewId]: _old, ...others } = all
    const out = Object.keys(next).length ? { ...others, [viewId]: next } : others
    if (Object.keys(out).length) this.storage.set(this.key(collectionId), out)
    else this.storage.delete(this.key(collectionId))
  }

  /** The stored collection as this person sees it. */
  over(collectionId: string, data: JsonObject): JsonObject {
    const mine = this.of(collectionId)
    if (!Object.keys(mine).length || !data.views) return data
    return {
      ...data,
      views: Object.fromEntries(entriesById(data.views).map(([id, view]) => {
        const own = Object.entries(mine[id] ?? {}).filter(([k]) => isPersonal(k))
        return [id, own.length ? { ...view, ...Object.fromEntries(own) } as JsonObject : view]
      })),
    }
  }
}
