<script setup lang="ts">
import { Ellipsis, Pencil, Plus, RefreshCw, SquareTerminal, Trash2 } from 'lucide-vue-next'
import { hostState, instanceKey, sshUser, useEnvironments, type HostTone } from '~/stores/environments'
import type { EnvInstance } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import SettingsSection from '~/components/settings/SettingsSection.vue'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsRow from '~/components/settings/SettingsRow.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'
import EnvStatus from './EnvStatus.vue'
import EnvTerminal from './EnvTerminal.vue'

/**
 * One master server: can Mango reach it, what runs there, the state of Incus
 * (installing, initialising or updating it in a terminal here), and its instances.
 * Kept alive per server by the section, so a setup in progress survives a look elsewhere.
 */
const props = defineProps<{ hostId: string }>()

const { t } = useI18n()
const envs = useEnvironments()
const host = computed(() => envs.host(props.hostId))
const probe = computed(() => envs.probes[props.hostId] ?? null)
const probing = computed(() => !!envs.probing[props.hostId])
const state = computed(() => hostState(probe.value, probing.value))
const instances = computed(() => envs.instances[props.hostId] ?? null)
const loading = computed(() => !!envs.loadingInstances[props.hostId])
const listError = computed(() => envs.errors[props.hostId] ?? null)
const ready = computed(() => probe.value?.ok === true)
const reachable = computed(() => probe.value?.reachable === true)

const refresh = () => envs.refreshHost(props.hostId)

/* ---------- remove (two steps) ---------- */

const confirming = ref(false)
const removing = ref(false)
const removeError = ref<string | null>(null)

async function remove() {
  removing.value = true
  removeError.value = null
  try {
    await envs.removeHost(props.hostId)
  } catch (e) {
    removeError.value = (e instanceof Error ? e.message : String(e)).replace(/\.$/, '')
    removing.value = false
    confirming.value = false
  }
}

/* ---------- Incus: install, initialise, give access, update ---------- */

type SetupMode = 'install' | 'init' | 'access' | 'update'
const mode = computed<SetupMode | null>(() => {
  const p = probe.value
  if (!p?.reachable) return null
  switch (p.incus) {
    case 'missing': return 'install'
    case 'uninitialised': return 'init'
    case 'no-access': return 'access'
    case 'ready': return 'update'
    default: return null
  }
})
/** Incus needs work before instances can exist; the page leads with it. */
const needsSetup = computed(() => !!mode.value && mode.value !== 'update')

/** The SSH login that gets access, when the destination names one (an ssh_config alias doesn't). */
const user = computed(() => (host.value ? sshUser(host.value.ssh) : null))

/** What the setup and its terminal say; giving access reads like setting up. */
function copy(m: SetupMode, what: 'action' | 'running' | 'done' | 'failed') {
  return t(`envs.server.setup.${m === 'access' ? 'init' : m}.${what}`)
}

interface Job { id: number; mode: SetupMode }
const job = ref<Job | null>(null)
const jobRunning = ref(false)
const jobEl = ref<HTMLElement | null>(null)
let jobSeq = 0

async function setup() {
  if (!mode.value || jobRunning.value || shellRunning.value) return
  job.value = { id: ++jobSeq, mode: mode.value }
  jobRunning.value = true
  await nextTick()
  jobEl.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}
const startSetup = (cols: number, rows: number) => envs.setupServer(props.hostId, cols, rows)

function onJobExit(code: number | null) {
  jobRunning.value = false
  if (code === 0) refresh()
}
function closeJob() {
  job.value = null
  jobRunning.value = false
}

/* ---------- a shell on the server itself (where Incus runs) ---------- */

const shellJob = ref<{ id: number } | null>(null)
const shellRunning = ref(false)
const shellEl = ref<HTMLElement | null>(null)
let shellSeq = 0

async function shell() {
  if (jobRunning.value || shellRunning.value) return
  shellJob.value = { id: ++shellSeq }
  shellRunning.value = true
  await nextTick()
  shellEl.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}
function onShellExit() {
  shellRunning.value = false
}
function closeShell() {
  shellJob.value = null
  shellRunning.value = false
}
const startShell = (cols: number, rows: number) => envs.serverShell(props.hostId, cols, rows)

/* ---------- led here after adding a server that needs Incus ---------- */

const setupButton = ref<HTMLElement | null>(null)

function takeIntent() {
  if (envs.intents[props.hostId] !== 'setup-incus' || !probe.value || probing.value) return
  delete envs.intents[props.hostId]
  if (!needsSetup.value || !probe.value.canSetup) return
  nextTick(() => {
    const b = setupButton.value?.querySelector<HTMLElement>('button')
    b?.scrollIntoView({ block: 'nearest' })
    b?.focus()
  })
}
watch([probe, probing], takeIntent)
onMounted(takeIntent)
onActivated(takeIntent)

/* ---------- presentation ---------- */

const sshLine = computed(() => {
  const h = host.value
  if (!h) return ''
  return h.port ? `${h.ssh}:${h.port}` : h.ssh
})

/** What to try in a terminal, with the same port and key Mango uses. */
const sshCommand = computed(() => {
  const h = host.value
  if (!h) return 'ssh'
  const key = h.identityFile ? ` -i ${/\s/.test(h.identityFile) ? `"${h.identityFile}"` : h.identityFile}` : ''
  return `ssh${h.port ? ` -p ${h.port}` : ''}${key} ${h.ssh}`
})

/** The line under the title: reachable, or why not, or what Incus still needs. */
const status = computed<{ tone: HostTone; label: string }>(() => {
  const s = state.value
  if (s.tone === 'checking') return { tone: 'checking', label: t('envs.server.connecting') }
  if (s.tone === 'unknown') return { tone: 'unknown', label: t('envs.server.notChecked') }
  if (!reachable.value) return { tone: 'bad', label: t('envs.state.cantReach') }
  if (needsSetup.value) return s
  return { tone: 'ready', label: t('envs.server.reachable') }
})

const moreItems = computed<MenuItem[]>(() => [
  { label: t('envs.server.removeMore'), icon: Trash2, danger: true, onSelect: () => { confirming.value = true; removeError.value = null } },
])

const addresses = (i: EnvInstance) => [i.tailscaleIp, ...i.ipv4].filter(Boolean).join(', ')
const size = (i: EnvInstance) => {
  const parts = []
  if (i.cpus) parts.push(t('envs.server.cpuCount', i.cpus))
  if (i.memory) parts.push(i.memory.replace(/([0-9])([A-Za-z])/, '$1 $2'))
  return parts.join(' · ')
}
const kindLabel = (i: EnvInstance) => (i.kind === 'vm' ? t('envs.common.vmShort') : t('envs.common.container'))
</script>

<template>
  <SettingsSection
    v-if="host"
    :title="host.name"
    :crumbs="[{ label: t('envs.common.title'), onClick: () => envs.home() }]"
  >
    <template #title><span data-page-title tabindex="-1">{{ host.name }}</span></template>
    <template #description>
      <span class="sp__desc">
        <span class="sp__mono selectable">{{ sshLine }}</span>
        <span v-if="probe?.os">{{ probe.os }}</span>
        <span v-if="probe?.incusVersion" class="tabular">Incus {{ probe.incusVersion }}</span>
        <i18n-t v-if="host.incusRemote" keypath="envs.server.remote" tag="span" scope="global">
          <template #name><span class="sp__mono">{{ host.incusRemote }}</span></template>
        </i18n-t>
        <i18n-t v-if="host.identityFile" keypath="envs.server.key" tag="span" scope="global">
          <template #path><span class="sp__mono selectable">{{ host.identityFile }}</span></template>
        </i18n-t>
      </span>
    </template>
    <template #actions>
      <UiIconButton :label="t('envs.common.checkAgain')" :disabled="probing || loading" @click="refresh">
        <RefreshCw :class="{ 'is-turning': probing || loading }" />
      </UiIconButton>
      <UiButton size="sm" :disabled="jobRunning || shellRunning" @click="shell"><SquareTerminal />{{ t('envs.server.shell') }}</UiButton>
      <UiButton size="sm" @click="envs.dialog = { kind: 'host', id: host.id }"><Pencil />{{ t('common.actions.edit') }}</UiButton>
      <UiMenu :items="moreItems" placement="bottom-end" :width="220" :label="t('envs.instance.moreActions')">
        <template #default="{ toggle, open }">
          <UiIconButton :label="t('envs.instance.moreActions')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle">
            <Ellipsis />
          </UiIconButton>
        </template>
      </UiMenu>
    </template>

    <!-- reachability, or what Incus still needs -->
    <div class="sp__status" role="status"><EnvStatus :state="status" /></div>

    <!-- removing it (two steps) -->
    <SettingsGroup v-if="confirming || removeError">
      <SettingsRow v-if="confirming" :label="t('envs.server.confirm', { name: host.name })" :aria-label="t('envs.server.confirmLabel')" role="group">
        <UiButton variant="ghost" size="sm" :disabled="removing" @click="confirming = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="danger" size="sm" :loading="removing" data-autofocus @click="remove">{{ t('envs.server.removeServer') }}</UiButton>
      </SettingsRow>
      <p v-if="removeError" class="sp__block sp__error" role="alert">{{ removeError }}.</p>
    </SettingsGroup>

    <!-- can't reach it: what it said, and what to try -->
    <SettingsGroup v-if="probe && !probe.reachable">
      <SettingsRow :label="t('envs.state.cantReach')">
        <template #hint>
          <span class="sp__raw selectable">{{ probe.error ?? t('envs.common.noAnswer') }}</span>
          <i18n-t keypath="envs.server.checkSsh" tag="span" class="sp__help" scope="global">
            <template #command><code class="selectable">{{ sshCommand }}</code></template>
          </i18n-t>
        </template>
        <UiButton size="sm" :loading="probing" @click="refresh">{{ t('envs.common.checkAgain') }}</UiButton>
      </SettingsRow>
    </SettingsGroup>

    <!-- Incus needs work: what Mango will do, and the one action -->
    <SettingsGroup
      v-if="needsSetup && probe"
      :title="probe.canSetup ? (mode === 'install' ? t('envs.server.titleInstall') : mode === 'init' ? t('envs.server.titleInit') : t('envs.server.titleAccess')) : state.label"
    >
      <div v-if="probe.canSetup" class="sp__block setup">
        <p class="setup__text">
          <template v-if="mode === 'install'">{{ t('envs.server.textInstall') }}</template>
          <template v-else-if="mode === 'init'">{{ t('envs.server.textInit') }}</template>
          <i18n-t v-else-if="user" keypath="envs.server.textAccessUser" scope="global">
            <template #user><code>{{ user }}</code></template>
          </i18n-t>
          <template v-else>{{ t('envs.server.textAccess') }}</template>
        </p>
        <ul class="setup__steps">
          <li v-if="mode === 'install'">{{ t('envs.server.stepInstall') }}</li>
          <li v-if="mode !== 'access'">{{ t('envs.server.stepInit') }}</li>
          <i18n-t v-if="user" keypath="envs.server.stepGroupUser" tag="li" scope="global">
            <template #user><code>{{ user }}</code></template>
            <template #group><code>incus-admin</code></template>
          </i18n-t>
          <i18n-t v-else keypath="envs.server.stepGroup" tag="li" scope="global">
            <template #group><code>incus-admin</code></template>
          </i18n-t>
        </ul>
        <div class="setup__actions">
          <span ref="setupButton">
            <UiButton variant="primary" size="sm" :disabled="jobRunning || shellRunning" @click="setup">{{ copy(mode!, 'action') }}</UiButton>
          </span>
          <span v-if="jobRunning" class="setup__note">{{ t('envs.server.runningBelowNote') }}</span>
          <i18n-t v-else keypath="envs.server.sudoNote" tag="span" class="setup__note" scope="global">
            <template #sudo><code>sudo</code></template>
          </i18n-t>
        </div>
      </div>
      <SettingsRow v-else :label="probe.setupNote ?? t('envs.server.cantSetUp')">
        <template #hint>
          <i18n-t v-if="user" keypath="envs.server.yourselfUser" scope="global">
            <template #command><code>incus admin init</code></template>
            <template #user><code>{{ user }}</code></template>
            <template #group><code>incus-admin</code></template>
          </i18n-t>
          <i18n-t v-else keypath="envs.server.yourself" scope="global">
            <template #command><code>incus admin init</code></template>
            <template #group><code>incus-admin</code></template>
          </i18n-t>
        </template>
        <UiButton size="sm" :loading="probing" @click="refresh">{{ t('envs.common.checkAgain') }}</UiButton>
      </SettingsRow>
    </SettingsGroup>

    <!-- installing, setting up or updating Incus -->
    <SettingsGroup v-if="job" bare>
      <div ref="jobEl" class="sp__job">
        <EnvTerminal
          :key="job.id"
          :start="startSetup"
          :title="copy(job.mode, 'running')"
          :done-title="copy(job.mode, 'done')"
          :failed-title="copy(job.mode, 'failed')"
          :label="t('envs.server.jobLabel', { action: copy(job.mode, 'action'), name: host.name })"
          :rows="14"
          @exit="onJobExit"
          @close="closeJob"
        >
          <template #hint>
            <i18n-t keypath="envs.server.passwordHint" scope="global">
              <template #sudo><code>sudo</code></template>
              <template #enter><kbd>Enter</kbd></template>
            </i18n-t>
          </template>
        </EnvTerminal>
      </div>
    </SettingsGroup>

    <!-- a shell on the server itself -->
    <SettingsGroup v-if="shellJob" bare>
      <div ref="shellEl" class="sp__job">
        <EnvTerminal
          :key="shellJob.id"
          :start="startShell"
          :title="t('envs.server.shellTitle', { name: host.name })"
          :done-title="t('envs.server.shellClosed')"
          :failed-title="t('envs.server.shellFailed')"
          :label="t('envs.server.shellTitle', { name: host.name })"
          :rows="18"
          shell
          @exit="onShellExit"
          @close="closeShell"
        >
          <template #hint>{{ t('envs.server.shellHint') }}</template>
        </EnvTerminal>
      </div>
    </SettingsGroup>

    <!-- instances: only once Incus is ready -->
    <SettingsGroup
      v-if="ready || (probing && !probe)"
      :title="t('envs.common.title')"
      :aside="instances?.length ? String(instances.length) : undefined"
    >
      <template v-if="ready" #actions>
        <UiButton variant="ghost" size="sm" @click="envs.dialog = { kind: 'create', hostId }">
          <Plus />{{ t('envs.common.newEnvironment') }}
        </UiButton>
      </template>
      <template v-if="instances?.length">
        <SettingsItem
          v-for="i in instances"
          :key="i.name"
          :data-row="instanceKey(hostId, i.name)"
          :name="i.name"
          :meta="[kindLabel(i), addresses(i), size(i)]"
          to
          @open="envs.select(hostId, i.name)"
        >
          <template #meta>
            <span>{{ kindLabel(i) }}</span>
            <span class="sp__mono selectable">{{ addresses(i) || '–' }}</span>
            <span class="tabular">{{ size(i) || t('envs.server.defaultSize') }}</span>
          </template>
          <EnvStatus :status="i.status" :busy="envs.busy[instanceKey(hostId, i.name)]" />
        </SettingsItem>
      </template>
      <template v-else-if="loading || (probing && !probe)">
        <div v-for="n in 3" :key="n" class="sp__bones" aria-hidden="true">
          <span class="bone bone--name" /><span class="bone bone--status" />
        </div>
      </template>
      <p v-else-if="instances" class="sp__block sp__empty">{{ t('envs.server.none') }}</p>
      <p v-else class="sp__block sp__empty">{{ t('envs.server.loading') }}</p>
      <template v-if="listError" #note>
        <span class="sp__error" role="alert">{{ t('envs.server.listFailed') }} <span class="selectable">{{ listError }}</span></span>
      </template>
    </SettingsGroup>
    <SettingsGroup v-else-if="reachable && !needsSetup" :title="t('envs.common.title')">
      <p class="sp__block sp__empty">{{ t('envs.server.notReady') }}</p>
    </SettingsGroup>

    <!-- how the server is set up -->
    <SettingsGroup :title="t('envs.server.title')">
      <SettingsRow label="Tailscale">
        <template v-if="host.tailscale" #hint>
          <i18n-t v-if="host.tailscale.authKeyFile" keypath="envs.server.joinsKey" scope="global">
            <template #tags><span class="sp__mono">{{ host.tailscale.tags.join(' ') || t('envs.server.untagged') }}</span></template>
            <template #file><span class="sp__mono selectable">{{ host.tailscale.authKeyFile }}</span></template>
          </i18n-t>
          <i18n-t v-else keypath="envs.server.joinsLink" scope="global">
            <template #tags><span class="sp__mono">{{ host.tailscale.tags.join(' ') || t('envs.server.untagged') }}</span></template>
          </i18n-t>
        </template>
        <span v-if="!host.tailscale" class="sp__value sp__value--off">{{ t('envs.server.off') }}</span>
      </SettingsRow>
      <SettingsRow :label="t('envs.common.publicAddress')" :hint="t('envs.server.publicHint')">
        <span v-if="host.publicAddress" class="sp__value sp__mono selectable">{{ host.publicAddress }}</span>
        <span v-else class="sp__value sp__value--off">{{ t('envs.server.publicSsh') }}</span>
      </SettingsRow>
      <SettingsRow v-if="reachable" label="Incus">
        <span class="sp__value tabular" :class="{ 'sp__value--off': !probe?.incusVersion }">{{ probe?.incusVersion ?? state.label }}</span>
        <UiButton
          v-if="mode === 'update' && probe?.canSetup"
          variant="ghost"
          size="sm"
          :disabled="jobRunning || shellRunning"
          :title="jobRunning ? t('envs.server.runningBelow') : t('envs.server.updateTitle')"
          @click="setup"
        >
          {{ t('envs.common.update') }}
        </UiButton>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
/* Facts in one line of text, wrapping between words where they must. */
.sp__desc > * + *::before { content: ' · '; white-space: pre; color: var(--fg-faint); }
.sp__mono { font-family: var(--font-mono); font-size: 0.92em; }
.sp__status { display: flex; margin: calc(var(--space-6) * -1 + var(--space-3)) 0 var(--space-6); }

.sp__block { margin: 0; padding: var(--space-3) var(--space-4); }
.sp__error { color: var(--ripe-error-fg); text-wrap: pretty; }
.sp__block.sp__error { font-size: var(--text-xs); }
.sp__empty { font-size: var(--text-sm); color: var(--fg-subtle); text-wrap: pretty; }
.sp__raw { display: block; color: var(--fg-muted); overflow-wrap: anywhere; }
.sp__help { display: block; margin-top: 2px; }
.sp__help code { font-size: var(--text-2xs); color: var(--fg-muted); }
.sp__value { font-size: var(--text-sm); color: var(--fg-muted); overflow-wrap: anywhere; }
.sp__value--off { color: var(--fg-subtle); }

/* ---- Incus setup: the page's one task while Incus isn't ready ---- */
.setup { display: grid; justify-items: start; gap: var(--space-2); padding-block: var(--space-4); }
.setup__text { margin: 0; max-width: 70ch; font-size: var(--text-sm); color: var(--fg-muted); text-wrap: pretty; }
.setup__steps {
  display: grid;
  gap: 2px;
  margin: 0;
  padding-left: var(--space-5);
  font-size: var(--text-sm);
  color: var(--fg-muted);
}
.setup__steps li::marker { color: var(--fg-faint); }
.setup code, :deep(.srow__hint code) { font-size: var(--text-2xs); color: var(--fg); }
.setup__actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-3); margin-top: var(--space-2); }
.setup__note { font-size: var(--text-xs); color: var(--fg-subtle); }
.sp__job { scroll-margin: var(--space-4); }
.sp__job :deep(.job__hint code) { font-size: var(--text-2xs); color: var(--fg-muted); }

/* ---- loading ---- */
.sp__bones { display: flex; align-items: center; justify-content: space-between; gap: var(--space-4); min-height: 54px; padding: 0 var(--space-4); }
.bone { height: 10px; border-radius: var(--radius-xs); background: var(--bg-hover); }
.bone--name { width: 30%; height: 12px; }
.bone--status { width: 64px; }

.is-turning { animation: sp-turn 0.8s linear infinite; }
@keyframes sp-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .is-turning { animation: none; } }
</style>
