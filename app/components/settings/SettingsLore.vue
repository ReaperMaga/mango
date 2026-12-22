<script setup lang="ts">
import { RefreshCw } from 'lucide-vue-next'
import { call, openExternal } from '~/composables/useBackend'
import { useLore } from '~/stores/lore'
import { useEnvironments } from '~/stores/environments'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsCliJob from './SettingsCliJob.vue'
import SettingsLoreForm from './SettingsLoreForm.vue'
import SettingsLoreServer from './SettingsLoreServer.vue'

/**
 * Settings > Version control > Lore, as a group: the Lore CLI on this computer (installed with Epic's own
 * installer, in a terminal under its row), the Lore servers Mango offers for new projects (each checked from
 * this computer and signed in to through the CLI), and a line to add one. Lore is a version control of its own,
 * with its own CLI, servers and sign-in, not a forge for git repositories.
 *
 * Environments run `lore` inside themselves, with their own sign-in: this manages this computer's.
 */
/** `active`: this section is the one on screen (it stays mounted while Settings is open). */
const props = defineProps<{ active: boolean }>()

const { t } = useI18n()
const lore = useLore()
const envs = useEnvironments()

/** A server of one's own: a machine in Environments, with the Lore server picked (Incus or a single machine). */
function setUpOwn() {
  envs.dialog = { kind: 'machine', preset: 'lore-server' }
  envs.openView()
}

const view = computed<'checking' | 'error' | 'missing' | 'ready'>(() => {
  if (!lore.cli) return lore.cliError && !lore.cliLoading ? 'error' : 'checking'
  return lore.cli.installed ? 'ready' : 'missing'
})

async function refresh() {
  await Promise.all([lore.loadCli(), lore.loadServers()])
}

/* Each time the section shows: the CLI, the list, and a fresh check of every server. */
async function show() {
  await refresh()
  for (const s of lore.servers ?? []) void lore.check(s.url)
}
onMounted(() => { if (props.active) void show() })
watch(() => props.active, (on) => { if (on) void show() })

/* ---------- installing the CLI ---------- */

interface Job { phase: 'running' | 'checking' | 'failed'; note: string; attempt: number }
const job = ref<Job | null>(null)
let attempts = 0
const startInstall = (cols: number, rows: number) => call('setup_install', { tool: 'lore', cols, rows })

function install() {
  job.value = { phase: 'running', note: '', attempt: ++attempts }
}

/* The New project dialog's Install button lands here and starts it. */
watch(() => [props.active, lore.installAsked] as const, ([on, asked]) => {
  if (!on || !asked) return
  lore.installAsked = false
  if (!job.value) install()
}, { immediate: true })

async function onExit(code: number | null) {
  const j = job.value
  if (!j || j.phase !== 'running') return
  j.phase = 'checking'
  const cli = await lore.loadCli()
  if (job.value !== j) return
  if (cli?.installed) {
    job.value = null
    for (const s of lore.servers ?? []) void lore.check(s.url)
    return
  }
  j.note = code === 0
    ? t('agents.cli.installedNotFound', { name: 'lore' })
    : code === null ? t('agents.cli.installerStopped') : code === 130 ? t('agents.cli.installerInterrupted') : t('agents.cli.installerExited', { code })
  j.phase = 'failed'
}

function onFailed(message: string) {
  if (!job.value) return
  job.value.note = t('agents.cli.cantStart', { message: message.replace(/\.$/, '') })
  job.value.phase = 'failed'
}

function closeJob() {
  const wasRunning = job.value?.phase === 'running'
  job.value = null
  if (wasRunning) void lore.loadCli()
}

function help() {
  void openExternal(lore.cli?.helpUrl ?? 'https://epicgames.github.io/lore/how-to/install-lore-cli/').catch(() => {})
}

const jobTitle = computed(() => {
  const p = job.value?.phase
  return p === 'checking' ? t('lore.cli.checkingInstall') : p === 'failed' ? t('lore.cli.stillMissing') : t('lore.cli.installing')
})

/* ---------- adding a server ---------- */

const form = ref<InstanceType<typeof SettingsLoreForm> | null>(null)
const adding = ref(false)
const saving = ref(false)
const saveError = ref<string | null>(null)

async function startAdd() {
  saveError.value = null
  adding.value = true
  await nextTick()
  form.value?.focus()
}

async function add(name: string, url: string) {
  saving.value = true
  saveError.value = null
  try {
    const saved = await lore.upsert({ name, url })
    adding.value = false
    if (saved) void lore.check(saved.url)
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : String(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <SettingsGroup title="Lore" :aside="t('settings.vcs.lore')">
    <template #actions>
      <UiButton size="sm" variant="ghost" :title="t('lore.machine.ownText')" @click="setUpOwn">{{ t('lore.machine.own') }}</UiButton>
      <UiButton v-if="!adding" size="sm" variant="ghost" @click="startAdd">{{ t('lore.servers.addMore') }}</UiButton>
    </template>

    <!-- the CLI -->
    <SettingsRow :label="t('lore.cli.name')" keywords="lore">
      <template #label>
        {{ t('lore.cli.name') }} <span v-if="lore.cli?.installed && lore.cli.version" class="m-second tabular">{{ lore.cli.version }}</span>
      </template>
      <template v-if="view === 'error' || view === 'missing' || !!lore.cli?.path" #hint>
        <span v-if="view === 'error'" class="selectable">{{ lore.cliError }}</span>
        <template v-else-if="view === 'missing'">
          <i18n-t keypath="lore.cli.notFound" scope="global"><template #command>lore</template></i18n-t>
          <template v-if="!job">
            {{ ' ' }}<i18n-t v-if="lore.cli?.install" keypath="lore.cli.canInstall" scope="global">
              <template #via>{{ lore.cli.install.via }}</template>
              <template #command><span class="m-mono selectable">{{ lore.cli.install.command }}</span></template>
            </i18n-t>
            <template v-else>{{ t('lore.cli.installYourself') }}</template>
          </template>
        </template>
        <span v-else class="m-mono path selectable">{{ lore.cli?.path }}</span>
      </template>

      <UiIconButton v-if="view !== 'checking'" :label="t('lore.cli.recheck')" :disabled="lore.cliLoading" @click="refresh">
        <RefreshCw :class="{ 'is-turning': lore.cliLoading }" />
      </UiIconButton>
      <UiStatus v-if="view === 'checking'" tone="busy">{{ t('lore.cli.checking') }}</UiStatus>
      <UiStatus v-else-if="view === 'error'" tone="bad">{{ t('lore.cli.checkFailed') }}</UiStatus>
      <template v-else-if="view === 'missing' && !job">
        <UiButton v-if="lore.cli?.install" @click="install">{{ t('common.actions.install') }}</UiButton>
        <UiButton v-else @click="help">{{ t('agents.cli.howToInstall') }}</UiButton>
      </template>
    </SettingsRow>

    <!-- the installer, under the CLI -->
    <div v-if="job" class="under">
      <SettingsCliJob
        :phase="job.phase"
        :title="jobTitle"
        :note="job.note"
        :label="t('lore.cli.install')"
        :term-label="t('lore.cli.installer')"
        :start="startInstall"
        :attempt="job.attempt"
        :rows="10"
        help
        @exit="onExit"
        @failed="onFailed"
        @retry="install"
        @close="closeJob"
        @help="help"
      >
        <template #hint>{{ t('agents.cli.answerInstaller') }}</template>
      </SettingsCliJob>
    </div>

    <!-- the servers -->
    <SettingsLoreServer v-for="s in lore.servers ?? []" :key="s.id" :server="s" :cli-installed="!!lore.cli?.installed" />
    <SettingsRow v-if="lore.serversError" :label="lore.serversError"><template #label><span class="bad selectable" role="alert">{{ lore.serversError }}</span></template></SettingsRow>

    <!-- adding one -->
    <SettingsLoreForm
      v-if="adding"
      ref="form"
      class="add"
      :server="null"
      :list="lore.servers ?? []"
      :saving="saving"
      :error="saveError"
      @edit="saveError = null"
      @save="add"
      @cancel="adding = false"
    />

    <template #note>
      {{ t('lore.servers.note') }}
      <i18n-t keypath="lore.servers.envNote" scope="global">
        <template #command><span class="m-mono">lore login</span></template>
      </i18n-t>
    </template>
  </SettingsGroup>
</template>

<style scoped>
.path { font-size: var(--text-xs); }
.bad { color: var(--ripe-error-fg); }
/* The installer, under the row it belongs to. */
.under { padding: 0 24px 16px; }
.add { position: relative; padding: 16px 24px; }
.add::before { content: ''; position: absolute; inset: 0 24px auto; border-top: 1px solid var(--line-soft); }
.is-turning { animation: turn 0.8s linear infinite; }
@keyframes turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .is-turning { animation: none; } }
</style>
