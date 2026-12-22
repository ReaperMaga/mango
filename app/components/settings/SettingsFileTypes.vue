<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import {
  DEFAULT_SYSTEM_GROUPS, cleanExt, defaultOpener, extProblem, newRuleOpener, openersFor,
  type DefaultGroup, type FileOpener,
} from '~/utils/fileOpeners'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'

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

const list = ref<{ $el: HTMLElement } | null>(null)
const input = ref<{ focus: () => void } | null>(null)

function remove(ext: string) {
  const at = rules.value.findIndex(r => r.ext === ext)
  ws.setFileOpeners(ws.fileOpeners.filter(r => r.ext !== ext))
  // Focus goes to the row that took its place, else the field that adds one.
  void nextTick(() => {
    const next = rules.value[Math.min(at, rules.value.length - 1)]
    const el = next && list.value?.$el.querySelector<HTMLElement>(`[data-ext="${next.ext}"] .ftypes__remove`)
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
    const row = list.value?.$el.querySelector<HTMLElement>(`[data-ext="${ext}"]`)
    row?.scrollIntoView({ block: 'nearest' })
    row?.querySelector<HTMLElement>('button.m-box')?.click()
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
  <SettingsGroup ref="list" :title="t('settings.editor.fileTypes.title')" :note="t('settings.editor.fileTypes.note')">
    <template v-if="rules.length" #actions>
      <UiButton size="sm" variant="ghost" @click="restore">{{ t('settings.editor.fileTypes.restore') }}</UiButton>
    </template>
    <SettingsRow
      v-for="r in rules"
      :key="r.ext"
      :data-ext="r.ext"
      :label="`.${r.ext}`"
      :hint="t('settings.editor.fileTypes.defaultIs', { opener: openerLabel(defaultOpener(r.ext)) })"
    >
      <template #label>
        <span class="sr-only">{{ t('settings.editor.fileTypes.openIn', { ext: r.ext }) }}</span>
        <span class="m-mono" aria-hidden="true">.{{ r.ext }}</span>
      </template>
      <template #default="{ labelId }">
        <UiIconButton size="sm" class="ftypes__remove" :label="t('settings.editor.fileTypes.remove', { ext: r.ext })" @click="remove(r.ext)"><X /></UiIconButton>
        <UiSelect
          :model-value="r.open"
          :options="optionsFor(r.ext)"
          :labelledby="labelId"
          :label="t('settings.editor.fileTypes.openIn', { ext: r.ext })"
          @update:model-value="v => setOpener(r.ext, v)"
        />
      </template>
    </SettingsRow>

    <form @submit.prevent="add">
      <SettingsRow :label="t('settings.editor.fileTypes.newType')">
        <template #hint>
          <span v-if="problem" id="ftypes-msg" class="bad" role="alert">{{ problem }}</span>
          <template v-else>{{ rules.length ? t('settings.editor.fileTypes.newHint') : t('settings.editor.fileTypes.empty') }}</template>
        </template>
        <template #default="{ labelId }">
          <UiInput
            ref="input"
            v-model="typed"
            mono
            :invalid="!!problem"
            :aria-labelledby="labelId"
            :placeholder="t('settings.editor.fileTypes.placeholder')"
            autocapitalize="off"
            :aria-describedby="problem ? 'ftypes-msg' : undefined"
          />
          <UiButton type="submit">{{ t('settings.editor.fileTypes.add') }}</UiButton>
        </template>
      </SettingsRow>
    </form>
  </SettingsGroup>

  <SettingsGroup :title="t('settings.editor.fileTypes.builtIn')" :aside="t('settings.editor.fileTypes.builtInAside', { count: builtInCount })">
    <template #actions>
      <UiButton size="sm" variant="ghost" :aria-expanded="builtInOpen" aria-controls="ftypes-builtin" @click="builtInOpen = !builtInOpen">
        {{ builtInOpen ? t('settings.editor.fileTypes.hide') : t('settings.editor.fileTypes.show') }}
      </UiButton>
    </template>
    <dl v-if="builtInOpen" id="ftypes-builtin" class="ftypes__builtin">
      <div v-for="k in kinds" :key="k" class="ftypes__kind">
        <dt>{{ t(`settings.editor.fileTypes.kinds.${k}`) }}</dt>
        <dd>
          <span
            v-for="ext in DEFAULT_SYSTEM_GROUPS[k]"
            :key="ext"
            class="m-mono"
            :class="{ 'is-overridden': overridden.has(ext) }"
            :title="overridden.has(ext) ? t('settings.editor.fileTypes.yourRule', { opener: openerLabel(overridden.get(ext)!) }) : undefined"
          >.{{ ext }}<span v-if="overridden.has(ext)" class="sr-only">, {{ t('settings.editor.fileTypes.yourRule', { opener: openerLabel(overridden.get(ext)!) }) }}</span></span>
        </dd>
      </div>
    </dl>
  </SettingsGroup>
</template>

<style scoped>
.bad { color: var(--ripe-error-fg); }
.ftypes__builtin { margin: 0; }
.ftypes__kind { position: relative; display: grid; grid-template-columns: 176px minmax(0, 1fr); gap: 8px; padding: 10px 24px; }
.ftypes__kind::before { content: ''; position: absolute; inset: 0 24px auto; border-top: 1px solid var(--line-soft); }
.ftypes__kind dd { display: flex; flex-wrap: wrap; gap: 0 12px; margin: 0; color: var(--fg-muted); }
/* A rule of the user's sends it elsewhere: the default no longer applies. */
.is-overridden { color: var(--fg-subtle); text-decoration: line-through; }
</style>
