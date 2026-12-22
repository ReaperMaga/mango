<script setup lang="ts">
import { FileText, X } from 'lucide-vue-next'
import type { Attachment } from '~/types/chat'
import { formatSize } from '~/utils/attachments'
import { openImage } from '~/utils/imageViewer'

/** Attached files and pictures, each the same chip (a picture shows itself and opens large); `pending` ones are on their way. */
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
  <ul class="al" :aria-label="t('chat.attachments')">
    <li v-for="a in attachments" :key="a.id" :class="{ 'has-thumb': a.thumb }" :title="`${a.name} · ${formatSize(a.size)}${a.path ? `\n${a.path}` : ''}`">
      <button v-if="a.thumb" type="button" class="al__open" :aria-label="t('chat.view', { name: a.name })" @click="viewAttachment(a.id)">
        <img :src="a.thumb" alt=""><span class="m-cut">{{ a.name }}</span>
      </button>
      <template v-else><FileText aria-hidden="true" /><span class="m-cut">{{ a.name }}</span></template>
      <UiIconButton v-if="removable" size="sm" :label="t('chat.composer.remove', { name: a.name })" @click="$emit('remove', a.id)"><X /></UiIconButton>
    </li>
    <li v-for="p in pending" :key="p.key" class="m-quiet" :title="t('chat.composer.attachingName', { name: p.name })">
      <span class="btn__spin" aria-hidden="true" /><span class="m-cut">{{ p.name }}</span>
    </li>
  </ul>
</template>

<style scoped>
.al { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
.al li { display: flex; align-items: center; gap: 8px; height: var(--h-ctl); max-width: min(280px, 100%); padding: 0 9px 0 7px; border: 1px solid var(--line); border-radius: var(--radius-sm); font-size: var(--text-sm); line-height: var(--lh-sm); }
.al li.has-thumb { padding-left: 2px; }
.al svg { flex: none; width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.al__open { display: flex; align-items: center; gap: 8px; min-width: 0; text-align: left; border-radius: var(--radius-xs); cursor: zoom-in; }
.al img { flex: none; width: 40px; height: 26px; border-radius: var(--radius-xs); object-fit: cover; }
.al .icon-btn { margin-right: -6px; }
</style>
