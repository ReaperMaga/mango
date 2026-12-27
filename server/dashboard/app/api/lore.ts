import { api } from './http'

/** Reading Lore's repositories (`lore/browse` in docs/development/mango-cloud.md). */
const base = (repo: string) => `/api/lore/repos/${encodeURIComponent(repo)}`
type Values = Record<string, string | null | undefined>

export function loreUrl(repo: string, what = '', values: Values = {}): string {
  const query = new URLSearchParams(Object.entries(values).filter((e): e is [string, string] => !!e[1])).toString()
  return `${base(repo)}${what && `/${what}`}${query && `?${query}`}`
}

/* What a revision holds never changes: what was read of one is kept while its repository is open, so going back is at once. */
const KEEP = 80
const kept = new Map<string, unknown>()
/** Counts the clearings: what was asked for before one is not kept after it. */
let era = 0
export const forgetLore = () => { era++; kept.clear() }
export const keptLore = <T>(url: string) => kept.get(url) as T | undefined
/** Only for addresses that name a revision. */
export async function readLore<T>(url: string): Promise<T> {
  const known = keptLore<T>(url)
  if (known !== undefined) return known
  const mine = era
  const got = await api<T>('GET', url)
  if (mine !== era) return got
  kept.set(url, got)
  if (kept.size > KEEP) kept.delete(kept.keys().next().value!)
  return got
}

/** A file's own bytes, for `<img>` and downloads. The preview's simulated server puts its own in place (`mock/lore.ts`). */
let raw = (url: string) => url
export const setRaw = (r: (url: string) => string) => { raw = r }
export const rawUrl = (repo: string, rev: string, path: string, download = false) =>
  raw(loreUrl(repo, 'raw', { rev, path, download: download ? '1' : null }))
