/**
 * Files by the ids in their `.meta`, which is how Unity's prefabs and materials name them. A prefab asks for dozens at once and its
 * materials for more: what is asked within a moment is one request, and what was found is remembered.
 */

import type { AssetSource } from '../data/source.ts'
import type { Entry } from '../model.ts'
import type { Contents } from './contents.ts'

export interface GuidOptions {
  sourceOf(key: string): AssetSource | null
  contentsOf(key: string): Contents | null
  gatherMs?: number
  now?: () => number
}

export interface Guids {
  /** The file with this id and its `.meta`; of several (a folder that was copied) the one nearest to `from`. */
  find(key: string, guid: string, from: Entry): Promise<{ file: Entry; meta: Entry } | null>
  /** How many of these are in the collection. */
  there(key: string, guids: readonly string[]): Promise<number>
  clear(): void
}

/** As many as a place looks up at once. */
const MOST = 500
/** How long nobody asks again for what was not there, unless something came to the collection. */
const FORGET = 60_000

interface Known { metas: readonly string[]; size: number; at: number }
interface Place { known: Map<string, Known>; wanted: Map<string, { answer: Promise<readonly string[]>; done(metas: readonly string[]): void; failed(e: unknown): void }>; timer: ReturnType<typeof setTimeout> | null }

export function createGuids(options: GuidOptions): Guids {
  const now = options.now ?? Date.now
  const places = new Map<string, Place>()
  const placeOf = (key: string) => {
    let p = places.get(key)
    if (!p) places.set(key, p = { known: new Map(), wanted: new Map(), timer: null })
    return p
  }

  async function ask(key: string, place: Place) {
    place.timer = null
    const wanted = [...place.wanted]
    place.wanted = new Map()
    const source = options.sourceOf(key)
    const size = options.contentsOf(key)?.size ?? 0
    for (let at = 0; at < wanted.length; at += MOST) {
      const some = wanted.slice(at, at + MOST)
      try {
        const found = await source?.guids?.(key.slice(key.indexOf(':') + 1), some.map(([guid]) => guid))
        for (const [guid, { done }] of some) {
          const metas = found?.get(guid) ?? []
          place.known.set(guid, { metas, size, at: now() })
          done(metas)
        }
      } catch (e) {
        for (const [, { failed }] of some) failed(e)
      }
    }
  }

  /** The `.meta` files with this id, as the place has it. */
  function metasOf(key: string, guid: string): Promise<readonly string[]> {
    const place = placeOf(key)
    const contents = options.contentsOf(key)
    const known = place.known.get(guid)
    if (known) {
      const good = known.metas.length ? known.metas.every(id => contents?.entry(id)) : known.size === contents?.size && now() - known.at < FORGET
      if (good) return Promise.resolve(known.metas)
      place.known.delete(guid)
    }
    const waiting = place.wanted.get(guid)
    if (waiting) return waiting.answer
    let done!: (metas: readonly string[]) => void
    let failed!: (e: unknown) => void
    const answer = new Promise<readonly string[]>((yes, no) => { done = yes; failed = no })
    place.wanted.set(guid, { answer, done, failed })
    place.timer ??= setTimeout(() => void ask(key, place), options.gatherMs ?? 5)
    return answer
  }

  async function all(key: string, guid: string): Promise<{ file: Entry; meta: Entry }[]> {
    const metas = await metasOf(key, guid)
    const contents = options.contentsOf(key)
    if (!contents) return []
    return metas.flatMap((id) => {
      const meta = contents.entry(id)
      const file = meta && contents.ownerOf(id)
      return meta && file?.kind === 'file' ? [{ file, meta }] : []
    })
  }

  return {
    async find(key, guid, from) {
      const found = await all(key, guid)
      const contents = options.contentsOf(key)
      if (found.length < 2 || !contents) return found[0] ?? null
      const home = contents.trail(from.parent)
      const shared = ({ file }: { file: Entry }) => {
        const trail = contents.trail(file.parent)
        const apart = home.findIndex((folder, i) => trail[i]?.id !== folder.id)
        return apart < 0 ? home.length : apart
      }
      return found.reduce((best, one) => (shared(one) > shared(best) ? one : best))
    },
    async there(key, guids) {
      return (await Promise.all(guids.map(guid => all(key, guid)))).filter(found => found.length).length
    },
    clear() {
      for (const p of places.values()) if (p.timer !== null) clearTimeout(p.timer)
      places.clear()
    },
  }
}
