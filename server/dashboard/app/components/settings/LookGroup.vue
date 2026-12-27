<script setup lang="ts">
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsRow from '~/components/settings/SettingsRow.vue'
import { LOCALES, type LocalePref } from '~/i18n/locales'
import { useWorkspace, type Theme } from '~/stores/workspace'

const { t } = useI18n()
const ws = useWorkspace()
const themes = computed(() => (['system', 'dark', 'light'] as const).map(value => ({ value, label: t(`appearance.theme.${value}`) })))
const languages = computed(() => [{ value: 'system' as LocalePref, label: t('general.language.system') }, ...Object.entries(LOCALES).map(([value, label]) => ({ value: value as LocalePref, label }))])
</script>

<template>
  <SettingsGroup :title="t('dashboard.settings.look')" :note="t('dashboard.settings.lookHint')">
    <SettingsRow v-slot="{ labelId }" :label="t('appearance.theme.label')">
      <UiSegmented :model-value="ws.theme" :options="themes" :labelledby="labelId" @update:model-value="ws.setTheme($event as Theme)" />
    </SettingsRow>
    <SettingsRow v-slot="{ labelId }" :label="t('general.language.label')">
      <UiSelect :model-value="ws.locale" :options="languages" :labelledby="labelId" @update:model-value="ws.setLocale($event as LocalePref)" />
    </SettingsRow>
  </SettingsGroup>
</template>
