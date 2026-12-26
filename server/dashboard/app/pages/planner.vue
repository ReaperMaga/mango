<script setup lang="ts">
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsSection from '~/components/settings/SettingsSection.vue'
import EnvFact from '~/components/envs/EnvFact.vue'
import { useSession } from '@/stores/session'

/** The Planner lives in Mango; here is what it is and how to get to it. */
const { t } = useI18n()
useTitle(() => t('dashboard.nav.planner'))
const session = useSession()
const { data, error, loading, load } = useRead(() => session.loadInfo())
const steps = ['stepPlugin', 'stepSignIn', 'stepOpen'] as const
</script>

<template>
  <SettingsSection :title="t('dashboard.nav.planner')" :description="t('dashboard.planner.text')">
    <PageState v-if="!data" :error="error" :busy="loading" @retry="load" />
    <template v-else>
      <SettingsGroup :title="t('dashboard.planner.connect')">
        <ol class="pn">
          <li v-for="s in steps" :key="s">{{ t(`dashboard.planner.${s}`) }}</li>
        </ol>
      </SettingsGroup>
      <SettingsGroup>
        <EnvFact :label="t('dashboard.planner.address')" :value="data.planner.url">
          <template #end><CopyButton :value="data.planner.url" :what="data.planner.url" /></template>
        </EnvFact>
        <EnvFact :label="t('dashboard.planner.who')" :value="t('dashboard.planner.whoText')" />
      </SettingsGroup>
    </template>
  </SettingsSection>
</template>

<style scoped>
.pn { max-width: 60ch; margin: 0; padding: 0 24px 0 48px; }
.pn li { margin: 0 0 8px; text-wrap: pretty; }
.pn li::marker { color: var(--fg-subtle); font-variant-numeric: tabular-nums; }
@media (max-width: 720px) { .pn { padding: 0 16px 0 40px; } }
</style>
