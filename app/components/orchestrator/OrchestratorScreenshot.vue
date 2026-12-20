<script setup lang="ts">
import type { ReportScreenshot } from '~/types/orchestration'
import { chatImage } from '~/utils/chatImages'
import { openImage } from '~/utils/imageViewer'

const props = defineProps<{ shot: ReportScreenshot; base: string; title: string; beforeFixes?: boolean }>()
const { t } = useI18n()
const image = computed(() => props.shot.file && chatImage(props.shot.file.path, props.base))
const caption = computed(() => props.shot.caption || props.title)
const broken = ref(false)
watch(() => props.shot.file?.path, () => { broken.value = false })

function enlarge() {
  const file = props.shot.file
  if (file && image.value?.status === 'ready') {
    openImage([{ ...file, name: caption.value, mime: image.value.mime, thumb: image.value.url }])
  }
}
</script>

<template>
  <figure>
    <button v-if="!broken && image?.status === 'ready'" type="button" :aria-label="t('chat.markdown.openPicture', { name: caption })" @click="enlarge">
      <img :src="image.url" :alt="caption" @error="broken = true">
    </button>
    <figcaption v-if="image?.status === 'loading'" role="status">{{ t('orchestrator.overview.loadingShot') }}</figcaption>
    <figcaption v-else-if="broken || image?.status !== 'ready'">{{ t('orchestrator.overview.missingShot') }}</figcaption>
    <figcaption v-else class="selectable">
      {{ caption }}
      <span v-if="beforeFixes"> · {{ t('orchestrator.overview.beforeFixes') }}</span>
    </figcaption>
  </figure>
</template>

<style scoped>
figure { margin: var(--space-1) 0; min-width: 0; overflow-wrap: anywhere; }
button { display: block; max-width: 100%; border-radius: var(--radius-md); cursor: zoom-in; overflow: hidden; }
button:hover { outline: 1px solid var(--line-strong); }
img { display: block; max-width: 100%; max-height: 32vh; object-fit: contain; }
figcaption { padding-top: var(--space-1); font-size: var(--text-xs); color: var(--fg-subtle); }
</style>
