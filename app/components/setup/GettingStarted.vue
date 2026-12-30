<script setup lang="ts">
import { Boxes, Check, Copy, Ellipsis, ExternalLink, GitBranch } from 'lucide-vue-next'
import type { AuthStatus, SetupTool, SetupToolId } from '~/types/ipc'
import type { CliAgentId as AgentId } from '~/types/chat'
import { call, openExternal } from '~/composables/useBackend'
import { AGENT_CLI, OPENCODE_GO, copyToClipboard, goConnected, opencodeLogin, shortVersion } from '~/utils/agentCli'
import { useWorkspace } from '~/stores/workspace'
import { useLore } from '~/stores/lore'
import { useModels } from '~/stores/models'
import type { MenuItem } from '~/types/ui'
import LoginTerminal from '~/components/settings/LoginTerminal.vue'

/**
 * "Get started": shown on the first launch, and from the palette or Settings
 * later. A row for each agent CLI, git and (optional) Lore, with the one thing to do next at its end: install it with
 * the vendor's own installer (picked by the backend), then sign in to an agent. Either runs in a terminal under its
 * row, so the user can follow it and answer its prompts.
 */
const { t } = useI18n()
const ws = useWorkspace()
const lore = useLore()
const open = computed(() => ws.dialog === 'setup')

const ORDER: SetupToolId[] = ['claude', 'codex', 'opencode', 'git', 'lore']
const isAgent = (id: SetupToolId): id is AgentId => id === 'claude' || id === 'codex' || id === 'opencode'
/** Only for some projects: missing, it reads as a choice, not a gap. */
const isOptional = (id: SetupToolId) => id === 'lore'
const isWindows = /Win/.test(navigator.platform)
const modKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

/* ---------- what is installed ---------- */

const tools = ref<SetupTool[] | null>(null)
const checkError = ref<string | null>(null)
const checking = ref(false)
/** Sign-in state of installed agents; 'checking' while a check runs. */
const auth = reactive<Partial<Record<AgentId, AuthStatus | 'checking' | null>>>({})

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\.$/, '')

async function checkAuth(agent: AgentId) {
  // Keep a known answer on screen while the new one comes in: no flicker, no repeat announcement.
  if (auth[agent] === undefined) auth[agent] = 'checking'
  auth[agent] = await call('agent_auth_status', { agent }).catch(() => null)
}

async function refresh() {
  checking.value = true
  try {
    const found = await call('setup_check')
    tools.value = [...found].sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id))
    checkError.value = null
    await Promise.all(found.filter(f => f.installed && isAgent(f.id)).map(f => checkAuth(f.id as AgentId)))
  } catch (e) {
    checkError.value = errorText(e)
  } finally {
    checking.value = false
  }
}

type RowState = 'checking' | 'missing' | 'installed' | 'signed-in' | 'signed-out'
function stateOf(tool: SetupTool): RowState {
  if (!tool.installed) return 'missing'
  if (!isAgent(tool.id)) return 'installed'
  const a = auth[tool.id]
  if (a === 'checking' || a === undefined) return 'checking'
  return a?.loggedIn ? 'signed-in' : 'signed-out'
}

function account(tool: SetupTool): string {
  const a = isAgent(tool.id) ? auth[tool.id] : null
  if (!a || a === 'checking') return ''
  return a.account ?? (a.method ? t('agents.cli.withMethod', { method: a.method }) : '')
}

/** Its second line: the account it is signed in with, what to do when Mango cannot install it, else what it is for. */
function about(tool: SetupTool): string {
  if (!tool.installed && !tool.install) return t('start.setup.cantInstall')
  return (stateOf(tool) === 'signed-in' && account(tool)) || t(`start.setup.role.${tool.id}`)
}
/** OpenCode works without a sign-in: what it can be connected to is behind its dots. */
const connects = (tool: SetupTool) => stateOf(tool) === 'signed-in' && isAgent(tool.id) && !!AGENT_CLI[tool.id]?.optionalSignIn
const connectItems = (tool: SetupTool): MenuItem[] => [
  ...(goConnected(auth[tool.id as AgentId] as AuthStatus) ? [] : [
    { label: t('agents.cli.goSignIn'), disabled: !!job.value, onSelect: () => run(tool, 'signin', opencodeLogin(tool.version, OPENCODE_GO.provider)) },
    { label: t('agents.cli.goSubscribe'), onSelect: () => openExternal(OPENCODE_GO.subscribeUrl) },
  ]),
  { label: t('agents.cli.connectAnother'), disabled: !!job.value, onSelect: () => run(tool, 'signin', opencodeLogin(null)) },
]

/** At least one agent can take a chat. */
const ready = computed(() => tools.value?.some(f => stateOf(f) === 'signed-in') ?? false)

/* ---------- running an installer or a sign-in ---------- */

interface Job {
  tool: SetupTool
  kind: 'install' | 'signin'
  phase: 'running' | 'verifying' | 'failed'
  note: string
  /** bumped per attempt so "Try again" gets a fresh terminal */
  attempt: number
  link: string | null
  /** A sign-in other than the CLI's plain one (OpenCode's providers). */
  command?: string[]
}
const job = ref<Job | null>(null)
const busy = computed(() => !!job.value && job.value.phase !== 'failed')
const jobEl = ref<HTMLElement | null>(null)
const listEl = ref<HTMLElement | null>(null)
const holdJob = (el: unknown) => { jobEl.value = el as HTMLElement | null }

watch(open, (isOpen) => {
  if (isOpen) refresh()
  else job.value = null
}, { immediate: true })

function run(tool: SetupTool, kind: Job['kind'], command?: string[]) {
  job.value = { tool, kind, phase: 'running', note: '', attempt: (job.value?.attempt ?? 0) + 1, link: null, command }
  nextTick(() => jobEl.value?.scrollIntoView({ block: 'nearest' }))
}

const startInstall = (tool: SetupToolId) => (cols: number, rows: number) => call('setup_install', { tool, cols, rows })

const jobTitle = computed(() => {
  const j = job.value
  if (!j) return ''
  if (j.phase === 'verifying') return t('start.setup.checking')
  if (j.phase === 'failed') return j.kind === 'install' ? t('start.setup.installFailed', { name: j.tool.name }) : t('agents.cli.signInUnfinished')
  return j.kind === 'install' ? t('agents.cli.installing', { name: j.tool.name }) : t('agents.cli.signingInTo', { name: j.tool.name })
})

async function onExit(code: number | null) {
  const j = job.value
  if (!j || j.phase !== 'running') return
  j.phase = 'verifying'
  if (code === 0 && isAgent(j.tool.id)) useModels().forget(j.tool.id)
  await refresh()
  if (job.value !== j) return
  const now = tools.value?.find(f => f.id === j.tool.id)
  const bin = isAgent(j.tool.id) ? AGENT_CLI[j.tool.id]?.bin ?? j.tool.name : j.tool.id
  if (j.kind === 'install') {
    // Settings > Version control > Lore and the New project dialog read the CLI from the Lore store: tell them too.
    if (j.tool.id === 'lore' && lore.cli) lore.loadCli()
    if (now?.installed) return finish()
    j.note = code === 0
      ? t('start.setup.installedNotFound', { bin })
      : code == null
        ? t('agents.cli.installerStopped')
        : t('agents.cli.installerExited', { code })
  } else {
    const a = isAgent(j.tool.id) ? auth[j.tool.id] : null
    if (a && a !== 'checking' && a.loggedIn) return finish()
    j.note = code === 0
      ? t('agents.cli.closedSignedOut', { bin })
      : code == null
        ? t('agents.cli.signInExited', { bin })
        : t('agents.cli.signInExitedCode', { bin, code })
  }
  j.phase = 'failed'
}

function onFailed(message: string) {
  if (!job.value) return
  job.value.note = t('agents.cli.cantStart', { message: message.replace(/\.$/, '') })
  job.value.phase = 'failed'
}

/** Close the terminal (unmounting it stops the process) and land back in the list. */
async function finish() {
  const wasRunning = job.value?.phase === 'running'
  job.value = null
  await nextTick()
  listEl.value?.querySelector<HTMLElement>('button:not(:disabled)')?.focus()
  if (wasRunning) refresh()
}

const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
async function copyLink(url: string) {
  await copyToClipboard(url)
  copied.value = true
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => { copied.value = false }, 1600)
}
onBeforeUnmount(() => clearTimeout(copiedTimer))

function close() {
  if (busy.value) return
  ws.closeSetup()
}
</script>

<template>
  <UiDialog :open="open" :title="t('start.setup.title')" :width="600" :dismissible="!busy" @close="close">
    <p class="m-second setup__lede">{{ t('start.setup.lede') }}</p>

    <div v-if="checkError" class="setup__error" role="alert">
      <span class="m-grow">{{ t('start.setup.checkFailed', { message: checkError }) }}</span>
      <UiButton :loading="checking" @click="refresh">{{ t('common.actions.retry') }}</UiButton>
    </div>

    <ul v-else ref="listEl" class="tools" :aria-label="t('start.setup.tools')" :aria-busy="!tools || undefined">
      <li v-if="!tools" class="tools__wait"><UiStatus tone="busy">{{ t('start.setup.checking') }}</UiStatus></li>
      <li v-for="tool in tools ?? []" :key="tool.id">
        <div class="m-set">
          <span class="m-set__i">
            <UiAgentIcon v-if="isAgent(tool.id)" :agent="tool.id" />
            <component :is="tool.id === 'git' ? GitBranch : Boxes" v-else aria-hidden="true" />
          </span>
          <div class="setup__main">
            {{ tool.name }}
            <span v-if="tool.version" class="m-small m-quiet tabular" :title="tool.path ?? undefined">{{ shortVersion(tool.version) }}</span>
            <span v-else-if="isOptional(tool.id)" class="m-small m-quiet">{{ t('start.setup.optional') }}</span>
            <p class="m-set__s">{{ about(tool) }}</p>
          </div>
          <span class="m-set__c" role="status">
            <UiStatus v-if="stateOf(tool) === 'checking'" tone="busy">{{ t('agents.cli.checkingSignIn') }}</UiStatus>
            <template v-else-if="stateOf(tool) === 'missing'">
              <UiButton v-if="tool.install" :disabled="!!job" :title="`${tool.install.via}: ${tool.install.command}`" @click="run(tool, 'install')">{{ t('common.actions.install') }}</UiButton>
              <UiButton v-else @click="openExternal(tool.helpUrl)"><ExternalLink />{{ t('start.setup.downloadPage') }}</UiButton>
            </template>
            <UiButton v-else-if="stateOf(tool) === 'signed-out'" :disabled="!!job" @click="run(tool, 'signin')">{{ t('common.actions.signIn') }}</UiButton>
            <template v-else>
              <UiStatus tone="good">{{ stateOf(tool) === 'installed' ? t('agents.cli.installed') : connects(tool) && goConnected(auth[tool.id as AgentId] as AuthStatus) ? t('agents.cli.goConnected') : t('start.setup.ready') }}</UiStatus>
              <UiMenu v-if="connects(tool)" class="setup__more" :items="connectItems(tool)" placement="bottom-end" :label="t('common.actions.more')">
                <template #default="{ toggle, open: shown }">
                  <UiIconButton :label="t('common.actions.more')" aria-haspopup="menu" :aria-expanded="shown" @click="toggle"><Ellipsis /></UiIconButton>
                </template>
              </UiMenu>
            </template>
          </span>
        </div>

        <!-- The installer or the CLI's sign-in, running right here. -->
        <section v-if="job && job.tool.id === tool.id" :ref="holdJob" class="job" :aria-label="jobTitle">
          <div class="job__line">
            <UiStatus class="m-grow" role="status" :tone="job.phase === 'failed' ? 'bad' : 'busy'">{{ jobTitle }}</UiStatus>
            <template v-if="job.phase === 'running' && job.link">
              <UiButton :title="job.link" @click="openExternal(job.link)"><ExternalLink />{{ t('agents.cli.openSignInPage') }}</UiButton>
              <UiIconButton :label="copied ? t('common.actions.copied') : t('agents.cli.copyLink')" @click="copyLink(job.link)"><Check v-if="copied" /><Copy v-else /></UiIconButton>
            </template>
            <UiButton v-if="job.phase !== 'verifying'" variant="ghost" @click="finish">
              {{ job.phase === 'failed' ? t('common.actions.close') : job.kind === 'install' ? t('start.setup.stop') : t('common.actions.cancel') }}
            </UiButton>
            <UiButton v-if="job.phase === 'failed'" @click="run(job.tool, job.kind, job.command)">{{ t('common.actions.retry') }}</UiButton>
          </div>
          <p v-if="job.phase === 'failed'" class="job__note is-fail selectable" role="alert">{{ job.note }} {{ t('agents.cli.outputKept') }}</p>
          <div class="job__term">
            <LoginTerminal
              v-if="job.kind === 'install'"
              :key="`install-${job.attempt}`"
              :start="startInstall(job.tool.id)"
              :label="t('agents.cli.installer', { name: job.tool.name })"
              :rows="10"
              @exit="onExit"
              @failed="onFailed"
            />
            <LoginTerminal
              v-else-if="isAgent(job.tool.id) && AGENT_CLI[job.tool.id]"
              :key="`signin-${job.attempt}`"
              :command="job.command ?? AGENT_CLI[job.tool.id]!.login"
              :label="t('agents.cli.signInTerminal', { name: job.tool.name })"
              :rows="10"
              @exit="onExit"
              @failed="onFailed"
              @link="job.link = $event"
            />
          </div>
          <p v-if="job.phase === 'running'" class="job__note">
            <template v-if="job.kind === 'install'">{{ t('start.setup.answerInstaller') }}{{ isWindows ? ` ${t('start.setup.windowsAsks')}` : '' }}</template>
            <template v-else>{{ t('start.setup.signInHint', { keys: `${modKey} V`, enter: 'Enter' }) }}</template>
          </p>
        </section>
      </li>
    </ul>

    <template #note>{{ t('start.setup.later', { keys: `${modKey} K` }) }}</template>
    <template #footer>
      <UiButton v-if="ready" variant="primary" data-autofocus :disabled="busy" @click="close">{{ t('common.actions.done') }}</UiButton>
      <UiButton v-else variant="ghost" :disabled="busy" @click="close">{{ t('start.setup.skip') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.setup__lede { max-width: 70ch; text-wrap: pretty; }
.setup__error { display: flex; align-items: center; gap: 16px; color: var(--ripe-error-fg); }
/* The rows bring their own 24px edge. */
.tools { margin: 0 -23px; padding: 0; list-style: none; }
.tools__wait { height: 280px; padding: 16px 24px; }
.setup__main { min-width: 0; }
.setup__more { margin: 0 -6px 0 -4px; }
.job { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 0 24px 16px 48px; scroll-margin: 16px; }
.job__line { display: flex; align-items: center; gap: 8px; min-height: var(--h-ctl); }
.job__note { margin: 0; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); text-wrap: pretty; }
.job__note.is-fail { color: var(--ripe-error-fg); }
.job__term { overflow: hidden; border: 1px solid var(--line-soft); border-radius: var(--radius-sm); }
.job__term:focus-within { border-color: var(--focus-ring); }
</style>
