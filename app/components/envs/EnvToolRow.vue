<script setup lang="ts">
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-vue-next'
import { openExternal } from '~/composables/useBackend'
import { type EnvAt, installTools, placeOf, signIn } from '~/composables/envActions'
import type { ToolRow } from '~/composables/envView'
import { useSettingsMatch } from '~/composables/settingsSearch'
import { envDefaultVersion } from '~/stores/environments'
import { useEnvJobs } from '~/stores/envJobs'
import { OPENCODE_GO } from '~/utils/agentCli'
import { SURFACE } from '~/utils/surface'
import EnvGitlabServer from './EnvGitlabServer.vue'
import EnvIcon from './EnvIcon.vue'
import EnvLog from './EnvLog.vue'
import EnvLoreServerPick from './EnvLoreServerPick.vue'
import EnvSignIn from './EnvSignIn.vue'
import EnvVersionPicker from './EnvVersionPicker.vue'

/**
 * One tool of an environment on its page: its version and account, and at the end the one thing to do about it (sign in,
 * try again), else how it stands. `small`: a panel's row, with the version at its end (the tool window beside a chat). The row opens for the rest: the log while it installs, its sign-in, updating it.
 */
const props = withDefaults(defineProps<{ at: EnvAt; row: ToolRow; open: boolean; small?: boolean }>(), { small: false })
const emit = defineEmits<{ toggle: []; unity: []; desktop: [] }>()

const { t } = useI18n()
const jobs = useEnvJobs()
const { shown: found } = useSettingsMatch(() => [props.row.name, props.row.detail])
const place = computed(() => placeOf(props.at))
const setup = computed(() => jobs.job(place.value, 'setup'))
const login = computed(() => jobs.job(place.value, 'signin'))
/** Something else is being installed there: one at a time. */
const busy = computed(() => !!jobs.running(place.value, 'setup'))

const can = computed(() => !['waiting', 'left', 'signing'].includes(props.row.state))
const shown = computed(() => props.row.state === 'signing' || (props.open && can.value))
/** Pressing the row does what is next: signing in when that is what it wants, else opening it. */
function press() {
  if (props.row.state === 'sign' && !props.row.signInFailed) start()
  else if (can.value) emit('toggle')
}
function start() {
  if (props.row.login) void signIn(props.at, props.row.login)
}
function cancel() {
  if (login.value) void jobs.stop(login.value.id)
}

const isDesktop = computed(() => SURFACE.desktopViewer && (props.row.id === 'desktop' || props.row.id === 'gpu-desktop'))
const versioned = computed(() => !!props.row.component?.versioned)
const version = ref<string | null>(null)
const otherServer = ref(false)
const lorePick = ref(false)
watch(() => props.open, (o) => { if (!o) { otherServer.value = false; lorePick.value = false; version.value = null } })

const signInAgain = computed(() => (props.row.id === 'opencode' ? t('envs.kit.provider')
  : props.row.id === 'tailscale' ? t('envs.kit.connectAgain')
    : props.row.id === 'glab' ? t('envs.kit.otherServer') : props.row.signed ? t('envs.kit.otherAccount') : t('common.actions.signIn')))
function again() {
  if (props.row.id === 'glab') otherServer.value = true
  else if (props.row.id === 'lore') lorePick.value = true
  else start()
}
function pickLore(url: string) {
  lorePick.value = false
  void signIn(props.at, 'lore', url)
}
const update = () => installTools(props.at, [props.row.id], version.value ? { versions: { [props.row.id]: version.value } } : {})
</script>

<template>
  <div v-show="small || found" class="tool">
    <div v-if="small" class="m-row" :class="{ can, 'is-open': shown }" @click="press">
      <EnvIcon :id="row.id" />
      <span class="m-cut">{{ row.name }}</span>
      <span class="m-row__e tool__end" @click.stop>
        <UiStatus v-if="row.state === 'installing' || row.state === 'updating'" tone="busy">{{ t(`envs.kit.${row.state}`) }}</UiStatus>
        <span v-else-if="row.state === 'waiting'">{{ t('envs.kit.waiting') }}</span>
        <span v-else-if="row.state === 'left'">{{ row.detail }}</span>
        <template v-else-if="row.state === 'failed'"><span class="is-fail">{{ row.detail }}</span><UiButton size="sm" variant="ghost" @click="setup && jobs.retry(setup.id)">{{ t('common.actions.retry') }}</UiButton></template>
        <UiButton v-else-if="row.state === 'sign'" size="sm" variant="ghost" @click="start">{{ t('common.actions.signIn') }}</UiButton>
        <UiButton v-else-if="row.state === 'signing'" size="sm" variant="ghost" @click="cancel">{{ t('common.actions.cancel') }}</UiButton>
        <template v-else>
          <span v-if="row.signInFailed" class="is-fail">{{ t('envs.job.signIn.failed') }}</span>
          <button type="button" class="m-cut tool__ver" :aria-expanded="shown" :aria-label="t(shown ? 'envs.kit.less' : 'envs.kit.more', { name: row.name })" :title="row.detail || undefined" @click="press">{{ row.component?.version ?? t('envs.common.installed') }}</button>
        </template>
      </span>
    </div>
    <div v-else class="m-it" :class="{ 'is-go': can, 'is-open': shown }" @click="press">
      <EnvIcon :id="row.id" />
      <span class="m-cut">{{ row.name }}</span>
      <span class="m-it__d m-cut" :title="row.detail || undefined">
        <code v-if="row.mono" class="m-mono">{{ row.detail }}</code>
        <span v-else-if="row.state === 'failed'" class="is-fail">{{ row.detail }}</span>
        <template v-else>{{ row.detail }}</template>
        <span v-if="row.signInFailed && row.state !== 'signing'" class="is-fail">{{ row.detail ? ' · ' : '' }}{{ t('envs.job.signIn.failed') }}</span>
      </span>
      <span class="m-it__e" @click.stop>
        <UiStatus v-if="row.state === 'installing' || row.state === 'updating'" tone="busy">{{ t(`envs.kit.${row.state}`) }}</UiStatus>
        <span v-else-if="row.state === 'waiting'" class="tool__quiet">{{ t('envs.kit.waiting') }}</span>
        <UiButton v-else-if="row.state === 'failed'" size="sm" @click="setup && jobs.retry(setup.id)">{{ t('common.actions.retry') }}</UiButton>
        <UiButton v-else-if="row.state === 'sign'" size="sm" @click="start">{{ t('common.actions.signIn') }}</UiButton>
        <UiButton v-else-if="row.state === 'signing'" size="sm" variant="ghost" @click="cancel">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton v-else-if="isDesktop" size="sm" @click="emit('desktop')">{{ t('envs.instance.open') }}</UiButton>
        <UiStatus v-else-if="row.signed" tone="good">{{ row.id === 'tailscale' ? t('envs.state.connected') : t('agents.cli.signedIn') }}</UiStatus>
        <UiStatus v-else-if="row.component?.running === false" tone="warn">{{ t('envs.lore.stopped') }}</UiStatus>
        <UiIconButton v-if="can" :label="t(shown ? 'envs.kit.less' : 'envs.kit.more', { name: row.name })" :aria-expanded="shown" @click="emit('toggle')">
          <ChevronDown v-if="shown" /><ChevronRight v-else />
        </UiIconButton>
        <span v-else class="tool__no" />
      </span>
    </div>

    <div v-if="shown" :class="small ? 'tool__in' : 'm-it__b'">
      <p v-if="small && row.state === 'ok' && row.detail" class="tool__note">{{ row.detail }}</p>
      <EnvSignIn v-if="row.state === 'signing' && login" :at="at" :job="login" />
      <template v-else-if="(row.state === 'installing' || row.state === 'updating' || row.state === 'failed') && setup">
        <EnvLog :job="setup" :ask="!!setup.asks" />
        <p v-if="row.state === 'failed'" class="tool__note">{{ t('envs.kit.safe') }}</p>
      </template>
      <EnvGitlabServer v-else-if="otherServer" @pick="h => signIn(at, 'glab', h)" @cancel="otherServer = false" />
      <EnvLoreServerPick v-else-if="lorePick" :host-id="at.hostId" @pick="pickLore" @cancel="lorePick = false" />
      <template v-else>
        <EnvLog v-if="row.signInFailed && login" :job="login" :rows="8" />
        <div class="m-acts tool__acts">
          <EnvVersionPicker v-if="versioned" :component="row.id" :name="row.name" :selected="version" :installed="row.component?.version" allow-default @pick="v => version = v">
            <template #default="{ toggle, open: picking }">
              <button type="button" class="m-box tool__version" aria-haspopup="dialog" :aria-expanded="picking" :aria-label="t('envs.create.versionLabel', { name: row.name, version: version ?? envDefaultVersion(row.id) })" @click="toggle">
                <span class="m-box__v">{{ version ?? envDefaultVersion(row.id) }}</span><ChevronDown aria-hidden="true" />
              </button>
            </template>
          </EnvVersionPicker>
          <UiButton :disabled="busy" :title="busy ? t('envs.kit.busy') : undefined" @click="update">{{ versioned ? t('envs.kit.thisVersion') : t('envs.common.update') }}</UiButton>
          <UiButton v-if="row.id === 'unity'" :disabled="busy" @click="emit('unity')">{{ t('envs.unity.addEditor') }}</UiButton>
          <UiButton v-if="small && isDesktop" @click="emit('desktop')">{{ t('envs.instance.openDesktop') }}</UiButton>
          <UiButton v-if="row.login" @click="again">{{ signInAgain }}</UiButton>
          <template v-if="row.id === 'opencode'">
            <UiButton @click="signIn(at, 'opencode-go')">OpenCode Go</UiButton>
            <UiButton variant="ghost" :title="OPENCODE_GO.subscribeUrl" @click="openExternal(OPENCODE_GO.subscribeUrl)"><ExternalLink />{{ t('agents.cli.goSubscribe') }}</UiButton>
          </template>
        </div>
        <slot />
      </template>
    </div>
  </div>
</template>

<style scoped>
.tool__quiet { font-size: var(--text-xs); color: var(--fg-subtle); }
.tool__no { width: 16px; }
.tool__note { margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.tool__acts { flex-wrap: wrap; }
.tool__version { width: 176px; }
.is-fail { color: var(--ripe-error-fg); }
/* In a panel its fields stack: the text column is narrow. */
.tool__in { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 4px 8px 12px 32px; }
.tool__in :deep(:is(.sign__f, .gls__row, .lls__row)) { flex-wrap: wrap; }
.tool__in :deep(:is(.sign__in, .sign__code, .gls__row .m-box, .lls__row .m-box)) { flex: 1 0 100%; width: 100%; }
.tool__end > .btn { margin-right: -8px; }
.tool__ver { max-width: 168px; color: inherit; }
</style>
