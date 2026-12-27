<script setup lang="ts">
import SettingsSection from '~/components/settings/SettingsSection.vue'
import { useSession } from '@/stores/session'

/** A page for owners and admins. A member who opens its address is told so. */
const { t } = useI18n()
const session = useSession()
</script>

<template>
  <slot v-if="session.admin" />
  <SettingsSection v-else :title="t('dashboard.state.noAccessTitle')" :description="t('dashboard.state.noAccessText')">
    <template #actions><NuxtLink to="/" class="btn btn--secondary btn--md">{{ t('dashboard.state.toOverview') }}</NuxtLink></template>
  </SettingsSection>
</template>
