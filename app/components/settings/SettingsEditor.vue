<script setup lang="ts">
import { useWorkspace } from '~/stores/workspace'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsSwitch from './SettingsSwitch.vue'
import SettingsLanguageServers from './SettingsLanguageServers.vue'
import SettingsFileTypes from './SettingsFileTypes.vue'

/** Settings > Editor: how file tabs save and move, where file types open, and whether they may use language servers. */
const { t } = useI18n()
const ws = useWorkspace()
</script>

<template>
  <SettingsSection :title="t('settings.nav.editor')" :description="t('settings.editor.description')">
    <SettingsGroup :title="t('settings.editor.editing')">
      <SettingsRow :label="t('settings.editor.autoSave')" :hint="t('settings.editor.autoSaveHint')">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="ws.editorAutoSave" :labelledby="labelId" @update:model-value="v => ws.setEditor({ editorAutoSave: v })" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('settings.editor.smooth')">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="ws.editorSmoothCaret" :labelledby="labelId" @update:model-value="v => ws.setEditor({ editorSmoothCaret: v })" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('settings.editor.minimap')">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="ws.editorMinimap" :labelledby="labelId" @update:model-value="v => ws.setEditor({ editorMinimap: v })" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('settings.editor.previewTabs')" :hint="t('settings.editor.previewTabsHint')">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="ws.editorPreviewTabs" :labelledby="labelId" @update:model-value="v => ws.setEditor({ editorPreviewTabs: v })" />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsFileTypes />

    <SettingsLanguageServers />
  </SettingsSection>
</template>
