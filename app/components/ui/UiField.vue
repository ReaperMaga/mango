<script setup lang="ts">
/** Label + control + hint/error. Put an <input class="input"> in the default slot. */
defineProps<{ label: string; hint?: string; error?: string | null; for?: string }>()
</script>

<template>
  <div class="field" :class="{ 'has-error': !!error }">
    <div v-if="$slots.action" class="field__head">
      <label class="field__label" :for="$props.for">{{ label }}</label>
      <slot name="action" />
    </div>
    <label v-else class="field__label" :for="$props.for">{{ label }}</label>
    <slot />
    <p v-if="error" class="field__msg field__msg--error" role="alert">{{ error }}</p>
    <p v-else-if="hint" class="field__msg">{{ hint }}</p>
  </div>
</template>

<style scoped>
.field { display: grid; gap: 6px; }
.field__head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
.field + .field { margin-top: var(--space-4); }
.field__label { font-size: var(--text-xs); font-weight: 600; color: var(--fg-muted); }
.field__msg { margin: 0; font-size: var(--text-xs); color: var(--fg-faint); line-height: var(--leading-tight); }
.field__msg--error { color: var(--ripe-error-fg); }
/* An input: a well a step below the dialog, edged by a soft inner line that turns accent on focus, red on error. */
.field :deep(.input) {
  height: 34px;
  width: 100%;
  padding: 0 10px;
  color: var(--fg);
  background: var(--bg-inset);
  border: 0;
  border-radius: var(--radius-md);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: var(--text-sm);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
/* A select draws its own chevron, inset like the text: the native one sits against the edge. */
.field :deep(select.input) {
  appearance: none;
  padding-right: 30px;
  background-image:
    linear-gradient(45deg, transparent 50%, var(--fg-subtle) 50%),
    linear-gradient(135deg, var(--fg-subtle) 50%, transparent 50%);
  background-position: right 15px center, right 11px center;
  background-size: 4px 4px;
  background-repeat: no-repeat;
  cursor: pointer;
}
.field :deep(select.input:disabled) { cursor: default; opacity: 0.6; }
.field :deep(.input::placeholder) { color: var(--fg-faint); }
.field :deep(.input:hover:not(:disabled):not(:focus)) { box-shadow: inset 0 0 0 1px var(--line); }
.field :deep(.input:focus-visible) { outline: none; }
.field :deep(.input:focus) { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
.field.has-error :deep(.input) { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ripe-error) 60%, transparent); }
.field.has-error :deep(.input:focus) { box-shadow: inset 0 0 0 1px var(--ripe-error), 0 0 0 3px color-mix(in oklch, var(--ripe-error) 16%, transparent); }
</style>
