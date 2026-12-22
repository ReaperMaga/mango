<script setup lang="ts">
/** On or off, at once. On a settings row: `labelledby` is the row's label id; elsewhere give it a `label`. */
defineProps<{ modelValue: boolean; labelledby?: string; label?: string; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
</script>

<template>
  <button
    type="button"
    class="switch"
    role="switch"
    :aria-checked="modelValue"
    :aria-labelledby="labelledby"
    :aria-label="labelledby ? undefined : label"
    :disabled="disabled"
    @click="emit('update:modelValue', !modelValue)"
  />
</template>

<style scoped>
.switch { display: block; flex: none; width: 32px; height: 18px; padding: 2px; border-radius: var(--radius-pill); background: var(--line); transition: background var(--dur-med) var(--ease-out); }
.switch::before { content: ''; display: block; width: 14px; height: 14px; border-radius: 50%; background: var(--fg); transition: transform var(--dur-med) var(--ease-out); }
:root[data-theme='light'] .switch::before { background: var(--bg-canvas); }
.switch[aria-checked='true'] { background: var(--paint-accent); }
.switch[aria-checked='true']::before { transform: translateX(14px); background: var(--accent-fg); }
.switch:focus-visible { border-radius: var(--radius-pill); }
.switch:disabled { opacity: 0.5; }
</style>
