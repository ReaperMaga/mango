<script setup lang="ts">
import { Eye, EyeOff, X } from 'lucide-vue-next'
import { applyEntries, entriesFromPaste, isValidKey, parseEnv } from '~/utils/dotenv'

/**
 * An env file as rows of name and value (rows of the Environment variables group). The file's text stays the source of truth: rows are
 * parsed from it, and every edit is written back with `applyEntries` against the text the rows
 * came from, so comments, order and quoting of the lines nobody touched come through unchanged.
 * Values are secrets: masked until shown, never logged. `revealed` is the section's one
 * "Show values" switch (in memory only); each row's eye shows or hides that row on its own.
 */
const { t } = useI18n()
const props = defineProps<{ text: string; docKey: string; revealed: boolean }>()
const emit = defineEmits<{ 'update:text': [text: string]; 'invalid': [count: number] }>()

interface Row { id: number; key: string; value: string; line: number | null; shown: boolean }

let seq = 0
/** The text the rows were parsed from; their `line`s point into it. */
let base = ''
/** The last text these rows wrote, to tell our own edits from a change made elsewhere (Raw, revert, reload). */
let lastWritten: string | null = null
let lastKey = ''
const rows = ref<Row[]>([])
const list = ref<HTMLElement | null>(null)
const rootEl = ref<HTMLElement | null>(null)

function sync(text: string) {
  base = text
  lastWritten = text
  rows.value = parseEnv(text).map(e => ({ id: ++seq, key: e.key, value: e.value, line: e.line, shown: props.revealed }))
}
watch(() => [props.docKey, props.text] as const, ([key, text]) => {
  if (key !== lastKey || text !== lastWritten) sync(text)
  lastKey = key
}, { immediate: true })

/** Rows without a name are left out of the file until they get one. */
function write() {
  const entries = rows.value
    .filter(r => r.key.trim() !== '')
    .map(r => ({ key: r.key.trim(), value: r.value, line: r.line }))
  const text = applyEntries(base, entries)
  lastWritten = text
  emit('update:text', text)
}

/* ---------- checks ---------- */

const problems = computed(() => {
  const out: Record<number, { tone: 'error' | 'warn' | 'note'; text: string }> = {}
  const lastIndex = new Map<string, number>()
  rows.value.forEach((r, i) => { const k = r.key.trim(); if (k) lastIndex.set(k, i) })
  rows.value.forEach((r, i) => {
    const k = r.key.trim()
    if (!k) {
      if (r.value) out[r.id] = { tone: 'note', text: t('settings.mcpPairs.nameless') }
    } else if (!isValidKey(k)) {
      out[r.id] = { tone: 'error', text: t('settings.envFields.badName') }
    } else if ((lastIndex.get(k) ?? i) > i) {
      out[r.id] = { tone: 'warn', text: t('settings.envFields.again', { name: k }) }
    }
  })
  return out
})
const invalidCount = computed(() => Object.values(problems.value).filter(p => p.tone === 'error').length)
watch(invalidCount, n => emit('invalid', n), { immediate: true })

/**
 * What the rows don't show, so it's clear it is kept: comments, and lines that are not a variable
 * this view can read (an invalid name written in Raw, say). Removing every entry leaves exactly those.
 */
const leftover = computed(() => {
  void rows.value.length
  const rest = applyEntries(base, []).split(/\r?\n/).filter(l => l.trim() !== '')
  const comments = rest.filter(l => /^\s*#/.test(l)).length
  return { comments, stray: rest.length - comments }
})

/* ---------- showing values ---------- */

/* The section's switch shows or hides every row; a row's eye overrides it for that row. */
watch(() => props.revealed, (on) => { for (const r of rows.value) r.shown = on })

/**
 * A hidden value is masked with `-webkit-text-security`, not `type="password"`, so password
 * managers leave it alone; copying or cutting it must not hand out what the mask hides.
 */
function guardCopy(e: ClipboardEvent, row: Row) {
  if (!row.shown) e.preventDefault()
}

/* ---------- editing ---------- */

function focusInput(id: number, which: 'key' | 'value') {
  void nextTick(() => list.value?.querySelector<HTMLInputElement>(`[data-row="${id}"][data-part="${which}"]`)?.focus())
}

function addRow() {
  const row: Row = { id: ++seq, key: '', value: '', line: null, shown: true }
  rows.value.push(row)
  focusInput(row.id, 'key')
}

function removeRow(i: number) {
  const [gone] = rows.value.splice(i, 1)
  if (!gone) return
  write()
  const next = rows.value[i] ?? rows.value[i - 1]
  if (next) focusInput(next.id, 'key')
  else void nextTick(() => rootEl.value?.querySelector<HTMLElement>('.envf__add')?.focus())
}

function onKeyEnter(row: Row) {
  focusInput(row.id, 'value')
}

/** Enter in a value goes on to the next row, or starts a new one after the last. */
function onValueEnter(i: number) {
  const next = rows.value[i + 1]
  if (next) focusInput(next.id, 'value')
  else addRow()
}

/** `KEY=value` lines pasted into a name become rows of their own. */
function onKeyPaste(e: ClipboardEvent, row: Row) {
  const text = e.clipboardData?.getData('text/plain') ?? ''
  if (!text.includes('=') && !/\n/.test(text.trim())) return
  const found = entriesFromPaste(text)
  if (!found.length) return
  e.preventDefault()
  const fresh = found.map(f => ({ id: ++seq, key: f.key, value: f.value, line: null as number | null, shown: props.revealed }))
  // An empty row takes the first pasted variable; the rest go after the last row.
  if (!row.key.trim() && !row.value) {
    const first = fresh.shift()!
    row.key = first.key
    row.value = first.value
  }
  rows.value.push(...fresh)
  write()
  const last = fresh[fresh.length - 1] ?? row
  focusInput(last.id, 'value')
}

defineExpose({ addRow })
</script>

<template>
  <!-- Rows of the variables group: one per variable, then the row that adds one -->
  <div ref="rootEl" class="envf">
    <div v-if="rows.length" ref="list" class="envf__list">
      <div v-for="(row, i) in rows" :key="row.id" class="envf__item">
        <div class="envf__row" role="group" :aria-label="row.key.trim() || t('settings.mcpPairs.new.variable')">
          <UiInput
            v-model="row.key"
            mono
            :class="{ 'is-warn': problems[row.id]?.tone === 'warn' }"
            :invalid="problems[row.id]?.tone === 'error'"
            :data-row="row.id"
            data-part="key"
            :aria-label="t('settings.envFields.name')"
            placeholder="NAME"
            autocapitalize="off"
            :aria-describedby="problems[row.id] ? `envf-msg-${row.id}` : undefined"
            @update:model-value="write"
            @paste="onKeyPaste($event, row)"
            @keydown.enter.prevent="onKeyEnter(row)"
          />
          <UiInput
            v-model="row.value"
            mono
            :class="{ 'is-masked': !row.shown }"
            :data-row="row.id"
            data-part="value"
            :aria-label="row.shown ? t('settings.mcpPairs.value') : t('settings.mcpPairs.valueHidden')"
            :placeholder="t('settings.mcpPairs.valuePlaceholder')"
            autocapitalize="off"
            data-1p-ignore
            data-lpignore="true"
            @copy="guardCopy($event, row)"
            @cut="guardCopy($event, row)"
            @update:model-value="write"
            @keydown.enter.prevent="onValueEnter(i)"
          >
            <template #trail>
              <UiIconButton size="sm" :label="row.shown ? t('settings.mcpPairs.hideValue') : t('settings.mcpPairs.showValue')" @click="row.shown = !row.shown">
                <EyeOff v-if="row.shown" /><Eye v-else />
              </UiIconButton>
            </template>
          </UiInput>
          <UiIconButton size="sm" :label="t('settings.mcpPairs.remove.variable')" @click="removeRow(i)"><X /></UiIconButton>
        </div>
        <p
          v-if="problems[row.id]"
          :id="`envf-msg-${row.id}`"
          class="envf__msg"
          :class="`is-${problems[row.id]!.tone}`"
        >
          {{ problems[row.id]!.text }}
        </p>
      </div>
    </div>

    <i18n-t v-if="!rows.length" keypath="settings.envFields.empty" tag="p" scope="global" class="envf__empty">
      <template #example><span class="m-mono">NAME=value</span></template>
    </i18n-t>

    <div class="envf__foot">
      <UiButton class="envf__add" @click="addRow">{{ t('settings.mcpPairs.add.variable') }}</UiButton>
      <p v-if="leftover.stray" class="envf__hint is-warn">
        {{ t('settings.envFields.stray', leftover.stray) }}
      </p>
      <p v-else-if="leftover.comments" class="envf__hint">{{ t('settings.envFields.comments') }}</p>
    </div>
  </div>
</template>

<style scoped>
.envf { padding: 0 24px; }
.envf__item, .envf__foot, .envf__empty { padding: 8px 0; border-top: 1px solid var(--line-soft); }
.envf__empty { margin: 0; color: var(--fg-subtle); }
.envf__row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto; align-items: center; gap: 8px; }
.is-masked :deep(input) { -webkit-text-security: disc; }
.m-box.is-warn { border-color: var(--ripe-waiting); }
.envf__msg { margin: 4px 0 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); text-wrap: pretty; }
.envf__msg.is-error { color: var(--ripe-error-fg); }
.envf__msg.is-warn, .envf__hint.is-warn { color: var(--ripe-waiting-fg); }
.envf__foot { display: flex; align-items: center; gap: 16px; }
.envf__hint { flex: 1; margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); text-align: right; text-wrap: pretty; }
</style>
