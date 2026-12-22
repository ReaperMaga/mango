<script setup lang="ts" generic="T extends string | number | boolean">
/**
 * One of a set, as a line of its own: for choices that need a sentence each. Short ones are a UiSegmented, a longer
 * list is a UiSelect. Give every radio of a set the same `name`.
 */
defineOptions({ inheritAttrs: false })
defineProps<{ modelValue: T | null | undefined; value: T; name: string; label?: string; hint?: string; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()
const attrs = useAttrs()
const inputAttrs = computed(() => { const { class: _c, style: _s, ...rest } = attrs; return rest })
</script>

<template>
  <label class="radio" :class="[{ 'is-disabled': disabled }, attrs.class]" :style="(attrs.style as any)">
    <input v-bind="inputAttrs" type="radio" class="radio__input" :name="name" :checked="modelValue === value" :disabled="disabled" @change="emit('update:modelValue', value)">
    <span class="radio__dot" aria-hidden="true" />
    <span class="radio__text">
      <slot>{{ label }}</slot>
      <span v-if="hint" class="radio__hint">{{ hint }}</span>
    </span>
  </label>
</template>

<style scoped>
.radio { position: relative; display: grid; grid-template-columns: 16px minmax(0, 1fr); column-gap: 8px; align-items: start; }
.radio__input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.radio__input:disabled { cursor: default; }
.radio__dot { width: 16px; height: 16px; margin-top: 2px; border: 1px solid var(--line-strong); border-radius: 50%; }
.radio__input:hover:not(:disabled) + .radio__dot { border-color: var(--fg-subtle); }
.radio__input:checked + .radio__dot { border: 5px solid var(--accent); background: var(--accent-fg); }
.radio__input:focus-visible + .radio__dot { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.radio__text { font-size: var(--text-sm); line-height: var(--lh-sm); }
.radio__hint { display: block; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.is-disabled .radio__dot { opacity: 0.5; }
.is-disabled .radio__text { color: var(--fg-subtle); }
</style>
