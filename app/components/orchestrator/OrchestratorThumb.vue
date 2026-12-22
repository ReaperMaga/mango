<script setup lang="ts">
import type { Orchestration } from '~/types/orchestration'
import type { Capture } from '~/utils/runWorkspace'
import { chatImage } from '~/utils/chatImages'

/** A picture the run took, always in the same frame. Read through `chat_image` like every picture an agent names. */
const props = defineProps<{ run: Orchestration; shot: Capture; small?: boolean; /** Inside another button: a click target of its own without being one. */ nested?: boolean }>()
const emit = defineEmits<{ open: [] }>()
const { t } = useI18n()
const image = computed(() => {
  const file = props.shot.file
  if (!file) return null
  if (props.small && file.thumb?.startsWith('data:image/')) return file.thumb
  const state = chatImage(file.path, props.run.projectPath)
  return state.status === 'ready' ? state.url : file.thumb?.startsWith('data:image/') ? file.thumb : null
})
function open(e: Event) {
  e.stopPropagation()
  e.preventDefault()
  emit('open')
}
</script>

<template>
  <component
    :is="nested ? 'span' : 'button'"
    class="thumb"
    :class="{ 'thumb--s': small }"
    :type="nested ? undefined : 'button'"
    :aria-hidden="nested || undefined"
    :title="shot.title"
    :aria-label="nested ? undefined : t('teamUI.openPicture', { name: shot.title })"
    @click="open"
  >
    <img v-if="image" :src="image" alt="" draggable="false">
    <span v-else class="thumb__none m-small">{{ shot.file ? t('orchestrator.overview.loadingShot') : t('orchestrator.overview.missingShot') }}</span>
  </component>
</template>

<style scoped>
.thumb { display: block; min-width: 0; aspect-ratio: 16 / 10; border: 1px solid var(--line); border-radius: var(--radius-sm); overflow: hidden; background: var(--bg-inset); cursor: pointer; transition: border-color var(--dur-fast) var(--ease-out); }
.thumb:hover { border-color: var(--fg-subtle); }
.thumb img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top; }
.thumb__none { display: grid; place-items: center; height: 100%; padding: 4px; color: var(--fg-subtle); text-align: center; }
.thumb--s { flex: none; width: 40px; height: 26px; aspect-ratio: auto; border-radius: var(--radius-xs); }
.thumb--s .thumb__none { font-size: 0; }
</style>
