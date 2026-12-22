<script setup lang="ts">
import { Maximize, Minus, Plus } from 'lucide-vue-next'
import { formatSize } from '~/utils/attachments'

/**
 * A picture open in a file tab: fitted to the pane at first, zoomable with
 * the buttons, Ctrl+wheel or + / - / 0, and scrollable once it is larger than
 * the pane. Transparent areas show over a checkerboard.
 */
const props = defineProps<{
  src: string
  name: string
  /** Bytes on disk. */
  size: number
  /** Vector: fitting may scale it up (to 4×) as well as down. */
  vector?: boolean
  /** The size the picture asks for, when the image itself cannot say (SVG without width and height). */
  intrinsic?: { width: number; height: number } | null
}>()

const { t } = useI18n()

const STEPS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32]

const stage = ref<HTMLElement | null>(null)
const natural = ref<{ width: number; height: number } | null>(null)
const failed = ref(false)
const zoom = ref<number | 'fit'>('fit')
const room = ref({ width: 0, height: 0 })

let observer: ResizeObserver | null = null
onMounted(() => {
  if (!stage.value) return
  observer = new ResizeObserver(([entry]) => {
    if (entry) room.value = { width: entry.contentRect.width, height: entry.contentRect.height }
  })
  observer.observe(stage.value)
})
onBeforeUnmount(() => observer?.disconnect())

// Another picture (or the same file changed on disk): measure again, fit again only for a new file.
watch(() => props.name, () => { zoom.value = 'fit' })
watch(() => props.src, () => { failed.value = false })

function onLoad(e: Event) {
  const img = e.target as HTMLImageElement
  failed.value = false
  natural.value = props.intrinsic
    ?? (img.naturalWidth && img.naturalHeight ? { width: img.naturalWidth, height: img.naturalHeight } : { width: 300, height: 150 })
}
watch(() => props.intrinsic, (size) => { if (size) natural.value = size })

const fitScale = computed(() => {
  const n = natural.value
  if (!n || !room.value.width) return 1
  // The stage's content box: its padding is the room kept around a fitted picture.
  const s = Math.min(room.value.width / n.width, room.value.height / n.height)
  // A raster picture is never blown up to fit; a small icon may grow, but stays an icon.
  return Math.max(0.01, Math.min(props.vector ? 4 : 1, s))
})
const scale = computed(() => (zoom.value === 'fit' ? fitScale.value : zoom.value))
const percent = computed(() => `${Math.round(scale.value * 100)}%`)

const box = computed(() => {
  const n = natural.value
  if (!n) return {}
  return { width: `${Math.max(1, Math.round(n.width * scale.value))}px`, height: `${Math.max(1, Math.round(n.height * scale.value))}px` }
})

function zoomBy(dir: 1 | -1) {
  const now = scale.value
  const next = dir > 0 ? STEPS.find(s => s > now + 1e-6) : [...STEPS].reverse().find(s => s < now - 1e-6)
  if (next) zoom.value = next
}
function toggleFit() {
  zoom.value = zoom.value === 'fit' ? 1 : 'fit'
}

function onWheel(e: WheelEvent) {
  if (!e.ctrlKey && !e.metaKey) return
  e.preventDefault()
  zoomBy(e.deltaY < 0 ? 1 : -1)
}
function onKey(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1) }
  else if (e.key === '-') { e.preventDefault(); zoomBy(-1) }
  else if (e.key === '0') { e.preventDefault(); zoom.value = 'fit' }
  else if (e.key === '1') { e.preventDefault(); zoom.value = 1 }
}
</script>

<template>
  <div class="iview">
    <div
      ref="stage"
      class="iview__stage"
      tabindex="0"
      :aria-label="t('files.image.stage', { name, percent })"
      @wheel="onWheel"
      @keydown="onKey"
    >
      <p v-if="failed" class="iview__note">{{ vector ? t('files.image.badSvg', { name }) : t('files.image.badImage', { name }) }}</p>
      <img
        v-show="!failed && natural"
        class="iview__img"
        :class="{ 'is-pixelated': !vector && scale >= 3 }"
        :src="src"
        :alt="name"
        :style="box"
        draggable="false"
        @load="onLoad"
        @error="failed = true"
        @dblclick="toggleFit"
      >
    </div>
    <footer class="iview__bar">
      <span class="m-grow m-cut tabular">{{ [natural && !failed ? `${Math.round(natural.width)} × ${Math.round(natural.height)}` : '', formatSize(size)].filter(Boolean).join(' · ') }}</span>
      <UiIconButton :label="t('files.image.zoomOut')" shortcut="-" :disabled="scale <= STEPS[0]!" @click="zoomBy(-1)"><Minus /></UiIconButton>
      <button type="button" class="btn btn--ghost btn--sm iview__pct tabular" :title="zoom === 'fit' ? t('files.image.actualTitle') : t('files.image.fitTitle')" @click="toggleFit">{{ percent }}</button>
      <UiIconButton :label="t('files.image.zoomIn')" shortcut="+" :disabled="scale >= STEPS[STEPS.length - 1]!" @click="zoomBy(1)"><Plus /></UiIconButton>
      <UiIconButton :label="t('files.image.fit')" shortcut="0" :active="zoom === 'fit'" @click="zoom = 'fit'"><Maximize /></UiIconButton>
    </footer>
  </div>
</template>

<style scoped>
.iview { position: absolute; inset: 0; display: flex; flex-direction: column; }
.iview__stage { flex: 1; display: flex; min-height: 0; padding: 24px; overflow: auto; background: var(--bg-inset); }
.iview__stage:focus-visible { outline-offset: -2px; }
/* margin: auto centres the picture and still lets it scroll from its top-left corner once it is larger. */
.iview__img {
  flex: none;
  display: block;
  max-width: none;
  margin: auto;
  /* Transparent pixels sit on a quiet checkerboard. */
  background: repeating-conic-gradient(var(--bg-hover) 0 25%, transparent 0 50%) 0 0 / 16px 16px, var(--bg-canvas);
  outline: 1px solid var(--line-soft);
  user-select: none;
}
.iview__img.is-pixelated { image-rendering: pixelated; }
.iview__note { margin: auto; color: var(--fg-muted); font-size: var(--text-sm); }
.iview__bar { flex: none; display: flex; align-items: center; gap: 2px; height: var(--h-bar); padding: 0 8px 0 16px; border-top: 1px solid var(--line-soft); color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.iview__pct { min-width: 56px; justify-content: center; }
</style>
