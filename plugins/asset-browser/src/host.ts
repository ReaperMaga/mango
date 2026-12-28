/**
 * What the Asset Browser needs from where it runs. Two places have it: Mango's desktop app (`desktop.ts`, through the
 * plugin API) and Mango Cloud's dashboard (`server/dashboard`, in a browser). Components and stores use this, never `mango` itself.
 */

import type { Collection, Entry, Person } from './model.ts'
import type { AssetSource, Transfer, UploadFile } from './data/source.ts'
import type { Viewer } from './viewer/types.ts'
import type { Disposable, PluginMenuRow, PluginUiComponents } from '../../mango-plugin'

export type { Disposable, PluginMenuRow }

export interface AssetHost {
  readonly where: 'desktop' | 'dashboard'
  /** Mango's own controls: use them for every button, field, menu and dialog. */
  readonly components: PluginUiComponents
  confirm(of: { title: string; body?: string; confirmLabel?: string; danger?: boolean }): Promise<boolean>
  prompt(of: { title: string; body?: string; value?: string; placeholder?: string; confirmLabel?: string }): Promise<string | null>
  menu(at: { x: number; y: number } | HTMLElement, rows: PluginMenuRow[]): Promise<void>
  toast(of: { title: string; body?: string; kind?: 'info' | 'success' | 'warning' | 'error'; action?: { label: string; run: () => void } }): void
  /** While a floating layer or a drag of our own is up (native browser views would cover it). */
  holdOverlay(): Disposable
  readonly mac: boolean

  /** Small things to remember: the view, sizes, the last collection. JSON. */
  readonly storage: { get<T>(key: string): T | undefined; set(key: string, value: unknown): void }
  log(message: string, error?: unknown): void

  /** Asks for files, or for a folder with everything in it. Empty when cancelled. */
  pick(what: 'files' | 'folder'): Promise<UploadFile[]>
  /** Files dropped on `el` from outside. `over` says whether they are above it. */
  onDrop(el: HTMLElement, on: { over(inside: boolean): void; drop(files: UploadFile[]): void }): Disposable
  /**
   * Writes files to the person's computer. `folder` is where each goes below the place they choose (or the browser's
   * downloads). Says where they went, or null when cancelled. A `.meta` is written only where what it is of was, and one that is
   * there already stays: a Unity project refers to its files by the ids in its own.
   */
  save(source: AssetSource, collection: Collection, files: SaveFile[], to: SavePlace, t?: Transfer): Promise<string | null>
  /** Where `save` can write to, the usual one first. The desktop: the project in view, another folder. A browser: downloads. */
  savePlaces(): SavePlace[]
  /** Shows a file of this computer in its file manager; missing where there is none. */
  reveal?(collection: Collection, entry: Entry | null): Promise<void>
  /** Asks for a folder of this computer to use as a collection; missing where there is none. */
  pickFolder?(): Promise<string | null>

  /** The Mango Cloud collections are shared on, and who the person is there; null (or missing) when there is none. Reactive. */
  cloud?(): CloudAccount | null
  /** Opens where a computer is connected to a Mango Cloud; missing where there is nothing to connect. */
  connectCloud?(): void
  /** Leads to where people get an account; missing where this person cannot invite anyone. */
  invite?(): void

  /** The viewer, loaded the first time. */
  viewer(): Promise<Viewer>
}

/** `host`: how people call the server, `url`: its dashboard. */
export interface CloudAccount { host: string; url: string; me: Person }
export interface SavePlace { id: string; label: string; icon: string }
/** `store.filesOf` makes these. `metaOf`: it is the `.meta` of that entry, which comes before it; people count and name only the others. */
export interface SaveFile { entry: Entry; folder: string; metaOf?: string }
