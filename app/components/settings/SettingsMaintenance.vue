<script setup lang="ts">
import SettingsSection from './SettingsSection.vue'
import SettingsAbout from './SettingsAbout.vue'
import SettingsUpdates from './SettingsUpdates.vue'

/** Settings > Maintenance: updates, and which version is running. "What's new" (the changelog) is at the rail's foot. */
const { t } = useI18n()
</script>

<template>
  <SettingsSection :title="t('settings.nav.maintenance')" :description="t('settings.maintenance')">
    <SettingsUpdates />
    <SettingsAbout />
  </SettingsSection>
</template>
