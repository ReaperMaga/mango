/**
 * The collections of all places and what is in the ones looked at. Everything shows at once and is taken back when the place says no;
 * what others change comes in by itself.
 */

import { computed, isRef, shallowRef, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue'
import type { AssetHost, SaveFile } from '../host.ts'
import { keyOf, type Collection, type Deleted, type Entry, type Kind, type PlaceId } from '../model.ts'
import { SourceError, type AssetSource, type SourceStatus } from '../data/source.ts'
import { META, ownerName } from './companions.ts'
import { Contents, type Pending, type Sort } from './contents.ts'
import { nameProblem, sortKey } from './names.ts'
import { words } from './words.ts'

/** A place as the sidebar shows it. */
export interface PlaceState {
  id: PlaceId
  online: boolean
  /** Why it is not online, or what it waits for. */
  message: string | null
  /** Its collections were read once. */
  ready: boolean
  loading: boolean
  /** Why its collections could not be read. */
  error: string | null
}

export type LoadState = 'loading' | 'ready' | 'failed'

export interface CollectionsOptions {
  host: Pick<AssetHost, 'toast' | 'storage' | 'log'>
  /** The places there are now, in the order they show. */
  sources: readonly AssetSource[] | Readonly<Ref<readonly AssetSource[]>>
  /** Of a place that has no source yet: signing in, or a server too old (`CloudConnection.status`). */
  waiting?: Readonly<Ref<{ place: PlaceId; status: SourceStatus } | null>>
  /** How long changes are gathered before they are read. */
  settleMs?: number
}

interface Place {
  source: AssetSource
  stop: () => void
  collections: Collection[]
  ready: boolean
  error: string | null
  loading: Promise<void> | null
  again: boolean
}

interface Loaded {
  key: string
  id: string
  contents: Contents
  state: ShallowRef<LoadState>
  error: ShallowRef<string | null>
  pulling: Promise<void> | null
  again: boolean
  timer?: ReturnType<typeof setTimeout>
  /** Grows with what was changed from here: a listing read meanwhile may be from before. */
  writes: number
  /** Changes go one after another; the ids of a later one may be others by then. */
  queue: Promise<unknown>
  waiting: number
  renamed: Map<string, string>
}

const KEPT = 3
const LAST = 'last'
const SORT = 'sort'
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
const isSort = (v: unknown): v is Sort => typeof v === 'object' && v !== null && ['name', 'size', 'date', 'kind'].includes((v as Sort).by) && typeof (v as Sort).down === 'boolean'

export type CollectionsStore = ReturnType<typeof createCollections>

/** Every file of these with the folders it is in below them, as `AssetHost.save` takes them: each with its `.meta`, folders' too. */
export function filesIn(c: Contents, entries: readonly Entry[]): SaveFile[] {
  const out = new Map<string, SaveFile>()
  for (const top of entries) {
    const above = c.folderPath(top.parent)
    for (const id of c.below([top.id])) {
      const entry = c.entry(id)
      if (!entry || (id !== top.id && c.isCompanion(id))) continue
      const path = c.folderPath(entry.parent)
      const folder = above ? path.slice(above.length + 1) : path
      if (entry.kind === 'file') out.set(id, { entry, folder })
      const meta = c.companion(id)
      if (meta) out.set(meta.id, { entry: meta, folder, metaOf: id })
    }
  }
  return [...out.values()]
}

export function createCollections(options: CollectionsOptions) {
  const { host } = options
  const settleMs = options.settleMs ?? 150
  const sources = (isRef(options.sources) ? options.sources : shallowRef(options.sources)) as Readonly<Ref<readonly AssetSource[]>>
  const places = new Map<PlaceId, Place>()
  const placesChanged = shallowRef(0)
  /** The last ones looked at, the latest at the end. */
  const loaded = new Map<string, Loaded>()
  const loadedChanged = shallowRef(0)
  /** The `.meta` that was deleted with something, by what it belonged to (both as `key/id`). */
  const wentWith = new Map<string, string>()
  const idListeners = new Set<(key: string, ids: Map<string, string>) => void>()
  let disposed = false

  const openKey = shallowRef<string | null>(null)
  const folder = shallowRef<string | null>(null)
  const query = shallowRef('')
  /** A search looks through the whole collection, or only below the folder that is open. */
  const everywhere = shallowRef(true)
  const kinds = shallowRef<readonly Kind[]>([])
  const kept = host.storage.get<unknown>(SORT)
  const sort = shallowRef<Sort>(isSort(kept) ? kept : { by: 'name', down: false })

  /* ---- places */

  const published = () => { placesChanged.value++ }

  function attach(source: AssetSource) {
    const place: Place = { source, stop: () => {}, collections: [], ready: false, error: null, loading: null, again: false }
    places.set(source.place, place)
    place.stop = source.listen((e) => {
      if (e.type === 'status') published()
      else if (e.type === 'collections') void reload(source.place)
      else {
        const l = loaded.get(keyOf({ place: source.place, id: e.collection }))
        // Others are read again when they are opened.
        if (l && l.key === openKey.value) soon(l)
      }
    })
    void reload(source.place)
  }

  function detach(id: PlaceId) {
    places.get(id)?.stop()
    places.delete(id)
    for (const key of [...loaded.keys()]) if (key.startsWith(`${id}:`)) forget(key)
  }

  function forget(key: string) {
    clearTimeout(loaded.get(key)?.timer)
    loaded.delete(key)
    loadedChanged.value++
  }

  const stopSources = watch(sources, (now) => {
    for (const [id, p] of [...places]) if (!now.includes(p.source)) detach(id)
    for (const s of now) if (places.get(s.place)?.source !== s) attach(s)
    const l = openKey.value === null ? null : loaded.get(openKey.value)
    // The place came back (signed in again): what was open is read again.
    if (openKey.value !== null && !l && sourceOf(openKey.value)) void show(openKey.value)
    published()
  }, { immediate: true, flush: 'sync' })

  /** Reads the list of collections again, of one place or of all. Never rejects: `places` says what went wrong. */
  async function reload(id?: PlaceId): Promise<void> {
    if (!id) return void await Promise.all([...places.keys()].map(p => reload(p)))
    const place = places.get(id)
    if (!place) return
    if (place.loading) {
      place.again = true
      return place.loading
    }
    place.loading = (async () => {
      do {
        place.again = false
        try {
          place.collections = await place.source.collections()
          place.ready = true
          place.error = null
        } catch (e) {
          place.error = messageOf(e)
          host.log(`Reading the collections (${id})`, e)
        }
      } while (place.again && places.get(id) === place)
      place.loading = null
      if (places.get(id) !== place) return
      published()
      if (!place.error) compare(id, place)
    })()
    published()
    return place.loading
  }

  /** Collections that are gone, and those that moved on while nobody told. */
  function compare(id: PlaceId, place: Place) {
    for (const l of [...loaded.values()]) {
      if (!l.key.startsWith(`${id}:`)) continue
      const c = place.collections.find(x => x.id === l.id)
      if (!c) forget(l.key)
      else if (l.key === openKey.value && l.state.value !== 'loading' && (l.state.value === 'failed' || c.seq > l.contents.seq)) soon(l)
    }
    // It was taken away and is ours again.
    const key = openKey.value
    if (key !== null && !loaded.has(key) && place.collections.some(c => keyOf(c) === key)) void show(key)
  }

  const placeStates: ComputedRef<PlaceState[]> = computed(() => {
    void placesChanged.value
    const out: PlaceState[] = sources.value.map((s) => {
      const p = places.get(s.place)
      return { id: s.place, ...s.status(), ready: !!p?.ready, loading: !!p?.loading, error: p?.error ?? null }
    })
    const w = options.waiting?.value
    if (w && !out.some(p => p.id === w.place)) out.push({ id: w.place, ...w.status, ready: false, loading: false, error: null })
    return out
  })

  /** Of all places, by name. What is counted here is counted here: the place says it only now and then. */
  const collections: ComputedRef<Collection[]> = computed(() => {
    void placesChanged.value
    void loadedChanged.value
    return sources.value.flatMap(s => (places.get(s.place)?.collections ?? [])
      .map((c) => {
        const l = loaded.get(keyOf(c))
        if (l?.state.value !== 'ready' || l.contents.more) return c
        const { files, bytes } = l.contents.tally(null)
        return files === c.files && bytes === c.bytes ? c : { ...c, files, bytes }
      })
      .map(c => ({ c, key: sortKey(c.name) }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map(({ c }) => c))
  })

  function split(key: string): [PlaceId, string] {
    const at = key.indexOf(':')
    return [key.slice(0, at) as PlaceId, key.slice(at + 1)]
  }
  const sourceOf = (key: string): AssetSource | null => (void placesChanged.value, places.get(split(key)[0])?.source ?? null)
  const collectionOf = (key: string): Collection | null => collections.value.find(c => keyOf(c) === key) ?? null

  /* ---- contents */

  function soon(l: Loaded) {
    if (l.timer) return
    l.timer = setTimeout(() => {
      l.timer = undefined
      if (loaded.get(l.key) === l) void pull(l).catch(() => {})
    }, settleMs)
  }

  function pull(l: Loaded): Promise<void> {
    if (l.pulling) {
      l.again = true
      return l.pulling
    }
    l.pulling = (async () => {
      try {
        let round = 0
        do {
          l.again = false
          await read(l, round++)
        } while (l.again && loaded.get(l.key) === l)
      } catch (e) {
        const cached = l.state.value === 'ready'
        l.error.value = messageOf(e)
        if (!cached) l.state.value = 'failed'
        host.log(`Reading ${l.key}`, e)
        // Deleted, or no longer ours: the list says so.
        if (e instanceof SourceError && (e.kind === 'gone' || e.kind === 'refused')) void reload(split(l.key)[0])
        throw e
      } finally {
        l.pulling = null
      }
    })()
    return l.pulling
  }

  async function read(l: Loaded, round: number) {
    const source = sourceOf(l.key)
    if (!source) throw new SourceError('offline', words.noPlace)
    if (l.state.value === 'failed') l.state.value = 'loading'
    const writes = l.writes
    /** It may be from before a change that was made since; but someone who changes things all the time sees others' changes, too. */
    const outdated = () => l.writes !== writes && round < 3 && (l.again = true)
    if (l.state.value === 'ready') {
      const news = await source.changes(l.id, l.contents.seq)
      if (news) {
        if (outdated()) return
        l.contents.apply(news.entries, news.gone)
        l.contents.seq = Math.max(l.contents.seq, news.seq)
        l.error.value = null
        return
      }
    }
    const all = await source.entries(l.id)
    if (outdated()) return
    l.contents.replace(all.entries, all.seq, all.more)
    l.state.value = 'ready'
    l.error.value = null
  }

  function take(key: string): Loaded {
    let l = loaded.get(key)
    if (l) loaded.delete(key)
    else {
      l = {
        key, id: split(key)[1], contents: new Contents(), state: shallowRef('loading'), error: shallowRef(null),
        pulling: null, again: false, writes: 0, queue: Promise.resolve(), waiting: 0, renamed: new Map(),
      }
    }
    loaded.set(key, l)
    for (const other of [...loaded.values()]) {
      if (loaded.size <= KEPT) break
      if (other !== l && other.key !== openKey.value && !other.waiting) forget(other.key)
    }
    loadedChanged.value++
    return l
  }

  /** What is in a collection, as it is now. Rejects when it cannot be read and never was. */
  async function load(key: string): Promise<Contents> {
    const l = take(key)
    try {
      await pull(l)
    } catch (e) {
      if (l.state.value !== 'ready') throw e
    }
    return l.contents
  }

  async function show(key: string) {
    const [place, id] = split(key)
    for (const p of places.values()) p.source.watch?.(p.source.place === place ? id : null)
    await load(key).catch(() => {})
  }

  /** Shows a collection (`keyOf`), or none. What is known of it is there at once; `state` says when it is all. */
  async function open(key: string | null, at: string | null = null): Promise<void> {
    if (openKey.value !== key) query.value = ''
    openKey.value = key
    folder.value = at
    host.storage.set(LAST, key)
    if (key === null) for (const p of places.values()) p.source.watch?.(null)
    else await show(key)
  }

  function opened(): Loaded | null {
    void loadedChanged.value
    return openKey.value === null ? null : loaded.get(openKey.value) ?? null
  }
  const collection = computed(() => (openKey.value === null ? null : collectionOf(openKey.value)))
  const contents = computed(() => opened()?.contents ?? null)
  const state = computed<LoadState | 'none'>(() => opened()?.state.value ?? 'none')
  const error = computed(() => opened()?.error.value ?? null)
  const trail = computed(() => contents.value?.trail(folder.value) ?? [])

  /** What the middle shows: the open folder, or what a search finds. */
  const shown: ComputedRef<Entry[]> = computed(() => {
    const c = contents.value
    if (!c) return []
    const filter = { sort: sort.value, kinds: kinds.value }
    if (!query.value.trim()) {
      // Of some kinds: all that are below it, as the folders between are not shown then.
      return kinds.value.length ? c.search('', { ...filter, folder: folder.value }) : c.children(folder.value, filter)
    }
    return c.search(query.value, { ...filter, folder: everywhere.value ? null : folder.value })
  })

  /** The open folder can go while someone is in it: then the nearest one above that is still there. */
  let above: string[] = []
  const stopFolder = watch([() => contents.value?.version, folder, state], () => {
    const c = contents.value
    if (!c || state.value !== 'ready' || folder.value === null) return
    if (c.entry(folder.value)?.kind === 'folder') above = c.trail(folder.value).map(e => e.id)
    else folder.value = above.filter(id => c.entry(id)).pop() ?? null
  })
  const stopSort = watch(sort, s => host.storage.set(SORT, s))

  /* ---- changing what is in it: at once, and back again with a message when the place says no */

  const failed = (title: string, e: unknown) => {
    if (e instanceof SourceError && e.kind === 'cancelled') return
    host.toast({ title, body: messageOf(e), kind: 'error' })
  }

  const refused = (title: string, problem: string): null => {
    host.toast({ title, body: problem, kind: 'error' })
    return null
  }

  /** `run` gets the source and what an id is by now. */
  async function change<T>(key: string, title: string, pending: readonly Pending[], run: (l: Loaded, source: AssetSource, now: (id: string | null) => string | null) => Promise<T>): Promise<T | null> {
    const l = loaded.get(key)
    const source = places.get(split(key)[0])?.source
    if (!l || !source) {
      failed(title, new SourceError('offline', words.noPlace))
      return null
    }
    for (const p of pending) l.contents.begin(p)
    l.waiting++
    const turn = l.queue.then(() => run(l, source, id => (id === null ? null : l.renamed.get(id) ?? id)))
    l.queue = turn.catch(() => {})
    try {
      return await turn
    } catch (e) {
      for (const p of pending) l.contents.settle(p)
      failed(title, e)
      // Someone else may have been faster.
      soon(l)
      return null
    } finally {
      l.writes++
      if (!--l.waiting) l.renamed.clear()
    }
  }

  function remap(l: Loaded, from: string, entry: Entry) {
    const ids = l.contents.moved(from, entry)
    if (!ids.size) return
    for (const [old, now] of l.renamed) if (ids.has(now)) l.renamed.set(old, ids.get(now)!)
    for (const [old, now] of ids) l.renamed.set(old, now)
    if (l.key === openKey.value) {
      above = above.map(id => ids.get(id) ?? id)
      if (folder.value !== null) folder.value = ids.get(folder.value) ?? folder.value
    }
    for (const fn of idListeners) fn(l.key, ids)
  }

  /** With the `.meta` of each. Pairs first and side by side: a place that takes an even number of ids at once never parts them. */
  function withMetas(c: Contents, ids: readonly string[]): string[] {
    const paired: string[] = []
    const single: string[] = []
    for (const id of ids) {
      const meta = c.companion(id)
      if (meta) paired.push(id, meta.id)
      else single.push(id)
    }
    return [...new Set([...paired, ...single])]
  }

  /** All of them, or none: one after another where the place has nothing better, and back again when one fails. */
  async function renameTogether(l: Loaded, source: AssetSource, of: readonly { entry: string; name: string }[]): Promise<Entry[]> {
    if (of.length > 1 && source.renameAll) return source.renameAll(l.id, of)
    const before = of.map(o => l.contents.asRead(o.entry)?.name ?? '')
    const done: Entry[] = []
    try {
      for (const o of of) done.push(await source.rename(l.id, o.entry, o.name))
      return done
    } catch (e) {
      if (of.length < 2) throw e
      // Without an answer it may have happened all the same.
      const unsure = !(e instanceof SourceError) || e.kind === 'offline' || e.kind === 'unknown'
      try {
        for (const [i, o] of of.slice(0, done.length + (unsure ? 1 : 0)).entries()) if (before[i]) await source.rename(l.id, o.entry, before[i])
      } catch {
        throw new SourceError('unknown', words.apart(before[0]!, messageOf(e)))
      }
      throw e
    }
  }

  /** The renamed entry, or null (then a toast said why). */
  async function rename(key: string, id: string, name: string): Promise<Entry | null> {
    const c = loaded.get(key)?.contents
    const entry = c?.entry(id)
    if (!c || !entry) return null
    if (entry.name === name) return entry
    const title = words.renameFailed(entry.name)
    const meta = c.companion(id)
    const both = [{ id, name }, ...(meta ? [{ id: meta.id, name: name + META }] : [])]
    const ours = new Set(both.map(x => x.id))
    const there = both.map(x => c.named(entry.parent, x.name)).find(e => e && !ours.has(e.id))
    const problem = nameProblem(both.at(-1)!.name) ?? nameProblem(name) ?? (there ? words.taken(there.name) : null)
    if (problem) return refused(title, problem)
    const pending = both.map((x): Pending => ({ ids: new Set([x.id]), patch: { name: x.name } }))
    return change(key, title, pending, async (l, source, now) => {
      const at = both.map(x => ({ entry: now(x.id)!, name: x.name }))
      const done = await renameTogether(l, source, at)
      done.forEach((e, i) => remap(l, at[i]!.entry, e))
      pending.forEach((p, i) => l.contents.settle(p, [done[i]!]))
      return done[0]!
    })
  }

  /** Into another folder (null: to the top). Says whether it did. */
  async function move(key: string, ids: readonly string[], parent: string | null): Promise<boolean> {
    const c = loaded.get(key)?.contents
    if (!c) return false
    const chosen = c.outermost(ids).filter(id => c.entry(id)!.parent !== parent)
    if (!chosen.length) return true
    const title = words.moveFailed(chosen.length)
    const moving = withMetas(c, chosen)
    const names = new Set<string>()
    const taken = moving.map(id => c.entry(id)!.name).find((name) => {
      const lower = name.toLowerCase()
      return !!c.named(parent, name) || names.size === names.add(lower).size
    })
    const problem = parent !== null && c.subtree(moving).has(parent) ? words.intoItself : taken !== undefined ? words.taken(taken) : null
    if (problem) {
      refused(title, problem)
      return false
    }
    const pending: Pending = { ids: new Set(moving), patch: { parent } }
    return await change(key, title, [pending], async (l, source, now) => {
      const from = moving.map(id => now(id)!)
      const done = await source.move(l.id, from, now(parent))
      const known = new Set(done.map(e => e.id))
      // By path: the answers are in the order of the questions.
      from.forEach((id, i) => { if (!known.has(id) && done[i]) remap(l, id, done[i]) })
      l.contents.settle(pending, done)
      return true
    }) ?? false
  }

  /** Deletes them with what is in them; the toast can undo it where the place keeps what was deleted. */
  async function remove(key: string, ids: readonly string[]): Promise<boolean> {
    const c = loaded.get(key)?.contents
    if (!c) return false
    const going = c.outermost(ids)
    if (!going.length) return true
    const name = c.entry(going[0]!)!.name
    const all = withMetas(c, going)
    const metas = going.flatMap((id) => { const m = c.companion(id); return m ? [[id, m.id] as const] : [] })
    const pending: Pending = { ids: c.below(all), patch: null }
    return await change(key, words.deleteFailed(going.length), [pending], async (l, source, now) => {
      const from = all.map(id => now(id)!)
      const shown = going.map(id => now(id)!)
      if (source.bin) for (const [id, meta] of metas) wentWith.set(`${key}/${now(id)}`, now(meta)!)
      await source.delete(l.id, from)
      l.contents.settle(pending, [], from)
      if (source.bin) host.toast({ title: words.deleted(going.length, name), kind: 'info', action: { label: words.undo, run: () => void restore(key, shown) } })
      else host.toast({ title: words.trashed(going.length, name), kind: 'info' })
      return true
    }) ?? false
  }

  /** What was deleted from a collection and can come back; a `.meta` that went with what it is of is not listed, but comes along. */
  async function deleted(key: string): Promise<Deleted[]> {
    const bin = sourceOf(key)?.bin
    if (!bin) throw new SourceError('invalid', words.cloudOnly)
    const all = await bin.list(split(key)[1])
    const place = (d: Deleted, name: string) => `${d.at} ${d.parent ?? ''}/${name.toLowerCase()}`
    const owners = new Map(all.filter(d => ownerName(d.name) === null).map(d => [place(d, d.name), d]))
    return all.filter((d) => {
      const name = d.kind === 'file' ? ownerName(d.name) : null
      const owner = name === null ? undefined : owners.get(place(d, name))
      if (owner) wentWith.set(`${key}/${owner.id}`, d.id)
      return !owner
    })
  }

  /** What comes back may have a number in its name now, as another took it meanwhile: its `.meta` follows. */
  async function reunite(l: Loaded, source: AssetSource, entries: Entry[], metas: ReadonlyMap<string, string>): Promise<Entry[]> {
    const byId = new Map(entries.map(e => [e.id, e]))
    for (const [id, metaId] of metas) {
      const [owner, meta] = [byId.get(id), byId.get(metaId)]
      if (!owner || !meta || meta.name === owner.name + META) continue
      try {
        byId.set(metaId, await source.rename(l.id, metaId, owner.name + META))
      } catch (e) {
        failed(words.metaRestore(owner.name), e)
      }
    }
    return [...byId.values()]
  }

  /** Brings back what was deleted (`Deleted.id`). */
  async function restore(key: string, ids: readonly string[]): Promise<Entry[] | null> {
    // The toast can outlive its collection being among the last few.
    if (!loaded.has(key)) await load(key).catch(() => {})
    const metas = new Map(ids.flatMap((id) => { const m = wentWith.get(`${key}/${id}`); return m ? [[id, m] as const] : [] }))
    const paired = [...metas].flat()
    const back = await change(key, words.restoreFailed, [], async (l, source) => {
      if (!source.bin) throw new SourceError('invalid', words.cloudOnly)
      const entries = await reunite(l, source, await source.bin.restore(l.id, [...new Set([...paired, ...ids])]), metas)
      l.contents.apply(entries)
      for (const id of ids) wentWith.delete(`${key}/${id}`)
      return entries
    })
    // What was in a folder came back with it.
    const l = loaded.get(key)
    if (back && l) await pull(l).catch(() => {})
    return back
  }

  /** Makes a folder, or a path of them (`Props/Crates`): the last one, or null (then a toast said why). */
  async function createFolder(key: string, parent: string | null, path: string): Promise<Entry | null> {
    const c = loaded.get(key)?.contents
    const names = path.split('/').map(s => s.trim()).filter(Boolean)
    const there = names.length === 1 ? c?.named(parent, names[0]!) : null
    const problem = names.length ? names.map(nameProblem).find(Boolean) ?? (there ? words.taken(there.name) : null) : words.nameEmpty
    if (problem) return refused(words.folderFailed, problem)
    return change(key, words.folderFailed, [], async (l, source, now) => {
      const made = await source.folder(l.id, now(parent), names.join('/'))
      l.contents.apply(made)
      return made.at(-1) ?? null
    })
  }

  /** An earlier version again, as a new one. */
  async function restoreVersion(key: string, id: string, version: string): Promise<Entry | null> {
    return change(key, words.restoreFailed, [], async (l, source, now) => {
      if (!source.history) throw new SourceError('invalid', words.cloudOnly)
      const entry = await source.history.restore(l.id, now(id)!, version)
      l.contents.apply([entry])
      return entry
    })
  }

  function filesOf(key: string, entries: readonly Entry[]): SaveFile[] {
    const contents = loaded.get(key)?.contents
    return contents ? filesIn(contents, entries) : []
  }

  /** What a source answered elsewhere (an upload, a thumbnail that was made). */
  function apply(key: string, entries: readonly Entry[]) { loaded.get(key)?.contents.apply(entries) }

  /** What was found out here about one version of a file. */
  function amend(key: string, id: string, version: string, patch: Partial<Entry>) { loaded.get(key)?.contents.amend(id, version, patch) }

  /* ---- the collections themselves. These reject with a message: the dialog that asked shows it. */

  function mustHave(place: PlaceId): Place {
    const p = places.get(place)
    if (!p) throw new SourceError('offline', words.noPlace)
    return p
  }

  function keep(p: Place, c: Collection): Collection {
    p.collections = p.collections.some(x => x.id === c.id) ? p.collections.map(x => (x.id === c.id ? c : x)) : [...p.collections, c]
    published()
    return c
  }

  async function createCollection(place: PlaceId, of: Parameters<AssetSource['create']>[0]): Promise<Collection> {
    const p = mustHave(place)
    return keep(p, await p.source.create(of))
  }

  async function updateCollection(key: string, patch: Parameters<AssetSource['update']>[1]): Promise<Collection> {
    const [place, id] = split(key)
    const p = mustHave(place)
    return keep(p, await p.source.update(id, patch))
  }

  async function removeCollection(key: string, opts?: { files?: boolean }): Promise<void> {
    const [place, id] = split(key)
    const p = mustHave(place)
    await p.source.remove(id, opts)
    p.collections = p.collections.filter(c => c.id !== id)
    if (openKey.value === key) await open(null)
    forget(key)
    published()
  }

  return {
    places: placeStates,
    collections,
    reload,
    sourceOf,
    collectionOf,

    /** `keyOf` of the open collection. */
    openKey: openKey as Readonly<ShallowRef<string | null>>,
    /** The one open the last time. */
    lastKey: () => { const v = host.storage.get<unknown>(LAST); return typeof v === 'string' ? v : null },
    open,
    collection,
    contents,
    state,
    error,

    folder,
    trail,
    query,
    everywhere,
    kinds,
    sort,
    shown,

    load,
    /** Without loading it. */
    contentsOf: (key: string): Contents | null => (void loadedChanged.value, loaded.get(key)?.contents ?? null),
    rename,
    move,
    remove,
    restore,
    deleted,
    filesOf,
    createFolder,
    restoreVersion,
    apply,
    amend,
    /** Told when ids become others (a folder of this computer renamed): a selection follows. */
    onIds(fn: (key: string, ids: Map<string, string>) => void): () => void {
      idListeners.add(fn)
      return () => { idListeners.delete(fn) }
    },

    createCollection,
    updateCollection,
    removeCollection,

    dispose() {
      if (disposed) return
      disposed = true
      stopSources()
      stopFolder()
      stopSort()
      for (const id of [...places.keys()]) detach(id)
      idListeners.clear()
    },
  }
}
