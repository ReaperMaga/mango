<script setup lang="ts" generic="T extends string">
import { ChevronDown } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'

/**
 * A short list of choices as a button that opens a menu, the same as the Language choice in Voice.
 * The list opens over the button with the chosen row on the button's text, as a native select does.
 * For a SettingsRow: `labelledby` is the row's label id.
 */
const props = defineProps<{
  modelValue: T
  options: Array<{ value: T; label: string; aside?: string }>
  placement?: 'over' | 'bottom-end'
  labelledby?: string
  /** Names the menu for assistive tech. */
  label?: string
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
  if (props.options.length < 3 || typeof document === 'undefined') return null
  const f = readFaces()
  for (const kind of ['ui', 'mono'] as const) {
    const known = f[kind]
    const unknown = props.options.filter(o => !(o.value in known))
    if (unknown.length <= 1 && f.base[kind]) {
      return Object.fromEntries(props.options.map(o => [o.value, known[o.value] ?? f.base[kind]]))
    }
  }
  return null
})

const items = computed<MenuItem[]>(() => props.options.map(o => ({
  label: o.label,
  aside: o.aside,
  check: 'radio',
  checked: o.value === props.modelValue,
  preview: fontFaces.value ? { font: fontFaces.value[o.value]!, sample: 'Ag 123' } : undefined,
  onSelect: () => emit('update:modelValue', o.value),
})))
const current = computed(() => props.options.find(o => o.value === props.modelValue)?.label ?? '')
</script>

<template>
  <UiMenu :items="items" :placement="placement ?? 'over'" :width="220" :label="label ?? t('common.actions.choose')">
    <template #default="{ toggle, open }">
      <button type="button" class="ssel" :class="{ 'is-open': open }" :aria-labelledby="labelledby" aria-haspopup="menu" :aria-expanded="open" @click="toggle">
        <span class="ssel__value">{{ current }}</span><ChevronDown aria-hidden="true" />
      </button>
    </template>
  </UiMenu>
</template>

<style scoped>
/* A field-like button: the choice on the left, the chevron at the right edge. */
.ssel {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  min-width: 150px;
  max-width: 100%;
  height: 28px;
  padding: 0 var(--space-2) 0 10px;
  border-radius: var(--radius-sm);
  background: var(--bg-canvas);
  box-shadow: inset 0 0 0 1px var(--line);
  font-size: var(--text-sm);
  color: var(--fg);
  white-space: nowrap;
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.ssel:hover, .ssel.is-open { box-shadow: inset 0 0 0 1px var(--line-strong); }
.ssel__value { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.ssel svg { flex: none; width: 13px; height: 13px; color: var(--fg-faint); }
</style>
