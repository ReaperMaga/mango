<script setup lang="ts">
import { Eye, EyeOff, Plus, X } from 'lucide-vue-next'
import { applyEntries, entriesFromPaste, isValidKey, parseEnv } from '~/utils/dotenv'

/**
 * An env file as rows of name and value (rows of the Environment variables card). The file's text stays the source of truth: rows are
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
  <!-- Rows of the variables card: one per variable, then the row that adds one -->
  <div ref="rootEl" class="envf">
    <div v-if="rows.length" ref="list" class="envf__list">
      <div class="envf__row envf__labels" aria-hidden="true">
        <span>{{ t('settings.envFields.name') }}</span>
        <span>{{ t('settings.mcpPairs.value') }}</span>
      </div>
      <div v-for="(row, i) in rows" :key="row.id" class="envf__item">
        <div class="envf__row" role="group" :aria-label="row.key.trim() || t('settings.mcpPairs.new.variable')">
          <input
            v-model="row.key"
            class="envf__in envf__key input-compact"
            :class="{ 'is-error': problems[row.id]?.tone === 'error', 'is-warn': problems[row.id]?.tone === 'warn' }"
            :data-row="row.id"
            data-part="key"
            type="text"
            :aria-label="t('settings.envFields.name')"
            placeholder="NAME"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            :aria-invalid="problems[row.id]?.tone === 'error' || undefined"
            :aria-describedby="problems[row.id] ? `envf-msg-${row.id}` : undefined"
            @input="write"
            @paste="onKeyPaste($event, row)"
            @keydown.enter.prevent="onKeyEnter(row)"
          >
          <div class="envf__value input-compact">
            <input
              v-model="row.value"
              class="envf__in"
              :class="{ 'is-masked': !row.shown }"
              :data-row="row.id"
              data-part="value"
              type="text"
              :aria-label="row.shown ? t('settings.mcpPairs.value') : t('settings.mcpPairs.valueHidden')"
              :placeholder="t('settings.mcpPairs.valuePlaceholder')"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              data-1p-ignore
              data-lpignore="true"
              @copy="guardCopy($event, row)"
              @cut="guardCopy($event, row)"
              @input="write"
              @keydown.enter.prevent="onValueEnter(i)"
            >
            <UiIconButton size="sm" :label="row.shown ? t('settings.mcpPairs.hideValue') : t('settings.mcpPairs.showValue')" :active="row.shown" @click="row.shown = !row.shown">
              <EyeOff v-if="row.shown" /><Eye v-else />
            </UiIconButton>
          </div>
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
      <template #example><code>NAME=value</code></template>
    </i18n-t>

    <div class="envf__foot">
      <UiButton size="sm" variant="ghost" class="envf__add" @click="addRow"><Plus />{{ t('settings.mcpPairs.add.variable') }}</UiButton>
      <p v-if="leftover.stray" class="envf__hint is-warn">
        {{ t('settings.envFields.stray', leftover.stray) }}
      </p>
      <p v-else-if="leftover.comments" class="envf__hint">{{ t('settings.envFields.comments') }}</p>
    </div>
  </div>
</template>

<style scoped>
.envf__list { display: grid; gap: var(--space-2); padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4); }
.envf__item { min-width: 0; }
.envf__row {
  display: grid;
  grid-template-columns: minmax(0, 0.85fr) minmax(0, 1fr) var(--space-6);
  align-items: center;
  gap: var(--space-2);
}
.envf__labels { color: var(--fg-muted); font-weight: 540; font-size: var(--text-sm); }
.envf__in {
  min-width: 0;
  padding: 0 var(--space-2);
  font-family: var(--font-mono);
  font-size: var(--text-sm);
}
.envf__key.input-compact, .envf__value { height: calc(var(--space-8) + var(--space-1)); }
.envf__value { display: flex; align-items: center; padding-right: var(--space-1); }
.envf__value .envf__in { flex: 1; height: 100%; background: transparent; border: 0; outline: none; }
.envf__in::placeholder { color: var(--fg-subtle); }
.envf__in.is-masked { -webkit-text-security: disc; }
.envf__key.is-warn { border-color: var(--ripe-waiting); }
.envf__foot { border-top: 1px solid var(--line-soft); }

.envf__msg {
  margin: var(--space-1) 0 0;
  font-size: var(--text-xs);
  line-height: var(--leading-tight);
  text-wrap: pretty;
}
.envf__msg.is-error { color: var(--ripe-error-fg); }
.envf__msg.is-warn { color: var(--ripe-waiting-fg); }
.envf__msg.is-note { color: var(--fg-subtle); }

.envf__empty { margin: 0; padding: var(--space-3) var(--space-4); font-size: var(--text-sm); color: var(--fg-subtle); }
.envf__empty code { font-size: var(--text-xs); color: var(--fg-muted); }

.envf__foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-3);
  min-height: 42px;
  padding: var(--space-1) var(--space-4) var(--space-1) var(--space-2);
}
.envf__hint { margin: 0 0 0 auto; font-size: var(--text-xs); color: var(--fg-faint); text-align: right; text-wrap: pretty; }
.envf__hint.is-warn { color: var(--ripe-waiting-fg); }
.envf :deep(.btn svg) { width: 14px; height: 14px; }
</style>
