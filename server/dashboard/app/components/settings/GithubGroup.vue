<script setup lang="ts">
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsRow from '~/components/settings/SettingsRow.vue'
import EnvFact from '~/components/envs/EnvFact.vue'
import { useWorkspace } from '~/stores/workspace'
import { api } from '@/api/http'
import type { GithubApp, PersonRow } from '@/api/types'
import { useSession } from '@/stores/session'

/** "Sign in with GitHub" for this server: the owner's own OAuth app, and which organisations may join by themselves. */
const { t } = useI18n()
const session = useSession()
const ws = useWorkspace()
const { data: app, error: readError, loading, load } = useRead(() => api<GithubApp>('GET', '/api/github'))
const editing = ref(false)
const { busy, error, run } = useDo()
const on = computed(() => !!app.value?.clientId && app.value.hasSecret)

async function saved() {
  await Promise.all([load(), session.load()])
}
/** Who is left outside is known before asking, not after. */
const askOff = () => run('look', async () => {
  const stranded = (await api<PersonRow[]>('GET', '/api/people')).filter(p => !p.password)
  ws.confirm = {
    title: t('dashboard.settings.githubTurnOffTitle'),
    body: [t('dashboard.settings.githubTurnOffBody'), stranded.length ? t('dashboard.settings.githubStranded', { names: stranded.map(p => p.name).join(', ') }) : ''].filter(Boolean).join(' '),
    label: t('dashboard.settings.githubTurnOff'),
    danger: true,
    run: () => void run('off', async () => { await api('DELETE', '/api/github'); await saved() }),
  }
})
</script>

<template>
  <SettingsGroup :title="t('dashboard.settings.githubSignIn')">
    <template v-if="on" #actions>
      <UiButton variant="ghost" size="sm" :loading="!!busy" @click="askOff">{{ t('dashboard.settings.githubTurnOff') }}</UiButton>
      <UiButton variant="ghost" size="sm" @click="editing = true">{{ t('dashboard.lore.change') }}</UiButton>
    </template>
    <PageState v-if="!app" :error="readError" :busy="loading" @retry="load" />
    <SettingsRow v-else-if="!on" :label="t('dashboard.settings.githubOff')">
      <UiButton @click="editing = true">{{ t('dashboard.settings.githubSetUp') }}</UiButton>
    </SettingsRow>
    <template v-else>
      <EnvFact :label="t('dashboard.settings.githubApp')" :value="app.clientId"><template #end><UiStatus tone="good">{{ t('dashboard.settings.githubOn') }}</UiStatus></template></EnvFact>
      <EnvFact :label="t('dashboard.settings.secret')" :value="t('dashboard.settings.secretSaved')" />
      <EnvFact :label="t('dashboard.settings.githubOrgs')" :value="app.orgs.join(', ') || t('dashboard.settings.githubNoOrgs')" />
    </template>
    <FormError class="gg__e" :text="error" />
    <GithubDialog v-if="app" :open="editing" :app="app" @close="editing = false" @saved="saved" />
  </SettingsGroup>
</template>

<style scoped>
.gg__e { padding: 8px 24px; }
@media (max-width: 720px) { .gg__e { padding: 8px 16px; } }
</style>
