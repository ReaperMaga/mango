<script setup lang="ts">
import SettingsSection from '~/components/settings/SettingsSection.vue'
import { useSession } from '@/stores/session'

const { t } = useI18n()
useTitle(() => t('dashboard.nav.settings'))
const session = useSession()
</script>

<template>
  <SettingsSection :title="t('dashboard.nav.settings')">
    <AccountGroup />
    <LookGroup />
    <template v-if="session.admin">
      <GithubGroup />
      <BackupsGroup />
    </template>
    <ServerGroup />
  </SettingsSection>
</template>
