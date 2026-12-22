<script setup lang="ts">
/** A thought among the steps: "Thought", how it starts, for how long; the row opens the whole of it. */
defineProps<{ text: string; seconds: number }>()
const { t } = useI18n()
const open = ref(false)
</script>

<template>
  <div>
    <component :is="text ? 'button' : 'div'" :type="text ? 'button' : undefined" class="step" :aria-expanded="text ? open : undefined" @click="open = !open">
      <span class="step__v">{{ t('chat.thinking.verb') }}</span>
      <span class="m-grow m-cut m-second">{{ open ? '' : text }}</span>
      <span class="step__e tabular">{{ seconds ? t('chat.thinking.seconds', { n: seconds }) : '' }}</span>
    </component>
    <p v-if="text && open" class="th selectable">{{ text }}</p>
  </div>
</template>

<style scoped>
.th { max-width: 72ch; margin: 4px 0 8px; padding: 0 24px; color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); white-space: pre-wrap; overflow-wrap: anywhere; }
</style>

<!-- The one row of a step, also ChatTool's. -->
<style>
.step { display: flex; align-items: center; gap: 8px; width: 100%; min-height: var(--h-row); padding: 0 24px; border-radius: var(--radius-sm); font-size: var(--text-sm); line-height: var(--lh-sm); text-align: left; }
button.step:hover, .step.can:hover { background: var(--bg-hover); }
.step:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
/* What was done, in one column; a longer word widens its own row only. */
.step__v { flex: none; min-width: 56px; color: var(--fg-subtle); font-size: var(--text-xs); }
:root:lang(de) .step__v { min-width: 72px; }
:root:lang(ru) .step__v { min-width: 88px; }
.step__e { flex: none; color: var(--fg-subtle); font-size: var(--text-xs); }
</style>
