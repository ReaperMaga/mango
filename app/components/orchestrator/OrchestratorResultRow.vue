<script setup lang="ts">
import type { Component } from 'vue'

withDefaults(defineProps<{
  icon?: Component
  title: string
  subtitle?: string
  tone?: 'ok' | 'error' | 'warning'
  open?: boolean
  defaultOpen?: boolean
}>(), { open: undefined })
const emit = defineEmits<{ collapse: []; 'update:open': [value: boolean] }>()
</script>

<template>
  <OrchestratorDisclosure class="result-row" :empty="!$slots.default" :open="open" :default-open="defaultOpen"
    @update:open="emit('update:open', $event)" @collapse="emit('collapse')">
    <template #label>
      <slot name="icon">
        <component :is="icon" class="symbol" :class="tone && 'run-' + tone" :size="15" aria-hidden="true" />
      </slot>
      <span class="title">
        <span class="label" :title="title">{{ title }}</span>
        <span v-if="subtitle" class="subtitle" :title="subtitle">{{ subtitle }}</span>
      </span>
      <span v-if="$slots.meta" class="meta"><slot name="meta" /></span>
    </template>
    <div class="run-stack"><slot /></div>
  </OrchestratorDisclosure>
</template>

<style scoped>
.result-row { container: result-row / inline-size; color: var(--fg-muted); }
.result-row + .result-row { border-top: 1px solid var(--line-soft); }
.result-row > :deep(.disclosure__head .disclosure__row) { padding: var(--space-2) var(--space-3); min-height: 40px; border-radius: 0; gap: var(--space-2); }
.result-row > :deep(.disclosure__head .disclosure__row[aria-expanded=true]) { background: var(--bg-hover); }
.result-row > :deep(.disclosure__head .disclosure__caret) { order: 1; color: var(--fg-subtle); }
.result-row :deep(.disclosure__content) { padding: var(--space-3) var(--space-3) var(--space-4) var(--row-indent, calc(15px + var(--space-5))); }
.symbol { flex: none; }
.title { flex: 1; min-width: 0; color: var(--fg); font-size: var(--text-sm); font-weight: 540; }
.result-row :deep([aria-expanded=false] .label) { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.subtitle { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: var(--text-xs); font-weight: 400; color: var(--fg-subtle); }
.meta { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--space-1); max-width: 40%; font-size: var(--text-xs); color: var(--fg-subtle); }
.meta :deep(svg) { flex: none; width: 14px; height: 14px; }
@container result-row (max-width: 360px) {
  .result-row > :deep(.disclosure__head .disclosure__row) { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; row-gap: 2px; padding-inline: var(--space-2); }
  .meta { grid-row: 2; grid-column: 2; max-width: none; justify-content: flex-start; }
  .result-row :deep(.disclosure__caret) { grid-row: 1; grid-column: 3; }
  .result-row :deep(.disclosure__content) { padding: var(--space-2); }
}
</style>

<style>
.phase-summary { background: var(--bg-panel); border: 1px solid var(--line); border-radius: var(--radius-md); padding: var(--space-3) var(--space-4); }
.phase-summary .run-title { display: flex; align-items: center; gap: var(--space-2); }
.phase-summary .run-title svg { flex: none; width: 17px; height: 17px; }
.phase-content { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-5); overflow-wrap: anywhere; }
.result-list { border: 1px solid var(--line); border-radius: var(--radius-md); overflow: clip; }
.result-heading { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); margin: 0 0 var(--space-2); }
.result-heading h4 { margin: 0; font-size: var(--text-md); font-weight: 620; }
.result-count { padding: 0 var(--space-1); border-radius: var(--radius-xs); background: var(--bg-active); font-size: var(--text-xs); font-weight: 540; color: var(--fg-muted); }
</style>
