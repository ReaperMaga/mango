<script setup lang="ts">
import SettingsSection from './SettingsSection.vue'

const { t } = useI18n()
</script>

<template>
  <SettingsSection :title="t('settings.nav.server')" :description="t('settings.server.about')" />
</template>
