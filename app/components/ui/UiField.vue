<script setup lang="ts">
/** Use .input for a single control, or .field-row for an input with an inline action. */
defineProps<{ label: string; note?: string; hint?: string; error?: string | null; for?: string }>()

/** The padding and gap are part of the target too. Let the label handle
 * activation so a picker opens and a text input receives focus. */
function activate(event: MouseEvent) {
  const box = event.currentTarget as HTMLElement
  const label = box.querySelector('label')
  if (label?.control) label.click()
}
</script>

<template>
  <div class="field" :class="{ 'has-error': !!error }">
    <div class="field__control input-surface" :class="{ 'is-error': !!error }" @click.self="activate">
      <div v-if="label || $slots.action" class="input-caption">
        <label :for="$props.for">{{ label }} <span v-if="note" class="field__note">{{ note }}</span></label>
        <slot name="action" />
      </div>
      <slot />
    </div>
    <p v-if="error" class="field__msg field__msg--error" role="alert">{{ error }}</p>
    <p v-else-if="hint" class="field__msg">{{ hint }}</p>
  </div>
</template>

<style scoped>
.field, .field__control { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-1); min-width: 0; }
.field__control:has(.input:is(input, textarea)) { cursor: text; }
.field__control:has(button.input:enabled) { cursor: pointer; }
.field__control { padding: var(--space-2) var(--space-3); border-radius: var(--radius-md); }
.field + .field { margin-top: var(--space-3); }
.input-caption { display: flex; align-items: baseline; gap: var(--space-2); overflow-wrap: anywhere; }
.input-caption label { flex: 1; cursor: inherit; }
.field__note { margin-inline-start: var(--space-1); font-size: var(--text-xs); font-weight: 415; color: var(--fg-subtle); }
.field__msg { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); line-height: var(--leading-tight); }
.field__msg--error { color: var(--ripe-error-fg); }
.field :deep(.input) {
  min-width: 0;
  width: 100%;
  min-height: var(--space-6);
  padding: 0;
  border: 0;
  color: var(--fg);
  background: transparent;
  font-size: var(--text-md);
}
/* A picker can reveal an editable custom value on a second line. */
.field :deep(.menu + input.input) { border-top: 1px solid var(--field-line); padding-top: var(--space-1); }
.field :deep(.menu + input.input:focus) { border-color: var(--focus-ring); }
.field :deep(.input::placeholder) { color: var(--fg-subtle); }
.field :deep(.input:focus-visible) { outline: none; }
.field :deep(select.input) { cursor: pointer; }
.field :deep(select.input:disabled) { cursor: default; opacity: 0.6; }
.field :deep(.field-row) { display: flex; align-items: center; gap: var(--space-1); }
.field :deep(.field-row .input) { flex: 1; }
</style>

<style>
/* A group of controls (ports, segmented choices, etc.) needs separate focus targets.
   Only the shared label and hints occupy the surrounding grid in that case. */
.field__control:not(:has(> .input, > .field-row, > .menu > .input)) {
  display: contents;
  & .input {
    height: var(--space-8);
    padding: 0 var(--space-2);
    background: var(--bg-inset);
    border: 1px solid var(--field-line);
    border-radius: var(--radius-md);
  }
  & .input:focus {
    border-color: var(--focus-ring);
    outline: 2px solid var(--accent-soft);
  }
  &.is-error .input { border-color: var(--ripe-error); }
}
</style>
