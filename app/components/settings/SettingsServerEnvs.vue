<script setup lang="ts">
import { Ellipsis, HardDrive, LayoutDashboard, Server, Trash2 } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import type { EnvHost } from '~/types/ipc'
import type { SyncedEnv } from '~/types/mangoCloud'
import { accessWord } from '~/composables/envAccess'
import EnvAccess from '~/components/envs/EnvAccess.vue'
import { useEnvironments } from '~/stores/environments'
import { useMangoCloud } from '~/stores/mangoCloud'
import { useWorkspace } from '~/stores/workspace'
import { isMine } from '~/utils/serverEnvs'
import SettingsGroup from './SettingsGroup.vue'
import SettingsItem from './SettingsItem.vue'

/**
 * Settings > Mango Cloud, its environments: those in step with the server, then what is only on one side. Each on the
 * server is its owner's alone until they let someone in, which is done at its row. Sharing and adding put a key on a
 * machine, so each waits for its own click; nothing else on this page or elsewhere asks for it.
 */
const { t } = useI18n()
const envs = useEnvironments()
const server = useMangoCloud()
const ws = useWorkspace()

/** The address without this computer's detours: what tells two machines apart. */
const at = (ssh: string, port: number | null) => (port && port !== 22 ? `${ssh}:${port}` : ssh)

const linked = computed(() => server.sync.links
  .map(link => ({ link, host: envs.host(link.hostId), entry: server.entryOf(link.envId) }))
  .filter((x): x is typeof x & { host: EnvHost; entry: SyncedEnv } => !!x.host && !!x.entry)
  .map(x => ({ ...x, own: isMine(x.entry) ? server.elsewhere(x.host) : null }))
  .sort((a, b) => a.host.name.localeCompare(b.host.name)))
const known = computed(() => server.sync.rev > 0 || !!server.look?.envs)
/** What the list says while it is empty. */
const note = computed(() => {
  if (server.offers.add.length) return t('settings.server.envs.noneHere')
  if (server.isAdmin) return t(known.value ? 'settings.server.envs.none' : 'settings.server.envs.loading')
  // An older server keeps its environments to its admins.
  if (server.look?.state === 'ok' && !server.look.envs) return t('settings.server.envs.member')
  return t(known.value ? 'settings.server.envs.noneGiven' : 'settings.server.envs.loading')
})

/** The one whose people are shown. */
const open = ref<string | null>(null)

function ask(kind: 'removeHere' | 'removeThere', host: EnvHost) {
  ws.confirm = {
    title: t(`settings.server.envs.${kind}Title`, { name: host.name }),
    body: t(`settings.server.envs.${kind}Body`, { server: server.host }),
    label: t('settings.server.envs.remove'),
    danger: true,
    run: () => void server[kind](host.id),
  }
}
const menu = (host: EnvHost, mine: boolean): MenuItem[] => [
  { label: t('settings.server.envs.open'), icon: LayoutDashboard, onSelect: () => { envs.select(host.id); envs.openView() } },
  ...(host.knownHosts ? [{ label: t('settings.server.envs.removeHere'), icon: Trash2, divider: true, onSelect: () => ask('removeHere', host) }] : []),
  ...(mine ? [{ label: t('settings.server.envs.removeThere'), icon: Trash2, danger: true, divider: !host.knownHosts, onSelect: () => ask('removeThere', host) }] : []),
]
</script>

<template>
  <SettingsGroup :title="t('settings.server.envs.title')" :aside="linked.length && server.look ? t(server.look.state === 'ok' ? 'settings.server.envs.aside' : 'settings.server.envs.asideThen') : undefined" :note="linked.length ? undefined : note">
    <SettingsItem
      v-for="{ link, host, entry, own } in linked"
      :key="link.envId"
      :name="host.name"
    >
      <template #icon><HardDrive v-if="host.machine" /><Server v-else /></template>
      <template #meta><span class="m-mono addr selectable">{{ at((own ?? link.data).ssh, (own ?? link.data).port) }}</span> · {{ accessWord(entry.access) ?? t(host.knownHosts ? 'settings.server.envs.taken' : 'settings.server.envs.own') }}</template>
      <UiStatus v-if="server.busy[host.id] || server.busy[link.envId]" tone="busy" role="status">{{ t('settings.server.envs.working') }}</UiStatus>
      <UiButton v-if="entry.access && isMine(entry)" :disabled="server.look?.state !== 'ok'" :aria-expanded="open === link.envId" :aria-label="`${t('settings.server.envs.access')}: ${host.name}`" @click="open = open === link.envId ? null : link.envId">{{ t('settings.server.envs.access') }}</UiButton>
      <UiMenu :items="menu(host, isMine(entry))" placement="bottom-end" :width="232" :label="t('settings.server.more', { name: host.name })">
        <template #default="{ toggle, open: shown }">
          <UiIconButton :label="t('settings.server.more', { name: host.name })" :active="shown" aria-haspopup="menu" :aria-expanded="shown" @click="toggle"><Ellipsis /></UiIconButton>
        </template>
      </UiMenu>
      <template v-if="own || open === link.envId || (server.errors[host.id] ?? server.errors[link.envId])" #below>
        <EnvAccess v-if="open === link.envId" :name="host.name" :load="() => server.people(link.envId)" :let-in="(person, allow) => server.letIn(link.envId, person, allow)" />
        <p v-if="own" class="say">{{ t('settings.server.envs.elsewhere', { address: at(link.data.ssh, link.data.port) }) }} <button type="button" class="link" :disabled="server.busy[host.id]" @click="server.useThere(host.id)">{{ t('settings.server.envs.useThere') }}</button></p>
        <p v-if="server.errors[host.id] ?? server.errors[link.envId]" class="bad selectable" role="alert">{{ server.errors[host.id] ?? server.errors[link.envId] }}</p>
      </template>
    </SettingsItem>
  </SettingsGroup>

  <SettingsGroup v-if="server.offers.add.length" :title="t('settings.server.envs.there')" :note="t('settings.server.envs.addNote')">
    <SettingsItem v-for="e in server.offers.add" :key="e.id" :name="e.data!.name">
      <template #icon><HardDrive v-if="e.data!.kind === 'machine'" /><Server v-else /></template>
      <template #meta><span class="m-mono addr selectable">{{ at(e.data!.ssh, e.data!.port) }}</span><template v-if="e.access"> · {{ accessWord(e.access) }}</template></template>
      <UiButton :loading="server.busy[e.id]" :disabled="server.look?.state !== 'ok'" :aria-label="`${t('settings.server.envs.add')}: ${e.data!.name}`" @click="server.add(e.id)">{{ t('settings.server.envs.add') }}</UiButton>
      <template v-if="server.errors[e.id]" #below><p class="bad selectable" role="alert">{{ server.errors[e.id] }}</p></template>
    </SettingsItem>
  </SettingsGroup>

  <SettingsGroup v-if="server.isAdmin && server.offers.share.length" :title="t('settings.server.envs.here')" :note="t('settings.server.envs.shareNote')">
    <SettingsItem v-for="o in server.offers.share" :key="o.host.id" :name="o.host.name">
      <template #icon><HardDrive v-if="o.host.machine" /><Server v-else /></template>
      <template #meta><span class="m-mono addr selectable">{{ at(o.host.ssh, o.host.port) }}</span><template v-if="o.problem"> · {{ t(`settings.server.envs.${o.problem}`) }}</template></template>
      <UiButton v-if="!o.problem" :loading="server.busy[o.host.id]" :disabled="server.look?.state !== 'ok'" :aria-label="`${t('settings.server.envs.share')}: ${o.host.name}`" @click="server.share(o.host.id)">{{ t('settings.server.envs.share') }}</UiButton>
      <template v-if="server.errors[o.host.id]" #below><p class="bad selectable" role="alert">{{ server.errors[o.host.id] }}</p></template>
    </SettingsItem>
  </SettingsGroup>
</template>

<style scoped>
.addr { font-size: var(--text-xs); }
.say { margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-muted); text-wrap: pretty; }
.link { font: inherit; color: var(--fg); border-radius: var(--radius-xs); text-decoration: underline; text-underline-offset: 3px; }
.bad { margin: 0; color: var(--ripe-error-fg); text-wrap: pretty; }
</style>
