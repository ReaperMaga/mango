import type { ComputedRef, InjectionKey } from 'vue'
import type { LoreBranch, LoreRepoDetail, LoreRevision } from '@/api/types'
import { ApiError } from '@/api/http'
import { reason } from '@/api/errors'
import { keptLore, loreUrl, readLore } from '@/api/lore'
import { atQuery, repoAddress, type LoreAt } from '@/utils/loreAt'
import { useSession } from '@/stores/session'

/** The repository a page shows and where in it: `pages/lore/[...repo].vue` provides it to its views. */
export interface LoreRepoHere {
  repo: ComputedRef<LoreRepoDetail>
  at: ComputedRef<LoreAt>
  /** The branch looked at. Null when the address names one that is not there. */
  branch: ComputedRef<LoreBranch | null>
  /** The revision looked at: the address's, or the branch's newest. Null in a branch without one. */
  rev: ComputedRef<string | null>
  /** Another one than the branch's newest. */
  other: ComputedRef<boolean>
  /** The address of a place in this repository, on the same branch. */
  to: (at: Partial<LoreAt>) => { path: string; query: Record<string, string | undefined> }
  /** What was asked for is on the page: the keyboard and the scroll position go where they belong. */
  settle: () => void
}
const HERE: InjectionKey<LoreRepoHere> = Symbol('lore-repo')
export const provideLoreRepo = (here: LoreRepoHere) => provide(HERE, here)
export const useLoreRepo = () => inject(HERE)!

export const loreTo = (name: string, at: Partial<LoreAt> = {}) => ({ path: repoAddress(name), query: atQuery(at) })
/** A revision's page. */
export const changeAt = (r: Pick<LoreRevision, 'rev'>): Partial<LoreAt> => ({ view: 'change', rev: r.rev })

/** How long the last place stays, dimmed by nothing but not to be used, before "Loading" takes over. */
const HOLD = 300

/**
 * Reads what belongs to the place on the page, and again when that changes. An answer for a place already left is dropped.
 * `ask` gives what to read (`loreUrl`'s last two), and `place`: while that stays the same (a branch got something newer)
 * what is shown stays until the new is there. Null: nothing to read.
 */
export function useLoreRead<T>(ask: () => { what: string; values: Record<string, string | null | undefined>; place: string } | null) {
  const here = useLoreRepo()
  const session = useSession()
  const data = shallowRef<T | null>(null)
  const error = ref<string | null>(null)
  const code = ref<string | null>(null)
  const loading = ref(false)
  /** What is shown belongs to the place before. */
  const stale = ref(false)
  let turn = 0
  let hold: ReturnType<typeof setTimeout> | undefined
  let place: string | null = null
  /** Something newer could not be read: asked for again with the next look at the repository. */
  let behind = false

  const url = computed(() => { const a = ask(); return a && loreUrl(here.repo.value.id, a.what, a.values) })
  function take(got: T) {
    clearTimeout(hold)
    behind = false
    data.value = got
    error.value = code.value = null
    stale.value = loading.value = false
    here.settle()
  }
  async function load() {
    const mine = ++turn
    const at = url.value
    const now = ask()?.place ?? null
    const moved = now !== place
    place = now
    clearTimeout(hold)
    behind = false
    if (!at) { data.value = null; error.value = code.value = null; stale.value = loading.value = false; return }
    const known = keptLore<T>(at)
    if (known !== undefined) return take(known)
    loading.value = true
    if (moved) {
      error.value = code.value = null
      stale.value = !!data.value
      hold = setTimeout(() => { data.value = null; stale.value = false }, HOLD)
    }
    try {
      const got = await readLore<T>(at)
      if (mine === turn) take(got)
    } catch (e) {
      if (mine !== turn) return
      loading.value = false
      // Something newer of the same place could not be read: what is there stays, and is asked for again later.
      if (data.value && !stale.value) { behind = true; return }
      clearTimeout(hold)
      data.value = null
      stale.value = false
      error.value = reason(e)
      code.value = e instanceof ApiError ? e.code : null
      here.settle()
    }
  }
  watch(url, load, { immediate: true })
  watch(here.repo, () => { if (behind) void load() })
  watch(() => session.back, () => { if (!data.value) void load() })
  onBeforeUnmount(() => { turn++; clearTimeout(hold) })
  return { data, error, code, loading, stale, load }
}

/** A long list, a part at a time. */
export function useShown<T>(all: () => readonly T[], part: number, of: () => unknown) {
  const count = ref(part)
  watch(of, () => { count.value = part })
  const shown = computed(() => all().slice(0, count.value))
  const rest = computed(() => Math.max(0, all().length - count.value))
  return { shown, rest, more: () => { count.value += part } }
}
