<script setup lang="ts">
import { ChevronRight, Plus, RotateCcw, X } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import {
  DEFAULT_SYSTEM_GROUPS, cleanExt, defaultOpener, extProblem, newRuleOpener, openersFor,
  type DefaultGroup, type FileOpener,
} from '~/utils/fileOpeners'
import SettingsGroup from './SettingsGroup.vue'
import SettingsSelect from './SettingsSelect.vue'

/**
 * Settings > Editor > File types: the user's own rules, one per extension (a Mango tab, the app the system
 * has for it, Mango's browser for what it can show), each overriding the type's built-in default; then the row that adds
 * one. The built-in defaults are only an overview, folded away until asked for. The rules and their checks
 * are `utils/fileOpeners.ts`; runnable types are refused there and by the backend.
 */
const { t } = useI18n()
const ws = useWorkspace()

const openerLabel = (o: FileOpener) => t(`settings.editor.fileTypes.opener.${o}`)
const rules = computed(() => [...ws.fileOpeners].sort((a, b) => a.ext.localeCompare(b.ext)))
const optionsFor = (ext: string) => openersFor(ext).map(value => ({ value, label: openerLabel(value) }))

function setOpener(ext: string, open: FileOpener) {
  ws.setFileOpeners(ws.fileOpeners.map(r => (r.ext === ext ? { ext, open } : r)))
}

const list = ref<HTMLElement | null>(null)
const input = ref<HTMLInputElement | null>(null)

function remove(ext: string) {
  const at = rules.value.findIndex(r => r.ext === ext)
  ws.setFileOpeners(ws.fileOpeners.filter(r => r.ext !== ext))
  // Focus goes to the row that took its place, else the field that adds one.
  void nextTick(() => {
    const next = rules.value[Math.min(at, rules.value.length - 1)]
    const el = next && list.value?.querySelector<HTMLElement>(`[data-ext="${next.ext}"] .ftypes__remove`)
    ;(el ?? input.value)?.focus()
  })
}

const typed = ref('')
/** Shown at once for a type that can't have a rule (runnable, taken); otherwise once someone tried to add it. */
const tried = ref(false)
const problem = computed(() => {
  const ext = cleanExt(typed.value)
  const p = extProblem(ext, ws.fileOpeners)
  if (!p || (!tried.value && p !== 'runnable' && p !== 'taken')) return null
  return t(`settings.editor.fileTypes.problem.${p}`, { ext })
})

/** A new rule starts away from the type's default, so adding one already changes something; its menu is opened to pick. */
function add() {
  const ext = cleanExt(typed.value)
  tried.value = true
  if (extProblem(ext, ws.fileOpeners)) return
  ws.setFileOpeners([...ws.fileOpeners, { ext, open: newRuleOpener(ext) }])
  typed.value = ''
  tried.value = false
  void nextTick(() => {
    const row = list.value?.querySelector<HTMLElement>(`[data-ext="${ext}"]`)
    row?.scrollIntoView({ block: 'nearest' })
    row?.querySelector<HTMLElement>('.ssel')?.click()
  })
}
watch(typed, () => { tried.value = false })

function restore() {
  ws.confirm = {
    title: t('settings.editor.fileTypes.restoreTitle'),
    body: t('settings.editor.fileTypes.restoreBody'),
    label: t('settings.editor.fileTypes.restoreConfirm'),
    run: () => ws.setFileOpeners([]),
  }
}

/* The built-in defaults: an overview, folded until asked for. */
const builtInOpen = ref(false)
const builtInCount = Object.values(DEFAULT_SYSTEM_GROUPS).flat().length
const overridden = computed(() => new Map(ws.fileOpeners.map(r => [r.ext, r.open])))
const kinds = Object.keys(DEFAULT_SYSTEM_GROUPS) as DefaultGroup[]
</script>

<template>
  <SettingsGroup :title="t('settings.editor.fileTypes.title')" :note="t('settings.editor.fileTypes.note')">
    <template v-if="rules.length" #actions>
      <UiButton size="sm" variant="ghost" class="ftypes__icon" @click="restore"><RotateCcw aria-hidden="true" />{{ t('settings.editor.fileTypes.restore') }}</UiButton>
    </template>
    <div class="ftypes">
      <ul v-if="rules.length" ref="list" class="ftypes__list">
        <li v-for="r in rules" :key="r.ext" class="ftypes__row" :data-ext="r.ext">
          <span :id="`ftype-${r.ext}`" class="ftypes__name">
            <span class="sr-only">{{ t('settings.editor.fileTypes.openIn', { ext: r.ext }) }}</span>
            <span class="ftypes__ext" aria-hidden="true">.{{ r.ext }}</span>
          </span>
          <span class="ftypes__default">{{ t('settings.editor.fileTypes.defaultIs', { opener: openerLabel(defaultOpener(r.ext)) }) }}</span>
          <SettingsSelect
            :model-value="r.open"
            :options="optionsFor(r.ext)"
            :labelledby="`ftype-${r.ext}`"
            :label="t('settings.editor.fileTypes.openIn', { ext: r.ext })"
            @update:model-value="v => setOpener(r.ext, v)"
          />
          <UiIconButton size="sm" class="ftypes__remove" :label="t('settings.editor.fileTypes.remove', { ext: r.ext })" @click="remove(r.ext)"><X /></UiIconButton>
        </li>
      </ul>
      <p v-else class="ftypes__empty">{{ t('settings.editor.fileTypes.empty') }}</p>
      <form class="ftypes__foot" @submit.prevent="add">
        <input
          ref="input"
          v-model="typed"
          class="ftypes__in"
          :class="{ 'is-error': problem }"
          type="text"
          :aria-label="t('settings.editor.fileTypes.newType')"
          :placeholder="t('settings.editor.fileTypes.placeholder')"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          :aria-invalid="!!problem || undefined"
          :aria-describedby="problem ? 'ftypes-msg' : undefined"
        >
        <UiButton size="sm" variant="ghost" type="submit" class="ftypes__icon"><Plus aria-hidden="true" />{{ t('settings.editor.fileTypes.add') }}</UiButton>
      </form>
      <p v-if="problem" id="ftypes-msg" class="ftypes__msg" role="alert">{{ problem }}</p>
    </div>
  </SettingsGroup>

  <SettingsGroup :title="t('settings.editor.fileTypes.builtIn')" :aside="t('settings.editor.fileTypes.builtInAside', { count: builtInCount })" bare>
    <template #actions>
      <UiButton size="sm" variant="ghost" class="ftypes__toggle" :class="{ 'is-open': builtInOpen }" :aria-expanded="builtInOpen" aria-controls="ftypes-builtin" @click="builtInOpen = !builtInOpen">
        <ChevronRight aria-hidden="true" />{{ builtInOpen ? t('settings.editor.fileTypes.hide') : t('settings.editor.fileTypes.show') }}
      </UiButton>
    </template>
    <UiReveal>
      <dl v-if="builtInOpen" id="ftypes-builtin" class="sgroup__card ftypes__builtin">
        <div v-for="k in kinds" :key="k" class="ftypes__kind">
          <dt class="ftypes__kindName">{{ t(`settings.editor.fileTypes.kinds.${k}`) }}</dt>
          <dd class="ftypes__exts">
            <span
              v-for="ext in DEFAULT_SYSTEM_GROUPS[k]"
              :key="ext"
              class="ftypes__ext"
              :class="{ 'is-overridden': overridden.has(ext) }"
              :title="overridden.has(ext) ? t('settings.editor.fileTypes.yourRule', { opener: openerLabel(overridden.get(ext)!) }) : undefined"
            >.{{ ext }}<span v-if="overridden.has(ext)" class="sr-only">, {{ t('settings.editor.fileTypes.yourRule', { opener: openerLabel(overridden.get(ext)!) }) }}</span></span>
          </dd>
        </div>
      </dl>
    </UiReveal>
  </SettingsGroup>
</template>

<style scoped>
.ftypes__list { margin: 0; padding: 0; list-style: none; }
.ftypes__row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-height: 42px;
  padding: var(--space-1) var(--space-2) var(--space-1) var(--space-4);
}
.ftypes__row + .ftypes__row, .ftypes__foot, .ftypes__empty { box-shadow: 0 -1px 0 var(--line-soft); }
.ftypes__empty:first-child { box-shadow: none; }
.ftypes__name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* A file extension: code-like, so monospace. */
.ftypes__ext { font-family: var(--font-mono); font-size: var(--text-sm); color: var(--fg); }
.ftypes__default { flex: none; font-size: var(--text-xs); color: var(--fg-faint); white-space: nowrap; }
.ftypes__row :deep(.ssel) { min-width: 140px; }
.ftypes__empty { margin: 0; padding: var(--space-3) var(--space-4); font-size: var(--text-sm); color: var(--fg-subtle); }
.ftypes__foot {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 46px;
  padding: var(--space-1) var(--space-3) var(--space-1) var(--space-4);
}
.ftypes__in {
  flex: 0 1 200px;
  height: 28px;
  min-width: 0;
  padding: 0 10px;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--fg);
  background: var(--bg-inset);
  border: 0;
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.ftypes__in::placeholder { color: var(--fg-faint); }
.ftypes__in:hover:not(:focus) { box-shadow: inset 0 0 0 1px var(--line-strong); }
.ftypes__in:focus-visible { outline: none; }
.ftypes__in:focus { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
.ftypes__in.is-error { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ripe-error) 60%, transparent); }
.ftypes__msg {
  margin: 0;
  padding: 0 var(--space-4) var(--space-3);
  font-size: var(--text-xs);
  line-height: var(--leading-tight);
  color: var(--ripe-error-fg);
  text-wrap: pretty;
}
.ftypes__icon :deep(svg), .ftypes__toggle :deep(svg) { width: 14px; height: 14px; }
.ftypes__toggle :deep(svg) { transition: transform var(--dur-fast) var(--ease-out); }
.ftypes__toggle.is-open :deep(svg) { transform: rotate(90deg); }

/* The built-in overview: one line per kind, its types as plain words. */
.ftypes__builtin { margin: 0; }
.ftypes__kind {
  display: flex;
  align-items: baseline;
  gap: var(--space-2) var(--space-6);
  padding: var(--space-3) var(--space-4);
}
.ftypes__kind + .ftypes__kind { box-shadow: 0 -1px 0 var(--line-soft); }
.ftypes__kindName { flex: 0 0 120px; font-size: var(--text-sm); color: var(--fg-subtle); }
.ftypes__exts { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-3); min-width: 0; margin: 0; }
.ftypes__exts .ftypes__ext { color: var(--fg-muted); }
/* A rule of the user's sends it elsewhere: the default no longer applies. */
.ftypes__exts .ftypes__ext.is-overridden { color: var(--fg-faint); text-decoration: line-through; text-decoration-color: var(--fg-faint); }
</style>
