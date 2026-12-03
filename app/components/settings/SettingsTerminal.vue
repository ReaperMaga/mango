<script setup lang="ts">
import { Check, Minus, Plus, RefreshCw } from 'lucide-vue-next'
import { useWorkspace, type CursorStyle } from '~/stores/workspace'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsItem from './SettingsItem.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsSegmented from './SettingsSegmented.vue'
import SettingsSwitch from './SettingsSwitch.vue'

const { t } = useI18n()
const ws = useWorkspace()

/** The shell new terminals use: the user's pick while it still exists, otherwise the system default. */
const chosen = computed(() => ws.defaultTerminalProfile?.id ?? null)
const systemDefault = computed(() => ws.terminalProfiles.find(p => p.isDefault) ?? null)
/** A saved choice whose shell is gone (uninstalled, other machine's settings). */
const missingChoice = computed(() =>
  !!ws.terminalProfileId && !ws.terminalProfilesLoading && ws.terminalProfiles.length > 0
  && !ws.terminalProfiles.some(p => p.id === ws.terminalProfileId))

function choose(id: string) {
  // Picking the system default again means "follow the system", so it keeps following if that changes.
  ws.setTerminalProfile(id === systemDefault.value?.id ? null : id)
}

/** The shells are one radio group: arrow keys move the choice, as native radios do. */
const shellList = ref<HTMLElement | null>(null)
function onShellKey(e: KeyboardEvent) {
  const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
  if (!step || !ws.terminalProfiles.length) return
  e.preventDefault()
  const list = ws.terminalProfiles
  const at = list.findIndex(p => p.id === chosen.value)
  const next = list[(at + step + list.length) % list.length]!
  choose(next.id)
  void nextTick(() => shellList.value?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus())
}

const cursors = computed<Array<{ value: CursorStyle; label: string }>>(() => [
  { value: 'bar', label: t('settings.terminal.bar') },
  { value: 'block', label: t('settings.terminal.block') },
  { value: 'underline', label: t('settings.terminal.underline') },
])
function setCursor(style: CursorStyle) {
  ws.terminalCursorStyle = style
  ws.persist()
}
function setBlink(on: boolean) {
  ws.terminalCursorBlink = on
  ws.persist()
}

onMounted(() => { if (!ws.terminalProfiles.length) ws.loadTerminalProfiles() })
</script>

<template>
  <SettingsSection :title="t('settings.nav.terminal')" :description="t('settings.terminal.description')">
    <SettingsGroup :title="t('settings.terminal.shell')" :note="t('settings.terminal.shellHint')">
      <template #actions>
        <UiButton size="sm" variant="ghost" :loading="ws.terminalProfilesLoading" @click="ws.loadTerminalProfiles()">
          <RefreshCw v-if="!ws.terminalProfilesLoading" />{{ t('settings.terminal.lookAgain') }}
        </UiButton>
      </template>

      <p v-if="missingChoice" class="note" role="status">
        {{ t('settings.terminal.missing', { shell: ws.defaultTerminalProfile?.name ?? '' }) }}
      </p>

      <div v-if="ws.terminalProfiles.length" ref="shellList" class="shells" role="radiogroup" :aria-label="t('settings.terminal.shell')" @keydown="onShellKey">
        <SettingsItem
          v-for="p in ws.terminalProfiles"
          :key="p.id"
          class="shell"
          :name="p.name"
          :meta="[[p.path, ...p.args].join(' ')]"
          meta-mono
          :keywords="p.isDefault ? t('settings.terminal.systemDefault') : undefined"
          role="radio"
          :aria-checked="chosen === p.id"
          :tabindex="chosen === p.id || (!chosen && p === ws.terminalProfiles[0]) ? 0 : -1"
          @click="choose(p.id)"
          @keydown.enter.space.prevent="choose(p.id)"
        >
          <template #name>
            {{ p.name }}<span v-if="p.isDefault" class="tag">{{ t('settings.terminal.systemDefault') }}</span>
          </template>
          <Check v-if="chosen === p.id" class="shell__check" aria-hidden="true" />
        </SettingsItem>
      </div>
      <p v-else-if="ws.terminalProfilesLoading" class="note" role="status">{{ t('settings.terminal.looking') }}</p>
      <p v-else class="note" role="status">{{ t('settings.terminal.none') }}</p>
    </SettingsGroup>

    <SettingsGroup :title="t('settings.terminal.look')">
      <SettingsRow :label="t('settings.terminal.fontSize')" :hint="t('settings.terminal.fontSizeHint')">
        <template #default="{ labelId: id }">
          <div class="stepper" role="group" :aria-labelledby="id">
            <UiIconButton size="sm" :label="t('settings.terminal.smaller')" :disabled="ws.terminalFontSize <= 9" @click="ws.setTerminalFontSize(ws.terminalFontSize - 0.5)"><Minus /></UiIconButton>
            <output class="stepper__value tabular" aria-live="polite">{{ ws.terminalFontSize }}<span class="stepper__unit">px</span></output>
            <UiIconButton size="sm" :label="t('settings.terminal.larger')" :disabled="ws.terminalFontSize >= 22" @click="ws.setTerminalFontSize(ws.terminalFontSize + 0.5)"><Plus /></UiIconButton>
          </div>
        </template>
      </SettingsRow>

      <SettingsRow :label="t('settings.terminal.cursor')">
        <template #default="{ labelId: id }">
          <SettingsSegmented :model-value="ws.terminalCursorStyle" :options="cursors" :labelledby="id" @update:model-value="setCursor" />
        </template>
      </SettingsRow>

      <SettingsRow :label="t('settings.terminal.blink')">
        <template #default="{ labelId: id }">
          <SettingsSwitch :model-value="ws.terminalCursorBlink" :labelledby="id" @update:model-value="setBlink" />
        </template>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.note { margin: 0; padding: var(--space-3) var(--space-4); font-size: var(--text-sm); color: var(--fg-subtle); text-wrap: pretty; }
.note + .shells { box-shadow: 0 -1px 0 var(--line-soft); }

/* The shells: rows of the group's card, the chosen one marked at its end. */
.shells { border-radius: inherit; }
.shells > :not([style*='display: none']) ~ * { box-shadow: 0 -1px 0 var(--line-soft); }
.shell { cursor: pointer; outline: none; }
.shell:hover { background: var(--bg-hover); }
.shell:focus-visible { box-shadow: inset 0 0 0 2px var(--focus-ring) !important; }
.shell__check { width: 15px; height: 15px; color: var(--accent-ink); }
.tag {
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  box-shadow: inset 0 0 0 1px var(--line);
  font-size: var(--text-2xs);
  font-weight: 500;
  color: var(--fg-subtle);
  white-space: nowrap;
}

.stepper { display: flex; align-items: center; gap: var(--space-1); }
.stepper__value {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-1);
  width: 72px;
  height: 28px;
  padding: 0 var(--space-2) 0 10px;
  border-radius: var(--radius-sm);
  background: var(--bg-canvas);
  box-shadow: inset 0 0 0 1px var(--line);
  font-size: var(--text-sm);
  color: var(--fg);
}
.stepper__unit { font-size: var(--text-xs); color: var(--fg-faint); }
</style>
