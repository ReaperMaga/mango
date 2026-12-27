<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { strings } from '../strings.ts'
import { useHost } from '../ui/host.ts'
import { keep } from '../ui/keep.ts'

/** What is beside the files. Its left edge resizes it, and the width is kept. In a narrow tab it lies over them (`cover`). */
const props = defineProps<{ available: number; cover: boolean }>()
const host = useHost()

const DEFAULT = 380
const MIN = 300
/** What the files keep beside it: two columns. */
const FILES_MIN = 340
const wanted = keep<number>(host, 'paneWidth', DEFAULT, v => typeof v === 'number' && v >= MIN && v < 4000)
const most = computed(() => Math.max(MIN, props.available - FILES_MIN))
const width = computed(() => (props.cover ? props.available : Math.min(wanted.value, most.value)))
const root = ref<HTMLElement | null>(null)
const resizing = ref(false)
const set = (n: number) => { wanted.value = Math.round(Math.max(MIN, Math.min(n, most.value))) }

let stop: (() => void) | null = null
function start(e: PointerEvent) {
  if (e.button !== 0) return
  stop?.()
  e.preventDefault()
  const hold = host.holdOverlay()
  const el = e.currentTarget as HTMLElement
  const { right } = root.value!.getBoundingClientRect()
  el.setPointerCapture(e.pointerId)
  resizing.value = true
  const move = (ev: PointerEvent) => set(right - ev.clientX)
  const end = stop = () => {
    stop = null
    el.removeEventListener('pointermove', move)
    el.removeEventListener('lostpointercapture', end)
    hold.dispose()
    resizing.value = false
  }
  el.addEventListener('pointermove', move)
  el.addEventListener('lostpointercapture', end)
}
onBeforeUnmount(() => stop?.())
function onKey(e: KeyboardEvent) {
  const by = { ArrowLeft: 16, ArrowRight: -16 }[e.key]
  if (!by) return
  e.preventDefault()
  set(width.value + by)
}
</script>

<template>
  <aside ref="root" class="ab-pane" :class="{ 'is-cover': cover }" :style="{ width: `${width}px` }" :aria-label="strings.sidePreview">
    <div
      v-if="!cover"
      class="ab-pane__edge"
      :class="{ 'is-on': resizing }"
      role="separator"
      aria-orientation="vertical"
      tabindex="0"
      :aria-label="strings.resizePane"
      :aria-valuenow="width"
      :aria-valuemin="MIN"
      :aria-valuemax="most"
      @pointerdown="start"
      @dblclick="wanted = DEFAULT"
      @keydown="onKey"
    />
    <slot />
  </aside>
</template>

<style scoped>
.ab-pane { position: relative; flex: none; display: flex; flex-direction: column; min-height: 0; background: var(--paint-sheet); border-left: 1px solid var(--line-soft); }
.ab-pane.is-cover { position: absolute; inset: 0; z-index: 2; border-left: 0; }
.ab-pane__edge { position: absolute; top: 0; bottom: 0; left: -3px; width: 6px; cursor: col-resize; z-index: 3; touch-action: none; }
.ab-pane__edge::after { content: ''; position: absolute; inset: 0 2px; transition: background var(--dur-fast) var(--ease-out); }
.ab-pane__edge:hover::after, .ab-pane__edge.is-on::after { background: var(--line-strong); }
.ab-pane__edge:focus-visible { outline: none; }
.ab-pane__edge:focus-visible::after { background: var(--focus-ring); }
</style>
