/**
 * The planner's state, made once per activation: reactive to read, and the only way to change anything.
 *
 * Every change is a list of source operations. It shows at once (an overlay on what the source last said), is
 * written in order, and is taken back with a toast when the write fails. Typed text (`defer`) is written after a
 * pause, or while it goes on for long, and stays on screen when it cannot be saved. Destructive changes and edits can be
 * undone.
 *
 * This computer and a planner server are written to side by side: neither waits for the other. A change the server cannot
 * take now waits, on the disk too (`data/outbox.ts`), and is sent again by itself.
 *
 * Models are immutable and replaced on change, so a `computed` over them is enough to follow everything.
 */

import { computed, ref, shallowReactive, shallowRef, type ComputedRef, type Ref, type ShallowRef } from 'vue'
import { convertProperty } from './convert.ts'
import { parseCsv, planImport, toCsv, toMarkdown } from './csv.ts'
import { LocalSource } from './data/local.ts'
import { Outbox, type Waiting } from './data/outbox.ts'
import { thisWindow, type Windows } from './data/windows.ts'
import { SourceError, type PlannerSource, type SourceDoc, type SourceOp, type SourcePlace, type SourceStatus } from './data/source.ts'
import type { MangoPluginApi } from './host.ts'
import {
  bindDatabase, colorAt, isPersonName, isGroupable, isInScope, itemWord, newId, normalizeCollection, normalizeItem, ordered, personIds, projectKey, propertyOf,
  storedValue, TITLE, viewOf, type Collection, type Color, type Item, type Option, type Property, type PropertyType,
  type People, type ProjectIdentity, type Scope, type Value, type View,
} from './model.ts'
import { between, manyBetween, placeAt, spread, type Position } from './order.ts'
import { applyPatch, entriesById, invertPatch, isObject, readPath, sameJson, type Json, type JsonObject, type Patch, type PatchOp } from './patch.ts'
import { isPersonal, LAYOUT as LAYOUT_FIELDS, PersonalViews, SHARED_ON_REQUEST } from './personal.ts'
import { defaultValues, valueForGroup } from './query.ts'
import { strings } from './strings.ts'
import { canContain, kindOfNode, treeOf, type WorkspaceInfo } from './workspace.ts'
import { propertyData, templateData, viewData, type NewProperty, type NewView, type TemplateId } from './templates.ts'

/* ---------------------------------------------------------------- types */

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'

/** A collection's items. Reactive: read it in a computed. */
export interface ItemsState {
  readonly status: LoadStatus
  readonly error: string | null
  /** In manual order. */
  readonly items: readonly Item[]
}

export interface NewCollection {
  workspace?: WorkspaceInfo
  /** Initial Markdown and local chat links, for a standalone page only. */
  page?: Pick<NewItem, 'body' | 'chats'>
  name?: string
  template?: TemplateId
  /** The active project's when left out (everywhere when there is none). */
  scope?: Scope
  icon?: string
  color?: Color
  /** Where it lives (`places`): what was chosen for new ones (`newPlace`) when left out. Inside a parent it is always the parent's. */
  place?: string
}
export type CollectionChange = Partial<Pick<Collection, 'name' | 'icon' | 'color' | 'scope' | 'description' | 'itemName'>>
export type PropertyChange = Partial<Pick<Property, 'name' | 'defaultOption' | 'formula' | 'target' | 'field' | 'relation' | 'aggregate'>>

export interface NewItem {
  title?: string
  icon?: string | null
  body?: string
  /** By property id. Over what the view's group and filter ask for. */
  values?: Readonly<Record<string, Value | null>>
  chats?: readonly string[]
  /** Makes the item show up in this view (and group of it). */
  viewId?: string
  group?: string
  /** Default `end`. */
  position?: Position
}
export interface ItemChange {
  title?: string
  icon?: string | null
  body?: string
  /** Only the properties named; null empties one. */
  values?: Readonly<Record<string, Value | null>>
}
export interface ChangeOptions {
  /**
   * For text while it is typed: written after a pause (or `flush`), one undo step per pause. `hold`: only at `flush`
   * or the next other change, for a drag, which may rest anywhere.
   */
  defer?: boolean | 'hold'
}

export interface Move {
  /** Moved together, in this sequence. */
  ids: readonly string[]
  /** Into this group of a property. `from`: the group they were dragged out of, for all or by id (a multi-select keeps its others). */
  group?: { propertyId: string; key: string; from?: string | ReadonlyMap<string, string> }
  /** Left out: the manual order stays (a sorted view). */
  position?: Position
}

export type ViewChange = Partial<Pick<View,
  'name' | 'type' | 'groupBy' | 'hiddenGroups' | 'collapsedGroups' | 'sorts' | 'filter' | 'columns' | 'widths' | 'dateProperty' | 'cardPreview'>>

export interface Moved {
  readonly collection: Collection
  /** The new id of each collection that moved, by the one it had. */
  readonly ids: ReadonlyMap<string, string>
}

export interface PlannerStore {
  /* ---- reading */
  /** Of loading the collections. */
  readonly status: Readonly<Ref<LoadStatus>>
  readonly error: Readonly<Ref<string | null>>
  readonly sourceStatus: Readonly<Ref<SourceStatus>>
  /** Where collections can live: one place, this computer, unless a planner server is connected. */
  readonly places: Readonly<Ref<readonly SourcePlace[]>>
  /** Where new pages, folders and databases go: what was chosen, while they can go there. This computer until something else is. */
  readonly newPlace: ComputedRef<string>
  chooseNewPlace(place: string): void
  /** The place a collection lives in (reactive). */
  placeOf(collectionId: string): string
  /** Of the place a collection lives in (reactive). */
  statusOf(collectionId: string): SourceStatus
  /** Whether one's filters, sorting, folded groups and widths can change (reactive): on a server they are one's own, also where nothing else may be written. */
  canArrange(collectionId: string): boolean
  /** Who may be assigned in a collection (reactive): its planner server's people, or null on this computer. */
  people(collectionId: string): People | null
  /** Asks the server again who there is (a token may have been added since). */
  refreshPeople(collectionId: string): void
  readonly projectPath: Readonly<Ref<string | null>>
  /** Every collection there is, other projects' too, in order. */
  readonly allCollections: Readonly<Ref<readonly Collection[]>>
  /** Scoped folders, pages and databases. Trashing a parent hides its subtree without modifying children. */
  readonly workspace: ComputedRef<readonly Collection[]>
  readonly trash: ComputedRef<readonly Collection[]>
  /** The active project's and the ones shown everywhere, in order. */
  readonly collections: ComputedRef<readonly Collection[]>
  /** This minute, for filters about today. */
  readonly now: Readonly<Ref<number>>
  /** Typed text is waiting to be written, or writes are under way. */
  readonly saving: Readonly<Ref<boolean>>
  /** How many changes wait until the planner server can take them. They are kept on this computer. */
  readonly unsent: Readonly<Ref<number>>
  /** Tries to send them now. */
  sendWaiting(): void
  collection(id: string | null | undefined): Collection | null
  /** Starts loading them if needed (safe in a computed); see `status`. */
  items(collectionId: string): ItemsState
  item(collectionId: string, itemId: string): Item | null
  /** Loaded items a chat is linked to. */
  itemsForChat(threadId: string): Item[]
  /** Loads the collections (again, after an error). */
  load(): Promise<void>
  /** Loads a collection's items (again, after an error); false when they could not be read. */
  loadItems(collectionId: string): Promise<boolean>

  /* ---- collections */
  createCollection(input?: NewCollection): Collection | null
  moveNode(id: string, parentId?: string, position?: Position): boolean
  trashNode(id: string, trashed: boolean): boolean
  setCover(id: string, cover?: string): void
  applyPlan(ops: SourceOp[], label: string, place?: string): Promise<boolean>
  updateCollection(id: string, change: CollectionChange, options?: ChangeOptions): void
  moveCollection(id: string, position: Position): void
  duplicateBranch(id: string): Promise<Collection | null>
  duplicateCollection(id: string, options?: { items?: boolean }): Promise<Collection | null>
  /**
   * To another place, with its items and everything inside it: copied there under new ids, then deleted where it was,
   * as one step to undo. Links within follow the copies, chat links come along on this computer. What is in the trash
   * stays where it is. Null when it could not be moved.
   */
  moveCollectionTo(id: string, place: string): Promise<Moved | null>
  deleteCollection(id: string): Promise<boolean>

  /* ---- items */
  createItem(collectionId: string, input?: NewItem): Promise<Item | null>
  updateItem(collectionId: string, itemId: string, change: ItemChange, options?: ChangeOptions): void
  updateItems(collectionId: string, itemIds: readonly string[], change: ItemChange): void
  /** Each item its own change, with options they need (by property), as one step to undo. */
  updateEach(collectionId: string, changes: ReadonlyMap<string, ItemChange>, newOptions?: ReadonlyMap<string, readonly Option[]>): void
  /** Group and position as one change. */
  moveItems(collectionId: string, move: Move): void
  duplicateItems(collectionId: string, itemIds: readonly string[]): Item[]
  /** Shows a toast with Undo. */
  deleteItems(collectionId: string, itemIds: readonly string[]): void
  linkChat(collectionId: string, itemId: string, threadId: string): void
  unlinkChat(collectionId: string, itemId: string, threadId: string): void

  /* ---- properties and options */
  addProperty(collectionId: string, property: NewProperty, position?: Position): Property | null
  renameProperty(collectionId: string, propertyId: string, name: string, options?: ChangeOptions): void
  updateProperty(collectionId: string, propertyId: string, change: PropertyChange, options?: ChangeOptions): void
  moveProperty(collectionId: string, propertyId: string, position: Position): void
  /** Converts every item's value. */
  setPropertyType(collectionId: string, propertyId: string, type: PropertyType): Promise<boolean>
  deleteProperty(collectionId: string, propertyId: string): Promise<boolean>
  /** The option of this name, made when there is none. */
  addLocalPerson(collectionId: string, propertyId: string, name: string): string | null
  addOption(collectionId: string, propertyId: string, name: string, color?: Color): Option | null
  updateOption(collectionId: string, propertyId: string, optionId: string, change: Partial<Pick<Option, 'name' | 'color'>>, options?: ChangeOptions): void
  moveOption(collectionId: string, propertyId: string, optionId: string, position: Position): void
  /** Its items get option `moveTo`, or none. One step to undo. */
  deleteOption(collectionId: string, propertyId: string, optionId: string, options?: { moveTo?: string | null }): Promise<boolean>

  /* ---- views */
  addView(collectionId: string, view: NewView, position?: Position): View | null
  updateView(collectionId: string, viewId: string, change: ViewChange, options?: ChangeOptions): void
  /** The filters and sorting of a shared view are this person's own (`View.mine`) until they are saved for everyone. */
  saveViewForEveryone(collectionId: string, viewId: string): void
  /** As everyone has it again. */
  resetView(collectionId: string, viewId: string): void
  duplicateView(collectionId: string, viewId: string): View | null
  moveView(collectionId: string, viewId: string, position: Position): void
  /** Not the last one. */
  deleteView(collectionId: string, viewId: string): boolean

  /* ---- in and out */
  exportCsv(collectionId: string, itemIds?: readonly string[]): Promise<string | null>
  exportMarkdown(collectionId: string, itemIds?: readonly string[]): Promise<string | null>
  /**
   * Into a collection: columns join properties of the same name. Answers how many items came in, once they are
   * written: 0 when they could not be (a toast says why).
   */
  importCsv(collectionId: string, csv: string): Promise<number>
  /** Null when it could not be written. */
  importCsvAsCollection(csv: string, name: string, scope?: Scope, place?: string): Promise<Collection | null>

  /* ---- undo */
  readonly canUndo: ComputedRef<boolean>
  readonly canRedo: ComputedRef<boolean>
  /** What it would undo or redo, e.g. `delete item`. */
  readonly undoLabel: ComputedRef<string | null>
  readonly redoLabel: ComputedRef<string | null>
  /** What was changed since, by another window or person, is kept (a toast says so). */
  undo(): void
  redo(): void

  /* ---- what was open, per project, kept across restarts */
  recentlyOpened(): Array<{ node: Collection; openedAt: number }>
  lastCollection(): string | null
  rememberCollection(collectionId: string | null): void
  lastView(collectionId: string): string | null
  rememberView(collectionId: string, viewId: string): void

  /** What is known of the open project beside its path: matches collections made on another computer. */
  identifyProject(identity: ProjectIdentity | null): void

  /** Writes what is waiting; resolves when nothing is under way. */
  flush(): Promise<void>
  /**
   * Before the window closes: open editors commit (a `planner:commit` event on `window`, which they handle at once),
   * then everything is written or has failed.
   */
  flushAll(): Promise<void>
  dispose(): void
}

/** What the store needs of Mango. */
export type StoreHost = Pick<MangoPluginApi, 'data' | 'storage'> & {
  workspace: Pick<MangoPluginApi['workspace'], 'activeProject' | 'onProjectChange'>
  ui: Pick<MangoPluginApi['ui'], 'toast'>
  log: Pick<MangoPluginApi['log'], 'error'>
}

export interface StoreOptions {
  /** This computer's when left out. */
  source?: PlannerSource
  deferMs?: number
  /** Typed text is written after this long though the typing goes on. */
  deferMaxMs?: number
  /** The first wait before what could not be sent is tried again; it doubles. */
  retryMs?: number
  /** How long closing waits for a planner server before what it did not take is kept for later. */
  closeMs?: number
  /** How often it looks whether another window is gone, for what that one left. */
  windowsMs?: number
  windows?: Windows
  /** The planner is in view: it says itself that changes wait. */
  inView?: () => boolean
  copyText?: (text: string) => void
}

/* ---------------------------------------------------------------- internals */

/** One change in one place: its operations, and what takes it back. */
interface Mutation {
  /** The same each time it is tried. */
  id: string
  /** Later changes have higher numbers, however often they are tried and whichever window made them: when it was made. */
  readonly number: number
  /** Whether it was written (or is kept to be, while offline), after the first try. */
  settle?: (ok: boolean) => void
  ops: SourceOp[]
  at: number
  deferred: boolean
  undoEntry: UndoEntry | null
  /** The place it changes: it waits for what is being written there, and for nothing else. */
  readonly place: string
  /** The planner server's space it is for, if any (`SourcePlace.key`): it is sent nowhere else. */
  readonly key: string | null
  /** The id it is in the outbox under. */
  kept: string | null
  /** How often the server failed at it, as opposed to not being there. */
  tries: number
  /** Its server was disconnected, or what it follows was not made: it shows no more, and is not written by this window. */
  left: boolean
  /** Made elsewhere once this is: what was moved is taken away only when its copy is written. */
  next: Mutation | null
  /** What it followed, which stays in the outbox until this is written too. */
  after: Mutation | null
  /** From a window that is closed: others may have seen it since. */
  readonly old: boolean
}
interface UndoEntry { label: string; undo: SourceOp[]; redo: SourceOp[] }

/** A document: what the source last said, under what is not written yet. */
interface Entry {
  readonly kind: SourceDoc['kind']
  readonly id: string
  readonly collectionId: string
  base: SourceDoc | null
  pending: Mutation[]
}

/** `failure`: why the items could not be read. `error` says it, in the language that shows. */
interface MutableItems { status: LoadStatus; failure: unknown; readonly error: string | null; items: readonly Item[] }
interface Recent { id: string; openedAt: number }
interface UiState { collection?: string; views?: Record<string, string>; recent?: Recent[] }

const RECENT_MAX = 20

/** Where new pages go (`newPlace`). */
const NEW_PLACE_KEY = 'newPlace'

const DEFER_MS = 400
const DEFER_MAX_MS = 1500
/** A long text is sent whole each time: less often. Characters per additional millisecond, and the most it may take. */
const DEFER_PER_MS = 60
const DEFER_MOST_MS = 5000
const RETRY_MS = 2000
const RETRY_MOST_MS = 30_000
/** A server that fails at a change this often will not take it. */
const TRIES = 4
/** A write that takes longer than this is kept on the disk, in case Mango closes before it is made. */
const SLOW_MS = 1500
const WINDOWS_MS = 5000
/** Between the numbers of two changes of one millisecond. */
const NEXT = 0.001
/** Mango waits 2 s for plugins as it closes (`onBeforeClose`). */
const CLOSE_MS = 1200
const UNDO_MAX = 100
/** The same message is not shown again for this long. */
const TOAST_REST_MS = 5000
/** View settings that are only how it looks right now: not steps to undo. */
const LAYOUT = new Set<keyof ViewChange>(LAYOUT_FIELDS)

const keyOf = (o: Pick<SourceOp, 'kind' | 'id' | 'collectionId'>) => `${o.kind}/${o.collectionId}/${o.id}`
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
const kindOf = (e: unknown) => (e instanceof SourceError ? e.kind : 'unknown')
const covers = (a: readonly string[], b: readonly string[]) => a.length <= b.length && a.every((k, i) => k === b[i])
const json = (v: unknown): Json => JSON.parse(JSON.stringify(v)) as Json
const samePath = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((k, i) => k === b[i])
const collectionTarget = (id: string) => ({ kind: 'collection' as const, id, collectionId: id })
const itemTarget = (collectionId: string, id: string) => ({ kind: 'item' as const, id, collectionId })

/** `job`, but no longer than this. */
async function within(job: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([job, new Promise((resolve) => { timer = setTimeout(resolve, Math.max(0, ms)) })])
  clearTimeout(timer)
}

function applyOps(data: JsonObject | null, ops: readonly SourceOp[]): JsonObject | null {
  let out = data
  for (const op of ops) {
    if (op.op === 'create') out = op.data
    else if (op.op === 'delete') out = null
    else if (out) out = applyPatch(out, op.patch)
  }
  return out
}

/** Operations by document; found again for the same list, as a large import asks for every one of its documents. */
const grouped = new WeakMap<readonly SourceOp[], Map<string, SourceOp[]>>()
function opsOn(ops: readonly SourceOp[], key: string): readonly SourceOp[] {
  let map = grouped.get(ops)
  if (!map) {
    map = new Map()
    for (const op of ops) {
      const k = keyOf(op)
      const list = map.get(k)
      if (list) list.push(op)
      else map.set(k, [op])
    }
    grouped.set(ops, map)
  }
  return map.get(key) ?? []
}

/** What a change left at a path: its last word there, with what it then did below. */
function writtenAt(ops: readonly SourceOp[], path: readonly string[]): Json | undefined {
  const patch = ops.flatMap(o => (o.op === 'patch' ? o.patch : []))
  const at = patch.findLastIndex(p => samePath(p.path, path))
  let value = patch[at]?.value
  for (const p of patch.slice(at + 1)) {
    if (p.path.length > path.length && covers(path, p.path) && isObject(value)) value = setBelow(value, p.path.slice(path.length), p.value)
  }
  return value
}
function setBelow(doc: JsonObject, path: readonly string[], value: Json | undefined): JsonObject {
  const [key, ...rest] = path as [string, ...string[]]
  const next: JsonObject = { ...doc }
  if (!rest.length && value === undefined) delete next[key]
  else next[key] = rest.length ? setBelow(isObject(next[key]) ? next[key] : {}, rest, value) : value!
  return next
}

/** A document without what is only how it looks right now, which is no edit. */
function withoutLayout(data: JsonObject): JsonObject {
  if (!data.views) return data
  return {
    ...data,
    views: Object.fromEntries(entriesById(data.views).map(([id, v]) => [id, Object.fromEntries(Object.entries(v).filter(([k]) => !LAYOUT.has(k as keyof ViewChange)))])),
  }
}

/* ---------------------------------------------------------------- the store */

export function createStore(mango: StoreHost, options: StoreOptions = {}): PlannerStore {
  const source: PlannerSource = options.source ?? new LocalSource(mango.data)
  const deferMs = options.deferMs ?? DEFER_MS
  const deferMaxMs = options.deferMaxMs ?? DEFER_MAX_MS
  const retryMs = options.retryMs ?? RETRY_MS
  const windows = options.windows ?? thisWindow()
  const outbox = mango.data ? new Outbox(mango.data, e => mango.log.error('Keeping changes for the planner server:', e)) : null
  const personal = new PersonalViews(mango.storage)

  const status = ref<LoadStatus>('idle')
  /** Why the collections could not be read. */
  const failure = shallowRef<unknown>(null)
  const error = computed(() => (failure.value === null ? null : messageOf(failure.value)))
  const sourceStatus = shallowRef<SourceStatus>(source.status())
  const onePlace = (status: SourceStatus): SourcePlace[] => [{ id: 'local', get label() { return source.label }, status }]
  const places = shallowRef<readonly SourcePlace[]>(source.places?.() ?? onePlace(sourceStatus.value))
  const chosenPlace = ref(mango.storage.get<unknown>(NEW_PLACE_KEY))
  const newPlace = computed(() => {
    const place = places.value.find(p => p.id === chosenPlace.value)
    // Signed out it stays the place: a page meant for everyone does not quietly go somewhere else.
    return place && (!place.status.readonly || place.status.state) ? place.id : 'local'
  })
  function chooseNewPlace(place: string) {
    chosenPlace.value = place
    mango.storage.set(NEW_PLACE_KEY, place)
  }
  /** Moves on when a source hears who its people are. */
  const peopleHeard = shallowRef(0)
  const projectPath = ref<string | null>(mango.workspace.activeProject())
  const now = ref(Date.now())
  const saving = ref(false)
  const unsent = ref(0)
  const allCollections: ShallowRef<readonly Collection[]> = shallowRef([])
  const identity: ShallowRef<ProjectIdentity | null> = shallowRef(null)
  const scoped = computed(() => allCollections.value.filter(c => isInScope(c.scope, projectPath.value, identity.value)))
  const tree = computed(() => treeOf(scoped.value))
  const workspace = computed(() => scoped.value.filter(c => !tree.value.hidden.has(c.id)))
  const trash = computed(() => scoped.value.filter(c => c.workspace?.trashed))
  const collections = computed(() => workspace.value.filter(c => kindOfNode(c) === 'database'))
  const undoStack: ShallowRef<readonly UndoEntry[]> = shallowRef([])
  const redoStack: ShallowRef<readonly UndoEntry[]> = shallowRef([])

  const entries = new Map<string, Entry>()
  const itemStates = new Map<string, MutableItems>()
  const itemModels = new Map<string, Map<string, Item>>()
  const loadingItems = new Map<string, Promise<boolean>>()

  let disposed = false
  let deferred: Mutation | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  /** When the text that waits was begun. */
  let begun = 0
  /** Text written while its typing went on: what is typed next belongs to the same step to undo. */
  let burst: { entry: UndoEntry; at: number } | null = null
  /** Could not be written: still shown, and written again with the next change, once online, or after a while. */
  let unsaved: Mutation[] = []
  /** Of those, the ones that wait for a connection: what came after them on the same documents waits too. */
  const waiting = new Set<Mutation>()
  /** Text that can never be written as it is: shown until the same text is changed and saved. */
  let stuck: Mutation[] = []
  /** Documents whose text the user was told cannot be saved. */
  const told = new Set<string>()
  /** The number of the last change. */
  let made = 0
  /** The last write to each place: they are made one after another there. */
  const chains = new Map<string, Promise<void>>()
  const sending = new Set<Mutation>()
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let retries = 0
  /** The user was told that changes wait, since the server was last there. */
  let toldWaiting = false
  /** The other windows as last seen. */
  let open: ReadonlySet<string> = new Set()
  /** How often in a row they could not be put on the disk. */
  let unkept = 0
  /** What this window last wrote on the server and when, by document: an older change another window left does not go over it. */
  const wrote = new Map<string, Array<{ path: readonly string[]; at: number }>>()
  let serverKey: string | null = null
  /** Goes on each time a server is disconnected. */
  let departures = 0
  const lastToasts = new Map<string, number>()

  /* ---- documents to models */

  function entryFor(o: Pick<SourceOp, 'kind' | 'id' | 'collectionId'>): Entry {
    const key = keyOf(o)
    let e = entries.get(key)
    if (!e) entries.set(key, (e = { kind: o.kind, id: o.id, collectionId: o.collectionId, base: null, pending: [] }))
    return e
  }

  /** The stored document as it will be once everything is written. */
  function currentOf(e: Entry | undefined): JsonObject | null {
    if (!e) return null
    const key = keyOf(e)
    return e.pending.reduce<JsonObject | null>((data, m) => applyOps(data, opsOn(m.ops, key)), e.base?.data ?? null)
  }

  const rawCollection = (id: string) => currentOf(entries.get(keyOf(collectionTarget(id))))
  const rawItem = (collectionId: string, id: string) => currentOf(entries.get(keyOf(itemTarget(collectionId, id))))

  /** Rebuilds the models of these documents, and the lists they are in. */
  function publish(keys: Iterable<string>) {
    let collectionsChanged = false
    const changedItems = new Set<string>()
    const list = new Map(allCollections.value.map(c => [c.id, c]))
    for (const key of keys) {
      const e = entries.get(key)
      if (!e) continue
      const data = currentOf(e)
      const at = e.pending.at(-1)?.at
      const meta = { id: e.id, createdAt: e.base?.createdAt ?? at ?? 0, updatedAt: at ?? e.base?.updatedAt ?? 0 }
      if (e.kind === 'collection') {
        collectionsChanged = true
        if (data) {
          const c = asSeen(e.id, data, meta)
          bindDatabase(c, id => {
            const target = collections.value.find(c => c.id === id)
            if (!target || placeOf(c.id) !== placeOf(id)) return null
            const s = items(id)
            void s.items // Track changes to the reactive list while looking up by id in its index.
            return s.status === 'ready' ? { collection: target, items: itemModels.get(id) ?? new Map() } : null
          })
          list.set(e.id, c)
        }
        else list.delete(e.id)
      } else {
        let models = itemModels.get(e.collectionId)
        if (!models) itemModels.set(e.collectionId, (models = new Map()))
        if (data) models.set(e.id, normalizeItem(data, meta, e.collectionId))
        else models.delete(e.id)
        changedItems.add(e.collectionId)
      }
      if (!data && !e.base && !e.pending.length) entries.delete(key)
    }
    if (collectionsChanged) allCollections.value = ordered([...list.values()])
    for (const id of changedItems) {
      const state = itemStates.get(id)
      if (state) state.items = ordered([...(itemModels.get(id)?.values() ?? [])])
    }
  }

  /** A collection as this person sees it: elsewhere, with their own filters and layout over what everyone has. */
  function asSeen(id: string, data: JsonObject, meta: { id: string; createdAt: number; updatedAt: number }): Collection {
    if (placeNow(id) === 'local') return normalizeCollection(data, meta)
    const c = normalizeCollection(personal.over(id, data), meta)
    const mine = new Set(ownFields(id, data).filter(f => f.differs).map(f => f.viewId))
    return mine.size ? { ...c, views: c.views.map(v => (mine.has(v.id) ? { ...v, mine: true } : v)) } : c
  }

  /** The filters and sorting that are this person's own, and whether they are any different from what `data` has. */
  function ownFields(id: string, data: JsonObject): Array<{ viewId: string; field: typeof SHARED_ON_REQUEST[number]; differs: boolean }> {
    const mine = personal.of(id)
    const own = Object.keys(mine).flatMap(viewId => SHARED_ON_REQUEST.filter(field => mine[viewId]![field] !== undefined).map(field => ({ viewId, field })))
    if (!own.length) return []
    const views = (d: JsonObject) => new Map(normalizeCollection(d, { id, createdAt: 0, updatedAt: 0 }).views.map(v => [v.id, v]))
    const [here, shared] = [views(personal.over(id, data)), views(data)]
    return own.map(f => ({ ...f, differs: !sameJson(json(here.get(f.viewId)?.[f.field] ?? null), json(shared.get(f.viewId)?.[f.field] ?? null)) }))
  }

  /** Everyone has them now: nothing of one's own is left. */
  function tidyMine(id: string, data: JsonObject) {
    for (const f of ownFields(id, data)) if (!f.differs) personal.set(id, f.viewId, { [f.field]: undefined })
  }

  /** Takes documents from the source; a newer one seen before stays. */
  function take(docs: readonly SourceDoc[]): string[] {
    const changed: string[] = []
    for (const doc of docs) {
      // Items nobody looked at yet are read whole when someone does.
      if (doc.kind === 'item' && !itemStates.has(doc.collectionId)) continue
      const e = entryFor(doc)
      if (e.base && e.base.seq > doc.seq) continue
      e.base = doc
      if (doc.kind === 'collection' && doc.data && placeNow(doc.id) !== 'local') tidyMine(doc.id, doc.data)
      changed.push(keyOf(doc))
    }
    return changed
  }

  /* ---- loading */

  /** A source asked to be read again while the collections were loading: what it said may have come too late for that load. */
  let resyncWaiting = false

  async function load() {
    if (status.value === 'loading') return
    status.value = 'loading'
    failure.value = null
    resyncWaiting = false
    try {
      publish(take(await source.loadCollections()))
      status.value = 'ready'
      if (resyncWaiting) {
        resyncWaiting = false
        void resync()
      }
    } catch (e) {
      status.value = 'error'
      failure.value = e ?? String(e)
      mango.log.error('Loading collections:', e)
    }
  }

  /**
   * Reads everything loaded again: what is not listed any more is gone, unless it was heard of meanwhile. `reset`: the
   * server went back to an older state, so whatever it says now counts.
   */
  async function resync(reset = false) {
    if (status.value === 'loading') resyncWaiting = true
    if (reset) for (const e of entries.values()) if (e.base && placeNow(e.collectionId) !== 'local') e.base = { ...e.base, seq: -1 }
    const ready = [...itemStates].filter(([, s]) => s.status === 'ready').map(([id]) => id)
    const jobs = [
      ...(status.value === 'ready' ? [readAgain('collection', null, () => source.loadCollections())] : []),
      ...ready.map(id => readAgain('item', id, () => source.loadItems(id))),
    ]
    for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') mango.log.error('Reading again:', r.reason)
  }

  async function readAgain(kind: SourceDoc['kind'], collectionId: string | null, list: () => Promise<SourceDoc[]>) {
    const before = [...entries.values()].filter(e => e.kind === kind && (collectionId === null || e.collectionId === collectionId) && e.base?.data)
      .map(e => ({ e, base: e.base! }))
    const docs = await list()
    const listed = new Set(docs.map(keyOf))
    const changed = take(docs)
    for (const { e, base } of before) {
      if (listed.has(keyOf(e)) || e.base !== base) continue
      e.base = { ...base, data: null }
      changed.push(keyOf(e))
    }
    publish(changed)
  }

  function stateOf(collectionId: string): MutableItems {
    let s = itemStates.get(collectionId)
    if (!s) itemStates.set(collectionId, (s = shallowReactive<MutableItems>({
      status: 'idle',
      failure: null,
      get error() {
        const e = this.failure
        return e === null ? null : e instanceof SourceError && e.kind === 'offline' ? strings.notKept : messageOf(e)
      },
      items: [],
    })))
    return s
  }

  function loadItems(collectionId: string): Promise<boolean> {
    const s = stateOf(collectionId)
    if (s.status === 'ready') return Promise.resolve(true)
    let job = loadingItems.get(collectionId)
    if (!job) {
      job = (async () => {
        // Not while a computed that asked for them is still running.
        await Promise.resolve()
        s.status = 'loading'
        s.failure = null
        try {
          publish(take(await source.loadItems(collectionId)))
          // Those that only wait to be sent are not among what was read.
          s.items = ordered([...(itemModels.get(collectionId)?.values() ?? [])])
          s.status = 'ready'
          return true
        } catch (e) {
          s.status = 'error'
          s.failure = e ?? String(e)
          mango.log.error('Loading items:', e)
          return false
        } finally {
          loadingItems.delete(collectionId)
        }
      })()
      loadingItems.set(collectionId, job)
    }
    return job
  }

  function items(collectionId: string): ItemsState {
    const s = stateOf(collectionId)
    if (s.status === 'idle' && !disposed) void loadItems(collectionId)
    return s
  }

  /** Loads the items or says why not. */
  async function withItems(collectionId: string): Promise<readonly Item[] | null> {
    if (await loadItems(collectionId)) return stateOf(collectionId).items
    toast(strings.loadFailed, stateOf(collectionId).error ?? '')
    return null
  }

  const collection = (id: string | null | undefined) => allCollections.value.find(c => c.id === id) ?? null
  function item(collectionId: string, itemId: string): Item | null {
    return items(collectionId).items.find(i => i.id === itemId) ?? null
  }

  /* ---- changing */

  function toast(title: string, body?: string, action?: { label: string; run(): void }) {
    const key = `${title}\n${body ?? ''}`
    if (Date.now() - (lastToasts.get(key) ?? 0) < TOAST_REST_MS) return
    lastToasts.set(key, Date.now())
    mango.ui.toast({ title, body, kind: 'error', action })
  }

  function inverseOf(ops: readonly SourceOp[]): SourceOp[] {
    const inverse: SourceOp[] = []
    const seen = new Map<string, JsonObject | null>()
    for (const op of ops) {
      const key = keyOf(op)
      const before = seen.has(key) ? seen.get(key)! : currentOf(entries.get(key))
      const target = { kind: op.kind, id: op.id, collectionId: op.collectionId }
      if (op.op === 'create') inverse.unshift({ ...target, op: 'delete' })
      else if (op.op === 'delete') {
        if (before) inverse.unshift({ ...target, op: 'create', data: before })
      } else if (before) inverse.unshift({ ...target, op: 'patch', patch: invertPatch(before, op.patch) })
      seen.set(key, applyOps(before, [op]))
    }
    return inverse
  }

  const placeNow = (collectionId: string) => source.placeOfCollection?.(collectionId) ?? 'local'
  function placeOf(collectionId: string): string {
    void places.value
    void allCollections.value
    return placeNow(collectionId)
  }

  function statusOf(collectionId: string): SourceStatus {
    void places.value
    void allCollections.value
    return source.statusOf?.(collectionId) ?? sourceStatus.value
  }

  function people(collectionId: string): People | null {
    void peopleHeard.value
    void places.value
    void allCollections.value
    return source.peopleOf?.(collectionId) ?? null
  }

  /**
   * The status of a read-only place these change, if any. Signed out nothing new is begun there, but what was being
   * edited at that moment waits like any other change.
   */
  function readonlyFor(ops: readonly SourceOp[]): SourceStatus | null {
    const edits = ops.every(o => o.op === 'patch')
    const locked = (s: SourceStatus) => s.readonly && !(edits && s.state)
    if (locked(sourceStatus.value)) return sourceStatus.value
    if (!source.statusOf) return null
    for (const id of new Set(ops.map(o => o.collectionId))) {
      const s = source.statusOf(id)
      if (locked(s)) return s
    }
    return null
  }

  /**
   * Whoever is assigned in a change is written down in the property too, by the name the server gives them now: a
   * collection moved off the server, an export or a search still reads their name.
   */
  function withPeopleNames(ops: SourceOp[]): SourceOp[] {
    const notes = new Map<string, PatchOp[]>()
    const seen = new Set<string>()
    for (const op of ops) {
      if (op.kind !== 'item' || op.op === 'delete') continue
      const live = source.peopleOf?.(op.collectionId)
      const c = live ? collection(op.collectionId) : null
      if (!live || !c) continue
      // A property made a person in this same change counts too.
      const typed = new Map<string, unknown>()
      for (const o of ops) {
        if (o.kind !== 'collection' || o.id !== op.collectionId || o.op !== 'patch') continue
        for (const p of o.patch) if (p.path.length === 3 && p.path[0] === 'properties' && p.path[2] === 'type') typed.set(p.path[1]!, p.value)
      }
      const values: Array<[string, unknown]> = op.op === 'create'
        ? (isObject(op.data.values) ? Object.entries(op.data.values) : [])
        : op.patch.filter(p => p.path.length === 2 && p.path[0] === 'values' && p.value !== undefined).map(p => [p.path[1]!, p.value])
      for (const [propertyId, value] of values) {
        const property = propertyOf(c, propertyId)
        if (!property || (typed.get(propertyId) ?? property.type) !== 'person') continue
        for (const personId of personIds(value)) {
          const key = `${op.collectionId}/${propertyId}/${personId}`
          if (seen.has(key)) continue
          seen.add(key)
          const name = live.all.find(x => x.id === personId)?.name
          if (!name || property.people[personId] === name) continue
          let list = notes.get(op.collectionId)
          if (!list) notes.set(op.collectionId, (list = []))
          list.push({ path: ['properties', propertyId, 'people', personId], value: { name } })
        }
      }
    }
    return notes.size ? [...ops, ...[...notes].map(([id, patch]): SourceOp => ({ ...collectionTarget(id), op: 'patch', patch }))] : ops
  }

  /** The names a collection wrote down that the server now says otherwise (a rename). */
  function staleNames(c: Collection): PatchOp[] {
    const live = source.peopleOf?.(c.id)
    if (!live) return []
    return c.properties.filter(p => p.type === 'person').flatMap(p => Object.entries(p.people).flatMap(([id, name]): PatchOp[] => {
      const now = live.all.find(x => x.id === id)?.name
      return now && now !== name ? [{ path: ['properties', p.id, 'people', id], value: { name: now } }] : []
    }))
  }

  /** Brings the names written down up to date, in every collection that may be changed. Not a step to undo. */
  function refreshPeopleNames() {
    for (const c of allCollections.value) {
      if (statusOf(c.id).readonly) continue
      const patch = staleNames(c)
      if (patch.length) mutate([{ ...collectionTarget(c.id), op: 'patch', patch }], null)
    }
  }

  /** Makes a change. False when it may not be made. */
  function mutate(ops: SourceOp[], label: string | null, opts: ChangeOptions = {}, settle?: (ok: boolean) => void): boolean {
    ops = withPeopleNames(ops.filter(o => o.op !== 'patch' || o.patch.length))
    if (!ops.length) {
      settle?.(true)
      return true
    }
    const locked = readonlyFor(ops)
    if (locked) {
      toast(strings.readonly, locked.message)
      return false
    }
    if (opts.defer && byPlace(ops).length === 1) {
      addDeferred(ops, label, opts.defer === 'hold')
      return true
    }
    settleDeferred()
    make(ops, stepOf(ops, label), settle)
    return true
  }

  /** The same, and whether it was written. */
  function mutateAndWait(ops: SourceOp[], label: string): Promise<boolean> {
    return new Promise((resolve) => {
      if (!mutate(ops, label, {}, resolve)) resolve(false)
    })
  }

  const keyOfPlace = (place: string) => places.value.find(p => p.id === place)?.key ?? null

  /** Operations of one place. Which one is settled now: it is not known any more once its server is disconnected. */
  function newMutation(ops: SourceOp[], undoEntry: UndoEntry | null, isDeferred: boolean): Mutation {
    const place = placeNow(ops[0]!.collectionId)
    return {
      id: newId(), number: made = Math.max(Date.now(), made + NEXT), ops, at: Date.now(), deferred: isDeferred, undoEntry, place, key: keyOfPlace(place),
      kept: null, tries: 0, left: false, next: null, after: null, old: false,
    }
  }

  function stepOf(ops: readonly SourceOp[], label: string | null): UndoEntry | null {
    if (label === null) return null
    const entry = { label, undo: inverseOf(ops), redo: [...ops] }
    record(entry)
    return entry
  }

  function byPlace(ops: readonly SourceOp[]): SourceOp[][] {
    const places = new Map<string, SourceOp[]>()
    for (const op of ops) {
      const place = placeNow(op.collectionId)
      const list = places.get(place)
      if (list) list.push(op)
      else places.set(place, [op])
    }
    return [...places.values()]
  }

  /**
   * Shows a change and writes it, in each place by itself: what is for this computer never waits for a server. Only
   * something moved is taken away after its copy was written, so a move that breaks off loses nothing.
   */
  function make(ops: SourceOp[], undoEntry: UndoEntry | null, settle?: (ok: boolean) => void) {
    const parts = byPlace(ops)
    const takesAway = (part: SourceOp[]) => part.some(o => o.op === 'delete')
    const moves = parts.length > 1 && parts.some(takesAway) && parts.some(p => p.some(o => o.op === 'create'))
    if (moves) parts.sort((a, b) => Number(takesAway(a)) - Number(takesAway(b)))
    const list = parts.map(part => newMutation(part, undoEntry, false))
    list.forEach(stays)
    list.forEach(show)
    if (moves) {
      list.forEach((m, i) => {
        const after = list[i - 1]
        if (!after) return
        m.after = after
        after.next = m
        // What is changed there meanwhile comes after it.
        waiting.add(m)
      })
      list[0]!.settle = settle
      return enqueue(list[0]!)
    }
    let left = list.length
    let fine = true
    for (const m of list) {
      m.settle = (ok) => {
        fine &&= ok
        if (!--left) settle?.(fine)
      }
      enqueue(m)
    }
  }

  /** What is made on this computer again is not taken away by a move that is still under way, and need not wait for it. */
  function stays(m: Mutation) {
    const again = new Set(m.key ? [] : m.ops.filter(o => o.op === 'create').map(keyOf))
    if (!again.size) return
    for (const w of [...waiting]) {
      const first = w.after
      if (w.key || first?.next !== w) continue
      const ops = w.ops.filter(o => !again.has(keyOf(o)))
      if (ops.length === w.ops.length) continue
      if (ops.length) {
        hide(w)
        w.ops = ops
        show(w)
      } else {
        first.next = null
        drop(w, true)
      }
      if (first.kept) keep(first, true)
    }
  }

  function settled(m: Mutation, ok: boolean) {
    const tell = m.settle
    m.settle = undefined
    tell?.(ok)
  }

  function record(entry: UndoEntry) {
    undoStack.value = [...undoStack.value, entry].slice(-UNDO_MAX)
    redoStack.value = []
  }

  function show(m: Mutation) {
    const keys = new Set(m.ops.map(keyOf))
    for (const op of m.ops) {
      const e = entryFor(op)
      // At its place in time: one that waited since before Mango was closed is older than what was made since.
      if (!e.pending.includes(m)) e.pending = [...e.pending, m].sort((a, b) => a.number - b.number)
    }
    publish(keys)
  }

  function hide(m: Mutation) {
    const keys = new Set(m.ops.map(keyOf))
    for (const key of keys) {
      const e = entries.get(key)
      if (e) e.pending = e.pending.filter(p => p !== m)
    }
    publish(keys)
  }

  /** Text as it is typed: joins what is waiting, a newer text of one field replacing the older. */
  function addDeferred(ops: SourceOp[], label: string | null, hold: boolean) {
    if (deferred && sameTarget(deferred, ops)) {
      const m = deferred
      m.at = Date.now()
      if (m.undoEntry) extend(m.undoEntry, ops)
      else m.undoEntry = stepOf(ops, label)
      const fresh = ops.filter(op => op.op !== 'patch' || !replaceIn(m, op))
      m.ops = [...m.ops, ...fresh]
      show(m)
    } else {
      if (deferred) settleDeferred()
      const same = burst && label === burst.entry.label && Date.now() - burst.at <= deferMs && undoStack.value.at(-1) === burst.entry
        && ops.every(o => opsOn(burst!.entry.redo, keyOf(o)).length)
      if (same) {
        extend(burst!.entry, ops)
        deferred = newMutation(ops, burst!.entry, true)
      } else deferred = newMutation(ops, stepOf(ops, label), true)
      begun = Date.now()
      show(deferred)
    }
    burst = null
    busy()
    clearTimeout(timer)
    if (hold) return
    const longest = Math.min(DEFER_MOST_MS, deferMaxMs + lengthOf(deferred.ops) / DEFER_PER_MS)
    const left = begun + longest - Date.now()
    timer = setTimeout(() => {
      const entry = deferred?.undoEntry
      settleDeferred()
      // Cut short, not paused: the typing goes on.
      if (entry && left < deferMs) burst = { entry, at: Date.now() }
    }, Math.max(0, Math.min(deferMs, left)))
  }

  /** Text for the server never waits together with text for this computer. */
  const sameTarget = (m: Mutation, ops: readonly SourceOp[]) => {
    const place = placeNow(ops[0]!.collectionId)
    return place === m.place && keyOfPlace(place) === m.key
  }

  const lengthOf = (ops: readonly SourceOp[]) => ops.reduce((sum, o) => sum + (o.op === 'patch' ? o.patch.reduce((n, p) => n + (typeof p.value === 'string' ? p.value.length : 0), 0) : 0), 0)

  /** One more edit in a step to undo: it goes back to what was there before the first, and forward to the last. */
  function extend(entry: UndoEntry, ops: readonly SourceOp[]) {
    const fresh: SourceOp[] = []
    for (const op of ops) {
      const old = op.op === 'patch' ? opsOn(entry.redo, keyOf(op)).filter(o => o.op === 'patch') : []
      if (op.op !== 'patch' || !op.patch.every(p => old.some(o => o.patch.some(q => samePath(p.path, q.path))))) fresh.push(op)
      else {
        entry.redo = entry.redo.map(o => (o.op !== 'patch' || keyOf(o) !== keyOf(op) ? o
          : { ...o, patch: o.patch.map(q => op.patch.findLast(p => samePath(p.path, q.path)) ?? q) }))
      }
    }
    if (!fresh.length) return
    entry.undo = [...inverseOf(fresh), ...entry.undo]
    entry.redo = [...entry.redo, ...fresh]
  }

  /** Replaces the values of a patch that is waiting already; false when one of its fields is not in it. */
  function replaceIn(m: Mutation, op: SourceOp & { op: 'patch' }): boolean {
    const at = m.ops.findIndex(o => o.op === 'patch' && keyOf(o) === keyOf(op) && op.patch.every(p => o.patch.some(q => samePath(p.path, q.path))))
    const old = m.ops[at]
    if (old?.op !== 'patch') return false
    m.ops = m.ops.with(at, { ...old, patch: old.patch.map(q => op.patch.findLast(p => samePath(p.path, q.path)) ?? q) })
    return true
  }

  /** Hands what is waiting to the writer. */
  function settleDeferred() {
    clearTimeout(timer)
    burst = null
    sendWaiting()
    const m = deferred
    deferred = null
    if (m) enqueue(m)
  }

  /** Tries again what could not be written. `anyway`: though its server is not known to be back. */
  function sendWaiting(anyway = false) {
    const go = unsaved.filter(m => anyway || !away(m))
    if (!go.length) return
    unsaved = unsaved.filter(m => !go.includes(m))
    for (const m of go) {
      waiting.delete(m)
      enqueue(m, anyway)
    }
  }

  /** What was changed in the same documents after it waited for it. */
  function sendAfter(m: Mutation) {
    const keys = new Set(m.ops.map(keyOf))
    queueMicrotask(() => { if (unsaved.some(u => waiting.has(u) && u.ops.some(o => keys.has(keyOf(o))))) sendWaiting() })
  }

  /** Its server is known to be out of reach: trying would only take time. */
  function away(m: Mutation): boolean {
    return m.key !== null && places.value.some(p => p.key === m.key && !p.status.online && p.status.state !== 'connecting')
  }

  /** What cannot be sent is tried again after a while, whatever the connection says of itself. */
  function retryLater() {
    if (retryTimer || disposed) return
    retryTimer = setTimeout(() => {
      retryTimer = undefined
      if (disposed || !unsaved.length) return
      sendWaiting(true)
    }, Math.min(RETRY_MOST_MS, retryMs * 2 ** retries++))
  }

  function busy() {
    saving.value = sending.size > 0 || deferred !== null || unsaved.some(m => !m.key)
    unsent.value = unsaved.filter(m => m.key).length
  }

  function enqueue(m: Mutation, anyway = false) {
    sending.add(m)
    busy()
    if (m.key) noteWritten(m)
    const slow = m.key ? setTimeout(() => keep(m), SLOW_MS) : undefined
    chains.set(m.place, (chains.get(m.place) ?? Promise.resolve()).then(() => writeOut(m, anyway)).finally(() => {
      clearTimeout(slow)
      sending.delete(m)
      busy()
    }))
  }

  /** On the disk until the server has it. `again`: what is there is not right any more. */
  function keep(m: Mutation, again = false) {
    if (!outbox || !m.key || (m.kept === m.id && !again)) return
    const before = m.kept
    const id = m.kept = m.id
    const w = { id, key: m.key, by: windows.id, at: m.at, number: m.number, deferred: m.deferred, ops: m.ops, ...(m.next ? { then: m.next.ops } : {}) }
    void outbox.put(w, before).then((ok) => {
      if (ok) {
        unkept = 0
        return
      }
      if (m.kept !== id) {
        // Not needed any more, or changed again: what was there from before is not good either.
        if (before && m.kept !== before) void outbox.remove(before)
        return
      }
      m.kept = before
      if (disposed) return
      if (!unkept) mango.ui.toast({ title: strings.notOnDisk, body: strings.notOnDiskBody, kind: 'error' })
      setTimeout(() => { if (sending.has(m) || unsaved.includes(m)) keep(m, again) }, Math.min(RETRY_MOST_MS, retryMs * 2 ** unkept++))
    })
  }

  function forget(m: Mutation) {
    if (m.kept) void outbox?.remove(m.kept)
    m.kept = null
    if (m.after) forget(m.after)
    m.after = null
  }

  /** It is not written by this window any more, and does not show. */
  function drop(m: Mutation, ok: boolean) {
    m.left = true
    waiting.delete(m)
    sending.delete(m)
    hide(m)
    settled(m, ok)
  }

  function noteWritten(m: Mutation) {
    for (const op of m.ops) {
      const paths = op.op === 'patch' ? op.patch.map(p => p.path) : op.op === 'delete' ? [[]] : []
      if (!paths.length) continue
      const list = wrote.get(keyOf(op)) ?? []
      const last = (path: readonly string[]) => list.find(w => samePath(w.path, path))?.at ?? 0
      wrote.set(keyOf(op), [...list.filter(w => !paths.some(p => samePath(p, w.path))), ...paths.map(path => ({ path, at: Math.max(m.at, last(path)) }))])
    }
  }
  /** Without the fields this window has written since: of one's own changes the last one counts, whichever window made it. */
  const notWrittenSince = (ops: readonly SourceOp[], at: number) => ops.flatMap((op): SourceOp[] => {
    const since = op.op === 'patch' ? wrote.get(keyOf(op))?.filter(w => w.at > at) : undefined
    if (op.op !== 'patch' || !since?.length) return [op]
    const patch = op.patch.filter(p => !since.some(w => covers(w.path, p.path)))
    return patch.length ? [{ ...op, patch }] : []
  })

  /** Older text waiting to be written loses the fields a newer change has taken over, so it cannot come back over them. */
  function supersede(m: Mutation) {
    const trim = (list: Mutation[]) => list.filter((old) => {
      if (old === m || old.number > m.number) return true
      const ops = old.ops.flatMap((op): SourceOp[] => {
        const newer = opsOn(m.ops, keyOf(op))
        if (!newer.length || op.op !== 'patch') return [op]
        if (newer.some(n => n.op === 'delete')) return []
        const taken = newer.flatMap(n => (n.op === 'patch' ? n.patch : []))
        const patch = op.patch.filter(p => !taken.some(t => covers(t.path, p.path)))
        return patch.length ? [{ ...op, patch }] : []
      })
      if (ops.length === old.ops.length && ops.every((o, i) => o === old.ops[i] || (o.op === 'patch' && o.patch.length === (old.ops[i] as typeof o).patch.length))) return true
      hide(old)
      if (!ops.length) {
        waiting.delete(old)
        forget(old)
        return false
      }
      old.ops = ops
      old.id = newId()
      if (old.kept) keep(old)
      for (const op of ops) {
        const e = entryFor(op)
        // At its place in time: what came later stays over it.
        e.pending = [...e.pending, old].sort((a, b) => a.number - b.number)
      }
      publish(ops.map(keyOf))
      return true
    })
    unsaved = trim(unsaved)
    stuck = trim(stuck)
  }

  /** The text of changes to documents that are gone. */
  function textIn(m: Mutation, keys: ReadonlySet<string>): string {
    return m.ops.flatMap(o => (o.op === 'patch' && keys.has(keyOf(o)) ? o.patch : []))
      .filter(p => p.path[0] === 'title' || p.path[0] === 'body' || (m.deferred && p.path[0] === 'values'))
      .map(p => p.value).filter(v => typeof v === 'string' && v.trim() !== '').join('\n\n')
  }

  function copyText(text: string) {
    if (options.copyText) options.copyText(text)
    else void navigator.clipboard?.writeText(text).catch((e: unknown) => mango.log.error('Copying:', e))
  }

  async function writeOut(m: Mutation, anyway: boolean) {
    if (m.left) return
    try {
      const keys = new Set(m.ops.map(keyOf))
      // An older change of the same documents is not written yet: it waits, or was queued again behind this one.
      if ([...waiting, ...sending].some(w => w.number < m.number && w.ops.some(o => keys.has(keyOf(o))))) return keepOffline(m)
      if (!anyway && away(m)) return tellWaiting(), keepOffline(m)
      const docs = await source.write(m.ops, m.id)
      const { next } = m
      if (next) {
        // Its turn. This one stays in the outbox until that is done as well, or a restart would leave both.
        m.next = null
        if (!m.key) next.after = null
        waiting.delete(next)
        enqueue(next)
      } else forget(m)
      if (m.left) return
      if (m.key) retries = 0
      take(docs)
      hide(m)
      supersede(m)
      for (const key of keys) told.delete(key)
      settled(m, true)
      if (m.old) lookAgain(m)
      sendAfter(m)
      const patched = new Set(m.ops.filter(o => o.op === 'patch').map(keyOf))
      const removed = new Set(m.ops.filter(o => o.op === 'delete').map(keyOf))
      const gone = new Set(docs.filter(d => d.data === null && patched.has(keyOf(d)) && !removed.has(keyOf(d))).map(keyOf))
      if (!gone.size) return
      const text = textIn(m, gone)
      if (text) mango.ui.toast({ title: strings.saveFailed, body: strings.gone, kind: 'error', timeout: 0, action: { label: strings.copyText, run: () => copyText(text) } })
      else toast(strings.saveFailed, strings.gone)
    } catch (e) {
      if (m.left) return
      mango.log.error('Saving:', e)
      const kind = kindOf(e)
      const there = places.value.find(p => p.key === m.key)?.status
      // A server that stumbles is given another chance before the change is taken back. While it comes and goes that says nothing.
      if (m.key && (kind === 'offline' || kind === 'signedOut' || (kind === 'unknown' && (!there?.online || ++m.tries < TRIES)))) {
        if (kind !== 'unknown') tellWaiting()
        keepOffline(m)
        // Without a token there is nothing to try. It may have a new one by now.
        if (there?.state !== 'signedOut') retryLater()
        return
      }
      if (kind === 'offline' && !disposed) {
        toast(strings.saveFailed, strings.offline, { label: strings.retry, run: settleDeferred })
        return keepOffline(m)
      }
      if (m.next) drop(m.next, false)
      m.next = null
      forget(m)
      settled(m, false)
      sendAfter(m)
      if (m.deferred && !disposed) {
        if (kind === 'unknown') {
          unsaved.push(m)
          supersede(m)
          return toast(strings.saveFailed, messageOf(e), { label: strings.retry, run: settleDeferred })
        }
        stuck.push(m)
        supersede(m)
        const keys = [...new Set(m.ops.map(keyOf))]
        if (keys.every(k => told.has(k))) return
        keys.forEach(k => told.add(k))
        return mango.ui.toast({ title: strings.saveFailed, body: `${messageOf(e)} ${strings.textKept}`, kind: 'error' })
      }
      hide(m)
      if (m.undoEntry) {
        undoStack.value = undoStack.value.filter(u => u !== m.undoEntry)
        redoStack.value = redoStack.value.filter(u => u !== m.undoEntry)
      }
      toast(strings.saveFailed, messageOf(e))
    }
  }

  function keepOffline(m: Mutation) {
    unsaved = [...unsaved, m].sort((a, b) => a.number - b.number)
    waiting.add(m)
    keep(m)
    settled(m, true)
  }

  /** Items others put meanwhile into collections of a change that was made long ago. */
  function lookAgain(m: Mutation) {
    for (const op of m.ops) {
      if (op.op !== 'create' || op.kind !== 'collection') continue
      source.loadItems(op.id).then(docs => publish(take(docs))).catch((e: unknown) => mango.log.error('Reading again:', e))
    }
  }

  /** Once, until the server was there again: how many wait is on screen all the time. */
  function tellWaiting() {
    if (toldWaiting || disposed || options.inView?.()) return
    toldWaiting = true
    mango.ui.toast({ title: strings.waits, body: strings.waitsBody, kind: 'info' })
  }

  /* ---- what waits for a planner server, across restarts */

  /** The server was connected, disconnected or changed for another. */
  function followServer() {
    const now = places.value.find(p => p.key)?.key ?? null
    if (now === serverKey) return
    const old = serverKey
    serverKey = now
    if (old) leaveServer(old)
    if (now) takeUp(now)
  }

  /** What it did not take stays in the outbox until it is connected again. */
  function leaveServer(key: string) {
    departures++
    const all = [...sending, ...unsaved, ...stuck, ...(deferred ? [deferred] : [])]
    if (deferred?.key === key) {
      clearTimeout(timer)
      deferred = null
    }
    unsaved = unsaved.filter(m => m.key !== key)
    for (const m of all) {
      const { next } = m
      if (m.key !== key && next?.key !== key) continue
      if (m.key === key && !stuck.includes(m)) keep(m)
      if (next) {
        // A move under way: what was to be moved stays where it is until the copy can be made.
        m.next = null
        drop(next, false)
      }
      if (m.key !== key) continue
      drop(m, !next)
      // Connected again, nothing waits for a request that hangs: what it was to bring is on the disk, under the same id.
      chains.delete(m.place)
    }
    stuck = stuck.filter(m => m.key !== key)
    busy()
  }

  /** Changes this server never got, from a window that is closed now. Nothing is sent to it before them. */
  function takeUp(key: string) {
    const place = places.value.find(p => p.key === key)
    if (!outbox || !place || disposed) return
    const box = outbox
    const before = chains.get(place.id)
    chains.set(place.id, (async () => {
      // What is on its way is not in the outbox any more once it is made.
      await before
      const others = open = await windows.others()
      const found: Waiting[] = []
      for (const w of await box.list(key)) {
        if (others.has(w.by) || [...sending, ...unsaved].some(m => !m.left && m.kept === w.id)) continue
        const ops = notWrittenSince(w.ops, w.at)
        if (ops.length) found.push({ ...w, ops, then: w.then && await asCopied(w.then, w.at) ? w.then : undefined })
        else void box.remove(w.id)
      }
      if (disposed || serverKey !== key || !found.length) return
      const from = (w: Waiting, number: number, ops: readonly SourceOp[], place: string): Mutation => ({
        id: w.id, number, ops: [...ops], at: w.at, deferred: w.deferred, undoEntry: null, place, key: keyOfPlace(place),
        kept: null, tries: 0, left: false, next: null, after: null, old: true,
      })
      const list = found.map((w) => {
        // What is made from now on comes after it, though the clock was set back.
        made = Math.max(made, w.number)
        for (const op of w.ops) {
          source.place?.(op.collectionId, place.id)
          if (op.op === 'create' && op.kind === 'collection' && !itemStates.has(op.id)) startEmpty(op.id)
        }
        const m = from(w, w.number, w.ops, place.id)
        if (w.then) {
          m.next = { ...from(w, w.number + NEXT / 2, w.then, 'local'), id: newId(), after: m }
          waiting.add(m.next)
          show(m.next)
        }
        waiting.add(m)
        // Under this window's name.
        keep(m)
        show(m)
        return m
      })
      unsaved = [...unsaved, ...list].sort((a, b) => a.number - b.number)
      busy()
      if (!list.every(away)) queueMicrotask(() => sendWaiting())
    })().catch((e: unknown) => mango.log.error('Changes for the planner server:', e)))
  }

  /** Whether what a move is to take away on this computer is as it was copied: anything added or changed since stays. */
  async function asCopied(ops: readonly SourceOp[], at: number): Promise<boolean> {
    const copied = new Set(ops.map(keyOf))
    for (const id of new Set(ops.map(o => o.collectionId))) {
      source.place?.(id, 'local')
      const own = entries.get(keyOf(collectionTarget(id)))?.base
      if (own && own.updatedAt > at) return false
      if ((await source.loadItems(id)).some(d => !copied.has(keyOf(d)) || d.updatedAt > at)) return false
    }
    return true
  }

  /**
   * An entry's operations without those that would undo what came after it: fields that no longer hold what the
   * change put there, and documents changed since.
   */
  function stillApplies(entry: UndoEntry, which: 'undo' | 'redo'): { ops: SourceOp[]; kept: boolean } {
    const done = entry[which === 'undo' ? 'redo' : 'undo']
    let kept = false
    const keptItems = new Set<string>()
    const ops = entry[which].flatMap((op): SourceOp[] => {
      const key = keyOf(op)
      const current = currentOf(entries.get(key))
      const wrote = opsOn(done, key)
      const drop = () => {
        kept = true
        if (op.kind === 'item') keptItems.add(op.collectionId)
        return []
      }
      // There again, or gone: nothing to make or remove.
      if (op.op === 'create') return current ? drop() : [op]
      if (!current) return op.op === 'delete' ? [] : drop()
      if (op.op === 'delete') {
        const created = applyOps(null, wrote)
        return created && sameJson(withoutLayout(current), withoutLayout(created)) ? [op] : drop()
      }
      const patch = op.patch.filter(p => sameJson(readPath(current, p.path), writtenAt(wrote, p.path)))
      if (patch.length < op.patch.length) kept = true
      return patch.length ? [{ ...op, patch }] : []
    })
    // A collection stays for the items that stay.
    const left = ops.filter(o => !(o.op === 'delete' && o.kind === 'collection' && keptItems.has(o.id)))
    return { ops: left, kept }
  }

  function tellKept(kept: boolean) {
    if (kept) mango.ui.toast({ title: strings.undoKept, body: strings.undoKeptBody, kind: 'info' })
  }

  function step(from: typeof undoStack, to: typeof redoStack, which: 'undo' | 'redo') {
    settleDeferred()
    const entry = from.value.at(-1)
    if (!entry) return
    const locked = readonlyFor(entry[which])
    if (locked) return toast(strings.readonly, locked.message)
    from.value = from.value.slice(0, -1)
    const { ops, kept } = stillApplies(entry, which)
    tellKept(kept)
    if (!ops.length) return
    to.value = [...to.value, entry]
    make(ops, entry)
  }
  const undo = () => step(undoStack, redoStack, 'undo')
  const redo = () => step(redoStack, undoStack, 'redo')

  /** Undoes this very change, while it is still the last one; otherwise by a change of its own. */
  function undoToast(title: string) {
    const entry = undoStack.value.at(-1)
    if (!entry) return
    mango.ui.toast({
      title,
      kind: 'info',
      action: {
        label: strings.undo,
        run: () => {
          if (undoStack.value.at(-1) === entry) return undo()
          if (!undoStack.value.includes(entry)) return
          undoStack.value = undoStack.value.filter(u => u !== entry)
          const { ops, kept } = stillApplies(entry, 'undo')
          tellKept(kept)
          mutate(ops, null)
        },
      },
    })
  }

  const patchCollection = (id: string, patch: Patch, label: string | null, opts?: ChangeOptions) =>
    mutate([{ ...collectionTarget(id), op: 'patch', patch }], label, opts)

  /* ---- collections */

  function createCollection(input: NewCollection = {}): Collection | null {
    const node = input.workspace
    const kind = node?.kind ?? 'database'
    const parent = node?.parentId ? workspace.value.find(c => c.id === node.parentId) : undefined
    if (node?.parentId && (!parent || !canContain(parent))) return null
    const template = kind === 'database' ? input.template ?? 'empty' : 'empty'
    const scope: Scope = parent?.scope ?? input.scope ?? (projectPath.value ? { kind: 'project', path: projectPath.value } : { kind: 'everywhere' })
    const id = newId()
    if (parent) source.place?.(id, placeOf(parent.id))
    else source.place?.(id, input.place ?? newPlace.value)
    // Where people can be assigned, its template's assignee too.
    const data = templateData(template, { people: !!source.peopleOf?.(id) })
    const place = placeAt(allCollections.value, [id], 'end')
    const ops: SourceOp[] = [{
      ...collectionTarget(id),
      op: 'create',
      data: {
        ...data,
        ...(node ? { workspace: json(node) } : {}),
        name: input.name?.trim() || (kind === 'database' ? strings.templates[template].name : ''),
        icon: input.icon ?? (kind === 'page' ? 'file-text' : kind === 'folder' ? 'folder' : data.icon),
        color: input.color ?? data.color,
        scope: json(scope),
        order: place.get(id)!,
        createdAt: Date.now(),
      },
    }, ...reorderOps(place, id)]
    if (kind === 'page') {
      const at = Date.now()
      ops.push({ ...itemTarget(id, newId()), op: 'create', data: {
        title: input.name?.trim() ?? '', body: input.page?.body ?? '', order: 'V', values: {}, createdAt: at,
        chats: Object.fromEntries((input.page?.chats ?? []).map((chat, i) => [chat, at + i])),
      } })
    }
    startEmpty(id)
    return mutate(ops, kind === 'database' ? strings.did.createCollection : kind === 'page' ? strings.did.createPage : strings.did.createFolder) ? collection(id) : null
  }

  /** A reviewed draft is a single write and a single undo entry. Never mix storage locations. */
  async function applyPlan(ops: SourceOp[], label: string, place = 'local') {
    if (!ops.length || ops.length > 20_000 || !places.value.some(p => p.id === place)) return false
    const created = new Set(ops.filter(o => o.op === 'create' && o.kind === 'collection').map(o => o.id))
    const active = new Set(workspace.value.map(c => c.id))
    for (const op of ops) {
      if (op.op === 'delete' || (op.kind === 'collection' && op.collectionId !== op.id)) return false
      if (!created.has(op.collectionId) && (!active.has(op.collectionId) || placeOf(op.collectionId) !== place)) return false
      const exists = currentOf(entries.get(keyOf(op))) !== null
      if ((op.op === 'create') === exists) return false
    }
    for (const id of created) {
      source.place?.(id, place)
      startEmpty(id)
    }
    return mutateAndWait(ops, label)
  }

  function moveNode(id: string, parentId?: string, position: Position = 'end') {
    const node = workspace.value.find(c => c.id === id)
    if (!node) return false
    if (parentId) {
      const parent = workspace.value.find(c => c.id === parentId)
      if (!parent || !canContain(parent) || tree.value.path(parentId).some(p => p.id === id)
        || placeOf(id) !== placeOf(parentId) || node.scope.kind !== parent.scope.kind) return false
    }
    const patch: PatchOp[] = [{ path: ['workspace', 'parentId'], value: parentId }]
    if (!node.workspace) patch.unshift({ path: ['workspace', 'kind'], value: 'database' })
    return mutate([{ ...collectionTarget(id), op: 'patch', patch }, ...reorderOps(placeAt(allCollections.value, [id], position))], strings.did.moveInWorkspace)
  }

  function trashNode(id: string, trashed: boolean) {
    const node = scoped.value.find(c => c.id === id)
    if (!node || !!node.workspace?.trashed === trashed) return false
    const patch: PatchOp[] = [{ path: ['workspace', 'trashed'], value: trashed || undefined }]
    if (!node.workspace) patch.unshift({ path: ['workspace', 'kind'], value: 'database' })
    if (!trashed && node.workspace?.parentId && tree.value.hidden.has(node.workspace.parentId)) patch.push({ path: ['workspace', 'parentId'] })
    const ok = patchCollection(id, patch, trashed ? strings.did.trash : strings.did.restore)
    if (ok && trashed) undoToast(strings.movedToTrash)
    return ok
  }

  /** A new collection has no items to read. */
  function startEmpty(id: string) {
    stateOf(id).status = 'ready'
  }

  /** Patches for collections whose order changed around a new one. */
  function reorderOps(place: ReadonlyMap<string, string>, except?: string): SourceOp[] {
    // A collection in a read-only place keeps its order: the change it is part of can still be made.
    return [...place].filter(([id]) => id !== except && !(source.statusOf?.(id).readonly ?? false))
      .map(([id, order]) => ({ ...collectionTarget(id), op: 'patch', patch: [{ path: ['order'], value: order }] }))
  }

  function updateCollection(id: string, change: CollectionChange, opts?: ChangeOptions) {
    patchCollection(id, fields(change), strings.did.editCollection, opts)
  }

  function moveCollection(id: string, position: Position) {
    mutate(reorderOps(placeAt(allCollections.value, [id], position)), strings.did.editCollection)
  }

  /** Record ids change on both duplication and transfer. Remap relations within the copy as one operation. */
  function copyRecords(id: string, copy: string, model: Collection, list: readonly Item[], at?: number): SourceOp[] {
    const ids = new Map(list.map(item => [item.id, newId()]))
    const selfLinks = model.properties.filter(p => p.type === 'relation' && !p.target)
    return list.flatMap((i): SourceOp[] => {
      const data = rawItem(id, i.id)
      if (!data) return []
      const values = isObject(data.values) ? { ...data.values } : null
      if (values) for (const p of selfLinks) {
        const links = values[p.id]
        if (Array.isArray(links)) values[p.id] = links.map(key => typeof key === 'string' ? ids.get(key) ?? key : key)
      }
      return [{ ...itemTarget(copy, ids.get(i.id)!), op: 'create', data: { ...data, ...(values ? { values } : {}), ...(at ? { createdAt: at } : {}) } }]
    })
  }

  /** A node and everything inside it, parents first. What is in the trash is not part of it. */
  function branchOf(root: Collection): Collection[] {
    const { children } = treeOf(workspace.value)
    const branch = [root]
    for (let i = 0; i < branch.length; i++) branch.push(...children.get(branch[i]!.id) ?? [])
    return branch
  }

  /** Creates of a branch under new ids, its items read before. Links within it follow the copies. References to
   * databases outside it deliberately still share those records. `change` has the last word on a collection's data. */
  function copyBranch(branch: readonly Collection[], change: (c: Collection, data: JsonObject, copy: string) => JsonObject, at?: number) {
    const copies = new Map(branch.map(c => [c.id, newId()]))
    const records = new Map(branch.map(c => [c.id, new Map(items(c.id).items.map(i => [i.id, newId()]))]))
    const ops: SourceOp[] = []
    for (const c of branch) {
      const copy = copies.get(c.id)!
      const relations = c.properties.filter(p => p.type === 'relation' && copies.has(p.target || c.id))
      const patch: PatchOp[] = relations.filter(p => p.target).map(p => ({ path: ['properties', p.id, 'target'], value: copies.get(p.target!)! }))
      const parent = c.workspace?.parentId && copies.get(c.workspace.parentId)
      if (parent && c !== branch[0]) patch.push({ path: ['workspace', 'parentId'], value: parent })
      ops.push({ ...collectionTarget(copy), op: 'create', data: change(c, applyPatch(rawCollection(c.id)!, patch), copy) })
      for (const [old, fresh] of records.get(c.id)!) {
        const original = rawItem(c.id, old)!
        const values = isObject(original.values) ? { ...original.values } : {}
        for (const p of relations) {
          const links = values[p.id]
          const ids = records.get(p.target || c.id)!
          if (Array.isArray(links)) values[p.id] = links.map(v => typeof v === 'string' ? ids.get(v) ?? v : v)
        }
        const body = typeof original.body === 'string' ? original.body.replace(
          /(\]\(planner:)(database|page)\/([\w-]+)(?:\/([\w-]+))?(?=\))/g,
          (all: string, prefix: string, kind: string, target: string, detail?: string) => {
            if (!copies.has(target)) return all
            const row = detail && kind === 'page' ? records.get(target)?.get(detail) ?? detail : detail
            return prefix + kind + '/' + copies.get(target) + (row ? '/' + row : '')
          },
        ) : ''
        ops.push({ ...itemTarget(copy, fresh), op: 'create', data: { ...original, body, values, ...(at ? { createdAt: at } : {}) } })
      }
    }
    return { copies, ops }
  }

  /** Duplicate a folder (or page with subpages) together. */
  async function duplicateBranch(id: string): Promise<Collection | null> {
    await flush()
    const root = workspace.value.find(c => c.id === id)
    if (!root || statusOf(id).readonly) return null
    const branch = branchOf(root)
    if (branch.length === 1) return duplicateCollection(id, { items: true })
    const host = placeOf(id)
    for (const c of branch) if (placeOf(c.id) !== host || !await withItems(c.id)) return null
    if (branch.some(c => !workspace.value.includes(c))) {
      toast(strings.folderChanged)
      return null
    }
    const now = Date.now()
    const { copies, ops } = copyBranch(branch, (c, data) => ({ ...data, createdAt: now, ...(c === root ? { name: strings.copyOf(c.name) } : {}) }), now)
    const positions = placeAt(allCollections.value, [...copies.values()], { after: id })
    for (const op of ops) if (op.op === 'create' && op.kind === 'collection') op.data.order = positions.get(op.id)!
    if (ops.length > 20_000) {
      toast(strings.duplicateTooMany)
      return null
    }
    for (const copy of copies.values()) { source.place?.(copy, host); startEmpty(copy) }
    const reorder = new Map([...positions].filter(([key]) => collection(key) && placeOf(key) === host))
    return await mutateAndWait([...ops, ...reorderOps(reorder)], strings.did.duplicate) ? collection(copies.get(id)) : null
  }

  async function duplicateCollection(id: string, opts: { items?: boolean } = {}): Promise<Collection | null> {
    const list = opts.items ? await withItems(id) : []
    const raw = rawCollection(id)
    const model = collection(id)
    if (!list || !raw || !model) return null
    const copy = newId()
    source.place?.(copy, placeOf(id))
    const at = Date.now()
    const place = placeAt(allCollections.value, [copy], { after: id })
    const ops: SourceOp[] = [
      { ...collectionTarget(copy), op: 'create', data: { ...raw, name: strings.copyOf(model.name), order: place.get(copy)!, createdAt: at } },
      ...reorderOps(place, copy),
      ...copyRecords(id, copy, model, list, at),
    ]
    startEmpty(copy)
    return mutate(ops, strings.did.duplicate) ? collection(copy) : null
  }

  async function moveCollectionTo(id: string, to: string): Promise<Moved | null> {
    const target = places.value.find(p => p.id === to)
    if (!target || placeOf(id) === to) return null
    // Both ends: one that is away may have more than what is shown, and could not be told that it is gone from there.
    for (const s of [target.status, statusOf(id)]) if (!s.online || s.readonly) {
      toast(strings.moveFailed(target.label), s.message)
      return null
    }
    const before = departures
    await flush()
    const from = placeOf(id)
    const now = () => {
      const root = collection(id)
      return root ? branchOf(root).filter(c => placeOf(c.id) === from) : []
    }
    const ids = now().map(c => c.id)
    for (const key of ids) {
      if (!await withItems(key)) return null
      if (from === 'local') continue
      try {
        // What shows may be what was kept for offline, and older than what would be taken away.
        await readAgain('item', key, () => source.loadItems(key, true))
      } catch (e) {
        toast(strings.moveFailed(target.label), messageOf(e))
        return null
      }
    }
    // Closed meanwhile: another window has it now.
    if (disposed) return null
    // Reading took a while: what was added or taken out meanwhile must not be left behind or brought back.
    const found = now()
    // Connected anew, what waits for the server may not show again yet.
    if (departures !== before || !found.length || found.length !== ids.length || found.some(c => !ids.includes(c.id))) {
      toast(strings.moveChanged)
      return null
    }
    // Off the server, the names written down are all there is: as they are now.
    const names = found.flatMap((c): SourceOp[] => {
      const patch = staleNames(c)
      return patch.length ? [{ ...collectionTarget(c.id), op: 'patch', patch }] : []
    })
    if (names.length) mutate(names, null)
    const branch = now()
    const { copies, ops } = copyBranch(branch, (c, data) => (c.id === id && c.workspace?.parentId ? applyPatch(data, [{ path: ['workspace', 'parentId'] }]) : data))
    if (ops.length > 20_000) {
      toast(strings.moveTooMany)
      return null
    }
    for (const copy of copies.values()) { source.place?.(copy, to); startEmpty(copy) }
    // Every copy is written before anything is deleted: a move that breaks off loses nothing.
    const gone = branch.flatMap((c): SourceOp[] => [
      { ...collectionTarget(c.id), op: 'delete' },
      ...items(c.id).items.map((i): SourceOp => ({ ...itemTarget(c.id, i.id), op: 'delete' })),
    ])
    if (!await mutateAndWait([...ops, ...gone], strings.did.moveCollection)) return null
    // What was open stays open.
    const last = ui()
    const open = last.collection && copies.get(last.collection)
    const views = Object.entries(last.views ?? {}).flatMap(([key, view]) => (copies.has(key) ? [[copies.get(key)!, view] as const] : []))
    mango.storage.set(uiKey(), {
      ...last,
      ...(open ? { collection: open } : {}),
      recent: recentEntries(last).map(({ id, openedAt }) => ({ id: copies.get(id) ?? id, openedAt })),
      ...(views.length ? { views: { ...last.views, ...Object.fromEntries(views) } } : {}),
    })
    const moved = collection(copies.get(id))
    return moved && { collection: moved, ids: copies }
  }

  async function deleteCollection(id: string): Promise<boolean> {
    const list = await withItems(id)
    const model = collection(id)
    if (!list || !model) return false
    const ops: SourceOp[] = [
      { ...collectionTarget(id), op: 'delete' },
      ...list.map((i): SourceOp => ({ ...itemTarget(id, i.id), op: 'delete' })),
    ]
    if (!mutate(ops, strings.did.deleteCollection)) return false
    undoToast(strings.deletedCollection(model.name))
    return true
  }

  /* ---- items */

  /** The stored form of values, each checked against its property. */
  function storedValues(c: Collection, values: Readonly<Record<string, Value | null>>): JsonObject {
    const out: JsonObject = {}
    for (const [id, v] of Object.entries(values)) {
      const p = propertyOf(c, id)
      const stored = p ? storedValue(v, p) : undefined
      if (stored !== undefined) out[id] = stored
    }
    return out
  }

  async function createItem(collectionId: string, input: NewItem = {}): Promise<Item | null> {
    if (stateOf(collectionId).status !== 'ready' && !await withItems(collectionId)) return null
    const c = collection(collectionId)
    if (!c) return null
    const id = newId()
    const at = Date.now()
    const view = viewOf(c, input.viewId)
    const values = { ...defaultValues(c, view, input.group, at, people(collectionId)?.me ?? null), ...input.values }
    const place = placeAt(stateOf(collectionId).items, [id], input.position ?? 'end')
    const ok = mutate([
      {
        ...itemTarget(collectionId, id),
        op: 'create',
        data: {
          title: input.title ?? '',
          icon: input.icon ?? null,
          body: input.body ?? '',
          values: storedValues(c, values),
          chats: Object.fromEntries((input.chats ?? []).map((t, i) => [t, at + i])),
          order: place.get(id)!,
          createdAt: at,
        },
      },
      ...itemOrderOps(collectionId, place, new Set([id])),
    ], strings.did.createItem(itemWord(c, 1)))
    return ok ? item(collectionId, id) : null
  }

  function itemOrderOps(collectionId: string, place: ReadonlyMap<string, string>, except: ReadonlySet<string>): SourceOp[] {
    return [...place].filter(([id]) => !except.has(id))
      .map(([id, order]) => ({ ...itemTarget(collectionId, id), op: 'patch', patch: [{ path: ['order'], value: order }] }))
  }

  function itemPatch(c: Collection, change: ItemChange): PatchOp[] {
    const patch: PatchOp[] = []
    if (change.title !== undefined) patch.push({ path: ['title'], value: change.title })
    if (change.icon !== undefined) patch.push({ path: ['icon'], value: change.icon })
    if (change.body !== undefined) patch.push({ path: ['body'], value: change.body })
    for (const [id, v] of Object.entries(change.values ?? {})) {
      const p = propertyOf(c, id)
      if (!p) continue
      const value = storedValue(v, p)
      patch.push(value === undefined ? { path: ['values', id] } : { path: ['values', id], value })
    }
    return patch
  }

  /** Without what is so already: no write, and nothing to undo. */
  function effective(raw: JsonObject | null, patch: readonly PatchOp[]): PatchOp[] {
    return raw ? patch.filter(p => JSON.stringify(readPath(raw, p.path)) !== JSON.stringify(p.value)) : []
  }

  function changeItems(collectionId: string, itemIds: readonly string[], change: ItemChange, opts?: ChangeOptions) {
    const c = collection(collectionId)
    if (!c) return
    const patch = itemPatch(c, change)
    mutate(itemIds.map((id): SourceOp => ({
      ...itemTarget(collectionId, id), op: 'patch', patch: effective(rawItem(collectionId, id), patch),
    })), strings.did.editItem, opts)
  }

  function changeEach(collectionId: string, changes: ReadonlyMap<string, ItemChange>, newOptions?: ReadonlyMap<string, readonly Option[]>) {
    const c = collection(collectionId)
    if (!c) return
    const patch = c.properties.flatMap((p): PatchOp[] => {
      const add = newOptions?.get(p.id)
      if (!add?.length) return []
      const base = ['properties', p.id, 'options']
      const ids = new Set(add.map(o => o.id))
      const place = placeAt(p.options, [...ids], 'end')
      return [
        ...add.map((o): PatchOp => ({ path: [...base, o.id], value: { name: o.name, color: o.color, order: place.get(o.id)! } })),
        ...orderPatch(base, new Map([...place].filter(([id]) => !ids.has(id)))),
      ]
    })
    // The values are checked against the options as they will be.
    const then = { ...c, properties: c.properties.map(p => ({ ...p, options: [...p.options, ...(newOptions?.get(p.id) ?? [])] })) }
    mutate([
      { ...collectionTarget(collectionId), op: 'patch', patch },
      ...[...changes].map(([id, change]): SourceOp => ({
        ...itemTarget(collectionId, id), op: 'patch', patch: effective(rawItem(collectionId, id), itemPatch(then, change)),
      })),
    ], strings.did.editItem)
  }

  function moveItems(collectionId: string, move: Move) {
    const c = collection(collectionId)
    if (!c) return
    const list = stateOf(collectionId).items
    const byId = new Map(list.map(i => [i.id, i]))
    const ids = move.ids.filter(id => byId.has(id))
    const place = move.position === undefined ? new Map<string, string>() : placeAt(list, ids, move.position)
    const property = move.group ? propertyOf(c, move.group.propertyId) : null
    const groupable = property && isGroupable(property) ? property : null
    const from = move.group?.from
    const patches = new Map<string, PatchOp[]>()
    for (const id of ids) {
      const change: ItemChange = groupable
        ? { values: { [groupable.id]: valueForGroup(groupable, move.group!.key, byId.get(id), typeof from === 'object' ? from.get(id) : from) } }
        : {}
      patches.set(id, itemPatch(c, change))
    }
    for (const [id, order] of place) patches.set(id, [...(patches.get(id) ?? []), { path: ['order'], value: order }])
    mutate([...patches].map(([id, patch]): SourceOp => ({
      ...itemTarget(collectionId, id), op: 'patch', patch: effective(rawItem(collectionId, id), patch),
    })), strings.did.moveItem)
  }

  function duplicateItems(collectionId: string, itemIds: readonly string[]): Item[] {
    const list = stateOf(collectionId).items
    const at = Date.now()
    const wanted = new Set(itemIds)
    const copyOf = new Map(list.filter(i => wanted.has(i.id) && rawItem(collectionId, i.id)).map(i => [i.id, newId()]))
    if (!copyOf.size) return []
    // Each right after its original; where that leaves no room, everything is spaced anew.
    const place = new Map<string, string>()
    const fits = list.every((i, n) => {
      const copy = copyOf.get(i.id)
      const key = copy ? between(i.order, list[n + 1]?.order ?? null) : ''
      if (copy && key) place.set(copy, key)
      return key !== null
    })
    if (!fits) {
      const all = list.flatMap(i => [i.id, ...(copyOf.has(i.id) ? [copyOf.get(i.id)!] : [])])
      spread(all.length).forEach((key, n) => place.set(all[n]!, key))
    }
    const copies = new Set(copyOf.values())
    const ops = list.flatMap((i): SourceOp[] => {
      const id = copyOf.get(i.id)
      if (!id) return []
      const data: JsonObject = { ...rawItem(collectionId, i.id)!, title: strings.copyOf(i.title), order: place.get(id)!, chats: {}, createdAt: at }
      return [{ ...itemTarget(collectionId, id), op: 'create', data }]
    })
    if (!mutate([...ops, ...itemOrderOps(collectionId, place, copies)], strings.did.duplicate)) return []
    return stateOf(collectionId).items.filter(i => copies.has(i.id))
  }

  function deleteItems(collectionId: string, itemIds: readonly string[]) {
    const ids = [...new Set(itemIds)].filter(id => rawItem(collectionId, id))
    if (!ids.length) return
    const word = itemWord(collection(collectionId), ids.length)
    const ok = mutate(ids.map((id): SourceOp => ({ ...itemTarget(collectionId, id), op: 'delete' })), strings.did.deleteItems(ids.length, word))
    if (ok) undoToast(strings.deletedItems(ids.length, word))
  }

  function setChat(collectionId: string, itemId: string, threadId: string, linked: boolean) {
    const existing = item(collectionId, itemId)
    if (!existing || existing.chats.includes(threadId) === linked) return
    const patch: Patch = [linked ? { path: ['chats', threadId], value: Date.now() } : { path: ['chats', threadId] }]
    mutate([{ ...itemTarget(collectionId, itemId), op: 'patch', patch }], strings.did.linkChat)
  }

  /* ---- properties */

  function fields(change: object): PatchOp[] {
    return Object.entries(change).filter(([, v]) => v !== undefined).map(([k, v]) => ({ path: [k], value: json(v) }))
  }

  function addProperty(collectionId: string, input: NewProperty, position: Position = 'end'): Property | null {
    const c = collection(collectionId)
    if (!c) return null
    const id = newId()
    const place = placeAt(c.properties, [id], position)
    const patch: PatchOp[] = [
      { path: ['properties', id], value: propertyData({ ...input, order: place.get(id)! }) },
      ...orderPatch(['properties'], place, id),
    ]
    return patchCollection(collectionId, patch, strings.did.editProperty) ? propertyOf(collection(collectionId)!, id) : null
  }

  function orderPatch(prefix: readonly string[], place: ReadonlyMap<string, string>, except?: string): PatchOp[] {
    return [...place].filter(([id]) => id !== except).map(([id, value]) => ({ path: [...prefix, id, 'order'], value }))
  }

  function renameProperty(collectionId: string, propertyId: string, name: string, opts?: ChangeOptions) {
    updateProperty(collectionId, propertyId, { name }, opts)
  }

  function updateProperty(collectionId: string, propertyId: string, change: PropertyChange, opts?: ChangeOptions) {
    const c = collection(collectionId)
    const current = c && propertyOf(c, propertyId)
    if (!c || !current) return
    const patch: PatchOp[] = fields(change).map(p => ({ ...p, path: ['properties', propertyId, ...p.path] }))
    if (change.name && change.name !== current.name) {
      // Keep references through renames and undo them in the same step as the property itself.
      const name = change.name
      for (const p of c.properties) {
        if (!p.formula || p.id === current.id) continue
        const value = p.formula.replace(/\[([^\]]+)\]/g, (token, key: string) =>
          key.toLowerCase() === current.name.toLowerCase() ? '[' + name + ']' : token)
        if (value !== p.formula) patch.push({ path: ['properties', p.id, 'formula'], value })
      }
    }
    patchCollection(collectionId, effective(rawCollection(collectionId), patch), strings.did.editProperty, opts)
  }

  function moveProperty(collectionId: string, propertyId: string, position: Position) {
    const c = collection(collectionId)
    if (c && propertyOf(c, propertyId)) patchCollection(collectionId, orderPatch(['properties'], placeAt(c.properties, [propertyId], position)), strings.did.editProperty)
  }

  /** Every stored view with its fields rewritten where `change` answers something else than they are. */
  function viewPatches(collectionId: string, change: (view: JsonObject) => JsonObject): PatchOp[] {
    const raw = rawCollection(collectionId)
    return entriesById(raw?.views).flatMap(([id, view]) => Object.entries(change(view))
      .filter(([k, v]) => JSON.stringify(view[k]) !== JSON.stringify(v))
      .map(([k, value]): PatchOp => ({ path: ['views', id, k], value })))
  }

  const listOf = (v: Json | undefined): Json[] => (Array.isArray(v) ? v : [])
  const without = (v: Json | undefined, propertyId: string): Json[] => listOf(v).filter(e => !(isObject(e) && e.propertyId === propertyId))
  function filterWithout(v: Json | undefined, propertyId: string): JsonObject {
    const f = isObject(v) ? v : {}
    return { ...f, conditions: without(f.conditions, propertyId) }
  }

  async function setPropertyType(collectionId: string, propertyId: string, type: PropertyType): Promise<boolean> {
    const list = await withItems(collectionId)
    const c = collection(collectionId)
    const property = c && propertyOf(c, propertyId)
    if (!list || !property || type === 'unsupported' || propertyId === TITLE) return false
    if (property.type === type) return true
    const conversion = convertProperty(property, type, list, people(collectionId))
    const added = conversion.property.options.filter(o => !property.options.some(e => e.id === o.id))
    const patch: PatchOp[] = [
      { path: ['properties', propertyId, 'type'], value: type },
      ...added.map((o): PatchOp => ({ path: ['properties', propertyId, 'options', o.id], value: { name: o.name, color: o.color, order: o.order } })),
      // Conditions were about the old kind of value.
      ...viewPatches(collectionId, (v): JsonObject => ({
        ...(isObject(v.filter) ? { filter: filterWithout(v.filter, propertyId) } : {}),
        ...(v.groupBy === propertyId && !isGroupable(conversion.property) ? { groupBy: null } : {}),
        ...(v.groupBy === propertyId ? { hiddenGroups: [], collapsedGroups: [] } : {}),
      })),
    ]
    const ok = mutate([
      { ...collectionTarget(collectionId), op: 'patch', patch },
      ...[...conversion.values].map(([id, v]): SourceOp => {
        const value = storedValue(v, conversion.property)
        return { ...itemTarget(collectionId, id), op: 'patch', patch: [value === undefined ? { path: ['values', propertyId] } : { path: ['values', propertyId], value }] }
      }),
    ], strings.did.editProperty)
    if (ok && conversion.lost) undoToast(strings.valuesLost(conversion.lost))
    return ok
  }

  async function deleteProperty(collectionId: string, propertyId: string): Promise<boolean> {
    const list = await withItems(collectionId)
    const c = collection(collectionId)
    const property = c && propertyOf(c, propertyId)
    if (!list || !property) return false
    const patch: PatchOp[] = [
      { path: ['properties', propertyId] },
      ...viewPatches(collectionId, v => ({
        sorts: without(v.sorts, propertyId),
        filter: filterWithout(v.filter, propertyId),
        columns: without(v.columns, propertyId),
        ...(isObject(v.widths) ? { widths: Object.fromEntries(Object.entries(v.widths).filter(([k]) => k !== propertyId)) } : {}),
        ...(v.groupBy === propertyId ? { groupBy: null, hiddenGroups: [], collapsedGroups: [] } : {}),
      })),
    ]
    const ok = mutate([
      { ...collectionTarget(collectionId), op: 'patch', patch },
      ...list.filter(i => propertyId in i.values)
        .map((i): SourceOp => ({ ...itemTarget(collectionId, i.id), op: 'patch', patch: [{ path: ['values', propertyId] }] })),
    ], strings.did.deleteProperty)
    if (ok) undoToast(strings.deletedProperty(property.name))
    return ok
  }

  function addLocalPerson(collectionId: string, propertyId: string, name: string): string | null {
    if (placeOf(collectionId) !== 'local' || !isPersonName(name)) return null
    const c = collection(collectionId)
    const p = c && propertyOf(c, propertyId)
    if (p?.type !== 'person') return null
    const found = Object.keys(p.people).find(id => p.people[id]!.toLowerCase() === name.toLowerCase())
    if (found) return found
    const id = newId()
    const patch = [{ path: ['properties', propertyId, 'people', id], value: { name } }]
    return patchCollection(collectionId, patch, strings.did.editProperty) ? id : null
  }

  function addOption(collectionId: string, propertyId: string, name: string, color?: Color): Option | null {
    const c = collection(collectionId)
    const property = c && propertyOf(c, propertyId)
    const label = name.trim()
    if (!property || !label) return null
    const same = property.options.find(o => o.name.trim().toLowerCase() === label.toLowerCase())
    if (same) return same
    const id = newId()
    const place = placeAt(property.options, [id], 'end')
    const base = ['properties', propertyId, 'options']
    const ok = patchCollection(collectionId, [
      { path: [...base, id], value: { name: label, color: color ?? colorAt(property.options.length), order: place.get(id)! } },
      ...orderPatch(base, place, id),
    ], strings.did.editOption)
    return ok ? propertyOf(collection(collectionId)!, propertyId)?.options.find(o => o.id === id) ?? null : null
  }

  function updateOption(collectionId: string, propertyId: string, optionId: string, change: Partial<Pick<Option, 'name' | 'color'>>, opts?: ChangeOptions) {
    const patch = fields(change).map(p => ({ ...p, path: ['properties', propertyId, 'options', optionId, ...p.path] }))
    patchCollection(collectionId, patch, strings.did.editOption, opts)
  }

  function moveOption(collectionId: string, propertyId: string, optionId: string, position: Position) {
    const property = propertyOf(collection(collectionId) ?? EMPTY, propertyId)
    if (!property?.options.some(o => o.id === optionId)) return
    patchCollection(collectionId, orderPatch(['properties', propertyId, 'options'], placeAt(property.options, [optionId], position)), strings.did.editOption)
  }

  async function deleteOption(collectionId: string, propertyId: string, optionId: string, opts: { moveTo?: string | null } = {}): Promise<boolean> {
    const list = await withItems(collectionId)
    const c = collection(collectionId)
    const property = c && propertyOf(c, propertyId)
    const option = property?.options.find(o => o.id === optionId)
    if (!list || !property || !option) return false
    const moveTo = property.options.find(o => o.id === opts.moveTo && o.id !== optionId)?.id ?? null
    const drop = (v: Json | undefined) => listOf(v).filter(e => e !== optionId)
    /** Without it, or with the one that takes its place. */
    const swap = (v: Json | undefined) => (moveTo ? [...new Set(listOf(v).map(e => (e === optionId ? moveTo : e)))] : drop(v))
    const patch: PatchOp[] = [
      { path: ['properties', propertyId, 'options', optionId] },
      ...(property.defaultOption === optionId ? [{ path: ['properties', propertyId, 'defaultOption'], value: moveTo }] : []),
      ...viewPatches(collectionId, (v): JsonObject => {
        const f = isObject(v.filter) ? v.filter : {}
        const conditions = listOf(f.conditions).flatMap((e): Json[] => {
          if (!isObject(e) || e.propertyId !== propertyId || !Array.isArray(e.value) || !e.value.includes(optionId)) return [e]
          const value = swap(e.value)
          return value.length ? [{ ...e, value }] : []
        })
        return {
          filter: { ...f, conditions },
          ...(v.groupBy === propertyId ? { hiddenGroups: drop(v.hiddenGroups), collapsedGroups: drop(v.collapsedGroups) } : {}),
        }
      }),
    ]
    const ok = mutate([
      { ...collectionTarget(collectionId), op: 'patch', patch },
      ...list.flatMap((i): SourceOp[] => {
        const v = i.values[propertyId]
        if (v === optionId) return [{ ...itemTarget(collectionId, i.id), op: 'patch', patch: [moveTo ? { path: ['values', propertyId], value: moveTo } : { path: ['values', propertyId] }] }]
        if (!Array.isArray(v) || !v.includes(optionId)) return []
        return [{ ...itemTarget(collectionId, i.id), op: 'patch', patch: [{ path: ['values', propertyId], value: swap(v) }] }]
      }),
    ], strings.did.deleteOption)
    if (ok) undoToast(strings.deletedOption(option.name))
    return ok
  }

  /* ---- views */

  function addView(collectionId: string, input: NewView, position: Position = 'end'): View | null {
    const c = collection(collectionId)
    if (!c) return null
    const id = newId()
    const keep = storeFallbackView(c)
    const place = placeAt(c.views, [id], position)
    const patch: PatchOp[] = [...keep, { path: ['views', id], value: viewData(input, place.get(id)!) }, ...orderPatch(['views'], place, id)]
    return patchCollection(collectionId, patch, strings.did.editView) ? viewOf(collection(collectionId)!, id) : null
  }

  /** The view shown for want of any becomes a real one before it is changed. */
  function storeFallbackView(c: Collection): PatchOp[] {
    if (entriesById(rawCollection(c.id)?.views).length) return []
    return c.views.map(v => ({ path: ['views', v.id], value: viewData({ ...v, filter: { match: 'and', conditions: [] } }, v.order) }))
  }

  function updateView(collectionId: string, viewId: string, change: ViewChange, opts?: ChangeOptions) {
    const c = collection(collectionId)
    if (!c || !viewOf(c, viewId)) return
    // One nobody saved yet (`storeFallbackView`) has nothing to lay one's own over: the change saves it.
    if (placeNow(collectionId) !== 'local' && isObject(readPath(rawCollection(collectionId) ?? {}, ['views', viewId]))) {
      const own = Object.entries(change).filter(([k]) => isPersonal(k))
      if (own.length) setMine(collectionId, viewId, Object.fromEntries(own) as ViewChange)
      change = Object.fromEntries(Object.entries(change).filter(([k]) => !isPersonal(k))) as ViewChange
      if (!Object.keys(change).length) return
    }
    const patch = fields(change).map(p => ({ ...p, path: ['views', viewId, ...p.path] }))
    const onlyLayout = (Object.keys(change) as Array<keyof ViewChange>).every(k => LAYOUT.has(k))
    patchCollection(collectionId, [...storeFallbackView(c), ...effective(rawCollection(collectionId), patch)], onlyLayout ? null : strings.did.editView, opts)
  }

  /** A view as everyone has it. */
  function sharedView(collectionId: string, viewId: string): View | null {
    const raw = rawCollection(collectionId)
    return raw && viewOf(normalizeCollection(raw, { id: collectionId, createdAt: 0, updatedAt: 0 }), viewId)
  }

  function setMine(collectionId: string, viewId: string, change: ViewChange) {
    const shared = sharedView(collectionId, viewId)
    // Back to what everyone has: nothing of one's own is left.
    personal.set(collectionId, viewId, Object.fromEntries(Object.entries(change).map(([k, v]) =>
      [k, v === undefined || sameJson(json(v), json(shared?.[k as keyof View] ?? null)) ? undefined : json(v)])))
    publish([keyOf(collectionTarget(collectionId))])
  }

  function resetView(collectionId: string, viewId: string) {
    personal.set(collectionId, viewId, Object.fromEntries(SHARED_ON_REQUEST.map(k => [k, undefined])))
    publish([keyOf(collectionTarget(collectionId))])
  }

  function saveViewForEveryone(collectionId: string, viewId: string) {
    const c = collection(collectionId)
    const view = c && viewOf(c, viewId)
    if (!c || !view?.mine) return
    const patch = fields({ filter: view.filter, sorts: view.sorts }).map(p => ({ ...p, path: ['views', viewId, ...p.path] }))
    // They stay one's own until the server has them (`tidyMine`): one that cannot be saved is not lost.
    patchCollection(collectionId, [...storeFallbackView(c), ...effective(rawCollection(collectionId), patch)], strings.did.editView)
  }

  function duplicateView(collectionId: string, viewId: string): View | null {
    const c = collection(collectionId)
    const view = c && viewOf(c, viewId)
    if (!c || !view) return null
    const id = newId()
    const keep = storeFallbackView(c)
    const raw = readPath(rawCollection(collectionId) ?? {}, ['views', viewId])
    const data = isObject(raw) ? raw : (keep[0]?.value as JsonObject)
    const place = placeAt(c.views, [id], { after: viewId })
    const patch: PatchOp[] = [
      ...keep,
      { path: ['views', id], value: { ...data, name: strings.copyOf(view.name), order: place.get(id)! } },
      ...orderPatch(['views'], place, id),
    ]
    return patchCollection(collectionId, patch, strings.did.duplicate) ? viewOf(collection(collectionId)!, id) : null
  }

  function moveView(collectionId: string, viewId: string, position: Position) {
    const c = collection(collectionId)
    if (c && viewOf(c, viewId)) patchCollection(collectionId, [...storeFallbackView(c), ...orderPatch(['views'], placeAt(c.views, [viewId], position))], strings.did.editView)
  }

  function deleteView(collectionId: string, viewId: string): boolean {
    const c = collection(collectionId)
    const view = c && viewOf(c, viewId)
    if (!c || !view || c.views.length < 2) return false
    const ok = patchCollection(collectionId, [{ path: ['views', viewId] }], strings.did.deleteView)
    if (ok) undoToast(strings.deletedView(view.name))
    return ok
  }

  /* ---- in and out */

  async function exported(collectionId: string, itemIds: readonly string[] | undefined, make: (c: Collection, items: readonly Item[]) => string) {
    const list = await withItems(collectionId)
    const c = collection(collectionId)
    if (!list || !c) return null
    // An export can precede the first render (and therefore the first lazy read of linked records).
    const linked = new Set(c.properties.filter(p => p.type === 'relation').map(p => p.target).filter((id): id is string =>
      !!id && collections.value.some(target => target.id === id) && placeOf(id) === placeOf(c.id)))
    for (const id of linked) if (!await withItems(id)) return null
    const byId = new Map(list.map(i => [i.id, i]))
    return make(c, itemIds ? itemIds.map(id => byId.get(id)).filter(i => i !== undefined) : list)
  }

  function importOps(collectionId: string, csv: string, existing: readonly Property[], items: readonly Item[]) {
    const plan = planImport(parseCsv(csv), existing, people(collectionId))
    const at = Date.now()
    const ids = plan.items.map(newId)
    const last = ordered(items).at(-1)?.order ?? null
    const keys = manyBetween(last, null, ids.length)
    const place = keys ? null : placeAt(items, ids, 'end')
    const byId = new Map([...existing, ...plan.properties].map(p => [p.id, p]))
    const creates = plan.items.map((i, n): SourceOp => ({
      ...itemTarget(collectionId, ids[n]!),
      op: 'create',
      data: {
        title: i.title,
        icon: null,
        body: i.body,
        values: Object.fromEntries(Object.entries(i.values).flatMap(([id, v]) => {
          const stored = storedValue(v, byId.get(id)!)
          return stored === undefined ? [] : [[id, stored]]
        })),
        chats: {},
        order: keys?.[n] ?? place!.get(ids[n]!)!,
        createdAt: at,
      },
    }))
    const reorder = place ? itemOrderOps(collectionId, place, new Set(ids)) : []
    return { plan, ops: [...creates, ...reorder] }
  }

  async function importCsv(collectionId: string, csv: string): Promise<number> {
    const list = await withItems(collectionId)
    const c = collection(collectionId)
    if (!list || !c) return 0
    const { plan, ops } = importOps(collectionId, csv, c.properties, list)
    if (!ops.length) {
      toast(strings.importEmpty)
      return 0
    }
    const patch = plan.properties.flatMap((p): PatchOp[] => {
      const old = propertyOf(c, p.id)
      if (!old) return [{ path: ['properties', p.id], value: propertyData(p) }]
      return p.options.filter(o => !old.options.some(e => e.id === o.id))
        .map(o => ({ path: ['properties', p.id, 'options', o.id], value: { name: o.name, color: o.color, order: o.order } }))
    })
    return await mutateAndWait([{ ...collectionTarget(collectionId), op: 'patch', patch }, ...ops], strings.did.import) ? plan.items.length : 0
  }

  async function importCsvAsCollection(csv: string, name: string, scope?: Scope, where?: string): Promise<Collection | null> {
    const id = newId()
    source.place?.(id, where ?? newPlace.value)
    const { plan, ops } = importOps(id, csv, [], [])
    if (!ops.length) {
      toast(strings.importEmpty)
      return null
    }
    const template = templateData('empty')
    const keys = spread(plan.properties.length)
    const place = placeAt(allCollections.value, [id], 'end')
    startEmpty(id)
    const ok = await mutateAndWait([{
      ...collectionTarget(id),
      op: 'create',
      data: {
        ...template,
        name: name.trim() || strings.newCollection,
        properties: Object.fromEntries(plan.properties.map((p, i) => [p.id, propertyData({ ...p, order: keys[i]! })])),
        scope: json(scope ?? (projectPath.value ? { kind: 'project', path: projectPath.value } : { kind: 'everywhere' })),
        order: place.get(id)!,
        createdAt: Date.now(),
      },
    }, ...reorderOps(place, id), ...ops], strings.did.import)
    return ok ? collection(id) : null
  }

  /* ---- what was open */

  const uiKey = () => `ui:${projectPath.value ? projectKey(projectPath.value) : ''}`
  // Read each time: another window may have written it.
  function ui(): UiState {
    const v = mango.storage.get<unknown>(uiKey())
    return isObject(v) ? (v as UiState) : {}
  }

  function recentEntries(state: UiState): Recent[] {
    if (!Array.isArray(state.recent)) return []
    const seen = new Set<string>()
    return state.recent.filter(entry => {
      if (typeof entry?.id !== 'string' || seen.has(entry.id) || !Number.isFinite(entry.openedAt) || entry.openedAt <= 0) return false
      seen.add(entry.id)
      return true
    }).slice(0, RECENT_MAX)
  }

  function openable(id: string) {
    const node = tree.value.byId.get(id)
    return node && !tree.value.hidden.has(id) && kindOfNode(node) !== 'folder' ? node : undefined
  }

  function recentlyOpened() {
    return recentEntries(ui()).flatMap(({ id, openedAt }) => {
      const node = openable(id)
      return node ? [{ node, openedAt }] : []
    })
  }

  function rememberCollection(id: string | null) {
    const state = { ...ui(), collection: id ?? undefined }
    if (id && openable(id)) {
      const previous = recentEntries(state).filter(entry => entry.id !== id)
      state.recent = [{ id, openedAt: Date.now() }, ...previous].slice(0, RECENT_MAX)
    }
    mango.storage.set(uiKey(), state)
  }

  /* ---- living */

  let namesSoon = false
  const unsubscribePeople = source.onPeople?.(() => {
    peopleHeard.value++
    // Once for all that was heard together.
    if (namesSoon) return
    namesSoon = true
    queueMicrotask(() => {
      namesSoon = false
      if (!disposed && status.value === 'ready') refreshPeopleNames()
    })
  }) ?? (() => {})
  const unsubscribe = source.subscribe(docs => publish(take(docs)), (reset) => { void resync(reset) })
  const unsubscribeStatus = source.onStatus((s) => {
    const before = places.value
    sourceStatus.value = s
    places.value = source.places?.() ?? onePlace(s)
    followServer()
    const back = places.value.filter(p => p.status.online && !before.find(b => b.id === p.id && b.key === p.key)?.status.online)
    if (!back.length) return
    toldWaiting = false
    retries = 0
    if (unsaved.length) settleDeferred()
    // A window that closed meanwhile may have left something, and what could not be read can be now.
    if (serverKey && back.some(p => p.key === serverKey)) takeUp(serverKey)
    for (const [id, state] of itemStates) if (state.status === 'error' && back.some(p => p.id === placeNow(id))) void loadItems(id)
  })
  const project = mango.workspace.onProjectChange((path) => { projectPath.value = path })
  const clock = setInterval(() => { now.value = Date.now() }, 60_000)
  /** A window that closed, or crashed, may have left something the server did not get. */
  const watching = setInterval(async () => {
    if (!serverKey) return
    const now = await windows.others()
    const gone = [...open].some(w => !now.has(w))
    open = now
    if (gone && serverKey) takeUp(serverKey)
  }, options.windowsMs ?? WINDOWS_MS)
  const leave = () => settleDeferred()
  const hasWindow = typeof window !== 'undefined'
  if (hasWindow) {
    window.addEventListener('pagehide', leave)
    window.addEventListener('beforeunload', leave)
    window.addEventListener('blur', leave)
  }

  /** Everything being written now, everywhere. */
  const tails = () => [...chains.values()]

  async function flush() {
    settleDeferred()
    await Promise.all(tails())
  }

  async function flushAll() {
    if (hasWindow) window.dispatchEvent(new Event('planner:commit'))
    const end = Date.now() + (options.closeMs ?? CLOSE_MS)
    let before: Array<Promise<void>>
    do {
      settleDeferred()
      // A change that waits for items to load is made right after.
      await within(Promise.allSettled(loadingItems.values()), end - Date.now())
      await new Promise(resolve => setTimeout(resolve))
      before = tails()
      await within(Promise.all(before), end - Date.now())
    } while (Date.now() < end && (deferred || tails().some((c, i) => c !== before[i])))
    settleDeferred()
    await keepUnsent()
    // This computer always answers; a server did not in time.
    await chains.get('local')
  }

  /** What a planner server did not take yet is on the disk after this. */
  async function keepUnsent() {
    for (let i = 0; i < 3; i++) {
      const rest = [...sending, ...unsaved].filter(m => m.key && m.kept !== m.id)
      if (i && !rest.length) return
      rest.forEach(m => keep(m))
      await outbox?.settled()
    }
  }

  function dispose() {
    if (disposed) return
    settleDeferred()
    disposed = true
    clearInterval(clock)
    clearInterval(watching)
    clearTimeout(retryTimer)
    project.dispose()
    unsubscribeStatus()
    unsubscribePeople()
    if (hasWindow) {
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('beforeunload', leave)
      window.removeEventListener('blur', leave)
    }
    void keepUnsent()
    void within(Promise.all(tails()), options.closeMs ?? CLOSE_MS).finally(() => {
      unsubscribe()
      source.dispose()
      windows.dispose()
    })
  }

  followServer()
  void load()

  return {
    status, error, sourceStatus, places, newPlace, chooseNewPlace, placeOf, statusOf, projectPath,
    canArrange: id => placeOf(id) !== 'local' || !statusOf(id).readonly,
    people, refreshPeople: id => source.refreshPeople?.(id), allCollections, collections, workspace, trash, now, saving, unsent,
    sendWaiting: () => sendWaiting(true),
    moveNode, trashNode, applyPlan,
    setCover: (id, cover) => { patchCollection(id, [{ path: ['workspace', 'cover'], value: cover }], strings.did.changeCover) },
    collection, items, item, load, loadItems,
    itemsForChat: threadId => [...itemStates.values()].flatMap(s => s.items.filter(i => i.chats.includes(threadId))),

    createCollection, updateCollection, moveCollection, duplicateBranch, duplicateCollection, moveCollectionTo, deleteCollection,
    createItem,
    updateItem: (c, id, change, opts) => changeItems(c, [id], change, opts),
    updateItems: (c, ids, change) => changeItems(c, ids, change),
    updateEach: changeEach,
    moveItems, duplicateItems, deleteItems,
    linkChat: (c, id, threadId) => setChat(c, id, threadId, true),
    unlinkChat: (c, id, threadId) => setChat(c, id, threadId, false),

    addProperty, renameProperty, updateProperty, moveProperty, setPropertyType, deleteProperty,
    addLocalPerson, addOption, updateOption, moveOption, deleteOption,
    addView, updateView, saveViewForEveryone, resetView, duplicateView, moveView, deleteView,

    exportCsv: (id, ids) => exported(id, ids, toCsv),
    exportMarkdown: (id, ids) => exported(id, ids, toMarkdown),
    importCsv, importCsvAsCollection,

    canUndo: computed(() => undoStack.value.length > 0),
    canRedo: computed(() => redoStack.value.length > 0),
    undoLabel: computed(() => undoStack.value.at(-1)?.label ?? null),
    redoLabel: computed(() => redoStack.value.at(-1)?.label ?? null),
    undo, redo,

    lastCollection: () => ui().collection ?? null,
    rememberCollection, recentlyOpened,
    lastView: id => ui().views?.[id] ?? null,
    rememberView: (id, viewId) => { mango.storage.set(uiKey(), { ...ui(), views: { ...ui().views, [id]: viewId } }) },

    identifyProject: (next) => { identity.value = next },
    flush, flushAll, dispose,
  }
}

/** Stands in for a collection that is gone. */
const EMPTY = { properties: [] as readonly Property[] } as Collection
