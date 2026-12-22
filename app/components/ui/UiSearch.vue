<script setup lang="ts">
import { Search, X } from 'lucide-vue-next'

/**
 * A field that narrows a list as you type: the search icon, and a button that empties it once there is text.
 * Escape empties it first; on an empty field it goes on to whoever listens (a dialog, a panel).
 * Other attributes and listeners go to the input, as with UiInput; `label` is its placeholder and its name.
 */
defineOptions({ inheritAttrs: false })
const props = defineProps<{ modelValue: string; label: string; row?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = useI18n()
const field = ref<{ el: HTMLInputElement | null; focus: () => void; select: () => void; blur: () => void } | null>(null)

function onEscape(e: KeyboardEvent) {
  if (!props.modelValue) return
  e.preventDefault()
  e.stopPropagation()
  emit('update:modelValue', '')
}
function clear() {
  emit('update:modelValue', '')
  field.value?.focus()
}
defineExpose({ el: computed(() => field.value?.el ?? null), focus: () => field.value?.focus(), select: () => field.value?.select(), blur: () => field.value?.blur() })
</script>

<template>
  <UiInput
    ref="field"
    v-bind="$attrs"
    :model-value="modelValue"
    :icon="Search"
    :row="row"
    :placeholder="label"
    :aria-label="label"
    @update:model-value="emit('update:modelValue', String($event))"
    @keydown.esc="onEscape"
  >
    <template #trail>
      <UiIconButton v-if="modelValue" :label="t('common.actions.clear')" @click="clear"><X /></UiIconButton>
      <slot name="trail" />
    </template>
  </UiInput>
</template>
