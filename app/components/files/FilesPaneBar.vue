<script setup lang="ts">
/** One line under a work pane's header that needs an answer: what happened, then the buttons. It wraps rather than cut what is asked. */
defineProps<{ tone?: 'fail' | 'wait' }>()
</script>

<template>
  <div class="fpb">
    <span class="fpb__text" :class="[tone && `is-${tone}`, { selectable: tone === 'fail' }]"><slot /></span>
    <span class="fpb__acts"><slot name="actions" /></span>
  </div>
</template>

<style scoped>
.fpb { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; min-height: var(--h-bar); padding: 5px 8px 5px 16px; border-bottom: 1px solid var(--line-soft); font-size: var(--text-sm); line-height: var(--lh-sm); }
.fpb__text { flex: 1 1 240px; min-width: 0; overflow-wrap: anywhere; }
.fpb__text.is-fail { color: var(--ripe-error-fg); }
.fpb__text.is-wait { color: var(--ripe-waiting-fg); }
.fpb__acts { display: flex; align-items: center; gap: 8px; }
.fpb__acts:empty { display: none; }
</style>
