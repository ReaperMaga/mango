<script lang="ts">
export interface PickRow {
  id: string
  label: string
  /** A small heading before the first row of a group. */
  group?: string
  checked?: boolean
  /** Muted, at the end. */
  aside?: string
  /** Stays while searching: an action under the list. */
  always?: boolean
}
let count = 0
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { usePlanner } from '../context.ts'
import Icon from '../ui/Icon.vue'
import { dropClass, type Reorder } from './reorder.ts'
import { shell } from './strings.ts'

/** A list to choose from with the keyboard: a search field over rows; arrows, Home, End and Enter act on the list. */
const props = withDefaults(defineProps<{
  rows: readonly PickRow[]
  label: string
  placeholder?: string
  /** Choosing toggles a row; the list stays. */
  multi?: boolean
  /** False: no search field; the list itself has the focus. */
  search?: boolean
  /** Rows can be dragged to another place, or moved with Alt+arrows. */
  reorder?: Reorder | null
  maxHeight?: number
  /** Takes the focus when it shows. */
  autofocus?: boolean
}>(), { search: true, maxHeight: 320, autofocus: true, reorder: null })
const emit = defineEmits<{ pick: [id: string]; move: [id: string, by: -1 | 1]; menu: [id: string, at: { x: number; y: number }] }>()

const { Search } = usePlanner().mango.ui.components
const uid = `pl-pick-${++count}`
const query = ref('')
const active = ref(0)
const input = ref<{ focus(o?: FocusOptions): void } | null>(null)
const list = ref<HTMLElement | null>(null)

const shown = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  return props.rows.filter(r => r.always || words.every(w => r.label.toLowerCase().includes(w)))
})
const own = computed(() => shown.value.filter(r => !r.always))
const none = computed(() => query.value.trim() !== '' && !own.value.length)

watch(query, () => { active.value = 0 })
watch(() => shown.value.length, (n) => { active.value = Math.max(0, Math.min(active.value, n - 1)) })

const heading = (i: number) => {
  const g = shown.value[i]?.group
  return g && g !== shown.value[i - 1]?.group ? g : null
}
const divided = (i: number) => !!shown.value[i]?.always && i > 0 && !shown.value[i - 1]!.always
const classes = (r: PickRow) => (props.reorder && !r.always ? dropClass(props.reorder, r.id, r.id === own.value.at(-1)?.id) : {})

function reveal() {
  void nextTick(() => list.value?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' }))
}
function step(by: number) {
  const n = shown.value.length
  if (n) active.value = (active.value + by + n) % n
  reveal()
}
function moveRow(by: -1 | 1) {
  const row = shown.value[active.value]
  if (!row || row.always || query.value) return
  emit('move', row.id, by)
  void nextTick(() => {
    const at = shown.value.findIndex(r => r.id === row.id)
    if (at >= 0) active.value = at
    reveal()
  })
}
function onKey(e: KeyboardEvent) {
  if (e.isComposing || e.ctrlKey || e.metaKey) return
  if (e.altKey && props.reorder && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) moveRow(e.key === 'ArrowDown' ? 1 : -1)
  else if (e.key === 'ArrowDown') step(1)
  else if (e.key === 'ArrowUp') step(-1)
  else if (e.key === 'Home' && !query.value) {
    active.value = 0
    reveal()
  } else if (e.key === 'End' && !query.value) {
    active.value = Math.max(0, shown.value.length - 1)
    reveal()
  } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
    const row = shown.value[active.value]
    const r = list.value?.querySelector('.is-active')?.getBoundingClientRect()
    if (row && r) emit('menu', row.id, { x: r.left + 24, y: r.bottom })
  } else if (e.key === 'Enter' || (e.key === ' ' && !props.search)) {
    const row = shown.value[active.value]
    if (row) emit('pick', row.id)
  } else return
  e.preventDefault()
  e.stopPropagation()
}
function onDown(e: PointerEvent, r: PickRow) {
  if (!r.always && !query.value) props.reorder?.start(e, r.id)
}

const focus = () => (input.value ?? list.value)?.focus({ preventScroll: true })
onMounted(() => {
  const at = props.multi ? -1 : shown.value.findIndex(r => r.checked)
  if (at > 0) active.value = at
  void nextTick(() => {
    if (props.autofocus) focus()
    reveal()
  })
})
defineExpose({ focus })
</script>

<template>
  <div class="pl-list">
    <component
      :is="Search"
      v-if="search"
      ref="input"
      v-model="query"
      class="pop-search"
      :label="placeholder ?? label"
      role="combobox"
      aria-expanded="true"
      :aria-controls="uid"
      :aria-activedescendant="shown.length ? `${uid}-${active}` : undefined"
      @keydown="onKey"
    />
    <p v-if="none" class="pl-list__none">{{ shell.nothingFound }}</p>
    <div
      :id="uid"
      ref="list"
      class="pl-list__rows"
      role="listbox"
      :style="{ maxHeight: `${maxHeight}px` }"
      :aria-label="label"
      :aria-multiselectable="multi || undefined"
      :tabindex="search ? -1 : 0"
      :aria-activedescendant="!search && shown.length ? `${uid}-${active}` : undefined"
      @keydown="!search && onKey($event)"
    >
      <template v-for="(r, i) in shown" :key="r.id">
        <div v-if="divided(i)" class="pop-sep" role="presentation" />
        <div v-if="heading(i)" class="pop-head" role="presentation">{{ heading(i) }}</div>
        <div
          :id="`${uid}-${i}`"
          class="pl-panel__row"
          :class="[{ 'is-active': i === active }, classes(r)]"
          role="option"
          :aria-selected="!!r.checked"
          :data-rid="r.always ? undefined : r.id"
          :title="r.label"
          @pointermove="active = i"
          @pointerdown="onDown($event, r)"
          @mousedown.prevent
          @click="emit('pick', r.id)"
          @contextmenu.prevent="emit('menu', r.id, { x: $event.clientX, y: $event.clientY })"
        >
          <slot name="icon" :row="r" />
          <slot :row="r">
            <span class="pl-panel__label">{{ r.label }}</span>
          </slot>
          <span v-if="r.aside" class="pl-panel__aside">{{ r.aside }}</span>
          <slot name="end" :row="r" />
          <Icon v-if="r.checked" name="check" class="pl-panel__check" />
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.pl-list { display: flex; flex-direction: column; min-height: 0; }
.pl-list__none { margin: 0; padding: 4px 8px; font-size: var(--text-sm); line-height: var(--lh-sm); color: var(--fg-subtle); }
.pl-list__rows { min-height: 0; overflow-y: auto; }
.pl-list__rows:focus-visible { outline: none; }
.pl-list__rows[tabindex='0']:focus-visible .is-active { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.pl-panel__row { cursor: default; }
</style>
