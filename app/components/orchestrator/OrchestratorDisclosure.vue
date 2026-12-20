<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'

/** Mount long reports only when requested. A row without details is just a label. */
const props = withDefaults(defineProps<{ heading?: 'h3' | 'h4' | 'h5'; empty?: boolean; defaultOpen?: boolean; open?: boolean }>(), { open: undefined })
const emit = defineEmits<{ collapse: []; 'update:open': [value: boolean] }>()
const local = ref(!!props.defaultOpen)
const open = computed(() => props.open ?? local.value)
const id = useId()
function toggle() {
  const next = !open.value
  if (props.open === undefined) local.value = next
  emit('update:open', next)
  if (!next) emit('collapse')
}
</script>

<template>
  <div class="disclosure">
    <component :is="heading ?? 'div'" class="disclosure__head">
      <span v-if="empty" class="disclosure__row disclosure__static"><slot name="label" /></span>
      <button v-else type="button" class="disclosure__row" :aria-expanded="open" :aria-controls="id" @click="toggle">
        <ChevronRight class="disclosure__caret" aria-hidden="true" />
        <slot name="label" />
      </button>
    </component>
    <div v-if="!empty" :id="id" :inert="!open">
      <Transition name="fold">
        <div v-if="open" class="disclosure__fold">
          <div class="disclosure__clip">
            <div class="disclosure__content selectable"><slot /></div>
          </div>
        </div>
      </Transition>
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
.disclosure__fold { display: grid; grid-template-rows: 1fr; grid-template-columns: minmax(0, 1fr); }
.disclosure__clip { min-height: 0; }
.disclosure__content { padding: var(--space-1) 0 var(--space-2) var(--indent); overflow-wrap: anywhere; }
.fold-enter-active, .fold-leave-active {
  overflow: hidden;
  transition: grid-template-rows var(--dur-med) var(--ease-out), opacity var(--dur-fast) var(--ease-out);
}
.fold-enter-from, .fold-leave-to { grid-template-rows: 0fr; opacity: 0; }
</style>
