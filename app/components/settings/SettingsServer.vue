<script setup lang="ts">
import { CloudCog, Ellipsis, LogOut, RefreshCw } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import { openExternal } from '~/composables/useBackend'
import { useEnvironments } from '~/stores/environments'
import { useMangoServer } from '~/stores/mangoServer'
import { useWorkspace } from '~/stores/workspace'
import SettingsGroup from './SettingsGroup.vue'
import SettingsItem from './SettingsItem.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsSection from './SettingsSection.vue'
import SettingsServerEnvs from './SettingsServerEnvs.vue'
import SettingsServerServices from './SettingsServerServices.vue'

/**
 * Settings > Mango Server: the server someone runs for their computers and their team, when there is one. Without it the
 * page is a sentence and an address; connected, it shows the server, its services and the environments shared through it.
 */
const GUIDE = 'https://github.com/ReaperMaga/mango/blob/main/docs/guide/mango-server.md'

const { t } = useI18n()
const server = useMangoServer()
const envs = useEnvironments()
const ws = useWorkspace()

const address = ref('')
const addressId = useId()
const connect = () => { if (address.value.trim()) void server.connect(address.value) }
/* A sign-in waiting in the browser goes on while another page of Settings is looked at. */
const waitingFor = computed(() => { try { return new URL(server.asked!.verificationUrl).host } catch { return '' } })
const problem = computed(() => server.connectError ?? (server.refusal ? t(`settings.server.refusal.${server.refusal}`) : null))

onMounted(() => { if (server.account) void server.refresh() })

const status = computed(() => {
  const l = server.look
  if (!l) return { tone: 'busy' as const, word: t('settings.server.state.looking'), hint: null }
  switch (l.state) {
    case 'ok': return { tone: 'good' as const, word: t('settings.server.state.ok'), hint: null }
    case 'offline': return { tone: 'bad' as const, word: t('settings.server.state.offline'), hint: [l.problem, t('settings.server.offlineHint')].filter(Boolean).join(' ') }
    case 'signedOut': return { tone: 'warn' as const, word: t('settings.server.state.signedOut'), hint: t('settings.server.signedOutHint') }
  }
  return { tone: 'idle' as const, word: '', hint: null }
})
const meta = computed(() => {
  const me = server.account?.me
  return me ? [`${me.name} (@${me.handle})`, t(`settings.server.roles.${me.role}`), server.look?.version && `Mango Server ${server.look.version}`] : []
})

const disconnectError = ref<string | null>(null)
function askDisconnect() {
  const name = server.host
  const taken = envs.hosts.filter(h => h.knownHosts).map(h => h.name)
  disconnectError.value = null
  ws.confirm = {
    title: t('settings.server.disconnectTitle', { server: name }),
    body: [t('settings.server.disconnectBody'), taken.length ? t('settings.server.disconnectTaken', { names: taken.join(', ') }) : ''].filter(Boolean).join(' '),
    label: t('settings.server.disconnect'),
    danger: true,
    run: async () => {
      try {
        const left = await server.disconnect()
        if (!left.told) ws.notice(t('settings.server.left.title'), t('settings.server.left.untold', { server: name }))
        else if (left.unreachable.length) ws.notice(t('settings.server.left.title'), t('settings.server.left.unreachable', { names: left.unreachable.join(', ') }))
      } catch (e) {
        disconnectError.value = e instanceof Error ? e.message : String(e)
      }
    },
  }
}
const menu = computed<MenuItem[]>(() => [
  { label: t('settings.server.check'), icon: RefreshCw, disabled: server.looking, onSelect: () => void server.refresh() },
  { label: t('settings.server.disconnect'), icon: LogOut, divider: true, disabled: server.disconnecting, onSelect: askDisconnect },
])
</script>

<template>
  <SettingsSection :title="t('settings.nav.server')" :description="t('settings.server.about')">
    <!-- Waiting for the browser: the code to compare -->
    <SettingsGroup v-if="server.asked">
      <SettingsRow :label="t('settings.server.wait.title')" :hint="t('settings.server.wait.hint', { host: waitingFor, device: server.asked.device })" stacked>
        <output class="code selectable">{{ server.asked.userCode }}</output>
      </SettingsRow>
      <div class="acts">
        <UiButton @click="server.openPage()">{{ t('settings.server.wait.again') }}</UiButton>
        <UiButton variant="ghost" @click="server.cancel()">{{ t('common.actions.cancel') }}</UiButton>
        <UiStatus tone="busy" role="status" class="acts__e">{{ t('settings.server.wait.waiting') }}</UiStatus>
      </div>
    </SettingsGroup>

    <!-- Not connected -->
    <SettingsGroup v-else-if="server.loaded && !server.account">
      <form novalidate @submit.prevent="connect">
        <SettingsRow :label="t('settings.server.address')" :hint="t('settings.server.addressHint')">
          <template #label><label :for="addressId">{{ t('settings.server.address') }}</label></template>
          <UiInput :id="addressId" v-model="address" type="url" inputmode="url" placeholder="mango.example.com" autocomplete="off" spellcheck="false" :invalid="!!server.connectError" :disabled="server.connecting" @input="server.connectError = null" />
          <UiButton type="submit" variant="primary" :loading="server.connecting" :disabled="!address.trim()">{{ t('settings.server.connect') }}</UiButton>
        </SettingsRow>
      </form>
      <p v-if="problem" class="bad selectable" role="alert">{{ problem }}</p>
      <template #note>
        <i18n-t keypath="settings.server.guide" scope="global">
          <template #guide><button type="button" class="link" @click="openExternal(GUIDE)">{{ t('settings.server.guideLink') }}</button></template>
        </i18n-t>
      </template>
    </SettingsGroup>

    <!-- Connected -->
    <template v-else-if="server.account">
      <SettingsGroup>
        <SettingsItem :name="server.host" :meta="meta">
          <template #icon><CloudCog /></template>
          <UiStatus :tone="status.tone" role="status">{{ status.word }}</UiStatus>
          <UiButton v-if="server.look?.state === 'signedOut'" variant="primary" :loading="server.connecting" @click="server.connect(server.account.url)">{{ t('settings.server.connectAgain') }}</UiButton>
          <UiButton v-else @click="openExternal(server.account.url)">{{ t('settings.server.dashboard') }}</UiButton>
          <UiMenu :items="menu" placement="bottom-end" :width="200" :label="t('settings.server.more', { name: server.host })">
            <template #default="{ toggle, open }">
              <UiIconButton :label="t('settings.server.more', { name: server.host })" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><Ellipsis /></UiIconButton>
            </template>
          </UiMenu>
          <template v-if="status.hint || disconnectError || problem" #below>
            <p v-if="status.hint" class="say selectable">{{ status.hint }}</p>
            <p v-if="disconnectError ?? problem" class="bad bad--in selectable" role="alert">{{ disconnectError ?? problem }}</p>
          </template>
        </SettingsItem>
      </SettingsGroup>

      <SettingsServerServices v-if="server.look?.state === 'ok'" />
      <SettingsServerEnvs v-if="server.isAdmin" />
      <SettingsGroup v-else :title="t('settings.server.envs.title')" :note="t('settings.server.envs.member')" />
    </template>
  </SettingsSection>
</template>

<style scoped>
.code { font-family: var(--font-mono); font-size: var(--text-lg); line-height: var(--lh-lg); color: var(--fg); }
.acts { display: flex; align-items: center; gap: 8px; padding: 4px 24px 16px; }
.acts__e { margin-left: auto; }
.say { max-width: 60ch; margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-muted); text-wrap: pretty; }
.bad { max-width: 60ch; margin: 0; padding: 0 24px 12px; color: var(--ripe-error-fg); text-wrap: pretty; }
.bad--in { padding: 0; }
.link { font: inherit; color: var(--fg); border-radius: var(--radius-xs); text-decoration: underline; text-underline-offset: 3px; }
</style>
