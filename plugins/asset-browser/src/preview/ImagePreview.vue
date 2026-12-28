<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { PluginMenuRow } from '../host.ts'
import { extension, formatSize } from '../ui/format.ts'
import { useHost } from '../ui/host.ts'
import Icon from '../ui/Icon.vue'
import { pictureOf, type Channel } from './channels.ts'
import type { KindEvents, KindProps, PreviewFile } from './file.ts'
import { strings } from './strings.ts'

/**
 * A picture: fitted at first, zoomed with the buttons, Ctrl+wheel or + / - / 0 / 1, and dragged once it is larger than
 * the stage. A page also shows its channels, and whether it repeats without a seam.
 */
const props = defineProps<KindProps>()
const emit = defineEmits<KindEvents>()
const host = useHost()
const { Button, IconButton, Menu } = host.components

/** What every browser shows itself: these never load the viewer. */
const NATIVE: Record<string, string> = {
  png: 'image/png', apng: 'image/apng', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon',
}
const STEPS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32]
const MIN = STEPS[0]!
const MAX = STEPS[STEPS.length - 1]!

interface Shown { file: PreviewFile; source: Blob; url: string; channel: Channel; width: number; height: number; vector: boolean }
const shown = shallowRef<Shown | null>(null)
const channel = ref<Channel>('all')
const tiles = ref<1 | 2 | 3>(1)
const wanted = computed<Channel>(() => (props.mode === 'page' ? channel.value : 'all'))
const across = computed(() => (props.mode === 'page' ? tiles.value : 1))

/** Decoded before it takes the other's place, so nothing flashes in between. */
async function measured(url: string): Promise<{ width: number; height: number }> {
  const img = new Image()
  img.src = url
  await img.decode()
  // A vector without a size of its own.
  return img.naturalWidth && img.naturalHeight ? { width: img.naturalWidth, height: img.naturalHeight } : { width: 300, height: 150 }
}

async function show(file: PreviewFile, source: Blob, of: Channel, vector: boolean): Promise<boolean> {
  const url = URL.createObjectURL(of === 'all' ? source : await pictureOf(source, of, file.signal))
  try {
    const size = await measured(url)
    file.signal.throwIfAborted()
    // Another channel was chosen meanwhile.
    if (of !== wanted.value) { URL.revokeObjectURL(url); return false }
    const old = shown.value
    if (old?.file.name !== file.name) zoom.value = 'fit'
    shown.value = { file, source, url, channel: of, ...size, vector }
    if (old) URL.revokeObjectURL(old.url)
    return true
  } catch (e) {
    URL.revokeObjectURL(url)
    throw e
  }
}

async function open(file: PreviewFile) {
  if (file.signal.aborted) return
  const type = NATIVE[extension(file.name)]
  let source: Blob
  try {
    // A vector is only drawn when its type says so; the others are known by their bytes.
    source = type ? new Blob([file.blob], { type }) : (await (await host.viewer()).picture(file.name, file.blob, file.signal)).blob
    if (file.signal.aborted) return
  } catch (e) {
    if (!file.signal.aborted) emit('failed', file, (e instanceof Error && e.message) || strings.badImage, true)
    return
  }
  const vector = type === 'image/svg+xml'
  try {
    let of = wanted.value
    while (!await show(file, source, of, vector)) of = wanted.value
    emit('ready', file, { width: shown.value!.width, height: shown.value!.height })
  } catch {
    if (file.signal.aborted) return
    if (wanted.value !== 'all') {
      // Too large for that, or no WebGL here: the picture itself still shows.
      channel.value = 'all'
      host.toast({ title: strings.badChannel, kind: 'warning' })
      return open(file)
    }
    emit('failed', file, strings.badImage, true)
  }
}
onMounted(() => open(props.file))
watch(() => props.file, open)
watch(wanted, async (of) => {
  const s = shown.value
  // One that is being opened asks for the channel itself.
  if (!s || s.file !== props.file || s.channel === of) return
  try {
    await show(s.file, s.source, of, s.vector)
  } catch (e) {
    if (s.file.signal.aborted) return
    host.log(`Could not show ${of} of ${s.file.name}`, e)
    host.toast({ title: strings.badChannel, kind: 'warning' })
    channel.value = s.channel
  }
})

/* ---------- size and position ---------- */
const stage = ref<HTMLElement | null>(null)
const picture = ref<HTMLElement | null>(null)
const zoom = ref<number | 'fit'>('fit')
const room = ref({ width: 0, height: 0 })
/** The stage's padding: room kept around a fitted picture. */
const PAD = 24
const observer = new ResizeObserver(() => {
  const el = stage.value
  if (el) room.value = { width: el.offsetWidth - PAD * 2, height: el.offsetHeight - PAD * 2 }
})
onMounted(() => observer.observe(stage.value!))

const fitScale = computed(() => {
  const s = shown.value
  if (!s || room.value.width <= 0) return 1
  const fits = Math.min(room.value.width / (s.width * across.value), room.value.height / (s.height * across.value))
  // Pixels are never blown up to fit; a small icon may grow, but stays an icon.
  return Math.max(0.01, Math.min(s.vector ? 4 : 1, fits))
})
const scale = computed(() => (zoom.value === 'fit' ? fitScale.value : zoom.value))
const percent = computed(() => `${Math.round(scale.value * 100)}%`)
const tile = computed(() => {
  const s = shown.value
  return s ? { width: Math.max(1, Math.round(s.width * scale.value)), height: Math.max(1, Math.round(s.height * scale.value)) } : { width: 0, height: 0 }
})
const larger = computed(() => tile.value.width * across.value > room.value.width + PAD * 2 || tile.value.height * across.value > room.value.height + PAD * 2)

/** What is under the pointer (or in the middle) stays there. */
async function zoomTo(next: number | 'fit', at?: { x: number; y: number }) {
  const el = stage.value
  const before = picture.value?.getBoundingClientRect()
  if (!el || !before) return
  const box = el.getBoundingClientRect()
  const { x, y } = at ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 }
  const fx = (x - before.left) / before.width
  const fy = (y - before.top) / before.height
  zoom.value = next === 'fit' ? next : Math.min(MAX, Math.max(MIN, next))
  await nextTick()
  const after = picture.value?.getBoundingClientRect()
  if (!after) return
  el.scrollLeft += after.left + fx * after.width - x
  el.scrollTop += after.top + fy * after.height - y
}
function step(dir: 1 | -1) {
  const now = scale.value
  const next = dir > 0 ? STEPS.find(s => s > now + 1e-6) : [...STEPS].reverse().find(s => s < now - 1e-6)
  if (next) void zoomTo(next)
}
const toggleFit = (e?: MouseEvent) => zoomTo(zoom.value === 'fit' ? 1 : 'fit', e && { x: e.clientX, y: e.clientY })

function onWheel(e: WheelEvent) {
  if (!e.ctrlKey && !e.metaKey) return
  e.preventDefault()
  // One notch of a wheel is a fifth; a trackpad sends many small ones.
  const lines = e.deltaMode === 1 ? 33 : 1
  void zoomTo(scale.value * Math.exp(-Math.max(-100, Math.min(100, e.deltaY * lines)) * 0.002), { x: e.clientX, y: e.clientY })
}
function onKey(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key === '+' || e.key === '=') step(1)
  else if (e.key === '-') step(-1)
  else if (e.key === '0') void zoomTo('fit')
  else if (e.key === '1') void zoomTo(1)
  else {
    // The arrows scroll what is larger than the stage; the list beside it leaves them alone then.
    if (larger.value && e.key.startsWith('Arrow')) e.stopPropagation()
    return
  }
  e.preventDefault()
  e.stopPropagation()
}

let drag: { id: number; x: number; y: number; left: number; top: number } | null = null
const dragging = ref(false)
/** Two fingers: how far apart they were, and how large the picture was. */
const fingers = new Map<number, { x: number; y: number }>()
let pinch: { apart: number; scale: number } | null = null
function spread() {
  const [a, b] = [...fingers.values()]
  return a && b ? { apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null
}
function down(e: PointerEvent) {
  const el = stage.value!
  if (e.pointerType === 'touch') {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    el.setPointerCapture(e.pointerId)
    const two = spread()
    if (two) {
      drag = null
      dragging.value = false
      pinch = { apart: two.apart, scale: scale.value }
      return
    }
  }
  const box = el.getBoundingClientRect()
  // Not on the scrollbars.
  if (e.button || !larger.value || e.clientX - box.left > el.clientWidth || e.clientY - box.top > el.clientHeight) return
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }
  dragging.value = true
  el.setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (fingers.has(e.pointerId)) {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const two = spread()
    if (pinch && two) return void zoomTo(pinch.scale * two.apart / pinch.apart, two)
  }
  if (drag?.id !== e.pointerId) return
  stage.value!.scrollLeft = drag.left - (e.clientX - drag.x)
  stage.value!.scrollTop = drag.top - (e.clientY - drag.y)
}
function up(e: PointerEvent) {
  fingers.delete(e.pointerId)
  if (fingers.size < 2) pinch = null
  if (drag?.id !== e.pointerId) return
  drag = null
  dragging.value = false
}
onBeforeUnmount(() => {
  observer.disconnect()
  if (shown.value) URL.revokeObjectURL(shown.value.url)
})

/* ---------- the bar ---------- */
const about = computed(() => {
  const s = shown.value
  return [s ? `${Math.round(s.width)} × ${Math.round(s.height)}` : '', formatSize(props.file.size)].filter(Boolean).join(' · ')
})
const channelRows = computed<PluginMenuRow[]>(() => (Object.keys(strings.channels) as Channel[]).map(id => ({
  label: strings.channels[id].label, aside: strings.channels[id].hint, checked: channel.value === id, onSelect: () => { channel.value = id },
})))
const tileRows = computed<PluginMenuRow[]>(() => ([1, 2, 3] as const).map(n => ({ label: strings.tiles[n], checked: tiles.value === n, onSelect: () => { tiles.value = n } })))
</script>

<template>
  <div class="ab-kind">
    <div
      ref="stage"
      class="ab-stage ab-image"
      :class="{ 'is-larger': larger, 'is-dragging': dragging }"
      tabindex="0"
      role="group"
      :aria-label="strings.imageStage(file.name, percent)"
      @wheel="onWheel"
      @keydown="onKey"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="up"
      @dblclick="toggleFit"
    >
      <div v-if="shown" ref="picture" class="ab-image__pic" :class="{ 'is-pixelated': !shown.vector && scale >= 3 }" :style="{ width: `${tile.width * across}px` }">
        <img
          v-for="n in across * across"
          :key="n"
          :src="shown.url"
          :alt="n === 1 ? shown.file.name : ''"
          :style="{ width: `${tile.width}px`, height: `${tile.height}px` }"
          decoding="sync"
          draggable="false"
        >
      </div>
    </div>
    <footer class="ab-foot">
      <span class="m-grow m-cut tabular">{{ about }}</span>
      <template v-if="mode === 'page'">
        <component :is="Menu" :items="channelRows" placement="top-end" :width="260" :label="strings.channel">
          <template #default="{ toggle, open: isOpen }">
            <component :is="Button" variant="ghost" size="sm" class="ab-foot__pick" aria-haspopup="menu" :aria-expanded="isOpen" :title="strings.channel" :aria-label="`${strings.channel}: ${strings.channels[channel].label}`" @click="toggle">
              {{ strings.channels[channel].label }}<Icon name="chevron-down" class="btn__chev" />
            </component>
          </template>
        </component>
        <component :is="Menu" :items="tileRows" placement="top-end" :width="160" :label="strings.tile">
          <template #default="{ toggle, open: isOpen }">
            <component :is="IconButton" :label="strings.tile" :active="tiles > 1" aria-haspopup="menu" :aria-expanded="isOpen" @click="toggle"><Icon name="grid-2x2" /></component>
          </template>
        </component>
        <span class="m-bar__sep" aria-hidden="true" />
      </template>
      <component :is="IconButton" :label="strings.zoomOut" shortcut="-" :disabled="scale <= MIN" @click="step(-1)"><Icon name="minus" /></component>
      <component :is="Button" variant="ghost" size="sm" class="ab-image__pct tabular" :title="zoom === 'fit' ? strings.actualSize : strings.fitToView" @click="toggleFit()">{{ percent }}</component>
      <component :is="IconButton" :label="strings.zoomIn" shortcut="+" :disabled="scale >= MAX" @click="step(1)"><Icon name="plus" /></component>
      <component :is="IconButton" :label="strings.fit" shortcut="0" :active="zoom === 'fit'" @click="zoomTo('fit')"><Icon name="maximize" /></component>
    </footer>
  </div>
</template>

<style scoped>
.ab-image { display: flex; padding: 24px; overflow: auto; touch-action: none; }
.ab-image.is-larger { cursor: grab; }
.ab-image.is-dragging { cursor: grabbing; }
/* margin: auto centres it and still lets it scroll from its top left corner once it is larger. Transparent pixels sit on a quiet checkerboard. */
.ab-image__pic { flex: none; display: flex; flex-wrap: wrap; margin: auto; outline: 1px solid var(--line-soft); background: repeating-conic-gradient(var(--bg-hover) 0 25%, transparent 0 50%) 0 0 / 16px 16px, var(--bg-canvas); }
.ab-image__pic img { flex: none; display: block; max-width: none; user-select: none; }
.ab-image__pic.is-pixelated img { image-rendering: pixelated; }
.ab-image__pct { min-width: 56px; justify-content: center; }
</style>
