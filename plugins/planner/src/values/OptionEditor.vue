<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { usePlanner } from '../context.ts'
import { colorAt, valueOf, type Color, type Item, type Option, type Property, type Value } from '../model.ts'
import ColorPicker from '../ui/ColorPicker.vue'
import Icon from '../ui/Icon.vue'
import OptionTag from '../ui/OptionTag.vue'
import DeleteOption from './DeleteOption.vue'
import { strings } from './strings.ts'

/** Picks options by typing, makes new ones, and edits them (F2 or the dots). */
const props = defineProps<{
  collectionId: string
  property: Property
  items: readonly Item[]
  set: (next: Value | null | ((item: Item) => Value | null)) => void
}>()
const emit = defineEmits<{ done: [] }>()
const { store, mango } = usePlanner()
const { IconButton, Input, Search } = mango.ui.components
const deleting = ref<HTMLElement | null>(null)

const multi = computed(() => props.property.type === 'multiSelect')
const query = ref('')
const active = ref(0)
const input = ref<{ focus(): void } | null>(null)
const list = ref<HTMLElement | null>(null)

const idsOf = (item: Item): readonly string[] => {
  const v = valueOf(item, props.property)
  return typeof v === 'string' ? [v] : Array.isArray(v) ? v as readonly string[] : []
}
/** Options every item has, and those only some have. */
const counts = computed(() => {
  const out = new Map<string, number>()
  for (const i of props.items) for (const id of idsOf(i)) out.set(id, (out.get(id) ?? 0) + 1)
  return out
})
const has = (o: Option) => props.items.length > 0 && counts.value.get(o.id) === props.items.length
const some = (o: Option) => !has(o) && counts.value.has(o.id)

const matches = computed(() => {
  const q = query.value.trim().toLowerCase()
  return q ? props.property.options.filter(o => o.name.toLowerCase().includes(q)) : props.property.options
})
const createName = computed(() => {
  const q = query.value.trim()
  return q && !props.property.options.some(o => o.name.trim().toLowerCase() === q.toLowerCase()) ? q : null
})
type Row = { key: string; option?: Option; create?: string }
const rows = computed<Row[]>(() => [
  ...matches.value.map(o => ({ key: o.id, option: o })),
  ...(createName.value ? [{ key: 'create', create: createName.value }] : []),
])
const canClear = computed(() => counts.value.size > 0)

// Opens on the value there is.
active.value = Math.max(0, props.property.options.findIndex(has))
void nextTick(reveal)
watch(query, () => { active.value = 0 })
watch(() => rows.value.length, n => { active.value = Math.max(0, Math.min(active.value, n - 1)) })

const rowId = (key: string) => `pl-opt-${props.property.id}-${key}`
function reveal() {
  list.value?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' })
}
function move(by: number) {
  const n = rows.value.length
  if (n) active.value = (active.value + by + n) % n
  void nextTick(reveal)
}

function pick(row: Row | undefined) {
  if (!row) return
  const option = row.option ?? store.addOption(props.collectionId, props.property.id, row.create ?? '', colorAt(props.property.options.length))
  if (!option) return
  if (multi.value) {
    const remove = has(option)
    props.set((item) => {
      const ids = idsOf(item)
      const next = remove ? ids.filter(id => id !== option.id) : ids.includes(option.id) ? ids : [...ids, option.id]
      return next.length ? [...next] : null
    })
    query.value = ''
    input.value?.focus()
  } else {
    if (props.items.length) {
      props.set(option.id)
      emit('done')
    }
    query.value = ''
  }
}
function clear() {
  props.set(null)
  if (multi.value) input.value?.focus()
  else emit('done')
}

function onKey(e: KeyboardEvent) {
  if (e.isComposing) return
  const row = rows.value[active.value]
  if (e.key === 'ArrowDown') move(1)
  else if (e.key === 'ArrowUp') move(-1)
  else if (e.key === 'Enter') pick(row)
  else if (e.key === 'F2') { if (row?.option) startEdit(row.option) }
  else if (e.key === 'Backspace' && !query.value && multi.value && props.items.length === 1) {
    const last = idsOf(props.items[0]!).at(-1)
    if (!last) return
    props.set((item) => {
      const next = idsOf(item).filter(id => id !== last)
      return next.length ? next : null
    })
  } else return
  e.preventDefault()
}

/* ---------- one option */

const editing = ref<string | null>(null)
const edited = computed(() => props.property.options.find(o => o.id === editing.value) ?? null)
const editIndex = computed(() => props.property.options.findIndex(o => o.id === editing.value))
const nameInput = ref<{ select(): void } | null>(null)
async function startEdit(o: Option) {
  editing.value = o.id
  await nextTick()
  nameInput.value?.select()
}
async function stopEdit() {
  const id = editing.value
  tidyName()
  editing.value = null
  await nextTick()
  const at = rows.value.findIndex(r => r.option?.id === id)
  if (at >= 0) active.value = at
  input.value?.focus()
}
watch(edited, (o) => { if (!o && editing.value) void stopEdit() })
/** Spaces are kept while typing. */
function tidyName() {
  const o = edited.value
  if (o && o.name !== o.name.trim()) store.updateOption(props.collectionId, props.property.id, o.id, { name: o.name.trim() }, { defer: true })
}
onBeforeUnmount(() => {
  tidyName()
  void store.flush()
})
function rename(e: Event) {
  const name = (e.target as HTMLInputElement).value
  if (edited.value && name.trim()) store.updateOption(props.collectionId, props.property.id, edited.value.id, { name }, { defer: true })
}
function moveOption(by: number) {
  const o = edited.value
  const other = props.property.options[editIndex.value + by]
  if (o && other) store.moveOption(props.collectionId, props.property.id, o.id, by < 0 ? { before: other.id } : { after: other.id })
}
function recolor(color: Color) {
  if (edited.value) store.updateOption(props.collectionId, props.property.id, edited.value.id, { color }, { defer: 'hold' })
}
</script>

<template>
  <div v-if="edited">
    <div class="pl-oe__head">
      <component :is="IconButton" :label="strings.back" @click="stopEdit"><Icon name="arrow-left" /></component>
      <component
        :is="Input"
        ref="nameInput"
        data-autofocus
        :model-value="edited.name"
        :aria-label="strings.optionName"
        @input="rename"
        @keydown.enter.prevent="stopEdit"
      />
    </div>
    <ColorPicker :model-value="edited.color" :label="strings.color" @update:model-value="recolor" @change="store.flush()" />
    <div class="pop-foot">
      <button type="button" class="pl-panel__row" :disabled="editIndex <= 0" @click="moveOption(-1)"><Icon name="arrow-up" />{{ strings.moveUp }}</button>
      <button type="button" class="pl-panel__row" :disabled="editIndex >= property.options.length - 1" @click="moveOption(1)"><Icon name="arrow-down" />{{ strings.moveDown }}</button>
      <button type="button" class="pl-panel__row is-danger" @click="deleting = $event.currentTarget as HTMLElement"><Icon name="trash-2" />{{ strings.deleteOption }}</button>
    </div>
    <DeleteOption
      v-if="deleting"
      :collection-id="collectionId"
      :property-id="property.id"
      :option-id="edited.id"
      :anchor="deleting"
      @close="deleting = null"
    />
  </div>

  <div v-else>
    <component
      :is="Search"
      ref="input"
      v-model="query"
      class="pop-search"
      data-autofocus
      role="combobox"
      aria-expanded="true"
      aria-autocomplete="list"
      :aria-controls="rowId('list')"
      :aria-activedescendant="rows[active] ? rowId(rows[active]!.key) : undefined"
      :label="strings.findOption"
      @keydown="onKey"
    />
    <div :id="rowId('list')" ref="list" class="pl-oe__rows" role="listbox" :aria-label="property.name" :aria-multiselectable="multi || undefined">
      <div
        v-for="(row, i) in rows"
        :id="rowId(row.key)"
        :key="row.key"
        class="pl-panel__row"
        :class="{ 'is-active': i === active }"
        role="option"
        :aria-selected="row.option ? has(row.option) : false"
        @pointermove="active = i"
        @click="pick(row)"
      >
        <template v-if="row.option">
          <span class="pl-oe__tag"><OptionTag row :option="row.option" /></span>
          <button
            type="button"
            class="icon-btn icon-btn--sm pl-oe__dots"
            tabindex="-1"
            :aria-label="strings.editOption(row.option.name)"
            :title="`${strings.editOption(row.option.name)} (F2)`"
            @click.stop="startEdit(row.option)"
          ><Icon name="ellipsis" /></button>
          <Icon v-if="has(row.option)" name="check" class="pl-panel__check" />
          <Icon v-else-if="some(row.option)" name="minus" />
        </template>
        <template v-else>
          <Icon name="plus" />
          <span class="pl-panel__label">{{ strings.create(row.create ?? '') }}</span>
        </template>
      </div>
      <p v-if="!rows.length" class="pl-panel__note">{{ strings.noOptions }}</p>
    </div>
    <div v-if="canClear" class="pop-foot">
      <button type="button" class="pl-panel__row" @click="clear"><Icon name="x" />{{ strings.clear }}</button>
    </div>
  </div>
</template>

<style scoped>
.pl-oe__head { display: flex; align-items: center; gap: 4px; margin-bottom: 8px; }
.pl-oe__rows { max-height: 280px; overflow-y: auto; }
.pl-oe__rows > .pl-panel__row { cursor: pointer; }
.pl-oe__tag { flex: 1; min-width: 0; display: flex; }
.pl-oe__dots { visibility: hidden; margin-right: -4px; }
.pl-panel__row:is(:hover, .is-active) .pl-oe__dots { visibility: visible; }
.pl-panel__row.is-danger, .pl-panel__row.is-danger > svg { color: var(--ripe-error-fg); }
</style>
