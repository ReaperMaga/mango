<script setup lang="ts">
import { Minus, Plus } from 'lucide-vue-next'
import { useWorkspace, type CursorStyle } from '~/stores/workspace'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'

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

const shells = computed(() => ws.terminalProfiles.map(p => ({
  value: p.id,
  label: p.name,
  hint: [p.path, ...p.args].join(' '),
  aside: p.isDefault ? t('settings.terminal.systemDefault') : undefined,
})))
const shellWords = computed(() => ws.terminalProfiles.map(p => `${p.name} ${p.path}`).join(' '))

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
    <SettingsGroup>
      <SettingsRow :label="t('settings.terminal.shell')" :keywords="shellWords">
        <template #hint>
          <span v-if="missingChoice" class="warn" role="status">{{ t('settings.terminal.missing', { shell: ws.defaultTerminalProfile?.name ?? '' }) }}</span>
          <span v-else-if="ws.terminalProfilesLoading && !ws.terminalProfiles.length" role="status">{{ t('settings.terminal.looking') }}</span>
          <span v-else-if="!ws.terminalProfiles.length" role="status">{{ t('settings.terminal.none') }}</span>
          <template v-else>{{ t('settings.terminal.shellHint') }}</template>
        </template>
        <template #default="{ labelId: id }">
          <UiButton size="sm" variant="ghost" :loading="ws.terminalProfilesLoading" @click="ws.loadTerminalProfiles()">{{ t('settings.terminal.lookAgain') }}</UiButton>
          <UiSelect v-if="ws.terminalProfiles.length" :model-value="chosen ?? ''" :options="shells" :labelledby="id" :label="t('settings.terminal.shell')" @update:model-value="choose" />
        </template>
      </SettingsRow>

      <SettingsRow :label="t('settings.terminal.fontSize')" :hint="t('settings.terminal.fontSizeHint')">
        <template #default="{ labelId: id }">
          <div class="m-box" role="group" :aria-labelledby="id">
            <output class="m-box__v tabular" aria-live="polite">{{ t('settings.terminal.px', { n: ws.terminalFontSize }) }}</output>
            <UiIconButton size="sm" :label="t('settings.terminal.smaller')" :disabled="ws.terminalFontSize <= 9" @click="ws.setTerminalFontSize(ws.terminalFontSize - 0.5)"><Minus /></UiIconButton>
            <UiIconButton size="sm" :label="t('settings.terminal.larger')" :disabled="ws.terminalFontSize >= 22" @click="ws.setTerminalFontSize(ws.terminalFontSize + 0.5)"><Plus /></UiIconButton>
          </div>
        </template>
      </SettingsRow>

      <SettingsRow :label="t('settings.terminal.cursor')">
        <template #default="{ labelId: id }">
          <UiSegmented :model-value="ws.terminalCursorStyle" :options="cursors" :labelledby="id" @update:model-value="setCursor" />
        </template>
      </SettingsRow>

      <SettingsRow :label="t('settings.terminal.blink')">
        <template #default="{ labelId: id }">
          <UiSwitch :model-value="ws.terminalCursorBlink" :labelledby="id" @update:model-value="setBlink" />
        </template>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.warn { color: var(--ripe-waiting-fg); }
</style>
