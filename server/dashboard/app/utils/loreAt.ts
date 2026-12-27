/**
 * Where someone is in a Lore repository, and its address: `/lore/<name>?view=…&branch=…&path=…&rev=…`. Everything that
 * makes the place is in it, so a reload, back, forward and a link sent to someone lead to the same one. Plain Node testable.
 */
export type LoreView = 'files' | 'file' | 'history' | 'change' | 'branches' | 'people'
export interface LoreAt {
  view: LoreView
  /** A branch's name; null for the default one. */
  branch: string | null
  /** Relative to the repository, with `/`; empty for its top. */
  path: string
  /** A revision instead of the branch's newest. For `change`: the one shown. */
  rev: string | null
}
/** As vue-router takes it (`LocationQueryRaw`). */
export type Query = Record<string, string | undefined>

const VIEWS: readonly string[] = ['file', 'history', 'change', 'branches', 'people']

/**
 * A repository's page. The name's slashes stay slashes. Dots are written as `%2E`: for whatever serves files (`pnpm server:dev`,
 * a proxy) an address whose last part has a dot may be a file, not a page. Mango Cloud takes one typed with its dot too.
 */
export const repoAddress = (name: string) => `/lore/${name.split('/').map(s => encodeURIComponent(s).replaceAll('.', '%2E')).join('/')}`

/** "a//b/../c/" -> "a/b/c": only names, so that a typed address cannot leave the repository. */
export const cleanPath = (path: string) => path.split('/').filter(s => s && s !== '.' && s !== '..').join('/')

export function readAt(query: Record<string, unknown>): LoreAt {
  const one = (key: string) => {
    const v = Array.isArray(query[key]) ? query[key][0] : query[key]
    return typeof v === 'string' ? v : ''
  }
  const path = cleanPath(one('path'))
  const rev = /^[0-9a-f]{4,128}$/i.test(one('rev')) ? one('rev').toLowerCase() : null
  let view = (VIEWS.includes(one('view')) ? one('view') : 'files') as LoreView
  // An address that names too little shows the nearest place that needs no more.
  if (view === 'change' && !rev) view = 'history'
  if (view === 'file' && !path) view = 'files'
  return { view, branch: one('branch') || null, path, rev }
}

export function atQuery(at: Partial<LoreAt>): Query {
  const view = at.view ?? 'files'
  const placed = view === 'files' || view === 'file' || view === 'history'
  return {
    view: view === 'files' ? undefined : view,
    branch: at.branch || undefined,
    path: (placed && at.path) || undefined,
    rev: ((placed || view === 'change') && at.rev) || undefined,
  }
}

/** The folders over a path and the thing itself: "a/b" -> a, a/b. */
export function crumbs(path: string): { name: string; path: string }[] {
  const names = path.split('/').filter(Boolean)
  return names.map((name, i) => ({ name, path: names.slice(0, i + 1).join('/') }))
}
export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
export const within = (folder: string, name: string) => (folder ? `${folder}/${name}` : name)
