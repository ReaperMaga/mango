<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Info } from '../model.ts'
import { resolveTokens, watchTheme } from '../ui/colors.ts'
import { formatSize, formatTime } from '../ui/format.ts'
import { useHost } from '../ui/host.ts'
import type { KindEvents, KindProps, PreviewFile } from './file.ts'
import { isPlayKey, usePlayer } from './player.ts'
import PlayerBar from './PlayerBar.vue'
import Scrubber from './Scrubber.vue'
import { strings } from './strings.ts'

/** A sound: its waveform, which is also where one seeks. The element plays at once; the waveform follows when it is decoded. */
const props = defineProps<KindProps>()
const emit = defineEmits<KindEvents>()
const host = useHost()

/** More than any window is wide in bars, so a resize only draws. */
const BUCKETS = 2048
const BAR = 2
const GAP = 1

const audio = ref<HTMLAudioElement | null>(null)
const player = usePlayer(audio, { gapless: true })
const { time, duration } = player
const info = ref<Info>({})
const about = computed(() => [
  info.value.sampleRate ? strings.rate(info.value.sampleRate) : '',
  info.value.channels ? strings.channelsOf(info.value.channels) : '',
  formatSize(props.file.size),
].filter(Boolean).join(' · '))

let url = ''
let peaks: Float32Array | null = null
const drop = () => { if (url) URL.revokeObjectURL(url); url = '' }

function open(file: PreviewFile) {
  const el = audio.value
  if (!el || file.signal.aborted) return
  player.pause()
  const old = url
  url = URL.createObjectURL(file.blob)
  el.onloadedmetadata = () => {
    if (file.signal.aborted) return
    peaks = null
    info.value = {}
    draw()
    player.opened(file, el.duration)
    emit('ready', file, null)
    if (player.auto.value && props.active) player.play()
    void look(file)
  }
  el.onerror = () => { if (!file.signal.aborted) emit('failed', file, strings.badAudio, false) }
  el.src = url
  if (old) URL.revokeObjectURL(old)
}

async function look(file: PreviewFile) {
  try {
    const found = await (await host.viewer()).peaks(file.blob, BUCKETS, file.signal)
    if (file.signal.aborted) return
    peaks = found.peaks
    info.value = found.info
    if (!duration.value && found.info.duration) duration.value = found.info.duration
    draw()
    emit('ready', file, { duration: duration.value, ...found.info })
  } catch (e) {
    // It plays without the picture of it.
    if (file.signal.aborted) return
    host.log(`No waveform of ${file.name}`, e)
    if (duration.value) emit('ready', file, { duration: duration.value })
  }
}

/* Two canvases with the same bars, the played ones on top and cut off at the position: moving on draws nothing. */
const wave = ref<HTMLElement | null>(null)
const rest = ref<HTMLCanvasElement | null>(null)
const played = ref<HTMLCanvasElement | null>(null)

function draw() {
  const box = wave.value
  if (!box || !rest.value || !played.value) return
  const width = box.clientWidth
  const height = box.clientHeight
  if (!width || !height) return
  const dpr = window.devicePixelRatio || 1
  const colors = resolveTokens({ rest: '--line-strong', played: '--accent' })
  const count = Math.max(1, Math.floor((width + GAP) / (BAR + GAP)))
  for (const [canvas, color] of [[rest.value, colors.rest], [played.value, colors.played]] as const) {
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    const c = canvas.getContext('2d')!
    c.fillStyle = color
    // On whole device pixels, or the bars differ in width.
    for (let i = 0; i < count; i++) {
      const x = Math.round((i * width * dpr) / count)
      let top = 0
      if (peaks) {
        const from = Math.floor((i * peaks.length) / count)
        const to = Math.max(from + 1, Math.floor(((i + 1) * peaks.length) / count))
        for (let p = from; p < to; p++) top = Math.max(top, peaks[p] ?? 0)
      }
      const h = Math.max(Math.round(dpr) * 2, Math.round(Math.min(1, top) * canvas.height))
      c.fillRect(x, Math.round((canvas.height - h) / 2), Math.max(1, Math.round(BAR * dpr)), h)
    }
  }
}

let unwatch = () => {}
const resized = new ResizeObserver(draw)
onMounted(() => {
  resized.observe(wave.value!)
  unwatch = watchTheme(draw)
  open(props.file)
})
watch(() => props.file, open)
watch(() => props.active, (on) => { if (!on) player.pause() })
onBeforeUnmount(() => {
  resized.disconnect()
  unwatch()
  const el = audio.value
  if (el) {
    el.onerror = el.onloadedmetadata = null
    el.pause()
    el.removeAttribute('src')
    el.load()
  }
  drop()
})

function onKey(e: KeyboardEvent) {
  if (!isPlayKey(e)) return
  e.preventDefault()
  e.stopPropagation()
  player.toggle()
}
const words = computed(() => strings.positionOf(formatTime(time.value, duration.value < 10), formatTime(duration.value, duration.value < 10)))
</script>

<template>
  <div class="ab-kind" @keydown="onKey">
    <audio ref="audio" preload="auto" />
    <div class="ab-stage ab-audio">
      <Scrubber
        v-slot="{ share }"
        class="ab-audio__seek"
        :model-value="time"
        :max="duration"
        :step="Math.max(duration / 50, 0.05)"
        :label="strings.position"
        :text="words"
        @update:model-value="player.seek"
        @start="player.hold"
        @end="player.release"
      >
        <span ref="wave" class="ab-audio__wave">
          <canvas ref="rest" aria-hidden="true" />
          <canvas ref="played" aria-hidden="true" :style="{ clipPath: `inset(0 ${(1 - share) * 100}% 0 0)` }" />
          <span class="ab-audio__at" :style="{ left: `${share * 100}%` }" />
        </span>
      </Scrubber>
    </div>
    <PlayerBar :player="player" :mode="mode" :about="about" />
  </div>
</template>

<style scoped>
.ab-audio { display: flex; align-items: center; padding: 24px 16px; }
.ab-audio__seek { flex: 1; height: 100%; }
.ab-audio__wave { position: relative; flex: 1; height: 100%; max-height: 240px; }
.ab-audio__wave canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.ab-audio__at { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--fg-muted); pointer-events: none; }
</style>
