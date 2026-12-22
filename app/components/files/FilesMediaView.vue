<script setup lang="ts">
import { formatSize } from '~/utils/attachments'

/**
 * A video or sound file open in a file tab: plays with the webview's own controls.
 * Video fits the pane; sound sits in a quiet card. The footer names the format's
 * facts (size, length, video dimensions), as the image viewer does.
 */
const props = defineProps<{
  src: string
  name: string
  kind: 'video' | 'audio'
  /** Bytes on disk. */
  size: number
}>()

const { t } = useI18n()

const failed = ref(false)
const duration = ref<number | null>(null)
const dimensions = ref<{ width: number, height: number } | null>(null)

watch(() => props.src, () => {
  failed.value = false
  duration.value = null
  dimensions.value = null
})

function onMeta(e: Event) {
  const el = e.target as HTMLMediaElement
  failed.value = false
  duration.value = Number.isFinite(el.duration) ? el.duration : null
  if (el instanceof HTMLVideoElement && el.videoWidth && el.videoHeight) {
    dimensions.value = { width: el.videoWidth, height: el.videoHeight }
  }
}

function clock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}
</script>

<template>
  <div class="mview">
    <div class="mview__stage">
      <p v-if="failed" class="mview__note">
        {{ kind === 'video' ? t('files.media.badVideo', { name }) : t('files.media.badAudio', { name }) }}
      </p>
      <video
        v-else-if="kind === 'video'"
        :key="src"
        class="mview__video"
        :src="src"
        controls
        preload="metadata"
        playsinline
        :aria-label="t('files.media.player', { name })"
        @loadedmetadata="onMeta"
        @error="failed = true"
      />
      <div v-else class="mview__audio">
          <audio
            :key="src"
            class="mview__audioEl"
            :src="src"
            controls
            preload="metadata"
            :aria-label="t('files.media.player', { name })"
            @loadedmetadata="onMeta"
            @error="failed = true"
          />
      </div>
    </div>
    <footer class="mview__bar">
      <span class="m-cut tabular">{{ [dimensions ? `${dimensions.width} × ${dimensions.height}` : '', duration !== null ? clock(duration) : '', formatSize(size)].filter(Boolean).join(' · ') }}</span>
    </footer>
  </div>
</template>

<style scoped>
.mview { position: absolute; inset: 0; display: flex; flex-direction: column; }
.mview__stage { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 0; padding: 24px; overflow: auto; background: var(--bg-inset); }
.mview__video { display: block; max-width: 100%; max-height: 100%; margin: auto; background: var(--bg-canvas); outline: 1px solid var(--line-soft); }
.mview__audio { width: min(460px, 100%); }
.mview__audioEl { display: block; width: 100%; height: 40px; }
.mview__note { margin: 0; color: var(--fg-muted); font-size: var(--text-sm); }
.mview__bar { flex: none; display: flex; align-items: center; gap: 2px; height: var(--h-bar); padding: 0 8px 0 16px; border-top: 1px solid var(--line-soft); color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
</style>
