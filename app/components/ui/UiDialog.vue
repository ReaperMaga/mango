<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { useOverlay } from '~/composables/useOverlay'
/**
 * Modal shell for short, focused tasks (new project, clone, setup): a raised island a step rounder than the
 * workspace's, with a title row, the body and the footer's buttons, no lines between them. Closes on Escape,
 * the close button and a scrim click unless `dismissible` is false (e.g. while something runs that closing
 * would cut off); traps nothing fancy — the dialog's own form owns focus. A tall body scrolls inside the panel.
 *
 * `islands`: a big dialog is a small window: its own ground, with the body laying out islands (`.island`) on
 * it, like the workspace (run configurations). The body then neither pads nor scrolls; its islands do.
 * The `note` slot sits at the footer's left: a quiet line or a "Don't ask again" box.
 */
const props = withDefaults(
  defineProps<{ open: boolean; title: string; width?: number; height?: number; dismissible?: boolean; islands?: boolean }>(),
  { width: 460, height: undefined, dismissible: true, islands: false },
)
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
/* The browsers' native pages would cover the dialog: they hide while it is open. */
useOverlay(() => props.open)

const panel = ref<HTMLElement | null>(null)
const titleId = useId()

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) {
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
  ;(panel.value?.querySelector<HTMLElement>('input:not([type="checkbox"]):not([type="radio"]), textarea, button[data-autofocus]') ?? panel.value)?.focus()
})

onMounted(() => window.addEventListener('keydown', onKey, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))
</script>

<template>
  <Teleport to="body">
    <Transition name="dlg">
      <div v-if="open" class="dlg" :class="{ 'dlg--islands': islands }" @mousedown.self="dismissible && emit('close')">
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
              size="sm"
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

<style scoped>
.dlg {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: start center;
  padding-top: 14vh;
  background: var(--scrim);
}
/* A big dialog sits in the middle: it is most of a window's height. */
.dlg--islands { place-items: center; padding-top: 0; }
.dlg__panel {
  display: flex;
  flex-direction: column;
  max-width: calc(100vw - 32px);
  max-height: calc(86vh - 24px);
  background: var(--bg-raised);
  border-radius: calc(var(--island-radius) + 4px);
  box-shadow: var(--shadow-pop), inset 0 0 0 1px var(--line);
  overflow: hidden;
}
/* Light: the edge goes outside, so the white panel does not paint over it. */
:root[data-theme='light'] .dlg__panel { box-shadow: var(--shadow-pop), 0 0 0 1px var(--line); }
.dlg__panel:focus-visible { outline: none; }
.dlg--islands .dlg__panel { max-height: calc(100vh - 48px); background: var(--bg-ground); }

.dlg__head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: var(--space-4) var(--space-3) var(--space-1) var(--space-5);
}
.dlg__head h2 {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 620;
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}
.dlg__close { margin-left: auto; }
.dlg--islands .dlg__head { padding: var(--space-3) 10px 10px 18px; }

.dlg__body {
  min-height: 0;
  overflow-y: auto;
  padding: var(--space-3) var(--space-5) var(--space-1);
}
.dlg__body:last-child { padding-bottom: var(--space-5); }
.dlg--islands .dlg__body {
  flex: 1;
  display: flex;
  overflow: hidden;
  padding: 0 var(--island-gap);
}
.dlg--islands .dlg__body:last-child { padding-bottom: var(--island-gap); }

.dlg__foot {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-2);
  padding: var(--space-4) var(--space-4) var(--space-4) var(--space-5);
}
.dlg--islands .dlg__foot { padding: 10px 10px 10px var(--space-4); }
.dlg__note {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  margin-right: auto;
  font-size: var(--text-xs);
  color: var(--fg-faint);
}

.dlg-enter-active, .dlg-leave-active { transition: opacity var(--dur-med) var(--ease-out); }
.dlg-enter-active .dlg__panel, .dlg-leave-active .dlg__panel { transition: transform var(--dur-med) var(--ease-out), opacity var(--dur-med) var(--ease-out); }
.dlg-enter-from, .dlg-leave-to { opacity: 0; }
.dlg-enter-from .dlg__panel, .dlg-leave-to .dlg__panel { transform: translateY(6px) scale(0.985); opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .dlg-enter-from .dlg__panel, .dlg-leave-to .dlg__panel { transform: none; }
}
</style>
