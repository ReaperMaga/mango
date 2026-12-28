<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { PluginMenuRow } from '../host.ts'
import type { Info } from '../model.ts'
import { resolveTokens, watchTheme } from '../ui/colors.ts'
import { formatSize, formatTime } from '../ui/format.ts'
import { useHost } from '../ui/host.ts'
import Icon from '../ui/Icon.vue'
import { keep } from '../ui/keep.ts'
import type { Clip, ModelView, Shading } from '../viewer/types.ts'
import type { KindEvents, KindProps, PreviewFile } from './file.ts'
import { isPlayKey } from './player.ts'
import Scrubber from './Scrubber.vue'
import { strings } from './strings.ts'

/** A model in 3D, or a material on a ball. One view for as long as it is mounted: another one takes the place of what is in it. */
const props = defineProps<KindProps>()
const emit = defineEmits<KindEvents>()
const host = useHost()
const { Button, IconButton, Menu, Select } = host.components

const SHADINGS: Shading[] = ['full', 'clay', 'wire', 'normals']
const shading = keep<Shading>(host, 'preview.shading', 'full', v => SHADINGS.includes(v as Shading))
const grid = keep(host, 'preview.grid', true)
const turning = keep(host, 'preview.turning', false)
const skeleton = ref(false)

const stage = ref<HTMLElement | null>(null)
const canvas = ref<HTMLElement | null>(null)
let view: ModelView | null = null
let gone = false
let unwatch = () => {}

const shown = shallowRef<PreviewFile | null>(null)
const info = shallowRef<Info>({})
const missing = shallowRef<string[]>([])
/** Only its surface counts: nothing to stand on, and no other way to look at it. */
const ball = computed(() => (shown.value ?? props.file).kind === 'material')
const clips = shallowRef<Clip[]>([])
/** -1: none of them, as it was modelled. */
const clip = ref(-1)
const time = ref(0)
/** Kept while models are switched: someone looking through animations presses it once. */
const playing = ref(false)
const length = computed(() => clips.value[clip.value]?.duration ?? 0)

function dress() {
  view?.setShading(ball.value ? 'full' : shading.value)
  view?.setGrid(grid.value && !ball.value)
  view?.setSkeleton(skeleton.value && !ball.value)
}
const paint = () => view?.setColors(resolveTokens({ ground: '--ab-ground', line: '--ab-ground-line', accent: '--accent' }))

async function ready(): Promise<ModelView | null> {
  if (view) return view
  const viewer = await host.viewer()
  if (gone || view) return view
  view = viewer.model(canvas.value!)
  view.setVisible(props.active)
  view.setTurning(turning.value)
  dress()
  view.onTime = (t) => { if (!held) time.value = t }
  paint()
  unwatch = watchTheme(paint)
  return view
}

async function open(file: PreviewFile) {
  if (file.signal.aborted) return
  let v: ModelView | null
  try {
    v = await ready()
  } catch (e) {
    host.log('Could not load the viewer', e)
    if (!file.signal.aborted) emit('failed', file, strings.viewerFailed, false)
    return
  }
  if (!v || file.signal.aborted) return
  try {
    // It takes the old model out first. Without drawing, the canvas keeps its last frame until the next one is there.
    v.setVisible(false)
    const found = await v.open({ name: file.name, blob: file.blob, neighbour: file.neighbour }, { signal: file.signal })
    if (gone || file.signal.aborted) return
    shown.value = file
    info.value = found.info
    clips.value = found.clips
    missing.value = found.missing
    pick(found.clips.length ? 0 : -1)
    v.setVisible(props.active)
    emit('ready', file, found.info)
  } catch (e) {
    if (!gone && !file.signal.aborted) emit('failed', file, (e instanceof Error && e.message) || strings.failed, true)
  }
}
onMounted(() => open(props.file))
watch(() => props.file, open)
watch(() => props.active, on => view?.setVisible(on))
watch([shading, grid, skeleton, ball], dress)
watch(turning, on => view?.setTurning(on))
onBeforeUnmount(() => {
  gone = true
  unwatch()
  view?.dispose()
  view = null
})

/* ---------- animation ---------- */
let held = false
function pick(at: number) {
  clip.value = at
  time.value = 0
  view?.play(at < 0 ? null : at)
  view?.setPaused(!playing.value)
}
function choose(at: number) {
  // Chosen to be seen.
  if (at >= 0) playing.value = true
  pick(at)
}
function togglePlay() {
  if (clip.value < 0) return choose(0)
  playing.value = !playing.value
  view?.setPaused(!playing.value)
}
function seek(to: number) {
  time.value = to
  view?.seek(to)
}
function hold(on: boolean) {
  held = on
  view?.setPaused(on || !playing.value)
}
const clipOptions = computed(() => [
  ...clips.value.map((c, i) => ({ value: i, label: c.name || strings.unnamedClip(i + 1), aside: formatTime(c.duration, c.duration < 10) })),
  { value: -1, label: strings.noClip, divider: true },
])
const now = computed(() => formatTime(time.value, length.value < 10))
const all = computed(() => formatTime(length.value, length.value < 10))

/* ---------- the bar ---------- */
const facts = computed(() => {
  const i = info.value
  return {
    first: ball.value ? (i.textures ? strings.textures(i.textures) : formatSize(props.file.size)) : i.triangles === undefined ? '' : strings.triangles(i.triangles),
    extent: i.extent ? strings.extent(i.extent) : '',
    // Everything there is, for whoever asks.
    all: [
      i.triangles === undefined ? '' : strings.exactTriangles(i.triangles),
      i.vertices ? strings.vertices(i.vertices) : '',
      i.meshes ? strings.meshes(i.meshes) : '',
      i.materials ? strings.materials(i.materials) : '',
      i.textures ? strings.textures(i.textures) : '',
      i.bones ? strings.bones(i.bones) : '',
      i.extent ? strings.extent(i.extent) : '',
      formatSize(props.file.size),
    ].filter(Boolean).join('\n'),
  }
})
const lacking = computed(() => ({
  text: missing.value.some(m => m.startsWith('unity:')) ? strings.missingFiles(missing.value.length) : strings.missing(missing.value.length),
  all: missing.value.map(m => m.replace(/^unity:/, 'GUID ')).join('\n'),
}))
const shadingRows = computed<PluginMenuRow[]>(() => SHADINGS.map((s, i) => ({ label: strings.shadings[s], kbd: String(i + 1), checked: shading.value === s, onSelect: () => { shading.value = s } })))

function onKey(e: KeyboardEvent) {
  if (isPlayKey(e)) { if (!clips.value.length) return; togglePlay() }
  else if (e.target !== stage.value || e.ctrlKey || e.metaKey || e.altKey) return
  else if (e.key.toLowerCase() === 'f') view?.frame()
  else if (ball.value) return
  else if (e.key.toLowerCase() === 'g') grid.value = !grid.value
  else if (SHADINGS[Number(e.key) - 1]) shading.value = SHADINGS[Number(e.key) - 1]!
  else return
  e.preventDefault()
  e.stopPropagation()
}
</script>

<template>
  <div class="ab-kind" @keydown="onKey">
    <div ref="stage" class="ab-stage is-model" tabindex="0" role="group" :aria-label="strings.modelStage(file.name)" @pointerdown="stage?.focus({ preventScroll: true })">
      <div ref="canvas" class="ab-model__canvas" />
      <p v-if="missing.length" class="ab-model__missing m-cut" :title="lacking.all">{{ lacking.text }}</p>
    </div>
    <footer v-if="mode === 'page' && clips.length" class="ab-foot is-play">
      <component :is="IconButton" :label="playing && clip >= 0 ? strings.pause : strings.play" shortcut="Space" @click="togglePlay"><Icon :name="playing && clip >= 0 ? 'pause' : 'play'" /></component>
      <component :is="Select" class="ab-model__clip" :model-value="clip" :options="clipOptions" placement="top-start" row :label="strings.clip" @update:model-value="choose" />
      <Scrubber
        class="m-grow"
        :model-value="time"
        :max="length"
        :step="Math.max(length / 50, 0.02)"
        :disabled="clip < 0"
        :label="strings.position"
        :text="strings.positionOf(now, all)"
        @update:model-value="seek"
        @start="hold(true)"
        @end="hold(false)"
      />
      <span class="ab-foot__time tabular">{{ now }} / {{ all }}</span>
    </footer>
    <footer class="ab-foot">
      <span class="m-grow m-cut tabular" :title="facts.all">{{ mode === 'page' ? [facts.first, facts.extent].filter(Boolean).join(' · ') : facts.first }}</span>
      <component :is="IconButton" v-if="mode === 'side' && clips.length" :label="playing && clip >= 0 ? strings.pause : strings.play" shortcut="Space" @click="togglePlay"><Icon :name="playing && clip >= 0 ? 'pause' : 'play'" /></component>
      <component :is="Menu" v-if="!ball" :items="shadingRows" placement="top-end" :width="180" :label="strings.shading">
        <template #default="{ toggle, open: isOpen }">
          <component :is="Button" v-if="mode === 'page'" variant="ghost" size="sm" class="ab-foot__pick" aria-haspopup="menu" :aria-expanded="isOpen" :title="strings.shading" :aria-label="`${strings.shading}: ${strings.shadings[shading]}`" @click="toggle">
            {{ strings.shadings[shading] }}<Icon name="chevron-down" class="btn__chev" />
          </component>
          <component :is="IconButton" v-else :label="`${strings.shading}: ${strings.shadings[shading]}`" aria-haspopup="menu" :aria-expanded="isOpen" @click="toggle"><Icon name="contrast" /></component>
        </template>
      </component>
      <component :is="IconButton" v-if="!ball" :label="strings.grid" shortcut="G" :active="grid" @click="grid = !grid"><Icon name="grid-3x3" /></component>
      <component :is="IconButton" v-if="info.bones && !ball" :label="strings.skeleton" :active="skeleton" @click="skeleton = !skeleton"><Icon name="bone" /></component>
      <component :is="IconButton" :label="strings.turntable" :active="turning" @click="turning = !turning"><Icon name="rotate-3d" /></component>
      <component :is="IconButton" :label="strings.frame" shortcut="F" @click="view?.frame()"><Icon name="maximize" /></component>
    </footer>
  </div>
</template>

<style scoped>
.ab-model__canvas { position: absolute; inset: 0; }
.ab-model__missing { position: absolute; left: 16px; bottom: 12px; max-width: calc(100% - 32px); margin: 0; color: var(--fg-muted); font-size: var(--text-xs); line-height: var(--lh-xs); }
.ab-model__clip { flex: 0 1 200px; margin: 0 8px 0 4px; }
</style>
