<script setup lang="ts">
import { Music } from 'lucide-vue-next'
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
    <div class="mview__stage" :class="`mview__stage--${kind}`">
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
        <Music class="mview__glyph" aria-hidden="true" />
        <div class="mview__audioInfo">
          <span class="mview__audioName" :title="name">{{ name }}</span>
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
    </div>
    <footer class="mview__bar">
      <span v-if="dimensions" class="mview__meta tabular">{{ dimensions.width }} × {{ dimensions.height }}</span>
      <span v-if="duration !== null" class="mview__meta tabular">{{ clock(duration) }}</span>
      <span class="mview__meta tabular">{{ formatSize(size) }}</span>
    </footer>
  </div>
</template>

<style scoped>
.mview { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--bg-inset); }
.mview__stage {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: auto;
  padding: var(--space-6);
}
.mview__stage--video { align-items: center; justify-content: center; }
.mview__stage--audio { align-items: center; justify-content: center; }
.mview__video {
  display: block;
  max-width: 100%;
  max-height: 100%;
  margin: auto;
  background: var(--bg-canvas);
  box-shadow: 0 0 0 1px var(--line-soft);
}
.mview__audio {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: min(460px, 100%);
  padding: var(--space-4);
  border-radius: var(--radius-md);
  background: var(--bg-canvas);
  box-shadow: 0 0 0 1px var(--line-soft);
}
.mview__glyph { flex: none; width: 28px; height: 28px; stroke-width: 1.6; color: var(--fg-subtle); }
.mview__audioInfo { flex: 1; min-width: 0; display: grid; gap: var(--space-2); }
.mview__audioName {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-sm);
  font-weight: 560;
  color: var(--fg);
}
.mview__audioEl { display: block; width: 100%; height: 34px; }
.mview__note { margin: auto; font-size: var(--text-sm); color: var(--fg-subtle); text-align: center; }

.mview__bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--space-1);
  height: 32px;
  padding: 0 var(--space-4);
  border-top: 1px solid var(--line-soft);
  background: var(--bg-canvas);
}
.mview__meta { font-size: var(--text-xs); color: var(--fg-subtle); }
.mview__meta + .mview__meta::before { content: '·'; margin: 0 var(--space-2) 0 var(--space-1); color: var(--fg-faint); }
</style>
