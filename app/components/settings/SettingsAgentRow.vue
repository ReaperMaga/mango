<script lang="ts">
import type { AuthStatus } from '~/types/ipc'

/** What the settings page knows about one agent's sign-in. */
export interface AuthEntry {
  status: AuthStatus | null
  loading: boolean
  /** why the last check failed, when it did */
  error: string | null
}

export type AuthView = 'unknown' | 'missing' | 'checking' | 'error' | 'in' | 'out'

/** Where an agent stands: not installed, still checking, the check failed, signed in or out. */
export function authView(installed: boolean | null, auth: AuthEntry): AuthView {
  if (installed === false) return 'missing'
  if (auth.error && !auth.loading) return 'error'
  const status = installed ? auth.status : null
  if (!status) return installed === null && !auth.loading ? 'unknown' : 'checking'
  return status.loggedIn ? 'in' : 'out'
}
</script>

<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue'
import { Check, Copy, Download, ExternalLink, RefreshCw } from 'lucide-vue-next'
import { AGENT_CLI, OPENCODE_GO, copyToClipboard, goConnected, opencodeLogin, shortVersion } from '~/utils/agentCli'
import { releaseAgents } from '~/agents'
import { useWorkspace } from '~/stores/workspace'
import { useUsage } from '~/stores/usage'
import { useModels } from '~/stores/models'
import { useEnvironments } from '~/stores/environments'
import type { AgentInfo } from '~/types/ipc'
import type { AgentId, CliAgentId } from '~/types/chat'
import { call, openExternal } from '~/composables/useBackend'
import { remotePlace } from '~/composables/envProjects'
import { formatLocale } from '~/i18n'
import { parseEnvPath } from '~/utils/envPath'
import { shortAgo, useNow } from '~/utils/time'
import { limitLabel } from '~/utils/usageSummary'
import LoginTerminal from './LoginTerminal.vue'
import SettingsCliJob from './SettingsCliJob.vue'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsStatus from './SettingsStatus.vue'

/**
 * One agent's page in Settings > Agents: is its CLI installed, is it signed in (and the actions that change
 * that: sign-in runs the CLI's own login command in a terminal right on the page), the plan it is signed in
 * with, and how much of that plan's limits is used.
 */
const props = defineProps<{
  agent: AgentId
  name: string
  /** from detect_agents; null until known */
  info: AgentInfo | null
  auth: AuthEntry
  /** Re-query sign-in state; with `detect` also look for the CLI again. */
  refresh: (opts?: { detect?: boolean }) => Promise<AuthStatus | null>
}>()

const { t } = useI18n()
const ws = useWorkspace()
const models = useModels()
const cli = computed(() => AGENT_CLI[props.agent] ?? null)
/** The installer's id: only the CLI agents have one (a provider runs Claude Code, whose CLI is updated on its own page). */
const tool = computed<CliAgentId | null>(() =>
  props.agent === 'claude' || props.agent === 'codex' || props.agent === 'opencode' ? props.agent : null,
)
/** No sign-in needed (opencode): signing in only connects a provider, and there is no sign-out. */
const optionalSignIn = computed(() => !!cli.value?.optionalSignIn)
/** What the terminal runs: the CLI's own sign-in, or for OpenCode the one asked for (Go, or any provider). */
const loginArgv = ref<string[] | null>(null)
const loginCommand = computed(() => (loginArgv.value ?? cli.value?.login ?? []).join(' '))

/** true / false once known, null while we are still finding out. */
const installed = computed<boolean | null>(() => props.info?.installed ?? props.auth.status?.installed ?? null)
const status = computed(() => (installed.value ? props.auth.status : null))
const view = computed(() => authView(installed.value, props.auth))
const version = computed(() => shortVersion(props.info?.version ?? null))

const crumbs = computed(() => [{ label: t('settings.nav.agents'), onClick: () => { ws.settingsPage = null } }])

/** The account, or what the CLI says instead when it names none. */
const account = computed(() => {
  const s = status.value
  if (!s?.loggedIn) return ''
  if (s.account) return s.account
  return s.detail && !/^(logged|signed) in\.?$/i.test(s.detail) ? s.detail : ''
})

/** The CLI's own line, when it says more than "not logged in". */
const signedOutDetail = computed(() => {
  const d = status.value?.detail?.trim()
  if (!d || status.value?.loggedIn) return ''
  return /^not (logged|signed) in\.?$/i.test(d) ? '' : d
})

/* ---------- the plan ---------- */

/** Where each vendor manages a plan. */
const MANAGE: Record<string, { site: string; url: string }> = {
  claude: { site: 'claude.ai', url: 'https://claude.ai/settings/billing' },
  codex: { site: 'ChatGPT', url: 'https://chatgpt.com/#settings/Account' },
}
const manage = computed(() => MANAGE[props.agent] ?? null)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/* ---------- copy ---------- */

const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

async function copyLink(text: string) {
  await copyToClipboard(text)
  copied.value = true
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => { copied.value = false }, 1600)
}

/* ---------- re-check ---------- */

const rechecking = ref(false)
async function recheck() {
  if (rechecking.value) return
  rechecking.value = true
  actionError.value = null
  try {
    await props.refresh({ detect: true })
  } finally {
    rechecking.value = false
  }
}

/* ---------- update the CLI ---------- */

type CliPhase = 'running' | 'checking' | 'failed'
interface CliJob { phase: CliPhase; note: string; attempt: number }
const cliJob = ref<CliJob | null>(null)
const cliAttempt = ref(0)
const updateBtn = ref<ComponentPublicInstance | null>(null)
const cliBusy = computed(() => !!cliJob.value && cliJob.value.phase !== 'failed')
/** "Updated to 2.1.0." under the version for a moment after an update. */
const updatedNote = ref<string | null>(null)
let updatedTimer: ReturnType<typeof setTimeout> | undefined

const cliJobTitle = computed(() => {
  const j = cliJob.value
  if (!j) return ''
  if (j.phase === 'checking') return t('agents.page.checking')
  if (j.phase === 'failed') return t('agents.cli.updateFailed', { name: props.name })
  return t('agents.cli.updating', { name: props.name })
})

/** The vendor's installer again: it fetches the newest release, which is also how it updates. */
function startUpdate() {
  if (!tool.value || cliBusy.value || login.value !== 'off') return
  updatedNote.value = null
  clearTimeout(updatedTimer)
  cliJob.value = { phase: 'running', note: '', attempt: ++cliAttempt.value }
}

const startCli = (cols: number, rows: number) => call('setup_install', { tool: tool.value!, cols, rows })

async function onCliExit(code: number | null) {
  const j = cliJob.value
  if (!j || j.phase !== 'running') return
  j.phase = 'checking'
  await props.refresh({ detect: true })
  if (cliJob.value !== j) return
  const now = ws.agents.find(a => a.id === props.agent) ?? props.info
  if (now?.installed) {
    // The kept process runs the old binary: the next turn must start the new one. The CLI's own
    // model catalog may have changed too, so the picker asks again instead of showing a stale list.
    releaseAgents(p => p.agent === props.agent)
    if (tool.value) models.forget(tool.value)
    const version = shortVersion(now.version)
    updatedNote.value = version ? t('agents.cli.updatedTo', { version }) : t('agents.cli.updated')
    clearTimeout(updatedTimer)
    updatedTimer = setTimeout(() => { updatedNote.value = null }, 8000)
    cliJob.value = null
    await focusUpdate()
    return
  }
  j.note = code === 0
    ? t('agents.cli.installedNotFound', { name: props.name })
    : code == null
      ? t('agents.cli.installerStopped')
      : code === 130
        ? t('agents.cli.installerInterrupted')
        : t('agents.cli.installerExited', { code })
  j.phase = 'failed'
}

function onCliFailed(message: string) {
  if (!cliJob.value) return
  cliJob.value.note = t('agents.cli.cantStart', { message: message.replace(/\.$/, '') })
  cliJob.value.phase = 'failed'
}

async function closeCliJob() {
  const wasRunning = cliJob.value?.phase === 'running'
  cliJob.value = null
  if (wasRunning) await props.refresh({ detect: true })
  await focusUpdate()
}

/** Back to the Update button after the job's terminal goes. */
async function focusUpdate() {
  await nextTick()
  ;(updateBtn.value?.$el as HTMLElement | undefined)?.focus()
}

/* ---------- sign in ---------- */

type Login = 'off' | 'running' | 'verifying' | 'failed'
const login = ref<Login>('off')
/** bumped per attempt so "Try again" gets a fresh terminal */
const attempt = ref(0)
const loginLink = ref<string | null>(null)
const loginNote = ref('')
const pasteMod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
const stateRow = ref<ComponentPublicInstance | null>(null)
const loginEl = ref<HTMLElement | null>(null)

/** Back to the account row's first button, after an inline panel closes. */
async function focusState(selector = 'button') {
  await nextTick()
  ;(stateRow.value?.$el as HTMLElement | undefined)?.querySelector<HTMLElement>(selector)?.focus()
}

/** `go`: OpenCode's own subscription; `any`: plain `auth login`, which asks for the provider. */
function startLogin(which?: 'go' | 'any' | 'keep') {
  if (!cli.value || cliBusy.value) return
  if (which !== 'keep') loginArgv.value = props.agent !== 'opencode' ? null
    : which === 'go' ? opencodeLogin(props.info?.version ?? null, OPENCODE_GO.provider)
    : opencodeLogin(null)
  actionError.value = null
  confirming.value = false
  loginLink.value = null
  loginNote.value = ''
  attempt.value++
  login.value = 'running'
  // In a short window the terminal opens below the fold: bring all of it into view.
  nextTick(() => loginEl.value?.scrollIntoView({ block: 'nearest' }))
}

/** Cancel a running sign-in, or dismiss a finished one. Unmounting the terminal kills its process. */
async function closeLogin() {
  const wasRunning = login.value === 'running'
  login.value = 'off'
  void focusState()
  if (wasRunning) props.refresh()
}

async function onLoginExit(code: number | null) {
  if (login.value !== 'running') return
  login.value = 'verifying'
  const now = await props.refresh()
  if (login.value !== 'verifying') return
  if (code === 0 && now?.loggedIn) {
    await closeLogin()
    void usage.refresh(props.agent, true, 'local')
    return
  }
  const bin = cli.value?.bin ?? props.name
  loginNote.value = code === 0
    ? t('agents.cli.closedSignedOut', { bin })
    : code == null
      ? t('agents.cli.signInStopped', { bin })
      : code === 130
        ? t('agents.cli.signInInterrupted', { bin })
        : t('agents.cli.signInExitedCode', { bin, code })
  login.value = 'failed'
}

function onLoginFailed(message: string) {
  loginNote.value = t('agents.row.cantStart', { command: loginCommand.value, message })
  login.value = 'failed'
}

/* ---------- sign out ---------- */

const confirming = ref(false)
const signingOut = ref(false)
const actionError = ref<string | null>(null)

async function askSignOut() {
  actionError.value = null
  confirming.value = true
  // Land on the safe choice.
  await focusState('[data-cancel]')
}

function cancelSignOut() {
  confirming.value = false
  void focusState('[data-signout]')
}

async function signOut() {
  if (signingOut.value || cliBusy.value) return
  signingOut.value = true
  try {
    await releaseAgents(p => p.agent === props.agent)
    await call('agent_logout', { agent: props.agent })
    confirming.value = false
    await props.refresh()
    void focusState()
  } catch (err) {
    const why = (err instanceof Error ? err.message : String(err)).replace(/\.$/, '')
    actionError.value = cli.value?.logout
      ? t('agents.cli.signOutFailed', { name: props.name, why, command: cli.value.logout })
      : t('agents.cli.signOutFailedPlain', { name: props.name, why })
    confirming.value = false
  } finally {
    signingOut.value = false
  }
}

/* ---------- usage ---------- */

const usage = useUsage()
const envs = useEnvironments()
const now = useNow(15_000)
const entry = computed(() => usage.entries[props.agent])
/** A remote project's agents are its environment's: their plans are read there. */
const where = computed(() => remotePlace(ws.activeProjectPath)?.where ?? null)
/** This computer's agent not installed: nothing to read, unless the project's agents are an environment's. */
const usageShown = computed(() => !optionalSignIn.value && (usage.place !== 'local' || installed.value !== false))

const updated = computed(() => {
  const e = entry.value
  let when = ''
  if (e.loading) when = t('shell.usage.readingNow')
  else if (e.fetchedAt) when = now.value - e.fetchedAt < 45_000 ? t('shell.usage.updatedNow') : t('shell.usage.updatedAgo', { ago: shortAgo(e.fetchedAt, now.value) })
  return [where.value && t('agents.usage.in', { where: where.value }), when].filter(Boolean).join(' · ')
})

type Level = 'ok' | 'high' | 'full'
const level = (percent: number): Level => (percent >= 100 ? 'full' : percent >= 80 ? 'high' : 'ok')
const clock = (at: number) => new Date(at).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' })

/** "Resets in 2 h 36 min", "Resets Wed 21:00", "Resets 16 Dec" (as the usage dialog says it). */
function resetText(at: number | null): string {
  if (at === null) return ''
  const mins = Math.ceil((at - now.value) / 60_000)
  if (mins <= 0) return t('shell.usage.resetting')
  if (mins < 60) return t('shell.usage.resetsMin', { n: mins })
  if (mins < 24 * 60) return t('shell.usage.resetsHours', { h: Math.floor(mins / 60), m: mins % 60 })
  if (mins < 6 * 24 * 60) return t('shell.usage.resetsAt', { when: `${new Date(at).toLocaleDateString(formatLocale(), { weekday: 'short' })} ${clock(at)}` })
  return t('shell.usage.resetsAt', { when: new Date(at).toLocaleDateString(formatLocale(), { day: 'numeric', month: 'short' }) })
}
const resetTitle = (at: number | null) => (at === null ? undefined : new Date(at).toLocaleString(formatLocale(), { dateStyle: 'full', timeStyle: 'short' }))

/** "today 14:32", or "Wed 14:32" for an older one. */
function whenText(at: number): string {
  const d = new Date(at)
  const today = d.toDateString() === new Date(now.value).toDateString()
  return today ? t('shell.usage.today', { time: clock(at) }) : `${d.toLocaleDateString(formatLocale(), { weekday: 'short' })} ${clock(at)}`
}

const needsSignIn = computed(() => !!entry.value.error && /sign(ed)? in|log ?in|auth/i.test(entry.value.error))

/** An environment's agents sign in on its page in Settings > Environments; this computer's right here. */
function usageSignIn() {
  const loc = parseEnvPath(usage.place)
  if (!loc) return startLogin()
  envs.select(loc.hostId, loc.instance)
  envs.openView()
}

const usageNote = computed(() => [t('agents.usage.free'), entry.value.resets.length ? '' : t('agents.usage.noReset')].filter(Boolean).join(' '))

onBeforeUnmount(() => { clearTimeout(copiedTimer); clearTimeout(updatedTimer) })
</script>

<template>
  <SettingsSection :title="name" :crumbs="crumbs">
    <!-- the CLI: its version and path, Update / Install, and the installer running below -->
    <SettingsGroup v-if="tool" :title="t('agents.page.cli')">
      <SettingsRow :label="name">
        <template #label>{{ name }}<span v-if="installed && version" class="ver tabular">{{ version }}</span></template>
        <template v-if="installed === false || info?.path || updatedNote" #hint>
          <i18n-t v-if="installed === false" keypath="agents.cli.notFound" scope="global">
            <template #command><code>{{ cli?.bin ?? name }}</code></template>
          </i18n-t>
          <template v-else-if="info?.path"><code class="path selectable">{{ info.path }}</code></template>
          <span v-if="updatedNote" class="good">{{ updatedNote }}</span>
        </template>

        <template v-if="installed === false">
          <SettingsStatus>{{ t('agents.cli.notInstalled') }}</SettingsStatus>
          <UiButton size="sm" @click="ws.openSetup()">{{ t('agents.cli.installMore') }}</UiButton>
        </template>
        <template v-else-if="installed">
          <UiButton ref="updateBtn" size="sm" variant="ghost" :disabled="cliBusy || login !== 'off'" :aria-label="t('agents.cli.updateNamed', { name })" @click="startUpdate">
            <Download aria-hidden="true" />{{ t('agents.row.update') }}
          </UiButton>
        </template>
        <UiIconButton :label="t('agents.row.recheck', { name })" :disabled="rechecking || auth.loading || cliBusy" @click="recheck">
          <RefreshCw :class="{ 'is-turning': rechecking || auth.loading }" />
        </UiIconButton>
      </SettingsRow>

      <div v-if="cliJob" class="cli-job">
        <SettingsCliJob
          :phase="cliJob.phase"
          :title="cliJobTitle"
          :note="cliJob.note"
          :label="t('agents.cli.updateNamed', { name })"
          :term-label="t('agents.cli.installer', { name })"
          :start="startCli"
          :attempt="cliJob.attempt"
          :rows="10"
          @exit="onCliExit"
          @failed="onCliFailed"
          @retry="startUpdate"
          @close="closeCliJob"
        >
          <template #hint>{{ t('agents.cli.answerInstaller') }}</template>
        </SettingsCliJob>
      </div>
    </SettingsGroup>

    <SettingsGroup v-if="installed !== false" :title="t('agents.page.account')">
      <!-- sign-out confirmation replaces the sign-in row -->
      <SettingsRow
        v-if="confirming"
        ref="stateRow"
        :label="t('agents.row.confirmSignOut', { name })"
        role="group"
        :aria-label="t('agents.cli.signOutOf', { name })"
        @keydown.esc.stop.prevent="cancelSignOut"
      >
        <UiButton variant="ghost" size="sm" data-cancel :disabled="signingOut" @click="cancelSignOut">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="danger" size="sm" :loading="signingOut" @click="signOut">{{ t('common.actions.signOut') }}</UiButton>
      </SettingsRow>

      <SettingsRow v-else-if="view === 'error'" ref="stateRow" :label="t('agents.cli.checkFailed')">
        <template #hint><span class="bad selectable" role="alert">{{ auth.error }}</span></template>
        <UiButton size="sm" :loading="rechecking" @click="recheck">{{ t('common.actions.retry') }}</UiButton>
      </SettingsRow>

      <SettingsRow v-else-if="view === 'in'" ref="stateRow" :label="optionalSignIn ? t('start.setup.ready') : t('agents.cli.signedIn')">
        <template v-if="account || actionError" #hint>
          <span v-if="account" class="selectable">{{ account }}</span>
          <span v-if="actionError" class="bad line selectable" role="alert">{{ actionError }}</span>
        </template>
        <template v-if="login === 'off'">
          <template v-if="optionalSignIn">
            <UiButton v-if="!goConnected(status)" variant="ghost" size="sm" :title="OPENCODE_GO.subscribeUrl" @click="openExternal(OPENCODE_GO.subscribeUrl)">
              {{ t('agents.cli.goSubscribe') }}<ExternalLink aria-hidden="true" />
            </UiButton>
            <UiButton :variant="goConnected(status) ? 'ghost' : 'secondary'" size="sm" @click="startLogin('any')">{{ t('agents.cli.connectAnother') }}</UiButton>
            <UiButton v-if="!goConnected(status)" variant="primary" size="sm" @click="startLogin('go')">{{ t('agents.cli.goSignIn') }}</UiButton>
            <span v-else class="go-on">{{ t('agents.cli.goConnected') }}</span>
          </template>
          <template v-else>
            <UiButton v-if="cli" variant="ghost" size="sm" @click="startLogin()">{{ t('agents.row.switchAccount') }}</UiButton>
            <UiButton size="sm" data-signout @click="askSignOut">{{ t('common.actions.signOut') }}</UiButton>
          </template>
        </template>
      </SettingsRow>

      <SettingsRow v-else-if="view === 'out'" ref="stateRow" :label="t('agents.cli.notSignedIn')">
        <template #hint>
          <span v-if="signedOutDetail" class="selectable">{{ signedOutDetail }}</span>
          <template v-else-if="!cli">{{ t('agents.row.ownCommand') }}</template>
          <span v-if="actionError" class="bad line selectable" role="alert">{{ actionError }}</span>
        </template>
        <UiButton v-if="cli && login === 'off'" variant="primary" size="sm" @click="startLogin()">{{ t('common.actions.signIn') }}</UiButton>
      </SettingsRow>

      <SettingsRow v-else ref="stateRow" :label="t('agents.cli.checkingSignIn')" />

      <!-- the CLI's own sign-in, running right here -->
      <section
        v-if="login !== 'off' && cli"
        ref="loginEl"
        class="login"
        :class="`login--${login}`"
        :aria-label="t('agents.cli.signInTo', { name })"
      >
        <header class="login__head">
          <span class="login__status" role="status">
            <span v-if="login !== 'failed'" class="ring" :class="{ 'ring--work': login === 'running' }" aria-hidden="true" />
            <span class="login__title" :class="{ bad: login === 'failed' }">{{
              login === 'running' ? t('agents.cli.signingInTo', { name }) : login === 'verifying' ? t('agents.cli.checkingSignIn') : t('agents.cli.signInUnfinished')
            }}</span>
          </span>
          <span class="login__actions">
            <template v-if="login === 'running' && loginLink">
              <UiButton variant="ghost" size="sm" :title="loginLink" @click="openExternal(loginLink)">
                <ExternalLink />{{ t('agents.cli.openSignInPage') }}
              </UiButton>
              <UiButton variant="ghost" size="sm" @click="copyLink(loginLink)">
                <Check v-if="copied" /><Copy v-else />{{ copied ? t('common.actions.copied') : t('agents.cli.copyLink') }}
              </UiButton>
            </template>
            <UiButton v-if="login === 'failed'" size="sm" @click="startLogin('keep')">{{ t('common.actions.retry') }}</UiButton>
            <UiButton variant="ghost" size="sm" @click="closeLogin">{{ login === 'failed' ? t('common.actions.close') : t('common.actions.cancel') }}</UiButton>
          </span>
        </header>

        <p v-if="login === 'failed'" class="login__note bad selectable" role="alert">
          {{ loginNote }} {{ t('agents.cli.outputKept') }}
        </p>

        <div class="login__term">
          <LoginTerminal
            :key="attempt"
            :command="loginArgv ?? cli.login"
            :label="t('agents.cli.signInTerminal', { name })"
            @exit="onLoginExit"
            @failed="onLoginFailed"
            @link="loginLink = $event"
          />
        </div>

        <p v-if="login === 'running'" class="login__hint">
          <i18n-t keypath="agents.row.loginHint" scope="global">
            <template #keys><kbd>{{ pasteMod }}</kbd><kbd>V</kbd></template>
            <template #enter><kbd>Enter</kbd></template>
          </i18n-t>
        </p>
      </section>

      <!-- the plan, as the CLI reports it -->
      <template v-if="view === 'in' && status && !optionalSignIn">
        <SettingsRow
          :label="status.plan ? t('agents.subscription.plan', { plan: cap(status.plan) }) : t('agents.subscription.none')"
          :hint="status.plan ? t('agents.subscription.planNote', { name }) : status.method ? t('agents.subscription.noneMethod', { method: status.method }) : t('agents.subscription.noneNote')"
        >
          <UiButton v-if="status.plan && manage" variant="ghost" size="sm" :title="manage.url" @click="openExternal(manage.url)">
            {{ t('agents.subscription.manage', { site: manage.site }) }}<ExternalLink aria-hidden="true" />
          </UiButton>
        </SettingsRow>
        <SettingsRow v-if="status.organization" :label="t('agents.subscription.organization')">
          <span class="value selectable">{{ status.organization }}</span>
        </SettingsRow>
        <SettingsRow v-if="status.method" :label="t('agents.subscription.method')">
          <span class="value selectable">{{ status.method }}</span>
        </SettingsRow>
      </template>
    </SettingsGroup>

    <!-- the plan's limits and when each starts over; reading spends no quota -->
    <SettingsGroup v-if="usageShown" :aside="updated" :note="usageNote" :aria-busy="entry.loading || undefined">
      <template #title>
        {{ t('agents.page.usage') }}
        <span v-if="entry.simulated" class="sim" :title="t('shell.usage.simulatedTitle')">{{ t('shell.usage.simulated') }}</span>
      </template>
      <template #actions>
        <UiButton variant="ghost" size="sm" :loading="entry.loading" @click="usage.refresh(agent, true)">
          <RefreshCw v-if="!entry.loading" aria-hidden="true" />{{ t('common.actions.refresh') }}
        </UiButton>
      </template>

      <div v-if="entry.resets.length" class="umsg" role="status">
        <ul class="umsg__list">
          <li v-for="r in entry.resets" :key="`${r.windowId}-${r.at}`">
            <i18n-t keypath="shell.usage.resetEarly" scope="global">
              <template #window><strong>{{ limitLabel({ id: r.windowId, label: r.label }) }}</strong></template>
              <template #from>{{ r.from }}</template>
              <template #to>{{ r.to }}</template>
            </i18n-t>
            {{ ' ' }}<span class="umsg__when">{{ t('shell.usage.noticed', { when: whenText(r.at) }) }}</span>
          </li>
        </ul>
        <UiButton variant="ghost" size="sm" @click="usage.dismissResets(agent)">{{ t('shell.usage.dismiss') }}</UiButton>
      </div>

      <div v-if="entry.error && !entry.loading" class="umsg" role="alert">
        <span class="umsg__text bad selectable">{{ entry.error }}</span>
        <UiButton v-if="needsSignIn && (cli || usage.place !== 'local')" variant="ghost" size="sm" @click="usageSignIn">{{ t('common.actions.signIn') }}</UiButton>
      </div>

      <div v-else-if="!entry.usage" class="meters" aria-hidden="true">
        <div v-for="n in 2" :key="n" class="meter is-skeleton">
          <div class="meter__top"><span class="ghost" /></div>
          <div class="meter__bar" />
        </div>
      </div>

      <template v-else>
        <div v-if="entry.usage.windows.length" class="meters">
          <div v-for="w in entry.usage.windows" :key="w.id" class="meter" :class="`is-${level(w.percent)}`">
            <div class="meter__top">
              <span><b>{{ limitLabel(w) }}</b> · <span class="meter__pct tabular">{{ Math.round(w.percent) }}%</span></span>
              <span class="tabular" :title="resetTitle(w.resetsAt)">{{ resetText(w.resetsAt) }}</span>
            </div>
            <div
              class="meter__bar"
              role="meter"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuenow="Math.round(w.percent)"
              :aria-label="t('shell.usage.meter', { agent: name, window: limitLabel(w) })"
            >
              <i :style="{ '--rest': `${100 - Math.min(100, w.percent)}%` }" />
            </div>
          </div>
        </div>
        <div v-else-if="!entry.usage.note && !entry.usage.url" class="umsg"><span class="umsg__text">{{ t('agents.usage.none') }}</span></div>
        <div v-if="entry.usage.note || entry.usage.url" class="umsg">
          <span v-if="entry.usage.note" class="umsg__text">{{ entry.usage.note }}</span>
          <UiButton v-if="entry.usage.url" variant="ghost" size="sm" :title="entry.usage.url" @click="openExternal(entry.usage.url)">
            {{ t('agents.cli.openConsole') }}<ExternalLink aria-hidden="true" />
          </UiButton>
        </div>
      </template>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.go-on { font-size: var(--text-sm); color: var(--ripe-done-fg, var(--fg-muted)); }
.path { font-size: var(--text-xs); overflow-wrap: anywhere; }
.ver { margin-left: var(--space-2); font-family: var(--font-mono); font-size: 11px; color: var(--fg-faint); }
.good { display: block; margin-top: 2px; color: var(--ripe-done-fg); }
.cli-job { padding: 0 var(--space-4) var(--space-3); }
:global(.sgroup__card > .cli-job) { box-shadow: none; }
.bad { color: var(--ripe-error-fg); }
.line { display: block; }
.value { font-size: var(--text-sm); color: var(--fg-muted); overflow-wrap: anywhere; text-align: right; }
.is-turning { animation: agent-turn 0.8s linear infinite; }
@keyframes agent-turn { to { transform: rotate(360deg); } }

/* ---- the embedded sign-in ---- */
.login { padding: var(--space-2) var(--space-4) var(--space-4); scroll-margin: var(--space-4); }
.login__head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); min-height: 32px; }
.login__status { flex: 1 1 200px; min-width: 0; display: flex; align-items: center; gap: var(--space-2); }
.login__title { font-size: var(--text-sm); font-weight: 560; }
.login__actions { display: inline-flex; align-items: center; gap: var(--space-1); margin-left: auto; }
.login__note { margin: var(--space-1) 0 0; font-size: var(--text-xs); text-wrap: pretty; }
.login__term {
  margin-top: var(--space-2);
  overflow: hidden;
  background: var(--term-bg);
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-sm);
}
.login__hint { margin: var(--space-2) 0 0; font-size: var(--text-xs); color: var(--fg-subtle); text-wrap: pretty; }
.login__hint kbd { margin: 0 1px; vertical-align: 1px; }

.ring {
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1.75px solid var(--fg-subtle);
  border-right-color: transparent;
  animation: agent-turn 0.7s linear infinite;
}
.ring--work { border-color: var(--ripe-running); border-right-color: transparent; }

/* ---- usage ---- */
.sim {
  margin-left: var(--space-1);
  padding: 0 var(--space-1);
  font-size: var(--text-2xs);
  font-weight: 400;
  color: var(--fg-faint);
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
}
.umsg {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-height: 44px;
  padding: var(--space-2) var(--space-3) var(--space-2) var(--space-4);
  font-size: var(--text-sm);
  color: var(--fg-muted);
}
.umsg__text { flex: 1; min-width: 0; text-wrap: pretty; }
.umsg__list { flex: 1; min-width: 0; margin: 0; padding: 0; list-style: none; display: grid; gap: 2px; }
.umsg__list strong { font-weight: 560; color: var(--fg); }
.umsg__when { font-size: var(--text-xs); color: var(--fg-subtle); }
.umsg :deep(.btn) { flex: none; }

.meters { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4) var(--space-6); padding: var(--space-4); }
.meter { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.meter__top { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 var(--space-3); font-size: var(--text-xs); color: var(--fg-subtle); }
.meter__top b { font-weight: 500; color: var(--fg); }
.meter__bar { position: relative; height: 4px; overflow: hidden; border-radius: var(--radius-pill); background: var(--line); }
.meter__bar i {
  position: absolute;
  inset: 0;
  background: var(--fg-muted);
  /* Revealed by clipping, not by width: no layout work while it moves. */
  clip-path: inset(0 var(--rest, 100%) 0 0 round var(--radius-pill));
  transition: clip-path var(--dur-med) var(--ease-out);
}
.meter.is-high .meter__bar i { background: var(--ripe-waiting); }
.meter.is-high .meter__pct { color: var(--ripe-waiting-fg); }
.meter.is-full .meter__bar i { background: var(--ripe-error); }
.meter.is-full .meter__pct { color: var(--ripe-error-fg); }
.ghost { display: block; width: 96px; height: 8px; margin: 3px 0; border-radius: var(--radius-pill); background: var(--bg-active); }
.is-skeleton .meter__bar, .ghost { animation: use-breathe 1.4s var(--ease-in-out) infinite alternate; }
@keyframes use-breathe { from { opacity: 1; } to { opacity: 0.45; } }

@media (max-width: 760px) {
  .meters { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  .ring, .is-turning, .is-skeleton .meter__bar, .ghost { animation: none; }
}
</style>
