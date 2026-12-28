<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { usePlanner } from '../context.ts'
import { colorAt, hasOptions, itemWord, propertyOf, typesFor, type Color, type Option, type PropertyType } from '../model.ts'
import { strings as shared } from '../strings.ts'
import ColorButton from '../ui/ColorButton.vue'
import Icon from '../ui/Icon.vue'
import { optionIcon } from '../ui/optionIcon.ts'
import { PROPERTY_ICONS } from '../ui/propertyIcons.ts'
import AdvancedProperty from './AdvancedProperty.vue'
import DeleteOption from './DeleteOption.vue'
import { optionWords } from './optionWords.ts'
import { strings } from './strings.ts'
import { useOptionCounts } from './useOptionCounts.ts'

/** A property: name, type and, for a select, its options. Every change is kept at once. `gone`: it was deleted. */
const props = defineProps<{ collectionId: string; propertyId: string }>()
const emit = defineEmits<{ gone: [] }>()
const { mango, store } = usePlanner()
const { Button, Field, IconButton, Input, Select } = mango.ui.components

const collection = computed(() => store.collection(props.collectionId))
const property = computed(() => (collection.value && propertyOf(collection.value, props.propertyId)) ?? null)
const readonly = computed(() => store.statusOf(props.collectionId).readonly)
const words = computed(() => optionWords(property.value ?? { name: '' }))
const counts = useOptionCounts(() => props.collectionId, () => props.propertyId)
watch(property, (p) => { if (!p) emit('gone') })
onBeforeUnmount(() => { void store.flush() })

function rename(e: Event) {
  const name = (e.target as HTMLInputElement).value
  if (name.trim()) store.renameProperty(props.collectionId, props.propertyId, name, { defer: true })
}
/** Without spaces around it; an emptied name is taken back. */
function settleName(e: Event, name: string, set: (trimmed: string) => void) {
  const trimmed = name.trim()
  if (trimmed !== name) set(trimmed)
  ;(e.target as HTMLInputElement).value = trimmed
  void store.flush()
}

/* ---------- type and default */

const types = computed(() => typesFor(store.people(props.collectionId), property.value?.type, store.placeOf(props.collectionId) === 'local').map(t => ({ value: t, label: shared.propertyTypes[t], icon: PROPERTY_ICONS[t] })))

const NONE = '-'
const defaults = computed(() => [
  { value: NONE, label: strings.nothing },
  ...(property.value?.options ?? []).map(o => ({ value: o.id, label: o.name, icon: optionIcon(o.color) })),
])
const defaultOption = computed(() => property.value?.options.find(o => o.id === property.value?.defaultOption)?.id ?? NONE)

/* ---------- options */

const list = ref<HTMLElement | null>(null)
const deleting = shallowRef<{ id: string; anchor: HTMLElement } | null>(null)

function setOption(o: Option, change: { name?: string; color?: Color }) {
  store.updateOption(props.collectionId, props.propertyId, o.id, change, { defer: change.color ? 'hold' : true })
}
function renameOption(o: Option, e: Event) {
  const name = (e.target as HTMLInputElement).value
  if (name.trim()) setOption(o, { name })
}
async function add() {
  const p = property.value
  if (!p) return
  const taken = new Set(p.options.map(o => o.name.trim().toLowerCase()))
  const base = strings.newOption(words.value.one)
  let name = base
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`
  const made = store.addOption(props.collectionId, props.propertyId, name, colorAt(p.options.length))
  if (!made) return
  await nextTick()
  const el = list.value?.querySelector<HTMLInputElement>(`[data-option="${CSS.escape(made.id)}"] input`)
  el?.scrollIntoView({ block: 'nearest' })
  el?.select()
}
function afterDelete(at: number) {
  void nextTick(() => {
    const inputs = list.value?.querySelectorAll<HTMLElement>('.pl-pe__opt input')
    inputs?.[Math.min(at, inputs.length - 1)]?.focus()
  })
}

/* ---------- order: by dragging the handle, or its arrow keys */

const drag = ref<{ id: string; ids: string[] } | null>(null)
const options = computed<Option[]>(() => {
  const all = property.value?.options ?? []
  const d = drag.value
  if (!d) return [...all]
  return d.ids.flatMap(id => all.find(o => o.id === id) ?? [])
})
let stop: (() => void) | null = null
function startDrag(o: Option, e: PointerEvent) {
  if (e.button !== 0 || readonly.value) return
  e.preventDefault()
  const handle = e.currentTarget as HTMLElement
  handle.focus()
  const hold = mango.ui.holdOverlay()
  drag.value = { id: o.id, ids: options.value.map(x => x.id) }
  const move = (m: PointerEvent) => {
    const d = drag.value
    const rows = [...(list.value?.querySelectorAll<HTMLElement>('.pl-pe__opt') ?? [])]
    if (!d || !rows.length) return
    let to = rows.findIndex((r) => {
      const b = r.getBoundingClientRect()
      return m.clientY < b.bottom
    })
    if (to < 0) to = rows.length - 1
    const from = d.ids.indexOf(d.id)
    if (to === from) return
    const ids = d.ids.filter(id => id !== d.id)
    ids.splice(to, 0, d.id)
    drag.value = { id: d.id, ids }
    void nextTick(() => list.value?.querySelector<HTMLElement>(`[data-option="${CSS.escape(d.id)}"] .pl-pe__handle`)?.focus())
  }
  const end = (keep: boolean) => {
    stop?.()
    const d = drag.value
    drag.value = null
    if (keep && d) moveTo(d.id, d.ids.indexOf(d.id))
  }
  const up = () => end(true)
  const cancel = () => end(false)
  const key = (k: KeyboardEvent) => {
    if (k.key !== 'Escape') return
    k.preventDefault()
    k.stopImmediatePropagation()
    end(false)
  }
  // Before Mango's dialog, which listens on the window: it leaves Escape to what says so.
  handle.setAttribute('data-own-escape', '')
  stop = () => {
    stop = null
    hold.dispose()
    handle.removeAttribute('data-own-escape')
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', key, true)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', key, true)
}
onBeforeUnmount(() => stop?.())

function moveTo(id: string, to: number) {
  const all = property.value?.options ?? []
  const from = all.findIndex(o => o.id === id)
  const other = all[to]
  if (from < 0 || !other || from === to) return
  store.moveOption(props.collectionId, props.propertyId, id, to < from ? { before: other.id } : { after: other.id })
}
function onHandleKey(o: Option, i: number, e: KeyboardEvent) {
  const to = ({ ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: options.value.length - 1 } as Record<string, number>)[e.key]
  if (to === undefined || drag.value) return
  e.preventDefault()
  const handle = e.currentTarget as HTMLElement
  moveTo(o.id, Math.max(0, Math.min(options.value.length - 1, to)))
  void nextTick(() => handle.focus())
}
</script>

<template>
  <p v-if="!property" class="pl-pe__gone">{{ strings.gone }}</p>
  <div v-else class="pl-pe">
    <div class="pl-pe__top">
      <component :is="Field" :label="strings.name" for="pl-pe-name">
        <component
          :is="Input"
          id="pl-pe-name"
          :model-value="property.name"
          :readonly="readonly"
          @input="rename"
          @blur="settleName($event, property.name, name => store.renameProperty(collectionId, propertyId, name, { defer: true }))"
        />
      </component>
      <component :is="Field" :label="strings.type" for="pl-pe-type">
        <component
          :is="Select"
          id="pl-pe-type"
          :model-value="property.type"
          :options="types"
          :text="shared.propertyTypes[property.type]"
          :label="strings.type"
          :disabled="readonly || property.type === 'unsupported'"
          @update:model-value="(type: PropertyType) => type !== property!.type && store.setPropertyType(collectionId, propertyId, type)"
        />
      </component>
    </div>

    <AdvancedProperty v-if="collection" :collection="collection" :property="property" :readonly="readonly" />
    <template v-if="hasOptions(property)">
      <div ref="list" class="pl-pe__list" role="list" :aria-label="words.many">
        <div v-for="(o, i) in options" :key="o.id" class="pl-pe__opt" :class="{ 'is-drag': drag?.id === o.id }" role="listitem" :data-option="o.id">
          <button
            type="button"
            class="pl-pe__handle"
            :aria-label="strings.reorder(o.name)"
            :title="strings.reorder(o.name)"
            :disabled="readonly"
            @pointerdown="startDrag(o, $event)"
            @keydown="onHandleKey(o, i, $event)"
          ><Icon name="grip-vertical" /></button>
          <ColorButton :model-value="o.color" :label="strings.colorOf(o.name)" :disabled="readonly" @update:model-value="setOption(o, { color: $event })" @change="store.flush()" />
          <component
            :is="Input"
            row
            class="pl-pe__name"
            :model-value="o.name"
            :readonly="readonly"
            :aria-label="strings.optionName"
            @input="renameOption(o, $event)"
            @blur="settleName($event, o.name, name => setOption(o, { name }))"
            @keydown.enter.prevent="add"
          />
          <span v-if="counts" class="pl-pe__count" :title="strings.inUse(counts.get(o.id) ?? 0, itemWord(collection, counts.get(o.id) ?? 0))">{{ counts.get(o.id) ?? 0 }}</span>
          <component
            :is="IconButton"
            v-if="!readonly"
            size="sm"
            :label="strings.deleteNamed(o.name)"
            @click="deleting = { id: o.id, anchor: $event.currentTarget as HTMLElement }"
          ><Icon name="trash-2" /></component>
        </div>
        <div v-if="!readonly" class="pl-pe__add"><component :is="Button" variant="ghost" size="sm" @click="add"><Icon name="plus" />{{ strings.addOption(words.one) }}</component></div>
      </div>

      <component :is="Field" v-if="property.type !== 'multiSelect'" :label="strings.defaultOption(itemWord(collection, 2))" for="pl-pe-default">
        <component
          :is="Select"
          id="pl-pe-default"
          :model-value="defaultOption"
          :options="defaults"
          :label="strings.defaultOption(itemWord(collection, 2))"
          :disabled="readonly"
          @update:model-value="(id: string) => store.updateProperty(collectionId, propertyId, { defaultOption: id === NONE ? null : id })"
        />
      </component>
    </template>

    <DeleteOption
      v-if="deleting"
      :key="deleting.id"
      :collection-id="collectionId"
      :property-id="propertyId"
      :option-id="deleting.id"
      :anchor="deleting.anchor"
      @close="deleting = null"
      @deleted="afterDelete(0)"
    />
  </div>
</template>

<style scoped>
.pl-pe { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.pl-pe__gone { margin: 0; color: var(--fg-subtle); }
.pl-pe__top { display: grid; grid-template-columns: minmax(0, 1fr) 176px; gap: 16px; }
.pl-pe__list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; margin-left: -8px; }
.pl-pe__opt { display: flex; align-items: center; gap: 2px; border-radius: var(--radius-sm); }
.pl-pe__opt.is-drag { background: var(--bg-active); }
.pl-pe__handle { display: grid; place-items: center; width: 24px; height: var(--h-row); flex: none; border-radius: var(--radius-xs); color: var(--fg-subtle); cursor: grab; touch-action: none; }
.pl-pe__handle:hover:not(:disabled) { color: var(--fg); }
.is-drag .pl-pe__handle { cursor: grabbing; }
.pl-pe__name { margin-left: 4px; }
.pl-pe__count { min-width: 28px; padding: 0 4px 0 8px; text-align: right; font-size: var(--text-xs); color: var(--fg-subtle); font-variant-numeric: tabular-nums; }
</style>
