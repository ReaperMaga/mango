<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { usePlanner } from '../context.ts'
import { typesFor, type Property, type PropertyType } from '../model.ts'
import { strings as shared } from '../strings.ts'
import Popover from '../ui/Popover.vue'
import PropertyIcon from '../ui/PropertyIcon.vue'
import { editProperty } from './editProperty.ts'
import { strings } from './strings.ts'

/** A new property: a name (the type's own when left empty) and a type. Arrows pick the type, Enter adds it. */
const props = defineProps<{ collectionId: string; anchor: HTMLElement | { x: number; y: number } }>()
const emit = defineEmits<{ close: []; added: [property: Property] }>()
const planner = usePlanner()
const { store, mango } = planner
const { Input } = mango.ui.components

const name = ref('')
const active = ref(0)
const list = ref<HTMLElement | null>(null)
const types = computed(() => typesFor(store.people(props.collectionId), undefined, store.placeOf(props.collectionId) === 'local'))
const activeId = computed(() => `pl-add-${types.value[active.value]}`)

function add(type: Exclude<PropertyType, 'unsupported'>) {
  const made = store.addProperty(props.collectionId, { name: name.value.trim() || freeName(shared.propertyTypes[type]), type })
  emit('close')
  if (made) {
    emit('added', made)
    if (['relation', 'formula', 'rollup'].includes(type)) void nextTick(() => editProperty(planner, props.collectionId, made.id))
  }
}
function freeName(base: string): string {
  const taken = new Set(store.collection(props.collectionId)?.properties.map(p => p.name.trim().toLowerCase()))
  for (let i = 1; ; i++) {
    const n = i === 1 ? base : `${base} ${i}`
    if (!taken.has(n.toLowerCase())) return n
  }
}
function onKey(e: KeyboardEvent) {
  if (e.isComposing) return
  const n = types.value.length
  if (e.key === 'ArrowDown') active.value = (active.value + 1) % n
  else if (e.key === 'ArrowUp') active.value = (active.value - 1 + n) % n
  else if (e.key === 'Enter') add(types.value[active.value]!)
  else return
  e.preventDefault()
  void nextTick(() => list.value?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' }))
}
</script>

<template>
  <Popover :anchor="anchor" :width="240" :label="strings.newProperty" @close="emit('close')">
    <component
      :is="Input"
      v-model="name"
      class="pop-search"
      data-autofocus
      role="combobox"
      aria-expanded="true"
      aria-controls="pl-add-types"
      :aria-activedescendant="activeId"
      :aria-label="strings.propertyName"
      :placeholder="strings.propertyName"
      @keydown="onKey"
    />
    <div id="pl-add-types" ref="list" role="listbox" :aria-label="strings.type">
      <div
        v-for="(t, i) in types"
        :id="`pl-add-${t}`"
        :key="t"
        class="pl-panel__row"
        :class="{ 'is-active': i === active }"
        role="option"
        :aria-selected="i === active"
        :title="strings.typeHint[t]"
        @pointermove="active = i"
        @click="add(t)"
      >
        <PropertyIcon :type="t" />
        <span class="pl-panel__label">{{ shared.propertyTypes[t] }}</span>
      </div>
    </div>
  </Popover>
</template>
