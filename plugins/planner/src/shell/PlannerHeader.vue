<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { usePlanner } from '../context.ts'
import type { PluginMenuRow } from '../host.ts'
import { icons as viewIcons } from '../views/strings.ts'
import { itemWord, TITLE, propertyOf, type Collection, type View } from '../model.ts'
import Icon from '../ui/Icon.vue'
import Popover from '../ui/Popover.vue'
import PropertyIcon from '../ui/PropertyIcon.vue'
import AddProperty from '../values/AddProperty.vue'
import { collectionRows, transferRows } from './collectionMenu.ts'
import CollectionSwitcher from './CollectionSwitcher.vue'
import { newCondition, propertyRows, setFilter } from './filters.ts'
import GroupPanel from './GroupPanel.vue'
import { keyLabel } from './keys.ts'
import PickList from './PickList.vue'
import PropertiesPanel from './PropertiesPanel.vue'
import { useRepository } from './repository.ts'
import SortPanel from './SortPanel.vue'
import { shell } from './strings.ts'
import ViewTabs from './ViewTabs.vue'

/** The planner's one row: which collection, which view of it, and what to find in it. */
const props = defineProps<{
  collection: Collection
  view: View
  /** The search field shows, in the row below. */
  searching: boolean
  /** How many items the collection has; null while they load. */
  count: number | null
  readonly: boolean
  saving: boolean
  /** The width of the planner. */
  width: number
  /** An item covers the view: nothing to filter or sort. */
  covered: boolean
}>()
const emit = defineEmits<{
  collection: [collection: Collection]
  view: [viewId: string]
  'new-collection': []
  'new-item': []
  /** A filter was added: edit it. */
  filtered: [conditionId: string]
  /** Show the search field, or put it away. */
  search: []
}>()
const planner = usePlanner()
const { store, mango } = planner
const { Button, IconButton } = mango.ui.components

type Pop = 'switch' | 'filter' | 'sort' | 'group' | 'properties' | 'addProperty'
const pop = ref<{ name: Pop; anchor: HTMLElement } | null>(null)
const more = ref<HTMLElement | null>(null)
const tabs = ref<InstanceType<typeof ViewTabs> | null>(null)

/** Less room: the repository goes, then the views fold into one button, then the count and the word on "New". */
const wide = computed(() => props.width >= 900)
const compactViews = computed(() => props.width < 620)
const roomy = computed(() => props.width >= 520)
const filters = computed(() => props.view.filter.conditions.length)
/** What "…" has that is in use and not plain to see. */
const marked = computed(() => (props.view.type !== 'board' && props.view.groupBy !== null) || props.view.hiddenGroups.length > 0)
const many = computed(() => itemWord(props.collection, 2))
const one = computed(() => itemWord(props.collection, 1))
const repository = useRepository(mango, store, () => props.collection)

function open(name: Pop, anchor: EventTarget | HTMLElement | null) {
  if (anchor) pop.value = { name, anchor: anchor as HTMLElement }
}
const close = () => { pop.value = null }
/** Filters and sorting: one's own on a server, so there also where nothing can be written. */
const arrange = computed(() => store.canArrange(props.collection.id))

async function menu(at: HTMLElement | { x: number; y: number }) {
  let next: (() => unknown) | undefined
  const panel = (name: Pop) => () => { next = () => open(name, more.value) }
  const then = (rows: PluginMenuRow[]) => () => { next = () => mango.ui.contextMenu(at, rows) }
  const v = props.view
  const own = collectionRows(planner, props.collection, v.groupBy).map((r, i) => (i ? r : { ...r, divider: true }))
  const rows: PluginMenuRow[] = [
    ...(arrange.value && !props.covered ? [
      { label: shell.sortMenu, icon: 'arrow-up-down', aside: v.sorts.length ? String(v.sorts.length) : undefined, onSelect: panel('sort') },
    ] : []),
    ...(props.readonly || props.covered ? [] : [
      { label: shell.groupMenu, icon: 'group', aside: v.groupBy ? propertyOf(props.collection, v.groupBy)?.name : undefined, onSelect: panel('group') },
      { label: shell.propertiesMenu, icon: 'sliders-horizontal', onSelect: panel('properties') },
    ]),
    { label: shell.viewMenu, aside: v.name, icon: viewIcons[v.type], divider: true, onSelect: then(tabs.value?.currentRows() ?? []) },
    ...(props.readonly ? [] : [{ label: shell.addViewMenu, icon: 'plus', onSelect: then(tabs.value?.addRows() ?? []) }]),
    ...own.slice(0, -1),
    { label: shell.transfer, icon: 'arrow-down-up', onSelect: then(transferRows(planner, props.collection)) },
    { label: shell.undo(store.undoLabel.value), icon: 'undo-2', divider: true, kbd: keyLabel(mango, 'Z'), disabled: props.readonly || !store.canUndo.value, onSelect: () => store.undo() },
    { label: shell.redo(store.redoLabel.value), icon: 'redo-2', kbd: keyLabel(mango, 'Shift', 'Z'), disabled: props.readonly || !store.canRedo.value, onSelect: () => store.redo() },
    ...own.slice(-1),
  ]
  await mango.ui.contextMenu(at, rows)
  await next?.()
}

function addFilter(propertyId: string) {
  const c = newCondition(props.collection, propertyId)
  close()
  setFilter(store, props.collection, props.view, { conditions: [...props.view.filter.conditions, c] })
  emit('filtered', c.id)
}
function addProperty() {
  const anchor = pop.value?.anchor
  if (anchor) void nextTick(() => open('addProperty', anchor))
}
const typeOf = (id: string) => (id === TITLE ? 'text' : propertyOf(props.collection, id)?.type ?? 'text')

const titleTip = computed(() => (props.collection.description ? `${props.collection.description}\n${shell.switchCollection}` : shell.switchCollection))
defineExpose({ openFilter: (anchor: HTMLElement) => open('filter', anchor) })
</script>

<template>
  <header class="m-bar pl-head">
    <button
      type="button"
      class="btn btn--ghost btn--sm pl-head__title"
      aria-haspopup="dialog"
      :aria-expanded="pop?.name === 'switch'"
      :aria-label="`${collection.name || shell.unnamed}, ${shell.switchCollection.toLowerCase()}`"
      :title="titleTip"
      @click="open('switch', $event.currentTarget)"
      @contextmenu.prevent="menu({ x: $event.clientX, y: $event.clientY })"
    >
      <span class="m-name m-cut">{{ collection.name || shell.unnamed }}</span>
      <Icon name="chevron-down" class="btn__chev" />
    </button>
    <span v-if="count !== null && roomy" class="pl-head__count">{{ count }} {{ itemWord(collection, count) }}</span>
    <button v-if="repository?.url && wide" type="button" class="btn btn--ghost btn--sm pl-head__repo" :title="shell.openRepository(repository.label)" @click="mango.workspace.openBrowser(repository.url)">
      <span class="m-cut">{{ repository.label }}</span>
    </button>
    <span v-else-if="repository && wide" class="pl-head__count m-cut" :title="shell.projectNamed(repository.label)">{{ repository.label }}</span>
    <span v-if="saving && roomy" class="pl-head__count" role="status">{{ shell.saving }}</span>

    <div class="m-bar__e pl-head__end">
      <ViewTabs ref="tabs" :collection="collection" :view="view" :compact="compactViews" :readonly="readonly" @pick="id => emit('view', id)" />
      <span class="m-bar__sep" aria-hidden="true" />
      <template v-if="!covered">
        <component :is="IconButton" :label="shell.filterItems(many)" :shortcut="keyLabel(mango, 'F')" :active="searching" @mousedown.prevent @click="emit('search')"><Icon name="search" /></component>
        <template v-if="arrange">
          <component
            :is="IconButton"
            :label="filters ? `${shell.addFilter} (${filters})` : shell.addFilter"
            :count="filters"
            aria-haspopup="dialog"
            :aria-expanded="pop?.name === 'filter'"
            @click="open('filter', $event.currentTarget)"
          ><Icon name="list-filter" /></component>
          <component
            :is="IconButton"
            :label="shell.sortBy"
            :count="view.sorts.length"
            aria-haspopup="dialog"
            :aria-expanded="pop?.name === 'sort'"
            @click="open('sort', $event.currentTarget)"
          ><Icon name="arrow-up-down" /></component>
        </template>
      </template>
      <span ref="more" class="pl-head__more">
        <component :is="IconButton" :label="shell.more" aria-haspopup="menu" @click="menu($event.currentTarget)"><Icon name="ellipsis" /></component>
        <span v-if="marked" class="pl-head__dot" aria-hidden="true" />
      </span>
      <component :is="Button" v-if="!readonly && roomy" variant="primary" size="sm" class="pl-head__new" :title="`${shell.newNamed(one)} (${keyLabel(mango, 'Shift', 'Enter')})`" @click="emit('new-item')">{{ shell.newNamed(one) }}</component>
      <component :is="IconButton" v-else-if="!readonly" :label="shell.newNamed(one)" :shortcut="keyLabel(mango, 'Shift', 'Enter')" @click="emit('new-item')"><Icon name="plus" /></component>
    </div>

    <template v-if="pop">
      <Popover v-if="pop.name === 'switch'" :anchor="pop.anchor" :width="280" :label="shell.switchCollection" @close="close">
        <CollectionSwitcher :current-id="collection.id" @pick="(c) => { close(); emit('collection', c) }" @create="close(); emit('new-collection')" @leave="close" />
      </Popover>
      <Popover v-else-if="pop.name === 'filter'" :anchor="pop.anchor" :width="240" placement="bottom-end" :label="shell.filterBy" @close="close">
          <PickList :rows="propertyRows(collection)" :label="shell.filterBy" :placeholder="shell.filterBy" @pick="addFilter">
            <template #icon="{ row }"><PropertyIcon :type="typeOf(row.id)" /></template>
          </PickList>
      </Popover>
      <Popover v-else-if="pop.name === 'sort'" :anchor="pop.anchor" :width="280" placement="bottom-end" :label="shell.sortBy" @close="close">
        <SortPanel :collection="collection" :view="view" @close="close" />
      </Popover>
      <Popover v-else-if="pop.name === 'group'" :anchor="pop.anchor" :width="260" placement="bottom-end" :label="shell.groupBy" @close="close">
        <GroupPanel :collection="collection" :view="view" @add-property="addProperty" />
      </Popover>
      <Popover v-else-if="pop.name === 'properties'" :anchor="pop.anchor" :width="312" placement="bottom-end" :label="shell.properties" @close="close">
        <PropertiesPanel :collection="collection" :view="view" @add-property="addProperty" />
      </Popover>
      <AddProperty v-else :collection-id="collection.id" :anchor="pop.anchor" @close="close" />
    </template>
  </header>
</template>

<style scoped>
.pl-head__title { flex: 0 1 auto; min-width: 56px; max-width: 280px; color: var(--fg); }
.pl-head__count { flex: 0 0 auto; padding-left: 2px; font-size: var(--text-xs); color: var(--fg-subtle); white-space: nowrap; font-variant-numeric: tabular-nums; }
.pl-head__count + .pl-head__count { margin-left: 12px; }
.pl-head__repo { flex: 0 1 auto; min-width: 0; max-width: 220px; margin-left: 4px; font-size: var(--text-xs); color: var(--fg-subtle); }
.pl-head__end { flex: 0 1 auto; min-width: 0; padding-right: 0; }
.pl-head__more { position: relative; flex: none; display: inline-flex; }
/* Something in the menu is in use and not plain to see. */
.pl-head__dot { position: absolute; top: 5px; right: 4px; width: 6px; height: 6px; border-radius: 50%; background: var(--fg-muted); pointer-events: none; }
.pl-head__new { margin-left: 6px; }
</style>
