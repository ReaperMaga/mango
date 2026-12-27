<script setup lang="ts">
import SettingsSection from '~/components/settings/SettingsSection.vue'

const { t } = useI18n()
useTitle(() => t('dashboard.state.notFoundTitle'))
</script>

<template>
  <SettingsSection :title="t('dashboard.state.notFoundTitle')" :description="t('dashboard.state.notFoundText')">
    <template #actions><NuxtLink to="/" class="btn btn--secondary btn--md">{{ t('dashboard.state.toOverview') }}</NuxtLink></template>
  </SettingsSection>
</template>
