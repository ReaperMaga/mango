/** What is selected, as a file manager has it: the ids, the one the keys go on from, and the one a range starts at. */

import { computed, shallowRef, type ComputedRef, type Ref, type ShallowRef } from 'vue'
import type { Entry } from '../model.ts'

export interface Selection {
  readonly ids: Readonly<ShallowRef<ReadonlySet<string>>>
  readonly active: Readonly<ShallowRef<string | null>>
  /** Where everything shown is. */
  readonly index: ComputedRef<ReadonlyMap<string, number>>
  /** In the order they show. */
  readonly entries: ComputedRef<Entry[]>
  only(id: string): void
  toggle(id: string): void
  /** From where the last one began to here. `add`: beside what was selected. */
  range(to: string, add?: boolean): void
  /** The keys go on from here; nothing else changes. */
  focus(id: string | null): void
  set(ids: Iterable<string>, active?: string | null): void
  all(): void
  clear(): void
  /** Entries have other ids now. */
  remap(ids: ReadonlyMap<string, string>): void
  /** Drops what no longer shows. */
  prune(): void
}

export function createSelection(shown: Readonly<Ref<readonly Entry[]>>): Selection {
  const ids = shallowRef<ReadonlySet<string>>(new Set())
  const active = shallowRef<string | null>(null)
  let anchor: string | null = null
  /** What was there before the range began. */
  let base: ReadonlySet<string> = new Set()
  const index = computed<ReadonlyMap<string, number>>(() => new Map(shown.value.map((e, i) => [e.id, i])))
  const entries = computed(() => {
    const at = [...ids.value].flatMap(id => index.value.get(id) ?? [])
    return at.sort((a, b) => a - b).map(i => shown.value[i]!)
  })

  function set(next: Iterable<string>, now: string | null = active.value) {
    ids.value = new Set(next)
    active.value = now
  }

  return {
    ids,
    active,
    index,
    entries,
    only(id) {
      anchor = id
      base = new Set()
      if (ids.value.size === 1 && ids.value.has(id)) active.value = id
      else set([id], id)
    },
    toggle(id) {
      const next = new Set(ids.value)
      if (!next.delete(id)) next.add(id)
      anchor = id
      base = next
      set(next, id)
    },
    range(to, add = false) {
      const from = index.value.get(anchor ?? '') ?? index.value.get(active.value ?? '') ?? 0
      const end = index.value.get(to)
      if (end === undefined) return
      anchor ??= shown.value[from]?.id ?? null
      const between = shown.value.slice(Math.min(from, end), Math.max(from, end) + 1).map(e => e.id)
      set(add ? [...base, ...between] : between, to)
    },
    focus(id) { active.value = id },
    set(next, now) {
      set(next, now)
      anchor = now === undefined ? anchor : now
      base = ids.value
    },
    all() { set(shown.value.map(e => e.id), active.value ?? shown.value[0]?.id ?? null) },
    clear() {
      anchor = null
      base = new Set()
      if (ids.value.size) ids.value = new Set()
    },
    remap(renamed) {
      const now = (id: string) => renamed.get(id) ?? id
      if (![...ids.value, active.value ?? '', anchor ?? ''].some(id => renamed.has(id))) return
      anchor = anchor && now(anchor)
      base = new Set([...base].map(now))
      set([...ids.value].map(now), active.value && now(active.value))
    },
    prune() {
      const there = index.value
      if (active.value !== null && !there.has(active.value)) active.value = null
      if (anchor !== null && !there.has(anchor)) anchor = null
      if ([...ids.value].some(id => !there.has(id))) ids.value = new Set([...ids.value].filter(id => there.has(id)))
    },
  }
}
