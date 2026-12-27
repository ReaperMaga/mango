<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useAssets } from '../context.ts'
import type { Entry } from '../model.ts'
import { canEdit } from '../model.ts'
import DeletedDialog from '../dialogs/DeletedDialog.vue'
import NewCollectionDialog from '../dialogs/NewCollectionDialog.vue'
import ShareDialog from '../dialogs/ShareDialog.vue'
import StartScreen from '../dialogs/StartScreen.vue'
import type { OnTaken } from '../store/index.ts'
import { strings } from '../strings.ts'
import Icon from '../ui/Icon.vue'
import { keep } from '../ui/keep.ts'
import { inTextField, isMod } from '../ui/keys.ts'
import { anyLayerOpen } from '../ui/layers.ts'
import { createActions } from './actions.ts'
import AssetsHeader from './AssetsHeader.vue'
import { createDrags } from './drag.ts'
import FileGrid from './FileGrid.vue'
import FilePage from './FilePage.vue'
import FilesSkeleton from './FilesSkeleton.vue'
import type { Mode, TileSize } from './layout.ts'
import PathBar from './PathBar.vue'
import ProgressStrip from './ProgressStrip.vue'
import SelectionPanel from './SelectionPanel.vue'
import { useSession } from './session.ts'
import SidePane from './SidePane.vue'
import TakenDialog from './TakenDialog.vue'
import { useDouble } from './double.ts'
import { useWidth } from './width.ts'

/** The main tab: a collection's files, the one selected beside them, and the one that is open over all of it. */
const { route, go } = useAssets()
const session = useSession()
const { host, store, selection } = session
const { Button } = host.components
const { contents, state, shown, trail } = store

const root = ref<HTMLElement | null>(null)
const grid = ref<InstanceType<typeof FileGrid> | null>(null)
const path = ref<InstanceType<typeof PathBar> | null>(null)
const width = useWidth(root)
const focusFiles = () => void nextTick(() => (grid.value ?? root.value)?.focus())

/* ---------- where it is: the tab says so, the store follows, and tells when a folder went or has another id */

const key = computed(() => route.value.collection)
const collection = computed(() => (key.value ? store.collectionOf(key.value) : null))
watch([key, () => route.value.folder ?? null] as const, ([now, folder]) => {
  if (now === null) return
  if (store.openKey.value !== now) {
    store.kinds.value = []
    void store.open(now, folder)
  } else if (store.folder.value !== folder) store.folder.value = folder
}, { immediate: true })
watch(store.folder, (folder) => {
  if (store.openKey.value === key.value && folder !== (route.value.folder ?? null)) go({ folder })
})

const here = computed(() => store.places.value.find(p => key.value?.startsWith(`${p.id}:`)) ?? null)
/** Of what a place still has to say. */
const pending = computed(() => store.places.value.some(p => p.loading && !p.ready))
const what = computed(() => {
  if (key.value === null) {
    if (pending.value || !store.places.value.length) return 'loading'
    return store.places.value.some(p => p.ready) ? 'start' : 'unread'
  }
  if (collection.value?.missing) return 'missing'
  if (!collection.value) {
    if (!here.value) return 'gone'
    if (here.value.ready) return 'gone'
    return here.value.loading || (here.value.online && !here.value.error) ? 'loading' : 'away'
  }
  if (state.value === 'failed') return 'failed'
  return state.value === 'ready' ? 'files' : 'loading'
})
const editable = computed(() => what.value === 'files' && !!collection.value && canEdit(collection.value))
function again() {
  session.retry()
  void store.reload()
  if (key.value !== null && store.sourceOf(key.value)) void store.load(key.value).catch(() => {})
}

/* ---------- searching */

const text = ref(store.query.value)
const searching = ref(text.value !== '')
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(text, (now) => {
  clearTimeout(searchTimer)
  if (!now.trim()) store.query.value = ''
  else searchTimer = setTimeout(() => { store.query.value = now }, 80)
})
function search() {
  if ((what.value !== 'files' && what.value !== 'loading') || file.value) return
  searching.value = true
  void nextTick(() => path.value?.focus())
}
function closeSearch() {
  text.value = store.query.value = ''
  searching.value = false
  focusFiles()
}
watch(key, (_, was) => {
  // The first one is only found: what was typed meanwhile is for it.
  if (was === null) return
  text.value = ''
  searching.value = false
})

/* ---------- the files */

const mode = keep<Mode>(host, 'mode', 'grid', v => v === 'grid' || v === 'list')
const size = keep<TileSize>(host, 'tiles', 'm', v => v === 's' || v === 'm' || v === 'l')
const pane = keep(host, 'pane', true)
const finding = computed(() => store.query.value.trim() !== '' || store.kinds.value.length > 0)
const place = computed(() => `${store.openKey.value}/${store.folder.value ?? ''}${finding.value ? '?' : ''}`)
const order = computed(() => `${store.sort.value.by} ${store.sort.value.down} ${store.kinds.value} ${store.everywhere.value} ${store.query.value}`)
watch(order, () => { if (finding.value) session.places.delete(place.value) }, { flush: 'sync' })

/** Another folder begins with nothing selected; the keys go on where one was in it. */
let left: string | null = null
let selected = ''
watch([place, state], ([now, is]) => {
  if (is !== 'ready' || selected === now) return
  if (selected || !selection.ids.value.size) selection.set([], left ?? session.places.get(now)?.active ?? null)
  selected = now
  if (left !== null) void nextTick(() => grid.value?.reveal(selection.active.value))
  left = null
}, { immediate: true })
watch(shown, () => { if (state.value === 'ready') selection.prune() })
const stopIds = store.onIds((of, ids) => {
  if (of !== key.value) return
  selection.remap(ids)
  const open = route.value.file && ids.get(route.value.file)
  if (open) go({ file: open })
})
onBeforeUnmount(stopIds)

function enter(folder: string | null) {
  // Going up, the folder one comes from is where the keys are.
  const from = trail.value.find(e => e.parent === folder)
  left = from?.id ?? null
  text.value = store.query.value = ''
  searching.value = false
  go({ folder })
  focusFiles()
}
function up() {
  if (searching.value) return closeSearch()
  if (store.folder.value !== null) enter(trail.value.at(-1)?.parent ?? null)
}

/* ---------- one of them, open over all of it */

const file = computed(() => {
  const id = route.value.file
  const e = id && what.value === 'files' ? contents.value?.entry(id) : null
  return e?.kind === 'file' ? e : null
})
const among = computed(() => {
  if (!file.value) return []
  const list = selection.index.value.has(file.value.id) ? shown.value : contents.value!.children(file.value.parent, { sort: store.sort.value })
  return list.filter(e => e.kind === 'file')
})
function open(e: Entry) {
  if (e.kind === 'folder') return enter(e.id)
  if (selection.index.value.has(e.id)) selection.only(e.id)
  go({ file: e.id })
}
function closeFile() {
  go({ file: undefined })
  void nextTick(() => {
    grid.value?.reveal(selection.active.value)
    grid.value?.focus()
  })
}
const removed = (next: Entry | null) => (next ? open(next) : closeFile())

/* ---------- what is selected, beside them */

const picked = shallowRef<Entry[]>([])
watch([selection.entries, () => grid.value?.pressed ?? false] as const, ([entries, pressed]) => {
  // It comes and goes once the button is up: the files would move under the pointer.
  if (!pressed || entries.length > 0 === picked.value.length > 0) picked.value = entries
}, { immediate: true })
const cover = computed(() => width.value < 640)
const beside = computed(() => pane.value && !file.value && picked.value.length > 0)
function closePane() {
  if (cover.value) selection.clear()
  else pane.value = false
  focusFiles()
}
const { onDown } = useDouble(host, i => shown.value[i] ?? null, open)

/* ---------- doing things with them */

const taken = shallowRef<{ names: string[]; of: number; answer: (how: OnTaken | null) => void } | null>(null)
const actions = createActions({
  session,
  key: () => key.value,
  ask: (files, of) => new Promise((done) => {
    taken.value = { names: files.map(f => [f.file.folder, f.file.name].filter(Boolean).join('/')), of, answer: done }
  }),
})
function answer(how: OnTaken | null) {
  taken.value?.answer(how)
  taken.value = null
  focusFiles()
}
onBeforeUnmount(() => taken.value?.answer(null))

function remove(ids: string[]) {
  if (!ids.length || !editable.value) return
  const going = new Set(ids)
  const last = Math.max(...ids.map(id => selection.index.value.get(id) ?? 0))
  const near = shown.value.slice(last + 1).find(e => !going.has(e.id)) ?? shown.value.slice(0, last).reverse().find(e => !going.has(e.id))
  selection.set([], near?.id ?? null)
  void actions.remove(ids)
  focusFiles()
}
const rows = () => actions.rows(selection.entries.value, { open, rename: e => grid.value?.rename(e.id) })
  .map(r => (r.label === strings.delete ? { ...r, onSelect: () => remove([...selection.ids.value]) } : r))
async function menu(at: { x: number; y: number }) {
  await host.menu(at, selection.ids.value.size ? rows() : [
    ...(editable.value ? [
      { label: strings.addFiles, icon: 'plus', onSelect: () => void actions.pick('files', store.folder.value) },
      { label: strings.addFolderMenu, icon: 'folder-up', onSelect: () => void actions.pick('folder', store.folder.value) },
      { label: strings.newFolder, icon: 'folder-plus', onSelect: () => void newFolder() },
    ] : []),
    { label: strings.refresh, icon: 'refresh-cw', divider: editable.value, onSelect: again },
  ])
}
async function newFolder() {
  const made = await actions.newFolder(store.folder.value)
  await nextTick()
  if (made && selection.index.value.has(made.id)) {
    selection.only(made.id)
    grid.value?.reveal(made.id)
  }
  grid.value?.focus()
}
async function rename(e: Entry, name: string) {
  if (key.value && await store.rename(key.value, e.id, name)) void nextTick(() => grid.value?.reveal(selection.active.value))
}

const dialog = ref<'share' | 'deleted' | 'new' | null>(null)
function act(name: 'folder' | 'deleted' | 'save' | 'settings' | 'reveal' | 'refresh', at: HTMLElement) {
  if (name === 'folder') void newFolder()
  else if (name === 'save') actions.saveFrom(at, contents.value?.children(null) ?? [])
  else if (name === 'reveal') void actions.reveal(null)
  else if (name === 'refresh') again()
  else dialog.value = name === 'settings' ? 'share' : name
}
function show(made: string) {
  dialog.value = null
  go({ collection: made })
  focusFiles()
}
// The command palette asked for something.
watch([session.wish, what], ([wish, now]) => {
  if (!wish || now === 'loading') return
  session.wish.value = null
  if (wish === 'new') dialog.value = 'new'
  else if (editable.value) void actions.pick('files', store.folder.value)
}, { immediate: true })

/* ---------- files from outside */

const drags = createDrags(host)
const over = ref(false)
const held = ref('')
const droppingInto = computed(() => held.value || (over.value ? trail.value.at(-1)?.name ?? collection.value?.name ?? '' : ''))
let zone: { dispose(): void } | null = null
watch([root, editable], ([el, on]) => {
  zone?.dispose()
  zone = null
  over.value = false
  if (el && on) zone = host.onDrop(el, { over: (inside) => { over.value = inside }, drop: files => void actions.add(files, store.folder.value) })
}, { flush: 'post' })
onBeforeUnmount(() => zone?.dispose())

/* ---------- keys */

function onKey(e: KeyboardEvent) {
  if (e.defaultPrevented || anyLayerOpen()) return
  const target = e.target as Node | null
  // Or nothing has the focus and this is what is in view.
  if (!root.value?.contains(target) && target !== document.body) return
  if (isMod(host, e) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') search()
  else if (e.key === 'Escape' && searching.value && !file.value) closeSearch()
  else return
  e.preventDefault()
  e.stopPropagation()
}
/** Whoever types somewhere, or has a dialog open, keeps the focus. */
const free = () => !inTextField(document.activeElement) && !anyLayerOpen()
onMounted(() => {
  window.addEventListener('keydown', onKey)
  if (free()) focusFiles()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  clearTimeout(searchTimer)
})
watch([what, grid], ([now, there]) => {
  if (now === 'files' && there && !file.value && !searching.value && free()) there.focus()
}, { flush: 'post' })
</script>

<template>
  <div ref="root" class="ab-app" data-own-find tabindex="-1" @pointerdown.capture="onDown">
    <div class="ab-main">
      <!-- Hidden and not away: it keeps where it was scrolled to while a file lies over it. -->
      <div class="ab-under" :class="{ 'is-away': file }" :inert="!!file">
        <FilesSkeleton v-if="what === 'loading' && !collection" head />
        <StartScreen v-else-if="what === 'start'" @made="show" />
        <template v-else>
          <AssetsHeader
            v-if="what !== 'unread'"
            :collection="collection"
            :current-key="key"
            :contents="what === 'files' ? contents : null"
            :width="width"
            :searching="searching"
            :kinds="store.kinds.value"
            :sort="store.sort.value"
            :mode="mode"
            :size="size"
            :pane="pane"
            @pick="show"
            @create="dialog = 'new'"
            @search="searching ? closeSearch() : search()"
            @kinds="k => store.kinds.value = k"
            @sort="s => store.sort.value = s"
            @mode="m => { mode = m; focusFiles() }"
            @size="s => { size = s; focusFiles() }"
            @pane="on => { pane = on; focusFiles() }"
            @people="dialog = 'share'"
            @add="w => actions.pick(w, store.folder.value)"
            @do="act"
          />
          <div v-if="what === 'files' && here && !here.online" class="ab-note" role="status">
            <Icon name="cloud-off" /><span><b>{{ strings.offline }}</b> {{ strings.offlineBody }}</span>
            <component :is="Button" variant="ghost" size="sm" @click="again">{{ strings.retry }}</component>
          </div>
          <div v-else-if="what === 'files' && contents?.more" class="ab-note" role="status"><Icon name="info" /><span>{{ strings.tooMany(contents.size) }}</span></div>

          <template v-if="what === 'files' && contents && collection && key">
            <PathBar
              v-if="searching || trail.length"
              ref="path"
              v-model:query="text"
              v-model:everywhere="store.everywhere.value"
              :name="collection.name"
              :trail="trail"
              :drags="drags"
              :searching="searching"
              :found="store.query.value.trim() ? shown.length : null"
              @go="enter"
              @close="closeSearch"
              @to-files="focusFiles(); selection.active.value ?? (shown[0] && selection.only(shown[0].id))"
            />
            <div class="ab-body">
              <div class="ab-files-box">
                <FileGrid
                  ref="grid"
                  :collection-key="key"
                  :contents="contents"
                  :entries="shown"
                  :selection="selection"
                  :drags="drags"
                  :mode="mode"
                  :size="size"
                  :sort="store.sort.value"
                  :editable="editable"
                  :place="place"
                  :order="order"
                  :label="strings.contents(trail.at(-1)?.name ?? collection.name)"
                  :found="finding"
                  :by="collection.place === 'cloud'"
                  @open="open"
                  @own="actions.openTab"
                  @menu="menu"
                  @move="(ids, folder) => key && store.move(key, ids, folder)"
                  @remove="remove"
                  @rename="rename"
                  @files="(f, folder) => actions.add(f, folder)"
                  @held="n => held = n"
                  @up="up"
                  @sort="s => store.sort.value = s"
                />
                <div v-if="!shown.length" class="ab-state ab-none">
                  <template v-if="store.query.value.trim()">
                    <p class="ab-state__body">{{ strings.noMatches(store.query.value.trim()) }}</p>
                    <component :is="Button" v-if="!store.everywhere.value && trail.length" @click="store.everywhere.value = true">{{ strings.searchEverywhere }}</component>
                    <component :is="Button" v-else @click="store.kinds.value.length ? store.kinds.value = [] : closeSearch()">{{ store.kinds.value.length ? strings.clearFilter : strings.clearSearch }}</component>
                  </template>
                  <template v-else-if="store.kinds.value.length">
                    <p class="ab-state__body">{{ strings.noMatchesKind }}</p>
                    <component :is="Button" @click="store.kinds.value = []">{{ strings.clearFilter }}</component>
                  </template>
                  <template v-else>
                    <p class="ab-state__body">{{ editable ? (trail.length ? strings.emptyFolder : strings.empty) : trail.length ? strings.emptyFolderView : strings.emptyView }}</p>
                    <component :is="Button" v-if="editable" @click="actions.pick('files', store.folder.value)">{{ strings.addFiles }}</component>
                  </template>
                </div>
              </div>
              <SidePane v-if="beside" :available="width" :cover="cover">
                <SelectionPanel :collection-key="key" :contents="contents" :entries="picked" :actions="actions" :rows="rows" @open="open" @close="closePane" @remove="remove([...selection.ids.value])" />
              </SidePane>
            </div>
          </template>
          <FilesSkeleton v-else-if="what === 'loading'" />
          <div v-else class="ab-state" role="alert">
            <template v-if="what === 'gone'">
              <h2 class="ab-state__title">{{ strings.gone }}</h2>
              <p class="ab-state__body">{{ strings.goneBody }}</p>
              <component :is="Button" @click="go({ collection: null })">{{ strings.otherCollection }}</component>
            </template>
            <template v-else>
              <h2 class="ab-state__title">{{ what === 'missing' ? strings.missing : what === 'unread' ? strings.listFailed : strings.failed }}</h2>
              <p class="ab-state__body selectable">{{ what === 'missing' ? strings.missingBody(collection?.dir ?? '') : what === 'failed' ? store.error.value : (here ?? store.places.value[0])?.error ?? (here ?? store.places.value[0])?.message }}</p>
              <component :is="Button" @click="again">{{ strings.retry }}</component>
            </template>
          </div>
        </template>
      </div>
      <FilePage
        v-if="file && key"
        class="ab-over"
        :collection-key="key"
        :entry="file"
        :among="among"
        :own="false"
        :width="width"
        :actions="actions"
        @go="open"
        @back="closeFile"
        @removed="removed"
      />
      <div v-if="droppingInto" class="ab-drop" :class="{ 'is-whole': !held }" aria-hidden="true"><span class="pop ab-drop__say">{{ strings.dropInto(droppingInto) }}</span></div>
    </div>
    <ProgressStrip />

    <Teleport to="body">
      <div v-if="drags.now.value" class="pop ab-pulled tabular" :style="{ transform: `translate(${drags.now.value.x + 12}px, ${drags.now.value.y + 12}px)` }">{{ drags.now.value.count === 1 ? selection.entries.value[0]?.name : strings.dragging(drags.now.value.count) }}</div>
    </Teleport>
    <TakenDialog :names="taken?.names ?? null" :of="taken?.of ?? 0" @answer="answer" />
    <NewCollectionDialog :open="dialog === 'new'" @close="dialog = null" @made="show" />
    <template v-if="key && collection">
      <ShareDialog :open="dialog === 'share'" :collection-key="key" @close="dialog = null" />
      <DeletedDialog :open="dialog === 'deleted'" :collection-key="key" @close="dialog = null" />
    </template>
  </div>
</template>

<style scoped>
.ab-app { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; overflow: hidden; background: var(--bg-canvas); }
.ab-app:focus-visible { outline: none; }
.ab-main { position: relative; flex: 1; display: flex; min-width: 0; min-height: 0; }
.ab-under { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.ab-under.is-away { visibility: hidden; }
.ab-over { position: absolute; inset: 0; z-index: 4; }
.ab-body { position: relative; flex: 1; display: flex; min-width: 0; min-height: 0; }
.ab-files-box { position: relative; flex: 1; display: flex; min-width: 0; min-height: 0; container: files / inline-size; }
.ab-none { position: absolute; inset: 0; pointer-events: none; }
.ab-none > .btn { pointer-events: auto; }
.ab-note { flex: none; display: flex; align-items: center; gap: 8px; min-height: var(--h-bar); padding: 5px 8px 5px 16px; border-bottom: 1px solid var(--line-soft); color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); }
.ab-note > svg { color: var(--fg-subtle); }
.ab-note > span { flex: 1; min-width: 0; }
.ab-note b { font-weight: var(--strong); color: var(--fg); }
/* Files from outside are over it: a ring, and where they would go. */
.ab-drop { position: absolute; inset: 0; z-index: 5; display: flex; align-items: flex-end; justify-content: center; padding: 16px; pointer-events: none; }
.ab-drop.is-whole { box-shadow: inset 0 0 0 2px var(--accent-line); }
.ab-drop__say, .ab-pulled { padding: 4px 12px; }
.ab-pulled { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; position: fixed; left: 0; top: 0; z-index: 90; animation: none; pointer-events: none; }
</style>
