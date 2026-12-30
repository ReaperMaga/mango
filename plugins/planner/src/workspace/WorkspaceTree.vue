<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { usePlanner } from '../context.ts'
import type { Collection } from '../model.ts'
import type { Position } from '../order.ts'
import { canContain, kindOfNode, nodeName } from '../workspace.ts'
import CollectionIcon from '../shell/CollectionIcon.vue'
import { keyLabel } from '../shell/keys.ts'
import { shell } from '../shell/strings.ts'
import { strings as main } from '../strings.ts'
import Icon from '../ui/Icon.vue'
import type { WorkspaceActions } from './actions.ts'
import ConnectionRow from './ConnectionRow.vue'
import { strings } from './strings.ts'

const props = defineProps<{ actions: WorkspaceActions; active: string | null; recording: boolean; saving: boolean }>()
const emit = defineEmits<{ hide: []; home: []; settings: [at: HTMLElement] }>()
const planner = usePlanner()
const { store, mango } = planner
const { Button, IconButton, Search } = mango.ui.components
const { tree, favorite, newRows, create, options, trash } = props.actions
const saved = mango.storage.get<unknown>('collapsedFolders')
const collapsed = ref(new Set<string>(Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : []))
const inside = computed(() => {
  const node = props.active ? tree.value.byId.get(props.active) : undefined
  return node?.workspace?.kind === 'folder' && !store.statusOf(node.id).readonly ? node.id : undefined
})
/** Where "New page" puts it, once there is more than one place. */
const newTitle = computed(() => {
  const { places, newPlace, placeOf } = store
  const id = inside.value ? placeOf(inside.value) : newPlace.value
  return places.value.length > 1 ? shell.newOn(places.value.find(p => p.id === id)?.label ?? '') : undefined
})
const rows = computed(() => tree.value.rows(collapsed.value))
const favorites = computed(() => store.workspace.value.filter(c => favorite.value.has(c.id)))
const root = ref<HTMLElement>()
const input = ref<{ focus(): void }>()
const query = ref('')
const searching = ref(false)
const searchButton = ref<HTMLButtonElement>()
const searchKey = computed(() => {
  const node = props.active && tree.value.byId.get(props.active)
  return node && kindOfNode(node) === 'database' ? keyLabel(mango, 'Shift', 'F') : keyLabel(mango, 'F')
})

function search() {
  searching.value = true
  void nextTick(() => input.value?.focus())
}
function clear() { query.value = ''; searching.value = false }
defineExpose({ search })

const results = computed(() => {
  const q = query.value.toLowerCase().trim()
  if (!q) return []
  const hits: { node: Collection; itemId?: string; title: string; detail: string }[] = []
  for (const node of store.workspace.value) {
    const title = nodeName(node)
    const page = node.workspace?.kind === 'page'
    const items = node.workspace?.kind === 'folder' ? [] : store.items(node.id).items
    if (title.toLowerCase().includes(q) || (page && items[0]?.body.toLowerCase().includes(q))) {
      hits.push({ node, title, detail: tree.value.path(node.id).slice(0, -1).map(nodeName).join(' / ') || strings.kinds[kindOfNode(node)] })
    }
    if (!page) for (const item of items) {
      if (item.title.toLowerCase().includes(q) || item.body.toLowerCase().includes(q)) hits.push({ node, title: item.title || main.untitled, itemId: item.id, detail: title })
      if (hits.length >= 100) break
    }
    if (hits.length >= 100) break
  }
  return hits
})
function open(node: Collection, itemId?: string) {
  clear()
  planner.go({ collectionId: node.id, itemId })
}
function toggle(id: string) {
  if (collapsed.value.has(id)) collapsed.value.delete(id)
  else collapsed.value.add(id)
  mango.storage.set('collapsedFolders', [...collapsed.value])
}
watch(() => props.active, id => {
  if (!id) return
  for (const ancestor of tree.value.path(id).slice(0, -1)) collapsed.value.delete(ancestor.id)
  void nextTick(() => root.value?.querySelector('.ws-tree [aria-current="page"]')?.scrollIntoView({ block: 'nearest' }))
}, { immediate: true })

type Drop = { id: string; edge: 'inside' | 'before' | 'after' }
const drop = ref<Drop>()
const dragging = ref('')
let stop: (() => void) | null = null
onBeforeUnmount(() => stop?.())
function drag(e: PointerEvent, node: Collection) {
  if (e.button !== 0 || store.statusOf(node.id).readonly) return
  stop?.()
  const overlay = mango.ui.holdOverlay()
  function move(ev: PointerEvent) {
    if (!dragging.value && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return
    dragging.value = node.id
    ev.preventDefault()
    drop.value = undefined
    const to = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-node]')
    if (!to || !root.value?.contains(to)) return
    const id = to.dataset.node!
    if (!id) { drop.value = { id, edge: 'inside' }; return }
    const target = tree.value.byId.get(id)
    if (!target || tree.value.path(id).some(c => c.id === node.id)) return
    const box = to.getBoundingClientRect()
    const offset = (ev.clientY - box.top) / box.height
    const inside = canContain(target) && offset > 0.22 && offset < 0.78
    drop.value = { id, edge: inside ? 'inside' : offset < .5 ? 'before' : 'after' }
    const bounds = root.value.getBoundingClientRect()
    if (ev.clientY < bounds.top + 16) root.value.scrollTop -= 12
    if (ev.clientY > bounds.bottom - 16) root.value.scrollTop += 12
  }
  function finish() {
    const hit = drop.value
    if (dragging.value) {
      const suppress = (ev: MouseEvent) => { ev.preventDefault(); ev.stopPropagation() }
      window.addEventListener('click', suppress, true)
      setTimeout(() => window.removeEventListener('click', suppress, true))
      if (hit) {
        const parent = hit.edge === 'inside' ? hit.id || undefined : tree.value.parent.get(hit.id)
        const position: Position = hit.edge === 'inside' ? 'end' : hit.edge === 'before' ? { before: hit.id } : { after: hit.id }
        if (!store.moveNode(node.id, parent, position)) mango.ui.toast({ title: strings.badDestination })
        else if (parent) collapsed.value.delete(parent)
      }
    }
    cancel()
  }
  function key(ev: KeyboardEvent) { if (ev.key === 'Escape') cancel() }
  function cancel() {
    dragging.value = ''
    drop.value = undefined
    overlay.dispose()
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', finish)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('blur', cancel)
    window.removeEventListener('keydown', key, true)
    stop = null
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', finish)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('blur', cancel)
  window.addEventListener('keydown', key, true)
  stop = cancel
}
function context(node: Collection, e: MouseEvent) {
  options(node, e.type === 'contextmenu' ? { x: e.clientX, y: e.clientY } : e.currentTarget as HTMLElement)
}
</script>

<template>
  <nav class="ws-nav" :aria-label="strings.navigation">
    <div class="m-bar ws-nav__head">
      <Icon name="square-kanban" /><b class="m-grow">{{ main.planner }}</b>
      <component :is="IconButton" :label="strings.hideTree" @click="emit('hide')"><Icon name="panel-left-close" /></component>
    </div>
    <div class="ws-new">
      <component :is="Button" :variant="active === null ? 'primary' : 'secondary'" :title="newTitle" @click="create('page', inside)"><Icon name="plus" />{{ strings.newPage }}</component>
      <component :is="Button" :variant="active === null ? 'primary' : 'secondary'" :aria-label="strings.moreNew" :title="strings.moreNew" aria-haspopup="menu" @click="(e: MouseEvent) => mango.ui.contextMenu(e.currentTarget as HTMLElement, newRows(inside))"><Icon name="chevron-down" /></component>
    </div>
    <div class="ws-actions">
      <button class="m-row" :aria-current="active === null ? 'page' : undefined" @click="clear(); emit('home')"><Icon name="house" /><span class="m-cut">{{ strings.home }}</span></button>
      <button ref="searchButton" class="m-row" :aria-label="strings.searchPlanner" :aria-expanded="searching" @click="searching ? clear() : search()">
        <Icon name="search" /><span class="m-cut">{{ strings.search }}</span><span class="m-row__e">{{ searchKey }}</span>
      </button>
    </div>
    <div v-if="planner.aiEnabled?.value" class="ws-actions">
      <button class="m-row" @click="planner.ask?.({ kind: 'new', folderId: inside })"><Icon name="sparkles" /><span class="m-cut">{{ strings.createWithAi }}</span></button>
      <button class="m-row" @click="planner.ask?.({ kind: 'capture', folderId: inside })"><Icon name="audio-lines" /><span class="m-cut">{{ recording ? strings.viewRecording : strings.transcribe }}</span></button>
    </div>
    <div v-if="searching" class="ws-search">
      <component :is="Search" ref="input" v-model="query" :label="strings.searchHint" @keydown.esc.stop="if (!query) { clear(); searchButton?.focus() }" @keydown.enter="results[0] && open(results[0].node, results[0].itemId)" />
    </div>
    <div ref="root" class="ws-scroll">
      <template v-if="query.trim()">
        <button v-for="r in results" :key="r.itemId ?? r.node.id" class="m-row is-two" @click="open(r.node, r.itemId)">
          <Icon :name="r.itemId ? 'file-text' : r.node.icon" /><span class="m-row__m"><span class="m-row__t"><span class="m-cut">{{ r.title }}</span></span><span class="m-row__s">{{ r.detail }}</span></span>
        </button>
        <p v-if="!results.length" class="m-head">{{ strings.noMatches }}</p>
        <p v-if="results.length >= 100" class="m-head">{{ strings.firstMatches(100) }}</p>
      </template>
      <template v-else>
        <template v-if="favorites.length">
          <div class="m-head"><b>{{ strings.favorites }}</b></div>
          <button v-for="node in favorites" :key="node.id" class="m-row" :title="nodeName(node)" @click="open(node)" @contextmenu.prevent="context(node, $event)">
            <CollectionIcon :collection="node" /><span class="m-cut">{{ nodeName(node) }}</span>
          </button>
        </template>
        <div class="m-head" data-node="" :class="{ 'is-inside': drop?.id === '' }">
          <b class="m-grow m-cut">{{ strings.workspace }}</b>
          <component :is="IconButton" :label="strings.newFolder" @click="create('folder')"><Icon name="folder-plus" /></component>
        </div>
        <p v-if="!rows.length" class="m-head">{{ strings.emptyTree }}</p>
        <div class="ws-tree">
          <div
            v-for="{ node, depth, branches, last } in rows" :key="node.id" class="ws-line"
            :style="{ '--d': Math.min(5, depth) }" :data-node="node.id"
            :class="[drop?.id === node.id && 'is-' + drop.edge, { 'is-dragging': dragging === node.id }]"
            @contextmenu.prevent="context(node, $event)"
          >
            <button type="button" class="m-row is-kid" :aria-current="node.id === active ? 'page' : undefined"
              :title="nodeName(node)" @pointerdown="drag($event, node)" @click="open(node)"
              @keydown.left.prevent="tree.children.has(node.id) && !collapsed.has(node.id) && toggle(node.id)"
              @keydown.right.prevent="collapsed.has(node.id) && toggle(node.id)">
              <span v-for="n in branches.filter(v => v < 5)" :key="n" class="m-tw" :style="{ '--l': n }" />
              <span v-if="depth" class="m-tw is-here" :class="{ 'is-end': last }" :style="{ '--l': Math.min(5, depth) }" />
              <CollectionIcon :collection="node" />
              <span class="m-cut" :class="{ 'm-name': node.workspace?.kind === 'folder' }">{{ nodeName(node) }}</span>
              <span class="m-row__e"><Icon v-if="store.placeOf(node.id) !== 'local'" name="cloud" /></span>
            </button>
            <component :is="IconButton" class="ws-more" :label="strings.optionsFor(nodeName(node))" aria-haspopup="menu" @click="(e: MouseEvent) => context(node,e)"><Icon name="ellipsis" /></component>
            <component :is="IconButton" v-if="tree.children.has(node.id)" class="ws-toggle" :label="collapsed.has(node.id) ? strings.expand(nodeName(node)) : strings.collapse(nodeName(node))" :aria-expanded="!collapsed.has(node.id)" @click="toggle(node.id)">
              <Icon :name="collapsed.has(node.id) ? 'chevron-right' : 'chevron-down'" />
            </component>
          </div>
        </div>
      </template>
    </div>
    <div class="ws-foot">
      <ConnectionRow :saving="saving" />
      <button class="m-row" :aria-label="strings.trash" @click="trash = true"><Icon name="trash-2" /><span class="m-cut">{{ strings.trash }}</span><span v-if="store.trash.value.length" class="m-row__e">{{ store.trash.value.length }}</span></button>
      <button class="m-row" @click="emit('settings', $event.currentTarget as HTMLElement)"><Icon name="settings-2" /><span class="m-cut">{{ strings.settings }}</span></button>
    </div>
  </nav>
</template>

<style scoped>
.ws-nav { display: flex; flex-direction: column; min-height: 0; width: clamp(216px, 19cqw, 272px); flex: none; overflow: auto; border-right: 1px solid var(--line-soft); background: var(--bg-app); }
.ws-nav__head { gap: 8px; padding: 0 10px 0 16px; border-bottom: 0; font-size: var(--text-lg); }
.ws-nav__head > svg { width: 18px; height: 18px; }
.ws-new { display: flex; padding: 8px 16px 16px; }
.ws-new :deep(.btn:first-child) { flex: 1; border-radius: var(--radius-sm) 0 0 var(--radius-sm); }
.ws-new :deep(.btn:last-child) { width: var(--h-ctl); padding: 0; border-left: none; border-radius: 0 var(--radius-sm) var(--radius-sm) 0; }
.ws-new :deep(.btn--primary:last-child) { border-left: 1px solid color-mix(in oklab, var(--accent-fg) 20%, transparent); }
.ws-actions, .ws-search { padding: 0 8px; }
.ws-actions [aria-current] > svg { color: var(--accent-ink); }
.ws-search { margin-top: 8px; }
.ws-nav .m-row:not(.is-two) { min-height: var(--h-ctl); }
.ws-scroll { flex: 1; min-height: 120px; overflow: hidden auto; padding: 0 8px 16px; }
.ws-scroll p.m-head { margin: 0; height: auto; }
.ws-scroll div.m-head { margin: 20px 0 4px; }
.ws-foot { border-top: 1px solid var(--line-soft); padding: 8px 0; margin: 0 8px; }
.ws-line { position: relative; }
.ws-line .m-row { padding-left: calc(32px + var(--d) * 16px); }
.ws-line .m-tw { --y: calc(var(--h-ctl) / 2); left: calc(var(--l) * 16px); }
.ws-toggle, .ws-more { position: absolute; top: 50%; transform: translateY(-50%); }
.ws-toggle { left: calc(2px + var(--d) * 16px); }
.ws-toggle svg { width: 14px; height: 14px; }
.ws-more { right: 2px; visibility: hidden; }
.ws-line:is(:hover, :focus-within) .ws-more { visibility: visible; }
.ws-line:is(:hover, :focus-within) .m-row { padding-right: 32px; }
.ws-line:is(:hover, :focus-within) .m-row__e { display: none; }
.is-dragging { opacity: 0.5; }
.is-inside { background: var(--accent-soft); border-radius: var(--radius-sm); }
.ws-line:is(.is-before, .is-after)::after { content: ''; position: absolute; left: 8px; right: 8px; top: 0; height: 2px; background: var(--accent); pointer-events: none; }
.ws-line.is-after::after { top: auto; bottom: 0; }
@container planner (max-width: 930px) {
  .ws-nav { width: 192px; }
  /* Longer words. */
  .ws-nav:not(:lang(en)) { width: 208px; }
  .ws-new:not(:lang(en)) :deep(.btn:first-child) { min-width: 0; padding-inline: 8px; }
}
@media (max-height: 700px) {
  .ws-new { padding-block: 4px 8px; }
  .ws-nav .m-row:not(.is-two) { min-height: var(--h-row); }
  .ws-line .m-tw { --y: calc(var(--h-row) / 2); }
  .ws-scroll div.m-head { margin: 8px 0 0; }
  .ws-foot { padding-block: 4px; }
}
</style>
