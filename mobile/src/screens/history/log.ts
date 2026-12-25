import { createStore } from 'zustand/vanilla'
import type { GitGraph, GitGraphCommit } from '~/types/ipc'
import { createLaneLayout, looksLikeHash, parseLogQuery, sameCommits, type GraphRow } from '~/utils/gitLog'
import { MAX_PAGE, type GraphQuery } from '@/remote/gitBatch/graph'

/**
 * What the History screen shows: the pages read so far with their lanes, the search, and what went wrong. The phone's
 * `useGitLogView.ts`: the same rules, without a selection.
 */

/** Smaller than the desktop's: a phone shows a dozen rows, over a slower line. */
export const PAGE = 100
/** A search of this many digits is a hash somebody pasted: its commit opens at once. Shorter ones may be words. */
export const OPENS_AT = 7

export interface LogState {
  phase: 'loading' | 'ready' | 'error'
  /** Why nothing could be read, or (over a list) why it could not be read again. */
  error: string
  commits: GitGraphCommit[]
  /** Each commit's row of the graph; empty while searching, as the commits between are missing. */
  rows: GraphRow[]
  /** The most columns any row uses. */
  lanes: number
  more: boolean
  loadingMore: boolean
  /** Why the next page could not be read. */
  moreError: string
  refreshing: boolean
  head: string | null
  /** The branch that is checked out; null on none. */
  branch: string | null
  /** The one branch it is held to (`CURRENT_BRANCH`: whichever is checked out); null: all of them. */
  ref: string | null
  /** The search the list answers. */
  text: string
  author: string
  /** The commit whose hash was searched for; it leads the list. */
  hit: GitGraphCommit | null
}

const START: LogState = {
  phase: 'loading', error: '', commits: [], rows: [], lanes: 1, more: false, loadingMore: false, moreError: '', refreshing: false, head: null, branch: null, ref: null,
  text: '', author: '', hit: null,
}

export const isSearch = (s: Pick<LogState, 'text' | 'author' | 'hit'>) => !!(s.text || s.author || s.hit)

/** What went wrong as it was said: the screen knows some of it by its English, and translates it where it shows. */
const rawOf = (e: unknown) => (e instanceof Error ? e.message : String(e)).trim()

/** What git is asked for: everything, or one branch. */
const refsOf = (ref: string | null) => (ref === null ? null : [ref])

/** `read` answers one page; `open` shows a commit whose hash was searched for. */
export function createLog(read: (q: GraphQuery) => Promise<GitGraph>, open: (hash: string) => void = () => {}) {
  const store = createStore<LogState>(() => START)
  const { getState: get, setState: set } = store
  let layout = createLaneLayout()
  /** Raised by every load: an answer to an older one is dropped. */
  let token = 0
  /** The end of the list was reached while something else was being read. */
  let owed = false
  /** A search whose hash is still being looked up. */
  let looking: string | null = null

  const lay = (commits: GitGraphCommit[]) => (isSearch(get()) ? [] : commits.map(layout.place))
  const widest = (rows: GraphRow[], from: number) => rows.reduce((max, r) => Math.max(max, r.width), from)

  async function load(keep: boolean, atLeast = PAGE) {
    const mine = ++token
    const kept = keep && get().phase === 'ready'
    set(kept ? { refreshing: true, loadingMore: false } : { phase: 'loading', error: '', commits: [], rows: [], lanes: 1, more: false, loadingMore: false, moreError: '', refreshing: false })
    const { text, author, ref } = get()
    // As far back as was loaded, so the view stays where it is.
    const want = kept ? Math.max(atLeast, get().commits.length) : PAGE
    const list: GitGraphCommit[] = []
    let more = true
    let head: string | null = null
    let branch: string | null = null
    let { hit } = get()
    try {
      while (more && list.length < want) {
        const page = await read({ skip: list.length, limit: Math.min(MAX_PAGE, want - list.length), text, author, refs: refsOf(ref) })
        if (mine !== token) return
        list.push(...page.commits)
        head = page.head
        branch = page.branch
        more = page.more && page.commits.length > 0
      }
      // The commit a hash named leads the list, with the marks it has now.
      if (kept && hit) {
        hit = await resolve(hit.hash) ?? hit
        if (mine !== token) return
      }
    } catch (e) {
      if (mine === token) set({ ...(kept ? {} : { phase: 'error' }), error: rawOf(e), refreshing: false })
      return
    }
    const done = { phase: 'ready', error: '', moreError: '', refreshing: false, head, branch, more, hit } as const
    // Nothing new: the list stays the very same, and with it the place in it.
    if (kept && sameCommits(get().commits, list)) set(done)
    else {
      layout = createLaneLayout()
      const rows = lay(list)
      set({ ...done, commits: list, rows, lanes: widest(rows, 1) })
    }
    if (owed) await loadMore()
  }

  async function loadMore() {
    const s = get()
    // A refresh reads the same pages again, and a next page would race it: it comes after.
    owed = s.refreshing
    if (s.phase !== 'ready' || !s.more || s.loadingMore || s.refreshing) return
    const mine = token
    set({ loadingMore: true, moreError: '' })
    try {
      const page = await read({ skip: s.commits.length, limit: PAGE, text: s.text, author: s.author, refs: refsOf(s.ref) })
      if (mine !== token) return
      const known = new Set(s.commits.map(c => c.hash))
      // Commits came or went since the first page, so this one starts elsewhere: read it all again, one page further.
      if (page.head !== s.head || page.commits.some(c => known.has(c.hash))) return void await load(true, s.commits.length + PAGE)
      const rows = lay(page.commits)
      set({
        commits: s.commits.concat(page.commits), rows: s.rows.concat(rows), lanes: widest(rows, s.lanes),
        more: page.more && page.commits.length > 0, loadingMore: false,
      })
    } catch (e) {
      if (mine === token) set({ loadingMore: false, moreError: rawOf(e) })
    }
  }

  /** The commit a hash means; null when it is none here, or could not be read (then the search says why). */
  async function resolve(hash: string): Promise<GitGraphCommit | null> {
    try {
      const found = (await read({ refs: [hash.toLowerCase()], limit: 1 })).commits[0]
      // A branch may be called `beef`.
      return found?.hash.startsWith(hash.toLowerCase()) ? found : null
    } catch {
      return null
    }
  }

  async function search(query: string) {
    const q = query.trim()
    const next = parseLogQuery(q)
    const mine = ++token
    let hit: GitGraphCommit | null = null
    looking = null
    if (looksLikeHash(q)) {
      set({ phase: 'loading', error: '', commits: [], rows: [], lanes: 1, more: false, moreError: '', refreshing: false, loadingMore: false, ...next, hit: null })
      looking = query
      hit = await resolve(q)
      if (mine !== token) return
      looking = null
    }
    const s = get()
    if (!hit && !s.hit && s.phase === 'ready' && s.text === next.text && s.author === next.author) return
    set({ ...next, hit })
    if (hit && q.length >= OPENS_AT) open(hit.hash)
    await load(false)
  }

  /** Hold the history to one branch, or show all of them again. The search stays. */
  async function show(ref: string | null) {
    if (ref === get().ref) return
    set({ ref })
    await (looking === null ? load(false) : search(looking))
  }

  return {
    store,
    load: () => load(false),
    refresh: () => load(true),
    loadMore,
    search,
    show,
    /** The screen is gone: whatever is still on its way is dropped. */
    stop: () => { token++ },
  }
}

export type Log = ReturnType<typeof createLog>

/** What the list draws: the commit a hash named, then the rest. */
export const listed = (s: LogState): GitGraphCommit[] => (s.hit ? [s.hit, ...s.commits.filter(c => c.hash !== s.hit!.hash)] : s.commits)
