<script setup lang="ts">
import type { Attachment } from '~/types/chat'
import { call } from '~/composables/useBackend'
import { openImage } from '~/utils/imageViewer'

/** Pictures of what was built, side by side, large enough to judge by. A click opens one in full. */
const props = defineProps<{ pictures: Attachment[] }>()
const { t } = useI18n()
/** The files themselves, by path: the small previews are too coarse here. */
const full = reactive<Record<string, string>>({})
watch(() => props.pictures.map(p => p.path).join('\n'), async () => {
  for (const p of props.pictures) {
    // Gone from this computer, or never here: the preview is all there is.
    const data = full[p.path] ? null : await call('attachment_read', { path: p.path }).catch(() => null)
    if (data) full[p.path] = `data:${p.mime || 'image/png'};base64,${data}`
  }
}, { immediate: true })
const srcOf = (p: Attachment) => full[p.path] ?? p.thumb
</script>

<template>
  <ul class="pi" :style="{ '--n': Math.min(Math.max(pictures.length, 2), 3) }">
    <li v-for="(p, i) in pictures" :key="p.id">
      <button type="button" :aria-label="t('chat.view', { name: p.name })" :title="p.name" @click="openImage(pictures, i)">
        <img v-if="srcOf(p)" :src="srcOf(p)" alt=""><span v-else class="m-cut m-small m-quiet">{{ p.name }}</span>
      </button>
    </li>
  </ul>
</template>

<style scoped>
.pi { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none; }
.pi button { display: grid; place-items: center; width: 100%; aspect-ratio: 16 / 9; border-radius: var(--radius-sm); background: var(--bg-hover); overflow: hidden; cursor: zoom-in; }
.pi button:focus-visible { border-radius: var(--radius-sm); }
.pi img { display: block; width: 100%; height: 100%; object-fit: cover; }
.pi span { max-width: 100%; padding: 0 8px; }
</style>
