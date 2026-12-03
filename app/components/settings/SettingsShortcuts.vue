<script setup lang="ts">
import { RotateCcw } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { FIXED_SHORTCUTS, SHORTCUTS, SHORTCUT_GROUPS, comboLabel, comboParts, eventCombo, refuse } from '~/utils/shortcuts'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import { pluginShortcutDefs } from '~/plugin-host/registry'

/**
 * Settings > Shortcuts: every key Mango answers to. Pick one, press the new combination.
 * While one is being recorded `ws.recordingShortcut` holds the app's own shortcuts still.
 */
const { t } = useI18n()
const ws = useWorkspace()
const mod = comboParts('Mod')[0]!

/** Every action a key may run: Mango's, then each running plugin's under the plugin's name. */
const allDefs = computed(() => [...SHORTCUTS, ...pluginShortcutDefs()])
const groups = computed(() => {
  const plugins = pluginShortcutDefs()
  const names = [...new Set(plugins.map(s => s.group))]
  return [
    ...SHORTCUT_GROUPS.map(g => ({ group: g as string, title: t(`shell.shortcuts.groups.${g.toLowerCase()}`), items: SHORTCUTS.filter(s => s.group === g) })),
    ...names.map(g => ({ group: g, title: g, items: plugins.filter(s => s.group === g) })),
  ]
})
const changed = computed(() => Object.keys(ws.shortcuts).length > 0)

/** The action being recorded, and why the last key was refused. */
const recording = ref<string | null>(null)
const problem = ref<string | null>(null)

function save(next: Record<string, string>) {
  ws.shortcuts = next
  ws.persist()
}

function assign(id: string, combo: string) {
  const def = allDefs.value.find(s => s.id === id)
  if (!def) return
  const next = { ...ws.shortcuts }
  if (combo === def.key) delete next[id]
  else next[id] = combo
  save(next)
}

function reset(id: string) {
  const next = { ...ws.shortcuts }
  delete next[id]
  save(next)
}

function stop() {
  recording.value = null
  problem.value = null
  ws.recordingShortcut = false
  window.removeEventListener('keydown', onKey, true)
}

function start(id: string) {
  if (recording.value === id) return stop()
  stop()
  recording.value = id
  ws.recordingShortcut = true
  window.addEventListener('keydown', onKey, true)
}

function onKey(e: KeyboardEvent) {
  const id = recording.value
  if (!id) return
  // Everything typed now is for the recorder, not for the app or the page.
  e.preventDefault()
  e.stopPropagation()
  if (e.repeat || /^(Shift|Control|Alt|Meta)$/.test(e.key)) return
  if (e.key === 'Escape') return stop()
  if (e.key === 'Backspace' || e.key === 'Delete') { assign(id, ''); return stop() }
  const combo = eventCombo(e)
  if (!combo) {
    problem.value = t('shell.shortcuts.hold', { mod })
    return
  }
  const why = refuse(combo, id, ws.bindings, allDefs.value)
  if (why) {
    problem.value = why
    return
  }
  assign(id, combo)
  stop()
}

/** Leaving the button (a click elsewhere, Tab) ends the recording. */
function onBlur(id: string) {
  if (recording.value === id) stop()
}

onBeforeUnmount(stop)
</script>

<template>
  <SettingsSection :title="t('shell.shortcuts.title')" :description="t('shell.shortcuts.description')">
    <template #actions>
      <UiButton size="sm" variant="ghost" :disabled="!changed" @click="save({})"><RotateCcw aria-hidden="true" />{{ t('shell.shortcuts.resetAll') }}</UiButton>
    </template>

    <SettingsGroup v-for="g in groups" :key="g.group" :title="g.title">
      <SettingsRow
        v-for="s in g.items"
        :key="s.id"
        class="keyrow"
        :label="s.label"
        :hint="recording === s.id && !problem ? t('shell.shortcuts.press', { mod }) : undefined"
      >
        <template v-if="recording === s.id && problem" #hint>
          <span class="bad" role="alert">{{ problem }}</span>
        </template>
        <template #default="{ labelId }">
          <UiIconButton
            v-if="ws.shortcuts[s.id] !== undefined"
            size="sm"
            :label="t('shell.shortcuts.reset', { label: s.label, key: comboLabel(s.key) })"
            @click="reset(s.id)"
          >
            <RotateCcw />
          </UiIconButton>
          <button
            type="button"
            class="key"
            :class="{ 'is-recording': recording === s.id, 'is-bad': recording === s.id && problem }"
            :aria-labelledby="labelId"
            :aria-pressed="recording === s.id"
            @click="start(s.id)"
            @blur="onBlur(s.id)"
          >
            <span v-if="recording === s.id" class="key__hint">{{ t('shell.shortcuts.pressKeys') }}</span>
            <template v-else-if="ws.bindings[s.id]">
              <kbd v-for="k in ws.keyParts(s.id)" :key="k">{{ k }}</kbd>
            </template>
            <span v-else class="key__none">{{ t('shell.shortcuts.notSet') }}</span>
          </button>
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('shell.shortcuts.alwaysOn')">
      <SettingsRow v-for="f in FIXED_SHORTCUTS" :key="f.label" class="keyrow" :label="f.label">
        <span class="key key--fixed">
          <kbd v-for="k in comboParts(f.key)" :key="k">{{ k }}</kbd>
        </span>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
/* Compact rows: a label and its keys on one line. */
.keyrow.srow { min-height: 40px; padding-top: 6px; padding-bottom: 6px; }
.bad { color: var(--ripe-error-fg); }

.key {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  min-width: 96px;
  min-height: 28px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px transparent;
  transition: background var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
button.key:hover { background: var(--bg-hover); }
button.key:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.key.is-recording { background: var(--bg-active); box-shadow: inset 0 0 0 1px var(--accent-ink); }
.key.is-bad { box-shadow: inset 0 0 0 1px var(--ripe-error); }
.key--fixed { cursor: default; }
.key__hint { font-size: var(--text-xs); color: var(--accent-ink); }
.key__none { font-size: var(--text-xs); color: var(--fg-subtle); }
</style>
