<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useId, watch } from 'vue'
import { useAssets } from '../context.ts'
import type { Person } from '../model.ts'
import PersonName from './PersonName.vue'
import { strings } from './strings.ts'

/**
 * A field to add people by typing their names: Enter takes the marked one and the field is ready for the next. Those who are in
 * already are found too, so nobody wonders why a name is missing; choosing one leads to their row.
 */
const props = defineProps<{ others: readonly Person[]; inside: readonly Person[]; label: string; /** Nobody knows yet who there is. */ loading?: boolean }>()
const emit = defineEmits<{ pick: [person: Person]; find: [person: Person] }>()
const { Input } = useAssets().host.components

/** More than anyone reads: typing is quicker. */
const MOST = 50
const GAP = 4
const MARGIN = 8
const HEIGHT = 260

const uid = useId()
const query = ref('')
const open = ref(false)
const active = ref(0)
const box = ref<HTMLElement | null>(null)
const pop = ref<HTMLElement | null>(null)
const field = shallowRef<{ focus(o?: FocusOptions): void } | null>(null)
const style = ref<Record<string, string>>({})

const matching = (people: readonly Person[]) => {
  const words = query.value.toLowerCase().replaceAll('@', ' ').split(/\s+/).filter(Boolean)
  return people.filter(p => words.every(w => p.name.toLowerCase().includes(w) || p.handle.toLowerCase().includes(w)))
}
/** Names that begin with what was typed come first. */
const found = computed(() => {
  const start = query.value.trim().replace(/^@/, '').toLowerCase()
  const all = matching(props.others)
  const first = (p: Person) => p.name.toLowerCase().startsWith(start) || p.handle.toLowerCase().startsWith(start)
  return start ? [...all.filter(first), ...all.filter(p => !first(p))] : all
})
const rows = computed(() => [
  ...found.value.slice(0, MOST).map(person => ({ person, inside: false })),
  ...(query.value.trim() ? matching(props.inside).slice(0, 5).map(person => ({ person, inside: true })) : []),
])
const more = computed(() => Math.max(0, found.value.length - MOST))
watch(query, () => { active.value = 0 })
watch(() => rows.value.length, (n) => { active.value = Math.max(0, Math.min(active.value, n - 1)) })

function place() {
  const r = box.value?.getBoundingClientRect()
  if (!r) return
  const below = window.innerHeight - r.bottom - GAP - MARGIN
  const above = r.top - GAP - MARGIN
  const up = below < 140 && above > below
  style.value = {
    left: `${r.left}px`,
    width: `${r.width}px`,
    maxHeight: `${Math.min(HEIGHT, up ? above : below)}px`,
    ...(up ? { bottom: `${window.innerHeight - r.top + GAP}px` } : { top: `${r.bottom + GAP}px` }),
  }
}
function show() {
  if (open.value) return
  place()
  active.value = 0
  open.value = true
}
function hide() { open.value = false }
/** The dialog scrolled under it; its own list may. */
function onScroll(e: Event) { if (!pop.value?.contains(e.target as Node)) place() }
watch(open, (now) => {
  const on = now ? 'addEventListener' : 'removeEventListener'
  window[on]('resize', place)
  window[on]('scroll', onScroll, true)
})
onBeforeUnmount(hide)
onBeforeUnmount(() => {
  window.removeEventListener('resize', place)
  window.removeEventListener('scroll', onScroll, true)
})

function type(text: string | number) {
  query.value = String(text)
  show()
}
function pick(at: number) {
  const row = rows.value[at]
  if (!row) return
  // Someone going down the whole list wants the next one; who typed a name types another.
  if (query.value.trim() || row.inside) hide()
  query.value = ''
  if (row.inside) emit('find', row.person)
  else emit('pick', row.person)
}
function step(by: number) {
  if (!open.value) return show()
  const n = rows.value.length
  if (n) active.value = (active.value + by + n) % n
  void nextTick(() => pop.value?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' }))
}
function onKey(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'ArrowDown') step(1)
  else if (e.key === 'ArrowUp') step(-1)
  else if (e.key === 'Enter') {
    if (open.value) pick(active.value)
    else show()
  } else if (e.key === 'Escape' && open.value) hide()
  else return
  e.preventDefault()
  e.stopPropagation()
}
defineExpose({ focus: () => field.value?.focus() })
</script>

<template>
  <div ref="box" class="ab-pick" :data-own-escape="open ? '' : undefined">
    <component
      :is="Input"
      ref="field"
      :model-value="query"
      icon="user-plus"
      :placeholder="strings.addPlaceholder"
      :aria-label="label"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="open"
      :aria-controls="open ? uid : undefined"
      :aria-activedescendant="open && rows.length ? `${uid}-${active}` : undefined"
      @update:model-value="type"
      @click="show"
      @blur="hide"
      @keydown="onKey"
    />
    <Teleport to="body">
      <!-- The focus stays in the field: a press in here must not take it. -->
      <div v-if="open" ref="pop" class="pop ab-pick__pop" :style="style" @mousedown.prevent>
        <div :id="uid" role="listbox" :aria-label="label">
          <div
            v-for="(row, i) in rows"
            :id="`${uid}-${i}`"
            :key="row.person.id"
            class="pop-row"
            :class="{ 'is-active': i === active }"
            role="option"
            :aria-selected="i === active"
            @pointermove="active = i"
            @click="pick(i)"
          >
            <PersonName class="pop-label" :person="row.person" />
            <span v-if="row.inside" class="pop-aside">{{ strings.already }}</span>
          </div>
        </div>
        <p v-if="!rows.length" class="ab-pick__note" role="status">{{ loading ? strings.loading : query.trim() ? strings.noSuchPerson(query.trim()) : strings.everyoneIn }}</p>
        <p v-else-if="more" class="ab-pick__note">{{ strings.morePeople(more) }}</p>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.ab-pick { flex: 1; min-width: 0; }
/* Over the dialog it belongs to. */
.ab-pick__pop { position: fixed; z-index: 80; overflow-y: auto; }
.ab-pick__note { margin: 0; padding: 4px 8px; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); overflow-wrap: anywhere; }
.pop-row.is-active :deep(.ab-person__handle) { color: var(--fg-muted); }
</style>
