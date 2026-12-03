<script setup lang="ts">
import { Check, Copy, Download, Ellipsis, RotateCw, Settings2, Trash2 } from 'lucide-vue-next'
import type { LoreMachineAction } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { instanceKey, machineProblem, useEnvironments } from '~/stores/environments'
import { useLore } from '~/stores/lore'
import { useWorkspace } from '~/stores/workspace'
import EnvTerminal from './EnvTerminal.vue'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsRow from '~/components/settings/SettingsRow.vue'
import SettingsStatus from '~/components/settings/SettingsStatus.vue'

/**
 * A single machine's Lore server, on the machine's page (a settings group): how it runs and where it listens (as Mango set it
 * up there), its sign-in and its entry in Settings > Version control > Lore. Updating, restarting and removing it run in a
 * terminal here; setting it up or changing it is the Lore server dialog. Removing keeps its data.
 */
const props = defineProps<{ hostId: string; instance: string; running: boolean; jobBusy: boolean }>()

const { t } = useI18n()
const envs = useEnvironments()
const lore = useLore()
const ws = useWorkspace()

const host = computed(() => envs.host(props.hostId))
const setup = computed(() => host.value?.machine?.lore ?? null)
const component = computed(() => envs.components[instanceKey(props.hostId, props.instance)]?.find(c => c.id === 'lore-server') ?? null)
const entry = computed(() => (lore.servers ?? []).find(s => s.origin?.hostId === props.hostId && s.origin.instance === props.instance) ?? null)
const asAdmin = computed(() => machineProblem(envs.probes[props.hostId]) === 'setup')

onMounted(() => { if (!lore.servers) void lore.loadServers() })

const runsAs = computed(() => {
  const r = setup.value?.runtime
  return r === 'docker' ? t('envs.machine.loreDocker') : r === 'service' ? t('envs.machine.loreService') : t('envs.machine.loreAuto')
})
const listens = computed(() => (setup.value ? `${setup.value.address}:${setup.value.listenPort}` : ''))

const copied = ref<string | null>(null)
async function copy(text: string) {
  await navigator.clipboard.writeText(text).catch(() => {})
  copied.value = text
  setTimeout(() => { if (copied.value === text) copied.value = null }, 1500)
}

function change() {
  envs.dialog = { kind: 'machine-lore', hostId: props.hostId }
}

/* ---------- update, restart, remove: in a terminal here ---------- */

interface Job { action: LoreMachineAction; id: number }
const job = ref<Job | null>(null)
const jobRunning = ref(false)
const jobEl = ref<HTMLElement | null>(null)
let seq = 0
const confirmRemove = ref(false)
const error = ref<string | null>(null)

async function run(action: LoreMachineAction) {
  if (!setup.value || jobRunning.value) return
  confirmRemove.value = false
  error.value = null
  job.value = { action, id: ++seq }
  jobRunning.value = true
  await nextTick()
  jobEl.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

const start = (cols: number, rows: number) =>
  envs.machineLore(props.hostId, setup.value!, job.value!.action, cols, rows, { admin: asAdmin.value })

async function onExit(code: number | null) {
  jobRunning.value = false
  const j = job.value
  if (code !== 0 || !j) return
  if (j.action === 'remove') {
    // Gone from the machine: nothing is left for the entry to point at.
    try {
      await envs.saveMachineLore(props.hostId, null)
      if (entry.value) await lore.remove(entry.value.id)
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    }
  } else if (entry.value) {
    void lore.check(entry.value.url)
  }
  void envs.refreshComponents(props.hostId, props.instance)
}

function closeJob() {
  job.value = null
  jobRunning.value = false
}

const titles = computed(() => {
  const name = host.value?.name ?? ''
  const a = job.value?.action ?? 'setup'
  const key = a === 'restart' || a === 'remove' ? a : 'setup'
  return {
    running: t(`lore.machine.jobRunning.${key}`, { host: name }),
    done: t(`lore.machine.jobDone.${key}`, { host: name }),
    failed: t(`lore.machine.jobFailed.${key}`),
  }
})

const moreItems = computed<MenuItem[]>(() => [
  { label: t('lore.machine.update'), icon: Download, disabled: !props.running || jobRunning.value || props.jobBusy, onSelect: () => run('setup') },
  { label: t('lore.machine.restart'), icon: RotateCw, disabled: !props.running || jobRunning.value || props.jobBusy, onSelect: () => run('restart') },
  {
    label: t('lore.machine.remove'),
    icon: Trash2,
    danger: true,
    divider: true,
    disabled: jobRunning.value || props.jobBusy,
    onSelect: () => { confirmRemove.value = true; job.value = null },
  },
])
</script>

<template>
  <SettingsGroup :title="t('envs.lore.title')">
    <template #actions>
      <UiButton variant="ghost" size="sm" :disabled="jobRunning || jobBusy" @click="change"><Settings2 />{{ setup ? t('lore.machine.change') : t('envs.machine.loreSetUpShort') }}</UiButton>
      <UiMenu v-if="setup" :items="moreItems" placement="bottom-end" :width="220" :label="t('envs.machine.loreMore')">
        <template #default="{ toggle, open }">
          <UiIconButton size="sm" :label="t('envs.machine.loreMore')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle">
            <Ellipsis />
          </UiIconButton>
        </template>
      </UiMenu>
    </template>

    <p v-if="!setup" class="mlo__block mlo__quiet">{{ t('envs.machine.loreUnknown') }}</p>
    <template v-else>
      <!-- how it runs, and who may use it -->
      <SettingsRow :label="t('envs.lore.state')" :hint="`${runsAs} · ${setup.auth ? t('lore.signIn.on') : t('envs.lore.noSignIn')}`">
        <SettingsStatus v-if="component" :tone="component.running ? 'good' : component.installed ? 'warn' : 'idle'">
          {{ component.running ? t('envs.lore.running') : component.installed ? t('envs.lore.stopped') : t('envs.lore.notInstalled') }}
        </SettingsStatus>
      </SettingsRow>
      <SettingsRow :label="t('lore.machine.listens')">
        <code class="mlo__mono selectable">{{ listens }}</code>
      </SettingsRow>
      <SettingsRow :label="t('lore.machine.clientUrl')">
        <template #hint>
          <template v-if="!entry">{{ t('envs.machine.loreNoEntry') }} </template>
          <button type="button" class="mlo__link" @click="ws.openVcs('lore')">{{ t('envs.machine.loreInSettings') }}</button>
        </template>
        <template v-if="entry">
          <code class="mlo__mono selectable">{{ entry.url }}</code>
          <UiIconButton :label="t('envs.lore.copy', { what: entry.url })" size="sm" @click="copy(entry.url)">
            <Check v-if="copied === entry.url" /><Copy v-else />
          </UiIconButton>
        </template>
      </SettingsRow>
      <SettingsRow v-if="setup.auth" :label="t('lore.signIn.title')" :hint="t('envs.machine.loreUsersHint')">
        <span class="mlo__value selectable">{{ setup.auth.domain }}</span>
      </SettingsRow>
    </template>

    <SettingsRow v-if="confirmRemove" :label="t('lore.machine.removeConfirm', { host: host?.name ?? '' })" role="group" :aria-label="t('lore.machine.remove')">
      <UiButton size="sm" variant="ghost" @click="confirmRemove = false">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton size="sm" variant="danger" @click="run('remove')">{{ t('lore.machine.removeAction') }}</UiButton>
    </SettingsRow>
    <p v-if="error" class="mlo__block mlo__error selectable" role="alert">{{ error }}</p>

    <div v-if="job" ref="jobEl" class="mlo__block">
      <EnvTerminal
        :key="job.id"
        :start="start"
        :title="titles.running"
        :done-title="titles.done"
        :failed-title="titles.failed"
        :label="t('lore.machine.terminal', { host: host?.name ?? '' })"
        :rows="12"
        @exit="onExit"
        @close="closeJob"
      >
        <template v-if="asAdmin" #hint>{{ host?.machine?.password ? t('lore.machine.runHintPassword') : t('lore.machine.runHint') }}</template>
      </EnvTerminal>
    </div>
  </SettingsGroup>
</template>

<style scoped>
.mlo__block { margin: 0; padding: var(--space-3) var(--space-4); font-size: var(--text-sm); text-wrap: pretty; }
.mlo__quiet { color: var(--fg-subtle); }
.mlo__error { font-size: var(--text-xs); color: var(--ripe-error-fg); }
.mlo__value { font-size: var(--text-sm); color: var(--fg-muted); overflow-wrap: anywhere; }
.mlo__mono {
  min-width: 0;
  padding: 2px var(--space-2);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--fg);
  background: var(--bg-inset);
  border-radius: var(--radius-xs);
  overflow-wrap: anywhere;
}
.mlo__link {
  font-size: inherit;
  font-weight: 560;
  color: var(--accent-ink);
  border-radius: var(--radius-xs);
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 2px;
  transition: text-decoration-color var(--dur-fast) var(--ease-out);
}
.mlo__link:hover { text-decoration-color: currentColor; }
</style>
