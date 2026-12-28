<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { useOverlay } from '~/composables/useOverlay'
/**
 * Modal shell for a short, focused task: a title row, the body on the 24px edge with 16px between its fields, and a
 * footer whose buttons sit at its right. Closes on Escape, the close button and a scrim click unless `dismissible`
 * is false (e.g. while something runs that closing would cut off); the dialog's own form owns focus. A tall body
 * scrolls inside. `flush`: the body has no padding of its own and does not scroll (two columns, a picture).
 * The `note` slot sits at the footer's left: a quiet line or a "Don't ask again" box.
 */
const props = withDefaults(
  defineProps<{ open: boolean; title: string; width?: number; height?: number; dismissible?: boolean; flush?: boolean; islands?: boolean; front?: boolean }>(),
  { width: 480, height: undefined, dismissible: true, flush: false, islands: false, front: false },
)
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
/* The browsers' native pages would cover the dialog: they hide while it is open. */
useOverlay(() => props.open)

const panel = ref<HTMLElement | null>(null)
const titleId = useId()

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) {
    // A confirmation can open over the dialog that asked for it.
    if (!props.front && document.querySelector('.dlg--front')) return
    // In an embedded terminal Escape belongs to the program; a popup over the dialog that says so closes itself first.
    if ((e.target as HTMLElement | null)?.closest?.('.xterm, [data-own-escape]')) return
    e.stopPropagation()
    if (props.dismissible) emit('close')
  }
}

watch(() => props.open, async (open) => {
  if (!open) return
  await nextTick()
  // Land inside the dialog even when it has nothing to type into yet (a box to tick is not where typing starts).
  ;(panel.value?.querySelector<HTMLElement>('input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), textarea, button[data-autofocus]') ?? panel.value)?.focus()
})

onMounted(() => window.addEventListener('keydown', onKey, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))
</script>

<template>
  <Teleport to="body">
    <Transition name="dlg">
      <div v-if="open" class="dlg" :class="{ 'dlg--front': front, 'dlg--flush': flush || islands }" @mousedown.self="dismissible && emit('close')">
        <section
          ref="panel"
          class="dlg__panel"
          tabindex="-1"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          :style="{ width: `${width}px`, height: height ? `${height}px` : undefined }"
        >
          <header class="dlg__head">
            <h2 :id="titleId">{{ title }}</h2>
            <UiIconButton
              v-if="dismissible"
              class="dlg__close"
              :label="t('common.actions.close')"
              shortcut="Esc"
              @click="emit('close')"
            >
              <X />
            </UiIconButton>
          </header>
          <div class="dlg__body">
            <slot />
          </div>
          <footer v-if="$slots.footer || $slots.note" class="dlg__foot">
            <div v-if="$slots.note" class="dlg__note"><slot name="note" /></div>
            <slot name="footer" />
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style>
.dlg { position: fixed; inset: 0; z-index: 60; display: grid; place-items: start center; padding-top: 10vh; background: var(--scrim); }
.dlg--front { z-index: 61; }
.dlg--flush { place-items: center; padding-top: 0; }
.dlg__panel { display: flex; flex-direction: column; max-width: calc(100vw - 32px); max-height: 84vh; background: var(--bg-raised); border: 1px solid var(--line); border-radius: var(--radius-lg); box-shadow: var(--shadow-pop); overflow: hidden; }
.dlg__panel:focus-visible { outline: none; border-radius: var(--radius-lg); }
.dlg--flush .dlg__panel { max-height: calc(100vh - 48px); }
.dlg__head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 56px; padding: 0 17px 0 23px; }
.dlg__head h2 { min-width: 0; margin: 0; font-size: var(--text-lg); line-height: var(--lh-sm); font-weight: var(--strong); overflow-wrap: anywhere; }
.dlg__body { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 16px; min-height: 0; padding: 0 23px 20px; overflow-y: auto; }
.dlg__body > * { margin: 0; min-width: 0; }
.dlg--flush .dlg__body { display: flex; flex: 1; padding: 0; border-top: 1px solid var(--line-soft); overflow: hidden; }
.dlg__foot { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 11px; border-top: 1px solid var(--line-soft); }
.dlg__note { display: flex; align-items: center; gap: 8px; min-width: 0; margin-right: auto; padding-left: 12px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.dlg-enter-active, .dlg-leave-active { transition: opacity var(--dur-med) var(--ease-out); }
.dlg-enter-active .dlg__panel, .dlg-leave-active .dlg__panel { transition: transform var(--dur-med) var(--ease-out), opacity var(--dur-med) var(--ease-out); }
.dlg-enter-from, .dlg-leave-to { opacity: 0; }
.dlg-enter-from .dlg__panel, .dlg-leave-to .dlg__panel { transform: translateY(6px); opacity: 0; }
@media (prefers-reduced-motion: reduce) { .dlg-enter-from .dlg__panel, .dlg-leave-to .dlg__panel { transform: none; } }
</style>
