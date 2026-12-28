<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import type { Entry } from '../model.ts'
import type { Contents, Sort } from '../store/index.ts'
import type { UploadFile } from '../data/source.ts'
import { formatTag } from '../i18n/language.ts'
import { strings } from '../strings.ts'
import { textScale, watchTheme } from '../ui/colors.ts'
import Icon from '../ui/Icon.vue'
import { isMod } from '../ui/keys.ts'
import { measureText } from '../ui/textWidth.ts'
import { DROP, type Drags } from './drag.ts'
import DropFolder from './DropFolder.vue'
import FileRow from './FileRow.vue'
import FileTile from './FileTile.vue'
import FolderTile from './FolderTile.vue'
import { useGestures } from './gestures.ts'
import { layoutOf, type Mode, type TileSize } from './layout.ts'
import ListHead from './ListHead.vue'
import NameField from './NameField.vue'
import type { Selection } from './selection.ts'
import { useSession, type Anchor } from './session.ts'
import { detailOf } from './words.ts'

/**
 * The files, as tiles or as a list. Only what is in view is in the page: tiles are placed by arithmetic (`layout.ts`) and used again
 * for other files as it scrolls.
 */
const props = defineProps<{
  collectionKey: string
  contents: Contents
  entries: readonly Entry[]
  selection: Selection
  drags: Drags
  mode: Mode
  size: TileSize
  sort: Sort
  editable: boolean
  /** Says which folder and which search this is: each keeps where it was scrolled to. */
  place: string
  /** The same place in another order: it begins at the top again. */
  order: string
  label: string
  /** Found by a search: the list says where each is. */
  found: boolean
  /** Who added a file is known here. */
  by: boolean
  /** Used with a finger: larger rows, and a tap opens (`all`: files too, not only folders). */
  touch: { all: boolean; selecting: boolean } | null
}>()
const emit = defineEmits<{
  open: [entry: Entry]
  own: [entry: Entry]
  menu: [at: { x: number; y: number }]
  move: [ids: string[], folder: string | null]
  remove: [ids: string[]]
  rename: [entry: Entry, name: string]
  files: [files: UploadFile[], folder: string]
  /** Files are held over a folder ('' when no longer). */
  held: [name: string]
  up: []
  /** A long press: several are to be selected, beginning with this one. */
  several: [entry: Entry]
  sort: [sort: Sort]
}>()
const session = useSession()
const { host } = session
/** Whether the keys are in use: only then the active one has its ring. */
const keyed = ref(false)
const { selection } = props
const uid = useId()

const scroller = ref<HTMLElement | null>(null)
const width = ref(0)
const view = ref(0)
const top = ref(0)
const scale = ref(textScale())
/** Another once the font or its size is. */
const widthOf = shallowRef<(text: string) => number>(() => 0)
function measureNames() {
  scale.value = textScale()
  if (scroller.value) widthOf.value = measureText(scroller.value)
}
onBeforeUnmount(watchTheme(measureNames))

/* ---------- what is in the page */

const folders = computed(() => {
  // Folders come first, however it is sorted.
  let [a, b] = [0, props.entries.length]
  while (a < b) {
    const mid = (a + b) >> 1
    if (props.entries[mid]!.kind === 'folder') a = mid + 1
    else b = mid
  }
  return a
})
const filesIn = (e: Entry) => (e.kind === 'folder' ? props.contents.tally(e.id).files : 0)
/** Around a folder's name: 8 on each side, the icon, the number of files, 8 between them, and 1 for rounding. */
const folderWidth = computed(() => props.entries.slice(0, folders.value).reduce((most, e) => Math.max(most, 49 + widthOf.value(e.name) + widthOf.value(filesIn(e).toLocaleString(formatTag()))), 0))
const layout = computed(() => layoutOf({ folders: folders.value, files: props.entries.length - folders.value, width: width.value, mode: props.mode, size: props.size, touch: !!props.touch, scale: scale.value, folderWidth: folderWidth.value }))
/** More than is seen, so a quick scroll finds tiles there; less for large ones, whose number counts. */
const OVER = 160
const slots = computed(() => layout.value.slots(view.value + OVER * 2))
const first = computed(() => layout.value.range(top.value - OVER, top.value + view.value + OVER)[0])
const end = computed(() => layout.value.range(top.value - OVER, top.value + view.value + OVER)[1])
const activeIndex = computed(() => selection.index.value.get(selection.active.value ?? '') ?? -1)

const shown = computed(() => {
  if (!width.value) return []
  const l = layout.value
  const many = slots.value
  const out: { key: string; index: number; entry: Entry; style: string }[] = []
  const put = (index: number, key: string) => {
    const entry = props.entries[index]
    if (!entry) return
    const r = l.rect(index)
    out.push({ key, index, entry, style: `width:${r.w}px;height:${r.h}px;transform:translate(${r.x}px,${r.y}px)` })
  }
  for (let i = first.value; i < end.value; i++) put(i, i < folders.value ? `d${i % many.folders}` : `f${i % many.files}`)
  // A screen reader is told of the active one, so it has to be there wherever the grid is scrolled to.
  const a = activeIndex.value
  if (a >= 0 && (a < first.value || a >= end.value)) put(a, 'active')
  return out
})
const whereOf = (e: Entry) => (props.found ? props.contents.folderPath(e.parent) : '')
const spoken = (e: Entry) => `${e.name}, ${e.kind === 'folder' ? strings.files(filesIn(e)) : detailOf(e)}`

/* ---------- scrolling */

/** What stays where it is on screen while other things around it change: the active one if it is in view, else the first. */
let anchor: Anchor | null = null
function hold() {
  anchor = null
  const l = layout.value
  const a = activeIndex.value
  const [from, until] = l.range(top.value, top.value + view.value)
  if (from >= until) return
  const at = a >= from && a < until ? a : top.value > 0 ? from : -1
  const e = props.entries[at]
  if (e) anchor = { id: e.id, dy: l.rect(at).y - top.value }
}
function keep() {
  hold()
  session.places.set(props.place, { top: top.value, active: selection.active.value, anchor })
}
/** Where it was scrolled to there, by what was in view: the tab may be of another width now. */
function back() {
  const was = session.places.get(props.place)
  const i = was?.anchor ? selection.index.value.get(was.anchor.id) : undefined
  to(i === undefined ? was?.top ?? 0 : layout.value.rect(i).y - was!.anchor!.dy)
}
function onScroll() {
  top.value = scroller.value?.scrollTop ?? 0
  keep()
}
function to(y: number) {
  const el = scroller.value
  if (!el) return
  el.scrollTop = y
  top.value = el.scrollTop
  keep()
}
function reveal(id: string | null) {
  const i = id === null ? undefined : selection.index.value.get(id)
  if (i === undefined) return
  const r = layout.value.rect(i)
  if (r.y < top.value) to(r.y - 8)
  else if (r.y + r.h > top.value + view.value) to(r.y + r.h - view.value + 8)
}

let placeNow = props.place
watch(top, hold, { flush: 'post' })
watch(activeIndex, hold, { flush: 'post' })
watch([layout, () => props.place, () => props.order], ([, place, order], [, , orderWas]) => {
  if (place !== placeNow) {
    placeNow = place
    back()
  } else if (order !== orderWas) to(0)
  else if (anchor) {
    const i = selection.index.value.get(anchor.id)
    if (i !== undefined) to(layout.value.rect(i).y - anchor.dy)
  }
  hold()
}, { flush: 'post' })

let sizes: ResizeObserver | null = null
onMounted(() => {
  const el = scroller.value!
  const measure = () => {
    // The scrollbar is the margin on the right; where it lies over the files there is one all the same.
    width.value = Math.min(el.clientWidth, el.offsetWidth - 8)
    view.value = el.clientHeight
  }
  measureNames()
  measure()
  // The interface's font may come after the first names.
  document.fonts.addEventListener('loadingdone', measureNames)
  sizes = new ResizeObserver(measure)
  sizes.observe(el)
  void nextTick(back)
})
onBeforeUnmount(() => {
  sizes?.disconnect()
  document.fonts.removeEventListener('loadingdone', measureNames)
})

/* ---------- pointer */

const entries = computed(() => props.entries)
const { band, pressed, down: press, indexOf } = useGestures({
  host,
  scroller,
  layout,
  entries,
  selection,
  drags: props.drags,
  moves: () => props.editable,
  takes(ids, folder) {
    const at = folder || null
    if (ids.has(folder)) return false
    // Not where they are already.
    return [...ids].some(id => props.contents.entry(id)?.parent !== at) && !props.contents.trail(at).some(e => ids.has(e.id))
  },
  move: (ids, folder) => emit('move', ids, folder || null),
  own: entry => emit('own', entry),
  // eslint-disable-next-line vue/no-setup-props-reactivity-loss -- how the device is used does not change
  touch: props.touch ? {
    opens: entry => entry.kind === 'folder' || !!props.touch?.all,
    open: entry => emit('open', entry),
    selecting: () => !!props.touch?.selecting,
    begin: entry => emit('several', entry),
  } : undefined,
})
/** A long press is no right click: it selects. */
let finger = false
function down(e: PointerEvent) {
  keyed.value = false
  finger = !!props.touch && e.pointerType === 'touch'
  press(e)
}
function onMenu(e: MouseEvent) {
  if (finger) return
  const entry = props.entries[indexOf(e)]
  if (!entry) selection.clear()
  else if (!selection.ids.value.has(entry.id)) selection.only(entry.id)
  emit('menu', { x: e.clientX, y: e.clientY })
}
function onHeld(entry: Entry, inside: boolean) {
  heldOver.value = inside ? entry.id : heldOver.value === entry.id ? null : heldOver.value
  emit('held', heldOver.value ? entry.name : '')
}
const heldOver = shallowRef<string | null>(null)
const isTarget = (e: Entry) => e.kind === 'folder' && (props.drags.now.value?.target === e.id || heldOver.value === e.id)

/* ---------- names typed in place */

const naming = shallowRef<string | null>(null)
function rename(id: string | null = selection.active.value) {
  if (!props.editable || id === null || !selection.index.value.has(id)) return
  reveal(id)
  naming.value = id
}
function named(entry: Entry, name: string | null) {
  if (naming.value !== entry.id) return
  naming.value = null
  if (name !== null && name !== entry.name) emit('rename', entry, name)
  scroller.value?.focus({ preventScroll: true })
}
watch(() => props.place, () => { naming.value = null })

/* ---------- keys */

const MOVES = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'])
let typed = ''
let typedAt = 0

/** Letters typed one after another go to the next name that begins with them. */
function typeAhead(letter: string) {
  const now = performance.now()
  typed = now - typedAt > 800 ? letter : typed + letter
  typedAt = now
  const wanted = typed.toLowerCase()
  const n = props.entries.length
  const from = Math.max(0, activeIndex.value) + (typed.length === 1 ? 1 : 0)
  for (let k = 0; k < n; k++) {
    const e = props.entries[(from + k) % n]!
    if (!e.name.toLowerCase().startsWith(wanted)) continue
    selection.only(e.id)
    return reveal(e.id)
  }
}

function onKey(e: KeyboardEvent) {
  if (e.defaultPrevented || e.target !== scroller.value) return
  const mod = isMod(host, e)
  const { key } = e
  const active = props.entries[activeIndex.value]
  if (e.altKey) {
    if (key !== 'ArrowUp' || mod) return
    emit('up')
  } else if (MOVES.has(key)) {
    const next = props.entries[layout.value.step(activeIndex.value, key, view.value)]
    if (next) {
      if (e.shiftKey) selection.range(next.id, mod)
      else if (mod) selection.focus(next.id)
      else selection.only(next.id)
      reveal(next.id)
    }
  } else if (key === 'Enter' && active) {
    if (mod && active.kind === 'file') emit('own', active)
    else emit('open', active)
  } else if (key === ' ' && active && performance.now() - typedAt > 800) {
    if (mod) selection.toggle(active.id)
    else selection.only(active.id)
  } else if (key === 'Backspace' && !mod) emit('up')
  else if (key === 'Delete') emit('remove', [...selection.ids.value])
  else if (key === 'F2') rename()
  else if (key === 'Escape' && selection.ids.value.size) selection.clear()
  else if (mod && key.toLowerCase() === 'a' && !e.shiftKey) selection.all()
  else if (key === 'ContextMenu' || (key === 'F10' && e.shiftKey)) {
    const box = scroller.value!.getBoundingClientRect()
    const r = activeIndex.value < 0 ? null : layout.value.rect(activeIndex.value)
    emit('menu', r ? { x: box.left + r.x + 24, y: box.top + r.y - top.value + Math.min(24, r.h) } : { x: box.left + 16, y: box.top + 16 })
  } else if (key.length === 1 && !mod && !e.ctrlKey && !e.metaKey) typeAhead(key)
  else return
  keyed.value = true
  e.preventDefault()
  e.stopPropagation()
}

defineExpose({ focus: () => scroller.value?.focus({ preventScroll: true }), reveal, rename, pressed })
</script>

<template>
  <div class="ab-files" :class="{ 'ab-list': mode === 'list', 'has-by': by, 'is-touch': touch, 'is-several': touch?.selecting }">
    <ListHead v-if="mode === 'list'" :sort="sort" :by="by" @sort="s => emit('sort', s)" />
    <div
      ref="scroller"
      class="ab-files__scroll"
      :class="{ 'is-keyed': keyed }"
      role="listbox"
      aria-multiselectable="true"
      tabindex="0"
      :aria-label="label"
      :aria-activedescendant="activeIndex >= 0 ? `${uid}-${activeIndex}` : undefined"
      @scroll.passive="onScroll"
      @pointerdown="down"
      @contextmenu.prevent="onMenu"
      @keydown="onKey"
      @keyup.tab="keyed = true"
    >
      <div class="ab-files__all" role="presentation" :style="{ height: `${layout.height}px` }">
        <DropFolder
          v-for="s in shown"
          :id="`${uid}-${s.index}`"
          :key="s.key"
          class="ab-item"
          :class="{ 'is-on': selection.ids.value.has(s.entry.id), 'is-active': s.index === activeIndex, 'is-target': isTarget(s.entry), 'is-pulled': drags.now.value && selection.ids.value.has(s.entry.id) }"
          :style="s.style"
          role="option"
          :data-i="s.index"
          :[DROP]="s.entry.kind === 'folder' ? s.entry.id : undefined"
          :aria-selected="selection.ids.value.has(s.entry.id)"
          :aria-setsize="entries.length"
          :aria-posinset="s.index + 1"
          :aria-label="spoken(s.entry)"
          :takes="editable && s.entry.kind === 'folder'"
          @held="inside => onHeld(s.entry, inside)"
          @files="f => emit('files', f, s.entry.id)"
        >
          <span v-if="touch?.selecting" class="ab-item__tick" aria-hidden="true"><Icon v-if="selection.ids.value.has(s.entry.id)" name="check" /></span>
          <FileRow
            v-if="mode === 'list'"
            :collection-key="collectionKey"
            :entry="s.entry"
            :files="filesIn(s.entry)"
            :where="whereOf(s.entry)"
            :by="by"
            :naming="naming === s.entry.id"
          >
            <NameField :name="s.entry.name" @done="n => named(s.entry, n)" />
          </FileRow>
          <FolderTile v-else-if="s.entry.kind === 'folder'" :entry="s.entry" :files="filesIn(s.entry)" :naming="naming === s.entry.id">
            <NameField :name="s.entry.name" @done="n => named(s.entry, n)" />
          </FolderTile>
          <FileTile v-else :collection-key="collectionKey" :entry="s.entry" :picture="layout.picture" :naming="naming === s.entry.id">
            <NameField :name="s.entry.name" @done="n => named(s.entry, n)" />
          </FileTile>
        </DropFolder>
        <div v-if="band" class="ab-band" :style="{ transform: `translate(${band.x}px, ${band.y}px)`, width: `${band.w}px`, height: `${band.h}px` }" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.ab-files { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.ab-files__scroll { position: relative; flex: 1; min-height: 0; overflow: hidden scroll; overscroll-behavior: contain; contain: strict; }
.ab-files__scroll:focus-visible { outline: none; }
.ab-files__all { position: relative; min-height: 100%; }
.ab-item { position: absolute; left: 0; top: 0; border-radius: var(--radius-sm); contain: strict; }
.ab-item:hover { background: var(--bg-hover); }
.ab-item.is-on { background: var(--bg-active); }
.ab-files__scroll.is-keyed:focus .is-active { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.ab-item.is-target { background: var(--accent-soft); outline: 1px solid var(--accent-line); outline-offset: -1px; }
.ab-item.is-pulled { opacity: 0.5; }
/* On a selected ground the third grade of ink steps up to the second. */
.ab-item.is-on :deep(:is(.ab-tile__detail, .ab-fold__n, .ab-row)) { color: var(--fg-muted); }
.ab-band { position: absolute; left: 0; top: 0; border: 1px solid var(--line-strong); border-radius: var(--radius-xs); background: var(--bg-hover); pointer-events: none; }
/* A held finger selects: no text, and no menu of the browser's. */
.is-touch .ab-files__scroll { -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; }
.is-several :deep(:is(.ab-fold__n, .ab-row .ab-cols__size)) { visibility: hidden; }
.ab-item__tick { position: absolute; top: 12px; right: 12px; z-index: 1; display: grid; place-items: center; width: 20px; height: 20px; border: 1px solid var(--line-strong); border-radius: 50%; background: var(--bg-raised); color: var(--accent-fg); }
.ab-item__tick:has(svg) { border-color: var(--accent); background: var(--accent); }
.ab-item__tick svg { width: 14px; height: 14px; }
@media (hover: none) { .ab-item:not(.is-on):hover { background: none; } }
</style>
