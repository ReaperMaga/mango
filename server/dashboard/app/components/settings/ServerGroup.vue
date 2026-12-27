<script setup lang="ts">
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsRow from '~/components/settings/SettingsRow.vue'
import EnvFact from '~/components/envs/EnvFact.vue'
import { useSession } from '@/stores/session'

const { t } = useI18n()
const session = useSession()
const { data: info, error, loading, load } = useRead(() => session.loadInfo())
</script>

<template>
  <SettingsGroup :title="t('dashboard.settings.server')">
    <PageState v-if="!info" :error="error" :busy="loading" @retry="load" />
    <template v-else>
      <UpdateRows v-if="session.admin" />
      <EnvFact v-else :label="t('dashboard.settings.version')" :value="info.version" />
      <SettingsRow v-if="session.admin" stacked :label="t('dashboard.settings.sshKey')" :hint="t('dashboard.settings.sshKeyHint')">
        <CopyBox :value="info.sshPublicKey" :what="t('dashboard.key.name')" />
      </SettingsRow>
    </template>
  </SettingsGroup>
</template>
