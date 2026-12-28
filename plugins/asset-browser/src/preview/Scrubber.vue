<script setup lang="ts">
import { computed, ref } from 'vue'

/**
 * A position on a line, set with the pointer or the keys: time and volume. Mango has no control for it.
 * The slot replaces the line (a waveform) and gets the share that is done, 0 to 1.
 */
const props = withDefaults(defineProps<{
  modelValue: number
  max: number
  label: string
  /** The value in words, for screen readers. */
  text: string
  /** What an arrow key moves by. */
  step: number
  disabled?: boolean
  /** Gray: a setting, not how far something is. */
  quiet?: boolean
}>(), { disabled: false, quiet: false })
const emit = defineEmits<{
  'update:modelValue': [value: number]
  /** The pointer went down on it, and up again. */
  start: []
  end: []
}>()

const el = ref<HTMLElement | null>(null)
let pointer: number | null = null
const held = ref(false)
const share = computed(() => (props.max > 0 ? Math.min(1, Math.max(0, props.modelValue / props.max)) : 0))

const set = (value: number) => emit('update:modelValue', Math.min(props.max, Math.max(0, value)))
function follow(e: PointerEvent) {
  const box = el.value!.getBoundingClientRect()
  if (box.width) set(((e.clientX - box.left) / box.width) * props.max)
}
function down(e: PointerEvent) {
  if (e.button || props.disabled || props.max <= 0) return
  pointer = e.pointerId
  held.value = true
  el.value!.setPointerCapture(e.pointerId)
  emit('start')
  follow(e)
}
const move = (e: PointerEvent) => { if (e.pointerId === pointer) follow(e) }
function up(e: PointerEvent) {
  if (e.pointerId !== pointer) return
  pointer = null
  held.value = false
  emit('end')
}
function key(e: KeyboardEvent) {
  if (props.disabled || e.ctrlKey || e.metaKey || e.altKey) return
  const to = {
    ArrowRight: props.modelValue + props.step,
    ArrowUp: props.modelValue + props.step,
    ArrowLeft: props.modelValue - props.step,
    ArrowDown: props.modelValue - props.step,
    PageUp: props.modelValue + props.max / 10,
    PageDown: props.modelValue - props.max / 10,
    Home: 0,
    End: props.max,
  }[e.key]
  if (to === undefined) return
  e.preventDefault()
  // The list beside it moves with the same keys.
  e.stopPropagation()
  set(to)
}
</script>

<template>
  <div
    ref="el"
    class="ab-scrub"
    :class="{ 'is-held': held, 'is-off': disabled, 'is-quiet': quiet }"
    role="slider"
    :tabindex="disabled ? -1 : 0"
    :aria-label="label"
    aria-valuemin="0"
    :aria-valuemax="max"
    :aria-valuenow="modelValue"
    :aria-valuetext="text"
    :aria-disabled="disabled || undefined"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
    @lostpointercapture="up"
    @keydown="key"
  >
    <slot :share="share">
      <span class="ab-scrub__line"><span class="ab-scrub__done" :style="{ width: `${share * 100}%` }" /></span>
      <span class="ab-scrub__grip" :style="{ left: `${share * 100}%` }" />
    </slot>
  </div>
</template>

<style scoped>
.ab-scrub { position: relative; display: flex; align-items: center; min-width: 0; height: var(--h-row); cursor: pointer; touch-action: none; }
.ab-scrub.is-off { cursor: default; opacity: 0.45; }
.ab-scrub:focus-visible { border-radius: var(--radius-xs); outline-offset: 2px; }
.ab-scrub__line { flex: 1; height: 4px; overflow: hidden; border-radius: 2px; background: var(--line); }
.ab-scrub__done { display: block; height: 100%; background: var(--accent); }
.ab-scrub.is-quiet .ab-scrub__done { background: var(--fg-subtle); }
.ab-scrub__grip { position: absolute; top: 50%; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; background: var(--fg); opacity: 0; transition: opacity var(--dur-fast) var(--ease-out); pointer-events: none; }
.ab-scrub:hover:not(.is-off) .ab-scrub__grip, .ab-scrub.is-held .ab-scrub__grip, .ab-scrub:focus-visible .ab-scrub__grip { opacity: 1; }
/* Nothing hovers here. */
@media (hover: none) { .ab-scrub:not(.is-off) .ab-scrub__grip { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .ab-scrub__grip { transition: none; } }
</style>
