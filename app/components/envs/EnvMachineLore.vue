<script setup lang="ts">
import { Ellipsis, Copy, Download, RotateCw, Trash2 } from 'lucide-vue-next'
import type { LoreMachineAction } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { isGuest } from '~/composables/envAccess'
import { machineLore, placeOf } from '~/composables/envActions'
import { useEnvironments } from '~/stores/environments'
import { useEnvJobs } from '~/stores/envJobs'
import { useLore } from '~/stores/lore'
import { useWorkspace } from '~/stores/workspace'
import { copyText } from '~/utils/clipboard'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import { SURFACE } from '~/utils/surface'
import EnvFact from './EnvFact.vue'
import EnvLoreJob from './EnvLoreJob.vue'

/**
 * A single machine's Lore server, on its page: how it runs and where it listens (as Mango set it up there), its sign-in
 * and the address clients use. Setting it up or changing it is a dialog; that, updating, restarting and removing it run
 * as a job shown here. Removing keeps its data.
 */
const props = defineProps<{ hostId: string; instance: string; running: boolean }>()

const { t } = useI18n()
const envs = useEnvironments()
const jobs = useEnvJobs()
const lore = useLore()
const ws = useWorkspace()

const at = computed(() => ({ hostId: props.hostId, instance: props.instance }))
const place = computed(() => placeOf(at.value))
/** Someone else's machine: its Lore server is theirs to change. */
const guest = computed(() => isGuest(envs.host(props.hostId)))
const setup = computed(() => envs.host(props.hostId)?.machine?.lore ?? null)
const component = computed(() => envs.components[place.value]?.find(c => c.id === 'lore-server') ?? null)
const entry = computed(() => (lore.servers ?? []).find(s => s.origin?.hostId === props.hostId && s.origin.instance === props.instance) ?? null)
const busy = computed(() => !!jobs.running(place.value, 'lore') || !!jobs.running(place.value, 'setup'))
onMounted(() => { if (!lore.servers) void lore.loadServers() })

const runsAs = computed(() => {
  const r = setup.value?.runtime
  return r === 'docker' ? t('envs.machine.loreDocker') : r === 'service' ? t('envs.machine.loreService') : t('envs.machine.loreAuto')
})
const run = (action: LoreMachineAction) => void machineLore(props.hostId, action)
const change = () => { envs.dialog = { kind: 'machine-lore', hostId: props.hostId } }
function askRemove() {
  ws.confirm = {
    title: t('lore.machine.removeTitle', { host: envs.host(props.hostId)?.name ?? '' }),
    body: t('lore.machine.removeBody'),
    label: t('lore.machine.removeAction'),
    danger: true,
    run: () => run('remove'),
  }
}
const menu = computed<MenuItem[]>(() => [
  { label: t('lore.machine.update'), icon: Download, disabled: !props.running || busy.value, onSelect: () => run('setup') },
  { label: t('lore.machine.restart'), icon: RotateCw, disabled: !props.running || busy.value, onSelect: () => run('restart') },
  { label: t('lore.machine.remove'), icon: Trash2, danger: true, divider: true, disabled: busy.value, onSelect: askRemove },
])
</script>

<template>
  <SettingsGroup :title="t('envs.lore.title')">
    <template v-if="!guest" #actions>
      <UiButton variant="ghost" size="sm" :disabled="busy" @click="change">{{ setup ? t('lore.machine.change') : t('envs.machine.loreSetUpShort') }}</UiButton>
      <UiMenu v-if="setup" :items="menu" placement="bottom-end" :width="240" :label="t('envs.machine.loreMore')">
        <template #default="{ toggle, open }">
          <UiIconButton class="mlo__more" size="sm" :label="t('envs.machine.loreMore')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><Ellipsis /></UiIconButton>
        </template>
      </UiMenu>
    </template>

    <EnvFact v-if="!setup" :label="t('envs.lore.state')" :value="t('envs.machine.loreUnknown')" />
    <template v-else>
      <EnvFact :label="t('envs.lore.state')" :value="`${runsAs}. ${setup.auth ? t('lore.signIn.on') : t('envs.lore.noSignIn')}`">
        <template v-if="component" #end>
          <UiStatus :tone="component.running ? 'good' : component.installed ? 'warn' : 'idle'">
            {{ component.running ? t('envs.lore.running') : component.installed ? t('envs.lore.stopped') : t('envs.lore.notInstalled') }}
          </UiStatus>
        </template>
      </EnvFact>
      <EnvFact :label="t('lore.machine.listens')" :value="`${setup.address}:${setup.listenPort}`" />
      <EnvFact v-if="SURFACE.loreClient" :label="t('lore.machine.clientUrl')" :value="entry?.url ?? t('envs.machine.loreNoEntry')">
        <template #end>
          <UiIconButton v-if="entry" size="sm" :label="t('envs.lore.copy', { what: entry.url })" @click="copyText(entry.url)"><Copy /></UiIconButton>
          <UiButton variant="ghost" size="sm" @click="ws.openVcs('lore')">{{ t('envs.machine.loreInSettings') }}</UiButton>
        </template>
      </EnvFact>
      <EnvFact v-if="setup.auth" :label="t('lore.signIn.title')" :value="setup.auth.domain">
        <template v-if="!guest" #end><UiButton variant="ghost" size="sm" :disabled="busy" :title="t('envs.machine.loreUsersHint')" @click="change">{{ t('envs.lore.people') }}</UiButton></template>
      </EnvFact>
    </template>
    <EnvLoreJob :place="place" />
  </SettingsGroup>
</template>

<style scoped>
.mlo__more { margin-right: -6px; }
</style>
