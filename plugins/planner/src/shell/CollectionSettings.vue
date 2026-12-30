<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { usePlanner } from '../context.ts'
import { hasOptions, propertyOf, type Property } from '../model.ts'
import { itemNameNow, strings as shared } from '../strings.ts'
import ColorButton from '../ui/ColorButton.vue'
import Icon from '../ui/Icon.vue'
import OptionTag from '../ui/OptionTag.vue'
import Popover from '../ui/Popover.vue'
import PropertyIcon from '../ui/PropertyIcon.vue'
import AddProperty from '../values/AddProperty.vue'
import { optionWords } from '../values/optionWords.ts'
import PropertyEditor from '../values/PropertyEditor.vue'
import CollectionIcon from './CollectionIcon.vue'
import IconPicker from './IconPicker.vue'
import { scopeOf } from './repository.ts'
import { dropClass, stepPosition, useReorder } from './reorder.ts'
import ScopeChoice from './ScopeChoice.vue'
import { shell } from './strings.ts'

/**
 * Everything about a collection, in a dialog: every change is kept at once. A property is edited in here, as Mango
 * shows one dialog at a time. `groupBy`: the property of the board at hand.
 */
const props = defineProps<{ collectionId: string; groupBy?: string | null; startAt?: string | null }>()
const emit = defineEmits<{ done: []; remove: [] }>()
const planner = usePlanner()
const { store, mango } = planner
const { Button, Field, IconButton, Input } = mango.ui.components

const collection = computed(() => store.collection(props.collectionId))
watch(collection, (c) => { if (!c) emit('done') })
const readonly = computed(() => store.statusOf(props.collectionId).readonly)
onBeforeUnmount(() => { void store.flush() })

const name = ref(collection.value?.name ?? '')
const description = ref(collection.value?.description ?? '')
/** What was typed here; until then the collection's words, Mango's own ones in the language that shows. */
const typedWords = ref<{ one: string; many: string } | null>(null)
const itemWords = computed(() => {
  const kept = collection.value?.itemName
  return typedWords.value ?? (kept ? itemNameNow(kept) : { one: '', many: '' })
})
function setName(text: string) {
  name.value = text
  if (name.value.trim()) store.updateCollection(props.collectionId, { name: name.value.trim() }, { defer: true })
}
function restoreName() {
  if (!name.value.trim()) name.value = collection.value?.name ?? ''
}
function setDescription(text: string) {
  description.value = text
  store.updateCollection(props.collectionId, { description: description.value.trim() }, { defer: true })
}
function setWords(change: { one?: string; many?: string }) {
  const words = typedWords.value = { ...itemWords.value, ...change }
  const [a, b] = [words.one.trim(), words.many.trim()]
  store.updateCollection(props.collectionId, { itemName: a || b ? { one: a || b, many: b || a } : null }, { defer: true })
}
const where = computed<'project' | 'everywhere'>({
  get: () => (collection.value?.scope.kind === 'project' ? 'project' : 'everywhere'),
  set(to) {
    if (to !== where.value) store.updateCollection(props.collectionId, { scope: scopeOf(planner, to) })
  },
})
const iconAt = shallowRef<HTMLElement | null>(null)

/* ---------- properties */

const root = ref<HTMLElement | null>(null)
const box = ref<HTMLElement | null>(null)
const addAt = shallowRef<HTMLElement | null>(null)
const editing = ref<string | null>(props.startAt ?? null)
const properties = computed(() => collection.value?.properties ?? [])
const status = computed(() => {
  const c = collection.value
  const p = c && props.groupBy ? propertyOf(c, props.groupBy) : null
  return p && hasOptions(p) ? p : null
})

const reorder = useReorder({
  axis: 'y',
  container: () => box.value,
  hold: () => mango.ui.holdOverlay(),
  onDrop: (id, position) => store.moveProperty(props.collectionId, id, position),
  disabled: () => readonly.value,
})
function step(e: KeyboardEvent, id: string) {
  if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
  e.preventDefault()
  const position = stepPosition(properties.value.map(p => p.id), id, e.key === 'ArrowUp' ? -1 : 1)
  if (position) store.moveProperty(props.collectionId, id, position)
}
function added(p: Property) {
  if (hasOptions(p)) edit(p.id)
}
function edit(id: string) {
  editing.value = id
  void nextTick(() => root.value?.querySelector<HTMLElement>('.pl-set__back')?.focus())
}
function back() {
  const id = editing.value
  editing.value = null
  void nextTick(() => {
    const el = id ? root.value?.querySelector<HTMLElement>(`[data-rid="${CSS.escape(id)}"] .pl-set__edit`) : null
    el?.focus()
  })
}
/** Backs out of the property, not of the dialog. */
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !editing.value || e.defaultPrevented) return
  e.preventDefault()
  e.stopPropagation()
  back()
}
</script>

<template>
  <div v-if="collection" ref="root" :data-own-escape="editing ? '' : undefined" @keydown="onKey">
    <template v-if="editing">
      <button type="button" class="btn btn--ghost btn--sm pl-set__back" @click="back"><Icon name="arrow-left" />{{ shell.backTo(collection.name || shell.unnamed) }}</button>
      <PropertyEditor :key="editing" :collection-id="collectionId" :property-id="editing" @gone="back" />
    </template>

    <div v-else class="pl-set">
      <component :is="Field" :label="shell.name" for="pl-set-name">
        <div class="pl-set__name">
          <button type="button" class="pl-set__icon" :disabled="readonly" :aria-label="shell.icon" :title="shell.icon" aria-haspopup="dialog" :aria-expanded="!!iconAt" @click="iconAt = $event.currentTarget as HTMLElement">
            <CollectionIcon :collection="collection" />
          </button>
          <component :is="Input" id="pl-set-name" :model-value="name" :readonly="readonly" @update:model-value="setName" @blur="restoreName" />
          <ColorButton
            :model-value="collection.color"
            :label="shell.colour"
            :disabled="readonly"
            @update:model-value="color => store.updateCollection(collectionId, { color }, { defer: 'hold' })"
            @change="store.flush()"
          />
        </div>
      </component>
      <component :is="Field" :label="shell.description" for="pl-set-desc">
        <component :is="Input" id="pl-set-desc" :model-value="description" :readonly="readonly" spellcheck="true" @update:model-value="setDescription" />
      </component>
      <div class="pl-set__pair">
        <component :is="Field" :label="shell.itemOne" for="pl-set-one">
          <component :is="Input" id="pl-set-one" :model-value="itemWords.one" :readonly="readonly" :placeholder="shared.item" @update:model-value="(t: string) => setWords({ one: t })" />
        </component>
        <component :is="Field" :label="shell.itemMany" for="pl-set-many">
          <component :is="Input" id="pl-set-many" :model-value="itemWords.many" :readonly="readonly" :placeholder="shared.items" @update:model-value="(t: string) => setWords({ many: t })" />
        </component>
      </div>
      <component :is="Field" v-if="store.projectPath.value && !readonly" :label="shell.scope">
        <ScopeChoice v-model="where" />
      </component>

      <section v-if="status">
        <div class="pl-set__head">
          <h3>{{ shell.heading(optionWords(status).many) }}</h3>
          <component :is="Button" variant="ghost" size="sm" :disabled="readonly" @click="edit(status.id)">{{ shell.editOptions }}</component>
        </div>
        <p class="pl-set__options"><OptionTag v-for="o in status.options" :key="o.id" :option="o" /></p>
      </section>

      <section>
        <div class="pl-set__head">
          <h3>{{ shell.properties }}</h3>
          <component :is="Button" v-if="!readonly" variant="ghost" size="sm" aria-haspopup="dialog" @click="addAt = $event.currentTarget as HTMLElement">{{ shell.addProperty }}</component>
        </div>
        <p v-if="!properties.length" class="pl-set__none">{{ shell.noProperties }}</p>
        <div ref="box" class="pl-set__rows">
          <div
            v-for="(p, i) in properties"
            :key="p.id"
            class="pl-panel__row is-hoverable"
            :class="dropClass(reorder, p.id, i === properties.length - 1)"
            :data-rid="p.id"
            @keydown="step($event, p.id)"
          >
            <span v-if="!readonly" class="pl-panel__grip" :title="shell.reorder(p.name)" @pointerdown="reorder.start($event, p.id)"><Icon name="grip-vertical" /></span>
            <button type="button" class="pl-set__edit" :title="shell.editProperty(p.name)" @click="edit(p.id)">
              <PropertyIcon :type="p.type" />
              <span class="pl-panel__label">{{ p.name || shell.unnamed }}</span>
              <span class="pl-panel__aside">{{ shared.propertyTypes[p.type] }}</span>
            </button>
            <!-- No question first: it can be undone, and a second dialog would wait behind this one. -->
            <component :is="IconButton" v-if="!readonly" size="sm" :label="shell.deleteProperty(p.name)" @click="store.deleteProperty(collectionId, p.id)"><Icon name="trash-2" /></component>
          </div>
        </div>
      </section>

      <footer class="pl-set__foot">
        <component :is="Button" v-if="!readonly" variant="danger" @click="emit('remove')">{{ shell.deleteCollection }}</component>
        <component :is="Button" variant="primary" class="pl-set__done" @click="emit('done')">{{ shell.done }}</component>
      </footer>
    </div>

    <Popover v-if="iconAt" :anchor="iconAt" :width="296" :label="shell.icon" @close="iconAt = null">
      <IconPicker :icon="collection.icon" @icon="icon => store.updateCollection(collectionId, { icon })" />
    </Popover>
    <AddProperty v-if="addAt" :collection-id="collectionId" :anchor="addAt" @close="addAt = null" @added="added" />
  </div>
</template>

<style scoped>
.pl-set { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.pl-set__name { display: flex; align-items: center; gap: 8px; }
.pl-set__icon { flex: none; display: grid; place-items: center; width: var(--h-ctl); height: var(--h-ctl); border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--bg-inset); }
.pl-set__icon:hover:not(:disabled) { border-color: var(--line-strong); }
.pl-set__pair { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: end; }
.pl-set__head { display: flex; align-items: center; gap: 8px; min-height: var(--h-row); }
.pl-set__head h3 { margin: 0; font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); }
.pl-set__head > .btn { margin: 0 -8px 0 auto; }
.pl-set__options { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 4px 0 0; font-size: var(--text-sm); line-height: var(--lh-sm); color: var(--fg-muted); }
.pl-set__none { margin: 4px 0 0; font-size: var(--text-sm); line-height: var(--lh-sm); color: var(--fg-muted); text-wrap: pretty; }
/* The rows' own padding is outside of the text's edge, so their icons stand under the heading. */
.pl-set__rows { margin: 0 -8px; }
.pl-set__edit { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; height: var(--h-row); text-align: left; border-radius: var(--radius-xs); }
.pl-set__edit > svg { color: var(--fg-subtle); }
.pl-set__edit:focus-visible { outline-offset: -2px; border-radius: var(--radius-xs); }
.pl-set__back { margin: 0 0 8px -8px; }
.pl-set__back:focus-visible { outline-offset: -2px; }
.pl-set__foot { display: flex; align-items: center; gap: 8px; }
.pl-set__done { margin-left: auto; }
</style>
