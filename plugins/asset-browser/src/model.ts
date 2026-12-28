/**
 * What the Asset Browser knows, wherever it is kept: collections of files in folders, on this computer or on a Mango
 * Cloud. No Vue and no browser here, so the tests read it in plain Node.
 */

/** Where a collection is: a folder on this computer, or a Mango Cloud's. */
export type PlaceId = 'local' | 'cloud'

/** What the person may do: look and download; also change files; also its name, who is in, deleting it. */
export type Access = 'view' | 'edit' | 'manage'

export interface Collection {
  /** Unique in its place; `keyOf` makes it unique everywhere. */
  id: string
  place: PlaceId
  name: string
  description: string
  access: Access
  /** Cloud: what everyone with an account there may do. */
  everyone: 'view' | 'edit' | null
  /** Cloud: how many were let in by name. */
  people: number
  /** Null while nobody has counted (a folder on this computer that was not opened yet). */
  files: number | null
  bytes: number | null
  /** Grows with every change in it (cloud), or 0. */
  seq: number
  /** A collection on this computer: its folder there, and whether it is there now. */
  dir?: string
  missing?: boolean
}

export interface Entry {
  /** Unique in its collection. On this computer it is the path in the collection, so it changes with a rename. */
  id: string
  kind: 'folder' | 'file'
  /** The folder it is in; null at the top. */
  parent: string | null
  name: string
  updatedAt: number
  /** Files. `version` changes whenever the content does. */
  size: number
  version: string
  /** Who added it: a name to show, or null when nobody knows (this computer). */
  by: string | null
  /** 'none': nobody looked into it yet, so there is no thumbnail and no `info`. */
  look: 'none' | 'info' | 'thumb'
  info: Info | null
  /** Cloud: how many versions are kept. */
  versions: number
}

/** What is known of a file from having opened it once. Everything may be missing: another client wrote it. */
export interface Info {
  /** Pictures and videos, in pixels. */
  width?: number
  height?: number
  /** Sounds and videos, in seconds. */
  duration?: number
  sampleRate?: number
  channels?: number
  /** Models. `extent`: its size along x, y and z, in the file's own units. */
  triangles?: number
  vertices?: number
  meshes?: number
  materials?: number
  bones?: number
  clips?: number
  extent?: [number, number, number]
  /** Materials: how many pictures are on them. */
  textures?: number
  /** Packages: how many files are in it. */
  files?: number
  /** Why it could not be opened, in a few words; it is not tried again by itself. */
  failed?: string
  /** Ids of files of its Unity project (`.meta`) that were not in the collection: once they are, it looks different. */
  lacks?: string[]
}

/** What a file is, by its name. */
export type Kind = 'model' | 'material' | 'image' | 'audio' | 'video' | 'text' | 'package' | 'other'

export interface Person { id: string; handle: string; name: string }
export interface Member extends Person { access: Access; since: number }

export interface Version { id: string; at: number; by: string | null; size: number; current: boolean }

/** What was deleted and can come back. `parent`: the folder it was in. */
export interface Deleted { id: string; kind: 'folder' | 'file'; name: string; parent: string | null; at: number; by: string | null; size: number }

/** What happens to a file whose name is taken. */
export type Exists = 'replace' | 'number' | 'refuse'

export const keyOf = (c: { place: PlaceId; id: string }) => `${c.place}:${c.id}`
export const canEdit = (c: Collection) => c.access !== 'view'
