/**
 * What a place can do (`local.ts`: this computer, `cloud.ts`: a Mango Cloud). The store is written against this alone.
 * Everything rejects with a `SourceError` whose message can be shown.
 */

import type { Access, Collection, Deleted, Entry, Exists, Info, Member, Person, PlaceId, Version } from '../model.ts'

/** `offline`: try again later. `refused`: not signed in, or not allowed. `exists`: the name is taken. `gone`: no longer there. */
export type SourceErrorKind = 'offline' | 'refused' | 'exists' | 'gone' | 'invalid' | 'full' | 'cancelled' | 'unknown'

export class SourceError extends Error {
  readonly kind: SourceErrorKind
  constructor(kind: SourceErrorKind, message: string) {
    super(message)
    this.name = 'SourceError'
    this.kind = kind
  }
}

/** A file to add. From the browser's `File`, or a path on this computer (`host.ts`). */
export interface UploadFile {
  name: string
  /** The folders above it that come along, with `/`: `Props/Crates`, or empty. */
  folder: string
  size: number
  /** Where it is on this computer, when that is known (the desktop): a local collection copies it without reading it here. */
  path?: string
  /** The bytes from `at`, up to `length` of them. Read from the disk as they are needed. */
  slice(at: number, length: number): Promise<Blob>
  /** It comes out of one stream with others (a package that is unpacked): these are sent in the order they were given in. */
  readonly inTurn?: boolean
  /** Nobody needs its bytes for now: it is there, was cancelled or failed. After a failure `slice` may be asked again. */
  release?(): void
}

export interface Listing {
  entries: Entry[]
  seq: number
  /** There was more than is taken at once; the rest is left out. */
  more: boolean
}

export interface Transfer {
  signal?: AbortSignal
  /** Bytes done, of `total` (0 when nobody knows). */
  progress?: (done: number, total: number) => void
}

export type SourceEvent =
  /** The list of collections, or what the person may do in one, may be another now. */
  | { type: 'collections' }
  /** Something in this collection changed (`Collection.id`). */
  | { type: 'entries'; collection: string }
  /** `status` is another now. */
  | { type: 'status' }

export interface SourceStatus { online: boolean; message: string | null }

/** A small file that is sent with others. `meta` goes right after it, under the name the file got there and its own ending. */
export interface BatchFile { parent: string | null; file: UploadFile; exists: Exists; meta: { file: UploadFile; ending: string; exists: Exists } | null }
export interface BatchDone { entry: Entry; meta: Entry | SourceError | null }

export interface AssetSource {
  readonly place: PlaceId
  status(): SourceStatus
  listen(fn: (e: SourceEvent) => void): () => void
  dispose(): void
  /** Who is asking there; missing where there are no people. */
  hello?(): Promise<{ me: Person & { readonly role: string } }>
  /** The collection someone looks at, or null: a place that hears of no changes reads that one again by itself. */
  watch?(id: string | null): void

  collections(): Promise<Collection[]>
  /** `dir`: use this folder of the computer (local only); left out, one is made. */
  create(of: { name: string; description?: string; everyone?: 'view' | 'edit' | null; dir?: string }): Promise<Collection>
  update(id: string, patch: { name?: string; description?: string; everyone?: 'view' | 'edit' | null }): Promise<Collection>
  /** Cloud: deletes it for everyone. Local: takes it off the list; its files stay unless `files` (then to the trash). */
  remove(id: string, opts?: { files?: boolean }): Promise<void>

  /** Everything in it. */
  entries(id: string): Promise<Listing>
  /** What changed after `seq`: `gone` are ids. Null: read everything again. */
  changes(id: string, since: number): Promise<{ seq: number; entries: Entry[]; gone: string[] } | null>

  /** Makes what is missing of `path` under `parent`; the folders of that path, the last one last. */
  folder(id: string, parent: string | null, path: string): Promise<Entry[]>
  /** The same for many paths, all or none: the folders of each. For places with a `batch`. */
  folders?(id: string, parent: string | null, paths: readonly string[]): Promise<Entry[][]>
  rename(id: string, entry: string, name: string): Promise<Entry>
  /** Several in one go, all or none; missing where a place renames only one at a time. */
  renameAll?(id: string, of: readonly { entry: string; name: string }[]): Promise<Entry[]>
  move(id: string, entries: string[], parent: string | null): Promise<Entry[]>
  delete(id: string, entries: string[]): Promise<void>
  /** Local files went to the system's trash: null, they come back from there. */
  readonly bin: {
    list(id: string): Promise<Deleted[]>
    restore(id: string, entries: string[]): Promise<Entry[]>
  } | null

  upload(id: string, parent: string | null, file: UploadFile, exists: Exists, t?: Transfer): Promise<Entry>
  /** How many files, and bytes of them, `uploadMany` takes at once. Missing or null: they go one by one. Known once `hello` was answered. */
  readonly batch?: { readonly files: number; readonly bytes: number } | null
  /** What became of each, in their order: one that is refused holds back no other. Rejects when nobody knows of any. */
  uploadMany?(id: string, files: readonly BatchFile[], t?: Transfer): Promise<(BatchDone | SourceError)[]>
  /** The whole content of the entry's version (or another one of it). */
  read(id: string, entry: Entry, t?: Transfer & { version?: string }): Promise<Blob>
  /** Some of the bytes of a file that is read as it is needed, `length` of them from `at` on (fewer at its end). */
  part(id: string, entry: Entry, at: number, length: number, signal?: AbortSignal): Promise<Blob>
  /** At most 64 at once; those without a picture are left out. */
  thumbs(id: string, entries: Entry[]): Promise<Map<string, Blob>>
  /** For each of these ids that is there (500 at most), the entries of the `.meta` files that have it. */
  guids?(id: string, guids: readonly string[]): Promise<Map<string, string[]>>
  look(id: string, entry: Entry, look: { info: Info; thumb: Blob | null }): Promise<void>

  /** Null where a place keeps none. */
  readonly history: {
    list(id: string, entry: string): Promise<Version[]>
    restore(id: string, entry: string, version: string): Promise<Entry>
  } | null
  readonly people: {
    list(id: string): Promise<{ people: Member[]; others: Person[] }>
    set(id: string, person: string, access: Access): Promise<{ people: Member[]; others: Person[] }>
    remove(id: string, person: string): Promise<{ people: Member[]; others: Person[] }>
  } | null
}
