<script setup lang="ts">
import { ChevronLeft, ChevronRight, X } from 'lucide-vue-next'
import { call } from '~/composables/useBackend'
import { closeImage, imageViewer } from '~/utils/imageViewer'
import { formatSize } from '~/utils/attachments'
import { useOverlay } from '~/composables/useOverlay'

const { t } = useI18n()

/**
 * Full-size view of an attached or agent-produced image. Opens on the small preview
 * at once and swaps in the full picture from the attachment store when it arrives.
 * Escape or a click outside closes; arrow keys step through the set.
 */
const current = computed(() => imageViewer.images[imageViewer.index] ?? null)
useOverlay(() => imageViewer.open && !!current.value)
const full = ref<Record<string, string>>({})
const failed = ref(false)
const panel = ref<HTMLElement | null>(null)
let returnFocus: HTMLElement | null = null

const src = computed(() => {
  const a = current.value
  return a ? full.value[a.path] ?? a.thumb ?? '' : ''
})

// Opening counts too: closing drops the full pictures, and the same one opened again leaves `current` as it was.
watch([current, () => imageViewer.open] as const, async ([a, open]) => {
  failed.value = false
  if (!open || !a || full.value[a.path]) return
  try {
    const data = await call('attachment_read', { path: a.path })
    full.value = { ...full.value, [a.path]: `data:${a.mime || 'image/png'};base64,${data}` }
  } catch {
    // Gone from disk (or never stored): the preview is all there is.
    failed.value = !a.thumb
  }
}, { immediate: true })

watch(() => imageViewer.open, async (open) => {
  if (open) {
    returnFocus = document.activeElement as HTMLElement | null
    await nextTick()
    panel.value?.focus()
  } else {
    full.value = {}
    returnFocus?.focus?.()
    returnFocus = null
  }
})

function step(by: number) {
  const n = imageViewer.images.length
  if (n > 1) imageViewer.index = (imageViewer.index + by + n) % n
}

function onKey(e: KeyboardEvent) {
  if (!imageViewer.open) return
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeImage() }
  else if (e.key === 'ArrowRight') { e.preventDefault(); step(1) }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1) }
}
onMounted(() => window.addEventListener('keydown', onKey, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))
</script>

<template>
  <Teleport to="body">
    <Transition name="iv">
      <div v-if="imageViewer.open && current" class="iv" @mousedown.self="closeImage()">
        <figure
          ref="panel"
          class="iv__fig"
          role="dialog"
          aria-modal="true"
          :aria-label="current.name"
          tabindex="-1"
          @mousedown.self="closeImage()"
        >
          <img v-if="src" class="iv__img" :src="src" :alt="current.name">
          <p v-else-if="failed" class="iv__missing">{{ t('shell.image.gone') }}</p>
          <figcaption class="iv__cap">
            <span class="iv__name" :title="current.path">{{ current.name }}</span>
            <span v-if="current.size" class="iv__meta tabular">{{ formatSize(current.size) }}</span>
            <span v-if="imageViewer.images.length > 1" class="iv__meta tabular">{{ imageViewer.index + 1 }} / {{ imageViewer.images.length }}</span>
          </figcaption>
        </figure>
        <template v-if="imageViewer.images.length > 1">
          <UiIconButton class="iv__b iv__b--prev" :label="t('shell.image.previous')" shortcut="←" @click="step(-1)"><ChevronLeft /></UiIconButton>
          <UiIconButton class="iv__b iv__b--next" :label="t('shell.image.next')" shortcut="→" @click="step(1)"><ChevronRight /></UiIconButton>
        </template>
        <UiIconButton class="iv__b iv__b--close" :label="t('common.actions.close')" shortcut="Esc" @click="closeImage()"><X /></UiIconButton>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.iv { position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; padding: 48px 56px; background: var(--bg-canvas); }
.iv__fig { display: flex; flex-direction: column; align-items: center; gap: 12px; max-width: 100%; max-height: 100%; margin: 0; outline: none; }
.iv__img { display: block; min-width: 0; min-height: 0; max-width: 100%; max-height: calc(100vh - 136px); object-fit: contain; border: 1px solid var(--line); border-radius: var(--radius-lg); background: var(--bg-inset); }
.iv__missing { margin: 0; color: var(--fg-muted); }
.iv__cap { display: flex; align-items: baseline; gap: 12px; max-width: 100%; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.iv__name { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--fg); }
.iv__meta { flex: none; }
.iv__b { position: absolute; }
.iv__b--close { top: 12px; right: 16px; }
.iv__b--prev { top: calc(50% - 14px); left: 16px; }
.iv__b--next { top: calc(50% - 14px); right: 16px; }
.iv-enter-active, .iv-leave-active { transition: opacity var(--dur-fast) var(--ease-out); }
.iv-enter-from, .iv-leave-to { opacity: 0; }
</style>
