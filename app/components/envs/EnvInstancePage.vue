<script setup lang="ts">
import {
  ChevronDown, Ellipsis, FolderGit2, Gauge, LogOut, MonitorPlay, Pencil, Play, RefreshCw, RotateCw, Share2, Square,
  SquareTerminal, Trash2, X,
} from 'lucide-vue-next'
import { directProblem, directState, envComponentName, instanceKey, machineProblem, machineState, shareDay, useEnvironments } from '~/stores/environments'
import type { EnvComponent, EnvComponentId, EnvInstanceAction, EnvLoginTool, EnvUnityEditor, EnvVersions } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import type { AgentId } from '~/types/chat'
import { formatLocale } from '~/i18n'
import { useNow } from '~/utils/time'
import EnvStatus from './EnvStatus.vue'
import EnvTerminal from './EnvTerminal.vue'
import EnvDesktop from './EnvDesktop.vue'
import EnvDeleteDialog from './EnvDeleteDialog.vue'
import EnvProjectDialog from './EnvProjectDialog.vue'
import EnvSharing from './EnvSharing.vue'
import EnvLoreServer from './EnvLoreServer.vue'
import EnvMachineLore from './EnvMachineLore.vue'
import EnvShareDialog from './EnvShareDialog.vue'
import EnvRenameDialog from './EnvRenameDialog.vue'
import EnvResizeDialog from './EnvResizeDialog.vue'
import EnvVersionPicker from './EnvVersionPicker.vue'
import EnvUnityDialog from './EnvUnityDialog.vue'
import EnvGitlabServer from './EnvGitlabServer.vue'
import EnvChatDefaults from './EnvChatDefaults.vue'
import { GITLAB_COM } from '~/utils/gitHosts'
import { OPENCODE_GO, typedSignIn } from '~/utils/agentCli'
import { openExternal } from '~/composables/useBackend'
import SettingsSection from '~/components/settings/SettingsSection.vue'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsRow from '~/components/settings/SettingsRow.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'
import SettingsStatus from '~/components/settings/SettingsStatus.vue'

/**
 * One instance: its state and power actions, ways into it (project, shell,
 * desktop), sign-ins for the CLIs inside it, its components, and who it is
 * shared with. Jobs (installers, sign-ins, a shell) run in a terminal on this
 * page; Settings > Environments keeps the page alive while another one shows,
 * so a job keeps running.
 *
 * An environment joined from someone's link (a direct host) is the same page
 * without what only its owner can do: no power actions, no sharing, no server.
 * It can be renamed (here only, as its owner named it) and left instead. The owner
 * can rename and resize theirs (Incus renames only stopped instances: a running
 * one is stopped and started again).
 *
 * A single machine (a machine host) is the same page for the machine itself: no power
 * actions, but sharing it (its own SSH server), setting it up (again), editing how Mango reaches it and
 * removing it from Mango; its Lore server is set up with where it listens (EnvMachineLore).
 */
const props = defineProps<{ hostId: string; name: string }>()

const { t } = useI18n()
const envs = useEnvironments()
const now = useNow()
const key = computed(() => instanceKey(props.hostId, props.name))
const inst = computed(() => envs.instance(props.hostId, props.name))
const host = computed(() => envs.host(props.hostId))
/** Joined from a share link: the owner's environment, reached straight. */
const direct = computed(() => host.value?.direct ?? null)
/** A single machine of the user's: the machine itself is this environment. */
const machine = computed(() => host.value?.machine ?? null)
const probe = computed(() => envs.probes[props.hostId] ?? null)
const probing = computed(() => !!envs.probing[props.hostId])
const problem = computed(() => (host.value && direct.value ? directProblem(host.value, probe.value, now.value) : null))
const joinedState = computed(() => (host.value && direct.value ? directState(host.value, probe.value, probing.value) : null))
const machineTrouble = computed(() => (machine.value ? machineProblem(probe.value) : null))
const ownState = computed(() => (machine.value ? machineState(probe.value, probing.value) : null))
/** Joined or a machine: reached straight, never started or stopped from here. */
const single = computed(() => !!direct.value || !!machine.value)
const busy = computed(() => envs.busy[key.value] ?? null)
/** Remembered, so the delete dialog can still name it once it is gone from the list. */
const kind = ref(inst.value?.kind ?? 'container')
watch(inst, (i) => { if (i) kind.value = i.kind })
const running = computed(() => inst.value?.status === 'running' && !busy.value && !problem.value && !machineTrouble.value)
/** Stopped, and the user may start it (never for a joined environment or a machine: nothing to start). */
const stopped = computed(() => !single.value && !!inst.value && ['stopped', 'frozen', 'error', 'unknown'].includes(inst.value.status))

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\.$/, '')

/* ---------- power ---------- */

const actionError = ref<string | null>(null)

async function act(action: EnvInstanceAction) {
  actionError.value = null
  try {
    await envs.act(props.hostId, props.name, action)
  } catch (e) {
    actionError.value = t(`envs.instance.failed.${action}`, { error: errorText(e) })
  }
}

const deleting = ref(false)
const sharing = ref(false)
const renaming = ref(false)
const resizing = ref(false)
const moreItems = computed<MenuItem[]>(() => [
  desktopItem.value,
  { label: t('envs.instance.restart'), icon: RotateCw, divider: true, disabled: !running.value, onSelect: () => act('restart') },
  { label: t('envs.common.share'), icon: Share2, disabled: !running.value, onSelect: () => { sharing.value = true } },
  // Without its instance details (a stale name, or the server didn't list it) there is nothing to rename or resize,
  // but it can still be deleted.
  { label: t('envs.instance.rename'), icon: Pencil, divider: true, disabled: !inst.value || !!busy.value, onSelect: () => { renaming.value = true } },
  { label: t('envs.instance.resize'), icon: Gauge, disabled: !inst.value || !!busy.value, onSelect: () => { resizing.value = true } },
  { label: t('envs.instance.delete'), icon: Trash2, danger: true, divider: true, disabled: !!busy.value, onSelect: () => { deleting.value = true } },
])

/* ---------- rename, resize: what to tell afterwards stays with the instance ---------- */

const note = computed(() => envs.notes[key.value] ?? null)
const dismissNote = () => { delete envs.notes[key.value] }

function onRenamed(newName: string, text: string | null) {
  renaming.value = false
  const to = instanceKey(props.hostId, newName)
  if (text) envs.notes[to] = text
  else delete envs.notes[to]
  // Its page is keyed by name: show the renamed one, unless the user went elsewhere meanwhile.
  const sel = envs.selected
  if (sel?.hostId === props.hostId && sel.instance === props.name) envs.select(props.hostId, newName)
}

function onResized(text: string | null) {
  resizing.value = false
  if (text) envs.notes[key.value] = text
  else dismissNote()
}

function onDeleted() {
  deleting.value = false
  envs.select(props.hostId)
}

/* ---------- a joined environment: check, rename, leave (two steps) ---------- */

const reconnect = () => envs.refreshHost(props.hostId)

const leaving = ref(false)
const leaveBusy = ref(false)
const leaveError = ref<string | null>(null)

async function leave() {
  leaveBusy.value = true
  leaveError.value = null
  try {
    await envs.closeDesktop(props.hostId, props.name)
    await envs.leave(props.hostId)
  } catch (e) {
    leaveError.value = (e instanceof Error ? e.message : String(e)).replace(/\.$/, '')
    leaveBusy.value = false
    leaving.value = false
  }
}

/* ---------- a machine: set it up (again), edit, remove (two steps) ---------- */

function setUpMachine() {
  const h = host.value
  if (!h?.machine) return
  run({
    title: t('envs.machine.settingUp', { name: h.name }),
    doneTitle: t('envs.machine.setUp', { name: h.name }),
    failedTitle: t('envs.machine.setupFailed'),
    label: t('envs.machine.terminal', { name: h.name }),
    start: (cols, rows) => envs.setupMachine(props.hostId, ['base'], cols, rows),
    hint: h.machine.password ? t('lore.machine.runHintPassword') : t('lore.machine.runHint'),
    rows: 12,
    after: async (code) => {
      if (code !== 0) return
      await envs.refreshHost(props.hostId)
      loadComponents(true)
    },
  })
}

const removingMachine = ref(false)
const removeBusy = ref(false)
const removeError = ref<string | null>(null)
async function removeMachine() {
  removeBusy.value = true
  removeError.value = null
  try {
    await envs.closeDesktop(props.hostId, props.name)
    await envs.removeHost(props.hostId)
  } catch (e) {
    removeError.value = errorText(e)
    removeBusy.value = false
    removingMachine.value = false
  }
}
const machineItems = computed<MenuItem[]>(() => [
  desktopItem.value,
  { label: t('envs.machine.edit'), icon: Pencil, divider: true, onSelect: () => { envs.dialog = { kind: 'host', id: props.hostId } } },
  { label: t('envs.machine.setUpAgain'), icon: RotateCw, disabled: jobRunning.value, onSelect: setUpMachine },
  { label: t('envs.common.share'), icon: Share2, disabled: !running.value, onSelect: () => { sharing.value = true } },
  { label: t('envs.machine.remove'), icon: Trash2, danger: true, divider: true, onSelect: () => { removingMachine.value = true } },
])
const joinedItems = computed<MenuItem[]>(() => [
  desktopItem.value,
  { label: t('envs.instance.rename'), icon: Pencil, divider: true, onSelect: () => { envs.dialog = { kind: 'host', id: props.hostId } } },
  { label: t('envs.instance.leaveMore'), icon: LogOut, danger: true, divider: true, onSelect: () => { leaving.value = true; leaveError.value = null } },
])

/** Where everyday commands sign in: the agent user on the machine. */
const agentLogin = computed(() => {
  const h = host.value
  if (!h) return ''
  const at = h.ssh.lastIndexOf('@')
  return `agent@${at >= 0 ? h.ssh.slice(at + 1) : h.ssh}${h.port ? `:${h.port}` : ''}`
})

/** Where it connects to, as `host:port`. */
const endpoint = computed(() => {
  const h = host.value
  if (!h) return ''
  const at = h.ssh.lastIndexOf('@')
  return `${at >= 0 ? h.ssh.slice(at + 1) : h.ssh}${h.port ? `:${h.port}` : ''}`
})
const accessEnds = computed(() => {
  const at = direct.value?.expiresAt
  return at ? shareDay(at, now.value) : null
})

/* ---------- components ---------- */

const components = computed(() => envs.components[key.value] ?? null)
const loadingComponents = computed(() => !!envs.loadingComponents[key.value])
const componentError = computed(() => envs.componentErrors[key.value] ?? null)
const installed = (id: EnvComponentId) => components.value?.find(c => c.id === id)?.installed ?? null
/** It runs a Lore server: its own section shows where to reach it. */
const hasLoreServer = computed(() => installed('lore-server') === true)

function loadComponents(force = false) {
  if (!running.value) return
  if (force || (!components.value && !loadingComponents.value)) {
    envs.refreshComponents(props.hostId, props.name)
    void envs.refreshAgentAuth(props.hostId, props.name)
  }
}
watch(running, (r) => { if (r) loadComponents() })

const installedOnes = computed(() => (components.value ?? []).filter(c => c.installed))

/* ---------- jobs: one terminal at a time ---------- */

interface Job {
  id: number
  title: string
  doneTitle: string
  failedTitle: string
  label: string
  start: (cols: number, rows: number) => Promise<string>
  signIn?: boolean
  shell?: boolean
  /** One line under the terminal while it runs. */
  hint?: string
  rows: number
  after?: (code: number | null) => void
}

const job = ref<Job | null>(null)
const jobRunning = ref(false)
const jobEl = ref<HTMLElement | null>(null)
let jobSeq = 0

async function run(j: Omit<Job, 'id'>) {
  job.value = { ...j, id: ++jobSeq }
  jobRunning.value = true
  await nextTick()
  jobEl.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

function onJobExit(code: number | null) {
  jobRunning.value = false
  job.value?.after?.(code)
}
function closeJob() {
  job.value = null
  jobRunning.value = false
}

const busyTitle = computed(() => (jobRunning.value ? t('envs.job.busy') : undefined))

/** `unity`: the Unity Editor to install along with Unity Hub (`EnvUnityDialog`). */
function install(list: EnvComponent[], versions?: EnvVersions, unity?: EnvUnityEditor | null) {
  // A machine's Lore server is set up with where it listens: its own dialog, or its section's update.
  if (machine.value && list.some(c => c.id === 'lore-server')) {
    if (list.length === 1) {
      envs.dialog = { kind: 'machine-lore', hostId: props.hostId }
      return
    }
    list = list.filter(c => c.id !== 'lore-server')
  }
  if (!list.length) return
  const one = list.length === 1 ? list[0]! : null
  const picked = one ? versions?.[one.id] ?? (one.id === 'unity' ? unity?.version : undefined) : undefined
  const name = one ? envComponentName(one.id) : ''
  const names = one ? (picked ? `${name} ${picked}` : name) : list.length === installedOnes.value.length && list.every(c => c.installed) ? t('envs.job.everything') : t('envs.job.componentCount', list.length)
  // A picked version other than the installed one replaces it (Node.js) or becomes the default (Java).
  const switching = !!(one?.installed && one.versioned && picked && picked !== one.version)
  // A Unity Editor the environment does not have yet is an install, even with the Hub there.
  const adding = !!unity && !(one?.editors ?? []).includes(unity.version)
  const updating = !switching && !adding && list.every(c => c.installed)
  const kind = switching ? 'switch' : updating ? 'update' : 'install'
  const params = { what: names, name, version: picked, place: props.name }
  run({
    title: t(`envs.job.${kind}.title`, params),
    doneTitle: t(`envs.job.${kind}.done`, params),
    failedTitle: t(`envs.job.${kind}.failed`),
    label: t(`envs.job.${kind}.label`, params),
    start: (cols, rows) => envs.install(props.hostId, props.name, list.map(c => c.id), cols, rows, versions, unity),
    rows: 12,
    after: () => loadComponents(true),
  })
}

/** `component`: what must be installed when it is not the tool's own name (OpenCode Go signs in to OpenCode). */
const LOGINS: Array<{ tool: EnvLoginTool; name: string; agent?: 'claude' | 'codex'; component?: EnvComponentId }> = [
  { tool: 'claude', name: 'Claude Code', agent: 'claude' },
  { tool: 'codex', name: 'Codex', agent: 'codex' },
  { tool: 'opencode-go', name: 'OpenCode Go', component: 'opencode' },
  { tool: 'opencode', name: 'OpenCode', component: 'opencode' },
  { tool: 'gh', name: 'GitHub CLI' },
  { tool: 'glab', name: 'GitLab CLI' },
  { tool: 'tailscale', name: 'Tailscale' },
]

const loginNote = (tool: EnvLoginTool) => (tool === 'opencode' ? t('envs.instance.opencodeNote') : undefined)

/** The agents' sign-ins as the environment last said (read with its components, and after each sign-in). */
const agentAuth = computed(() => envs.agentAuth[key.value] ?? null)
/** One sign-in row's state, once read: whether it is signed in (null: nothing to say) and a detail under its name. */
function loginState(tool: EnvLoginTool): { on: boolean | null; detail: string | null } {
  const of = (agent: AgentId) => agentAuth.value?.find(a => a.agent === agent && a.installed)
  if (tool === 'claude' || tool === 'codex') {
    const s = of(tool)
    return s ? { on: s.loggedIn, detail: s.loggedIn ? s.account ?? s.method : null } : { on: null, detail: null }
  }
  const s = of('opencode')
  if (tool === 'opencode-go') return { on: s?.opencodeGo ? true : null, detail: null }
  // OpenCode: the providers it is connected to (the backend's "Free models only" when none: the note says that).
  const providers = tool === 'opencode' && s?.account && s.account !== 'Free models only' ? s.account : null
  return { on: null, detail: providers ? t('envs.instance.opencodeProviders', { list: providers }) : null }
}
const isAgentSignIn = (tool: EnvLoginTool) => tool === 'claude' || tool === 'codex' || tool === 'opencode' || tool === 'opencode-go'

function login(tool: EnvLoginTool, name: string) {
  run({
    title: t('envs.job.signIn.title', { name }),
    doneTitle: t('envs.job.signIn.done', { name }),
    failedTitle: t('envs.job.signIn.failed'),
    label: t('envs.job.signIn.label', { name, place: props.name }),
    start: (cols, rows) => envs.login(props.hostId, props.name, tool, cols, rows),
    // OpenCode asks in the terminal (an API key, a provider to pick) and prints no sign-in page: show it the terminal.
    signIn: !typedSignIn(tool),
    hint: typedSignIn(tool) ? t(`envs.job.signIn.${tool === 'opencode-go' ? 'opencodeGo' : 'opencode'}`) : undefined,
    rows: 12,
    after: (code) => {
      if (code === 0 && tool === 'tailscale') envs.refreshInstances(props.hostId)
      // Whatever the exit code: a sign-in can finish and still be closed with Cancel.
      if (isAgentSignIn(tool)) void envs.refreshAgentAuth(props.hostId, props.name)
    },
  })
}

/**
 * The GitLab CLI signs in to one server at a time: gitlab.com (a device code and a page, like
 * GitHub), or a self-managed one, where glab asks in the terminal (a token works on any version).
 */
function loginGitlab(server: string) {
  otherServer.value = false
  const selfManaged = server !== GITLAB_COM
  run({
    title: t('envs.job.signIn.title', { name: server }),
    doneTitle: t('envs.job.signIn.done', { name: server }),
    failedTitle: t('envs.job.signIn.failed'),
    label: t('envs.job.signIn.gitlabLabel', { server, place: props.name }),
    start: (cols, rows) => envs.login(props.hostId, props.name, 'glab', cols, rows, server),
    signIn: !selfManaged,
    hint: selfManaged
      ? t('envs.job.signIn.tokenMore', { server })
      : undefined,
    rows: 12,
    after: (code) => { if (code === 0 && selfManaged) void envs.loadGitlabHosts() },
  })
}

/** "Another server…": a GitLab server typed in place under the sign-in buttons. */
const otherServer = ref(false)
const gitlabItems = computed<MenuItem[]>(() => [
  { label: GITLAB_COM, onSelect: () => loginGitlab(GITLAB_COM) },
  ...(envs.gitlabHosts ?? []).map(h => ({ label: h, onSelect: () => loginGitlab(h) })),
  { label: t('envs.instance.anotherServer'), divider: true, onSelect: () => { otherServer.value = true } },
])
function openGitlabMenu(toggle: () => void) {
  void envs.loadGitlabHosts()
  toggle()
}

function shell() {
  run({
    title: t('envs.instance.shellIn', { name: props.name }),
    doneTitle: t('envs.instance.shellClosed'),
    failedTitle: t('envs.instance.shellFailed'),
    label: t('envs.instance.shellIn', { name: props.name }),
    start: (cols, rows) => envs.shell(props.hostId, props.name, null, cols, rows),
    shell: true,
    rows: 18,
  })
}

/* ---------- desktop, project ---------- */

const desktopShown = ref(!!envs.desktops[key.value])
/** Either desktop: Mango's own (Xvnc), or a machine's own screen (the GPU desktop). */
const desktopInstalled = computed(() => {
  const a = installed('desktop')
  const b = installed('gpu-desktop')
  return a === null && b === null ? null : !!a || !!b
})
const isDesktop = (id: EnvComponentId) => id === 'desktop' || id === 'gpu-desktop'

/* ---------- Unity: the Hub, and the Editors Mango installs (EnvUnityDialog) ---------- */

const unityOpen = ref(false)
const unityComponent = computed(() => components.value?.find(c => c.id === 'unity') ?? null)
function installUnity(unity: EnvUnityEditor | null) {
  unityOpen.value = false
  if (unityComponent.value) install([unityComponent.value], undefined, unity)
}
/** The Unity row's line: its Editors once the Hub is there, else what it is. */
const unityMeta = (c: EnvComponent) => {
  if (!c.installed) return c.description
  return c.editors?.length ? t('envs.unity.editorsLine', { list: c.editors.join(', ') }) : t('envs.unity.noEditors')
}
const desktopItem = computed<MenuItem>(() => ({
  label: t('envs.instance.openDesktop'),
  icon: MonitorPlay,
  hint: desktopInstalled.value === false ? t('envs.instance.desktopFirst') : undefined,
  disabled: !running.value || desktopInstalled.value === false,
  onSelect: () => { desktopShown.value = true },
}))
const projectOpen = ref(false)

/* ---------- next steps handed over (e.g. from the create dialog) ---------- */

function takeIntent() {
  const intent = envs.intents[key.value]
  if (!intent || !inst.value) return
  delete envs.intents[key.value]
  if (intent === 'login-claude') login('claude', 'Claude Code')
  else if (intent === 'login-gh') login('gh', 'GitHub CLI')
  else if (intent.startsWith('login-glab:')) loginGitlab(intent.slice('login-glab:'.length) || GITLAB_COM)
  else if (intent === 'open-project') projectOpen.value = true
  else if (intent === 'open-desktop') desktopShown.value = true
  else if (intent === 'setup-machine') setUpMachine()
}

watch(inst, (i) => { if (i) takeIntent() })
onMounted(() => { loadComponents(); takeIntent(); void envs.loadGitlabHosts() })
onActivated(() => { loadComponents(); takeIntent() })

/* ---------- presentation ---------- */

const created = computed(() => {
  const ms = inst.value?.createdAt
  if (!ms) return null
  return new Date(ms).toLocaleDateString(formatLocale(), { year: 'numeric', month: 'short', day: 'numeric' })
})
const spaced = (v: string | null | undefined) => v?.replace(/([0-9])([A-Za-z])/, '$1 $2') ?? null
/** "4 CPUs · 8 GiB memory · 40 GiB disk"; what is not set follows the server's profile (an Incus instance). */
const size = computed(() => {
  const i = inst.value
  if (!i) return ''
  const memory = spaced(i.memory)
  const disk = spaced(i.disk)
  if (single.value) {
    return [i.cpus ? t('envs.server.cpuCount', i.cpus) : null, memory ? t('envs.instance.sizeMemory', { size: memory }) : null].filter(Boolean).join(' · ') || '–'
  }
  return [
    i.cpus ? t('envs.server.cpuCount', i.cpus) : t('envs.instance.defaultCpus'),
    memory ? t('envs.instance.sizeMemory', { size: memory }) : t('envs.instance.defaultMemory'),
    disk ? t('envs.instance.sizeDisk', { size: disk }) : t('envs.instance.defaultDisk'),
  ].join(' · ')
})
const addressList = computed(() => (inst.value ? [inst.value.tailscaleIp, ...inst.value.ipv4].filter(Boolean).join(', ') : ''))
/** The line under the title of a joined environment or a machine. */
const singleState = computed(() => joinedState.value ?? ownState.value)
/** Its crumbs: Environments, and its server for an Incus instance. */
const crumbs = computed(() => [
  { label: t('envs.common.title'), onClick: () => envs.home() },
  ...(single.value ? [] : [{ label: host.value?.name ?? t('envs.crumbs.server'), onClick: () => envs.select(props.hostId) }]),
])
const title = computed(() => (single.value && host.value ? host.value.name : props.name))
</script>


<template>
  <SettingsSection :title="title" :crumbs="crumbs">
    <template #title><span data-page-title tabindex="-1">{{ title }}</span></template>
    <template #description>
      <span v-if="!inst">
        <template v-if="envs.loadingInstances[hostId]">{{ t('envs.instance.looking') }}</template>
        <template v-else>{{ host ? t('envs.instance.gone', { host: host.name }) : t('envs.instance.goneServer') }}</template>
      </span>
      <!-- joined from a link: the owner's environment -->
      <span v-else-if="direct && host" class="ip__desc">
        <span>{{ t('envs.instance.sharedFrom') }} <span class="ip__mono selectable">{{ direct.sharedFrom }}</span></span>
        <span v-if="host.name !== name">{{ t('envs.instance.nameThere', { name }) }}</span>
        <span v-if="inst.image">{{ inst.image }}</span>
      </span>
      <!-- a single machine of the user's: the machine itself -->
      <span v-else-if="machine && host" class="ip__desc">
        <span>{{ t('envs.machine.kind') }}</span>
        <span class="ip__mono selectable">{{ host.ssh }}</span>
        <span v-if="probe?.os">{{ probe.os }}</span>
      </span>
      <span v-else class="ip__desc">
        <span>
          {{ inst.kind === 'vm' ? t('envs.instance.vmOn') : t('envs.instance.containerOn') }}
          <button type="button" class="ip__link" @click="envs.select(hostId)">{{ host?.name ?? t('envs.instance.itsServer') }}</button>
        </span>
        <span v-if="inst.image">{{ inst.image }}</span>
      </span>
    </template>

    <template #actions>
      <template v-if="host">
        <template v-if="inst">
          <UiButton
            :variant="stopped || (single && !running) ? 'secondary' : 'primary'"
            size="sm"
            :disabled="!running"
            @click="projectOpen = true"
          >
            <FolderGit2 />{{ t('envs.instance.openProject') }}
          </UiButton>
          <UiButton size="sm" :disabled="!running || jobRunning" :title="busyTitle" @click="shell"><SquareTerminal />{{ t('envs.instance.shell') }}</UiButton>
          <template v-if="!single">
            <UiButton v-if="stopped" variant="primary" size="sm" :loading="busy === 'start'" :disabled="!!busy" @click="act('start')">
              <Play />{{ t('envs.instance.start') }}
            </UiButton>
            <UiButton v-else size="sm" :loading="busy === 'stop'" :disabled="!!busy || inst.status !== 'running'" @click="act('stop')">
              <Square />{{ t('envs.common.stop') }}
            </UiButton>
          </template>
          <UiIconButton v-if="single" :label="t('envs.common.checkAgain')" :disabled="probing" @click="reconnect">
            <RefreshCw :class="{ 'is-turning': probing }" />
          </UiIconButton>
        </template>
        <!-- Its details couldn't be read: checking again is still possible, and so is deleting it. -->
        <UiIconButton v-else :label="t('envs.common.checkAgain')" :disabled="probing" @click="reconnect">
          <RefreshCw :class="{ 'is-turning': probing }" />
        </UiIconButton>
        <UiMenu :items="direct ? joinedItems : machine ? machineItems : moreItems" placement="bottom-end" :width="220" :label="t('envs.instance.moreActions')">
          <template #default="{ toggle, open }">
            <UiIconButton :label="t('envs.instance.moreActions')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle">
              <Ellipsis />
            </UiIconButton>
          </template>
        </UiMenu>
      </template>
      <UiButton v-else size="sm" @click="envs.home()">{{ t('envs.common.title') }}</UiButton>
    </template>

    <!-- what happened to it, what Mango was asked to do -->
    <SettingsGroup v-if="actionError || note || leaving || leaveError || removingMachine || removeError">
      <p v-if="actionError" class="ip__block ip__error selectable" role="alert">{{ actionError }}</p>
      <SettingsRow v-if="note" :label="note" role="status">
        <UiIconButton :label="t('envs.instance.dismiss')" size="sm" @click="dismissNote"><X /></UiIconButton>
      </SettingsRow>
      <SettingsRow v-if="leaving && host" :label="t('envs.instance.leaveConfirm', { name: host.name })" role="group" :aria-label="t('envs.instance.leaveLabel')">
        <UiButton variant="ghost" size="sm" :disabled="leaveBusy" @click="leaving = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="danger" size="sm" :loading="leaveBusy" @click="leave">{{ t('envs.instance.leave') }}</UiButton>
      </SettingsRow>
      <p v-if="leaveError" class="ip__block ip__error selectable" role="alert">{{ t('envs.instance.leaveFailed', { error: leaveError }) }}</p>
      <SettingsRow v-if="removingMachine && host" :label="t('envs.machine.removeConfirm', { name: host.name })" role="group" :aria-label="t('envs.machine.remove')">
        <UiButton variant="ghost" size="sm" :disabled="removeBusy" @click="removingMachine = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="danger" size="sm" :loading="removeBusy" @click="removeMachine">{{ t('envs.machine.removeAction') }}</UiButton>
      </SettingsRow>
      <p v-if="removeError" class="ip__block ip__error selectable" role="alert">{{ t('envs.machine.removeFailed', { error: removeError }) }}</p>
    </SettingsGroup>

    <!-- nothing to read it from: it can still be checked again, or deleted -->
    <SettingsGroup v-if="host && !inst && !envs.loadingInstances[hostId]">
      <SettingsRow :label="t('envs.instance.unlisted')" role="status">
        <template #hint>{{ t('envs.instance.unlistedHint') }}</template>
        <UiButton size="sm" :loading="probing" @click="reconnect">{{ t('envs.common.checkAgain') }}</UiButton>
        <UiButton v-if="!single" variant="danger" size="sm" @click="deleting = true">{{ t('envs.instance.delete') }}</UiButton>
        <UiButton v-else-if="machine" variant="danger" size="sm" @click="removingMachine = true">{{ t('envs.machine.removeAction') }}</UiButton>
        <UiButton v-else variant="danger" size="sm" @click="leaving = true">{{ t('envs.instance.leave') }}</UiButton>
      </SettingsRow>
    </SettingsGroup>

    <template v-if="inst">
      <div class="ip__status" role="status">
        <EnvStatus v-if="single" :state="singleState" />
        <EnvStatus v-else :status="inst.status" :busy="busy" />
        <span v-if="stopped" class="ip__status-hint">{{ t('envs.instance.startHint') }}</span>
      </div>

      <!-- a joined environment it can't use: why, and what to do, calmly -->
      <SettingsGroup v-if="direct && problem">
        <SettingsRow
          :label="problem === 'expired' ? t('envs.instance.expired', { day: accessEnds })
            : problem === 'host-key' ? t('envs.instance.hostKey', { name })
              : problem === 'refused' ? t('envs.instance.refused', { name })
                : t('envs.instance.unreachable', { name })"
          role="status"
        >
          <template #hint>
            <template v-if="problem === 'expired'">{{ t('envs.instance.expiredText') }}</template>
            <template v-else-if="problem === 'host-key'">{{ t('envs.instance.hostKeyText') }}</template>
            <template v-else-if="problem === 'refused'">{{ t('envs.instance.refusedText') }}</template>
            <template v-else>{{ /^100\./.test(endpoint) ? t('envs.instance.unreachableTailnet') : t('envs.instance.unreachableText') }}</template>
            <span v-if="probe?.error && problem !== 'expired'" class="ip__raw selectable">{{ probe.error }}</span>
          </template>
          <UiButton v-if="problem === 'unreachable'" size="sm" :loading="probing" @click="reconnect">{{ t('envs.common.checkAgain') }}</UiButton>
          <UiButton v-else size="sm" @click="envs.openJoin()">{{ t('envs.instance.joinNew') }}</UiButton>
        </SettingsRow>
      </SettingsGroup>

      <!-- a machine it can't use yet: why, and what to do -->
      <SettingsGroup v-if="machine && host && machineTrouble">
        <SettingsRow
          :label="machineTrouble === 'setup' ? t('envs.machine.notSetUp', { name: host.name })
            : machineTrouble === 'host-key' ? t('envs.machine.hostKey', { name: host.name })
              : t('envs.instance.unreachable', { name: host.name })"
          role="status"
        >
          <template #hint>
            <template v-if="machineTrouble === 'setup'">{{ t('envs.machine.notSetUpText', { ssh: host.ssh }) }}</template>
            <template v-else-if="machineTrouble === 'host-key'">{{ t('envs.machine.hostKeyText') }}</template>
            <template v-else>{{ t('envs.machine.unreachableText') }}</template>
            <span v-if="probe?.error" class="ip__raw selectable">{{ probe.error }}</span>
          </template>
          <UiButton v-if="machineTrouble === 'setup'" variant="primary" size="sm" :disabled="jobRunning" @click="setUpMachine">{{ t('envs.machine.setUpAction') }}</UiButton>
          <UiButton v-else size="sm" :loading="probing" @click="reconnect">{{ t('envs.common.checkAgain') }}</UiButton>
        </SettingsRow>
      </SettingsGroup>

      <!-- facts -->
      <SettingsGroup v-if="direct">
        <SettingsRow :label="t('envs.common.connectsTo')">
          <span class="ip__value ip__mono selectable">{{ endpoint }}</span>
        </SettingsRow>
        <SettingsRow :label="t('envs.common.accessEnds')">
          <span v-if="accessEnds" class="ip__value tabular" :class="{ 'ip__value--ended': problem === 'expired' }">{{ accessEnds }}</span>
          <span v-else class="ip__value ip__value--off">{{ t('envs.common.whenRevoked') }}</span>
        </SettingsRow>
        <SettingsRow v-if="addressList" :label="t('envs.instance.addressesInside')">
          <span class="ip__value ip__mono selectable">{{ addressList }}</span>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup v-else-if="machine">
        <SettingsRow :label="t('envs.machine.signsIn')">
          <span class="ip__value ip__mono selectable">{{ agentLogin }}</span>
        </SettingsRow>
        <SettingsRow :label="t('envs.common.addresses')">
          <span class="ip__value ip__mono selectable">{{ addressList || '–' }}</span>
        </SettingsRow>
        <SettingsRow :label="t('envs.instance.size')">
          <span class="ip__value tabular">{{ size }}</span>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup v-else>
        <SettingsRow :label="t('envs.common.addresses')">
          <span class="ip__value ip__mono selectable">{{ inst.ipv4.join(', ') || '–' }}</span>
        </SettingsRow>
        <SettingsRow label="Tailscale">
          <span v-if="inst.tailscaleIp" class="ip__value ip__mono selectable">{{ inst.tailscaleIp }}</span>
          <span v-else class="ip__value ip__value--off">{{ host?.tailscale ? t('envs.instance.notOnTailnet') : t('envs.instance.tailscaleOff') }}</span>
        </SettingsRow>
        <SettingsRow :label="t('envs.instance.size')">
          <span class="ip__value tabular">{{ size }}</span>
        </SettingsRow>
        <SettingsRow v-if="created" :label="t('envs.instance.created')">
          <span class="ip__value tabular">{{ created }}</span>
        </SettingsRow>
      </SettingsGroup>

      <!-- a job: an installer, a sign-in, a shell -->
      <SettingsGroup v-if="job" bare>
        <div ref="jobEl" class="ip__job">
          <EnvTerminal
            :key="job.id"
            :start="job.start"
            :title="job.title"
            :done-title="job.doneTitle"
            :failed-title="job.failedTitle"
            :label="job.label"
            :rows="job.rows"
            :sign-in="job.signIn"
            :shell="job.shell"
            @exit="onJobExit"
            @close="closeJob"
          >
            <template v-if="job.hint" #hint>{{ job.hint }}</template>
          </EnvTerminal>
        </div>
      </SettingsGroup>

      <SettingsGroup v-if="desktopShown && running" bare>
        <EnvDesktop :host-id="hostId" :instance="name" @close="desktopShown = false" />
      </SettingsGroup>

      <!-- sign in -->
      <SettingsGroup
        :title="t('common.actions.signIn')"
        :note="running ? t('envs.instance.signInHint', { name: title }) : single ? t('envs.instance.signInReach') : t('envs.instance.signInStart')"
      >
        <SettingsItem v-for="l in LOGINS" :key="l.tool" :name="l.name" :meta="[loginState(l.tool).detail, loginNote(l.tool)]">
          <SettingsStatus v-if="installed(l.component ?? (l.tool as EnvComponentId)) === false">{{ t('envs.common.notInstalled') }}</SettingsStatus>
          <UiMenu v-else-if="l.tool === 'glab'" :items="gitlabItems" placement="bottom-end" :width="240" :label="t('envs.instance.gitlabServer')">
            <template #default="{ toggle, open }">
              <UiButton
                size="sm"
                :disabled="!running || jobRunning"
                :title="busyTitle"
                :aria-expanded="open"
                aria-haspopup="menu"
                @click="openGitlabMenu(toggle)"
              >
                {{ t('common.actions.signIn') }}<ChevronDown class="ip__chev" />
              </UiButton>
            </template>
          </UiMenu>
          <template v-else>
            <SettingsStatus v-if="loginState(l.tool).on !== null" :tone="loginState(l.tool).on ? 'good' : 'idle'">
              {{ loginState(l.tool).on ? t('agents.cli.signedIn') : t('agents.cli.notSignedIn') }}
            </SettingsStatus>
            <UiButton v-if="l.tool === 'opencode-go' && !loginState(l.tool).on" variant="ghost" size="sm" :title="OPENCODE_GO.subscribeUrl" @click="openExternal(OPENCODE_GO.subscribeUrl)">
              {{ t('agents.cli.goSubscribe') }}
            </UiButton>
            <UiButton size="sm" :disabled="!running || jobRunning" :title="busyTitle" @click="login(l.tool, l.name)">
              {{ l.tool === 'opencode' ? t('envs.instance.connectProvider') : t('common.actions.signIn') }}
            </UiButton>
          </template>
          <template v-if="l.tool === 'glab' && otherServer && running && !jobRunning" #below>
            <EnvGitlabServer @pick="loginGitlab" @cancel="otherServer = false" />
          </template>
        </SettingsItem>
      </SettingsGroup>

      <!-- what new chats here start with (its models come from the agents inside) -->
      <EnvChatDefaults :host-id="hostId" :instance="name" :running="running" />

      <!-- a Lore server in it: where to reach it, inside and outside the server -->
      <template v-if="machine">
        <EnvMachineLore v-if="hasLoreServer || machine.lore" :host-id="hostId" :instance="name" :running="running" :job-busy="jobRunning" />
      </template>
      <EnvLoreServer v-else-if="hasLoreServer" :host-id="hostId" :instance="name" :running="running" />

      <!-- components -->
      <SettingsGroup :title="t('envs.common.components')">
        <template #actions>
          <UiIconButton :label="t('envs.common.checkAgain')" size="sm" :disabled="!running || loadingComponents" @click="loadComponents(true)">
            <RefreshCw :class="{ 'is-turning': loadingComponents }" />
          </UiIconButton>
          <UiButton
            variant="ghost"
            size="sm"
            :disabled="!running || jobRunning || !installedOnes.length"
            :title="busyTitle"
            @click="install(installedOnes)"
          >
            {{ t('envs.common.updateAll') }}
          </UiButton>
        </template>

        <!-- A joined environment that can't be reached: what was installed may no longer be true, so don't show it as current. -->
        <p v-if="!running && (!components || problem || machineTrouble)" class="ip__block ip__quiet">
          {{ single ? t('envs.instance.componentsReach') : t('envs.instance.componentsStart') }}
        </p>
        <p v-else-if="componentError" class="ip__block ip__error" role="alert">
          {{ t('envs.instance.componentsFailed') }} <span class="selectable">{{ componentError }}</span>
        </p>

        <template v-if="components && !problem && !machineTrouble">
          <SettingsItem
            v-for="c in components"
            :key="c.id"
            :name="envComponentName(c.id)"
            :meta="[machine && c.id === 'lore-server' ? t('envs.machine.loreComponent') : c.id === 'unity' ? unityMeta(c) : c.description]"
          >
            <template #name>
              {{ envComponentName(c.id) }}
              <span v-if="c.installed && c.version" class="ip__version selectable">{{ c.version }}</span>
            </template>
            <UiButton
              v-if="c.id === 'unity' && c.installed"
              variant="ghost"
              size="sm"
              :disabled="!running || jobRunning"
              :title="busyTitle"
              aria-haspopup="dialog"
              @click="unityOpen = true"
            >
              {{ t('envs.unity.addEditor') }}
            </UiButton>
            <UiButton
              v-if="isDesktop(c.id) && c.installed"
              variant="ghost"
              size="sm"
              :disabled="!running || desktopShown"
              @click="desktopShown = true"
            >
              {{ t('envs.instance.open') }}
            </UiButton>
            <EnvVersionPicker
              v-if="c.versioned"
              :component="c.id"
              :name="envComponentName(c.id)"
              :installed="c.installed ? c.version : null"
              placement="bottom-end"
              @pick="(v) => v && install([c], { [c.id]: v })"
            >
              <template #default="{ toggle, open }">
                <UiButton
                  variant="ghost"
                  size="sm"
                  :disabled="!running || jobRunning"
                  :title="busyTitle ?? (c.installed ? t('envs.instance.otherVersion', { name: envComponentName(c.id) }) : t('envs.instance.pickVersion', { name: envComponentName(c.id) }))"
                  aria-haspopup="dialog"
                  :aria-expanded="open"
                  @click="toggle"
                >
                  {{ t('envs.instance.version') }}<ChevronDown class="ip__chev" />
                </UiButton>
              </template>
            </EnvVersionPicker>
            <UiButton
              :variant="c.installed ? 'ghost' : 'secondary'"
              size="sm"
              :disabled="!running || jobRunning"
              :title="busyTitle"
              :aria-haspopup="c.id === 'unity' && !c.installed ? 'dialog' : undefined"
              @click="c.id === 'unity' && !c.installed ? (unityOpen = true) : install([c])"
            >
              {{ c.installed ? t('envs.common.update') : c.id === 'unity' ? t('envs.unity.installDots') : t('common.actions.install') }}
            </UiButton>
          </SettingsItem>
        </template>
        <div v-else-if="loadingComponents" aria-busy="true" :aria-label="t('envs.common.checkingComponents')">
          <div v-for="n in 4" :key="n" class="ip__bones" aria-hidden="true">
            <span class="bone bone--name" /><span class="bone bone--text" />
          </div>
        </div>
        <EnvUnityDialog
          :open="unityOpen"
          :host-id="hostId"
          :instance="name"
          :hub-installed="!!unityComponent?.installed"
          :editors="unityComponent?.editors ?? []"
          @close="unityOpen = false"
          @install="installUnity"
        />
      </SettingsGroup>

      <!-- who else may use it (only its owner shares it) -->
      <EnvSharing v-if="!direct" :host-id="hostId" :instance="name" :running="running" @share="sharing = true" />
    </template>

    <EnvShareDialog v-if="!direct" :open="sharing" :host-id="hostId" :instance="name" @close="sharing = false" />
    <template v-if="!single">
      <EnvRenameDialog
        :open="renaming"
        :host-id="hostId"
        :name="name"
        :running="inst?.status === 'running'"
        @close="renaming = false"
        @renamed="onRenamed"
      />
      <EnvResizeDialog v-if="inst" :open="resizing" :host-id="hostId" :instance="inst" @close="resizing = false" @resized="onResized" />
    </template>
    <!-- Not gated on `inst`: the list refreshes (and drops it) before the dialog reports back. -->
    <EnvDeleteDialog
      :open="deleting"
      :host-id="hostId"
      :name="name"
      :kind="kind"
      @close="deleting = false"
      @deleted="onDeleted"
    />
    <EnvProjectDialog :open="projectOpen" :host-id="hostId" :instance="name" @close="projectOpen = false" />
  </SettingsSection>
</template>

<style scoped>
/* Facts in one line of text, wrapping between words where they must. */
.ip__desc > * + *::before { content: ' · '; white-space: pre; color: var(--fg-faint); }
.ip__mono { font-family: var(--font-mono); font-size: 0.92em; }
.ip__link {
  color: var(--accent-ink);
  font-weight: 560;
  border-radius: var(--radius-xs);
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 2px;
  transition: text-decoration-color var(--dur-fast) var(--ease-out);
}
.ip__link:hover { text-decoration-color: currentColor; }

.ip__status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-3);
  margin: calc(var(--space-6) * -1 + var(--space-3)) 0 var(--space-6);
}
.ip__status-hint { font-size: var(--text-xs); color: var(--fg-subtle); }

.ip__block { margin: 0; padding: var(--space-3) var(--space-4); font-size: var(--text-sm); text-wrap: pretty; }
.ip__error { font-size: var(--text-xs); color: var(--ripe-error-fg); }
.ip__quiet { color: var(--fg-subtle); }
.ip__raw { display: block; margin-top: 2px; font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--fg-subtle); overflow-wrap: anywhere; }

.ip__value { font-size: var(--text-sm); color: var(--fg-muted); text-align: right; overflow-wrap: anywhere; }
.ip__value.ip__mono { font-size: var(--text-xs); }
.ip__value--off { color: var(--fg-subtle); }
.ip__value--ended { font-weight: 560; color: var(--ripe-waiting-fg); }

.ip__job { scroll-margin: var(--space-4); }
.ip__chev { width: 13px; height: 13px; margin-right: -2px; color: var(--fg-subtle); }
.ip__version { font-family: var(--font-mono); font-size: 11px; font-weight: 400; color: var(--fg-faint); }

.ip__bones { display: flex; align-items: center; gap: var(--space-4); min-height: 54px; padding: 0 var(--space-4); }
.bone { height: 10px; border-radius: var(--radius-xs); background: var(--bg-hover); }
.bone--name { width: 18%; height: 12px; }
.bone--text { width: 36%; }

.is-turning { animation: ip-turn 0.8s linear infinite; }
@keyframes ip-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .is-turning { animation: none; } }
</style>
