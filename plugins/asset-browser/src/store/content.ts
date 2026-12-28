/** The bytes of files that were opened: one download however many ask, and the last ones kept for going back and forth. */

import type { Entry } from '../model.ts'
import { checkAborted, cancelled } from '../data/shape.ts'
import { SourceError, type AssetSource, type Transfer } from '../data/source.ts'
import type { Neighbour } from '../viewer/types.ts'
import { unityPath } from '../viewer/unity/project.ts'
import type { Contents } from './contents.ts'
import { createGuids, type Guids } from './guids.ts'
import { words } from './words.ts'

export interface ContentOptions {
  sourceOf(key: string): AssetSource | null
  contentsOf(key: string): Contents | null
  /** Bytes kept, 256 MB. */
  limit?: number
}

interface Download {
  promise: Promise<Blob>
  abort: AbortController
  waiting: number
  listeners: Set<(done: number, total: number) => void>
  last: [number, number] | null
}

export interface ContentCache {
  /** Files by the ids that Unity's name them by. */
  readonly guids: Guids
  /** The content of an entry, or of an earlier version of it. The download ends when the last one who asked gives up. */
  read(key: string, entry: Entry, t?: Transfer & { version?: string }): Promise<Blob>
  /** An entry's bytes as they are asked for: a package need not be here as a whole to be looked into. `prepare` fetches what has to come first. */
  pieces(key: string, entry: Entry): Pieces
  /** Finds what a model names (textures, `.bin`, `.mtl`): where it says, near it, or anywhere in the collection when there is only one. And what a prefab or a material does, by id. */
  neighbourOf(key: string, entry: Entry, signal?: AbortSignal): Neighbour
  /** The file that `neighbourOf` reads for a path, without reading it. */
  namedBy(key: string, entry: Entry): (path: string) => Entry | null
  clear(): void
}

export interface Pieces {
  /** Of this content: another version has another one. */
  readonly id: string
  readonly name: string
  readonly size: number
  slice(at: number, length: number, signal?: AbortSignal): Promise<Blob>
  prepare?(t: Transfer): Promise<void>
}

/** Folders beside a model that hold its textures. */
const TEXTURES = /^(tex|textures?|maps?|images?|materials?|source)$/

export function createContent(options: ContentOptions): ContentCache {
  const limit = options.limit ?? 256 * 1024 * 1024
  const kept = new Map<string, Blob>()
  let size = 0
  const guids = createGuids(options)
  const downloads = new Map<string, Download>()

  function keep(id: string, blob: Blob) {
    // One larger than all of it would only push the others out.
    if (blob.size > limit) return
    kept.set(id, blob)
    size += blob.size
    for (const [old, b] of kept) {
      if (size <= limit) break
      kept.delete(old)
      size -= b.size
    }
  }

  function start(id: string, key: string, entry: Entry, version: string): Download {
    const source = options.sourceOf(key)
    if (!source) throw new SourceError('offline', words.noPlace)
    const abort = new AbortController()
    const d: Download = { abort, waiting: 0, listeners: new Set(), last: null, promise: Promise.resolve(new Blob()) }
    d.promise = source.read(key.slice(key.indexOf(':') + 1), entry, {
      signal: abort.signal,
      version,
      progress(done, total) {
        d.last = [done, total]
        for (const fn of d.listeners) fn(done, total)
      },
    }).then((blob) => {
      if (downloads.get(id) === d) keep(id, blob)
      return blob
    }).finally(() => { if (downloads.get(id) === d) downloads.delete(id) })
    d.promise.catch(() => {})
    downloads.set(id, d)
    return d
  }

  function read(key: string, entry: Entry, t: Transfer & { version?: string } = {}): Promise<Blob> {
    const version = t.version ?? entry.version
    const id = `${key}/${entry.id}@${version}`
    return new Promise<Blob>((done, fail) => {
      checkAborted(t.signal)
      const there = kept.get(id)
      if (there) {
        kept.delete(id)
        kept.set(id, there)
        t.progress?.(there.size, there.size)
        return done(there)
      }
      const d = downloads.get(id) ?? start(id, key, entry, version)
      d.waiting++
      if (t.progress) {
        d.listeners.add(t.progress)
        if (d.last) t.progress(...d.last)
      }
      let over = false
      const leave = () => {
        if (over) return false
        over = true
        t.signal?.removeEventListener('abort', stop)
        if (t.progress) d.listeners.delete(t.progress)
        d.waiting--
        return true
      }
      const stop = () => {
        if (!leave()) return
        if (!d.waiting) {
          if (downloads.get(id) === d) downloads.delete(id)
          d.abort.abort()
        }
        fail(cancelled())
      }
      t.signal?.addEventListener('abort', stop)
      d.promise.then((blob) => { if (leave()) done(blob) }, (e) => { if (leave()) fail(e) })
    })
  }

  function namedBy(key: string, model: Entry): (path: string) => Entry | null {
    let byName: Map<string, Entry | null> | null = null
    return (path) => {
      const contents = options.contentsOf(key)
      return contents && find(contents, model, path, () => byName ??= namesOf(contents))
    }
  }

  function neighbourOf(key: string, model: Entry, signal?: AbortSignal): Neighbour {
    const named = namedBy(key, model)
    /** Those of other files of the project, which name files themselves. */
    const near = new Map<string, (path: string) => Entry | null>()
    const locate = async (path: string): Promise<Entry | null> => {
      if (path === 'unity:meta') return options.contentsOf(key)?.companion(model.id) ?? null
      const wish = unityPath(path)
      if (!wish) return named(path)
      const found = await guids.find(key, wish.guid, model)
      if (!found || wish.path === null) return (wish.meta ? found?.meta : found?.file) ?? null
      let by = near.get(found.file.id)
      if (!by) near.set(found.file.id, by = namedBy(key, found.file))
      return by(wish.path)
    }
    return async (path) => {
      try {
        const found = await locate(path)
        if (!found) return null
        const blob = await read(key, found, { signal })
        // Only its name says what kind of file it is, and nothing here names it.
        return path.startsWith('unity:') ? new File([blob], found.name, { type: blob.type }) : blob
      } catch (e) {
        // A model without one of its textures is better than none.
        if (e instanceof SourceError && e.kind !== 'cancelled') return null
        throw e
      }
    }
  }

  function pieces(key: string, entry: Entry): Pieces {
    const { name, size } = entry
    const id = `${key}/${entry.id}@${entry.version}`
    // From a server it is read more than once, and one download of it is quicker; what is on this computer is not fetched at all.
    if (key.startsWith('cloud:') && size <= limit) {
      return {
        id, name, size,
        slice: async (at, length, signal) => (await read(key, entry, { signal })).slice(at, at + length),
        prepare: async (t) => { await read(key, entry, t) },
      }
    }
    return {
      id, name, size,
      async slice(at, length, signal) {
        const source = options.sourceOf(key)
        if (!source) throw new SourceError('offline', words.noPlace)
        return source.part(key.slice(key.indexOf(':') + 1), entry, at, length, signal)
      },
    }
  }

  return {
    guids,
    read,
    pieces,
    neighbourOf,
    namedBy,
    clear() {
      guids.clear()
      kept.clear()
      size = 0
      for (const d of downloads.values()) d.abort.abort()
      downloads.clear()
    },
  }
}

/** Every file by its name in lower case; null where there are several. */
function namesOf(contents: Contents): Map<string, Entry | null> {
  const out = new Map<string, Entry | null>()
  for (const e of contents.all()) {
    if (e.kind !== 'file') continue
    const name = e.name.toLowerCase()
    out.set(name, out.has(name) ? null : e)
  }
  return out
}

/** The parts of a path as models have them: from Windows, with `%20`, from the disk of whoever made it. */
function partsOf(path: string): { parts: string[]; absolute: boolean } {
  let p = path.trim().replace(/^file:\/+/i, '/').replaceAll('\\', '/')
  if (/%[0-9a-f]{2}/i.test(p)) {
    try {
      p = decodeURIComponent(p)
    } catch { /* a name with a % in it */ }
  }
  return { parts: p.split('/').filter(s => s && s !== '.'), absolute: /^(\/|[a-z]:)/i.test(p) }
}

function find(contents: Contents, model: Entry, path: string, names: () => Map<string, Entry | null>): Entry | null {
  if (/^(data|blob|https?|unity):/i.test(path)) return null
  const { parts, absolute } = partsOf(path)
  const base = parts.at(-1)
  if (!base || base === '..') return null
  const file = (folder: string | null, name: string) => {
    const e = contents.named(folder, name)
    return e?.kind === 'file' && e.id !== model.id ? e : null
  }

  if (!absolute) {
    let at: string | null | undefined = model.parent
    for (const part of parts.slice(0, -1)) {
      if (part === '..') at = at == null ? undefined : contents.entry(at)?.parent
      else {
        const next: Entry | null = contents.named(at ?? null, part)
        at = next?.kind === 'folder' ? next.id : undefined
      }
      if (at === undefined) break
    }
    const there = at === undefined ? null : file(at, base)
    if (there) return there
  }

  const beside = file(model.parent, base)
  if (beside) return beside
  const stem = model.name.replace(/\.[^.]*$/, '').toLowerCase()
  const near = (folder: string | null) => {
    for (const e of contents.children(folder)) {
      const name = e.name.toLowerCase()
      if (e.kind !== 'folder' || !(TEXTURES.test(name) || name === `${stem}.fbm` || name === stem || name === `${stem}_textures`)) continue
      const there = file(e.id, base)
      if (there) return there
    }
    return null
  }
  // `source/crate.fbx` with its `textures/` one up is how downloads often come.
  const up = model.parent === null ? undefined : contents.entry(model.parent)?.parent
  const there = near(model.parent) ?? (up === undefined ? null : near(up))
  if (there) return there

  const only = names().get(base.toLowerCase())
  return only && only.id !== model.id ? only : null
}
