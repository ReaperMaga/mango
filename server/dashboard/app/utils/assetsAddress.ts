import type { Route } from '@asset-browser/context'

/** Where one is in the Asset Browser, as the page's address: `/assets/<collection>?folder=<id>&file=<id>`, so that it can be sent to someone. */

const PLACE = 'cloud:'

export function addressOf({ collection, folder, file }: Route): string {
  if (!collection) return '/assets'
  const query = new URLSearchParams()
  if (folder) query.set('folder', folder)
  if (file) query.set('file', file)
  const id = collection.startsWith(PLACE) ? collection.slice(PLACE.length) : collection
  return `/assets/${encodeURIComponent(id)}${query.size ? `?${query}` : ''}`
}

export function routeOf(at: string | string[] | undefined, query: Record<string, unknown>): Route {
  const id = Array.isArray(at) ? at[0] : at
  const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
  if (!id) return { collection: null }
  return { collection: PLACE + id, folder: text(query.folder) ?? null, ...(text(query.file) ? { file: text(query.file) } : {}) }
}
