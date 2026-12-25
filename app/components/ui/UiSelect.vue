<script setup lang="ts" generic="T extends string | number">
import type { Component } from 'vue'
import { ChevronDown } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'

/**
 * The one choice from a list: a field that opens a menu as wide as itself, the chosen row marked at its end.
 * On a settings row `labelledby` is the row's label id; under a UiField give it the field's id.
 * `items` (menu rows of its own, with groups or actions) and `text` (what the field shows) replace `options` where a
 * choice is more than a value. The `lead` slot is an icon before the text.
 */
const props = defineProps<{
  modelValue?: T | null
  options?: Array<{ value: T; label: string; aside?: string; hint?: string; icon?: Component; disabled?: boolean; group?: string; divider?: boolean; find?: string }>
  items?: MenuItem[]
  text?: string
  placeholder?: string
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'over'
  id?: string
  labelledby?: string
  /** Names the menu for assistive tech. */
  label?: string
  disabled?: boolean
  invalid?: boolean
  /** The text is code: a branch, a path. */
  mono?: boolean
  /** A search row in the menu, for long lists. */
  search?: boolean | string
  /** In a bar, beside 28px buttons. */
  row?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()

const { t } = useI18n()

/*
 * A choice of font shows each font in its own face. The faces are the ones tokens.css picks with
 * `data-font-ui` / `data-font-mono` on the root (the only place they are written), read from the page's styles:
 * a list is a font choice when every option but one has such a rule; that one is the default, the root's own face.
 */
type Faces = Record<string, string>
let faces: { ui: Faces; mono: Faces; base: { ui: string; mono: string } } | null = null
function readFaces() {
  if (faces) return faces
  const found = { ui: {} as Faces, mono: {} as Faces, base: { ui: '', mono: '' } }
  const walk = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if ('cssRules' in rule && !(rule instanceof CSSStyleRule)) { walk((rule as CSSGroupingRule).cssRules); continue }
      if (!(rule instanceof CSSStyleRule)) continue
      const m = rule.selectorText.match(/^:root\[data-font-(ui|mono)=["']?([\w-]+)["']?\]$/)
      if (m) {
        const v = rule.style.getPropertyValue(`--font-${m[1]}`).trim()
        if (v) found[m[1] as 'ui' | 'mono'][m[2]!] = v
      }
      else if (rule.selectorText === ':root') {
        for (const kind of ['ui', 'mono'] as const) {
          const v = rule.style.getPropertyValue(`--font-${kind}`).trim()
          if (v && !found.base[kind]) found.base[kind] = v
        }
      }
    }
  }
  for (const sheet of Array.from(document.styleSheets)) {
    try { walk(sheet.cssRules) }
    catch { /* another origin's sheet: not ours */ }
  }
  faces = found
  return found
}
/** Each option's face, when this is a choice of interface or code font; otherwise null. */
const fontFaces = computed<Record<string, string> | null>(() => {
  if (!props.options || props.options.length < 3 || typeof document === 'undefined') return null
  const f = readFaces()
  for (const kind of ['ui', 'mono'] as const) {
    const known = f[kind]
    const unknown = props.options.filter(o => !(String(o.value) in known))
    if (unknown.length <= 1 && f.base[kind]) {
      return Object.fromEntries(props.options.map(o => [String(o.value), known[String(o.value)] ?? f.base[kind]]))
    }
  }
  return null
})

const rows = computed<MenuItem[]>(() => props.items ?? (props.options ?? []).map(o => ({
  label: o.label,
  aside: o.aside,
  hint: o.hint,
  icon: o.icon,
  disabled: o.disabled,
  group: o.group,
  divider: o.divider,
  find: o.find,
  check: 'radio',
  checked: o.value === props.modelValue,
  preview: fontFaces.value ? { font: fontFaces.value[String(o.value)]! } : undefined,
  onSelect: () => emit('update:modelValue', o.value),
})))
const current = computed(() => props.text ?? props.options?.find(o => o.value === props.modelValue)?.label ?? '')
</script>

<template>
  <UiMenu class="ui-select" :items="rows" :placement="placement ?? 'bottom-start'" fit :width="160" :max-width="480" fixed-search :search="search" :max-height="search ? 420 : undefined" :label="label ?? t('common.actions.choose')">
    <template #default="{ toggle, open }">
      <button
        :id="id"
        type="button"
        class="m-box"
        :class="{ 'is-bad': invalid, 'is-off': disabled, 'is-mono': mono, 'm-box--row': row }"
        :disabled="disabled"
        :title="current || undefined"
        :aria-labelledby="labelledby"
        :aria-label="labelledby || id ? undefined : label"
        aria-haspopup="menu"
        :aria-expanded="open"
        @click="toggle"
      >
        <slot name="lead" />
        <span class="m-box__v" :class="{ 'is-empty': !current }">{{ current || placeholder || t('common.actions.choose') }}</span>
        <ChevronDown aria-hidden="true" />
      </button>
    </template>
  </UiMenu>
</template>

<style>
/* Not scoped, and weak: a setting's row or a bar gives a select its width (parts.css). */
.menu.ui-select { display: flex; min-width: 0; }
:where(.ui-select) { width: 100%; }
</style>
