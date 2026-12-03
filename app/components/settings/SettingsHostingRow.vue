<script setup lang="ts">
import type { Component } from 'vue'
import { ExternalLink, Plus, RefreshCw } from 'lucide-vue-next'
import type { HostingAccount, HostingCli, HostingToolId } from '~/types/ipc'
import { call, openExternal } from '~/composables/useBackend'
import { normalizeHost } from '~/utils/gitHosts'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsItem from './SettingsItem.vue'
import SettingsStatus from './SettingsStatus.vue'
import SettingsCliJob from './SettingsCliJob.vue'

/**
 * One forge in Settings > Version control (`gh` for GitHub, `glab` for GitLab), as a group: its CLI (installed
 * or not), then each host it is signed in to, then a field for signing in to another server. Installing and
 * signing in run the tool's own installer and sign-in in a terminal under the row they belong to, as
 * Settings > Agents does. The default slot adds rows at the end of the card (GitLab's servers), `note` a note.
 */
const props = defineProps<{
  tool: HostingToolId
  name: string
  icon: Component
  title: string
  aside: string
  /** github.com / gitlab.com: what "Sign in" signs in to. */
  defaultHost: string
  /** What another server is, for the field's hint. */
  otherHint: string
  otherPlaceholder: string
  /** null until the first answer */
  cli: HostingCli | null
  loading: boolean
  /** why the last check failed, when it did */
  error: string | null
  /** Ask both CLIs again. */
  refresh: () => Promise<HostingCli[] | null>
}>()

const { t } = useI18n()

type View = 'checking' | 'error' | 'missing' | 'ready'
const view = computed<View>(() => {
  if (!props.cli) return props.error && !props.loading ? 'error' : 'checking'
  if (!props.cli.installed) return 'missing'
  if (props.cli.error) return 'error'
  return 'ready'
})
const checkError = computed(() => props.cli?.error ?? props.error)

const root = ref<{ $el: HTMLElement } | null>(null)
const land = async () => {
  await nextTick()
  root.value?.$el.querySelector<HTMLElement>('[data-land]')?.focus()
}

/** A sign-out that failed, under the account it was for. */
const actionError = ref<{ key: string; text: string } | null>(null)

const rechecking = ref(false)
async function recheck() {
  if (rechecking.value) return
  rechecking.value = true
  actionError.value = null
  try {
    await props.refresh()
  } finally {
    rechecking.value = false
  }
}

/* ---------- jobs: installing, signing in ---------- */

interface Job {
  kind: 'install' | 'login'
  host: string
  phase: 'running' | 'checking' | 'failed'
  note: string
  attempt: number
}
const job = ref<Job | null>(null)
let attempts = 0
const pasteMod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
const busy = computed(() => !!job.value && job.value.phase !== 'failed')

function begin(kind: Job['kind'], host = '') {
  actionError.value = null
  adding.value = false
  job.value = { kind, host, phase: 'running', note: '', attempt: ++attempts }
}

const startJob = computed(() => {
  const j = job.value
  return j?.kind === 'login'
    ? (cols: number, rows: number) => call('hosting_login', { tool: props.tool, host: j.host, cols, rows })
    : (cols: number, rows: number) => call('setup_install', { tool: props.tool, cols, rows })
})

const jobTitle = computed(() => {
  const j = job.value
  if (!j) return ''
  if (j.phase === 'checking') return j.kind === 'install' ? t('agents.hosting.checkingTool', { name: props.name }) : t('agents.cli.checkingSignIn')
  if (j.phase === 'failed') return j.kind === 'install' ? t('agents.hosting.toolMissing', { name: props.name }) : t('agents.cli.signInUnfinished')
  return j.kind === 'install' ? t('agents.hosting.installingTool', { name: props.name }) : t('agents.cli.signingInTo', { name: j.host })
})

async function onExit(code: number | null) {
  const j = job.value
  if (!j || j.phase !== 'running') return
  j.phase = 'checking'
  const now = await props.refresh()
  if (job.value !== j) return
  const cli = now?.find(c => c.id === props.tool)
  const done = j.kind === 'install'
    ? !!cli?.installed
    : !!cli?.accounts.some(a => a.host === j.host && a.ok)
  if (done) {
    await closeJob()
    return
  }
  const tool = props.tool
  const installing = j.kind === 'install'
  j.note = code === 0
    ? installing ? t('agents.cli.installedNotFound', { name: tool }) : t('agents.hosting.closed', { tool, host: j.host })
    : code === null
      ? installing ? t('agents.cli.installerStopped') : t('agents.hosting.stopped', { tool })
      : code === 130
        ? installing ? t('agents.cli.installerInterrupted') : t('agents.hosting.interrupted', { tool })
        : installing ? t('agents.cli.installerExited', { code }) : t('agents.hosting.exited', { tool, code })
  j.phase = 'failed'
}

function onFailed(message: string) {
  if (!job.value) return
  job.value.note = t('agents.cli.cantStart', { message: message.replace(/\.$/, '') })
  job.value.phase = 'failed'
}

async function closeJob() {
  const wasRunning = job.value?.phase === 'running'
  job.value = null
  await land()
  if (wasRunning) void props.refresh()
}

function retry() {
  const j = job.value
  if (j) begin(j.kind, j.host)
}

/* ---------- the hosts: accounts, the default host, the one being signed in to ---------- */

/**
 * The rows under the CLI. The first row of a host is keyed by the host alone, so a sign-in running under it
 * keeps its terminal while the row turns from "not signed in" into the account.
 */
interface HostRow { key: string; host: string; account: HostingAccount | null }
const keyOf = (a: HostingAccount) => `${a.host}\n${a.user ?? ''}`
const rows = computed<HostRow[]>(() => {
  const out: HostRow[] = []
  const seen = new Set<string>()
  const j = job.value?.kind === 'login' ? job.value : null
  if (view.value === 'ready') {
    // The default host first, then the rest as the CLI listed them.
    const list = [...(props.cli?.accounts ?? [])]
      .sort((a, b) => Number(b.host === props.defaultHost) - Number(a.host === props.defaultHost))
    for (const a of list) {
      out.push({ key: seen.has(a.host) ? keyOf(a) : a.host, host: a.host, account: a })
      seen.add(a.host)
    }
    if (!seen.has(props.defaultHost)) out.unshift({ key: props.defaultHost, host: props.defaultHost, account: null })
    seen.add(props.defaultHost)
  }
  if (j && !seen.has(j.host)) out.push({ key: j.host, host: j.host, account: null })
  return out
})

/* ---------- another server ---------- */

const adding = ref(false)
const draft = ref('')
const draftError = ref<string | null>(null)
const hintId = useId()
const input = ref<HTMLInputElement | null>(null)

async function askHost() {
  actionError.value = null
  draft.value = ''
  draftError.value = null
  adding.value = true
  await nextTick()
  input.value?.focus()
}

async function cancelHost() {
  adding.value = false
  await land()
}

function signInOther() {
  const host = normalizeHost(draft.value)
  if (!host) {
    draftError.value = draft.value.trim() ? t('agents.hosting.typeNameLike', { example: props.otherPlaceholder }) : t('agents.hosting.typeName')
    return
  }
  begin('login', host)
}

/* ---------- sign out ---------- */

const signingOut = ref<string | null>(null)

async function signOut(row: HostRow, a: HostingAccount) {
  if (signingOut.value) return
  signingOut.value = keyOf(a)
  actionError.value = null
  try {
    await call('hosting_logout', { tool: props.tool, host: a.host, user: a.user })
    await props.refresh()
    await land()
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err)
    actionError.value = {
      key: row.key,
      text: t('agents.cli.signOutFailed', { name: a.host, why: why.replace(/\.$/, ''), command: `${props.tool} auth logout --hostname ${a.host}` }),
    }
  } finally {
    signingOut.value = null
  }
}

function help() {
  if (props.cli?.helpUrl) void openExternal(props.cli.helpUrl).catch(() => {})
}
</script>

<template>
  <SettingsGroup ref="root" :title="title" :aside="aside">
    <template v-if="view === 'ready' && !adding" #actions>
      <UiButton size="sm" variant="ghost" :disabled="busy" @click="askHost"><Plus />{{ t('agents.hosting.signInOther') }}</UiButton>
    </template>

    <!-- the CLI -->
    <SettingsRow :label="name" :keywords="tool">
      <template #label>
        {{ name }}<span v-if="cli?.installed && cli.version" class="ver tabular">{{ cli.version }}</span>
      </template>
      <template v-if="view === 'error' || view === 'missing' || !!cli?.path" #hint>
        <span v-if="view === 'error'" class="selectable">{{ checkError }}</span>
        <template v-else-if="view === 'missing'">
          <i18n-t keypath="agents.cli.notFound" scope="global"><template #command><code>{{ tool }}</code></template></i18n-t>
          <template v-if="!job">
            {{ ' ' }}<i18n-t v-if="cli?.install" keypath="agents.hosting.canInstall" scope="global">
              <template #via>{{ cli.install.via }}</template>
              <template #command><code class="selectable">{{ cli.install.command }}</code></template>
            </i18n-t>
            <template v-else>{{ t('agents.hosting.installYourself') }}</template>
          </template>
        </template>
        <code v-else class="path selectable">{{ cli?.path }}</code>
      </template>

      <SettingsStatus v-if="view === 'checking'" tone="busy">{{ t('agents.cli.checkingSignIn') }}</SettingsStatus>
      <template v-else-if="view === 'error'">
        <SettingsStatus tone="bad">{{ t('agents.cli.checkFailed') }}</SettingsStatus>
        <UiButton size="sm" data-land :loading="rechecking" @click="recheck">{{ t('common.actions.retry') }}</UiButton>
      </template>
      <template v-else-if="view === 'missing'">
        <SettingsStatus>{{ t('agents.cli.notInstalled') }}</SettingsStatus>
        <template v-if="!job">
          <UiButton v-if="cli?.install" size="sm" data-land @click="begin('install')">{{ t('common.actions.install') }}</UiButton>
          <UiButton v-else size="sm" variant="ghost" data-land @click="help"><ExternalLink />{{ t('agents.cli.howToInstall') }}</UiButton>
        </template>
      </template>
      <UiIconButton
        v-if="view === 'ready' || view === 'missing'"
        size="sm"
        :label="t('agents.hosting.recheck', { name })"
        :disabled="rechecking || loading"
        @click="recheck"
      >
        <RefreshCw :class="{ 'is-turning': rechecking || loading }" />
      </UiIconButton>
    </SettingsRow>

    <!-- the installer, under the CLI -->
    <div v-if="job?.kind === 'install'" class="vcs-below">
      <SettingsCliJob
        :phase="job.phase"
        :title="jobTitle"
        :note="job.note"
        :label="t('agents.hosting.installTool', { name })"
        :term-label="t('agents.cli.installer', { name })"
        :start="startJob"
        :attempt="job.attempt"
        :rows="10"
        help
        @exit="onExit"
        @failed="onFailed"
        @retry="retry"
        @close="closeJob"
        @help="help"
      >
        <template #hint>{{ t('agents.cli.answerInstaller') }}</template>
      </SettingsCliJob>
    </div>

    <!-- each host: signed in, or not yet -->
    <SettingsItem
      v-for="r in rows"
      :key="r.key"
      :name="r.host"
      :meta="r.account
        ? [r.account.user, !r.account.active && t('agents.hosting.notInUse'), r.account.fromEnv && t('agents.hosting.fromEnv'), !r.account.ok && r.account.error]
        : r.host === defaultHost ? [tool === 'gh' ? t('agents.hosting.ghNeeds') : t('agents.hosting.glabNeeds')] : []"
    >
      <template #icon><component :is="icon" /></template>

      <template v-if="r.account">
        <SettingsStatus :tone="r.account.ok ? 'good' : 'warn'">{{ r.account.ok ? t('agents.cli.signedIn') : t('agents.hosting.signInFailed') }}</SettingsStatus>
        <template v-if="!r.account.fromEnv">
          <UiButton v-if="!r.account.ok" size="sm" variant="ghost" :disabled="busy" @click="begin('login', r.host)">{{ t('agents.hosting.signInAgain') }}</UiButton>
          <UiButton
            size="sm"
            variant="ghost"
            data-land
            :loading="signingOut === keyOf(r.account)"
            :aria-label="r.account.user ? t('agents.hosting.signOutAs', { host: r.host, user: r.account.user }) : t('agents.cli.signOutOf', { name: r.host })"
            @click="signOut(r, r.account)"
          >{{ t('common.actions.signOut') }}</UiButton>
        </template>
      </template>
      <template v-else-if="!(job?.kind === 'login' && job.host === r.host)">
        <SettingsStatus>{{ t('agents.cli.notSignedIn') }}</SettingsStatus>
        <UiButton size="sm" data-land :disabled="busy" :aria-label="t('agents.cli.signInTo', { name: r.host })" @click="begin('login', r.host)">{{ t('common.actions.signIn') }}</UiButton>
      </template>

      <template v-if="(job?.kind === 'login' && job.host === r.host && r.key === r.host) || actionError?.key === r.key" #below>
        <p v-if="actionError?.key === r.key" class="err selectable" role="alert">{{ actionError.text }}</p>
        <SettingsCliJob
          v-if="job?.kind === 'login' && job.host === r.host && r.key === r.host"
          :phase="job.phase"
          :title="jobTitle"
          :note="job.note"
          :label="t('agents.cli.signInTo', { name: job.host })"
          :term-label="t('agents.cli.signInTerminal', { name })"
          :start="startJob"
          :attempt="job.attempt"
          :rows="14"
          @exit="onExit"
          @failed="onFailed"
          @retry="retry"
          @close="closeJob"
        >
          <template #hint>
            <i18n-t keypath="agents.hosting.loginHint" scope="global">
              <template #keys><kbd>{{ pasteMod }}</kbd><kbd>V</kbd></template>
              <template #enter><kbd>Enter</kbd></template>
            </i18n-t>
          </template>
        </SettingsCliJob>
      </template>
    </SettingsItem>

    <!-- sign in to another server -->
    <form v-if="adding" class="add" @submit.prevent="signInOther" @keydown.esc.prevent="cancelHost">
      <div class="add__line">
        <input
          ref="input"
          v-model="draft"
          class="add__input"
          :class="{ 'has-error': !!draftError }"
          type="text"
          spellcheck="false"
          autocomplete="off"
          :placeholder="otherPlaceholder"
          :aria-label="t('agents.hosting.server')"
          :aria-describedby="hintId"
          :aria-invalid="!!draftError || undefined"
          @input="draftError = null"
        >
        <span class="add__actions">
          <UiButton size="sm" variant="ghost" @click="cancelHost">{{ t('common.actions.cancel') }}</UiButton>
          <UiButton size="sm" type="submit">{{ t('common.actions.signIn') }}</UiButton>
        </span>
      </div>
      <p v-if="draftError" :id="hintId" class="add__hint add__hint--error" role="alert">{{ draftError }}</p>
      <p v-else :id="hintId" class="add__hint">{{ otherHint }}</p>
    </form>

    <slot />

    <template v-if="$slots.note" #note><slot name="note" /></template>
  </SettingsGroup>
</template>

<style scoped>
.ver { margin-left: var(--space-2); font-family: var(--font-mono); font-size: 11px; color: var(--fg-faint); }
.path { font-size: 11px; color: var(--fg-subtle); overflow-wrap: anywhere; }
:deep(.srow__hint code) { font-size: 11px; color: var(--fg-muted); overflow-wrap: anywhere; }
.is-turning { animation: vcs-turn 0.8s linear infinite; }
@keyframes vcs-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .is-turning { animation: none; } }

/* A panel under the row above it (the installer): part of that row, so no divider. */
.vcs-below { padding: 0 var(--space-4) var(--space-3); }
:global(.sgroup__card > .vcs-below.vcs-below) { box-shadow: none; }
.err { margin: 0 0 var(--space-2); font-size: var(--text-xs); color: var(--ripe-error-fg); text-wrap: pretty; }
.err:last-child { margin-bottom: 0; }

.add { display: grid; gap: 6px; padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4); }
.add__line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
.add__input {
  flex: 0 1 280px;
  min-width: 160px;
  height: 30px;
  padding: 0 10px;
  color: var(--fg);
  background: var(--bg-inset);
  border: 0;
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.add__input::placeholder { color: var(--fg-faint); }
.add__input:hover:not(:focus) { box-shadow: inset 0 0 0 1px var(--line); }
.add__input:focus-visible { outline: none; }
.add__input:focus { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
.add__input.has-error { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ripe-error) 60%, transparent); }
.add__actions { margin-left: auto; display: inline-flex; align-items: center; gap: var(--space-1); }
.add__hint { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); line-height: var(--leading-tight); text-wrap: pretty; }
.add__hint--error { color: var(--ripe-error-fg); }
</style>
