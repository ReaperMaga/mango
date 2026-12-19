<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'

/** Mount long reports only when requested. A row without details is just a label. */
const props = defineProps<{ heading?: 'h3' | 'h4' | 'h5'; empty?: boolean; defaultOpen?: boolean }>()
const open = ref(!!props.defaultOpen)
const id = useId()
</script>

<template>
  <div class="disclosure">
    <component :is="heading ?? 'div'" class="disclosure__head">
      <span v-if="empty" class="disclosure__row disclosure__static"><slot name="label" /></span>
      <button v-else type="button" class="disclosure__row" :aria-expanded="open" :aria-controls="id" @click="open = !open">
        <ChevronRight class="disclosure__caret" aria-hidden="true" />
        <slot name="label" />
      </button>
    </component>
    <div v-if="!empty" :id="id" :hidden="!open" class="disclosure__content selectable">
      <slot v-if="open" />
    </div>
  </div>
</template>

<style scoped>
.disclosure { min-width: 0; --indent: calc(14px + var(--space-2)); }
.disclosure__head { margin: 0; font: inherit; }
.disclosure__row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  min-height: 28px;
  padding: var(--space-1) var(--space-1) var(--space-1) 0;
  border-radius: var(--radius-sm);
  text-align: left;
  overflow-wrap: anywhere;
}
.disclosure__static { padding-left: var(--indent); }
button.disclosure__row:hover { background: var(--bg-hover); }
button.disclosure__row:active { background: var(--bg-active); }
button.disclosure__row:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.disclosure__caret { flex: none; width: 14px; height: 14px; color: var(--fg-faint); transition: transform var(--dur-fast) var(--ease-out); }
[aria-expanded="true"] > .disclosure__caret { transform: rotate(90deg); }
.disclosure__content { padding: var(--space-1) 0 var(--space-2) var(--indent); overflow-wrap: anywhere; }
</style>
