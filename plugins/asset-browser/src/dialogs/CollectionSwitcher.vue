<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, useId, watch } from 'vue'
import { useAssets } from '../context.ts'
import { keyOf, type Collection, type PlaceId } from '../model.ts'
import type { PlaceState } from '../store/index.ts'
import { usePlaces } from './places.ts'
import { strings } from './strings.ts'

/** The collections to switch to, by where they are: what a popover shows. Arrows and Enter act on the list, typing narrows it. */
const props = defineProps<{ currentKey: string | null }>()
const emit = defineEmits<{ pick: [key: string]; create: []; /** Done here: backed out, or something else opens. */ leave: [] }>()
const { host, store } = useAssets()
const { Button, Icon, Search } = host.components
const { label, connect } = usePlaces()

/** Up to this many are seen at a glance. */
const FEW = 8

const uid = useId()
const query = ref('')
const active = ref(0)
const root = ref<HTMLElement | null>(null)
const field = shallowRef<{ focus(o?: FocusOptions): void } | null>(null)

const searches = computed(() => store.collections.value.length > FEW)
interface Row { id: string; run: () => void; collection?: Collection }
interface Group { id: PlaceId; label: string; state: string | null; message: string | null; again: boolean; rows: Row[] }

const words = computed(() => query.value.toLowerCase().split(/\s+/).filter(Boolean))
function stateOf(p: PlaceState, count: number): Pick<Group, 'state' | 'message' | 'again'> {
  if (!p.online) return { state: p.ready ? strings.offline : null, message: p.ready ? null : p.message ?? strings.offline, again: false }
  if (p.ready) return { state: null, message: count ? null : strings.noneThere, again: false }
  return { state: null, message: p.error ?? strings.loading, again: !!p.error && !p.loading }
}
/** Mango Cloud first, also while it is not there yet. */
const places = computed(() => [...store.places.value].sort((a, b) => Number(b.id === 'cloud') - Number(a.id === 'cloud')))
const groups = computed<Group[]>(() => places.value.map((p) => {
  const all = store.collections.value.filter(c => c.place === p.id)
  const rows = all
    .filter(c => words.value.every(w => c.name.toLowerCase().includes(w)))
    .map(c => ({ id: keyOf(c), collection: c, run: () => emit('pick', keyOf(c)) }))
  return { id: p.id, label: label(p.id), ...stateOf(p, all.length), rows }
}).filter(g => !words.value.length || g.rows.length))
const tail = computed<Row[]>(() => [
  ...(connect.value && !words.value.length ? [{ id: 'connect', run: () => { emit('leave'); connect.value?.() } }] : []),
  { id: 'new', run: () => emit('create') },
])
const rows = computed(() => [...groups.value.flatMap(g => g.rows), ...tail.value])
const at = computed(() => new Map(rows.value.map((r, i) => [r.id, i])))
const none = computed(() => words.value.length > 0 && !groups.value.length)
const note = (c: Collection) => (c.missing ? strings.folderMissing : c.access === 'view' ? strings.viewOnly : null)

/** The mark stands on the collection that is open until someone moves it, also when the list comes later. */
let moved = false
watch(query, () => {
  // A name that begins with what was typed is meant before one that only has it somewhere.
  const text = query.value.trim().toLowerCase()
  active.value = Math.max(0, rows.value.findIndex(r => !!text && r.collection?.name.toLowerCase().startsWith(text)))
  moved = true
})
watch(rows, (now) => { active.value = moved ? Math.max(0, Math.min(active.value, now.length - 1)) : at.value.get(props.currentKey ?? '') ?? 0 }, { immediate: true })
watch(searches, () => nextTick(focus))

function focus() { (field.value ?? root.value)?.focus({ preventScroll: true }) }
function mark(id: string) { active.value = at.value.get(id)!; moved = true }
function reveal() { void nextTick(() => root.value?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' })) }
function onKey(e: KeyboardEvent) {
  if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
  const n = rows.value.length
  // The one button in here answers for itself.
  if ((e.target as HTMLElement).closest('button') && e.key !== 'Escape') return
  if (e.key === 'ArrowDown') active.value = (active.value + 1) % n
  else if (e.key === 'ArrowUp') active.value = (active.value + n - 1) % n
  else if (e.key === 'Home' && !query.value) active.value = 0
  else if (e.key === 'End' && !query.value) active.value = n - 1
  else if (e.key === 'Enter' || (e.key === ' ' && !searches.value)) rows.value[active.value]?.run()
  else if (e.key === 'Escape') emit('leave')
  else return
  moved = true
  e.preventDefault()
  e.stopPropagation()
  reveal()
}
onMounted(() => {
  void nextTick(() => { focus(); reveal() })
})
defineExpose({ focus })
</script>

<template>
  <div
    ref="root"
    class="ab-switch"
    data-autofocus
    :tabindex="searches ? undefined : 0"
    :role="searches ? undefined : 'listbox'"
    :aria-label="searches ? undefined : strings.switchTo"
    :aria-activedescendant="searches ? undefined : `${uid}-${active}`"
    @keydown="onKey"
  >
    <component
      :is="Search"
      v-if="searches"
      ref="field"
      v-model="query"
      class="pop-search"
      :label="strings.findCollection"
      role="combobox"
      aria-expanded="true"
      :aria-controls="uid"
      :aria-activedescendant="`${uid}-${active}`"
    />
    <div :id="uid" class="ab-switch__list" :role="searches ? 'listbox' : 'presentation'" :aria-label="strings.switchTo">
      <p v-if="none" class="ab-switch__note" role="status">{{ strings.nothingFound }}</p>
      <div v-for="g in groups" :key="g.id" class="ab-switch__group" role="group" :aria-label="g.label">
        <div class="pop-head" role="presentation">
          <span class="m-cut" :title="g.label">{{ g.label }}</span>
          <span v-if="g.state" class="ab-switch__state">{{ g.state }}</span>
        </div>
        <p v-if="g.message" class="ab-switch__note" role="status">
          {{ g.message }}
          <component :is="Button" v-if="g.again" variant="ghost" size="sm" @click="store.reload(g.id)">{{ strings.retry }}</component>
        </p>
        <div
          v-for="r in g.rows"
          :id="`${uid}-${at.get(r.id)}`"
          :key="r.id"
          class="pop-row"
          :class="{ 'is-active': at.get(r.id) === active }"
          role="option"
          :aria-selected="r.id === currentKey"
          :title="r.collection?.name"
          @pointermove="mark(r.id)"
          @mousedown.prevent
          @click="r.run()"
        >
          <span class="ab-switch__text">
            <span class="m-cut">{{ r.collection!.name }}</span>
            <span v-if="note(r.collection!)" class="ab-switch__more" :class="{ 'is-fail': r.collection!.missing }">{{ note(r.collection!) }}</span>
          </span>
          <span v-if="r.id === currentKey" class="pop-check"><component :is="Icon" icon="check" /></span>
        </div>
      </div>
    </div>
    <div class="pop-foot">
      <div
        v-for="r in tail"
        :id="`${uid}-${at.get(r.id)}`"
        :key="r.id"
        class="pop-row"
        :class="{ 'is-active': at.get(r.id) === active }"
        role="option"
        aria-selected="false"
        @pointermove="mark(r.id)"
        @mousedown.prevent
        @click="r.run()"
      >
        <span class="pop-ic"><component :is="Icon" :icon="r.id === 'new' ? 'plus' : 'cloud'" /></span>
        <span class="ab-switch__text">
          <span>{{ r.id === 'new' ? strings.newCollection : strings.connectRow }}</span>
          <span v-if="r.id === 'connect'" class="ab-switch__more">{{ strings.connectRowHint }}</span>
        </span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ab-switch { display: flex; flex-direction: column; min-width: 0; }
.ab-switch:focus-visible { outline: none; }
/* Without a field to type in, the marked row is where the focus is. */
.ab-switch[tabindex='0']:focus-visible .pop-row.is-active { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.ab-switch__list { max-height: 320px; min-height: 0; overflow-y: auto; }
.ab-switch__group + .ab-switch__group { margin-top: 8px; }
.ab-switch__state { flex: none; margin-left: auto; color: var(--fg-subtle); font-weight: 400; }
.ab-switch__note { display: flex; align-items: center; gap: 8px; margin: 0; padding: 4px 8px; color: var(--fg-subtle); white-space: normal; overflow-wrap: anywhere; }
.ab-switch__note > .btn { margin: -4px -8px -4px auto; }
.ab-switch__text { display: grid; grid-template-columns: minmax(0, 1fr); flex: 1; min-width: 0; }
.ab-switch__more { color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.ab-switch__more.is-fail { color: var(--ripe-error-fg); }
.pop-row:has(.ab-switch__more) { min-height: var(--h-two); }
.pop-row:has(.ab-switch__more) > .pop-ic { align-self: flex-start; margin-top: 8px; }
.pop-row.is-active .ab-switch__more:not(.is-fail) { color: var(--fg-muted); }
</style>
