<script setup lang="ts">
import { Ellipsis, Pencil, Plus, RefreshCw, ScrollText, Trash2, X } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import { askRemove, openServerShell, setupServer } from '~/composables/envActions'
import { isGuest } from '~/composables/envAccess'
import { systemName } from '~/composables/envView'
import { hostState, sshUser, useEnvironments } from '~/stores/environments'
import { useEnvJobs } from '~/stores/envJobs'
import { SERVER_STEPS, type ServerStep } from '~/utils/envProgress'
import { SURFACE } from '~/utils/surface'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsSection from '~/components/settings/SettingsSection.vue'
import EnvFact from './EnvFact.vue'
import EnvIcon from './EnvIcon.vue'
import EnvLog from './EnvLog.vue'
import EnvRow from './EnvRow.vue'

/**
 * One of the user's Incus servers: what it still needs, its environments, and how it is reached. Setting Incus up runs as
 * a job (stores/envJobs.ts), its parts as rows; sudo may ask for a password, and then its terminal is here.
 */
const props = defineProps<{ hostId: string }>()

const { t } = useI18n()
const envs = useEnvironments()
const jobs = useEnvJobs()
const host = computed(() => envs.host(props.hostId))
/** Someone else's on this server: they alone change its entry. */
const guest = computed(() => isGuest(host.value))
const probe = computed(() => envs.probes[props.hostId] ?? null)
const probing = computed(() => !!envs.probing[props.hostId])
const instances = computed(() => envs.instances[props.hostId] ?? null)
const listError = computed(() => envs.errors[props.hostId] ?? null)
const ready = computed(() => probe.value?.ok === true)
const refresh = () => envs.refreshHost(props.hostId)

const job = computed(() => jobs.job(props.hostId, 'setup'))
/** What it says until it is dismissed or done and read again. */
const live = computed(() => (job.value && (job.value.phase !== 'done' || job.value.settling) ? job.value : null))
const shell = computed(() => jobs.job(props.hostId, 'shell'))
const log = ref(false)
watch(() => job.value?.id, () => { log.value = false })

/** Incus needs work before environments can exist. */
const needs = computed(() => {
  const p = probe.value
  return p?.reachable && ['missing', 'uninitialised', 'no-access'].includes(p.incus ?? '') ? p.incus : null
})
const stateWord = computed(() => hostState(probe.value, probing.value))

const strip = computed<{ dot: 'waiting' | 'running' | 'error'; text: string; quiet?: string; raw?: string | null } | null>(() => {
  const j = live.value
  if (j) {
    if (j.asks === 'password') return { dot: 'waiting', text: t('envs.next.password') }
    if (j.asks) return { dot: 'waiting', text: t('envs.next.answer', { name: 'Incus' }) }
    if (j.phase === 'failed') return { dot: 'error', text: t('envs.next.failed', { name: 'Incus' }) }
    return { dot: 'running', text: t(j.kind === 'update' ? 'envs.next.updating' : 'envs.next.installing', { name: 'Incus' }), quiet: t('envs.next.leave') }
  }
  const p = probe.value
  if (!p) return null
  if (!p.reachable) return { dot: 'waiting', text: t('envs.server.unreachable'), quiet: t('envs.server.checkSsh', { command: sshCommand.value }), raw: p.error ?? t('envs.common.noAnswer') }
  if (!needs.value) return p.ok ? null : { dot: 'waiting', text: p.setupNote ?? t('envs.state.incusNotReady') }
  const text = needs.value === 'missing' ? t('envs.next.incusMissing') : needs.value === 'uninitialised' ? t('envs.next.incusInit') : t('envs.next.incusAccess')
  if (p.canSetup) return { dot: 'waiting', text }
  return {
    dot: 'waiting',
    text: p.setupNote ?? t('envs.server.cantSetUp'),
    quiet: user.value ? t('envs.server.yourselfUser', { command: 'incus admin init', user: user.value, group: 'incus-admin' }) : t('envs.server.yourself', { command: 'incus admin init', group: 'incus-admin' }),
  }
})
const canSetUp = computed(() => !live.value && !!needs.value && !!probe.value?.canSetup)

const word = computed(() => {
  const s = stateWord.value
  if (s.tone === 'checking') return { tone: 'busy' as const, label: t('envs.server.connecting') }
  if (s.tone === 'unknown') return { tone: 'idle' as const, label: t('envs.server.notChecked') }
  return { tone: 'good' as const, label: t('envs.state.connected') }
})

/** The SSH login that gets access, when the destination names one (an ssh_config alias doesn't). */
const user = computed(() => (host.value ? sshUser(host.value.ssh) : null))
const sshLine = computed(() => {
  const h = host.value
  return h ? (h.port ? `${h.ssh}:${h.port}` : h.ssh) : ''
})
/** What to try in a terminal, with the same port and key Mango uses. */
const sshCommand = computed(() => {
  const h = host.value
  if (!h) return 'ssh'
  const key = h.identityFile ? ` -i ${/\s/.test(h.identityFile) ? `"${h.identityFile}"` : h.identityFile}` : ''
  return `ssh${h.port ? ` -p ${h.port}` : ''}${key} ${h.ssh}`
})
const tailscale = computed(() => {
  const ts = host.value?.tailscale
  if (!ts) return t('envs.server.notUsed')
  const tags = ts.tags.join(' ')
  const how = ts.authKeyFile ? t('envs.server.joinsWithKey') : t('envs.server.joinsWithLink')
  return tags ? `${how}, ${tags}` : how
})

/* ---------- the parts of a first setup ---------- */

const ROWS: Record<ServerStep, string> = { incus: 'Incus', network: 'envs.server.storage', access: 'envs.server.access' }
const steps = computed(() => SERVER_STEPS.map((id) => {
  const j = live.value?.kind === 'server' ? live.value : null
  const step = jobs.step(j, id)
  // What the server says is there already needs no doing.
  const done = step === 'done' || (!j && ((id === 'incus' && needs.value !== 'missing') || (id === 'network' && needs.value === 'no-access')))
  return { id, step: done ? 'done' : step, name: id === 'incus' ? 'Incus' : t(ROWS[id]), what: step === 'now' && j?.line ? j.line : t(`envs.server.${id}What`), mono: step === 'now' && !!j?.line }
}))

/* ---------- actions ---------- */

const edit = () => { envs.dialog = { kind: 'host', id: props.hostId } }
async function openTerminal() {
  if (!jobs.running(props.hostId, 'shell')) await openServerShell(props.hostId)
  await nextTick()
  document.getElementById('env-server-shell')?.scrollIntoView({ block: 'nearest' })
}
const menu = computed<MenuItem[]>(() => [
  { label: t('envs.common.checkAgain'), icon: RefreshCw, disabled: probing.value, onSelect: refresh },
  ...(guest.value ? [] : [{ label: t('envs.menu.editConnection'), icon: Pencil, onSelect: edit }]),
  ...(job.value ? [{ label: t('envs.menu.log'), icon: ScrollText, onSelect: () => { log.value = !log.value } }] : []),
  ...(guest.value ? [] : [{ label: t('envs.menu.remove'), icon: Trash2, danger: true, divider: true, onSelect: () => askRemove(props.hostId) }]),
])

/* Led here after adding a server that needs Incus: the button is the next thing to press. */
const stripEl = ref<HTMLElement | null>(null)
function takeIntent() {
  if (envs.intents[props.hostId] !== 'setup-incus' || !probe.value || probing.value) return
  delete envs.intents[props.hostId]
  if (canSetUp.value) void nextTick(() => stripEl.value?.querySelector<HTMLElement>('button')?.focus())
}
watch([probe, probing], takeIntent)
onMounted(takeIntent)
onActivated(takeIntent)
</script>

<template>
  <SettingsSection v-if="host" :title="host.name" :crumbs="[{ label: t('envs.common.title'), onClick: () => envs.home() }]">
    <template #title><span data-page-title tabindex="-1">{{ host.name }}</span></template>
    <template #description>
      <span class="sp__desc">
        <template v-if="!strip"><UiStatus :tone="word.tone">{{ word.label }}</UiStatus> · </template>
        <span class="selectable">{{ [sshLine, probe?.os && systemName(probe.os)].filter(Boolean).join(' · ') }}</span>
      </span>
    </template>
    <template #actions>
      <UiButton @click="openTerminal">{{ t('envs.server.shell') }}</UiButton>
      <UiMenu :items="menu" placement="bottom-end" :width="240" :label="t('envs.instance.moreActions')">
        <template #default="{ toggle, open }">
          <UiIconButton class="sp__more" :label="t('envs.instance.moreActions')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><Ellipsis /></UiIconButton>
        </template>
      </UiMenu>
    </template>

    <!-- what is next -->
    <div v-if="strip" ref="stripEl" class="sp__next">
      <div class="m-strip">
        <UiRipenessDot :status="strip.dot" />
        <span class="m-grow" role="status">
          {{ strip.text }}
          <span v-if="strip.quiet" class="sp__quiet" :class="{ 'is-line': !live }">{{ strip.quiet }}</span>
          <span v-if="strip.raw" class="sp__raw selectable">{{ strip.raw }}</span>
        </span>
        <template v-if="live">
          <template v-if="live.phase === 'failed'">
            <UiButton variant="ghost" @click="jobs.dismiss(live.id)">{{ t('envs.instance.dismiss') }}</UiButton>
            <UiButton variant="primary" @click="jobs.retry(live.id)">{{ t('common.actions.retry') }}</UiButton>
          </template>
          <template v-else>
            <UiButton v-if="!live.asks" variant="ghost" :aria-expanded="log" @click="log = !log">{{ log ? t('envs.terminal.hideOutput') : t('envs.terminal.showOutput') }}</UiButton>
            <UiButton variant="ghost" @click="jobs.stop(live.id)">{{ t('envs.common.stop') }}</UiButton>
          </template>
        </template>
        <UiButton v-else-if="canSetUp" variant="primary" @click="setupServer(hostId)">{{ t('envs.next.setUp') }}</UiButton>
        <UiButton v-else :loading="probing" @click="refresh">{{ t('envs.common.checkAgain') }}</UiButton>
      </div>
      <EnvLog v-if="live && (live.asks || live.phase === 'failed' || log)" class="sp__log" :job="live" :ask="!!live.asks" />
    </div>
    <EnvLog v-else-if="log && job" class="sp__next" :job="job" />

    <div v-if="envs.notes[hostId]" class="sp__note" role="status">
      <span class="m-grow selectable">{{ envs.notes[hostId] }}</span>
      <UiIconButton size="sm" :label="t('envs.instance.dismiss')" @click="delete envs.notes[hostId]"><X /></UiIconButton>
    </div>

    <SettingsGroup v-if="shell" id="env-server-shell" :title="t('envs.server.shell')">
      <template #actions><UiButton variant="ghost" size="sm" @click="jobs.dismiss(shell.id)">{{ t('common.actions.close') }}</UiButton></template>
      <EnvLog :job="shell" :rows="18" ask />
    </SettingsGroup>

    <SettingsGroup v-if="needs && (probe?.canSetup || live)" :title="t('envs.server.setupTitle')">
      <div v-for="s in steps" :key="s.id" class="m-it">
        <EnvIcon :id="s.id" />
        <span class="m-cut">{{ s.name }}</span>
        <span class="m-it__d m-cut" :class="{ 'm-mono': s.mono }">{{ s.what }}</span>
        <span class="m-it__e">
          <UiStatus v-if="s.step === 'done'" tone="good">{{ t('common.actions.done') }}</UiStatus>
          <UiStatus v-else-if="s.step === 'now'" tone="busy">{{ t('envs.next.settingUpWord') }}</UiStatus>
          <UiStatus v-else-if="s.step === 'failed'" tone="bad">{{ t('envs.server.stepFailed') }}</UiStatus>
          <span v-else-if="s.step === 'waiting'" class="sp__wait">{{ t('envs.kit.waiting') }}</span>
        </span>
      </div>
    </SettingsGroup>

    <SettingsGroup v-if="ready || (probing && !probe)" :title="t('envs.common.title')" :aria-busy="!instances || undefined">
      <EnvRow v-for="i in instances ?? []" :key="i.name" :at="{ hostId, instance: i.name }" />
      <template v-if="!instances && !listError">
        <div v-for="n in 2" :key="n" class="m-it" aria-hidden="true"><i class="sp__bone" /><i class="sp__bone" /></div>
      </template>
      <button v-if="ready" type="button" class="m-it is-go" aria-haspopup="dialog" @click="envs.dialog = { kind: 'create', hostId }">
        <Plus aria-hidden="true" /><span class="sp__new">{{ t('envs.home.new') }}</span>
      </button>
      <template v-if="listError" #note>
        <span class="is-fail" role="alert">{{ t('envs.server.listFailed') }} <span class="selectable">{{ listError }}</span></span>
      </template>
    </SettingsGroup>

    <component :is="SURFACE.access" v-if="SURFACE.access" :host="host" />

    <SettingsGroup :title="t('envs.server.title')">
      <EnvFact v-if="probe?.incusVersion" label="Incus" :value="[probe.incusVersion, host.incusRemote && t('envs.server.remote', { name: host.incusRemote })].filter(Boolean).join(', ')">
        <template v-if="ready && probe.canSetup" #end>
          <UiButton variant="ghost" size="sm" :disabled="!!live" :title="t('envs.server.updateTitle')" @click="setupServer(hostId)">{{ t('envs.common.update') }}</UiButton>
        </template>
      </EnvFact>
      <EnvFact :label="t('envs.server.signIn')" :value="host.identityFile ? t('envs.server.withKey', { ssh: sshLine, path: host.identityFile }) : t('envs.server.withKeys', { ssh: sshLine })">
        <template v-if="!guest" #end><UiButton variant="ghost" size="sm" @click="edit">{{ t('envs.server.edit') }}</UiButton></template>
      </EnvFact>
      <EnvFact :label="t('envs.common.publicAddress')" :value="host.publicAddress || t('envs.server.publicSsh')">
        <template v-if="!guest" #end><UiButton variant="ghost" size="sm" :title="t('envs.server.publicHint')" @click="edit">{{ t('envs.lore.change') }}</UiButton></template>
      </EnvFact>
      <EnvFact label="Tailscale" :value="tailscale">
        <template v-if="!guest" #end><UiButton variant="ghost" size="sm" :title="host.tailscale?.authKeyFile ?? undefined" @click="edit">{{ t('envs.lore.change') }}</UiButton></template>
      </EnvFact>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.sp__desc :deep(.state) { font-size: inherit; line-height: inherit; }
.sp__more { margin: 0 -6px 0 -2px; }
.sp__next { margin-bottom: 24px; }
.sp__log { margin-top: 8px; }
.sp__quiet { margin-left: 8px; color: var(--fg-subtle); }
.sp__quiet.is-line, .sp__raw { display: block; margin: 2px 0 0; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); text-wrap: pretty; }
.sp__raw { font-family: var(--font-mono); overflow-wrap: anywhere; }
.sp__note { display: flex; align-items: center; gap: 8px; margin-bottom: 24px; padding: 0 24px; color: var(--fg-muted); }
.sp__new { white-space: nowrap; }
.sp__wait { color: var(--fg-subtle); font-size: var(--text-xs); }
.sp__bone { width: 96px; height: 8px; border-radius: var(--radius-xs); background: var(--bg-hover); }
.sp__bone:first-child { width: 16px; }
</style>
