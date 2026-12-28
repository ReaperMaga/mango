/** Stand-ins the Asset Browser's tests share: a place in memory that can be told to fail or to wait, and a host. */
import type { AssetSource, SourceEvent, SourceStatus, Transfer, UploadFile } from '../plugins/asset-browser/src/data/source.ts'
import { SourceError } from '../plugins/asset-browser/src/data/source.ts'
import type { Access, Collection, Entry, Exists, PlaceId } from '../plugins/asset-browser/src/model.ts'
import { numbered } from '../plugins/asset-browser/src/data/paths.ts'

export const tick = (ms = 0) => new Promise(r => setTimeout(r, ms))
export async function until(what: () => unknown, ms = 5000) {
  const end = Date.now() + ms
  while (!what()) {
    if (Date.now() > end) throw new Error(`Waited too long: ${what}`)
    await tick(2)
  }
}

export function entry(id: string, over: Partial<Entry> = {}): Entry {
  return { id, kind: 'file', parent: null, name: id, updatedAt: 1, size: 10, version: 'v1', by: 'Ana', look: 'none', info: null, versions: 1, ...over }
}
export const folder = (id: string, parent: string | null = null, name = id) => entry(id, { kind: 'folder', parent, name, size: 0, version: '', versions: 0 })

export function upload(name: string, content: string | Uint8Array<ArrayBuffer>, over: Partial<UploadFile> = {}): UploadFile {
  const blob = new Blob([content])
  return { name, folder: '', size: blob.size, slice: async (at, length) => blob.slice(at, at + length), ...over }
}

export class MemorySource implements AssetSource {
  place: PlaceId = 'cloud'
  online: SourceStatus = { online: true, message: null }
  access: Access = 'edit'
  entriesOf = new Map<string, Map<string, Entry>>()
  log: { seq: number; id: string; collection: string }[] = []
  seq = 1
  asked: string[] = []
  /** The next call of a name fails, or waits for `gate`. */
  fail = new Map<string, SourceError>()
  gates = new Map<string, Promise<void>>()
  listeners = new Set<(e: SourceEvent) => void>()
  blobs = new Map<string, Blob>()
  pictures = new Map<string, Blob>()
  looks: { entry: Entry; look: unknown }[] = []
  going = 0
  most = 0
  private bins = new Map<string, Entry[]>()
  private next = 1

  constructor(collections: Record<string, Entry[]>) {
    for (const [id, list] of Object.entries(collections)) this.entriesOf.set(id, new Map(list.map(e => [e.id, e])))
  }

  async enter(name: string) {
    this.asked.push(name)
    const e = this.fail.get(name)
    this.fail.delete(name)
    const gate = this.gates.get(name)
    if (gate) await gate
    else await tick()
    if (e) throw e
  }

  put(collection: string, e: Entry) {
    this.entriesOf.get(collection)!.set(e.id, e)
    this.log.push({ seq: ++this.seq, id: e.id, collection })
    return e
  }
  drop(collection: string, id: string) {
    this.entriesOf.get(collection)!.delete(id)
    this.log.push({ seq: ++this.seq, id, collection })
  }
  tell(e: SourceEvent) { for (const fn of [...this.listeners]) fn(e) }

  status() { return this.online }
  listen(fn: (e: SourceEvent) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  dispose() {}
  async collections(): Promise<Collection[]> {
    await this.enter('collections')
    return [...this.entriesOf.keys()].map(id => ({ id, place: this.place, name: id, description: '', access: this.access, everyone: null, people: 0, files: 0, bytes: 0, seq: this.seq }))
  }
  async create(of: { name: string }) { this.entriesOf.set(of.name, new Map()); return (await this.collections()).find(c => c.id === of.name)! }
  async update(id: string, patch: { name?: string }) { return { ...(await this.collections()).find(c => c.id === id)!, ...patch } as Collection }
  async remove(id: string) { this.entriesOf.delete(id) }

  async entries(id: string) {
    const seq = this.seq
    const entries = [...(this.entriesOf.get(id)?.values() ?? [])]
    await this.enter('entries')
    if (!this.entriesOf.has(id)) throw new SourceError('gone', 'No such collection.')
    return { entries, seq, more: false }
  }
  async changes(id: string, since: number) {
    await this.enter('changes')
    const ids = new Set(this.log.filter(l => l.seq > since && l.collection === id).map(l => l.id))
    const all = this.entriesOf.get(id)!
    return { seq: this.seq, entries: [...ids].flatMap(i => all.get(i) ?? []), gone: [...ids].filter(i => !all.has(i)) }
  }

  async folder(id: string, parent: string | null, path: string) {
    await this.enter('folder')
    return path.split('/').map((name) => {
      const there = [...this.entriesOf.get(id)!.values()].find(e => e.parent === parent && e.name.toLowerCase() === name.toLowerCase())
      const e = there ?? this.put(id, folder(`f${this.next++}`, parent, name))
      parent = e.id
      return e
    })
  }
  async rename(id: string, e: string, name: string) { await this.enter('rename'); return this.put(id, { ...this.entriesOf.get(id)!.get(e)!, name }) }
  async move(id: string, ids: string[], parent: string | null) { await this.enter('move'); return ids.map(i => this.put(id, { ...this.entriesOf.get(id)!.get(i)!, parent })) }
  async delete(id: string, ids: string[]) {
    await this.enter('delete')
    const all = this.entriesOf.get(id)!
    for (const i of ids) {
      const going = [all.get(i)!]
      for (const g of going) going.push(...[...all.values()].filter(e => e.parent === g.id))
      this.bins.set(i, going)
      for (const g of going) this.drop(id, g.id)
    }
  }
  bin: AssetSource['bin'] = {
    list: async () => [],
    restore: async (id, ids) => {
      await this.enter('restore')
      return ids.map(i => this.bins.get(i)!.map(e => this.put(id, e))[0]!)
    },
  }

  async upload(id: string, parent: string | null, file: UploadFile, exists: Exists, t: Transfer = {}) {
    this.most = Math.max(this.most, ++this.going)
    try {
      t.progress?.(Math.floor(file.size / 2), file.size)
      await Promise.race([this.enter('upload'), new Promise((_, no) => t.signal?.addEventListener('abort', () => no(new SourceError('cancelled', ''))))])
      const all = [...this.entriesOf.get(id)!.values()]
      const there = all.find(e => e.parent === parent && e.name === file.name)
      if (there && exists === 'replace') return this.put(id, { ...there, version: `v${this.next++}`, size: file.size })
      return this.put(id, entry(`u${this.next++}`, { parent, name: there ? numbered(file.name, 2) : file.name, size: file.size }))
    } finally {
      this.going--
    }
  }
  async read(_id: string, e: Entry, t: Transfer & { version?: string } = {}) {
    t.progress?.(1, e.size)
    await Promise.race([this.enter(`read ${e.id}`), new Promise((_, no) => t.signal?.addEventListener('abort', () => { this.asked.push(`abort ${e.id}`); no(new SourceError('cancelled', '')) }))])
    return this.blobs.get(e.id) ?? new Blob([e.name])
  }
  async part(_id: string, e: Entry, at: number, length: number) { return (this.blobs.get(e.id) ?? new Blob([e.name])).slice(at, at + length) }
  async thumbs(_id: string, entries: Entry[]) {
    await this.enter(`thumbs ${entries.map(e => e.id).join(',')}`)
    return new Map(entries.flatMap((e) => { const p = this.pictures.get(e.id); return p ? [[e.id, p] as const] : [] }))
  }
  /** The ids of a Unity project, by the entries of the `.meta` files they are in. */
  ids = new Map<string, string>()
  async guids(id: string, guids: readonly string[]) {
    await this.enter(`guids ${guids.length}`)
    const found = new Map<string, string[]>()
    for (const [meta, guid] of this.ids) if (guids.includes(guid) && this.entriesOf.get(id)!.has(meta)) found.set(guid, [...found.get(guid) ?? [], meta])
    return found
  }
  async look(_id: string, e: Entry, look: unknown) { await this.enter('look'); this.looks.push({ entry: e, look }) }
  history = null
  people = null
}

export function fakeHost() {
  const kept = new Map<string, unknown>()
  const toasts: { title: string; body?: string; kind?: string; action?: { label: string; run: () => void } }[] = []
  return {
    kept,
    toasts,
    storage: { get: <T>(k: string) => kept.get(k) as T | undefined, set: (k: string, v: unknown) => { kept.set(k, v) } },
    toast: (t: (typeof toasts)[number]) => { toasts.push(t) },
    log() {},
  }
}
