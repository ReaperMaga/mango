<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { usePlanner } from '../context.ts'
import type { Collection } from '../model.ts'
import { TEMPLATES, type TemplateId } from '../templates.ts'
import Icon from '../ui/Icon.vue'
import { importAsCollection } from './collectionMenu.ts'
import PlaceChoice from './PlaceChoice.vue'
import ScopeChoice from './ScopeChoice.vue'
import { scopeOf } from './repository.ts'
import { shell } from './strings.ts'

/** A new collection: a name, what it starts with, where it shows. Enter creates it; arrows choose the template. */
const props = defineProps<{ parentId?: string }>()
const emit = defineEmits<{ made: [collection: Collection]; cancel: [] }>()
const planner = usePlanner()
const { store, mango } = planner
const { Button, Field, Input } = mango.ui.components

const parent = computed(() => store.workspace.value.find(c => c.id === props.parentId))
const name = ref('')
const template = ref<TemplateId>('tasks')
const where = ref<'project' | 'everywhere'>(store.projectPath.value ? 'project' : 'everywhere')
const PLACE_KEY = 'newCollectionPlace'
const remembered = mango.storage.get<string>(PLACE_KEY)
const place = ref(store.places.value.some(p => p.id === remembered) ? remembered! : 'local')
const chosen = computed(() => TEMPLATES.find(t => t.id === template.value)!)
const group = ref<HTMLElement | null>(null)
const field = ref<{ focus(o?: FocusOptions): void } | null>(null)
onMounted(() => field.value?.focus({ preventScroll: true }))

function create() {
  if (!parent.value) mango.storage.set(PLACE_KEY, place.value)
  const made = store.createCollection({ workspace: { kind: 'database', parentId: props.parentId }, name: name.value, template: template.value, scope: scopeOf(planner, where.value), place: place.value })
  if (made) emit('made', made)
}
async function load() {
  const root = parent.value
  const made = await importAsCollection(planner, root?.scope ?? scopeOf(planner, where.value), root ? store.placeOf(root.id) : place.value)
  if (made && root) store.moveNode(made.id, root.id)
  if (!made) return
  if (name.value.trim()) store.updateCollection(made.id, { name: name.value.trim() })
  emit('made', store.collection(made.id) ?? made)
}
function onKey(e: KeyboardEvent) {
  const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
  if (!by) return
  e.preventDefault()
  const at = TEMPLATES.findIndex(t => t.id === template.value)
  template.value = TEMPLATES[(at + by + TEMPLATES.length) % TEMPLATES.length]!.id
  requestAnimationFrame(() => {
    if (group.value?.contains(document.activeElement)) group.value.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
  })
}
</script>

<template>
  <form class="pl-new" @submit.prevent="create">
    <component :is="Field" :label="shell.name" for="pl-new-name">
      <component :is="Input" id="pl-new-name" ref="field" v-model="name" :placeholder="chosen.name" @keydown="onKey" />
    </component>
    <component :is="Field" :label="shell.template">
      <template #action><component :is="Button" variant="ghost" size="sm" :title="shell.importCsvHint" @click="load">{{ shell.importCsv }}</component></template>
      <div ref="group" role="radiogroup" :aria-label="shell.template" class="pl-new__list" @keydown="onKey">
        <button
          v-for="t in TEMPLATES"
          :key="t.id"
          type="button"
          role="radio"
          class="m-row is-two"
          :class="{ 'is-on': t.id === template }"
          :aria-checked="t.id === template"
          :tabindex="t.id === template ? 0 : -1"
          @click="template = t.id"
          @dblclick="create"
        >
          <Icon :name="t.icon" />
          <span class="m-row__m"><span class="m-row__t">{{ t.name }}</span><span class="m-row__s">{{ t.description }}</span></span>
          <span class="m-row__e"><Icon v-if="t.id === template" name="check" class="pl-new__check" /></span>
        </button>
      </div>
    </component>
    <component :is="Field" v-if="!parent && store.places.value.length > 1" :label="shell.place">
      <PlaceChoice v-model="place" />
    </component>
    <component :is="Field" v-if="!parent && store.projectPath.value" :label="shell.scope">
      <ScopeChoice v-model="where" />
    </component>
    <footer class="pl-new__foot">
      <component :is="Button" variant="ghost" @click="emit('cancel')">{{ shell.cancel }}</component>
      <component :is="Button" variant="primary" type="submit">{{ shell.create }}</component>
    </footer>
  </form>
</template>

<style scoped>
.pl-new { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
/* The rows' own padding is outside of the field's edge, so their icons stand under the label. */
.pl-new__list { display: grid; grid-template-columns: minmax(0, 1fr); margin: 0 -8px; }
.pl-new__list .pl-new__check { color: var(--accent-ink); }
.pl-new__foot { display: flex; justify-content: flex-end; gap: 8px; }
</style>
