<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { usePlanner } from '../context.ts'
import { itemWord, propertyOf, TITLE, type Collection, type Condition, type View } from '../model.ts'
import { isActive } from '../query.ts'
import Icon from '../ui/Icon.vue'
import Popover from '../ui/Popover.vue'
import ConditionEditor from './ConditionEditor.vue'
import { conditionText, operatorText, propertyName, setFilter, setSorts } from './filters.ts'
import SortPanel from './SortPanel.vue'
import { shell } from './strings.ts'

/**
 * What the view is searched, filtered and sorted by, editable in place. Shown only while there is something to show.
 * `readonly`: the filters are not this person's to change. `canShare`: the view may be written, for everyone.
 */
const props = defineProps<{ collection: Collection; view: View; readonly: boolean; canShare: boolean; searching: boolean }>()
const emit = defineEmits<{
  add: [anchor: HTMLElement]
  /** Escape in an empty field, or one left empty. */
  'close-search': [toView: boolean]
  /** On from the field to what it found. */
  'to-view': []
}>()
const search = defineModel<string>('search', { required: true })
const { store, mango } = usePlanner()
const { Search, Button } = mango.ui.components

const root = ref<HTMLElement | null>(null)
const editing = ref<{ id: string; anchor: HTMLElement } | null>(null)
const sorting = ref<HTMLElement | null>(null)
const conditions = computed(() => props.view.filter.conditions)
const edited = computed(() => conditions.value.find(c => c.id === editing.value?.id) ?? null)
watch(() => props.view.id, () => {
  editing.value = null
  sorting.value = null
})

/** Opens a filter's editor, once its chip is there. */
async function edit(id: string) {
  await nextTick()
  const anchor = root.value?.querySelector<HTMLElement>(`[data-cid="${CSS.escape(id)}"]`)
  if (anchor) editing.value = { id, anchor }
}
function change(id: string, part: Partial<Condition>, typing = false) {
  setFilter(store, props.collection, props.view, { conditions: conditions.value.map(c => (c.id === id ? { ...c, ...part } : c)) }, typing)
}
function remove(id: string) {
  editing.value = null
  setFilter(store, props.collection, props.view, { conditions: conditions.value.filter(c => c.id !== id) })
}
function clearAll() {
  store.updateView(props.collection.id, props.view.id, { filter: { match: 'and', conditions: [] }, sorts: [] })
}
const onDelete = (e: KeyboardEvent, run: () => void) => {
  if (e.key !== 'Delete' && e.key !== 'Backspace') return
  e.preventDefault()
  e.stopPropagation()
  run()
}
const field = ref<{ focus(): void; select(): void } | null>(null)
function onSearchKey(e: KeyboardEvent) {
  if (e.isComposing) return
  // With text in it the field empties itself first.
  if (e.key === 'Escape' && !search.value) emit('close-search', true)
  else if (e.key === 'ArrowDown' || e.key === 'Enter') emit('to-view')
  else return
  e.preventDefault()
  e.stopPropagation()
}
function focusSearch() {
  field.value?.focus()
  field.value?.select()
}
defineExpose({ edit, focusSearch })
</script>

<template>
  <div ref="root" class="pl-bar">
    <component
      :is="Search"
      v-if="searching"
      ref="field"
      v-model="search"
      row
      class="pl-bar__search"
      :label="shell.filterItems(itemWord(collection, 2))"
      @keydown="onSearchKey"
      @blur="!search && emit('close-search', false)"
    />

    <button
      v-if="conditions.length > 1"
      type="button"
      class="btn btn--ghost btn--sm"
      :disabled="readonly"
      :title="shell.matchHint"
      @click="setFilter(store, collection, view, { match: view.filter.match === 'and' ? 'or' : 'and' })"
    >{{ view.filter.match === 'and' ? shell.matchAll : shell.matchAny }}</button>

    <span v-for="c in conditions" :key="c.id" class="pl-chip" :class="{ 'is-idle': !isActive(c), 'is-open': editing?.id === c.id }">
      <button
        type="button"
        class="pl-chip__main"
        :data-cid="c.id"
        :disabled="readonly"
        aria-haspopup="dialog"
        :aria-expanded="editing?.id === c.id"
        :title="`${shell.editFilter}: ${shell.conditionName(propertyName(collection, c.propertyId))} ${operatorText(c.operator, propertyOf(collection, c.propertyId)?.type ?? TITLE, c.value)} ${conditionText(collection, c, store.people(collection.id))}`"
        @click="edit(c.id)"
        @keydown="onDelete($event, () => !readonly && remove(c.id))"
      >
        <span class="pl-chip__name">{{ shell.conditionName(propertyName(collection, c.propertyId)) }}</span>
        <span class="pl-chip__op">{{ operatorText(c.operator, propertyOf(collection, c.propertyId)?.type ?? TITLE, c.value) }}</span>
        <span v-if="conditionText(collection, c, store.people(collection.id))" class="pl-chip__value">{{ conditionText(collection, c, store.people(collection.id)) }}</span>
        <span v-else-if="!isActive(c)" class="pl-chip__op">…</span>
      </button>
      <button v-if="!readonly" type="button" class="pl-chip__x" :aria-label="shell.removeFilter" :title="shell.removeFilter" @click="remove(c.id)"><Icon name="x" /></button>
    </span>

    <span v-for="s in view.sorts" :key="s.propertyId" class="pl-chip">
      <button
        type="button"
        class="pl-chip__main"
        :disabled="readonly"
        aria-haspopup="dialog"
        :aria-label="`${shell.editSort}: ${propertyName(collection, s.propertyId)}, ${s.direction === 'asc' ? shell.ascending : shell.descending}`"
        :title="shell.editSort"
        @click="sorting = $event.currentTarget as HTMLElement"
        @keydown="onDelete($event, () => !readonly && setSorts(store, collection, view, view.sorts.filter(e => e.propertyId !== s.propertyId)))"
      >
        <Icon :name="s.direction === 'asc' ? 'arrow-up' : 'arrow-down'" />
        <span class="pl-chip__name">{{ propertyName(collection, s.propertyId) }}</span>
      </button>
      <button v-if="!readonly" type="button" class="pl-chip__x" :aria-label="shell.removeSort" :title="shell.removeSort" @click="setSorts(store, collection, view, view.sorts.filter(e => e.propertyId !== s.propertyId))"><Icon name="x" /></button>
    </span>

    <template v-if="!readonly && (conditions.length || view.sorts.length)">
      <component :is="Button" v-if="conditions.length" variant="ghost" size="sm" :title="shell.addFilter" @click="emit('add', $event.currentTarget as HTMLElement)">{{ shell.addFilter }}</component>
      <component :is="Button" variant="ghost" size="sm" class="pl-bar__clear" @click="clearAll">{{ shell.clear }}</component>
    </template>
    <span v-if="view.mine" class="pl-bar__mine">
      <component :is="Button" variant="ghost" size="sm" :title="shell.resetViewHint" @click="store.resetView(collection.id, view.id)">{{ shell.resetView }}</component>
      <component :is="Button" v-if="canShare" size="sm" :title="shell.forEveryoneHint" @click="store.saveViewForEveryone(collection.id, view.id)">{{ shell.forEveryone }}</component>
    </span>

    <Popover v-if="editing && edited" :key="editing.id" :anchor="editing.anchor" :width="280" :label="shell.editFilter" @close="editing = null">
      <ConditionEditor
        :collection="collection"
        :condition="edited"
        @change="(part, typing) => change(edited!.id, part, typing)"
        @remove="remove(edited!.id)"
        @done="editing = null"
      />
    </Popover>
    <Popover v-if="sorting" :anchor="sorting" :width="300" :label="shell.sortBy" @close="sorting = null">
      <SortPanel :collection="collection" :view="view" @close="sorting = null" />
    </Popover>
  </div>
</template>

<style scoped>
.pl-bar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-height: var(--h-bar); padding: 5px 8px; border-bottom: 1px solid var(--line-soft); }
.pl-bar__mine { display: flex; gap: 4px; margin-left: auto; }
.pl-bar__search { flex: 0 1 280px; min-width: 140px; }
/* A filter is a field: what it compares, and with what. */
.pl-chip { display: inline-flex; align-items: center; max-width: 100%; min-width: 0; height: var(--h-row); background: var(--bg-inset); border: 1px solid var(--line); border-radius: var(--radius-sm); font-size: var(--text-sm); color: var(--fg-muted); transition: border-color var(--dur-fast) var(--ease-out); }
.pl-chip:hover { border-color: var(--line-strong); }
.pl-chip.is-open { border-color: var(--focus-ring); }
.pl-chip.is-idle { border-style: dashed; }
.pl-chip .pl-chip__main { display: inline-flex; align-items: center; gap: 6px; min-width: 0; height: 100%; padding: 0 0 0 7px; background: none; color: inherit; border-radius: var(--radius-sm); }
.pl-chip__main:disabled { cursor: default; padding-right: 7px; }
.pl-chip__main > svg { flex: none; width: 14px; height: 14px; color: var(--fg-subtle); }
.pl-chip__main > span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pl-chip__name { max-width: 160px; }
.pl-chip__op { flex: none; color: var(--fg-subtle); }
.pl-chip__value { max-width: 220px; color: var(--fg); }
.pl-chip__x { flex: none; display: grid; place-items: center; width: 24px; height: 100%; color: var(--fg-subtle); border-radius: var(--radius-xs); }
.pl-chip__x svg { width: 14px; height: 14px; }
.pl-chip__x:hover { color: var(--fg); }
:is(.pl-chip__main, .pl-chip__x):focus-visible { outline-offset: -2px; }
.pl-bar__clear { margin-left: -8px; }
</style>
