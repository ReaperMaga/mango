/**
 * A tile's picture. Tiles that come into view ask and those that leave withdraw; what is asked for is fetched together, the newest
 * first. A file nobody looked into yet gets its picture made here, one at a time, and everyone else gets that one.
 */

import { shallowRef, type ShallowRef } from 'vue'
import type { AssetHost } from '../host.ts'
import { canEdit, type Collection, type Entry, type Info } from '../model.ts'
import { SourceError, type AssetSource } from '../data/source.ts'
import type { Viewer } from '../viewer/types.ts'
import type { ContentCache } from './content.ts'
import { formatOf, kindOf } from './kinds.ts'
import { words } from './words.ts'

const MIB = 1024 * 1024

export interface Thumb {
  /** For an `<img>`; null while there is none, and for a file that has none. Good until `release`. */
  readonly url: Readonly<ShallowRef<string | null>>
  /** What was found out about it here, also when it could not be saved. */
  readonly info: Readonly<ShallowRef<Info | null>>
  /** On its way: a tile can wait a moment before it shows the icon of its kind. */
  readonly busy: Readonly<ShallowRef<boolean>>
  release(): void
}

export interface Thumbs {
  /** For the version the entry has now: another one is asked for anew. Call `release` when the tile leaves the view. */
  ask(key: string, entry: Entry): Thumb
  /** Nothing is made while something is being opened. Counts: as many `resume` as `pause`. */
  pause(): void
  resume(): void
  dispose(): void
}

export interface ThumbsOptions {
  host: Pick<AssetHost, 'viewer' | 'log'>
  sourceOf(key: string): AssetSource | null
  collectionOf(key: string): Collection | null
  amend(key: string, id: string, version: string, patch: Partial<Entry>): void
  content: Pick<ContentCache, 'read' | 'neighbourOf' | 'guids'>
  gatherMs?: number
  batch?: number
  /** Pictures kept, beside those on screen. */
  keep?: number
  retryMs?: number
  /** How often one that lacks files is looked at for them. */
  lackMs?: number
  /** One that takes longer to make counts as failed. */
  lookMs?: number
  urls?: { create(blob: Blob): string; revoke(url: string): void }
  /** The page is in view (the document's own word). */
  visible?: { now(): boolean; listen(fn: () => void): () => void }
}

interface Slot {
  id: string
  key: string
  entry: Entry
  tiles: number
  /** Grows: the latest asked is served first. */
  asked: number
  url: ShallowRef<string | null>
  info: ShallowRef<Info | null>
  busy: ShallowRef<boolean>
  /** `ready`: nothing more to do, with or without a picture. */
  state: 'fetch' | 'fetching' | 'make' | 'making' | 'ready' | 'later'
  tries: number
  /** Being looked at for what it lacks, and how much of that was there the last time. */
  watched: boolean
  came: number
  /** What it lacked when it was last made again: the same once more, and it is left at that. */
  remade: string
}

const pageVisible = {
  now: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
  listen(fn: () => void) {
    if (typeof document === 'undefined') return () => {}
    document.addEventListener('visibilitychange', fn)
    return () => document.removeEventListener('visibilitychange', fn)
  },
}

/** Whether it is looked into without being asked to: for the picture of a picture or a model, for the length of a sound. Not a huge one. */
export function canMake(entry: Entry): boolean {
  if (entry.kind !== 'file' || entry.look !== 'none' || entry.info?.failed || !entry.size) return false
  const kind = kindOf(entry.name)
  return (kind === 'image' && entry.size <= 60 * MIB) || (kind === 'model' && entry.size <= (formatOf(entry.name) === 'prefab' ? 20 : 80) * MIB) || (kind === 'material' && entry.size <= MIB) || (kind === 'audio' && entry.size <= 8 * MIB)
}

export function createThumbs(options: ThumbsOptions): Thumbs {
  const { host } = options
  const gatherMs = options.gatherMs ?? 30
  const batch = Math.min(64, options.batch ?? 64)
  const keep = options.keep ?? 600
  const retryMs = options.retryMs ?? 3000
  const lookMs = options.lookMs ?? 60_000
  const lackMs = options.lackMs ?? 5000
  const urls = options.urls ?? { create: (b: Blob) => URL.createObjectURL(b), revoke: (u: string) => URL.revokeObjectURL(u) }
  const visible = options.visible ?? pageVisible

  /** In the order they were last on screen: the first to go are at the front. */
  const slots = new Map<string, Slot>()
  /** What could not be opened, so that it is not tried again when it could not be saved either. */
  const failures = new Map<string, Info>()
  const timers = new Set<ReturnType<typeof setTimeout>>()
  let gathering = false
  let fetching = 0
  let making: { slot: Slot; abort: AbortController } | null = null
  let paused = 0
  let clock = 0
  let disposed = false
  const stopVisible = visible.listen(() => make())

  function later(ms: number, fn: () => void) {
    const t = setTimeout(() => { timers.delete(t); if (!disposed) fn() }, ms)
    timers.add(t)
  }

  const newest = (state: Slot['state']) => [...slots.values()].filter(s => s.state === state && s.tiles > 0).sort((a, b) => b.asked - a.asked)

  const lacksOf = (slot: Slot) => (slot.info.value ?? slot.entry.info)?.lacks ?? []

  function settle(slot: Slot, state: Slot['state']) {
    slot.state = state
    slot.busy.value = state !== 'ready' && state !== 'later'
    if (state === 'ready') void watch(slot)
  }

  /**
   * A prefab whose materials were not here yet when its picture was made: it is made again once they are. While they are still
   * coming in (an upload), it waits until no more came since the last look.
   */
  async function watch(slot: Slot) {
    const lacks = lacksOf(slot)
    const all = lacks.join()
    if (slot.watched || !lacks.length || slot.remade === all || !slot.tiles) return
    slot.watched = true
    const came = await options.content.guids.there(slot.key, lacks).catch(() => 0)
    slot.watched = false
    if (disposed || slots.get(slot.id) !== slot || slot.state !== 'ready') return
    if (came === lacks.length || (came && came === slot.came)) {
      slot.came = 0
      slot.remade = all
      settle(slot, 'make')
      return make()
    }
    slot.came = came
    if (slot.tiles) {
      slot.watched = true
      later(lackMs, () => {
        slot.watched = false
        void watch(slot)
      })
    }
  }

  function show(slot: Slot, blob: Blob) {
    // It may have been let go meanwhile.
    if (slots.get(slot.id) !== slot || disposed) return
    if (slot.url.value) urls.revoke(slot.url.value)
    slot.url.value = urls.create(blob)
  }

  function trim() {
    let idle = 0
    for (const s of slots.values()) if (!s.tiles) idle++
    if (idle <= keep) return
    for (const [id, s] of slots) {
      if (s.tiles) continue
      slots.delete(id)
      if (s.url.value) urls.revoke(s.url.value)
      s.url.value = null
      if (--idle <= keep) break
    }
  }

  function gather() {
    if (gathering) return
    gathering = true
    later(gatherMs, () => {
      gathering = false
      fetch()
    })
  }

  function fetch() {
    // Two at once: while one is on its way the person scrolls on, and what they see now goes next.
    while (fetching < 2) {
      const waiting = newest('fetch')
      const key = waiting[0]?.key
      if (key === undefined) return
      const group = waiting.filter(s => s.key === key).slice(0, batch)
      for (const s of group) settle(s, 'fetching')
      fetching++
      void fetchGroup(key, group).finally(() => {
        fetching--
        if (!disposed) fetch()
      })
    }
  }

  async function fetchGroup(key: string, group: Slot[]) {
    try {
      const source = options.sourceOf(key)
      if (!source) throw new SourceError('offline', words.noPlace)
      const got = await source.thumbs(key.slice(key.indexOf(':') + 1), group.map(s => s.entry))
      for (const s of group) {
        const blob = got.get(s.entry.id)
        if (blob) show(s, blob)
        settle(s, 'ready')
      }
    } catch (e) {
      host.log('Fetching thumbnails', e)
      for (const s of group) again(s, 'fetch')
    }
  }

  /** The place cannot be reached: tried again while a tile still waits for it, or when the next one asks. */
  function again(slot: Slot, state: 'fetch' | 'make') {
    settle(slot, 'later')
    if (disposed) return
    later(Math.min(60_000, retryMs * 2 ** slot.tries++), () => {
      if (slot.state !== 'later' || slots.get(slot.id) !== slot) return
      settle(slot, state)
      if (state === 'fetch') gather()
      else make()
    })
  }

  function make() {
    if (making || paused || disposed || !visible.now()) return
    const slot = newest('make')[0]
    if (!slot) return
    const abort = new AbortController()
    making = { slot, abort }
    settle(slot, 'making')
    void look(slot, abort).finally(() => {
      making = null
      make()
    })
  }

  async function look(slot: Slot, abort: AbortController) {
    const { key, entry } = slot
    let slow = false
    let timer: ReturnType<typeof setTimeout> | undefined
    /** A viewer that does not listen to the signal must not hold up all the others. */
    const ended = new Promise<never>((_, fail) => abort.signal.addEventListener('abort', () => fail(new SourceError('cancelled', words.cancelled)), { once: true }))
    ended.catch(() => {})
    let made: { info: Info; thumb: Blob | null }
    let viewer: Viewer
    try {
      viewer = await Promise.race([host.viewer(), ended])
    } catch (e) {
      // That says nothing about the file.
      if (abort.signal.aborted) return void (slots.get(slot.id) === slot && settle(slot, 'make'))
      host.log('Loading the viewer', e)
      return again(slot, 'make')
    }
    try {
      const blob = await options.content.read(key, entry, { signal: abort.signal })
      timer = setTimeout(() => { slow = true; abort.abort() }, lookMs)
      made = await Promise.race([viewer.look({ name: entry.name, blob, neighbour: options.content.neighbourOf(key, entry, abort.signal) }, abort.signal), ended])
    } catch (e) {
      if (abort.signal.aborted && !slow) {
        // Something is being opened, or the tile left: its turn comes again.
        if (slots.get(slot.id) === slot) settle(slot, 'make')
        return
      }
      if (!slow && e instanceof SourceError) return again(slot, 'make')
      host.log(`No thumbnail of ${entry.name}`, e)
      const why = slow ? words.lookSlow : e instanceof Error && e.message ? e.message : words.lookFailed
      made = { info: { failed: why.slice(0, 200) }, thumb: null }
      failures.set(slot.id, made.info)
    } finally {
      clearTimeout(timer)
    }
    if (disposed) return
    slot.info.value = made.info
    if (made.thumb) show(slot, made.thumb)
    settle(slot, 'ready')

    const source = options.sourceOf(key)
    const collection = options.collectionOf(key)
    let saved = false
    if (source && collection && canEdit(collection)) {
      try {
        await source.look(key.slice(key.indexOf(':') + 1), entry, made)
        saved = true
      } catch (e) {
        host.log(`Saving the thumbnail of ${entry.name}`, e)
      }
    }
    // `look` says what the place has: without it, whoever looks next makes it again.
    options.amend(key, entry.id, entry.version, { info: made.info, look: !saved ? 'none' : made.thumb ? 'thumb' : 'info' })
  }

  function ask(key: string, entry: Entry): Thumb {
    const id = `${key}/${entry.id}@${entry.version}`
    let slot = slots.get(id)
    if (slot) slots.delete(id)
    else {
      const failed = failures.get(id)
      slot = { id, key, entry, tiles: 0, asked: 0, url: shallowRef(null), info: shallowRef(failed ?? null), busy: shallowRef(false), state: 'ready', tries: 0, watched: false, came: 0, remade: '' }
      if (entry.look === 'thumb') settle(slot, 'fetch')
      else if (canMake(entry) && !failed) settle(slot, 'make')
    }
    slots.set(id, slot)
    slot.tiles++
    slot.asked = ++clock
    // Someone else made one since.
    if (entry.look === 'thumb' && !slot.url.value && slot.entry.look !== 'thumb' && slot.state !== 'making') settle(slot, 'fetch')
    // Or made it again, with more of what it lacked.
    else if (entry.look === 'thumb' && slot.state === 'ready' && (entry.info?.lacks?.length ?? 0) < lacksOf(slot).length) {
      slot.info.value = null
      settle(slot, 'fetch')
    }
    slot.entry = entry
    if (slot.state === 'fetch') gather()
    // Not in the middle of a scroll: what is still on screen a moment later.
    else if (slot.state === 'make') later(gatherMs, make)
    else if (slot.state === 'ready') void watch(slot)

    const s = slot
    let released = false
    return {
      url: s.url,
      info: s.info,
      busy: s.busy,
      release() {
        if (released) return
        released = true
        s.tiles--
        if (s.tiles) return
        if (slots.get(id) === s) {
          slots.delete(id)
          slots.set(id, s)
        }
        if (making?.slot === s) making.abort.abort()
        trim()
      },
    }
  }

  return {
    ask,
    pause() {
      paused++
      making?.abort.abort()
    },
    resume() {
      paused = Math.max(0, paused - 1)
      make()
    },
    dispose() {
      disposed = true
      stopVisible()
      making?.abort.abort()
      for (const t of timers) clearTimeout(t)
      timers.clear()
      for (const s of slots.values()) if (s.url.value) urls.revoke(s.url.value)
      slots.clear()
    },
  }
}
