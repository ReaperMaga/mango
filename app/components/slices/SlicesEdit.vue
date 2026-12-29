<script setup lang="ts">
/**
 * A line of the plan that is changed where it stands: a click opens its fields in its place, and leaving them keeps
 * what was written. Enter keeps it too, Escape does not.
 */
const props = defineProps<{ open: boolean; label: string; /** Only to read for now. */ fixed?: boolean }>()
const emit = defineEmits<{ open: []; keep: []; cancel: [] }>()
const root = ref<HTMLElement | null>(null)
const row = ref<HTMLElement | null>(null)

watch(() => props.open, async (open, was) => {
  await nextTick()
  if (open) {
    root.value?.querySelector<HTMLElement>('textarea, input')?.focus({ preventScroll: true })
    // All of its fields, not only the first one.
    root.value?.scrollIntoView({ block: 'nearest' })
  } else if (was && (!document.activeElement || document.activeElement === document.body)) row.value?.focus()
}, { immediate: true })

/** A menu of one of its fields floats over the page: going there is not leaving. */
const within = (el: EventTarget | null) => el instanceof Element && (root.value?.contains(el) || !!el.closest('.pop'))
function out(e: FocusEvent) {
  // Another window took the keyboard, or what had it is gone: nobody left.
  if (props.open && document.hasFocus() && e.relatedTarget && !within(e.relatedTarget)) emit('keep')
}
/** A press on what cannot have the keyboard leaves it as well. */
function press(e: PointerEvent) { if (!within(e.target)) emit('keep') }
watch(() => props.open, (open) => {
  if (open) document.addEventListener('pointerdown', press, true)
  else document.removeEventListener('pointerdown', press, true)
}, { immediate: true })
onBeforeUnmount(() => document.removeEventListener('pointerdown', press, true))
function key(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Escape') emit('cancel')
  else if (e.key === 'Enter' && !e.shiftKey && (e.target instanceof HTMLInputElement || (e.target instanceof HTMLTextAreaElement && e.target.hasAttribute('data-line')))) emit('keep')
  else return
  e.preventDefault()
  e.stopPropagation()
}
</script>

<template>
  <div v-if="open" ref="root" class="se is-open" data-own-escape role="group" :aria-label="label" @focusout="out" @keydown="key"><slot name="fields" /></div>
  <component :is="fixed ? 'div' : 'button'" v-else ref="row" :type="fixed ? undefined : 'button'" class="se" :title="fixed ? undefined : label" @click="!fixed && emit('open')"><slot /></component>
</template>

<style scoped>
.se { display: grid; grid-template-columns: minmax(0, 1fr); width: calc(100% - 24px); min-height: var(--h-ctl); margin: 0 12px; padding: 6px 12px; border-radius: var(--radius-sm); text-align: left; }
button.se:hover { background: var(--bg-hover); }
button.se:focus-visible { border-radius: var(--radius-sm); }
.se.is-open { gap: 8px; margin-block: 4px; padding: 12px; background: var(--bg-inset); }
</style>
