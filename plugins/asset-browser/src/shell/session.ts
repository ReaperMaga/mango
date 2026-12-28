/** What all tabs of one window share: the store and its connection, and where each folder was left. */

import { inject, shallowRef, type InjectionKey, type ShallowRef } from 'vue'
import type { Route } from '../context.ts'
import type { AssetHost } from '../host.ts'
import { canEdit, type Entry, type Info } from '../model.ts'
import type { AssetStore } from '../store/index.ts'
import { canMake } from '../store/thumbs.ts'
import { createSelection, type Selection } from './selection.ts'

/** Files on their way to the person's computer. */
export interface Saving {
  readonly what: string
  readonly done: number
  readonly total: number
  cancel(): void
}

/** An entry and how far below the top of the view it is. */
export interface Anchor { id: string; dy: number }
/** What a tab that is made anew (another one was in front) puts back. */
export interface Place { top: number; active: string | null; anchor: Anchor | null }

/** What the tab is asked for from outside: the command palette. */
export type Wish = 'new' | 'add'

export interface SessionOptions {
  host: AssetHost
  store: AssetStore
  /** Tries the Mango Cloud again now. */
  retry(): void
  /** Shows a file in a tab of its own, or a place in the main one; missing where there are no tabs. */
  openTab?(route: Route, title: string): void
  /** Shows what was saved in `dir`; null when that cannot be done there. */
  showSaved?(dir: string): (() => void) | null
}

export interface Session extends SessionOptions {
  readonly places: Map<string, Place>
  /** What is selected in the list, for as long as the window: another tab in front does not lose it. */
  readonly selection: Selection
  readonly saving: ShallowRef<Saving | null>
  readonly wish: ShallowRef<Wish | null>
  /** What a preview found out, for the kinds nobody makes a thumbnail of. */
  learned(key: string, entry: Entry, info: Info): void
}

export const SESSION: InjectionKey<Session> = Symbol('assets session')

export function useSession(): Session {
  const session = inject(SESSION)
  if (!session) throw new Error('Used outside of the Asset Browser.')
  return session
}

export function createSession(options: SessionOptions): Session {
  const { host, store } = options
  return {
    ...options,
    places: new Map(),
    selection: createSelection(store.shown),
    saving: shallowRef(null),
    wish: shallowRef(null),
    learned(key, entry, info) {
      // A model or picture gets it together with its thumbnail: saved without one, it would never have one.
      if (entry.look !== 'none' || canMake(entry)) return
      const collection = store.collectionOf(key)
      const source = store.sourceOf(key)
      store.amend(key, entry.id, entry.version, { info, look: 'info' })
      if (!source || !collection || !canEdit(collection)) return
      source.look(collection.id, entry, { info, thumb: null }).catch(e => host.log(`Saving what ${entry.name} is`, e))
    },
  }
}
