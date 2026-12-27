/** What every component of the Asset Browser gets: where it runs, the store, and where in it the tab is. */

import { inject, type ComputedRef, type InjectionKey } from 'vue'
import type { AssetHost } from './host.ts'
import type { AssetStore } from './store/index.ts'

/** The tab view's id, and the key of its one main tab per project. */
export const VIEW_ID = 'assets'
export const TAB_KEY = 'main'

/** Where the tab is: its state, so it comes back after a restart. */
export interface Route {
  /** `keyOf` a collection; null: the last one, or the start screen. */
  collection: string | null
  folder?: string | null
  /** A file open as a page. */
  file?: string
  /** The tab is this file's own: a page and no list. */
  own?: true
}

export interface Assets {
  readonly host: AssetHost
  readonly store: AssetStore
  readonly route: ComputedRef<Route>
  /**
   * Changes what is given (`undefined` clears), keeps the rest; another collection starts at its top without a file. `replace`: not a
   * step of the person's own, or one they would not want to go back through (from file to file).
   */
  go(route: Partial<Route>, replace?: boolean): void
}

export const ASSETS: InjectionKey<Assets> = Symbol('assets')

export function useAssets(): Assets {
  const assets = inject(ASSETS)
  if (!assets) throw new Error('Used outside of the Asset Browser.')
  return assets
}

/** A tab's state as a route, whatever an older version kept there. */
export function readRoute(state: unknown): Route | null {
  if (!state || typeof state !== 'object') return null
  const { collection, folder, file, own } = state as Record<string, unknown>
  const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
  return { collection: text(collection) ?? null, folder: text(folder) ?? null, ...(text(file) ? { file: text(file), ...(own === true ? { own } : {}) } : {}) }
}
