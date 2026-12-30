<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { usePlanner } from '../context.ts'
import type { Collection } from '../model.ts'
import { kindOfNode, nodeName, canContain } from '../workspace.ts'
import { anyLayerOpen } from '../ui/layers.ts'
import { isMod, inTextField } from '../shell/keys.ts'
import Icon from '../ui/Icon.vue'
import Popover from '../ui/Popover.vue'
import IconPicker from '../shell/IconPicker.vue'
import PlannerSkeleton from '../shell/PlannerSkeleton.vue'
import CollectionIcon from '../shell/CollectionIcon.vue'
import AlsoHere from '../shell/AlsoHere.vue'
import ConnectionNote from '../shell/ConnectionNote.vue'
import StartScreen from '../shell/StartScreen.vue'
import { shell } from '../shell/strings.ts'
import { strings as main } from '../strings.ts'
import DocumentPage from './DocumentPage.vue'
import WorkspaceTree from './WorkspaceTree.vue'
import { useWorkspaceActions } from './actions.ts'
import { strings } from './strings.ts'

const props = defineProps<{ node: Collection | null; recording: boolean; saving: boolean; selected: () => readonly string[] }>()
const emit = defineEmits<{ toggleAi: [] }>()
const planner = usePlanner()
const { mango, store } = planner
const { Button, IconButton, Dialog, Switch } = mango.ui.components
const actions = useWorkspaceActions(planner)
const { tree, icon, changeIcon, favorite, star, moving, trash, options } = actions
const host = ref<HTMLElement>()
const treeView = ref<InstanceType<typeof WorkspaceTree>>()
const doc = ref<InstanceType<typeof DocumentPage>>()
const settings = ref(false)
const small = ref(false)
const expanded = ref(mango.storage.get('showWorkspace') !== false)
const overlay = ref(false)
const showTree = computed(() => small.value ? overlay.value : expanded.value)
const kind = computed(() => props.node ? kindOfNode(props.node) : null)
const parents = computed(() => props.node ? tree.value.path(props.node.id).slice(0, -1) : [])
const children = computed(() => tree.value.children.get(props.node?.id ?? '') ?? [])
const page = computed(() => kind.value === 'page' && props.node ? store.items(props.node.id) : null)
const status = computed(() => props.node ? store.statusOf(props.node.id) : null)
const moveOptions = computed(() => {
  const node = moving.value && tree.value.byId.get(moving.value)
  if (!node) return []
  return store.workspace.value.filter(c => canContain(c) && store.placeOf(c.id) === store.placeOf(node.id) &&
    c.scope.kind === node.scope.kind && !tree.value.path(c.id).some(p => p.id === node.id))
})
function changeTree(on: boolean) {
  if (small.value) overlay.value = on
  else { expanded.value = on; mango.storage.set('showWorkspace', on) }
}
function move(id?: string) {
  if (moving.value) store.moveNode(moving.value, id)
  moving.value = undefined
}
function home() {
  overlay.value = false
  store.rememberCollection(null)
  planner.go({ collectionId: null })
}
function open(node: Collection) { planner.go({ collectionId: node.id }) }
function ask() {
  const node = props.node
  if (!node) return planner.ask?.({ kind: 'new' })
  const itemId = planner.route.value.itemId
  planner.ask?.({ kind: kindOfNode(node), collectionId: node.id,
    ...(kind.value === 'database' ? { itemId, rowIds: itemId ? undefined : props.selected() } : {}) })
}
function pageMenu(e: MouseEvent) {
  if (props.node) options(props.node, e.currentTarget as HTMLElement, doc.value?.moreRows())
}
function search() {
  changeTree(true)
  void nextTick(() => treeView.value?.search())
}
function onKey(e: KeyboardEvent) {
  if (e.defaultPrevented || anyLayerOpen()) return
  if (e.key === 'Escape' && overlay.value) { overlay.value = false; e.preventDefault(); return }
  if (!isMod(mango, e) || e.altKey || !(e.target instanceof Node && host.value?.contains(e.target))) return
  const key = e.key.toLowerCase()
  if (key === 'f' && (kind.value !== 'database' || e.shiftKey)) search()
  else if (kind.value !== 'database' && ['z', 'y'].includes(key) && !inTextField(e.target)) {
    if (e.shiftKey || key === 'y') store.redo()
    else store.undo()
  } else return
  e.preventDefault()
}
let resize: ResizeObserver
onMounted(() => {
  resize = new ResizeObserver(() => { small.value = (host.value?.clientWidth ?? 900) < 630 })
  resize.observe(host.value!)
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  resize?.disconnect()
  window.removeEventListener('keydown', onKey)
})
watch(() => props.node?.id, () => { overlay.value = false })
</script>

<template>
  <div ref="host" class="ws-shell" :class="{ 'is-overlay': small }">
    <button v-if="overlay && small" class="ws-backdrop" :aria-label="strings.closeNavigation" @click="changeTree(false)" />
    <WorkspaceTree v-if="showTree" ref="treeView" :actions="actions" :active="node?.id ?? null" :recording="recording" :saving="saving"
      @home="home" @hide="changeTree(false)" @settings="settings = true" />
    <div class="ws-content">
      <header class="m-bar ws-path">
        <component :is="IconButton" v-if="!showTree" :label="strings.showTree" @click="changeTree(true)"><Icon name="panel-left-open" /></component>
        <template v-if="node">
          <button v-if="parents.length" class="ws-parent" :title="parents.map(nodeName).join(' / ')" @click="open(parents.at(-1)!)">
            <span class="m-cut">{{ parents.at(-1)!.name || main.untitled }}</span><Icon name="chevron-right" />
          </button>
          <CollectionIcon :collection="node" /><span class="m-cut">{{ nodeName(node) }}</span>
        </template>
        <span v-else>{{ strings.home }}</span>
        <div class="m-bar__e">
          <AlsoHere v-if="node" class="ws-here" :collection-id="node.id" />
          <component :is="Button" v-if="planner.aiEnabled?.value" :variant="node ? 'secondary' : 'ghost'" size="sm" class="ws-ask" @click="ask">
            <Icon :name="recording ? 'audio-lines' : 'sparkles'" />{{ recording ? strings.viewRecording : strings.askAi }}
          </component>
          <component :is="IconButton" v-if="node" :class="{ 'is-starred': favorite.has(node.id) }"
            :label="favorite.has(node.id) ? strings.unstar : strings.star" @click="star(node.id)"><Icon name="star" /></component>
          <component :is="IconButton" v-if="node" :label="strings.options" aria-haspopup="menu" @click="pageMenu"><Icon name="ellipsis" /></component>
        </div>
      </header>
      <ConnectionNote :key="node?.id ?? ''" :collection-id="node?.id" />
      <StartScreen v-if="!node" :actions="actions" @open="open" />
      <slot v-else-if="kind === 'database'" />
      <template v-else>
        <div v-if="kind === 'folder'" class="ws-folder">
          <div class="m-col m-page">
            <header class="m-page__h"><h2 class="m-h1">{{ nodeName(node) }}</h2>
              <component :is="Button" v-if="!status?.readonly" variant="primary" size="sm" @click="(e: MouseEvent) => mango.ui.contextMenu(e.currentTarget as HTMLElement, actions.newRows(node!.id))">
                <Icon name="plus" />{{ strings.new }}<Icon name="chevron-down" />
              </component>
            </header>
            <p v-if="!children.length" class="m-second">{{ strings.emptyFolder }}</p>
            <button v-for="child in children" :key="child.id" class="m-row" @click="open(child)" @contextmenu.prevent="options(child, { x: $event.clientX, y: $event.clientY })">
              <CollectionIcon :collection="child" /><span class="m-cut">{{ nodeName(child) }}</span><span class="m-row__e">{{ strings.kinds[kindOfNode(child)] }}</span>
            </button>
          </div>
        </div>
        <DocumentPage v-else-if="page?.items[0]" :key="node.id" ref="doc" :node="node" :item="page.items[0]" :actions="actions" />
        <div v-else-if="page?.status === 'error' || page?.status === 'ready'" class="ws-status">
          {{ page.error || strings.noBody }}
          <component :is="Button" v-if="page.error" @click="store.loadItems(node.id)">{{ main.retry }}</component>
          <component :is="Button" v-else-if="!status?.readonly" @click="store.createItem(node.id)">{{ strings.addBody }}</component>
        </div>
        <PlannerSkeleton v-else />
      </template>
    </div>

    <Popover v-if="icon" :anchor="icon.at" :width="274" :label="strings.changeIcon" @close="icon = undefined">
      <IconPicker :icon="store.collection(icon.id)?.icon || 'file-text'" @icon="changeIcon" />
    </Popover>
    <component :is="Dialog" :open="!!moving" :title="strings.moveTitle" @close="moving = undefined">
      <button class="m-row" @click="move()"><Icon name="home" />{{ strings.workspace }}</button>
      <button v-for="dest in moveOptions" :key="dest.id" class="m-row" @click="move(dest.id)">
        <CollectionIcon :collection="dest" /><span class="m-cut">{{ tree.path(dest.id).map(nodeName).join(' / ') }}</span>
        <Icon v-if="moving && tree.parent.get(moving) === dest.id" name="check" />
      </button>
    </component>
    <component :is="Dialog" :open="trash" :title="strings.trash" @close="trash = false">
      <p v-if="!store.trash.value.length" class="m-second">{{ strings.trashEmpty }}</p>
      <div v-for="entry in store.trash.value" :key="entry.id" class="m-row">
        <CollectionIcon :collection="entry" /><span class="m-cut">{{ nodeName(entry) }}</span>
        <span v-if="!store.statusOf(entry.id).readonly" class="m-row__e">
          <component :is="Button" size="sm" variant="ghost" @click="store.trashNode(entry.id, false); trash = false; open(entry)">{{ strings.restore }}</component>
          <component :is="IconButton" :label="strings.deleteForever" @click="trash = false; actions.remove(entry)"><Icon name="trash-2" /></component>
        </span>
      </div>
    </component>
    <component :is="Dialog" :open="settings" :title="strings.settings" @close="settings = false">
      <div class="ws-setting">
        <div class="m-grow">{{ strings.ai }}<p class="m-small m-second">{{ recording ? strings.aiRecording : strings.aiHint }}</p></div>
        <component :is="Switch" :label="strings.ai" :disabled="recording || !mango.ai" :model-value="planner.aiEnabled?.value" @update:model-value="emit('toggleAi')" />
      </div>
      <div class="ws-setting">
        <span class="m-grow">{{ shell.connection.title }}</span>
        <component :is="Button" @click="settings = false; mango.ui.openSettings('server')">{{ strings.manageConnection }}</component>
      </div>
    </component>
  </div>
</template>

<style scoped>
.ws-shell { flex: 1; position: relative; display: flex; min-width: 0; min-height: 0; }
.ws-content { display: flex; flex-direction: column; min-width: 0; min-height: 0; flex: 1; container: content / inline-size; }
.ws-path { gap: 8px; padding-left: 16px; }
.ws-path > .m-cut { flex: 0 1 auto; }
.ws-here { margin-right: 8px; }
.ws-ask { margin-right: 4px; }
.ws-ask :deep(svg), .is-starred :deep(svg) { color: var(--accent-ink); }
.is-starred :deep(svg) { fill: currentColor; }
.ws-parent { display: flex; align-items: center; gap: 6px; min-width: 0; max-width: 32%; color: var(--fg-muted); }
.ws-parent:hover { color: var(--fg); }
.ws-parent svg { width: 14px; height: 14px; }
.ws-status { padding: 8px 16px; font-size: var(--text-sm); color: var(--fg-muted); }
.ws-folder { flex: 1; overflow: auto; }
.ws-folder .m-page__h { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ws-folder p { margin: 16px 24px; }
.ws-folder .m-row { margin-inline: 16px; width: calc(100% - 32px); height: var(--h-bar); }
.ws-setting { display: flex; align-items: center; gap: 16px; padding-block: 12px; }
.ws-setting p { margin: 4px 0 0; }
.ws-backdrop { position: absolute; inset: 0; z-index: 8; background: var(--scrim); }
.is-overlay > :deep(.ws-nav) { position: absolute; inset: 0 auto 0 0; width: min(260px, 90%); z-index: 9; box-shadow: var(--shadow-pop); }
@container content (max-width: 480px) { .ws-parent { display: none; } .ws-path { padding-left: 8px; gap: 4px; } }
</style>
