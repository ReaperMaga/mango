<script setup lang="ts">
import { LOCALES, type Locale, type LocalePref } from '~/i18n/locales'
import { useWorkspace } from '~/stores/workspace'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsSwitch from './SettingsSwitch.vue'
import SettingsSelect from './SettingsSelect.vue'
import type { OpenProjectIn } from '~/utils/openWhere'

/** Settings > General: the interface language, the questions Mango asks first, and where projects open. */
const { t } = useI18n()
const ws = useWorkspace()

const languages = computed<Array<{ value: LocalePref; label: string }>>(() => [
  { value: 'system', label: t('general.language.system') },
  ...(Object.keys(LOCALES) as Locale[]).map(value => ({ value, label: LOCALES[value] })),
])

/** Opening a project in a window that already holds others. */
const openIns = computed<Array<{ value: OpenProjectIn; label: string }>>(() => [
  { value: 'ask', label: t('general.windows.ask') },
  { value: 'this', label: t('general.windows.this') },
  { value: 'new', label: t('general.windows.new') },
])
</script>

<template>
  <SettingsSection :title="t('settings.nav.general')" :description="t('general.description')">
    <SettingsGroup :title="t('general.language.title')">
      <SettingsRow :label="t('general.language.label')" :hint="t('general.language.hint')">
        <template #default="{ labelId }">
          <SettingsSelect :model-value="ws.locale" :options="languages" :labelledby="labelId" :label="t('general.language.label')" @update:model-value="ws.setLocale" />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('general.confirm.title')">
      <SettingsRow :label="t('general.confirm.archive')">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="ws.confirmArchive" :labelledby="labelId" @update:model-value="v => { ws.confirmArchive = v; ws.persist() }" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('general.confirm.delete')" :hint="t('general.confirm.deleteHint')">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="ws.confirmDelete" :labelledby="labelId" @update:model-value="v => { ws.confirmDelete = v; ws.persist() }" />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('general.windows.title')">
      <SettingsRow :label="t('general.windows.openIn')" :hint="t('general.windows.openInHint')">
        <template #default="{ labelId }">
          <SettingsSelect :model-value="ws.openProjectIn" :options="openIns" :labelledby="labelId" @update:model-value="v => { ws.openProjectIn = v; ws.persist() }" />
        </template>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>
