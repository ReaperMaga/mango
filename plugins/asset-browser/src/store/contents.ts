/**
 * Everything in one collection, ready to be shown: which entry is in which folder, their order, a search over all of it. For 50 000
 * entries: plain maps, one ref that says something changed, and what is derived is made when asked for and patched after.
 */

import { shallowRef } from 'vue'
import type { Entry, Info, Kind } from '../model.ts'
import { parentOf } from '../data/paths.ts'
import { META, ownerName, pairs } from './companions.ts'
import { formatOf, kindOf } from './kinds.ts'
import { sortKey } from './names.ts'

export type SortBy = 'name' | 'size' | 'date' | 'kind'
export interface Sort { by: SortBy; down: boolean }
export interface Filter {
  sort?: Sort
  /** Only files of these kinds, and no folders. Empty or left out: everything. */
  kinds?: readonly Kind[]
}
/** `folder`: only what is somewhere below it. */
export interface Query extends Filter { folder?: string | null; limit?: number }
/** What is in a folder, all the way down. */
export interface Tally { files: number; folders: number; bytes: number }

/** A change made here that the source has not answered yet: it stays on top of whatever is read meanwhile. */
export interface Pending {
  readonly ids: Set<string>
  /** Null: gone. */
  readonly patch: Partial<Entry> | null
}

interface Row {
  entry: Entry
  key: string
  kind: Kind
  format: string
  /** Its path in lower case, for the search. Null: a folder above it has another name now. */
  path: string | null
  /** The `.meta` of something that is there (`companions.ts`): neither shown, counted nor found. */
  hidden: boolean
}

const BY_NAME: Sort = { by: 'name', down: false }
const KIND_ORDER: Record<Kind, number> = { model: 0, material: 1, image: 2, audio: 3, video: 4, text: 5, package: 6, other: 7 }
const folderFirst = (a: Row, b: Row) => (a.entry.kind === b.entry.kind ? 0 : a.entry.kind === 'folder' ? -1 : 1)
const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const byName = (a: Row, b: Row) => text(a.key, b.key) || text(a.entry.name, b.entry.name) || text(a.entry.id, b.entry.id)
const COMPARE: Record<SortBy, (a: Row, b: Row) => number> = {
  name: () => 0,
  size: (a, b) => a.entry.size - b.entry.size,
  date: (a, b) => a.entry.updatedAt - b.entry.updatedAt,
  kind: (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || text(a.format, b.format),
}

function comparer(sort: Sort) {
  const by = COMPARE[sort.by]
  const way = sort.down ? -1 : 1
  // Folders first and, among equals, by name: both whichever way it goes.
  return sort.by === 'name'
    ? (a: Row, b: Row) => folderFirst(a, b) || way * byName(a, b)
    : (a: Row, b: Row) => folderFirst(a, b) || way * by(a, b) || byName(a, b)
}

function sameInfo(a: Info | null, b: Info | null): boolean {
  return a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b))
}

function sameEntry(a: Entry, b: Entry): boolean {
  return a === b || (a.name === b.name && a.parent === b.parent && a.version === b.version && a.updatedAt === b.updatedAt && a.look === b.look
    && a.size === b.size && a.by === b.by && a.versions === b.versions && a.kind === b.kind && sameInfo(a.info, b.info))
}

export class Contents {
  /** Where the source stands with what is here. */
  seq = 0
  /** The place had more than it told. */
  more = false
  private readonly changed = shallowRef(0)
  /** As the source has it. `rows` is that with `pending` on top. */
  private truth = new Map<string, Entry>()
  private rows = new Map<string, Row>()
  private readonly inside = new Map<string | null, Set<string>>()
  /** What is in a folder by its name in lower case; several where the disk tells cases apart. */
  private readonly names = new Map<string | null, Map<string, string[]>>()
  private hidden = 0
  private pending: Pending[] = []
  private readonly orders = new Map<string, { rows: Row[]; stale: Set<string> }>()
  private tallies: Map<string | null, Tally> | null = null

  /* ---- reading. Each of these is followed by a `computed` or a template that uses it. */

  /** Grows with every change. */
  get version() { return this.changed.value }
  get size() { return void this.changed.value, this.rows.size - this.hidden }

  /** Of any id, a companion's too. */
  entry(id: string): Entry | null { return void this.changed.value, this.rows.get(id)?.entry ?? null }
  /** As the place has it, without a change that is still on its way there. */
  asRead(id: string): Entry | null { return this.truth.get(id) ?? null }
  all(): Entry[] { return void this.changed.value, Array.from(this.rows.values()).filter(r => !r.hidden).map(r => r.entry) }

  /** What is right in a folder (null: at the top). */
  children(folder: string | null, filter: Filter = {}): Entry[] {
    void this.changed.value
    const rows: Row[] = []
    const kinds = filter.kinds?.length ? filter.kinds : null
    for (const id of this.inside.get(folder) ?? []) {
      const row = this.rows.get(id)!
      if (row.hidden) continue
      if (!kinds || (row.entry.kind === 'file' && kinds.includes(row.kind))) rows.push(row)
    }
    return rows.sort(comparer(filter.sort ?? BY_NAME)).map(r => r.entry)
  }

  /** Every word of `words` has to be in the name, the extension or the path of the folders above. */
  search(words: string, query: Query = {}): Entry[] {
    void this.changed.value
    // The longest first: it rules out the most.
    const wanted = words.toLowerCase().split(/\s+/).filter(Boolean).sort((a, b) => b.length - a.length)
    const kinds = query.kinds?.length ? new Set(query.kinds) : null
    const folder = query.folder ? this.rows.get(query.folder) : null
    if (query.folder && !folder) return []
    const below = folder ? `${this.pathOfRow(folder)}/` : ''
    const limit = query.limit ?? Infinity
    const out: Entry[] = []
    const from = below.length
    next: for (const row of this.ordered(query.sort ?? BY_NAME)) {
      if (row.hidden) continue
      if (kinds && (row.entry.kind !== 'file' || !kinds.has(row.kind))) continue
      const path = row.path ?? this.pathOfRow(row)
      if (below && !path.startsWith(below)) continue
      for (const word of wanted) if (!path.includes(word, from)) continue next
      out.push(row.entry)
      if (out.length >= limit) break
    }
    return out
  }

  /** The folders from the top down to `id`, with itself. */
  trail(id: string | null): Entry[] {
    void this.changed.value
    const out: Entry[] = []
    for (let row = id === null ? undefined : this.rows.get(id); row && out.length < 100; row = row.entry.parent === null ? undefined : this.rows.get(row.entry.parent)) out.unshift(row.entry)
    return out
  }

  /** `Props/Crates` of a folder; empty for the top. */
  folderPath(id: string | null): string { return this.trail(id).map(e => e.name).join('/') }

  tally(folder: string | null): Tally {
    void this.changed.value
    if (!this.tallies) {
      const all = this.tallies = new Map<string | null, Tally>()
      const of = (id: string | null) => {
        let t = all.get(id)
        if (!t) all.set(id, t = { files: 0, folders: 0, bytes: 0 })
        return t
      }
      for (const { entry, hidden } of this.rows.values()) {
        if (hidden) continue
        for (let up = entry.parent, deep = 0; deep < 100; deep++) {
          const t = of(up)
          if (entry.kind === 'folder') t.folders++
          else { t.files++; t.bytes += entry.size }
          if (up === null) break
          up = this.rows.get(up)?.entry.parent ?? null
        }
      }
    }
    return this.tallies.get(folder) ?? { files: 0, folders: 0, bytes: 0 }
  }

  /** The entry of that name in a folder, whatever its case. */
  named(folder: string | null, name: string): Entry | null {
    void this.changed.value
    const there = this.at(folder, name.toLowerCase())
    return there.find(e => e.name === name) ?? there[0] ?? null
  }

  /** The `.meta` that belongs to an entry and goes where it goes. */
  companion(id: string): Entry | null {
    void this.changed.value
    const e = this.rows.get(id)?.entry
    return e ? this.pairsOf(e.parent, e.name.toLowerCase()).find(([owner]) => owner.id === id)?.[1] ?? null : null
  }
  /** What a `.meta` belongs to. */
  ownerOf(id: string): Entry | null {
    void this.changed.value
    const e = this.rows.get(id)?.entry
    const owner = e ? ownerName(e.name.toLowerCase()) : null
    return owner === null ? null : this.pairsOf(e!.parent, owner).find(([, meta]) => meta.id === id)?.[0] ?? null
  }
  isCompanion(id: string): boolean { return void this.changed.value, this.rows.get(id)?.hidden === true }

  /** These and everything in them that is shown. */
  subtree(ids: Iterable<string>): Set<string> {
    const out = this.below(ids)
    if (this.hidden) for (const id of out) if (this.rows.get(id)?.hidden) out.delete(id)
    return out
  }

  /** These and everything in them, with the companions there. */
  below(ids: Iterable<string>): Set<string> {
    const out = new Set<string>()
    const next = [...ids]
    while (next.length) {
      const id = next.pop()!
      if (out.has(id)) continue
      out.add(id)
      for (const child of this.inside.get(id) ?? []) next.push(child)
    }
    return out
  }

  /** Without those that are in a folder that is among them, and those that are gone. */
  outermost(ids: Iterable<string>): string[] {
    const all = new Set(ids)
    return [...all].filter(id => this.rows.has(id) && !this.trail(this.rows.get(id)!.entry.parent).some(e => all.has(e.id)))
  }

  /* ---- changing */

  /** Everything, read anew. Says whether that changed anything. */
  replace(entries: readonly Entry[], seq: number, more: boolean): boolean {
    this.seq = seq
    this.more = more
    const before = this.truth
    this.truth = new Map()
    const touched: string[] = []
    for (const e of entries) {
      const was = before.get(e.id)
      if (was && sameEntry(was, e)) this.truth.set(e.id, was)
      else {
        this.truth.set(e.id, e)
        touched.push(e.id)
      }
    }
    for (const id of before.keys()) if (!this.truth.has(id)) touched.push(id)
    return this.refresh(touched)
  }

  apply(entries: readonly Entry[], gone: readonly string[] = []): boolean {
    const touched: string[] = []
    // What was in a folder went along, whether the source says so or not.
    if (gone.length) for (const id of this.truthBelow(gone)) if (this.truth.delete(id)) touched.push(id)
    for (const e of entries) {
      const was = this.truth.get(e.id)
      if (was && sameEntry(was, e)) continue
      this.truth.set(e.id, e)
      touched.push(e.id)
    }
    return this.refresh(touched)
  }

  /** Something more about an entry as the source has it, while its content is still that version. */
  amend(id: string, version: string, patch: Partial<Entry>) {
    const e = this.truth.get(id)
    if (e?.version === version) this.apply([{ ...e, ...patch }])
  }

  begin(change: Pending) {
    this.pending.push(change)
    this.refresh([...change.ids])
  }

  /** The source answered: with what it made of it, or not at all and everything is as before. */
  settle(change: Pending, entries: readonly Entry[] = [], gone: readonly string[] = []) {
    this.pending = this.pending.filter(p => p !== change)
    this.apply(entries, gone)
    this.refresh([...change.ids])
  }

  /** Where ids are paths, a folder's new name changes those of everything in it. Old ids to new ones. */
  moved(from: string, entry: Entry): Map<string, string> {
    const ids = new Map<string, string>()
    if (from === entry.id) return ids
    ids.set(from, entry.id)
    const touched = [from, entry.id]
    this.truth.delete(from)
    this.truth.set(entry.id, entry)
    if (entry.kind === 'folder') {
      for (const [id, e] of [...this.truth]) {
        if (!id.startsWith(`${from}/`)) continue
        const now = entry.id + id.slice(from.length)
        ids.set(id, now)
        this.truth.delete(id)
        this.truth.set(now, { ...e, id: now, parent: parentOf(now) })
        touched.push(id, now)
      }
    }
    // What waits for the source is about the same entries.
    for (const p of this.pending) for (const [old, now] of ids) if (p.ids.delete(old)) p.ids.add(now)
    this.refresh(touched)
    return ids
  }

  private truthBelow(ids: readonly string[]): Set<string> {
    const out = new Set(ids)
    if (!ids.some(id => this.truth.get(id)?.kind === 'folder')) return out
    const inside = new Map<string, string[]>()
    for (const e of this.truth.values()) {
      if (e.parent === null) continue
      const there = inside.get(e.parent)
      if (there) there.push(e.id)
      else inside.set(e.parent, [e.id])
    }
    // A set can grow while it is walked.
    for (const id of out) for (const child of inside.get(id) ?? []) out.add(child)
    return out
  }

  /** Brings the rows of these entries in line with `truth` and `pending`. */
  private refresh(ids: readonly string[]): boolean {
    let any = false
    /** Names something came to or went from: who belongs to whom there may be another now. */
    const names: [string | null, string][] = []
    for (const id of ids) {
      let now: Entry | null = this.truth.get(id) ?? null
      for (const p of this.pending) {
        if (!now) break
        if (p.ids.has(id)) now = p.patch && { ...now, ...p.patch }
      }
      const row = this.rows.get(id)
      if (!now) {
        if (!row) continue
        this.rows.delete(id)
        this.inside.get(row.entry.parent)?.delete(id)
        if (row.hidden) this.hidden--
        names.push(this.unname(row.entry))
      } else if (!row) {
        this.rows.set(id, this.rowOf(now))
        this.put(now)
        names.push(this.name(now))
      } else if (row.entry === now) continue
      else {
        const was = row.entry
        // A new row: an order that still has the old one drops it.
        const next = this.rowOf(now, row)
        this.rows.set(id, next)
        if (was.name === now.name && was.parent === now.parent) next.hidden = row.hidden
        else {
          if (row.hidden) this.hidden--
          names.push(this.unname(was), this.name(now))
        }
        if (was.parent !== now.parent) {
          this.inside.get(was.parent)?.delete(id)
          this.put(now)
        }
        if (was.kind === 'folder' && next.path === null) this.forgetPaths(id)
      }
      any = true
      for (const order of this.orders.values()) order.stale.add(id)
    }
    if (any) {
      for (const [folder, name] of names) this.match(folder, name)
      this.tallies = null
      this.changed.value++
    }
    return any
  }

  private rowOf(entry: Entry, was?: Row): Row {
    if (was && was.entry.name === entry.name) return { ...was, entry, path: was.entry.parent === entry.parent ? was.path : null, hidden: false }
    const file = entry.kind === 'file'
    return { entry, key: sortKey(entry.name), kind: file ? kindOf(entry.name) : 'other', format: file ? formatOf(entry.name) : '', path: null, hidden: false }
  }

  private name(e: Entry): [string | null, string] {
    const lower = e.name.toLowerCase()
    let there = this.names.get(e.parent)
    if (!there) this.names.set(e.parent, there = new Map())
    const same = there.get(lower)
    if (same) same.push(e.id)
    else there.set(lower, [e.id])
    return [e.parent, lower]
  }

  private unname(e: Entry): [string | null, string] {
    const lower = e.name.toLowerCase()
    const there = this.names.get(e.parent)
    const same = there?.get(lower)?.filter(id => id !== e.id)
    if (same?.length) there!.set(lower, same)
    else there?.delete(lower)
    return [e.parent, lower]
  }

  private at(folder: string | null, lower: string): Entry[] {
    return this.names.get(folder)?.get(lower)?.map(id => this.rows.get(id)!.entry) ?? []
  }

  /** Those called `lower`, whatever their case, with their companions. */
  private pairsOf(folder: string | null, lower: string): [Entry, Entry][] {
    const metas = ownerName(lower + META) === null ? [] : this.at(folder, lower + META).filter(e => e.kind === 'file')
    return metas.length ? pairs(this.at(folder, lower), metas) : []
  }

  /** Hides the companions of what has this name, or shows a `.meta` of this name whose owner is not there. */
  private match(folder: string | null, lower: string) {
    const there = this.names.get(folder)
    const owner = ownerName(lower)
    for (const name of owner === null ? [lower] : [lower, owner]) {
      const metas = there?.get(name + META)
      if (!metas) continue
      const hidden = new Set(this.pairsOf(folder, name).map(([, meta]) => meta.id))
      for (const id of metas) {
        const row = this.rows.get(id)!
        if (row.hidden === hidden.has(id)) continue
        row.hidden = !row.hidden
        this.hidden += row.hidden ? 1 : -1
      }
    }
  }

  private put(e: Entry) {
    const there = this.inside.get(e.parent)
    if (there) there.add(e.id)
    else this.inside.set(e.parent, new Set([e.id]))
    // It may have come after what is in it.
    if (e.kind === 'folder') this.forgetPaths(e.id)
  }

  private forgetPaths(folder: string) {
    if (!this.inside.get(folder)?.size) return
    for (const id of this.below([folder])) {
      const row = this.rows.get(id)
      if (row) row.path = null
    }
  }

  private pathOfRow(row: Row, deep = 0): string {
    if (row.path !== null) return row.path
    const parent = row.entry.parent === null || deep > 100 ? undefined : this.rows.get(row.entry.parent)
    const name = row.entry.name.toLowerCase()
    return row.path = parent ? `${this.pathOfRow(parent, deep + 1)}/${name}` : name
  }

  /** All rows in this order. Kept: after a change, almost sorted, sorting it again is quick. */
  private ordered(sort: Sort): Row[] {
    const key = `${sort.by} ${sort.down}`
    const kept = this.orders.get(key)
    if (kept && !kept.stale.size) return kept.rows
    let rows: Row[]
    if (kept) {
      rows = kept.rows.filter(r => !kept.stale.has(r.entry.id))
      for (const id of kept.stale) {
        const row = this.rows.get(id)
        if (row) rows.push(row)
      }
    } else rows = [...this.rows.values()]
    rows.sort(comparer(sort))
    // One order beside the one by name: people switch between few.
    if (!kept && this.orders.size >= 3) this.orders.delete(this.orders.keys().next().value!)
    this.orders.set(key, { rows, stale: new Set() })
    return rows
  }
}
