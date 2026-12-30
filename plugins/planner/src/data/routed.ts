/**
 * The planner's sources together: this computer's, and a planner server's space when one is connected. Every
 * collection lives in one of them with all its items; the store sees one source.
 *
 * A collection's place is learned from where it was read or heard of; a new one goes where `place` said, or here.
 * Collections are never in two places at once: moving one copies it under new ids (`store.moveCollection`), so each
 * document's `seq` only ever comes from one source.
 */

import type { People } from '../model.ts'
import { SourceError, withMessage, type PlannerSource, type SourceDoc, type SourceOp, type SourcePlace, type SourceStatus } from './source.ts'
import { strings } from './strings.ts'

export const HERE = 'local'
export const SERVER = 'server'
export type PlaceId = typeof HERE | typeof SERVER

export interface Place extends SourcePlace { readonly id: PlaceId }

const ONLINE: SourceStatus = { online: true, readonly: false }
/** How long everything waits for the server's collections. Later ones come in when they are there. */
const PATIENCE_MS = 2500

export class RoutedSource implements PlannerSource {
  readonly label = 'Planner'
  private readonly local: PlannerSource
  private server: PlannerSource | null = null
  private readonly placeOf = new Map<string, PlaceId>()
  private readonly handlers = new Set<(docs: SourceDoc[]) => void>()
  private readonly resyncs = new Set<(reset?: boolean) => void>()
  private readonly statusHandlers = new Set<(status: SourceStatus) => void>()
  private readonly peopleHandlers = new Set<() => void>()
  private readonly unlisten: Array<() => void> = []
  private serverUnlisten: Array<() => void> = []
  /** The server's collections, read since it was connected: what says where a collection is. */
  private serverRead: Promise<void> | null = null
  /** The server's collections as last heard: shown while it cannot be reached, rather than taken from view. */
  private serverCollections = new Map<string, SourceDoc>()
  /** Whether they were read at all: if not (it was offline from the start), they are once it is back. */
  private serverLoaded = false
  private readonly patienceMs: number

  constructor(local: PlannerSource, options: { patienceMs?: number } = {}) {
    this.local = local
    this.patienceMs = options.patienceMs ?? PATIENCE_MS
    this.unlisten.push(
      local.subscribe(docs => this.heard(HERE, docs), reset => this.resyncAll(reset)),
      local.onStatus(() => this.statusChanged()),
    )
  }

  /* ---- places */

  places(): Place[] {
    const { local } = this
    const out: Place[] = [{ id: HERE, get label() { return local.label }, status: local.status() }]
    if (this.server) out.push({ id: SERVER, label: this.server.label, status: this.server.status(), key: this.server.key ?? this.server.label })
    return out
  }

  /** Where a collection lives: here unless the server said it has it. */
  placeOfCollection(collectionId: string): PlaceId {
    return this.placeOf.get(collectionId) ?? HERE
  }

  /** The next create of this collection goes there. */
  place(collectionId: string, place: string) {
    if (place === HERE || place === SERVER) this.placeOf.set(collectionId, place)
  }

  statusOf(collectionId: string): SourceStatus {
    return this.sourceOf(this.placeOfCollection(collectionId))?.status() ?? withMessage({ online: false, readonly: true }, () => strings.notConnected)
  }

  /* ---- people: only the server's collections have any */

  peopleOf(collectionId: string): People | null {
    return this.placeOfCollection(collectionId) === SERVER ? this.server?.peopleOf?.(collectionId) ?? null : null
  }

  refreshPeople(collectionId: string) {
    if (this.placeOfCollection(collectionId) === SERVER) this.server?.refreshPeople?.(collectionId)
  }

  onPeople(handler: () => void): () => void {
    this.peopleHandlers.add(handler)
    return () => { this.peopleHandlers.delete(handler) }
  }

  private peopleChanged() {
    for (const h of [...this.peopleHandlers]) h()
  }

  /**
   * Connects a server's space, or none. What was read from the one before goes from view; the store reads everything
   * again, the new server's collections with it.
   */
  setServer(server: PlannerSource | null) {
    const old = this.server
    if (old === server) return
    if (old) {
      this.serverUnlisten.forEach(u => u())
      this.serverUnlisten = []
      const gone = [...this.placeOf].filter(([, p]) => p === SERVER).map(([id]) => id)
      gone.forEach(id => this.placeOf.delete(id))
      old.dispose()
    }
    this.server = server
    this.serverRead = null
    this.serverCollections = new Map()
    this.serverLoaded = false
    if (server) {
      this.serverUnlisten.push(
        server.subscribe(docs => this.heard(SERVER, docs), reset => this.resyncAll(reset)),
        server.onStatus((s) => {
          this.statusChanged()
          // What was written while it was away comes on its stream; what was never read is read now.
          if (s.online && !this.serverLoaded) this.resyncAll()
        }),
        server.onPeople?.(() => this.peopleChanged()) ?? (() => {}),
      )
    }
    this.statusChanged()
    this.peopleChanged()
    this.resyncAll()
  }

  /* ---- PlannerSource */

  async loadCollections(): Promise<SourceDoc[]> {
    const server = this.server
    const [here, there] = await Promise.all([this.local.loadCollections(), server ? this.collectionsOf(server) : []])
    for (const d of here) if (!this.placeOf.has(d.id)) this.placeOf.set(d.id, HERE)
    return [...here, ...there]
  }

  /** The server's collections; those kept from before when it takes too long, so nothing here waits for it. */
  private async collectionsOf(server: PlannerSource): Promise<SourceDoc[]> {
    let read: SourceDoc[] | null = null
    const job = this.readServer(server).then((docs) => { read = docs })
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<true>((resolve) => { timer = setTimeout(() => resolve(true), this.patienceMs) })
    const waited = await Promise.race([job.catch(() => {}), late])
    clearTimeout(timer)
    if (read) return read
    if (!waited) return [...this.serverCollections.values()]
    if (!this.serverLoaded) {
      const kept = await server.keptCollections?.() ?? []
      if (this.server === server) this.learn(SERVER, kept)
    }
    if (read) return read
    const kept = this.server === server ? [...this.serverCollections.values()] : []
    // Those that are not listed any more were deleted meanwhile. After what is answered here has been taken.
    job.then(() => setTimeout(() => {
      if (this.server !== server) return
      const listed = new Set(read!.map(d => d.id))
      this.heard(SERVER, [...read!, ...kept.filter(d => !listed.has(d.id)).map(d => ({ ...d, data: null }))])
    }), () => {})
    return kept
  }

  async loadItems(collectionId: string, fresh = false): Promise<SourceDoc[]> {
    if (!this.placeOf.has(collectionId) && this.server) {
      // Not heard of yet: perhaps the server has it.
      await (this.serverRead ?? this.readServer(this.server).catch(() => []))
    }
    return this.need(this.placeOfCollection(collectionId)).loadItems(collectionId, fresh)
  }

  /** In order, one write per place. Not all or nothing across places: a change rarely spans two. */
  async write(ops: readonly SourceOp[], mutationId: string): Promise<SourceDoc[]> {
    const groups = new Map<PlaceId, SourceOp[]>()
    for (const op of ops) {
      const place = this.placeOfCollection(op.collectionId)
      let list = groups.get(place)
      if (!list) groups.set(place, (list = []))
      list.push(op)
    }
    const out: SourceDoc[] = []
    for (const [place, list] of groups) {
      const source = this.need(place)
      const docs = await source.write(list, groups.size > 1 ? `${mutationId}-${place}` : mutationId)
      if (this.sourceOf(place) === source) this.learn(place, docs)
      out.push(...docs)
    }
    return out
  }

  subscribe(handler: (docs: SourceDoc[]) => void, resync?: (reset?: boolean) => void): () => void {
    this.handlers.add(handler)
    if (resync) this.resyncs.add(resync)
    return () => {
      this.handlers.delete(handler)
      if (resync) this.resyncs.delete(resync)
    }
  }

  /** Online while every place is; read only when every place is. */
  status(): SourceStatus {
    const all = this.places().map(p => p.status)
    const off = all.find(s => !s.online)
    const writable = all.some(s => !s.readonly)
    if (!off && writable) return ONLINE
    const status = { online: !off, readonly: !writable, ...(off?.state ? { state: off.state } : {}) }
    return off?.message ? withMessage(status, () => off.message!) : status
  }

  onStatus(handler: (status: SourceStatus) => void): () => void {
    this.statusHandlers.add(handler)
    return () => { this.statusHandlers.delete(handler) }
  }

  dispose(): void {
    this.unlisten.forEach(u => u())
    this.serverUnlisten.forEach(u => u())
    this.server?.dispose()
    this.local.dispose()
    this.handlers.clear()
    this.resyncs.clear()
    this.statusHandlers.clear()
    this.peopleHandlers.clear()
  }

  /* ---- internals */

  private sourceOf(place: PlaceId): PlannerSource | null {
    return place === HERE ? this.local : this.server
  }

  private need(place: PlaceId): PlannerSource {
    const source = this.sourceOf(place)
    if (!source) throw new SourceError('offline', () => strings.notConnected)
    return source
  }

  private async readServer(server: PlannerSource): Promise<SourceDoc[]> {
    const job = server.loadCollections().then((docs) => {
      if (this.server === server) {
        this.serverCollections = new Map()
        this.learn(SERVER, docs)
        this.serverLoaded = true
      }
      return docs
    })
    this.serverRead = job.then(() => {}, () => {})
    return job
  }

  /** Collections the server has are there. */
  private learn(place: PlaceId, docs: readonly SourceDoc[]) {
    for (const d of docs) {
      if (d.kind !== 'collection') continue
      if (d.data) this.placeOf.set(d.id, place)
      if (place !== SERVER || (this.serverCollections.get(d.id)?.seq ?? -1) > d.seq) continue
      if (d.data) this.serverCollections.set(d.id, d)
      else this.serverCollections.delete(d.id)
    }
  }

  private heard(place: PlaceId, docs: SourceDoc[]) {
    if (place === SERVER && !this.server) return
    this.learn(place, docs)
    // A copy left behind in the other place (a move half done elsewhere) is not this collection.
    const mine = docs.filter(d => this.placeOfCollection(d.collectionId) === place || (d.kind === 'collection' && !this.placeOf.has(d.id)))
    if (mine.length) for (const h of [...this.handlers]) h(mine)
  }

  private resyncAll(reset = false) {
    for (const r of [...this.resyncs]) r(reset)
  }

  private statusChanged() {
    const s = this.status()
    for (const h of [...this.statusHandlers]) h(s)
  }
}
