<script setup lang="ts">
import type { LoadedMedia } from '~/composables/useMediaFile'
import FilesImageView from '~/components/files/FilesImageView.vue'
import FilesMediaView from '~/components/files/FilesMediaView.vue'

/** A diff pane's picture, video or sound file, as it is in the working copy or in a commit. */
defineProps<{ item: LoadedMedia | null; loading: boolean; error: string | null; name: string }>()
defineEmits<{ retry: [] }>()

const { t } = useI18n()
</script>

<template>
  <p v-if="loading && !item" class="gpm__note m-quiet" aria-busy="true">{{ t('files.editor.opening') }}</p>
  <div v-else-if="error && !item" class="gpm__note" role="alert">
    <p>{{ t('git.diff.couldNotShow', { name }) }}</p>
    <p class="m-second selectable">{{ error }}</p>
    <UiButton size="sm" @click="$emit('retry')">{{ t('common.actions.retry') }}</UiButton>
  </div>
  <FilesImageView
    v-else-if="item && (item.kind === 'raster' || item.kind === 'svg')"
    :src="item.src"
    :name="name"
    :size="item.size"
    :vector="item.vector"
    :intrinsic="item.intrinsic"
  />
  <FilesMediaView
    v-else-if="item && (item.kind === 'video' || item.kind === 'audio')"
    :src="item.src"
    :name="name"
    :kind="item.kind"
    :size="item.size"
  />
</template>

<style scoped>
.gpm__note { display: grid; justify-items: start; gap: 4px; max-width: 480px; padding: 12px 16px; font-size: var(--text-sm); line-height: var(--lh-sm); overflow-wrap: anywhere; }
.gpm__note p, p.gpm__note { margin: 0; }
.gpm__note .btn { margin-top: 8px; }
</style>
