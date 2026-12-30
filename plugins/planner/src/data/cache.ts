/**
 * What was last read from a planner server, kept on this computer: shown when Mango starts while the server cannot be
 * reached, so shared boards do not vanish and changes that wait can be seen. Never the truth: once the server answers,
 * everything is read again.
 *
 * In the webview's IndexedDB, one record per document, so a change costs one small write. Anything that goes wrong here
 * only means there is less to show offline.
 */

import type { SourceDoc } from './source.ts'

/** `key` is the space and person (`SourcePlace.key`); `list` a collection's id, or `''` for the collections themselves. */
export interface DocCache {
  /** The documents of a list, or null when it was never read whole. */
  read(key: string, list: string): Promise<SourceDoc[] | null>
  /** A list as it was just read: what is not in it goes. */
  replace(key: string, list: string, docs: readonly SourceDoc[]): Promise<void>
  /** Documents heard of. Those of lists never read are left out by `read`. Tombstones go. */
  put(key: string, docs: readonly SourceDoc[]): Promise<void>
  /** Forgets a space: disconnected, or its token ended. */
  forget(key: string): Promise<void>
}

const listOf = (d: SourceDoc) => (d.kind === 'collection' ? '' : d.collectionId)

const DB = 'mango-planner'
const DOCS = 'docs'
/** `[key, list]`: which lists were read whole. */
const LISTS = 'lists'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore(DOCS)
      r.result.createObjectStore(LISTS)
    }
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error ?? new Error('IndexedDB is not available.'))
    r.onblocked = () => reject(new Error('IndexedDB is blocked.'))
  })
}

const done = (t: IDBTransaction) => new Promise<void>((resolve, reject) => {
  t.oncomplete = () => resolve()
  t.onerror = t.onabort = () => reject(t.error ?? new Error('IndexedDB failed.'))
})
const answer = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error ?? new Error('IndexedDB failed.'))
})
/** Everything whose key starts like this: an array sorts after every text. */
const under = (...start: string[]) => IDBKeyRange.bound(start, [...start, []])

/** Null where there is none (tests, a webview without it). */
export function browserCache(warn: (...args: unknown[]) => void): DocCache | null {
  if (typeof indexedDB === 'undefined') return null
  let db: Promise<IDBDatabase> | null = null
  let told = false
  /** In order, and never in the way of what asked: a failure is told once. */
  let last: Promise<unknown> = Promise.resolve()
  function run<T>(work: (db: IDBDatabase) => Promise<T>, otherwise: T): Promise<T> {
    const job = last.then(async () => {
      try {
        return await work(await (db ??= open()))
      } catch (e) {
        db = null
        if (!told) warn('What the planner server has cannot be kept for offline:', e)
        told = true
        return otherwise
      }
    })
    last = job
    return job
  }
  return {
    read: (key, list) => run(async (db) => {
      const t = db.transaction([DOCS, LISTS])
      const [known, docs] = await Promise.all([answer(t.objectStore(LISTS).get([key, list])), answer(t.objectStore(DOCS).getAll(under(key, list)))])
      return known ? docs as SourceDoc[] : null
    }, null),
    replace: (key, list, docs) => run(async (db) => {
      const t = db.transaction([DOCS, LISTS], 'readwrite')
      const store = t.objectStore(DOCS)
      store.delete(under(key, list))
      for (const d of docs) if (d.data) store.put(d, [key, list, d.id])
      t.objectStore(LISTS).put(true, [key, list])
      await done(t)
    }, undefined),
    put: (key, docs) => run(async (db) => {
      const t = db.transaction(DOCS, 'readwrite')
      const store = t.objectStore(DOCS)
      for (const d of docs) {
        if (d.data) store.put(d, [key, listOf(d), d.id])
        else store.delete([key, listOf(d), d.id])
      }
      await done(t)
    }, undefined),
    forget: key => run(async (db) => {
      const t = db.transaction([DOCS, LISTS], 'readwrite')
      t.objectStore(DOCS).delete(under(key))
      t.objectStore(LISTS).delete(under(key))
      await done(t)
    }, undefined),
  }
}
