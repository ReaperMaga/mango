<script setup lang="ts">
/**
 * The one field for more than a line: the same box as UiInput, `rows` high. `grow` lets it get taller with its text,
 * up to that many rows, and then it scrolls. Attributes and listeners go to the textarea; `class` and `style` on the box.
 */
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{
  modelValue?: string | null
  modelModifiers?: { trim?: boolean }
  rows?: number
  grow?: number
  mono?: boolean
  invalid?: boolean
  disabled?: boolean
}>(), { rows: 3 })
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const attrs = useAttrs()
const inputAttrs = computed(() => { const { class: _c, style: _s, ...rest } = attrs; return rest })
const el = ref<HTMLTextAreaElement | null>(null)

function fit() {
  const area = el.value
  if (!area || !props.grow) return
  area.style.height = 'auto'
  const line = parseFloat(getComputedStyle(area).lineHeight) || 20
  area.style.height = `${Math.min(area.scrollHeight, line * props.grow)}px`
}
function sync() {
  const area = el.value
  if (!area) return
  const value = props.modelValue ?? ''
  if (area.value !== value && !(document.activeElement === area && props.modelModifiers?.trim && area.value.trim() === value)) area.value = value
  fit()
}
onMounted(sync)
watch(() => props.modelValue, sync, { flush: 'post' })
function onInput(e: Event) {
  if ((e as InputEvent).isComposing) return
  emit('update:modelValue', (e.target as HTMLTextAreaElement).value)
  fit()
}
function onPress(e: MouseEvent) {
  if ((e.target as HTMLElement).closest('textarea, button, a')) return
  e.preventDefault()
  if (!props.disabled) el.value?.focus()
}

defineExpose({ el, focus: (o?: FocusOptions) => el.value?.focus(o), blur: () => el.value?.blur(), select: () => el.value?.select() })
</script>

<template>
  <span class="m-box m-box--area" :class="[{ 'is-mono': mono, 'is-bad': invalid, 'is-off': disabled }, attrs.class]" :style="(attrs.style as any)" @mousedown="onPress">
    <textarea
      ref="el"
      spellcheck="false"
      v-bind="inputAttrs"
      :rows="rows"
      :disabled="disabled"
      :aria-invalid="invalid || undefined"
      @input="onInput"
      @compositionend="onInput"
    />
    <slot name="trail" />
  </span>
</template>
