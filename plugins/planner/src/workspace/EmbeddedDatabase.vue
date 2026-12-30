<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue'
import { PLANNER, usePlanner } from '../context.ts'
import { itemWord, viewOf } from '../model.ts'
import { runQuery } from '../query.ts'
import FilterBar from '../shell/FilterBar.vue'
import { newCondition, propertyRows, setFilter } from '../shell/filters.ts'
import PlannerSkeleton from '../shell/PlannerSkeleton.vue'
import SortPanel from '../shell/SortPanel.vue'
import { shell } from '../shell/strings.ts'
import ViewTabs from '../shell/ViewTabs.vue'
import { strings } from '../strings.ts'
import Icon from '../ui/Icon.vue'
import Popover from '../ui/Popover.vue'
import BoardView from '../views/board/BoardView.vue'
import DatabaseView from '../views/DatabaseView.vue'
import { views } from '../views/strings.ts'
import TableView from '../views/table/TableView.vue'

/** One saved view and its source records. Only the view id belongs to the surrounding document. */
const props = defineProps<{ id: string; viewId?: string; readonly: boolean }>()
const emit = defineEmits<{ view: [id: string] }>()
const planner = usePlanner()
const { store, mango } = planner
const { Button, IconButton } = mango.ui.components
const root = ref<HTMLElement>()
const width = ref(0)
const bar = ref<InstanceType<typeof FilterBar>>()
const surface = ref<{ newItem(): void; focus(): void }>()
const local = ref<string>()
const searching = ref(false)
const search = ref('')
const sorting = shallowRef<HTMLElement>()
const collection = computed(() => store.collections.value.find(c => c.id === props.id))
const view = computed(() => {
  const c = collection.value
  return c && (viewOf(c, local.value ?? props.viewId) ?? c.views[0])
})
const list = computed(() => collection.value && store.items(props.id))
const locked = computed(() => props.readonly || store.statusOf(props.id).readonly)
const arrange = computed(() => store.canArrange(props.id))
const result = computed(() => collection.value && view.value && list.value?.status === 'ready'
  ? runQuery(collection.value, list.value.items, view.value, { search: search.value, now: store.now.value, people: store.people(props.id) })
  : null)
const height = computed(() => {
  if (view.value?.type === 'table') return Math.min(380, 110 + 32 * ((result.value?.items.length ?? 0) + (view.value.groupBy ? result.value?.groups.length ?? 0 : 0)))
  if (view.value?.type === 'list') return Math.min(340, 70 + 34 * (result.value?.items.length ?? 0))
  return 340
})
const route = computed(() => ({ collectionId: props.id, viewId: view.value?.id }))
provide(PLANNER, {
  ...planner, route,
  go(next) {
    planner.go(next.collectionId && next.collectionId !== props.id ? next : { ...route.value, ...next })
  },
})
function open(itemId?: string) {
  planner.go({ ...route.value, itemId })
}
function pick(id: string) {
  local.value = id
  if (!props.readonly) emit('view', id)
}
function independent() {
  const v = view.value
  if (!v || locked.value) return
  const made = store.duplicateView(props.id, v.id)
  if (made) pick(made.id)
}
function filter(anchor: HTMLElement) {
  const c = collection.value
  const v = view.value
  if (!c || !v || locked.value) return
  void mango.ui.contextMenu(anchor, propertyRows(c).map(row => ({
    label: row.label,
    onSelect: () => {
      if (locked.value || view.value?.id !== v.id) return
      const condition = newCondition(c, row.id)
      setFilter(store, c, view.value, { conditions: [...view.value.filter.conditions, condition] })
      void nextTick(() => bar.value?.edit(condition.id))
    },
  })))
}
function closeSearch() {
  search.value = ''
  searching.value = false
}
function toggleSearch() {
  if (searching.value) return closeSearch()
  searching.value = true
  void nextTick(() => bar.value?.focusSearch())
}
watch([() => props.id, () => props.viewId], () => { local.value = undefined })
watch(() => props.id, closeSearch)
watch(() => view.value?.id, () => { sorting.value = undefined })
const observer = new ResizeObserver(([entry]) => { if (entry) width.value = entry.contentRect.width })
onMounted(() => { if (root.value) observer.observe(root.value) })
onBeforeUnmount(() => observer.disconnect())
</script>

<template>
  <div ref="root" class="pl-embed" contenteditable="false" @keydown.stop @copy.stop @cut.stop @paste.stop>
    <template v-if="collection && view">
      <div class="pl-embed-tools">
        <button type="button" class="btn btn--ghost btn--sm pl-embed-name" :title="views.openFull" @click="open()">
          <span class="m-cut">{{ collection.name || shell.unnamed }}</span><Icon name="arrow-up-right" />
        </button>
        <ViewTabs :collection="collection" :view="view" :compact="width < 720" :readonly="locked" @pick="pick" />
        <div class="pl-embed-actions">
          <component :is="IconButton" :label="shell.filterItems(itemWord(collection, 2))" :active="searching" @mousedown.prevent @click="toggleSearch"><Icon name="search" /></component>
          <template v-if="arrange">
            <component :is="IconButton" :label="shell.addFilter" :count="view.filter.conditions.length" @click="filter($event.currentTarget)"><Icon name="list-filter" /></component>
            <component :is="IconButton" :label="shell.sortBy" :count="view.sorts.length" @click="sorting = $event.currentTarget"><Icon name="arrow-up-down" /></component>
          </template>
          <template v-if="!locked">
            <component :is="IconButton" :label="views.independent" @click="independent"><Icon name="copy" /></component>
            <component :is="Button" size="sm" @click="closeSearch(); surface?.newItem()">{{ shell.newNamed(itemWord(collection, 1)) }}</component>
          </template>
        </div>
      </div>
      <FilterBar v-if="searching || view.mine || view.filter.conditions.length || view.sorts.length" ref="bar" v-model:search="search"
        :collection="collection" :view="view" :searching="searching" :readonly="!arrange" :can-share="!locked"
        @add="filter" @close-search="closeSearch" @to-view="surface?.focus()" />
      <Popover v-if="sorting && arrange" :anchor="sorting" :width="280" placement="bottom-end" :label="shell.sortBy" @close="sorting = undefined">
        <SortPanel :collection="collection" :view="view" @close="sorting = undefined" />
      </Popover>
      <div v-if="list?.status === 'error'" role="alert">
        {{ shell.itemsFailed(itemWord(collection, 2)) }}
        <component :is="Button" @click="store.loadItems(id)">{{ strings.retry }}</component>
      </div>
      <div v-else-if="result" class="pl-embed-view" :style="{ height: height + 'px' }">
        <component :is="view.type === 'board' ? BoardView : view.type === 'table' ? TableView : DatabaseView"
          :key="id + '/' + view.id + '/' + view.type" ref="surface" :collection="collection" :view="view"
          :readonly="locked" :result="result" :search="search" :open-item-id="null" @open="open" />
      </div>
      <PlannerSkeleton v-else />
    </template>
    <span v-else class="pl-embed-missing" role="status">{{ views.missing }}</span>
  </div>
</template>

<style scoped>
.pl-embed { container-type: inline-size; min-width: 0; max-width: 100%; margin-block: 12px; color: var(--fg); font-size: var(--text-sm); font-weight: 400; line-height: var(--lh-sm); white-space: normal; user-select: none; }
.pl-embed-tools, .pl-embed-actions, .pl-embed-name { display: flex; align-items: center; gap: 4px; }
.pl-embed-tools { flex-wrap: wrap; padding-block: 4px; border-bottom: 1px solid var(--line); }
.pl-embed-name { min-width: 0; max-width: min(250px, 100%); font-weight: var(--strong); }
.pl-embed-actions { margin-left: auto; flex-wrap: wrap; }
.pl-embed-view { display: flex; flex-direction: column; min-width: 0; max-height: 60vh; overflow: hidden; border-bottom: 1px solid var(--line); }
.pl-embed-view > * { min-width: 0; min-height: 0; flex: 1; }
.pl-embed-missing { color: var(--fg-subtle); }
</style>
