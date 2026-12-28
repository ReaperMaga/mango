<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Info } from '../model.ts'
import { formatSize } from '../ui/format.ts'
import type { KindEvents, KindProps, PreviewFile } from './file.ts'
import { isPlayKey, usePlayer } from './player.ts'
import PlayerBar from './PlayerBar.vue'
import { strings } from './strings.ts'

/** A video, with the same bar as a sound. */
const props = defineProps<KindProps>()
const emit = defineEmits<KindEvents>()

const video = ref<HTMLVideoElement | null>(null)
const player = usePlayer(video, { gapless: false })
const info = ref<Info>({})
const about = computed(() => [info.value.width ? `${info.value.width} × ${info.value.height}` : '', formatSize(props.file.size)].filter(Boolean).join(' · '))
let url = ''

function open(file: PreviewFile) {
  const el = video.value
  if (!el || file.signal.aborted) return
  player.pause()
  const old = url
  url = URL.createObjectURL(file.blob)
  // The first frame is there with the data, not yet with the size.
  el.onloadeddata = () => {
    if (file.signal.aborted) return
    // Sound only: there is nothing to see, but it plays.
    info.value = { duration: Number.isFinite(el.duration) ? el.duration : undefined, width: el.videoWidth || undefined, height: el.videoHeight || undefined }
    player.opened(file, el.duration)
    emit('ready', file, info.value)
    if (player.auto.value && props.active) player.play()
  }
  // Which codecs there are is up to this computer: the file may be fine.
  el.onerror = () => { if (!file.signal.aborted) emit('failed', file, strings.badVideo, false) }
  el.src = url
  if (old) URL.revokeObjectURL(old)
}

onMounted(() => open(props.file))
watch(() => props.file, open)
watch(() => props.active, (on) => { if (!on) player.pause() })
onBeforeUnmount(() => {
  const el = video.value
  if (el) {
    el.onerror = el.onloadeddata = null
    el.pause()
    el.removeAttribute('src')
    el.load()
  }
  if (url) URL.revokeObjectURL(url)
})

function onKey(e: KeyboardEvent) {
  if (!isPlayKey(e)) return
  e.preventDefault()
  e.stopPropagation()
  player.toggle()
}
</script>

<template>
  <div class="ab-kind" @keydown="onKey">
    <div class="ab-stage ab-video" tabindex="0" :aria-label="file.name">
      <video ref="video" preload="auto" playsinline @click="player.toggle()" />
    </div>
    <PlayerBar :player="player" :mode="mode" line :about="about" />
  </div>
</template>

<style scoped>
.ab-video { display: grid; place-items: center; padding: 16px; }
.ab-video video { display: block; max-width: 100%; max-height: 100%; min-width: 0; min-height: 0; }
</style>
