<script setup lang="ts" generic="T = unknown">
import { Check, Minus } from 'lucide-vue-next'

/**
 * A box to tick: one of its own (`v-model` on a boolean) or one of several (`v-model` on a list, with `value`).
 * Its text is the default slot (or `label`), with an optional quiet line under it (`hint`). Without text give it
 * an `aria-label`. `indeterminate`: some of what it stands for is ticked.
 */
defineOptions({ inheritAttrs: false })
const props = defineProps<{ modelValue?: boolean | T[]; value?: T; label?: string; hint?: string; indeterminate?: boolean; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: any] }>()
const attrs = useAttrs()
const inputAttrs = computed(() => { const { class: _c, style: _s, ...rest } = attrs; return rest })
const on = computed(() => (Array.isArray(props.modelValue) ? props.modelValue.includes(props.value as T) : !!props.modelValue))
function toggle(e: Event) {
  const checked = (e.target as HTMLInputElement).checked
  if (Array.isArray(props.modelValue)) emit('update:modelValue', checked ? [...props.modelValue, props.value] : props.modelValue.filter(v => v !== props.value))
  else emit('update:modelValue', checked)
}
</script>

<template>
  <label class="check" :class="[{ 'has-text': label || $slots.default, 'is-disabled': disabled }, attrs.class]" :style="(attrs.style as any)">
    <input v-bind="inputAttrs" type="checkbox" class="check__input" :checked="on" :indeterminate="indeterminate" :disabled="disabled" @change="toggle">
    <span class="check__box" aria-hidden="true"><Minus v-if="indeterminate" /><Check v-else /></span>
    <span v-if="label || $slots.default" class="check__text">
      <slot>{{ label }}</slot>
      <span v-if="hint" class="check__hint">{{ hint }}</span>
    </span>
  </label>
</template>

<style scoped>
.check { position: relative; display: inline-grid; grid-template-columns: 16px; align-items: start; }
.check.has-text { display: grid; grid-template-columns: 16px minmax(0, 1fr); column-gap: 8px; }
.check__input { position: absolute; left: 0; top: 0; width: 16px; height: 16px; margin: 0; opacity: 0; cursor: pointer; }
.has-text .check__input { width: 100%; height: 100%; }
.check__input:disabled { cursor: default; }
.check__box { display: grid; place-items: center; width: 16px; height: 16px; border: 1px solid var(--line-strong); border-radius: var(--radius-xs); color: transparent; }
.has-text .check__box { margin-top: 2px; }
.check__box svg { width: 12px; height: 12px; stroke-width: 3; }
.check__input:hover:not(:disabled) + .check__box { border-color: var(--fg-subtle); }
.check__input:is(:checked, :indeterminate) + .check__box { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
.check__input:focus-visible + .check__box { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.check__text { font-size: var(--text-sm); line-height: var(--lh-sm); }
.check__hint { display: block; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.is-disabled .check__box { opacity: 0.5; }
.is-disabled .check__text { color: var(--fg-subtle); }
</style>
