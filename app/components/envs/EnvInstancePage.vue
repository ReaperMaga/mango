<script setup lang="ts">
import { ChevronDown, Ellipsis, FolderOpen, FolderPlus, GitFork, Plus, X } from 'lucide-vue-next'
import type { EnvComponentId } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { formatLocale } from '~/i18n'
import { checkAgain, type EnvAt, openShell, placeOf, power, readTools, setupMachine, signIn } from '~/composables/envActions'
import { envNext, envWord, fewNames, isAgentTool, projectsAt, systemName, toolRows, toolsToAdd } from '~/composables/envView'
import { isGuest } from '~/composables/envAccess'
import { type EnvDialogKind, envMenu } from '~/composables/envMenu'
import { envState } from '~/composables/envProjects'
import { directProblem, machineProblem, shareDay, useEnvironments } from '~/stores/environments'
import { useEnvJobs } from '~/stores/envJobs'
import { useWorkspace } from '~/stores/workspace'
import { GITLAB_COM } from '~/utils/gitHosts'
import { SURFACE } from '~/utils/surface'
import { useNow } from '~/utils/time'
import EnvChatDefaults from '~/components/envs/EnvChatDefaults.vue'
import EnvDesktop from '~/components/envs/EnvDesktop.vue'
import EnvDialogs from './EnvDialogs.vue'
import EnvFact from './EnvFact.vue'
import EnvLog from './EnvLog.vue'
import EnvLoreServer from './EnvLoreServer.vue'
import EnvMachineLore from './EnvMachineLore.vue'
import EnvPeople from './EnvPeople.vue'
import EnvStrip from './EnvStrip.vue'
import EnvToolRow from './EnvToolRow.vue'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsSection from '~/components/settings/SettingsSection.vue'

/**
 * One environment: a line that says what is next, then a row per agent and tool with its one step, who it is shared
 * with, and what is known about it. Installs, sign-ins and shells are jobs of stores/envJobs.ts: they go on when the page
 * is left, and are here again when it is back. A page stands from the moment its environment is being created.
 *
 * An environment joined from someone's link has no power, size or sharing of its own; a single machine has no power, and
 * is set up and shared as itself.
 */
const props = defineProps<{ hostId: string; name: string }>()

const { t } = useI18n()
const envs = useEnvironments()
const jobs = useEnvJobs()
const ws = useWorkspace()
const now = useNow()

const at = computed<EnvAt>(() => ({ hostId: props.hostId, instance: props.name }))
const key = computed(() => placeOf(at.value))
const host = computed(() => envs.host(props.hostId))
/** Someone else's on a server: they alone change its entry, set it up and share it further. */
const guest = computed(() => isGuest(host.value))
const inst = computed(() => envs.instance(props.hostId, props.name))
const direct = computed(() => host.value?.direct ?? null)
const machine = computed(() => host.value?.machine ?? null)
const single = computed(() => !!direct.value || !!machine.value)
const title = computed(() => (single.value && host.value ? host.value.name : props.name))
const probe = computed(() => envs.probes[props.hostId] ?? null)
const probing = computed(() => !!envs.probing[props.hostId])
const busy = computed(() => envs.busy[key.value] ?? null)

const state = computed(() => envState(props.hostId, props.name))
const running = computed(() => state.value.tone === 'ready')
/** It can be started here: it is there, and it is stopped. */
const stopped = computed(() => !single.value && !!inst.value && ['stopped', 'frozen', 'error'].includes(inst.value.status) && !busy.value)

/* ---------- its tools, and what is next ---------- */

const rows = computed(() => toolRows(at.value))
const agents = computed(() => rows.value.filter(r => isAgentTool(r.id)))
const tools = computed(() => rows.value.filter(r => !isAgentTool(r.id)))
const setup = computed(() => jobs.job(key.value, 'setup'))
/** Nothing is next for an environment that is off, except what is being done to it. */
const next = computed(() => {
  const n = envNext(at.value, rows.value)
  return n && (running.value || ('job' in n && n.job.slot === 'setup')) ? n : null
})
const word = computed(() => envWord(at.value))
/** The rows show while it runs, and while its first setup fills them in. */
const shown = computed(() => running.value || (!!setup.value && setup.value.phase !== 'done'))
const reading = computed(() => running.value && !envs.components[key.value] && !rows.value.length)
const more = computed(() => (running.value && envs.components[key.value] ? toolsToAdd(at.value, rows.value) : []))

const open = ref<EnvComponentId | null>(null)
const toggle = (id: EnvComponentId) => { open.value = open.value === id ? null : id }
/** The setup's log on the page itself: asked for from the menu, or there is no row to open for it. */
const log = ref(false)
watch(() => setup.value?.id, () => { log.value = false })

/* ---------- why it can't be used ---------- */

const trouble = computed<{ text: string; more: string; raw: string | null; action: { label: string; run: () => unknown; primary?: boolean } } | null>(() => {
  const h = host.value
  if (!h) return null
  const again = { label: t('envs.common.checkAgain'), run: () => checkAgain(at.value) }
  const raw = probe.value?.error ?? null
  if (h.direct) {
    const p = directProblem(h, probe.value, now.value)
    const join = guest.value ? again : { label: t('envs.instance.joinNew'), run: () => envs.openJoin() }
    switch (p) {
      case 'expired': return { text: t('envs.instance.expired', { day: shareDay(h.direct.expiresAt!, now.value) }), more: t('envs.instance.expiredText'), raw: null, action: join }
      case 'host-key': return { text: t('envs.instance.hostKey', { name: props.name }), more: t('envs.instance.hostKeyText'), raw, action: join }
      case 'refused': return { text: t('envs.instance.refused', { name: props.name }), more: t('envs.instance.refusedText'), raw, action: join }
      case 'unreachable': return { text: t('envs.instance.unreachable', { name: props.name }), more: /@?100\./.test(h.ssh) ? t('envs.instance.unreachableTailnet') : t('envs.instance.unreachableText'), raw, action: again }
    }
    return null
  }
  if (h.machine) {
    switch (machineProblem(probe.value)) {
      case 'setup': return { text: t('envs.machine.notSetUp', { name: h.name }), more: t('envs.machine.notSetUpText', { ssh: h.ssh }), raw: null, action: guest.value ? again : { label: t('envs.machine.setUpAction'), run: () => setupMachine(props.hostId), primary: true } }
      case 'host-key': return { text: t('envs.machine.hostKey', { name: h.name }), more: t('envs.machine.hostKeyText'), raw, action: again }
      case 'unreachable': return { text: t('envs.instance.unreachable', { name: h.name }), more: t('envs.machine.unreachableText'), raw, action: again }
    }
    return null
  }
  if (inst.value || envs.loadingInstances[props.hostId] || probing.value || !probe.value) return null
  return { text: t('envs.instance.gone', { host: h.name }), more: t('envs.instance.unlistedHint'), raw, action: again }
})

/* ---------- ways in ---------- */

const dialogs = ref<{ show: (k: EnvDialogKind) => void } | null>(null)
const desktop = ref(!!envs.desktops[key.value])
const shell = computed(() => jobs.job(key.value, 'shell'))
async function openTerminal() {
  if (!jobs.running(key.value, 'shell')) await openShell(at.value)
  await nextTick()
  document.getElementById('env-shell')?.scrollIntoView({ block: 'nearest' })
}

/** The projects there that Mango knows, then the ways to open another one. */
const projects = computed(() => projectsAt(at.value))
const ask = (dialog: 'open-env' | 'new' | 'clone') => ws.askProject(dialog, at.value)
const projectItems = computed<MenuItem[]>(() => [
  ...projects.value.map(p => ({ label: p.name, aside: p.loc.dir, asideMono: true, onSelect: () => void ws.openEnvProject(p.loc, p.name) })),
  { label: t('envs.menu.openFolder'), icon: FolderOpen, divider: projects.value.length > 0, onSelect: () => ask('open-env') },
  { label: t('envs.menu.newProject'), icon: FolderPlus, onSelect: () => ask('new') },
  { label: t('envs.menu.clone'), icon: GitFork, onSelect: () => ask('clone') },
])
const menu = computed(() => envMenu(at.value, {
  dialog: k => dialogs.value?.show(k),
  desktop: () => { desktop.value = true },
  log: setup.value ? () => { log.value = !log.value } : undefined,
}))

/* ---------- reading it, and what was asked for from elsewhere ---------- */

function load() {
  if (running.value && !envs.components[key.value] && !envs.loadingComponents[key.value]) void readTools(at.value)
}
watch(running, load)

function takeIntent() {
  const intent = envs.intents[key.value]
  if (!intent || !inst.value) return
  delete envs.intents[key.value]
  if (intent === 'login-claude') void signIn(at.value, 'claude')
  else if (intent === 'login-gh') void signIn(at.value, 'gh')
  else if (intent.startsWith('login-glab:')) void signIn(at.value, 'glab', intent.slice('login-glab:'.length) || GITLAB_COM)
  else if (intent === 'open-project') ask('open-env')
  else if (intent === 'open-desktop') desktop.value = true
  else if (intent === 'setup-machine') void setupMachine(props.hostId)
}
watch(() => [inst.value, envs.intents[key.value]], takeIntent)
onMounted(() => { load(); takeIntent() })
onActivated(() => { load(); takeIntent() })

/* ---------- facts ---------- */

const created = computed(() => {
  const ms = inst.value?.createdAt
  return ms ? new Date(ms).toLocaleDateString(formatLocale(), { year: 'numeric', month: 'short', day: 'numeric' }) : null
})
const spaced = (v: string | null | undefined) => v?.replace(/([0-9])([A-Za-z])/, '$1 $2').replace('GiB', 'GB') ?? null
/** "4 CPUs, 8 GB"; what is not set has no limit but the server's own. */
const size = computed(() => {
  const i = inst.value
  if (!i) return ''
  return [i.cpus ? t('envs.server.cpuCount', i.cpus) : null, spaced(i.memory)].filter(Boolean).join(', ')
})
const system = computed(() => systemName(inst.value?.image || probe.value?.os || ''))
const facts = computed(() => {
  const h = host.value
  if (!h) return ''
  return [
    direct.value ? t('envs.kit.sharedBy', { name: direct.value.sharedFrom.split('/')[0]! }) : machine.value ? h.ssh : t('envs.kit.onHost', { host: h.name }),
    system.value,
    size.value || (inst.value && !single.value ? t('envs.kit.noLimits') : ''),
  ].filter(Boolean).join(' · ')
})
const endpoint = computed(() => {
  const h = host.value
  return h ? `${h.ssh.slice(h.ssh.lastIndexOf('@') + 1)}${h.port ? `:${h.port}` : ''}` : ''
})
const hasLore = computed(() => rows.value.some(r => r.id === 'lore-server' && r.component))
const lostHost = computed(() => !host.value)
</script>

<template>
  <SettingsSection :title="title" :crumbs="[{ label: t('envs.common.title'), onClick: () => envs.home() }]">
    <template #title><span data-page-title tabindex="-1">{{ title }}</span></template>
    <template #description>
      <span v-if="lostHost">{{ t('envs.instance.goneServer') }}</span>
      <span v-else class="ip__desc">
        <template v-if="!next && !trouble && !stopped"><UiStatus :tone="word.tone">{{ word.label }}</UiStatus><span class="ip__dot"> · </span></template>
        <span class="selectable">{{ facts }}</span>
      </span>
    </template>
    <template v-if="host" #actions>
      <UiButton :disabled="!running" @click="openTerminal">{{ t('envs.server.shell') }}</UiButton>
      <UiMenu v-if="SURFACE.projects" :items="projectItems" placement="bottom-end" :width="264" :max-width="440" :label="t('envs.menu.project')">
        <template #default="{ toggle: show, open: up }">
          <UiButton :variant="running && !next ? 'primary' : 'secondary'" :disabled="!running" aria-haspopup="menu" :aria-expanded="up" @click="show">
            {{ t('envs.menu.project') }}<ChevronDown class="btn__chev" />
          </UiButton>
        </template>
      </UiMenu>
      <UiMenu :items="menu" placement="bottom-end" :width="240" :label="t('envs.instance.moreActions')">
        <template #default="{ toggle: show, open: up }">
          <UiIconButton class="ip__more" :label="t('envs.instance.moreActions')" :active="up" aria-haspopup="menu" :aria-expanded="up" @click="show"><Ellipsis /></UiIconButton>
        </template>
      </UiMenu>
    </template>

    <!-- what is next -->
    <EnvStrip v-if="next" :at="at" :next="next" :name="title" :on="single ? null : host?.name ?? null" :log="log" @log="log = !log" />
    <div v-else-if="trouble" class="m-strip ip__strip">
      <UiRipenessDot status="waiting" />
      <span class="m-grow" role="status">
        {{ trouble.text }}
        <span class="ip__why">{{ trouble.more }}</span>
        <span v-if="trouble.raw" class="ip__raw selectable">{{ trouble.raw }}</span>
      </span>
      <UiButton :variant="trouble.action.primary ? 'primary' : 'secondary'" :loading="probing" @click="trouble.action.run()">{{ trouble.action.label }}</UiButton>
    </div>
    <div v-else-if="stopped" class="m-strip ip__strip">
      <UiRipenessDot status="idle" />
      <span class="m-grow" role="status">{{ inst?.status === 'error' ? t('envs.next.broken') : t('envs.next.stopped') }}</span>
      <UiButton variant="primary" @click="power(at, 'start')">{{ t('envs.instance.start') }}</UiButton>
    </div>
    <EnvLog v-if="log && !next && setup" class="ip__strip" :job="setup" />

    <div v-if="envs.notes[key]" class="ip__note" role="status">
      <span class="m-grow selectable">{{ envs.notes[key] }}</span>
      <UiIconButton size="sm" :label="t('envs.instance.dismiss')" @click="delete envs.notes[key]"><X /></UiIconButton>
    </div>

    <SettingsGroup v-if="shell" id="env-shell" :title="t('envs.server.shell')">
      <template #actions>
        <UiButton variant="ghost" size="sm" @click="jobs.dismiss(shell.id)">{{ t('common.actions.close') }}</UiButton>
      </template>
      <EnvLog :job="shell" :rows="18" ask />
    </SettingsGroup>
    <SettingsGroup v-if="desktop && running" bare class="ip__desktop">
      <EnvDesktop :host-id="hostId" :instance="name" @close="desktop = false" />
    </SettingsGroup>

    <template v-if="shown">
      <SettingsGroup v-if="agents.length || reading" :title="t('envs.kit.agents')" :aria-busy="reading || undefined">
        <template v-if="reading">
          <div v-for="n in 3" :key="n" class="m-it" aria-hidden="true"><i class="ip__bone is-icon" /><i class="ip__bone" /><i class="ip__bone is-long" /></div>
        </template>
        <EnvToolRow v-for="r in agents" :key="r.id" :at="at" :row="r" :open="open === r.id" @toggle="toggle(r.id)" />
        <EnvChatDefaults v-if="SURFACE.projects && running && agents.some(r => r.component)" :host-id="hostId" :instance="name" :running="running" />
      </SettingsGroup>

      <SettingsGroup v-if="tools.length || more.length" :title="t('envs.kit.tools')">
        <EnvToolRow
          v-for="r in tools"
          :key="r.id"
          :at="at"
          :row="r"
          :open="open === r.id"
          @toggle="toggle(r.id)"
          @unity="dialogs?.show('unity')"
          @desktop="desktop = true"
        />
        <button v-if="more.length" type="button" class="m-it is-go" aria-haspopup="dialog" @click="dialogs?.show('tools')">
          <Plus aria-hidden="true" />
          <span class="ip__add">{{ t('envs.kit.add') }}</span>
          <span class="m-it__d m-cut">{{ fewNames(more) }}</span>
        </button>
      </SettingsGroup>
      <p v-if="envs.componentErrors[key]" class="ip__bad selectable" role="alert">{{ t('envs.instance.componentsFailed') }} {{ envs.componentErrors[key] }}</p>
    </template>

    <template v-if="inst || machine">
      <!-- a Lore server in it: where to reach it, inside and outside the server -->
      <EnvMachineLore v-if="machine && (hasLore || machine.lore)" :host-id="hostId" :instance="name" :running="running" />
      <EnvLoreServer v-else-if="hasLore" :host-id="hostId" :instance="name" :running="running" />

      <component :is="SURFACE.access" v-if="SURFACE.access && single && host" :host="host" />
      <EnvPeople v-if="!direct && !guest" :at="at" :running="running" @share="dialogs?.show('share')" />

      <SettingsGroup :title="t('envs.kit.details')">
        <template v-if="direct">
          <EnvFact :label="t('envs.common.connectsTo')" :value="endpoint" />
          <EnvFact :label="t('envs.common.accessEnds')" :value="direct.expiresAt ? shareDay(direct.expiresAt, now) : t('envs.common.whenRevoked')" />
          <EnvFact v-if="host?.name !== name" :label="t('envs.kit.nameThere')" :value="name" />
        </template>
        <EnvFact v-if="machine" :label="t('envs.machine.signsIn')" :value="`agent@${endpoint}`" />
        <EnvFact v-if="inst?.ipv4.length" :label="direct ? t('envs.instance.addressesInside') : t('envs.lore.address')" :value="inst.ipv4.join(', ')" />
        <EnvFact v-if="inst?.tailscaleIp" label="Tailscale" :value="inst.tailscaleIp" />
        <EnvFact v-if="created" :label="t('envs.instance.created')" :value="created" />
        <EnvFact v-if="inst && !single" :label="t('envs.instance.size')" :value="[size || t('envs.kit.noLimits'), inst.disk ? t('envs.instance.sizeDisk', { size: spaced(inst.disk) }) : ''].filter(Boolean).join(', ')">
          <template #end><UiButton variant="ghost" size="sm" :disabled="!!busy" @click="dialogs?.show('resize')">{{ t('envs.instance.resize') }}</UiButton></template>
        </EnvFact>
        <EnvFact v-else-if="size" :label="t('envs.instance.size')" :value="size" />
      </SettingsGroup>
    </template>

    <EnvDialogs ref="dialogs" :at="at" />
  </SettingsSection>
</template>

<style scoped>
.ip__desc > :first-child { vertical-align: baseline; }
.ip__desc :deep(.state) { font-size: inherit; line-height: inherit; }
.ip__more { margin: 0 -6px 0 -2px; }
.ip__strip { margin-bottom: 24px; }
.ip__why, .ip__raw { display: block; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); text-wrap: pretty; }
.ip__why { margin-top: 2px; max-width: 72ch; }
.ip__raw { margin-top: 4px; font-family: var(--font-mono); overflow-wrap: anywhere; }
.ip__note { display: flex; align-items: center; gap: 8px; margin-bottom: 24px; padding: 0 24px; color: var(--fg-muted); }
.ip__desktop :deep(.sgroup__rows) { padding: 0; }
.ip__add { white-space: nowrap; }
.ip__bad { margin: 8px 0 0; padding: 0 24px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--ripe-error-fg); }
.ip__bone { height: 8px; width: 96px; border-radius: var(--radius-xs); background: var(--bg-hover); }
.ip__bone.is-icon { width: 16px; }
.ip__bone.is-long { width: 160px; }
</style>
