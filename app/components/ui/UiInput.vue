<script setup lang="ts">
import type { Component } from 'vue'
import { Eye, EyeOff } from 'lucide-vue-next'

/**
 * The one text field: a 32px box with an optional icon at its start and buttons at its end. Names, addresses,
 * paths, numbers, secrets and searches are all this. Label, help and errors are UiField's.
 *
 * `class` and `style` go on the box; every other attribute and listener (id, placeholder, @keydown, …) on the
 * input. `v-model.trim` and `v-model.number` work as on a plain input. A password gets a button that shows it.
 * Slots: `lead` (instead of `icon`) and `trail` (icon buttons, or a quiet word such as a unit).
 */
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{
  modelValue?: string | number | null
  modelModifiers?: { trim?: boolean; number?: boolean }
  type?: 'text' | 'password' | 'number' | 'search' | 'url' | 'email'
  icon?: Component
  /** What is typed is code: a path, a branch, a command. */
  mono?: boolean
  invalid?: boolean
  disabled?: boolean
  /** In a bar, beside 28px buttons. */
  row?: boolean
}>(), { type: 'text' })
const emit = defineEmits<{ 'update:modelValue': [value: string | number] }>()

const { t } = useI18n()
const attrs = useAttrs()
const inputAttrs = computed(() => { const { class: _c, style: _s, ...rest } = attrs; return rest })
const el = ref<HTMLInputElement | null>(null)
const shown = ref(false)

/* The field keeps what is being typed: a value that only differs by the spaces `trim` took off does not reach back in. */
function sync() {
  const input = el.value
  if (!input) return
  const value = props.modelValue == null ? '' : String(props.modelValue)
  if (input.value === value || (document.activeElement === input && props.modelModifiers?.trim && input.value.trim() === value)) return
  input.value = value
}
onMounted(sync)
watch(() => props.modelValue, sync, { flush: 'post' })
function onInput(e: Event) {
  if ((e as InputEvent).isComposing) return
  emit('update:modelValue', (e.target as HTMLInputElement).value)
}
/** A press on the box beside the text (its icon, its edge) is a press on the field. */
function onPress(e: MouseEvent) {
  if ((e.target as HTMLElement).closest('input, button, a')) return
  e.preventDefault()
  if (!props.disabled) el.value?.focus()
}

defineExpose({ el, focus: (o?: FocusOptions) => el.value?.focus(o), blur: () => el.value?.blur(), select: () => el.value?.select() })
</script>

<template>
  <span class="m-box" :class="[{ 'is-mono': mono, 'is-bad': invalid, 'is-off': disabled, 'm-box--row': row }, attrs.class]" :style="(attrs.style as any)" @mousedown="onPress">
    <slot name="lead"><component :is="icon" v-if="icon" aria-hidden="true" /></slot>
    <input
      ref="el"
      spellcheck="false"
      autocomplete="off"
      v-bind="inputAttrs"
      :type="type === 'password' && shown ? 'text' : type"
      :disabled="disabled"
      :aria-invalid="invalid || undefined"
      @input="onInput"
      @compositionend="onInput"
    >
    <slot name="trail" />
    <UiIconButton v-if="type === 'password'" :label="t(shown ? 'common.actions.hide' : 'common.actions.show')" :disabled="disabled" @click="shown = !shown">
      <EyeOff v-if="shown" /><Eye v-else />
    </UiIconButton>
  </span>
</template>
