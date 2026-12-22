<script setup lang="ts">
/**
 * What belongs around a field: its label above, its help or its error below. The control inside is one of the
 * shared ones (UiInput, UiTextarea, UiSelect, UiSegmented); give it the id that `for` names.
 * `note` is a quiet word after the label ("Optional"); the `action` slot sits at the label's end.
 */
defineProps<{ label?: string; note?: string; hint?: string; error?: string | null; for?: string }>()
</script>

<template>
  <div class="m-field field" :class="{ 'has-error': !!error }">
    <div v-if="label || $slots.action" class="field__l">
      <label :for="$props.for">{{ label }}</label>
      <span v-if="note" class="field__note">{{ note }}</span>
      <span v-if="$slots.action" class="field__a"><slot name="action" /></span>
    </div>
    <slot />
    <p v-if="error" class="field__h is-bad" role="alert">{{ error }}</p>
    <p v-else-if="hint || $slots.hint" class="field__h"><slot name="hint">{{ hint }}</slot></p>
  </div>
</template>

<style scoped>
.field { display: block; min-width: 0; }
.field__l { display: flex; align-items: baseline; gap: 8px; margin-bottom: 4px; font-size: var(--text-sm); line-height: var(--lh-sm); }
.field__note { color: var(--fg-subtle); }
.field__a { display: flex; align-items: center; margin-left: auto; color: var(--fg-subtle); font-size: var(--text-xs); }
.field__a :deep(.btn) { margin: -4px -8px -4px 0; }
.field__h { margin: 4px 0 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); overflow-wrap: anywhere; text-wrap: pretty; }
.field__h.is-bad { color: var(--ripe-error-fg); }
.field.has-error :deep(.m-box) { border-color: var(--ripe-error); }
/* A plain `.input` inside (plugins write their own) is drawn as the same box. */
.field :deep(.input) { display: block; width: 100%; min-width: 0; height: var(--h-ctl); padding: 0 7px; background: var(--bg-inset); border: 1px solid var(--line); border-radius: var(--radius-sm); font-size: var(--text-sm); line-height: var(--lh-sm); color: var(--fg); }
.field :deep(textarea.input) { height: auto; padding: 5px 7px; resize: vertical; }
.field :deep(.input:hover) { border-color: var(--line-strong); }
.field :deep(.input:focus) { border-color: var(--focus-ring); outline: 0; }
.field.has-error :deep(.input) { border-color: var(--ripe-error); }
.field :deep(.field-row) { display: flex; align-items: center; gap: 8px; }
.field :deep(.field-row .input) { flex: 1; }
</style>
