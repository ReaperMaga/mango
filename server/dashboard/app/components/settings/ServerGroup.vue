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
      <EnvFact :label="t('dashboard.settings.version')" :value="info.update ? info.version : t('dashboard.settings.newest', { version: info.version })">
        <template v-if="info.update" #end>
          <UiStatus tone="warn">{{ t('dashboard.settings.updateTo', { latest: info.update.latest }) }}</UiStatus>
          <a v-if="session.admin" class="btn btn--ghost btn--sm" :href="info.update.url" target="_blank" rel="noopener noreferrer">{{ t('dashboard.settings.updateHow') }}</a>
        </template>
      </EnvFact>
      <SettingsRow v-if="session.admin" stacked :label="t('dashboard.settings.sshKey')" :hint="t('dashboard.settings.sshKeyHint')">
        <CopyBox :value="info.sshPublicKey" :what="t('dashboard.key.name')" />
      </SettingsRow>
    </template>
  </SettingsGroup>
</template>
