<script setup lang="ts" generic="T extends string | number">
import { ChevronDown } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'

type Option = Pick<MenuItem, 'label' | 'icon' | 'aside' | 'hint' | 'group' | 'disabled'> & { value: T }
const props = defineProps<{
  id?: string
  label: string
  modelValue?: T | null
  options: Option[]
  placeholder?: string
  disabled?: boolean
  size?: 'field' | 'chip' | 'count'
}>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()
const trigger = ref<HTMLButtonElement>()
const valueId = useId()
const current = computed(() => props.options.find(o => o.value === props.modelValue))
const caption = computed(() => current.value
  ? [current.value.label, current.value.aside].filter(Boolean).join(' · ')
  : props.placeholder ?? props.label)
const searchable = computed(() => props.options.length > 8)
const items = computed<MenuItem[]>(() => props.options.map(({ value, ...option }) => ({
  ...option,
  check: 'radio',
  checked: value === props.modelValue,
  onSelect() {
    trigger.value?.focus({ preventScroll: true })
    if (!props.disabled && value !== props.modelValue) emit('update:modelValue', value)
  },
})))

// Measure on open so the popup follows the field after a split or sidebar resize.
const width = ref(0)
async function open(toggle: () => void) {
  const button = trigger.value
  if (!button || button.matches(':disabled')) return
  const minimum = props.size === 'count' ? 0 : searchable.value ? 240 : 156
  width.value = Math.min(window.innerWidth - 16, Math.max(minimum, button.offsetWidth))
  await nextTick()
  toggle()
}
</script>

<template>
  <UiMenu class="orc-select" :class="size && 'orc-select--' + size" :label="label" :items="items"
    :width="width" :max-width="size === 'count' ? width : Math.max(width, 420)" :max-height="360" :search="searchable">
    <template #default="{ toggle, open: expanded }">
      <button :id="id" ref="trigger" class="choice" :class="{ input: size === 'field' }" type="button" aria-haspopup="menu" :aria-expanded="expanded"
        :disabled="disabled || !options.length" :aria-label="label" :aria-describedby="valueId"
        :title="label === caption ? label : label + ' · ' + caption"
        @click="open(toggle)" @keydown.down.prevent="open(toggle)" @keydown.up.prevent="open(toggle)">
        <slot><component :is="current.icon" v-if="current?.icon" class="icon" aria-hidden="true" /></slot>
        <span :id="valueId" class="caption" :class="{ placeholder: !current }">
          {{ current?.label ?? caption }}<span v-if="current?.aside" class="aside"> · {{ current.aside }}</span>
        </span>
        <ChevronDown class="caret" aria-hidden="true" />
      </button>
    </template>
  </UiMenu>
</template>

<style scoped>
.orc-select { max-width: 100%; }
.choice {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  min-width: 0;
  height: 30px;
  padding: 0 var(--space-2) 0 10px;
  color: var(--fg);
  font-size: var(--text-sm);
  text-align: left;
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line);
  transition: background var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.orc-select--field .choice.input { height: var(--space-6); box-shadow: none; background: transparent; outline: none; }
.orc-select--chip .choice { height: 28px; gap: var(--space-1); padding-inline: var(--space-2); background: transparent; color: var(--fg-muted); font-weight: 540; }
.orc-select--count { flex: 0 0 80px; font-variant-numeric: tabular-nums; }
.caption { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.caret, .icon { width: 14px; height: 14px; flex: none; color: var(--fg-subtle); }
.caret { margin-left: auto; transition: transform var(--dur-fast) var(--ease-out); }
.placeholder, .aside { color: var(--fg-subtle); }
.choice:enabled:hover { background: var(--bg-hover); color: var(--fg); box-shadow: inset 0 0 0 1px var(--line-strong); }
.choice[aria-expanded=true] { box-shadow: inset 0 0 0 1px var(--accent-line); color: var(--fg); }
.choice[aria-expanded=true] .caret { color: var(--accent-ink); transform: rotate(180deg); }
.choice:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.choice:disabled { opacity: 0.6; cursor: default; }
</style>
