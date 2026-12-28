<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useAssets } from '../context.ts'
import type { Entry, PlaceId } from '../model.ts'
import { canEdit } from '../model.ts'
import DeletedDialog from '../dialogs/DeletedDialog.vue'
import NewCollectionDialog from '../dialogs/NewCollectionDialog.vue'
import ShareDialog from '../dialogs/ShareDialog.vue'
import StartScreen from '../dialogs/StartScreen.vue'
import type { AskTaken, OnTaken } from '../store/index.ts'
import { strings } from '../strings.ts'
import Icon from '../ui/Icon.vue'
import { keep } from '../ui/keep.ts'
import { inTextField, isMod } from '../ui/keys.ts'
import { anyLayerOpen } from '../ui/layers.ts'
import PackageImport from '../unity/PackageImport.vue'
import { createActions } from './actions.ts'
import AssetsHeader from './AssetsHeader.vue'
import { createDrags } from './drag.ts'
import FileGrid from './FileGrid.vue'
import FilePage from './FilePage.vue'
import FilesSkeleton from './FilesSkeleton.vue'
import FindField from './FindField.vue'
import type { Mode, TileSize } from './layout.ts'
import MoveDialog from './MoveDialog.vue'
import { pastedFiles } from './paste.ts'
import PathBar from './PathBar.vue'
import ProgressStrip from './ProgressStrip.vue'
import SelectBar from './SelectBar.vue'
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
const find = ref<InstanceType<typeof FindField> | null>(null)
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
  if (store.openKey.value === key.value && folder !== (route.value.folder ?? null)) go({ folder }, true)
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
const searching = computed(() => text.value.trim() !== '')
/** The field is there as soon as the collection is: what is typed while it is read is for it. */
const searchable = computed(() => !!collection.value && (what.value === 'files' || what.value === 'loading'))
/** Beside the collection's name, or in a row below it. */
const findBeside = computed(() => width.value >= 680)
const findPlace = computed(() => (store.everywhere.value ? null : trail.value.at(-1)?.name) ?? collection.value?.name ?? '')
const found = computed(() => (what.value === 'files' && store.query.value.trim() ? shown.value.length : null))
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(text, (now) => {
  clearTimeout(searchTimer)
  if (!now.trim()) store.query.value = ''
  else searchTimer = setTimeout(() => { store.query.value = now }, 80)
})
function clearSearch() {
  text.value = store.query.value = ''
  focusFiles()
}
function toFiles() {
  focusFiles()
  if (!selection.active.value && shown.value[0]) selection.only(shown.value[0].id)
}
watch(key, (_, was) => {
  // The first one is only found: what was typed meanwhile is for it.
  if (was !== null) text.value = ''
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
  if (open) go({ file: open }, true)
})
onBeforeUnmount(stopIds)

function enter(folder: string | null) {
  // Going up, the folder one comes from is where the keys are.
  const from = trail.value.find(e => e.parent === folder)
  left = from?.id ?? null
  text.value = store.query.value = ''
  go({ folder })
  focusFiles()
}
function up() {
  if (searching.value) return clearSearch()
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
/** From one file to the next. */
function turn(e: Entry) {
  if (selection.index.value.has(e.id)) selection.only(e.id)
  go({ file: e.id }, true)
}
function closeFile(gone = false) {
  go({ file: undefined }, gone)
  void nextTick(() => {
    grid.value?.reveal(selection.active.value)
    grid.value?.focus()
  })
}
const removed = (next: Entry | null) => (next ? turn(next) : closeFile(true))
// Deleted by someone else, or a link to what is no longer there.
watch([what, () => route.value.file, file] as const, ([now, id, there]) => {
  if (now !== 'files' || !id || there) return
  host.toast({ title: strings.fileGone, body: strings.fileGoneBody })
  closeFile(true)
}, { immediate: true })

/* ---------- what is selected, beside them */

const picked = shallowRef<Entry[]>([])
/** The menu of the files is open. It would close when they move. */
const choosing = ref(false)
watch([selection.entries, () => choosing.value || (grid.value?.pressed ?? false)] as const, ([entries, held]) => {
  // It comes and goes once the button is up and the menu closed: the files would move under the pointer.
  if (!held || entries.length > 0 === picked.value.length > 0) picked.value = entries
}, { immediate: true })
const cover = computed(() => width.value < 640)
/** A finger has neither a second button nor Ctrl: a tap opens, and several are selected in a mode of its own. The desktop has a mouse. */
const touch = host.where === 'dashboard' && matchMedia('(pointer: coarse)').matches
const finger = ref(false)
const several = ref(false)
function begin(e: Entry | null) {
  selection.set(e ? [e.id] : [], e?.id)
  several.value = true
}
function endSeveral() {
  several.value = false
  selection.clear()
}
// Taking the last one out ends it, and so does going somewhere else.
watch(() => selection.ids.value.size, (n, was) => { if (!n && was) several.value = false })
watch([place, file], () => { several.value = false }, { flush: 'sync' })
const beside = computed(() => pane.value && !file.value && picked.value.length > 0 && !several.value && !(cover.value && finger.value))
/** As Escape does. The next click shows the next file: whether it is shown at all is in the menu of the view. */
function closePane() {
  selection.clear()
  focusFiles()
}
const { onDown } = useDouble(host, i => shown.value[i] ?? null, open, (e) => {
  finger.value = touch && e.pointerType === 'touch'
  // One tap has opened it already, or a quick second one takes it out again.
  return finger.value && (cover.value || several.value)
})

/* ---------- doing things with them */

const taken = shallowRef<{ names: string[]; of: number; answer: (how: OnTaken | null) => void } | null>(null)
const ask: AskTaken = (files, of) => new Promise((done) => {
  taken.value = { names: files.map(f => [f.file.folder, f.file.name].filter(Boolean).join('/')), of, answer: done }
})
const packages = ref<InstanceType<typeof PackageImport> | null>(null)
const moving = shallowRef<Entry[] | null>(null)
const actions = createActions({
  session,
  key: () => key.value,
  asking: {
    add: async (to, folder, files) => packages.value?.add(to, folder, files),
    unpack: async (to, entry) => packages.value?.open(to, entry),
    move: (entries) => { moving.value = [...entries] },
  },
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
/** Out of what is in view, so it says where they went and leads there. */
async function moveTo(entries: Entry[], folder: string | null) {
  moving.value = null
  focusFiles()
  const to = key.value
  if (to === null || !await store.move(to, entries.map(e => e.id), folder)) return
  const name = (folder === null ? null : store.contentsOf(to)?.entry(folder)?.name) ?? store.collectionOf(to)?.name
  if (!name || key.value !== to || (store.folder.value === folder && !finding.value)) return
  host.toast({ title: strings.movedTo(name), kind: 'success', action: { label: strings.show, run: () => { if (key.value === to) enter(folder) } } })
}
const rows = () => actions.rows(selection.entries.value, { open, rename: e => grid.value?.rename(e.id) })
  .map(r => (r.label === strings.delete ? { ...r, onSelect: () => remove([...selection.ids.value]) } : r))
async function menu(at: { x: number; y: number } | HTMLElement) {
  choosing.value = true
  await host.menu(at, selection.ids.value.size ? rows() : [
    ...(editable.value ? [
      { label: strings.addFiles, icon: 'plus', onSelect: () => void actions.pick('files', store.folder.value) },
      { label: strings.addFolderMenu, icon: 'folder-up', onSelect: () => void actions.pick('folder', store.folder.value) },
      { label: strings.newFolder, icon: 'folder-plus', onSelect: () => void newFolder() },
    ] : []),
    { label: strings.refresh, icon: 'refresh-cw', divider: editable.value, onSelect: again },
  ]).finally(() => { choosing.value = false })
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

const dialog = ref<'share' | 'settings' | 'deleted' | 'new' | null>(null)
/** Chosen on the start screen. */
const startIn = ref<PlaceId>()
function create(place: PlaceId) {
  startIn.value = place
  dialog.value = 'new'
}
watch(dialog, (now) => { if (!now) startIn.value = undefined })
function act(name: 'folder' | 'deleted' | 'save' | 'settings' | 'reveal' | 'refresh', at: HTMLElement) {
  if (name === 'folder') void newFolder()
  else if (name === 'save') actions.saveFrom(at, contents.value?.children(null) ?? [])
  else if (name === 'reveal') void actions.reveal(null)
  else if (name === 'refresh') again()
  else dialog.value = name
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
function onPaste(e: ClipboardEvent) {
  if (e.defaultPrevented || !e.clipboardData || !editable.value || file.value || !mine(e.target) || inTextField(e.target) || anyLayerOpen()) return
  const { files, folders } = pastedFiles(e.clipboardData)
  if (files.length) void actions.add(files, store.folder.value)
  else if (folders) host.toast({ title: strings.pasteFolder, body: strings.pasteFolderBody, kind: 'info' })
  else return
  e.preventDefault()
}

/* ---------- keys */

/** In here, or nothing has the focus and this is what is in view. */
const mine = (target: EventTarget | null) => target === document.body || !!root.value?.contains(target as Node | null)
function onKey(e: KeyboardEvent) {
  if (e.defaultPrevented || anyLayerOpen() || !mine(e.target)) return
  if (isMod(host, e) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') { if (!file.value) find.value?.focus() }
  else if (e.key === 'Escape' && text.value && !file.value) clearSearch()
  else return
  e.preventDefault()
  e.stopPropagation()
}
/** Whoever types somewhere, or has a dialog open, keeps the focus. */
const free = () => !inTextField(document.activeElement) && !anyLayerOpen()
onMounted(() => {
  window.addEventListener('keydown', onKey)
  window.addEventListener('paste', onPaste)
  if (free()) focusFiles()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('paste', onPaste)
  clearTimeout(searchTimer)
})
watch([what, grid], ([now, there]) => {
  if (now === 'files' && there && !file.value && free()) there.focus()
}, { flush: 'post' })
</script>

<template>
  <div ref="root" class="ab-app" data-own-find tabindex="-1" @pointerdown.capture="onDown">
    <div class="ab-main">
      <!-- Hidden and not away: it keeps where it was scrolled to while a file lies over it. -->
      <div class="ab-under" :class="{ 'is-away': file }" :inert="!!file">
        <FilesSkeleton v-if="what === 'loading' && !collection" head />
        <StartScreen v-else-if="what === 'start'" @create="create" @made="show" />
        <template v-else>
          <SelectBar
            v-if="several && what === 'files'"
            :entries="selection.entries.value"
            :actions="actions"
            @close="endSeveral"
            @all="selection.all()"
            @menu="menu"
          />
          <AssetsHeader
            v-else-if="what !== 'unread'"
            :collection="collection"
            :current-key="key"
            :contents="what === 'files' ? contents : null"
            :loading="what === 'loading'"
            :found="found"
            :width="width"
            :kinds="store.kinds.value"
            :sort="store.sort.value"
            :mode="mode"
            :size="size"
            :pane="pane"
            :touch="touch"
            @select="begin(null)"
            @pick="show"
            @create="dialog = 'new'"
            @kinds="k => store.kinds.value = k"
            @sort="s => store.sort.value = s"
            @mode="m => { mode = m; focusFiles() }"
            @size="s => { size = s; focusFiles() }"
            @pane="on => { pane = on; focusFiles() }"
            @people="dialog = 'share'"
            @add="w => actions.pick(w, store.folder.value)"
            @do="act"
          >
            <template v-if="searchable && findBeside" #find>
              <FindField ref="find" v-model:query="text" :place="findPlace" :hint="!touch && width >= 760" @leave="focusFiles" @to-files="toFiles" />
            </template>
          </AssetsHeader>
          <div v-if="searchable && !findBeside" class="m-bar ab-findrow" role="search">
            <FindField ref="find" v-model:query="text" :place="findPlace" @leave="focusFiles" @to-files="toFiles" />
            <!-- Where the header has no room for it. -->
            <span v-if="found !== null && width < 520" class="ab-findrow__n tabular" role="status">{{ strings.found(found) }}</span>
          </div>
          <div v-if="what === 'files' && here && !here.online" class="ab-note" role="status">
            <Icon name="cloud-off" /><span><b>{{ strings.offline }}</b> {{ strings.offlineBody }}</span>
            <component :is="Button" variant="ghost" size="sm" @click="again">{{ strings.retry }}</component>
          </div>
          <div v-else-if="what === 'files' && contents?.more" class="ab-note" role="status"><Icon name="info" /><span>{{ strings.tooMany(contents.size) }}</span></div>

          <template v-if="what === 'files' && contents && collection && key">
            <PathBar
              v-if="trail.length"
              v-model:everywhere="store.everywhere.value"
              :name="collection.name"
              :trail="trail"
              :drags="drags"
              :searching="searching"
              @go="enter"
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
                  :touch="touch ? { all: cover, selecting: several } : null"
                  @several="begin"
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
                    <component :is="Button" v-else @click="store.kinds.value.length ? store.kinds.value = [] : clearSearch()">{{ store.kinds.value.length ? strings.clearFilter : strings.clearSearch }}</component>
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
        @go="turn"
        @back="closeFile()"
        @removed="removed"
      />
      <div v-if="droppingInto" class="ab-drop" :class="{ 'is-whole': !held }" aria-hidden="true"><span class="pop ab-drop__say">{{ strings.dropInto(droppingInto) }}</span></div>
    </div>
    <ProgressStrip />

    <Teleport to="body">
      <div v-if="drags.now.value" class="pop ab-pulled tabular" :style="{ transform: `translate(${drags.now.value.x + 12}px, ${drags.now.value.y + 12}px)` }">{{ drags.now.value.count === 1 ? selection.entries.value[0]?.name : strings.dragging(drags.now.value.count) }}</div>
    </Teleport>
    <PackageImport ref="packages" :ask="ask" />
    <MoveDialog :entries="moving" :contents="contents" :collection="collection?.name ?? ''" @close="moving = null; focusFiles()" @move="moveTo" />
    <TakenDialog :names="taken?.names ?? null" :of="taken?.of ?? 0" @answer="answer" />
    <NewCollectionDialog :open="dialog === 'new'" :start="startIn" @close="dialog = null" @made="show" />
    <template v-if="key && collection">
      <ShareDialog :open="dialog === 'share' || dialog === 'settings'" :settings="dialog === 'settings'" :collection-key="key" @close="dialog = null" />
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
.ab-findrow { gap: 8px; }
.ab-findrow__n { flex: none; padding-right: 8px; color: var(--fg-subtle); font-size: var(--text-xs); }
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
