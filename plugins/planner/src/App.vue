<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { PLANNER, readRoute, VIEW_ID, type Planner, type Route } from './context.ts'
import type { MangoPluginApi, TabContext } from './host.ts'
import ItemPage from './item/ItemPage.vue'
import { itemWord, viewOf, type Collection } from './model.ts'
import { isActive, runQuery } from './query.ts'
import { askNewCollection } from './shell/dialogs.ts'
import FilterBar from './shell/FilterBar.vue'
import ItemPane from './shell/ItemPane.vue'
import { inTextField, isMod } from './shell/keys.ts'
import PlannerHeader from './shell/PlannerHeader.vue'
import PlannerSkeleton from './shell/PlannerSkeleton.vue'
import Assistant from './ai/Assistant.vue'
import WorkspaceShell from './workspace/WorkspaceShell.vue'
import DatabaseView from './views/DatabaseView.vue'
import { kindOfNode } from './workspace.ts'
import { shell } from './shell/strings.ts'
import type { PlannerStore } from './store.ts'
import { strings } from './strings.ts'
import Icon from './ui/Icon.vue'
import { anyLayerOpen } from './ui/layers.ts'
import BoardView from './views/board/BoardView.vue'
import TableView from './views/table/TableView.vue'

/** The planner's tab: a header, the filters in use, the view, and the item that is open. */
const props = defineProps<{ mango: MangoPluginApi; store: PlannerStore; ctx: TabContext }>()
const { status, error, workspace, sourceStatus, saving } = props.store
const { Button } = props.mango.ui.components

/* ---------- where it is */

const route = computed<Route>(() => {
  const r = readRoute(props.ctx.state)
  // An explicit null is Home. A tab with no saved route resumes its last page.
  const id = r ? r.collectionId : props.store.lastCollection()
  if (!id || !workspace.value.some(c => c.id === id)) return { collectionId: null }
  return r ?? { collectionId: id }
})
function go(next: Partial<Route>) {
  const elsewhere = next.collectionId !== undefined && next.collectionId !== route.value.collectionId
  props.ctx.setState({ ...(elsewhere ? {} : route.value), ...next })
}
const assistant = ref<InstanceType<typeof Assistant>>()
const recording = ref(false)
const aiPref = ref(props.mango.storage.get<boolean>('plannerAI') !== false)
const aiEnabled = computed(() => aiPref.value && !!props.mango.ai && !!props.mango.voice)
function toggleAI() {
  aiPref.value = !aiPref.value
  props.mango.storage.set('plannerAI', aiPref.value)
}
const planner: Planner = {
  mango: props.mango, store: props.store, route, go, aiEnabled,
  ask: input => { if (aiEnabled.value) void assistant.value?.open(input) },
}
provide(PLANNER, planner)

const active = computed(() => workspace.value.find(c => c.id === route.value.collectionId) ?? null)
const collection = computed(() => active.value && kindOfNode(active.value) === 'database' ? active.value : null)
const view = computed(() => {
  const c = collection.value
  return c && (viewOf(c, route.value.viewId) ?? viewOf(c, props.store.lastView(c.id)) ?? c.views[0] ?? null)
})
const list = computed(() => (collection.value ? props.store.items(collection.value.id) : null))
/** Of the place the collection on screen lives in. */
const here = computed(() => (collection.value ? props.store.statusOf(collection.value.id) : sourceStatus.value))
const readonly = computed(() => here.value.readonly)

// An edit to the current page or a change of view isn't another visit.
watch([() => route.value.collectionId, props.store.projectPath], ([id, project]) => {
  if (id && project === props.ctx.projectPath) props.store.rememberCollection(id)
}, { immediate: true })
function show(c: Collection) {
  go({ collectionId: c.id })
  void nextTick(focusView)
}
function showView(viewId: string) {
  const c = collection.value
  if (!c) return
  props.store.rememberView(c.id, viewId)
  go({ viewId, ...(covered.value ? { itemId: undefined } : {}) })
}
async function newCollection() {
  const made = await askNewCollection(planner)
  if (made) show(made)
}

/* ---------- what it shows */

const search = ref('')
const applied = ref('')
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (text) => {
  clearTimeout(searchTimer)
  if (!text) applied.value = ''
  else searchTimer = setTimeout(() => { applied.value = text }, 80)
})
/** The search field shows: asked for, or in use. */
const searching = ref(false)
watch(() => route.value.collectionId, () => {
  search.value = ''
  searching.value = false
})

const DAYS = new Set(['today', 'overdue', 'nextDays', 'pastDays'])
const result = computed(() => {
  const c = collection.value
  const v = view.value
  if (!c || !v || !list.value) return null
  // Only a filter about today has to follow the clock.
  const now = v.filter.conditions.some(x => DAYS.has(x.operator)) ? props.store.now.value : undefined
  return runQuery(c, list.value.items, v, { search: applied.value, now, people: props.store.people(c.id) })
})
const filtering = computed(() => !!view.value?.filter.conditions.some(isActive))
const hasBar = computed(() => !!view.value && (searching.value || search.value !== '' || view.value.filter.conditions.length + view.value.sorts.length > 0))
const noMatches = computed(() => !!result.value && result.value.total > 0 && !result.value.items.length && (filtering.value || applied.value.trim() !== ''))
function clearAll() {
  search.value = ''
  searching.value = false
  if (filtering.value && collection.value && view.value) {
    props.store.updateView(collection.value.id, view.value.id, { filter: { match: view.value.filter.match, conditions: [] } })
  }
}

/* ---------- the item */

const MODE_KEY = 'itemMode'
const mode = ref<'side' | 'full'>(props.mango.storage.get(MODE_KEY) === 'full' ? 'full' : 'side')
const item = computed(() => {
  const id = route.value.itemId
  return id && collection.value && list.value?.items.some(i => i.id === id) ? id : null
})
const full = computed(() => item.value !== null && mode.value === 'full')
/** Between side and full the one gives way to the other: nothing slides. */
const swapping = ref(false)
function toggleMode() {
  swapping.value = true
  void nextTick(() => { swapping.value = false })
  mode.value = mode.value === 'side' ? 'full' : 'side'
  props.mango.storage.set(MODE_KEY, mode.value)
}
function closeItem() {
  go({ itemId: undefined })
  void nextTick(focusView)
}

/* ---------- parts */

const root = ref<HTMLElement | null>(null)
const head = ref<InstanceType<typeof PlannerHeader> | null>(null)
const bar = ref<InstanceType<typeof FilterBar> | null>(null)
const viewRef = ref<{ newItem(): void; focus(): void; selectedIds(): string[] } | null>(null)
const selected = () => viewRef.value?.selectedIds() ?? []
const pane = ref<HTMLElement>()
const width = ref(1000)
const sideOver = computed(() => width.value < 760)
/** The item is all there is to see. */
const covered = computed(() => full.value || (item.value !== null && width.value < 560))

function focusView() {
  viewRef.value?.focus()
}
async function newItem() {
  if (readonly.value || list.value?.status !== 'ready') return
  if (covered.value || (item.value && sideOver.value)) go({ itemId: undefined })
  // What is added would not show under a search it does not match.
  search.value = ''
  searching.value = false
  await nextTick()
  viewRef.value?.newItem()
}
async function openSearch() {
  searching.value = true
  await nextTick()
  bar.value?.focusSearch()
}
function closeSearch(toView: boolean) {
  search.value = ''
  searching.value = false
  if (toView) focusView()
}
async function editFilter(id: string) {
  await nextTick()
  void bar.value?.edit(id)
}

/** Not for a moment's write: only when it takes long. */
const slow = ref(false)
let slowTimer: ReturnType<typeof setTimeout> | undefined
watch(saving, (on) => {
  clearTimeout(slowTimer)
  if (on) slowTimer = setTimeout(() => { slow.value = true }, 900)
  else slow.value = false
})

const banner = computed(() => {
  const s = here.value
  if (!s.online) return { icon: 'cloud-off', title: shell.offline, body: s.message || shell.offlineBody }
  if (s.readonly) return { icon: 'lock', title: shell.readonly, body: s.message || shell.readonlyBody }
  return null
})

/* ---------- keys */

function onKey(e: KeyboardEvent) {
  if (!collection.value || e.defaultPrevented || !isMod(props.mango, e) || e.altKey || anyLayerOpen()) return
  const target = e.target as Node | null
  const inside = !!root.value?.contains(target)
  // Nothing has the focus, and the planner is what is in view.
  const bare = target === document.body && props.mango.ui.tabs.active()?.viewId === VIEW_ID
  if (!inside && !bare) return
  const key = e.key.toLowerCase()
  if (key === 'f' && !e.shiftKey) {
    if (!collection.value || covered.value) return
    void openSearch()
  } else if (key === 'z' || (key === 'y' && !e.shiftKey)) {
    if (inTextField(target)) return
    if (key === 'y' || e.shiftKey) props.store.redo()
    else props.store.undo()
  } else if (key === 'enter' && e.shiftKey) void newItem()
  else return
  e.preventDefault()
  e.stopPropagation()
}

let sizes: ResizeObserver | null = null
watch(pane, (el, old) => {
  if (old) sizes?.unobserve(old)
  if (el) { width.value = el.clientWidth; sizes?.observe(el) }
})
onMounted(() => {
  window.addEventListener('keydown', onKey)
  sizes = new ResizeObserver(() => { width.value = pane.value?.clientWidth ?? width.value })
  if (pane.value) sizes.observe(pane.value)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  sizes?.disconnect()
  clearTimeout(searchTimer)
  clearTimeout(slowTimer)
})
</script>

<template>
  <div ref="root" class="pl-app" data-own-find tabindex="-1">
    <div v-if="status === 'error'" class="pl-fail" role="alert">
      <p class="pl-fail__title">{{ strings.loadFailed }}</p>
      <p v-if="error" class="pl-fail__body selectable">{{ error }}</p>
      <component :is="Button" @click="store.load()">{{ strings.retry }}</component>
    </div>
    <PlannerSkeleton v-else-if="status !== 'ready' && !active" head />
    <WorkspaceShell v-else :node="active" :recording="recording" :selected="selected" @toggle-ai="toggleAI">
      <div v-if="collection && view" ref="pane" class="pl-database">
        <PlannerHeader
          ref="head"
          :searching="searching || search !== ''"
          :collection="collection"
          :view="view"
          :readonly="readonly"
          :saving="slow"
          :count="list?.status === 'ready' ? list.items.length : null"
          :width="width"
          :covered="covered"
          @collection="show"
          @view="showView"
          @new-collection="newCollection"
          @new-item="newItem"
          @filtered="editFilter"
          @search="searching || search ? closeSearch(true) : openSearch()"
        />
        <div v-if="banner" class="pl-note" role="status">
          <Icon :name="banner.icon" /><span><b>{{ banner.title }}</b> {{ banner.body }}</span>
        </div>
        <FilterBar
          v-if="hasBar && !covered"
          ref="bar"
          v-model:search="search"
          :searching="searching || search !== ''"
          :collection="collection"
          :view="view"
          :readonly="readonly"
          @add="el => head?.openFilter(el)"
          @close-search="closeSearch"
          @to-view="focusView"
        />

        <div v-if="list?.status === 'error'" class="pl-fail" role="alert">
          <p class="pl-fail__title">{{ shell.itemsFailed(itemWord(collection, 2)) }}</p>
          <p v-if="list.error" class="pl-fail__body selectable">{{ list.error }}</p>
          <component :is="Button" @click="store.loadItems(collection.id)">{{ strings.retry }}</component>
        </div>
        <PlannerSkeleton v-else-if="list?.status !== 'ready' || !result" />
        <div v-else class="pl-body">
          <div v-show="!full" class="pl-view" :inert="full">
            <div v-if="noMatches" class="pl-note" role="status">
              <span>{{ applied.trim() ? shell.noMatchesSearch(applied.trim(), itemWord(collection, 2)) : shell.noMatches(itemWord(collection, 2)) }}</span>
              <button type="button" class="btn btn--ghost btn--sm pl-note__act" @click="clearAll">{{ applied.trim() && filtering ? shell.clearAll : filtering ? shell.clearFilters : shell.clearSearch }}</button>
            </div>
            <component
              :is="view.type === 'board' ? BoardView : view.type === 'table' ? TableView : DatabaseView"
              :key="`${collection.id}/${view.id}/${view.type}`"
              ref="viewRef"
              class="pl-view__in"
              :collection="collection"
              :view="view"
              :result="result"
              :search="applied"
              :readonly="readonly"
              :open-item-id="item"
              @open="(id: string) => go({ itemId: id })"
            />
          </div>
          <Transition name="pl-page">
            <ItemPage v-if="item && full" :collection="collection" :item-id="item" mode="full" class="pl-full" @close="closeItem" @toggle-mode="toggleMode" />
          </Transition>
          <Transition name="pl-drawer" :css="!swapping">
            <ItemPane v-if="item && !full" :available="width" :overlay="sideOver">
              <ItemPage :collection="collection" :item-id="item" mode="side" class="pl-full" @close="closeItem" @toggle-mode="toggleMode" />
            </ItemPane>
          </Transition>
        </div>
      </div>
    </WorkspaceShell>
    <Assistant v-if="aiEnabled" ref="assistant" @active="recording = $event" />
  </div>
</template>

<style scoped>
.pl-app { flex: 1; min-width: 0; min-height: 0; height: 100%; display: flex; flex-direction: column; overflow: hidden; container: planner / inline-size; background: var(--bg-canvas); }
.pl-database { display: flex; flex-direction: column; min-height: 0; min-width: 0; flex: 1; }
.pl-app:focus-visible { outline: none; }
/* Clipped, not scrolled: focus in a drawer on its way in must not pull it. */
.pl-body { position: relative; flex: 1; min-height: 0; display: flex; overflow: clip; }
.pl-view { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.pl-view__in { flex: 1; min-height: 0; min-width: 0; }
.pl-full { flex: 1; min-width: 0; min-height: 0; }
/* The drawer slides over the view, which gets its new width while it is covered: nothing is laid out on the way. */
.pl-body > .pl-drawer-enter-active, .pl-body > .pl-drawer-leave-active { position: absolute; inset: 0 0 0 auto; z-index: 6; will-change: transform; transition: transform calc(280ms * var(--motion-scale)) cubic-bezier(0.32, 0.72, 0, 1); }
.pl-body > .pl-drawer-leave-active { pointer-events: none; transition-duration: calc(220ms * var(--motion-scale)); }
.pl-body > .pl-drawer-enter-from, .pl-body > .pl-drawer-leave-to { transform: translateX(100%); }
.pl-body > .pl-page-enter-active, .pl-body > .pl-page-leave-active { transition: opacity var(--dur-med) var(--ease-out), transform var(--dur-med) var(--ease-out); }
.pl-body > .pl-page-leave-active { position: absolute; inset: 0; z-index: 6; pointer-events: none; transition-duration: var(--dur-fast); }
.pl-body > .pl-page-enter-from, .pl-body > .pl-page-leave-to { opacity: 0; }
.pl-body > .pl-page-enter-from { transform: translateY(6px); }
@media (prefers-reduced-motion: reduce) {
  .pl-body > .pl-drawer-enter-active, .pl-body > .pl-drawer-leave-active, .pl-body > .pl-page-enter-active, .pl-body > .pl-page-leave-active { transition-duration: 1ms; }
}
/* One line over the view: what holds for all of it. */
.pl-note { flex: none; display: flex; align-items: center; gap: 8px; min-height: var(--h-bar); padding: 5px 8px 5px 16px; border-bottom: 1px solid var(--line-soft); font-size: var(--text-sm); line-height: var(--lh-sm); color: var(--fg-muted); }
.pl-note > svg { flex: none; width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.pl-note b { font-weight: var(--strong); color: var(--fg); }
.pl-note > span { min-width: 0; overflow-wrap: anywhere; }
.pl-note__act { margin-left: auto; }
.pl-fail { display: grid; justify-items: start; gap: 8px; padding: 16px; font-size: var(--text-sm); line-height: var(--lh-sm); }
.pl-fail__title { margin: 0; color: var(--ripe-error-fg); }
.pl-fail__body { margin: 0 0 8px; max-width: 70ch; color: var(--fg-muted); overflow-wrap: anywhere; }
</style>
