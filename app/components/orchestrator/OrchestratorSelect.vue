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
    :width="width" :max-width="size === 'count' ? width : Math.max(width, 420)" :max-height="360" :search="searchable" fixed-search>
    <template #default="{ toggle, open: expanded }">
      <button :id="id" ref="trigger" class="choice input-select" :class="{ input: size === 'field' }" type="button" aria-haspopup="menu" :aria-expanded="expanded"
        :disabled="disabled || !options.length" :aria-label="label" :aria-describedby="valueId"
        :title="label === caption ? label : label + ' · ' + caption"
        @click="open(toggle)" @keydown.down.prevent="open(toggle)" @keydown.up.prevent="open(toggle)">
        <slot><component :is="current.icon" v-if="current?.icon" class="icon" aria-hidden="true" /></slot>
        <span :id="valueId" class="select-value" :class="{ placeholder: !current }">
          {{ current?.label ?? caption }}<span v-if="current?.aside" class="aside"> · {{ current.aside }}</span>
        </span>
        <ChevronDown class="select-caret" aria-hidden="true" />
      </button>
    </template>
  </UiMenu>
</template>

<style scoped>
.orc-select { max-width: 100%; }
.choice { width: 100%; }
.orc-select--chip .choice { height: 28px; gap: var(--space-1); padding-inline: var(--space-2); }
.orc-select--count { flex: 0 0 80px; font-variant-numeric: tabular-nums; }
.icon { width: 14px; height: 14px; flex: none; color: var(--fg-subtle); }
.placeholder, .aside { color: var(--fg-subtle); }
</style>
