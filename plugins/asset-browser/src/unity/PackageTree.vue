<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { kindOf } from '../store/kinds.ts'
import FileName from '../ui/FileName.vue'
import FolderIcon from '../ui/FolderIcon.vue'
import { formatSize } from '../ui/format.ts'
import { useHost } from '../ui/host.ts'
import Icon from '../ui/Icon.vue'
import { strings } from './strings.ts'
import { countIn, find, mark, rowsOf, type Marks, type Tree, type TreeNode } from './tree.ts'

/**
 * The files of a package, folders open. With `ticked` they are chosen here, a folder with all that shows in it; without, they are
 * only looked at, with the pictures Unity made. Only the rows in view are drawn.
 */
const props = defineProps<{ tree: Tree; label: string; query: string; nothing: string; ticked?: Marks | null }>()
const emit = defineEmits<{ 'update:ticked': [ticked: Marks] }>()
const { Checkbox } = useHost().components

const ICONS = { model: 'box', image: 'image', audio: 'audio-lines', video: 'film', text: 'file-text', package: 'package', other: 'file' } as const
const AROUND = 8
const id = `ab-pkg-${Math.random().toString(36).slice(2)}`

const root = ref<HTMLElement | null>(null)
const closed = shallowRef<ReadonlySet<string>>(new Set())
const found = computed(() => find(props.tree, props.query))
const rows = computed(() => rowsOf(props.tree, closed.value, found.value))

/* ---- only what is in view */

/** Measured, as the size of the text is the person's. */
const height = ref(28)
const view = ref(480)
const top = ref(0)
const from = computed(() => Math.max(0, Math.min(rows.value.length, Math.floor(top.value / height.value)) - AROUND))
const to = computed(() => Math.min(rows.value.length, Math.ceil((top.value + view.value) / height.value) + AROUND))
const drawn = computed(() => rows.value.slice(from.value, to.value))
function measure() {
  const el = root.value
  if (!el) return
  height.value = el.querySelector<HTMLElement>('.ab-pkg__row')?.offsetHeight || height.value
  view.value = el.clientHeight
  top.value = el.scrollTop
}
let watching: ResizeObserver | null = null
onMounted(() => {
  watching = new ResizeObserver(measure)
  watching.observe(root.value!)
  measure()
})
watch(() => [props.tree, props.query], ([tree], [was]) => {
  if (tree !== was) closed.value = new Set()
  active.value = 0
  if (root.value) root.value.scrollTop = 0
  void nextTick(measure)
})

/* ---- pictures, only of the rows that are drawn */

const pictures = shallowRef<ReadonlyMap<string, string>>(new Map())
watch(drawn, (now) => {
  const next = new Map<string, string>()
  if (!props.ticked) {
    for (const n of now) if (n.file?.picture) next.set(n.id, pictures.value.get(n.id) ?? URL.createObjectURL(n.file.picture))
  }
  for (const [key, url] of pictures.value) if (next.get(key) !== url) URL.revokeObjectURL(url)
  pictures.value = next
}, { immediate: true })
// Another package may have a file of the same path.
watch(() => props.tree, () => {
  for (const url of pictures.value.values()) URL.revokeObjectURL(url)
  pictures.value = new Map()
}, { flush: 'sync' })
onBeforeUnmount(() => {
  watching?.disconnect()
  for (const url of pictures.value.values()) URL.revokeObjectURL(url)
})

/* ---- opening and ticking */

const active = ref(0)
const isOpen = (n: TreeNode) => !!found.value || !closed.value.has(n.id)
function fold(n: TreeNode, open: boolean) {
  if (n.file || found.value) return
  const next = new Set(closed.value)
  if (open) next.delete(n.id)
  else next.add(n.id)
  closed.value = next
}

/** Of what shows below it: everything, some, or nothing. */
function stateOf(n: TreeNode): boolean | 'mixed' {
  const t = props.ticked!
  let on = 0
  let of = 0
  if (!found.value) {
    on = countIn(t, n)
    of = n.last - n.first
  } else {
    for (let i = n.first; i < n.last; i++) if (found.value.on[i]) { of++; on += t.on[i]! }
  }
  return on === 0 ? false : on === of ? true : 'mixed'
}
/** With `ticked`, what is drawn: for a large folder that is searched, counting is not free. */
const states = computed(() => (props.ticked ? new Map(drawn.value.map(n => [n.id, stateOf(n)])) : null))

let anchor: string | null = null
function tick(n: TreeNode, range = false) {
  if (!props.ticked) return
  const to = stateOf(n) !== true
  const a = range && anchor !== null ? rows.value.findIndex(r => r.id === anchor) : -1
  const b = rows.value.indexOf(n)
  let next = props.ticked
  if (a < 0) next = mark(next, n, to, found.value)
  else {
    // One copy for all of them, not one for each.
    const some = rows.value.slice(Math.min(a, b), Math.max(a, b) + 1).filter(r => r.file || r === n)
    const on = next.on.slice()
    for (const r of some) for (let i = r.first; i < r.last; i++) if (!found.value || found.value.on[i]) on[i] = to ? 1 : 0
    next = mark({ on, upTo: next.upTo }, n, to, found.value)
  }
  anchor = n.id
  emit('update:ticked', next)
}

function press(n: TreeNode, e: MouseEvent) {
  active.value = rows.value.indexOf(n)
  const box = (e.target as Element).closest('.ab-pkg__box')
  if (n.file || box) tick(n, e.shiftKey)
  else fold(n, !isOpen(n))
}

/* ---- keys */

function go(row: number) {
  const el = root.value
  if (!el || !rows.value.length) return
  active.value = Math.max(0, Math.min(rows.value.length - 1, row))
  const y = active.value * height.value
  if (y < el.scrollTop) el.scrollTop = y
  else if (y + height.value > el.scrollTop + el.clientHeight) el.scrollTop = y + height.value - el.clientHeight
  top.value = el.scrollTop
}
function onKey(e: KeyboardEvent) {
  const n = rows.value[active.value]
  if (!n || e.ctrlKey || e.metaKey || e.altKey) return
  const page = Math.max(1, Math.floor(view.value / height.value) - 1)
  if (e.key === 'ArrowDown') go(active.value + 1)
  else if (e.key === 'ArrowUp') go(active.value - 1)
  else if (e.key === 'PageDown') go(active.value + page)
  else if (e.key === 'PageUp') go(active.value - page)
  else if (e.key === 'Home') go(0)
  else if (e.key === 'End') go(rows.value.length - 1)
  else if (e.key === 'ArrowRight') {
    if (n.file) { /* nothing in it */ }
    else if (!isOpen(n)) fold(n, true)
    else go(active.value + 1)
  } else if (e.key === 'ArrowLeft') {
    if (!n.file && isOpen(n) && !found.value) fold(n, false)
    else for (let i = active.value - 1; i >= 0; i--) if (rows.value[i]!.depth < n.depth) { go(i); break }
  } else if (e.key === ' ') {
    if (props.ticked) tick(n, e.shiftKey)
    else fold(n, !isOpen(n))
  } else if (e.key === 'Enter' && !n.file) fold(n, !isOpen(n))
  else return
  e.preventDefault()
}
watch(rows, () => { active.value = Math.max(0, Math.min(active.value, rows.value.length - 1)) })
const activeId = computed(() => (active.value >= from.value && active.value < to.value ? `${id}-${active.value}` : undefined))
defineExpose({ focus: () => root.value?.focus({ preventScroll: true }) })
</script>

<template>
  <div
    ref="root"
    class="ab-pkg"
    :class="{ 'is-look': !ticked }"
    role="tree"
    tabindex="0"
    :aria-label="label"
    :aria-multiselectable="ticked ? true : undefined"
    :aria-activedescendant="activeId"
    @scroll.passive="top = ($event.currentTarget as HTMLElement).scrollTop"
    @keydown="onKey"
  >
    <p v-if="!rows.length" class="ab-pkg__none" role="status">{{ nothing }}</p>
    <div v-else role="presentation" :style="{ paddingTop: `${from * height}px`, paddingBottom: `${(rows.length - to) * height}px` }">
      <div
        v-for="(n, i) in drawn"
        :id="`${id}-${from + i}`"
        :key="n.id"
        class="ab-pkg__row"
        :class="{ 'is-active': from + i === active, can: ticked || !n.file }"
        role="treeitem"
        :aria-level="n.depth + 1"
        :aria-expanded="n.file ? undefined : isOpen(n)"
        :aria-checked="states?.get(n.id)"
        :style="{ '--d': n.depth }"
        @click="press(n, $event)"
      >
        <Icon v-if="!n.file" class="ab-pkg__turn" :class="{ 'is-open': isOpen(n) }" name="chevron-right" />
        <span v-else />
        <!-- The row says what it is and takes the press; the box only shows it. -->
        <span v-if="states" class="ab-pkg__box" aria-hidden="true">
          <component :is="Checkbox" tabindex="-1" :model-value="states.get(n.id) === true" :indeterminate="states.get(n.id) === 'mixed'" class="ab-pkg__check" />
        </span>
        <img v-if="pictures.has(n.id)" class="ab-pkg__pic" :src="pictures.get(n.id)" alt="" draggable="false" decoding="async">
        <span v-else class="ab-pkg__icon"><FolderIcon v-if="!n.file" /><Icon v-else :name="ICONS[kindOf(n.name)]" /></span>
        <span class="ab-pkg__name"><FileName :name="n.name" :title="n.id" /><span v-if="n.file?.was" class="ab-pkg__was m-cut" :title="n.file.was">{{ strings.was(n.file.was) }}</span></span>
        <span class="ab-pkg__size tabular">{{ formatSize(n.bytes) }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ab-pkg { min-height: 0; overflow: hidden auto; scrollbar-gutter: stable; }
.ab-pkg:focus-visible { outline: none; }
.ab-pkg__none { margin: 0; padding: 8px 0; color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); }
.ab-pkg__row { display: grid; grid-template-columns: 16px 16px 16px minmax(0, 1fr) auto; column-gap: 8px; align-items: center; height: var(--h-row); padding: 0 8px 0 calc(var(--d) * 16px); border-radius: var(--radius-sm); color: var(--fg); font-size: var(--text-sm); line-height: var(--lh-sm); }
.ab-pkg__row.can:hover { background: var(--bg-hover); }
.ab-pkg:focus-visible .is-active { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.ab-pkg__turn { color: var(--fg-subtle); transition: transform var(--dur-fast) var(--ease-out); }
.ab-pkg__turn.is-open { transform: rotate(90deg); }
/* As high as the row: a near miss would fold the folder. */
.ab-pkg__box { display: grid; place-items: center; width: 24px; height: 100%; margin: 0 -4px; }
.ab-pkg__check { pointer-events: none; }
.ab-pkg__icon { display: grid; place-items: center; color: var(--fg-subtle); }
.ab-pkg__name { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
/* It gives way before the name does. */
.ab-pkg__was { flex: 0 100 auto; min-width: 0; color: var(--fg-subtle); font-size: var(--text-xs); }
.ab-pkg__size { color: var(--fg-subtle); font-size: var(--text-xs); white-space: nowrap; }
/* Looked at: room for the pictures. */
.is-look { padding: 8px 0 8px 8px; }
.is-look .ab-pkg__row { grid-template-columns: 16px 32px minmax(0, 1fr) auto; height: var(--h-bar); padding-left: calc(8px + var(--d) * 16px); }
.is-look .ab-pkg__none { padding: 8px; }
.ab-pkg__pic { width: 32px; height: 32px; object-fit: contain; border-radius: var(--radius-xs); }
@media (prefers-reduced-motion: reduce) { .ab-pkg__turn { transition: none; } }
</style>
