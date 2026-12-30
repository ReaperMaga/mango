<script setup lang="ts">
import { Bug, CircleArrowUp, CircleHelp, CreditCard, Gauge, History, Info, KeyRound, Keyboard, LogIn, LogOut, Plus, RefreshCw, Rocket, Settings } from 'lucide-vue-next'
import { releaseAgents } from '~/agents'
import AgentIcon from '~/components/ui/AgentIcon.vue'
import { call, openExternal } from '~/composables/useBackend'
import { useWhatsNew } from '~/composables/useWhatsNew'
import { useModels } from '~/stores/models'
import { useThreads } from '~/stores/threads'
import { useUpdater } from '~/stores/updater'
import { useUsage } from '~/stores/usage'
import { useWorkspace } from '~/stores/workspace'
import type { AuthStatus } from '~/types/ipc'
import { AGENTS, cliOf, isProvider, type AgentId } from '~/types/chat'
import { useProviders } from '~/stores/providers'
import type { MenuItem } from '~/types/ui'
import { isEnvPath } from '~/utils/envPath'
import { AGENT_CLI } from '~/utils/agentCli'
import { newIssueUrl } from '~/utils/releases'
import { useNow } from '~/utils/time'
import { summarize, type UsageTone } from '~/utils/usageSummary'

/**
 * The sidebar's last row: the agent of the chat on screen, its plan and its tightest limit. Its menu holds every
 * agent's account and which one new chats start with; Help and Settings are at the row's end. Usage numbers come from
 * `stores/usage` (the title bar keeps them fresh); each CLI is asked for its sign-in here, on mount and when the menu opens.
 */
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const usage = useUsage()
const updater = useUpdater()
const build = useBuildInfo()
const { unseen } = useWhatsNew()
const now = useNow(60_000)

const providers = useProviders()
onMounted(() => void providers.load())

/** The agent of the chat on screen, or the one new chats start with. */
const current = computed<AgentId>(() => threads.activeThread?.agent ?? threads.defaultAgent)
/** A remote project runs its agents in the environment: whether they are installed or signed in here does not apply. */
const remote = computed(() => isEnvPath(ws.activeProjectPath))
/** The CLIs, the providers that are set up (on this computer), and the default even when it is neither any more. */
const ids = computed(() => providers.offered(ws.activeProjectPath, threads.defaultAgent))

/** A provider runs Claude Code: it is installed when Claude Code is. */
const installed = (id: AgentId) => ws.agents.find(a => a.id === cliOf(id))?.installed ?? null
const missing = (id: AgentId) => !remote.value && installed(id) === false

/* ---------- sign-in state, from each CLI ---------- */

const auth = reactive<Partial<Record<AgentId, AuthStatus>>>({})

function refreshAuth() {
  for (const id of new Set([...ids.value, current.value])) {
    if (installed(id) !== true) continue
    call('agent_auth_status', { agent: id })
      .then((s) => { auth[id] = s })
      .catch(() => { delete auth[id] })
  }
}
watch(() => [...ws.agents.filter(a => a.installed).map(a => a.id), ...providers.list.map(p => `${p.id}:${p.keySet}`)].join(), refreshAuth, { immediate: true })

const signedOut = (id: AgentId) => !remote.value && auth[id]?.loggedIn === false

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/**
 * "Max", "Plus": what the usage read says, else what the sign-in says. A remote project's usage is
 * read in its environment (`stores/usage`); this computer's sign-in says nothing about it.
 */
const localAuth = (id: AgentId) => (remote.value ? undefined : auth[id])
/** The custom endpoint has no plan Mango knows of: whoever runs it bills for it. */
const planOf = (id: AgentId) => (id === 'custom' ? null : usage.entries[id].usage?.plan ?? (localAuth(id)?.plan ? cap(localAuth(id)!.plan!) : null))

/* ---------- the account button ---------- */

const TONE: Record<UsageTone | 'waiting', string> = { calm: '', high: 'is-run', full: 'is-fail', waiting: 'is-wait' }
interface Line { tone: UsageTone | 'waiting'; text: string; plan: string | null; long: string }

const line = computed<Line | null>(() => {
  const id = current.value
  if (missing(id)) return { tone: 'waiting', text: t('shell.foot.notInstalled'), plan: null, long: t('shell.usage.notInstalled') }
  if (signedOut(id)) return { tone: 'waiting', text: t('shell.foot.signedOut'), plan: null, long: t('shell.usage.signedOut') }
  const plan = planOf(id)
  // A provider billed per token: its balance in place of a limit.
  const balance = usage.entries[id].usage?.balance
  if (balance) return { tone: balance.low ? 'full' : 'calm', text: balance.text, plan, long: balance.text }
  const s = summarize(usage.entries[id].usage?.windows ?? [], now.value)
  if (s) return { tone: s.tone, text: s.text, plan, long: s.long }
  return plan ? { tone: 'calm', text: '', plan, long: '' } : null
})

const accountTitle = computed(() => {
  const name = AGENTS[current.value].name
  const plan = line.value?.plan
  // A provider's "plan" is how it bills ("Pay as you go"), not a plan's name.
  const named = plan ? t(isProvider(current.value) ? 'shell.foot.nameBilling' : 'shell.foot.namePlan', { name, plan }) : `${name}.`
  return [named, line.value?.long, t('shell.foot.accounts')].filter(Boolean).join(' ')
})

/* ---------- the account menu ---------- */

function hintOf(id: AgentId): string | undefined {
  if (missing(id)) return t('shell.foot.notInstalled')
  if (signedOut(id)) return t('shell.foot.signedOut')
  return [planOf(id), localAuth(id)?.account].filter(Boolean).join(' · ') || undefined
}

function setDefault(id: AgentId) {
  threads.defaultAgent = id
  threads.persistLayout()
}

const accountItems = computed<MenuItem[]>(() => {
  const id = current.value
  const name = AGENTS[id].name
  const items: MenuItem[] = ids.value.map((a, i) => ({
    group: i === 0 ? t('shell.foot.newChatsWith') : undefined,
    label: AGENTS[a].name,
    icon: () => h(AgentIcon, { agent: a }),
    hint: hintOf(a),
    checked: threads.defaultAgent === a,
    onSelect: () => setDefault(a),
  }))
  items.push(
    { label: t('shell.usage.title'), icon: Gauge, divider: true, kbd: ws.keyLabel('usage'), onSelect: () => ws.openUsage() },
    { label: t('shell.foot.subscription'), icon: CreditCard, onSelect: () => ws.openSettings('agents', id) },
  )
  if (ids.value.some(missing)) items.push({ label: t('shell.foot.addAgent'), icon: Plus, onSelect: () => ws.openSetup() })
  // A provider has a key, not a sign-in.
  const provider = isProvider(id)
  if (signedOut(id)) items.push({ label: provider ? t('shell.foot.addKey', { name }) : t('shell.foot.signIn', { name }), icon: provider ? KeyRound : LogIn, onSelect: () => ws.openSettings('agents', id) })
  // opencode has no sign-out of its own (its logout names a provider): its page in Settings connects one.
  else if (!missing(id) && AGENT_CLI[id]?.logout !== null) items.push({ label: provider ? t('shell.foot.removeKey', { name }) : t('shell.foot.signOut', { name }), icon: LogOut, onSelect: askLogout })
  return items
})

/* ---------- the help menu ---------- */

const helpItems = computed<MenuItem[]>(() => {
  const items: MenuItem[] = [
    { label: t('shell.foot.whatsNew'), icon: History, aside: unseen.value ? t('shell.foot.newIn', { version: build.version }) : undefined, onSelect: () => ws.openSettings('changelog') },
    { label: t('shell.foot.getStarted'), icon: Rocket, onSelect: () => ws.openSetup() },
    { label: t('shell.palette.shortcuts'), icon: Keyboard, onSelect: () => ws.openSettings('shortcuts') },
    { label: t('shell.foot.report'), icon: Bug, onSelect: () => void openExternal(newIssueUrl(build.summary())) },
  ]
  if (updater.update && !updater.busy) {
    items.push({ label: t('shell.update.restart'), icon: CircleArrowUp, divider: true, aside: updater.update.version, asideMono: true, onSelect: () => void updater.install() })
  } else {
    // Like the palette's: Settings > Maintenance shows the answer (up to date, or the new version).
    items.push({
      label: t('shell.update.check'),
      icon: RefreshCw,
      divider: true,
      aside: updater.phase === 'checking' ? t('shell.foot.checking') : undefined,
      disabled: updater.busy,
      onSelect: () => { ws.openSettings('maintenance'); void updater.check(true) },
    })
  }
  items.push({ label: t('shell.foot.about'), icon: Info, aside: build.version, asideMono: true, onSelect: () => ws.openSettings('maintenance') })
  return items
})

/* ---------- sign out: ends the sign-in of the agent on screen, after asking ---------- */

const logoutOpen = ref(false)
const loggingOut = ref(false)
const logoutError = ref('')
/** Fixed when the dialog opens, so switching chats meanwhile cannot change who is signed out. */
const logoutAgent = ref<AgentId>('claude')

function askLogout() {
  logoutAgent.value = current.value
  logoutError.value = ''
  logoutOpen.value = true
}

async function logout() {
  if (loggingOut.value) return
  loggingOut.value = true
  logoutError.value = ''
  const id = logoutAgent.value
  try {
    // A provider's key: through its store, which ends the processes of every window that used it.
    if (isProvider(id)) await providers.clearKey(id)
    else {
      await releaseAgents(p => p.agent === id)
      await call('agent_logout', { agent: id })
      useModels().forget(id)
    }
    logoutOpen.value = false
    refreshAuth()
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err)
    logoutError.value = t('shell.foot.signOutFailed', { name: AGENTS[id].name, why: why.replace(/\.$/, '') })
  } finally {
    loggingOut.value = false
  }
}
</script>

<template>
  <footer class="sf">
    <div class="m-row sf__row" :class="{ 'is-two': line }">
      <UiAgentIcon :agent="current" />
      <UiMenu :items="accountItems" placement="top-start" :width="288" :label="t('shell.foot.menu')" class="sf__menu">
        <template #default="{ toggle, open }">
          <button type="button" class="m-row__m sf__acct" aria-haspopup="menu" :aria-expanded="open" :title="open ? undefined : accountTitle" :aria-label="accountTitle" @click="open || refreshAuth(); toggle()">
            <span class="m-row__t"><span class="m-cut">{{ AGENTS[current].name }}</span></span>
            <span v-if="line" class="m-row__s"><template v-if="line.plan">{{ line.plan }}<template v-if="line.text"> · </template></template><span v-if="line.text" :class="TONE[line.tone]">{{ line.text }}</span></span>
          </button>
        </template>
      </UiMenu>
      <span class="m-row__e sf__e">
        <UiButton v-if="signedOut(current)" size="sm" @click="ws.openSettings('agents', current)">{{ isProvider(current) ? t('agents.providers.addKey') : t('common.actions.signIn') }}</UiButton>
        <UiMenu :items="helpItems" placement="top-end" :width="264" :label="t('shell.foot.help')">
          <template #default="{ toggle, open }">
            <UiIconButton :label="unseen ? t('shell.foot.helpNew', { version: build.version }) : t('shell.foot.help')" aria-haspopup="menu" :aria-expanded="open" @click="toggle()">
              <CircleHelp />
              <span v-if="unseen" class="sf__dot" aria-hidden="true" />
            </UiIconButton>
          </template>
        </UiMenu>
        <UiIconButton :label="t('shell.foot.settings')" :shortcut="ws.keyLabel('settings')" @click="ws.openSettings()"><Settings /></UiIconButton>
      </span>
    </div>

    <UiDialog :open="logoutOpen" :title="isProvider(logoutAgent) ? t('shell.foot.removeKeyTitle', { name: AGENTS[logoutAgent].name }) : t('shell.foot.signOutTitle', { name: AGENTS[logoutAgent].name })" :width="420" :dismissible="!loggingOut" @close="logoutOpen = false">
      <p class="sf__msg">
        {{ isProvider(logoutAgent) ? t('agents.providers.confirmRemove', { name: AGENTS[logoutAgent].name }) : t('shell.foot.signOutBody', { name: AGENTS[logoutAgent].name }) }}
      </p>
      <p v-if="logoutError" class="sf__msg sf__msg--error selectable" role="alert">{{ logoutError }}</p>
      <template #footer>
        <UiButton variant="ghost" data-autofocus :disabled="loggingOut" @click="logoutOpen = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="danger" :loading="loggingOut" @click="logout">{{ isProvider(logoutAgent) ? t('agents.providers.removeKey') : t('common.actions.signOut') }}</UiButton>
      </template>
    </UiDialog>
  </footer>
</template>

<style scoped>
.sf { flex: none; margin-top: 12px; }
/* As tall without a second line (no plan or limit to show), so the list above stays put: the name is then centred. */
.sf__row { min-height: var(--h-two); padding-block: 6px; }
.sf__row:has(.sf__acct:is(:hover, [aria-expanded='true'])) { background: var(--bg-hover); }
.sf__menu { min-width: 0; }
/* The whole row up to its buttons opens the menu. */
.sf__acct { position: static; display: block; width: 100%; text-align: left; border-radius: var(--radius-sm); }
.sf__acct::before { content: ''; position: absolute; inset: 0 var(--sf-end, 72px) 0 0; border-radius: var(--radius-sm); }
.sf__acct:focus-visible { outline: 0; }
.sf__acct:focus-visible::before { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.sf__acct .m-row__t { color: var(--fg); }
.sf__row > .sf__e { align-self: center; height: 28px; margin-right: -6px; gap: 0; }
.sf__row:has(.sf__e > .btn) { --sf-end: 160px; }
.sf__e > .btn { margin-right: 4px; }
/* A version not looked at yet: a mark on Help until its changelog is opened. */
.sf__dot { position: absolute; top: 5px; right: 5px; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 2px var(--bg-ground); }
.sf__msg { margin: 0; font-size: var(--text-sm); line-height: var(--lh-sm); color: var(--fg-muted); text-wrap: pretty; }
.sf__msg--error { margin-top: 8px; color: var(--ripe-error-fg); }
</style>
