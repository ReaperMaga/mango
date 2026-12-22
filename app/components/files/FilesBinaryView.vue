<script setup lang="ts">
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
      <h3 class="m-name selectable" :title="name">{{ name }}</h3>
      <p v-if="art">
        {{ size }}<template v-if="thumbnail"> · {{ t('files.editor.savedPreview') }}</template>
        <template v-else-if="!loading && !render"> · {{ t('files.editor.noPreview') }}</template>
      </p>
      <p v-else>{{ tooLarge ? t('files.editor.tooLargeHint', { size }) : t('files.editor.binaryHint', { size }) }}</p>
      <p v-if="art && !loading && !render && !thumbnail" class="binary__hint selectable">
        {{ t('files.editor.previewHint', { name: name.slice(0, name.lastIndexOf('.')) + '.gif' }) }}
      </p>
      <div class="binary__actions m-acts">
        <UiButton v-if="local && canOpenInSystem(file)" variant="primary" :loading="opening" @click="openExternal">
          {{ t('files.menu.openExternal') }}
        </UiButton>
        <UiButton v-if="render" :title="render" @click="files.openTab(root, render, true)">
          {{ t('files.editor.previewImage', { type: extOf(render).toUpperCase() }) }}
        </UiButton>
        <UiButton v-if="local && isBrowserFile(file)" @click="useBrowser().openLocalFile(root, file)">
          {{ t('files.menu.openInBrowser') }}
        </UiButton>
        <UiButton v-if="local" variant="ghost" @click="revealLocalFile(root, file)">
          {{ t(`files.showIn.${fileManager()}`) }}
        </UiButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.binary { position: absolute; inset: 0; padding: 12px 16px; overflow: auto; }
.binary__content { display: grid; justify-items: start; gap: 4px; max-width: 560px; font-size: var(--text-sm); line-height: var(--lh-sm); overflow-wrap: anywhere; }
.binary img, .binary__loading { max-width: 100%; max-height: 32vh; margin-bottom: 8px; border-radius: var(--radius-sm); }
.binary__loading { width: 128px; aspect-ratio: 1; background: var(--bg-hover); }
.binary h3 { margin: 0; max-width: 100%; font-size: inherit; }
.binary p { margin: 0; color: var(--fg-muted); }
.binary__actions { flex-wrap: wrap; margin-top: 8px; }
</style>
