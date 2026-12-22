<script setup lang="ts">
import { Eye, EyeOff, X } from 'lucide-vue-next'
import type { McpPair } from '~/types/ipc'

/**
 * Names and values of an MCP server: its command's environment variables, or its HTTP headers, as the
 * rows of a settings group (one per pair, then Add).
 * Values are secrets: masked until shown (each row's eye), never logged. Masked with
 * `-webkit-text-security` like the project's .env fields, so password managers leave them alone,
 * and copying a hidden value hands out nothing.
 */
const { t } = useI18n()
const props = defineProps<{
  modelValue: McpPair[]
  /** 'variable' or 'header': what a row is, for labels and checks. */
  kind: 'variable' | 'header'
}>()
const emit = defineEmits<{ 'update:modelValue': [pairs: McpPair[]]; 'invalid': [count: number] }>()

interface Row { id: number; name: string; value: string; shown: boolean }
let seq = 0
/* Rows that already have a value start hidden; a row the user adds starts shown, to type into. */
const rows = ref<Row[]>(props.modelValue.map(p => ({ id: ++seq, name: p.name, value: p.value, shown: !p.value })))
const list = ref<HTMLElement | null>(null)
const root = ref<HTMLElement | null>(null)

const write = () => emit('update:modelValue', rows.value.map(r => ({ name: r.name, value: r.value })))

const valid = (name: string) => (props.kind === 'variable' ? /^[A-Za-z_]\w*$/ : /^[\w!#$%&'*+.^`|~-]+$/).test(name)

const problems = computed(() => {
  const out: Record<number, string> = {}
  const seen = new Set<string>()
  for (const r of rows.value) {
    const n = r.name.trim()
    if (!n) {
      if (r.value) out[r.id] = t('settings.mcpPairs.nameless')
      continue
    }
    if (!valid(n)) {
      out[r.id] = props.kind === 'variable'
        ? t('settings.mcpPairs.badVariable')
        : t('settings.mcpPairs.badHeader')
    } else if (seen.has(n.toLowerCase())) out[r.id] = t('settings.mcpPairs.twice', { name: n })
    seen.add(n.toLowerCase())
  }
  return out
})

/** Names that can't be saved (a nameless row is only left out). */
const invalidCount = computed(() => rows.value.filter(r => problems.value[r.id] && r.name.trim()).length)
watch(invalidCount, n => emit('invalid', n), { immediate: true })

function focusInput(id: number, part: 'name' | 'value') {
  void nextTick(() => list.value?.querySelector<HTMLInputElement>(`[data-row="${id}"][data-part="${part}"]`)?.focus())
}
function addRow() {
  const row: Row = { id: ++seq, name: '', value: '', shown: true }
  rows.value.push(row)
  focusInput(row.id, 'name')
}
function removeRow(i: number) {
  rows.value.splice(i, 1)
  write()
  const next = rows.value[i] ?? rows.value[i - 1]
  if (next) focusInput(next.id, 'name')
  else void nextTick(() => root.value?.querySelector<HTMLElement>('.pairs__add')?.focus())
}
function guardCopy(e: ClipboardEvent, row: Row) {
  if (!row.shown) e.preventDefault()
}
/** `NAME=value` lines pasted into a name become rows (variables only: a header's value may hold `=`). */
function onNamePaste(e: ClipboardEvent, row: Row) {
  const text = e.clipboardData?.getData('text/plain') ?? ''
  const sep = props.kind === 'variable' ? '=' : ':'
  const found = text.split(/\r?\n/).map((l) => {
    const i = l.indexOf(sep)
    return i > 0 ? { name: l.slice(0, i).trim().replace(/^export\s+/, ''), value: l.slice(i + 1).trim() } : null
  }).filter((p): p is McpPair => !!p && !!p.name)
  if (!found.length) return
  e.preventDefault()
  const fresh = found.map(p => ({ id: ++seq, name: p.name, value: p.value, shown: false }))
  if (!row.name.trim() && !row.value) Object.assign(row, { ...fresh.shift()!, id: row.id })
  rows.value.push(...fresh)
  write()
}

const label = computed(() => (props.kind === 'variable' ? t('settings.mcpPairs.variables') : t('settings.mcpPairs.headers')))
</script>


<template>
  <!-- Rows of a settings group: one per pair, then the row that adds one -->
  <div ref="root" class="pairs" role="group" :aria-label="label">
    <div v-if="rows.length" ref="list" class="pairs__list">
      <div v-for="(row, i) in rows" :key="row.id" class="pairs__item">
        <div class="pairs__row" role="group" :aria-label="row.name.trim() || t(`settings.mcpPairs.new.${kind}`)">
          <UiInput
            v-model="row.name"
            mono
            :invalid="!!problems[row.id] && !!row.name.trim()"
            :data-row="row.id"
            data-part="name"
            :aria-label="t(`settings.mcpPairs.name.${kind}`)"
            :placeholder="kind === 'variable' ? 'NAME' : 'Authorization'"
            autocapitalize="off"
            :aria-describedby="problems[row.id] ? `pairs-msg-${row.id}` : undefined"
            @update:model-value="write"
            @paste="onNamePaste($event, row)"
            @keydown.enter.prevent="focusInput(row.id, 'value')"
          />
          <UiInput
            v-model="row.value"
            mono
            :class="{ 'is-masked': !row.shown }"
            :data-row="row.id"
            data-part="value"
            :aria-label="row.shown ? t('settings.mcpPairs.value') : t('settings.mcpPairs.valueHidden')"
            :placeholder="kind === 'variable' ? t('settings.mcpPairs.valuePlaceholder') : 'Bearer …'"
            autocapitalize="off"
            data-1p-ignore
            data-lpignore="true"
            @copy="guardCopy($event, row)"
            @cut="guardCopy($event, row)"
            @update:model-value="write"
          >
            <template #trail>
              <UiIconButton size="sm" :label="row.shown ? t('settings.mcpPairs.hideValue') : t('settings.mcpPairs.showValue')" @click="row.shown = !row.shown">
                <EyeOff v-if="row.shown" /><Eye v-else />
              </UiIconButton>
            </template>
          </UiInput>
          <UiIconButton size="sm" :label="t(`settings.mcpPairs.remove.${kind}`)" @click="removeRow(i)"><X /></UiIconButton>
        </div>
        <p v-if="problems[row.id]" :id="`pairs-msg-${row.id}`" class="pairs__msg">{{ problems[row.id] }}</p>
      </div>
    </div>
    <div class="pairs__foot">
      <UiButton class="pairs__add" @click="addRow">{{ t(`settings.mcpPairs.add.${kind}`) }}</UiButton>
    </div>
  </div>
</template>

<style scoped>
.pairs { padding: 0 24px; }
.pairs__item, .pairs__foot { padding: 8px 0; border-top: 1px solid var(--line-soft); }
.pairs__row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto; align-items: center; gap: 8px; }
.is-masked :deep(input) { -webkit-text-security: disc; }
.pairs__msg { margin: 4px 0 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--ripe-error-fg); text-wrap: pretty; }
</style>
