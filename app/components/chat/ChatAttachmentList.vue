<script setup lang="ts">
import { FileText, X } from 'lucide-vue-next'
import type { Attachment } from '~/types/chat'
import { formatSize } from '~/utils/attachments'
import { openImage } from '~/utils/imageViewer'

const props = defineProps<{
  attachments: Attachment[]
  pending?: { key: number; name: string }[]
  removable?: boolean
}>()
defineEmits<{ remove: [id: string] }>()
const { t } = useI18n()

function viewAttachment(id: string) {
  const images = props.attachments.filter(a => a.thumb)
  openImage(images, images.findIndex(a => a.id === id))
}
</script>

<template>
  <ul class="al__files" :aria-label="t('chat.attachments')">
    <li
      v-for="a in attachments"
      :key="a.id"
      class="al__file"
      :class="{ 'al__file--image': a.thumb }"
      :title="`${a.name} · ${formatSize(a.size)}`"
    >
      <button v-if="a.thumb" type="button" class="al__thumb-btn" :aria-label="t('chat.view', { name: a.name })" @click="viewAttachment(a.id)">
        <img class="al__thumb" :src="a.thumb" alt="">
      </button>
      <template v-else>
        <FileText class="al__file-icon" aria-hidden="true" />
        <span class="al__file-meta">
          <span class="al__file-name">{{ a.name }}</span>
          <span class="al__file-size tabular">{{ formatSize(a.size) }}</span>
        </span>
      </template>
      <button v-if="removable" type="button" class="al__file-x" :aria-label="t('chat.composer.remove', { name: a.name })" @click="$emit('remove', a.id)">
        <X />
      </button>
    </li>
    <li v-for="p in pending" :key="p.key" class="al__file is-pending" :title="t('chat.composer.attachingName', { name: p.name })">
      <span class="al__spin" aria-hidden="true" />
      <span class="al__file-meta">
        <span class="al__file-name">{{ p.name }}</span>
        <span class="al__file-size">{{ t('chat.composer.attaching') }}</span>
      </span>
    </li>
  </ul>
</template>

<style scoped>
.al__files {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
  cursor: default;
}
.al__file {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 48px;
  max-width: min(220px, 100%);
  padding: 0 var(--space-3) 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-raised);
}
.al__file--image { width: 48px; padding: 0; overflow: hidden; background: var(--bg-inset); }
.al__thumb-btn { display: block; width: 100%; height: 100%; padding: 0; cursor: zoom-in; }
.al__thumb-btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; border-radius: var(--radius-md); }
.al__thumb { width: 100%; height: 100%; object-fit: cover; display: block; }
.al__file-icon { flex: none; width: 18px; height: 18px; stroke-width: 1.75; color: var(--fg-subtle); }
.al__file-meta { display: flex; flex-direction: column; min-width: 0; line-height: var(--leading-tight); }
.al__file-name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: var(--text-xs); font-weight: 540; color: var(--fg); }
.al__file-size { font-size: var(--text-2xs); color: var(--fg-subtle); }
.al__file.is-pending { color: var(--fg-subtle); }
.al__file.is-pending .al__file-name { color: var(--fg-muted); }
.al__file-x {
  position: absolute;
  top: 3px;
  right: 3px;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: var(--radius-pill);
  background: var(--bg-canvas);
  border: 1px solid var(--line);
  color: var(--fg-muted);
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.al__file-x svg { width: 11px; height: 11px; stroke-width: 2.25; }
.al__file:hover .al__file-x, .al__file-x:focus-visible { opacity: 1; }
.al__file-x:hover { color: var(--fg); }
.al__file-x:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }

.al__spin {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1.5px solid currentColor;
  border-right-color: transparent;
  animation: al-spin 0.7s linear infinite;
}
@keyframes al-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .al__spin { animation: none; }
  .al__file-x { transition: none; }
}
</style>
