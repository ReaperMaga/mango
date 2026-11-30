<script setup lang="ts">
import {
  ChevronDown, CircleCheck, CircleDashed, Ellipsis, FolderGit2, Gauge, Info, Link2, MonitorPlay, Pencil, Play, RefreshCw, RotateCw, Share2, Square,
  SquareTerminal, Trash2, TriangleAlert, X,
} from 'lucide-vue-next'
import { directProblem, directState, envComponentName, instanceKey, machineProblem, machineState, shareDay, useEnvironments } from '~/stores/environments'
import type { EnvComponent, EnvComponentId, EnvInstanceAction, EnvLoginTool, EnvVersions } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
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
import EnvGitlabServer from './EnvGitlabServer.vue'
import { GITLAB_COM } from '~/utils/gitHosts'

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
 * actions and no sharing, but setting it up (again), editing how Mango reaches it and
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
  { label: t('envs.instance.restart'), icon: RotateCw, disabled: !running.value, onSelect: () => act('restart') },
  { label: t('envs.common.share'), icon: Share2, disabled: !running.value, onSelect: () => { sharing.value = true } },
  { label: t('envs.instance.rename'), icon: Pencil, divider: true, disabled: !!busy.value, onSelect: () => { renaming.value = true } },
  { label: t('envs.instance.resize'), icon: Gauge, disabled: !!busy.value, onSelect: () => { resizing.value = true } },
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
  { label: t('envs.machine.edit'), icon: Pencil, onSelect: () => { envs.dialog = { kind: 'host', id: props.hostId } } },
  { label: t('envs.machine.setUpAgain'), icon: RotateCw, disabled: jobRunning.value, onSelect: setUpMachine },
  { label: t('envs.machine.remove'), icon: Trash2, danger: true, divider: true, onSelect: () => { removingMachine.value = true } },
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
  if (force || (!components.value && !loadingComponents.value)) envs.refreshComponents(props.hostId, props.name)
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

function install(list: EnvComponent[], versions?: EnvVersions) {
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
  const picked = one ? versions?.[one.id] : undefined
  const name = one ? envComponentName(one.id) : ''
  const names = one ? (picked ? `${name} ${picked}` : name) : list.length === installedOnes.value.length && list.every(c => c.installed) ? t('envs.job.everything') : t('envs.job.componentCount', list.length)
  // A picked version other than the installed one replaces it (Node.js) or becomes the default (Java).
  const switching = !!(one?.installed && picked && picked !== one.version)
  const updating = !switching && list.every(c => c.installed)
  const kind = switching ? 'switch' : updating ? 'update' : 'install'
  const params = { what: names, name, version: picked, place: props.name }
  run({
    title: t(`envs.job.${kind}.title`, params),
    doneTitle: t(`envs.job.${kind}.done`, params),
    failedTitle: t(`envs.job.${kind}.failed`),
    label: t(`envs.job.${kind}.label`, params),
    start: (cols, rows) => envs.install(props.hostId, props.name, list.map(c => c.id), cols, rows, versions),
    rows: 12,
    after: () => loadComponents(true),
  })
}

const LOGINS: Array<{ tool: EnvLoginTool; name: string; agent?: 'claude' | 'codex' }> = [
  { tool: 'claude', name: 'Claude Code', agent: 'claude' },
  { tool: 'codex', name: 'Codex', agent: 'codex' },
  { tool: 'gh', name: 'GitHub CLI' },
  { tool: 'glab', name: 'GitLab CLI' },
  { tool: 'tailscale', name: 'Tailscale' },
]

function login(tool: EnvLoginTool, name: string) {
  run({
    title: t('envs.job.signIn.title', { name }),
    doneTitle: t('envs.job.signIn.done', { name }),
    failedTitle: t('envs.job.signIn.failed'),
    label: t('envs.job.signIn.label', { name, place: props.name }),
    start: (cols, rows) => envs.login(props.hostId, props.name, tool, cols, rows),
    signIn: true,
    rows: 12,
    after: code => { if (code === 0 && tool === 'tailscale') envs.refreshInstances(props.hostId) },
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
const desktopInstalled = computed(() => installed('desktop'))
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
const memory = computed(() => inst.value?.memory?.replace(/([0-9])([A-Za-z])/, '$1 $2') ?? null)
const disk = computed(() => inst.value?.disk?.replace(/([0-9])([A-Za-z])/, '$1 $2') ?? null)
</script>

<template>
  <div class="ip">
    <template v-if="inst">
    <template v-if="direct && host">
      <!-- joined from a link: the owner's environment -->
      <header class="ip__head">
        <div class="ip__title-row">
          <h2 class="ip__title" data-page-title tabindex="-1">{{ host.name }}</h2>
          <span v-if="joinedState" class="ip__state" :class="`ip__state--${joinedState.tone}`" role="status">
            <span v-if="joinedState.tone === 'checking'" class="ring" aria-hidden="true" />
            <TriangleAlert v-else-if="joinedState.tone === 'bad'" class="ip__state-warn" aria-hidden="true" />
            <span v-else class="ip__state-mark" aria-hidden="true" />
            {{ joinedState.label }}
          </span>
          <span class="ip__actions">
            <UiIconButton :label="t('envs.common.checkAgain')" :disabled="probing" @click="reconnect">
              <RefreshCw :class="{ 'is-turning': probing }" />
            </UiIconButton>
            <UiButton variant="ghost" size="sm" @click="envs.dialog = { kind: 'host', id: hostId }"><Pencil />{{ t('common.actions.rename') }}</UiButton>
            <UiButton v-if="!leaving" variant="ghost" size="sm" @click="leaving = true">{{ t('envs.instance.leave') }}</UiButton>
          </span>
        </div>
        <p class="ip__meta">
          <span>{{ t('envs.instance.sharedFrom') }}</span>
          <span class="ip__mono selectable">{{ direct.sharedFrom }}</span>
          <template v-if="host.name !== name"><span aria-hidden="true">·</span><span class="ip__keep">{{ t('envs.instance.nameThere', { name }) }}</span></template>
          <template v-if="inst.image"><span aria-hidden="true">·</span><span class="ip__clip" :title="inst.image">{{ inst.image }}</span></template>
        </p>

        <div v-if="leaving" class="ip__confirm" role="group" :aria-label="t('envs.instance.leaveLabel')">
          <span>{{ t('envs.instance.leaveConfirm', { name: host.name }) }}</span>
          <span class="ip__confirm-actions">
            <UiButton variant="ghost" size="sm" :disabled="leaveBusy" @click="leaving = false">{{ t('common.actions.cancel') }}</UiButton>
            <UiButton variant="danger" size="sm" :loading="leaveBusy" @click="leave">{{ t('envs.instance.leave') }}</UiButton>
          </span>
        </div>
        <p v-if="leaveError" class="ip__error selectable" role="alert">{{ t('envs.instance.leaveFailed', { error: leaveError }) }}</p>
      </header>

      <!-- can't use it: why, and what to do, calmly -->
      <div v-if="problem" class="ip__problem" role="status">
        <p class="ip__problem-title">
          <template v-if="problem === 'expired'">{{ t('envs.instance.expired', { day: accessEnds }) }}</template>
          <template v-else-if="problem === 'host-key'">{{ t('envs.instance.hostKey', { name }) }}</template>
          <template v-else-if="problem === 'refused'">{{ t('envs.instance.refused', { name }) }}</template>
          <template v-else>{{ t('envs.instance.unreachable', { name }) }}</template>
        </p>
        <p class="ip__problem-text">
          <template v-if="problem === 'expired'">
            {{ t('envs.instance.expiredText') }}
          </template>
          <template v-else-if="problem === 'host-key'">
            {{ t('envs.instance.hostKeyText') }}
          </template>
          <template v-else-if="problem === 'refused'">
            {{ t('envs.instance.refusedText') }}
          </template>
          <template v-else>
            {{ direct && /^100\./.test(endpoint) ? t('envs.instance.unreachableTailnet') : t('envs.instance.unreachableText') }}
          </template>
        </p>
        <p v-if="probe?.error && problem !== 'expired'" class="ip__problem-raw selectable">{{ probe.error }}</p>
        <div class="ip__problem-actions">
          <UiButton v-if="problem === 'unreachable'" size="sm" :loading="probing" @click="reconnect">{{ t('envs.common.checkAgain') }}</UiButton>
          <UiButton v-else size="sm" @click="envs.openJoin()"><Link2 />{{ t('envs.instance.joinNew') }}</UiButton>
        </div>
      </div>

      <dl class="ip__facts">
        <div class="ip__fact">
          <dt>{{ t('envs.common.connectsTo') }}</dt>
          <dd class="ip__mono selectable" :title="endpoint">{{ endpoint }}</dd>
        </div>
        <div class="ip__fact">
          <dt>{{ t('envs.common.accessEnds') }}</dt>
          <dd v-if="accessEnds" class="tabular" :class="{ 'ip__ended': problem === 'expired' }">{{ accessEnds }}</dd>
          <dd v-else class="ip__off">{{ t('envs.common.whenRevoked') }}</dd>
        </div>
        <div v-if="inst.ipv4.length || inst.tailscaleIp" class="ip__fact ip__fact--wide">
          <dt>{{ t('envs.instance.addressesInside') }}</dt>
          <dd class="ip__mono selectable">{{ [inst.tailscaleIp, ...inst.ipv4].filter(Boolean).join(', ') }}</dd>
        </div>
      </dl>
    </template>

    <template v-else-if="machine && host">
      <!-- a single machine of the user's: the machine itself -->
      <header class="ip__head">
        <div class="ip__title-row">
          <h2 class="ip__title" data-page-title tabindex="-1">{{ host.name }}</h2>
          <span v-if="ownState" class="ip__state" :class="`ip__state--${ownState.tone}`" role="status">
            <span v-if="ownState.tone === 'checking'" class="ring" aria-hidden="true" />
            <TriangleAlert v-else-if="ownState.tone === 'bad'" class="ip__state-warn" aria-hidden="true" />
            <span v-else class="ip__state-mark" aria-hidden="true" />
            {{ ownState.label }}
          </span>
          <span class="ip__actions">
            <UiIconButton :label="t('envs.common.checkAgain')" :disabled="probing" @click="reconnect">
              <RefreshCw :class="{ 'is-turning': probing }" />
            </UiIconButton>
            <UiMenu :items="machineItems" placement="bottom-end" :width="220" :label="t('envs.instance.moreActions')">
              <template #default="{ toggle, open }">
                <UiIconButton :label="t('envs.instance.moreActions')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle">
                  <Ellipsis />
                </UiIconButton>
              </template>
            </UiMenu>
          </span>
        </div>
        <p class="ip__meta">
          <span>{{ t('envs.machine.kind') }}</span>
          <span class="ip__mono selectable">{{ host.ssh }}</span>
          <template v-if="probe?.os"><span aria-hidden="true">·</span><span class="ip__clip">{{ probe.os }}</span></template>
        </p>

        <div v-if="removingMachine" class="ip__confirm" role="group" :aria-label="t('envs.machine.remove')">
          <span>{{ t('envs.machine.removeConfirm', { name: host.name }) }}</span>
          <span class="ip__confirm-actions">
            <UiButton variant="ghost" size="sm" :disabled="removeBusy" @click="removingMachine = false">{{ t('common.actions.cancel') }}</UiButton>
            <UiButton variant="danger" size="sm" :loading="removeBusy" @click="removeMachine">{{ t('envs.machine.removeAction') }}</UiButton>
          </span>
        </div>
        <p v-if="removeError" class="ip__error selectable" role="alert">{{ t('envs.machine.removeFailed', { error: removeError }) }}</p>
      </header>

      <!-- can't use it yet: why, and what to do -->
      <div v-if="machineTrouble" class="ip__problem" role="status">
        <p class="ip__problem-title">
          <template v-if="machineTrouble === 'setup'">{{ t('envs.machine.notSetUp', { name: host.name }) }}</template>
          <template v-else-if="machineTrouble === 'host-key'">{{ t('envs.machine.hostKey', { name: host.name }) }}</template>
          <template v-else>{{ t('envs.instance.unreachable', { name: host.name }) }}</template>
        </p>
        <p class="ip__problem-text">
          <template v-if="machineTrouble === 'setup'">{{ t('envs.machine.notSetUpText', { ssh: host.ssh }) }}</template>
          <template v-else-if="machineTrouble === 'host-key'">{{ t('envs.machine.hostKeyText') }}</template>
          <template v-else>{{ t('envs.machine.unreachableText') }}</template>
        </p>
        <p v-if="probe?.error" class="ip__problem-raw selectable">{{ probe.error }}</p>
        <div class="ip__problem-actions">
          <UiButton v-if="machineTrouble === 'setup'" variant="primary" size="sm" :disabled="jobRunning" @click="setUpMachine">{{ t('envs.machine.setUpAction') }}</UiButton>
          <UiButton v-else size="sm" :loading="probing" @click="reconnect">{{ t('envs.common.checkAgain') }}</UiButton>
        </div>
      </div>

      <dl class="ip__facts">
        <div class="ip__fact">
          <dt>{{ t('envs.machine.signsIn') }}</dt>
          <dd class="ip__mono selectable" :title="agentLogin">{{ agentLogin }}</dd>
        </div>
        <div class="ip__fact">
          <dt>{{ t('envs.common.addresses') }}</dt>
          <dd class="ip__mono selectable">{{ [inst.tailscaleIp, ...inst.ipv4].filter(Boolean).join(', ') || '–' }}</dd>
        </div>
        <div class="ip__fact">
          <dt>{{ t('envs.common.cpus') }}</dt>
          <dd class="tabular">{{ inst.cpus ?? '–' }}</dd>
        </div>
        <div class="ip__fact">
          <dt>{{ t('envs.common.memory') }}</dt>
          <dd class="tabular">{{ memory ?? '–' }}</dd>
        </div>
      </dl>
    </template>

    <template v-else>
      <header class="ip__head">
        <div class="ip__title-row">
          <h2 class="ip__title" data-page-title tabindex="-1">{{ name }}</h2>
          <EnvStatus :status="inst.status" :busy="busy" word />
          <span class="ip__actions">
            <UiButton
              v-if="stopped"
              variant="primary"
              size="sm"
              :loading="busy === 'start'"
              :disabled="!!busy"
              @click="act('start')"
            >
              <Play />{{ t('envs.instance.start') }}
            </UiButton>
            <UiButton v-else size="sm" :loading="busy === 'stop'" :disabled="!!busy || inst.status !== 'running'" @click="act('stop')">
              <Square />{{ t('envs.common.stop') }}
            </UiButton>
            <UiMenu :items="moreItems" placement="bottom-end" :width="200" :label="t('envs.instance.moreActions')">
              <template #default="{ toggle, open }">
                <UiIconButton :label="t('envs.instance.moreActions')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle">
                  <Ellipsis />
                </UiIconButton>
              </template>
            </UiMenu>
          </span>
        </div>
        <p class="ip__meta">
          <span>{{ inst.kind === 'vm' ? t('envs.instance.vmOn') : t('envs.instance.containerOn') }}</span>
          <button type="button" class="ip__link" @click="envs.select(hostId)">{{ host?.name ?? t('envs.instance.itsServer') }}</button>
          <template v-if="inst.image"><span aria-hidden="true">·</span><span class="ip__clip" :title="inst.image">{{ inst.image }}</span></template>
        </p>
        <p v-if="actionError" class="ip__error selectable" role="alert">{{ actionError }}</p>
        <p v-if="note" class="ip__note" role="status">
          <Info class="ip__note-icon" aria-hidden="true" />
          <span class="selectable">{{ note }}</span>
          <UiIconButton :label="t('envs.instance.dismiss')" size="sm" @click="dismissNote"><X /></UiIconButton>
        </p>
      </header>

      <dl class="ip__facts">
        <div class="ip__fact">
          <dt>{{ t('envs.common.addresses') }}</dt>
          <dd class="ip__mono selectable">{{ inst.ipv4.join(', ') || '–' }}</dd>
        </div>
        <div class="ip__fact">
          <dt>Tailscale</dt>
          <dd v-if="inst.tailscaleIp" class="ip__mono selectable">{{ inst.tailscaleIp }}</dd>
          <dd v-else class="ip__off">{{ host?.tailscale ? t('envs.instance.notOnTailnet') : t('envs.instance.tailscaleOff') }}</dd>
        </div>
        <div class="ip__fact">
          <dt>{{ t('envs.common.cpus') }}</dt>
          <dd class="tabular">{{ inst.cpus ?? t('envs.instance.serverDefault') }}</dd>
        </div>
        <div class="ip__fact">
          <dt>{{ t('envs.common.memory') }}</dt>
          <dd class="tabular">{{ memory ?? t('envs.instance.serverDefault') }}</dd>
        </div>
        <div class="ip__fact">
          <dt>{{ t('envs.common.disk') }}</dt>
          <dd class="tabular">{{ disk ?? t('envs.instance.poolDefault') }}</dd>
        </div>
        <div v-if="created" class="ip__fact">
          <dt>{{ t('envs.instance.created') }}</dt>
          <dd class="tabular">{{ created }}</dd>
        </div>
      </dl>
    </template>

      <!-- ways in -->
      <div class="ip__work">
        <UiButton :variant="stopped || (single && !running) ? 'secondary' : 'primary'" :disabled="!running" @click="projectOpen = true">
          <FolderGit2 />{{ t('envs.instance.openProject') }}
        </UiButton>
        <UiButton :disabled="!running || jobRunning" :title="busyTitle" @click="shell"><SquareTerminal />{{ t('envs.instance.shell') }}</UiButton>
        <UiButton
          :disabled="!running || desktopInstalled === false"
          :title="desktopInstalled === false ? t('envs.instance.desktopFirst') : undefined"
          @click="desktopShown = true"
        >
          <MonitorPlay />{{ t('envs.common.desktop') }}
        </UiButton>
        <span v-if="stopped" class="ip__work-hint">{{ t('envs.instance.startHint') }}</span>
      </div>

      <div v-if="job" ref="jobEl" class="ip__job">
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

      <EnvDesktop v-if="desktopShown && running" :host-id="hostId" :instance="name" @close="desktopShown = false" />

      <!-- sign in -->
      <section class="ip__sec" aria-labelledby="ip-signin">
        <h3 id="ip-signin" class="ip__h3">{{ t('common.actions.signIn') }}</h3>
        <p v-if="running" class="ip__desc">{{ t('envs.instance.signInHint', { name: machine && host ? host.name : name }) }}</p>
        <p v-else class="ip__desc">{{ single ? t('envs.instance.signInReach') : t('envs.instance.signInStart') }}</p>
        <div class="ip__logins">
          <template v-for="l in LOGINS" :key="l.tool">
            <UiMenu v-if="l.tool === 'glab'" :items="gitlabItems" :width="240" :label="t('envs.instance.gitlabServer')">
              <template #default="{ toggle, open }">
                <UiButton
                  size="sm"
                  :disabled="!running || jobRunning || installed(l.tool) === false"
                  :title="installed(l.tool) === false ? t('envs.instance.installFirst', { name: l.name }) : busyTitle"
                  :aria-expanded="open"
                  aria-haspopup="menu"
                  @click="openGitlabMenu(toggle)"
                >
                  {{ l.name }}<ChevronDown class="ip__more" />
                </UiButton>
              </template>
            </UiMenu>
            <UiButton
              v-else
              size="sm"
              :disabled="!running || jobRunning || installed(l.tool) === false"
              :title="installed(l.tool) === false ? t('envs.instance.installFirst', { name: l.name }) : busyTitle"
              @click="login(l.tool, l.name)"
            >
              <UiAgentIcon v-if="l.agent" :agent="l.agent" class="ip__agent" />{{ l.name }}
            </UiButton>
          </template>
        </div>
        <EnvGitlabServer
          v-if="otherServer && running && !jobRunning"
          class="ip__server"
          @pick="loginGitlab"
          @cancel="otherServer = false"
        />
      </section>

      <!-- who else may use it (only its owner shares it) -->
      <!-- a Lore server in it: where to reach it, inside and outside the server -->
      <template v-if="machine">
        <EnvMachineLore v-if="hasLoreServer || machine.lore" :host-id="hostId" :instance="name" :running="running" :job-busy="jobRunning" />
      </template>
      <EnvLoreServer v-else-if="hasLoreServer" :host-id="hostId" :instance="name" :running="running" />

      <EnvSharing v-if="!single" :host-id="hostId" :instance="name" :running="running" @share="sharing = true" />

      <!-- components -->
      <section class="ip__sec" aria-labelledby="ip-comps">
        <header class="ip__sec-head">
          <h3 id="ip-comps" class="ip__h3">{{ t('envs.common.components') }}</h3>
          <span class="ip__sec-actions">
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
          </span>
        </header>

        <!-- A joined environment that can't be reached: what was installed may no longer be true, so don't show it as current. -->
        <p v-if="!running && (!components || problem || machineTrouble)" class="ip__desc">
          {{ single ? t('envs.instance.componentsReach') : t('envs.instance.componentsStart') }}
        </p>
        <p v-else-if="componentError" class="ip__error" role="alert">
          {{ t('envs.instance.componentsFailed') }} <span class="selectable">{{ componentError }}</span>
        </p>

        <ul v-if="components && !problem && !machineTrouble" class="comps">
          <li v-for="c in components" :key="c.id" class="comp">
            <span class="comp__lead" aria-hidden="true">
              <CircleCheck v-if="c.installed" class="comp__icon comp__icon--ok" />
              <CircleDashed v-else class="comp__icon" />
            </span>
            <span class="comp__text">
              <span class="comp__line">
                <span class="comp__name">{{ envComponentName(c.id) }}</span>
                <span v-if="c.installed && c.version" class="comp__version selectable">{{ c.version }}</span>
                <span v-if="!c.installed" class="comp__state">{{ t('envs.common.notInstalled') }}</span>
              </span>
              <span class="comp__desc">{{ machine && c.id === 'lore-server' ? t('envs.machine.loreComponent') : c.description }}</span>
            </span>
            <span class="comp__actions">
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
                    {{ t('envs.instance.version') }}<ChevronDown class="comp__chev" />
                  </UiButton>
                </template>
              </EnvVersionPicker>
              <UiButton
                :variant="c.installed ? 'ghost' : 'secondary'"
                size="sm"
                :disabled="!running || jobRunning"
                :title="busyTitle"
                @click="install([c])"
              >
                {{ c.installed ? t('envs.common.update') : t('common.actions.install') }}
              </UiButton>
            </span>
          </li>
        </ul>
        <ul v-else-if="loadingComponents" class="comps" aria-busy="true" :aria-label="t('envs.common.checkingComponents')">
          <li v-for="n in 4" :key="n" class="comp comp--skeleton" aria-hidden="true">
            <span class="bone bone--icon" /><span class="bone bone--text" />
          </li>
        </ul>
      </section>
    </template>

    <div v-else class="ip__missing">
      <h2 class="ip__title" data-page-title tabindex="-1">{{ name }}</h2>
      <p class="ip__desc">
        <template v-if="envs.loadingInstances[hostId]">{{ t('envs.instance.looking') }}</template>
        <template v-else>{{ host ? t('envs.instance.gone', { host: host.name }) : t('envs.instance.goneServer') }}</template>
      </p>
      <UiButton size="sm" @click="envs.select(hostId)">{{ host ? t('envs.instance.backTo', { host: host.name }) : t('envs.instance.backToServer') }}</UiButton>
    </div>

    <EnvShareDialog v-if="!single" :open="sharing" :host-id="hostId" :instance="name" @close="sharing = false" />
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
  </div>
</template>

<style scoped>
.ip { display: grid; gap: var(--space-5); }

.ip__head { display: grid; gap: var(--space-1); }
.ip__title-row { display: flex; align-items: center; gap: var(--space-3); min-width: 0; }
.ip__title {
  min-width: 0;
  margin: 0;
  font-size: var(--text-xl);
  font-weight: 620;
  letter-spacing: -0.015em;
  line-height: var(--leading-tight);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ip__title:focus { outline: none; }
.ip__actions { flex: none; display: inline-flex; align-items: center; gap: var(--space-1); margin-left: auto; }
.ip__meta {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  margin: 0;
  font-size: var(--text-xs);
  color: var(--fg-subtle);
  white-space: nowrap;
}
.ip__link {
  flex: none;
  color: var(--accent-ink);
  font-weight: 560;
  border-radius: var(--radius-xs);
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 2px;
  transition: text-decoration-color var(--dur-fast) var(--ease-out);
}
.ip__link:hover { text-decoration-color: currentColor; }
.ip__clip { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.ip__meta > .ip__mono { min-width: 0; font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--fg-muted); overflow: hidden; text-overflow: ellipsis; }

/* ---- a joined environment: its state (colour, fill and a word), leaving, what's wrong ---- */
.ip__state {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--text-xs);
  font-weight: 560;
  color: var(--fg-subtle);
  white-space: nowrap;
}
.ip__state-mark {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1.25px var(--ripe-idle);
}
.ip__state--ready { color: var(--fg-muted); }
.ip__state--ready .ip__state-mark { background: var(--ripe-queued); box-shadow: none; }
/* Needs a new link: half full in the "needs you" colour. */
.ip__state--setup { color: var(--ripe-waiting-fg); }
.ip__state--setup .ip__state-mark {
  box-shadow: inset 0 0 0 1.25px var(--ripe-waiting);
  background: linear-gradient(var(--ripe-waiting), var(--ripe-waiting)) bottom / 100% 50% no-repeat;
}
.ip__state--bad { color: var(--ripe-error-fg); }
.ip__state-warn { flex: none; width: 12px; height: 12px; stroke-width: 2; color: var(--ripe-error); }

.ip__confirm {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-top: var(--space-2);
  padding: var(--space-2) var(--space-2) var(--space-2) var(--space-3);
  font-size: var(--text-sm);
  color: var(--fg);
  background: color-mix(in oklch, var(--ripe-error) 8%, transparent);
  border: 1px solid color-mix(in oklch, var(--ripe-error) 35%, transparent);
  border-radius: var(--radius-md);
  text-wrap: pretty;
}
.ip__confirm-actions { flex: none; display: inline-flex; gap: var(--space-1); }

.ip__problem {
  display: grid;
  justify-items: start;
  gap: var(--space-1);
  padding: var(--space-4);
  background: var(--bg-panel);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
}
.ip__problem-title { margin: 0; font-size: var(--text-md); font-weight: 600; color: var(--fg); }
.ip__problem-text { margin: 0; max-width: 70ch; font-size: var(--text-sm); color: var(--fg-muted); text-wrap: pretty; }
.ip__problem-raw { margin: var(--space-1) 0 0; max-width: 70ch; font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--fg-subtle); overflow-wrap: anywhere; }
.ip__problem-actions { margin-top: var(--space-2); }
.ip__fact--wide { grid-column: span 2; }
.ip__keep { flex: none; }
.ip__fact dd.ip__ended { font-weight: 560; color: var(--ripe-waiting-fg); }

.ring {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1.5px solid var(--fg-subtle);
  border-right-color: transparent;
  animation: ip-turn 0.7s linear infinite;
}
.ip__error { margin: 0; font-size: var(--text-xs); color: var(--ripe-error-fg); text-wrap: pretty; }
.ip__note { display: flex; align-items: center; gap: var(--space-2); margin: var(--space-1) 0 0; font-size: var(--text-xs); color: var(--fg-muted); text-wrap: pretty; }
.ip__note-icon { flex: none; width: 13px; height: 13px; color: var(--fg-subtle); }

.ip__facts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: var(--space-3) var(--space-5);
  margin: 0;
  padding: var(--space-4) 0;
  border-top: 1px solid var(--line-soft);
  border-bottom: 1px solid var(--line-soft);
}
.ip__fact { display: grid; gap: 2px; min-width: 0; }
.ip__fact dt { font-size: var(--text-xs); color: var(--fg-subtle); }
.ip__fact dd { margin: 0; min-width: 0; font-size: var(--text-sm); color: var(--fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ip__fact dd.ip__mono { font-family: var(--font-mono); font-size: var(--text-xs); }
.ip__fact dd.ip__off { color: var(--fg-subtle); }

.ip__work { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
.ip__work-hint { font-size: var(--text-xs); color: var(--fg-subtle); }
.ip__job { scroll-margin: var(--space-4); }

/* ---- sections ---- */
.ip__sec { display: grid; gap: var(--space-2); margin-top: var(--space-3); }
.ip__sec-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); }
.ip__sec-actions { display: inline-flex; align-items: center; gap: var(--space-1); }
.ip__h3 { margin: 0; font-size: var(--text-lg); font-weight: 620; letter-spacing: -0.01em; }
.ip__desc { margin: 0; max-width: 70ch; font-size: var(--text-sm); color: var(--fg-subtle); text-wrap: pretty; }
.ip__logins { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: var(--space-1); }
.ip__agent { width: 13px; height: 13px; }
.ip__more { color: var(--fg-subtle); }
.ip__server { margin-top: var(--space-2); }

/* ---- components ---- */
.comps { display: grid; margin: 0; padding: 0; list-style: none; }
.comp {
  display: grid;
  grid-template-columns: 14px 1fr auto;
  align-items: center;
  gap: var(--space-3);
  min-height: 48px;
  padding: var(--space-2) 0;
  border-top: 1px solid var(--line-soft);
}
.comp:last-child { border-bottom: 1px solid var(--line-soft); }
.comp__lead { display: grid; place-items: center; align-self: start; height: 20px; }
.comp__icon { width: 14px; height: 14px; stroke-width: 1.85; color: var(--ripe-idle); }
.comp__icon--ok { color: var(--ripe-queued); }
.comp__text { display: grid; min-width: 0; }
.comp__line { display: flex; align-items: baseline; gap: var(--space-2); min-width: 0; }
.comp__name { flex: none; font-size: var(--text-md); font-weight: 600; color: var(--fg); }
.comp__version { min-width: 0; font-size: var(--text-xs); color: var(--fg-subtle); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.comp__state { font-size: var(--text-xs); font-weight: 560; color: var(--fg-subtle); }
.comp__desc { font-size: var(--text-xs); color: var(--fg-subtle); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.comp__actions { display: inline-flex; align-items: center; gap: var(--space-1); }
.comp__actions .comp__chev { width: 13px; height: 13px; margin-right: -2px; color: var(--fg-subtle); }

.comp--skeleton { grid-template-columns: 14px 1fr; }
.bone { height: 10px; border-radius: var(--radius-xs); background: var(--bg-hover); }
.bone--icon { width: 14px; height: 14px; border-radius: 50%; }
.bone--text { width: 40%; height: 12px; }

.ip__missing { display: grid; justify-items: start; gap: var(--space-3); }

.is-turning { animation: ip-turn 0.8s linear infinite; }
@keyframes ip-turn { to { transform: rotate(360deg); } }
</style>
