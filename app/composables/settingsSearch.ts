import type { ComputedRef, InjectionKey, Ref } from 'vue'

/**
 * Searching Settings: the results show the real rows of each matching page, so a setting can be changed
 * right there. SettingsView provides the query; every row (SettingsRow, SettingsItem, or a custom row through
 * `useSettingsMatch`) decides whether it matches, and reports a hit to the group and page around it, which
 * hide themselves when nothing inside them matched. Outside a search (empty query) everything shows.
 */

/** The trimmed, lower-cased query; '' when not searching. */
const QUERY: InjectionKey<Ref<string>> = Symbol('settings-query')
/** Hit registries of the enclosing group and page, innermost last. */
const HITS: InjectionKey<Array<Set<symbol>>> = Symbol('settings-hits')
/** True when an enclosing group or page matched by its own title: everything inside shows. */
const WHOLE: InjectionKey<ComputedRef<boolean>> = Symbol('settings-whole')

export function provideSettingsQuery(query: Ref<string>) {
  provide(QUERY, computed(() => query.value.trim().toLowerCase()))
}

/** Whether every word of the query is in one of the texts. */
export function matchesQuery(query: string, texts: Array<string | null | undefined>) {
  if (!query) return true
  const hay = texts.filter(Boolean).join(' ').toLowerCase()
  return query.split(/\s+/).every(w => hay.includes(w))
}

/** The current query ('' when not searching). */
export function useSettingsQuery() {
  return inject(QUERY, ref(''))
}

/**
 * A container (a group, a page) in a search: a registry its rows report hits to, whether its own title
 * matched (then all of it shows), and whether it shows at all.
 */
export function useSettingsScope(title: () => string | undefined) {
  const query = useSettingsQuery()
  const parents = inject(HITS, [])
  const parentWhole = inject(WHOLE, computed(() => false))
  const hits = reactive(new Set<symbol>())
  const own = computed(() => !!query.value && !!title() && matchesQuery(query.value, [title()]))
  const whole = computed(() => parentWhole.value || own.value)
  provide(HITS, [...parents, hits])
  provide(WHOLE, whole)
  // A title match counts as a hit for the containers around this one.
  report(parents, own)
  const searching = computed(() => !!query.value)
  const shown = computed(() => !searching.value || whole.value || hits.size > 0)
  return { searching, shown, whole }
}

/** A row in a search: whether it shows, reporting a hit to the containers around it when it matches. */
export function useSettingsMatch(texts: () => Array<string | null | undefined>) {
  const query = useSettingsQuery()
  const parents = inject(HITS, [])
  const whole = inject(WHOLE, computed(() => false))
  const hit = computed(() => !!query.value && matchesQuery(query.value, texts()))
  report(parents, hit)
  const shown = computed(() => !query.value || whole.value || hit.value)
  return { shown, hit }
}

function report(registries: Array<Set<symbol>>, on: Ref<boolean>) {
  const me = Symbol('hit')
  watch(on, (v) => {
    for (const r of registries) {
      if (v) r.add(me)
      else r.delete(me)
    }
  }, { immediate: true })
  onBeforeUnmount(() => { for (const r of registries) r.delete(me) })
}

/** Opens the page a search result belongs to (provided around each page in the results). */
export const OPEN_PAGE: InjectionKey<() => void> = Symbol('settings-open-page')
