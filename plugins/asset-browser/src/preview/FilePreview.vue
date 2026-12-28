<script setup lang="ts">
import { computed, onBeforeUnmount, provide, ref, shallowRef, watch, type Component } from 'vue'
import { SourceError, type Transfer } from '../data/source.ts'
import type { Info, Kind } from '../model.ts'
import { onGround } from '../shell/words.ts'
import { extension, formatSize } from '../ui/format.ts'
import { ASSET_HOST } from '../ui/host.ts'
import { listingOf } from '../unity/listings.ts'
import AudioPreview from './AudioPreview.vue'
import type { PreviewFile } from './file.ts'
import ImagePreview from './ImagePreview.vue'
import ModelPreview from './ModelPreview.vue'
import PackagePreview from './PackagePreview.vue'
import './preview.css'
import { strings } from './strings.ts'
import TextPreview from './TextPreview.vue'
import type { PreviewEvents, PreviewProps } from './types.ts'
import VideoPreview from './VideoPreview.vue'

/**
 * A file as it looks or sounds. Fetches it, shows how far that is, and hands it to the preview of its kind, which
 * stays while files of that kind are switched: what shows is replaced only when the next one is ready.
 */
const props = defineProps<PreviewProps>()
const emit = defineEmits<PreviewEvents>()
// eslint-disable-next-line vue/no-setup-props-reactivity-loss -- one host for as long as it is mounted
provide(ASSET_HOST, props.host)
const { Button } = props.host.components

/** Someone walking through a list with the arrow keys passes most files. */
const SETTLE = 120
/** What is ready sooner shows no progress, and the previous file stays until then. */
const LATE = 200
const MB = 1024 ** 2
/** Above this the side pane asks first. */
const LARGE = (kind: Kind) => (kind === 'model' ? 150 : 100) * MB
/** What every file of Unity's begins with when it is kept as text. */
const UNITY_TEXT = '%YAML'

const KINDS: Partial<Record<Kind, Component>> = { model: ModelPreview, material: ModelPreview, image: ImagePreview, audio: AudioPreview, video: VideoPreview, text: TextPreview, package: PackagePreview }

type State = 'loading' | 'ready' | 'large' | 'none' | 'failed'
const state = ref<State>('loading')
const message = ref('')
const file = shallowRef<PreviewFile | null>(null)
/** It takes long enough to say so. */
const late = ref(false)
const done = ref(0)
const total = ref(0)
/** All of it is here, and is being opened. */
const fetched = ref(false)
/** What the preview of the kind shows is what is wanted, or was until a moment ago. */
const showing = ref(false)
/** It has nothing to see in 3D (a prefab of scripts alone), but can be read. */
const readable = ref(false)
const asText = ref(false)
const as = computed<Kind>(() => (asText.value ? 'text' : props.kind))

let job: AbortController | null = null
let settle: ReturnType<typeof setTimeout> | undefined
let lateTimer: ReturnType<typeof setTimeout> | undefined
/** Wanted while its tab was not in front. */
let waiting = false

const key = computed(() => JSON.stringify([props.kind, props.name, props.version]))
const share = computed(() => (total.value > 0 ? Math.min(1, done.value / total.value) : 0))
const away = computed(() => !showing.value)
const asks = () => props.mode === 'side' && props.size > LARGE(props.kind)

function stop() {
  job?.abort()
  job = null
  clearTimeout(settle)
  clearTimeout(lateTimer)
  late.value = false
  waiting = false
}
function note(to: State, text = '') {
  stop()
  showing.value = false
  message.value = text
  state.value = to
}

function begin(wait = 0) {
  stop()
  if (!KINDS[as.value]) return note('none')
  if (asks()) return note('large')
  state.value = 'loading'
  // Another preview has nothing to hand over to.
  if (!file.value || KINDS[file.value.kind] !== KINDS[as.value]) showing.value = false
  if (!props.visible) { waiting = true; showing.value = false; return }
  if (wait) settle = setTimeout(() => void open(), wait)
  else void open()
}

async function list(name: string, size: number, t: Transfer) {
  if (props.pieces) return listingOf(props.pieces(), t)
  const blob = await props.load(t)
  return listingOf({ name, size, slice: async (at, length) => blob.slice(at, at + length) }, { signal: t.signal })
}

async function open() {
  stop()
  const now = (job = new AbortController())
  const { signal } = now
  const { name, size, neighbour } = props
  const kind = as.value
  state.value = 'loading'
  done.value = 0
  total.value = size
  fetched.value = readable.value = false
  lateTimer = setTimeout(() => { late.value = true; showing.value = false }, LATE)
  try {
    const t: Transfer = {
      signal,
      progress: (n, of) => {
        if (signal.aborted) return
        done.value = n
        if (of) total.value = of
      },
    }
    const listing = kind === 'package' ? await list(name, size, t) : undefined
    const blob = listing ? new Blob([]) : await props.load(t)
    if (signal.aborted) return
    fetched.value = true
    file.value = { name, kind, size, blob, listing, neighbour, signal }
  } catch (e) {
    if (signal.aborted) return
    props.host.log(`No preview of ${name}`, e)
    const text = (e instanceof Error && e.message) || strings.failed
    note('failed', text)
    if (kind === 'package' && e instanceof SourceError && e.kind === 'invalid') emit('info', { failed: text })
  }
}

function onReady(of: PreviewFile, info: Info | null) {
  if (of !== file.value || of.signal.aborted) return
  clearTimeout(lateTimer)
  late.value = false
  showing.value = true
  state.value = 'ready'
  if (info) emit('info', info)
}
function onFailed(of: PreviewFile, text: string, broken: boolean) {
  if (of !== file.value || of.signal.aborted) return
  note('failed', text)
  if (broken) emit('info', { failed: text })
  if (broken && onGround(of.kind)) {
    of.blob.slice(0, 16).text().then((start) => { if (of === file.value && state.value === 'failed') readable.value = start.startsWith(UNITY_TEXT) }, () => {})
  }
}

watch(key, () => {
  asText.value = false
  begin(SETTLE)
})
watch(() => props.mode, () => { if (state.value === 'large') begin() })
watch(() => props.visible, (on) => { if (on && waiting) begin() })
// The first file has nothing to wait for.
begin()
onBeforeUnmount(stop)

/** It was pressed, so it goes away under the focus: the keys stay in the preview. */
const root = ref<HTMLElement | null>(null)
function again() {
  root.value?.focus({ preventScroll: true })
  void open()
}
function read() {
  asText.value = true
  again()
}
</script>

<template>
  <div ref="root" class="ab-preview" tabindex="-1" :aria-busy="state === 'loading'">
    <component
      :is="KINDS[file.kind]"
      v-if="file && KINDS[file.kind] === KINDS[as]"
      :class="{ 'is-away': away }"
      :file="file"
      :mode="mode"
      :active="visible && !away"
      :importable="importable"
      @ready="onReady"
      @failed="onFailed"
      @import="emit('import')"
    />
    <div v-if="away" class="ab-kind">
      <div class="ab-stage ab-note" :class="{ 'is-model': onGround(as) }">
        <div v-if="state === 'loading' && late" class="ab-note__load">
          <span class="ab-note__line" role="progressbar" :aria-label="strings.loading" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(share * 100)">
            <span class="ab-note__done" :style="{ transform: `scaleX(${fetched ? 1 : share})` }" />
          </span>
          <span class="tabular">{{ fetched ? strings.opening : strings.loaded(formatSize(done), formatSize(total)) }}</span>
        </div>
        <template v-else-if="state === 'failed'">
          <p class="ab-note__text selectable" role="alert">{{ message }}</p>
          <div class="ab-note__do">
            <component :is="Button" v-if="readable" size="sm" @click="read">{{ strings.showText }}</component>
            <component :is="Button" size="sm" @click="again">{{ strings.retry }}</component>
          </div>
        </template>
        <template v-else-if="state === 'large'">
          <p class="ab-note__text">{{ strings.large(formatSize(size)) }}</p>
          <component :is="Button" size="sm" @click="again">{{ strings.loadPreview }}</component>
        </template>
        <p v-else-if="state === 'none'" class="ab-note__text">{{ strings.noPreview(extension(name)) }}</p>
      </div>
      <!-- The bar is there from the start, so the stage does not jump when the preview comes. -->
      <footer class="ab-foot"><span class="m-cut tabular">{{ formatSize(size) }}</span></footer>
    </div>
  </div>
</template>

<style scoped>
.ab-preview:focus { outline: none; }
.ab-note { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px; }
.ab-note__text { max-width: 44ch; margin: 0; color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); text-align: center; text-wrap: pretty; overflow-wrap: anywhere; }
.ab-note__do { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.ab-note__load { display: grid; justify-items: center; gap: 8px; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.ab-note__line { width: 160px; height: 2px; overflow: hidden; background: var(--line); }
.ab-note__done { display: block; height: 100%; background: var(--accent); transform-origin: left; transition: transform var(--dur-med) linear; }
@media (prefers-reduced-motion: reduce) { .ab-note__done { transition: none; } }
</style>
