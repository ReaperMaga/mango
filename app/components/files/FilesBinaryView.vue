<script setup lang="ts">
import { Box, ExternalLink, File, FolderOpen, Globe, Image } from 'lucide-vue-next'
import { call } from '~/composables/useBackend'
import { fileManager, revealLocalFile } from '~/composables/useFileActions'
import { useFiles } from '~/stores/files'
import { useBrowser } from '~/stores/browser'
import { artworkPreview, canOpenInSystem, extOf, isArtwork } from '~/utils/fileOpeners'
import { isBrowserFile } from '~/utils/fileIcons'
import { isEnvPath } from '~/utils/envPath'
import { nameOf, parentOf } from '~/utils/fileOps'

/** One instance per tab id. No system app starts just because a tab appeared. */
const props = defineProps<{ root: string; file: string; size: string; tooLarge: boolean }>()
const { t } = useI18n()
const files = useFiles()
const { root, file } = props
const local = !isEnvPath(root)
const name = nameOf(file)
const dir = parentOf(file)
const art = isArtwork(file)
const blend = extOf(file) === 'blend'
const thumbnail = ref<string | null>(null)
const loading = ref(art)
const opening = ref(false)

const entries = computed(() => files.trees[root]?.dirs[dir]?.entries)
const render = computed(() => art && entries.value ? artworkPreview(file, entries.value) : null)

onMounted(async () => {
  if (!art) return
  const listing = entries.value ? null : files.loadDir(root, dir, false, false)
  if (local && blend) thumbnail.value = await call('fs_blend_thumbnail', { root, file }).catch(() => null)
  await listing
  loading.value = false
})

async function openExternal() {
  opening.value = true
  try {
    await files.openInSystemApp(root, file)
  } finally {
    opening.value = false
  }
}
</script>

<template>
  <div class="binary">
    <div class="binary__content">
      <img v-if="thumbnail" :src="'data:image/png;base64,' + thumbnail" :alt="t('files.markdown.label', { name })" draggable="false">
      <div v-else-if="loading && local && blend" class="binary__loading" aria-busy="true" :aria-label="t('files.editor.opening')" />
      <component :is="blend ? Box : File" v-else class="binary__icon" aria-hidden="true" />
      <h3 class="selectable" :title="name">{{ name }}</h3>
      <p v-if="art">
        {{ size }}<template v-if="thumbnail"> · {{ t('files.editor.savedPreview') }}</template>
        <template v-else-if="!loading && !render"> · {{ t('files.editor.noPreview') }}</template>
      </p>
      <p v-else>{{ tooLarge ? t('files.editor.tooLargeHint', { size }) : t('files.editor.binaryHint', { size }) }}</p>
      <p v-if="art && !loading && !render && !thumbnail" class="binary__hint selectable">
        {{ t('files.editor.previewHint', { name: name.slice(0, name.lastIndexOf('.')) + '.gif' }) }}
      </p>
      <div class="binary__actions">
        <UiButton v-if="local && canOpenInSystem(file)" variant="primary" :loading="opening" @click="openExternal">
          <ExternalLink aria-hidden="true" />{{ t('files.menu.openExternal') }}
        </UiButton>
        <UiButton v-if="render" :title="render" @click="files.openTab(root, render, true)">
          <Image aria-hidden="true" />{{ t('files.editor.previewImage', { type: extOf(render).toUpperCase() }) }}
        </UiButton>
        <UiButton v-if="local && isBrowserFile(file)" @click="useBrowser().openLocalFile(root, file)">
          <Globe aria-hidden="true" />{{ t('files.menu.openInBrowser') }}
        </UiButton>
        <UiButton v-if="local" variant="ghost" @click="revealLocalFile(root, file)">
          <FolderOpen aria-hidden="true" />{{ t(`files.showIn.${fileManager()}`) }}
        </UiButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.binary {
  position: absolute;
  inset: 0;
  display: flex;
  padding: var(--space-4);
  overflow: auto;
}
.binary__content {
  width: min(100%, 440px);
  margin: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: var(--space-1);
}
.binary img, .binary__loading {
  max-width: 100%;
  max-height: 32vh;
  border-radius: var(--radius-md);
  margin-bottom: var(--space-2);
}
.binary__loading { width: 128px; aspect-ratio: 1; background: var(--bg-hover); }
.binary__icon { width: 32px; height: 32px; stroke-width: 1.5; color: var(--fg-subtle); margin-bottom: var(--space-2); }
.binary h3 { margin: 0; max-width: 100%; overflow-wrap: anywhere; font-size: var(--text-md); font-weight: 600; }
.binary p { margin: 0; color: var(--fg-subtle); font-size: var(--text-sm); }
.binary__hint { max-width: 100%; overflow-wrap: anywhere; }
.binary__actions { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--space-2); margin-top: var(--space-3); }
.binary__actions .btn { max-width: 100%; white-space: normal; height: auto; min-height: 30px; overflow-wrap: anywhere; }
</style>
