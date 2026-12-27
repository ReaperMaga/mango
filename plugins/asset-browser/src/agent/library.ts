/**
 * The collections as agents use them, whether or not a tab was ever opened. It reads what is in them for itself: the store keeps
 * only the few a person looked at last, and a search over all of them must not push those out.
 */

import { keyOf, type Collection, type Entry } from '../model.ts'
import type { AssetSource } from '../data/source.ts'
import { wait } from '../data/shape.ts'
import type { PlaceState } from '../store/collections.ts'
import { Contents } from '../store/contents.ts'
import { words } from '../store/words.ts'
import { plain } from './facts.ts'

/** What is used of the store. */
export interface LibraryStore {
  readonly places: { readonly value: readonly PlaceState[] }
  readonly collections: { readonly value: readonly Collection[] }
  reload(): Promise<void>
  sourceOf(key: string): AssetSource | null
}

export interface LibraryOptions {
  /** How long what was read counts as current. */
  freshMs?: number
  /** What nobody asked for this long is let go. */
  keepMs?: number
  /** How long a Mango Cloud gets to answer before the others are shown without it. */
  connectMs?: number
}

/** A file or folder an agent named. */
export interface Found { ref: string; key: string; collection: Collection; contents: Contents; entry: Entry }

interface Kept { contents: Contents; ready: boolean; at: number; used: number; reading: Promise<void> | null }

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

export class Library {
  private readonly store: LibraryStore
  private readonly freshMs: number
  private readonly keepMs: number
  private readonly connectMs: number
  private readonly kept = new Map<string, Kept>()
  private listed = -Infinity

  constructor(store: LibraryStore, options: LibraryOptions = {}) {
    this.store = store
    this.freshMs = options.freshMs ?? 3000
    this.keepMs = options.keepMs ?? 10 * 60_000
    this.connectMs = options.connectMs ?? 10_000
  }

  /** All of them now, and why some may be missing. */
  async collections(signal?: AbortSignal): Promise<{ all: readonly Collection[]; problems: string[] }> {
    const settled = (p: PlaceState) => !p.loading && (p.ready || !!p.error || (!p.online && p.message !== words.connecting))
    const until = Date.now() + this.connectMs
    while (!this.store.places.value.every(settled) && Date.now() < until) await wait(50, signal)
    if (Date.now() - this.listed > this.freshMs) {
      await this.store.reload()
      this.listed = Date.now()
    }
    const problems = this.store.places.value
      .filter(p => p.error || !p.online || !p.ready)
      .map(p => `${p.id === 'cloud' ? 'The collections on Mango Cloud' : 'The collections on this computer'} cannot be read now: ${plain(p.error ?? p.message ?? words.slow)}`)
    return { all: this.store.collections.value, problems }
  }

  /** `cloud:col_19ef48cd6bf6`, `local:3fa85f64`: short, and the same as long as the collection is there. */
  handleOf(c: Collection): string {
    const brief = c.id.length > 20 ? c.id.slice(0, 8) : c.id
    const alone = !this.store.collections.value.some(o => o.place === c.place && o.id !== c.id && o.id.startsWith(brief))
    return `${c.place}:${alone ? brief : c.id}`
  }

  /** The collections an agent means by a handle or a name. */
  named(all: readonly Collection[], name: string): Collection[] {
    const wanted = name.trim().replace(/\/+$/, '').toLowerCase()
    const byHandle = all.filter(c => keyOf(c).toLowerCase() === wanted || this.handleOf(c).toLowerCase() === wanted)
    return byHandle.length ? byHandle : all.filter(c => c.name.trim().toLowerCase() === wanted)
  }

  refOf(c: Collection, contents: Contents, entry: Entry): string {
    return `${this.handleOf(c)}/${plain(contents.folderPath(entry.id), 2000)}`
  }

  /** What is in one, as it is now or was a moment ago. */
  async contents(c: Collection): Promise<Contents> {
    const key = keyOf(c)
    const now = Date.now()
    for (const [k, other] of this.kept) if (now - other.used > this.keepMs && !other.reading) this.kept.delete(k)
    let kept = this.kept.get(key)
    if (!kept) this.kept.set(key, kept = { contents: new Contents(), ready: false, at: -Infinity, used: now, reading: null })
    kept.used = now
    if (!kept.ready || now - kept.at > this.freshMs) await (kept.reading ??= this.read(key, c.id, kept).finally(() => { kept.reading = null }))
    return kept.contents
  }

  private async read(key: string, id: string, kept: Kept) {
    const source = this.store.sourceOf(key)
    if (!source) throw new Error(words.noPlace)
    const news = kept.ready ? await source.changes(id, kept.contents.seq) : null
    if (news) {
      kept.contents.apply(news.entries, news.gone)
      kept.contents.seq = Math.max(kept.contents.seq, news.seq)
    } else {
      const all = await source.entries(id)
      kept.contents.replace(all.entries, all.seq, all.more)
    }
    kept.ready = true
    kept.at = Date.now()
  }

  /** What was read of one, for looking up what a model names. */
  contentsNow(key: string): Contents | null { return this.kept.get(key)?.contents ?? null }

  /** What `folder` is in a collection; undefined when it is not there. */
  folder(contents: Contents, path: string): Entry | null | undefined {
    const parts = path.split('/').map(p => p.trim()).filter(p => p && p !== '.')
    if (!parts.length) return null
    const entry = this.at(contents, parts.join('/'))
    return entry?.kind === 'folder' ? entry : undefined
  }

  private at(contents: Contents, path: string): Entry | null {
    // On this computer a path is the id, and two names may differ in their case alone.
    const direct = contents.entry(path)
    if (direct && contents.folderPath(direct.id) === path) return direct
    let entry: Entry | null = null
    for (const part of path.split('/')) {
      entry = contents.named(entry?.id ?? null, part)
      if (!entry) return null
    }
    return entry
  }

  /** The file or folder of a reference that `refOf` made. Rejects with what to do instead. */
  async find(ref: string, signal?: AbortSignal): Promise<Found> {
    const said = plain(ref, 200)
    const m = /^((?:cloud|local):[^/]+)\/(.+?)\/*$/.exec(ref.trim())
    if (!m) throw new Error(`"${said}" is not a reference. Use the ones search_assets answers, like local:3fa85f64/Props/crate.glb.`)
    const { all, problems } = await this.collections(signal)
    const [collection] = this.named(all, m[1]!)
    if (!collection) throw new Error([`${m[1]} is not among the person's collections.`, ...problems].join(' '))
    let contents: Contents
    try {
      contents = await this.contents(collection)
    } catch (e) {
      throw new Error(`"${plain(collection.name)}" cannot be read now: ${plain(messageOf(e))}`)
    }
    const entry = this.at(contents, m[2]!)
    if (!entry) throw new Error(`There is no "${plain(m[2]!, 200)}" in "${plain(collection.name)}" any more.`)
    return { ref: this.refOf(collection, contents, entry), key: keyOf(collection), collection, contents, entry }
  }
}
