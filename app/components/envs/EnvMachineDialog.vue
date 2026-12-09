<script setup lang="ts">
import { Box, CircleAlert, FolderOpen, LogIn, Server, TriangleAlert } from 'lucide-vue-next'
import type { EnvComponentId, EnvHost, EnvMachineLook, EnvVersions } from '~/types/ipc'
import { isTauri, pickFiles } from '~/composables/useBackend'
import { effectiveComponents, envComponentName, instanceKey, useEnvironments } from '~/stores/environments'
import { useLore } from '~/stores/lore'
import { machineHost, machineInstanceName, validSshDest } from '~/utils/loreMachine'
import { firstUserOf } from '~/utils/loreSignIn'
import { type MachineLoreDraft, machineLoreDraft, machineLoreProblem, setupFromDraft } from '~/utils/machineLore'
import SettingsSegmented from '~/components/settings/SettingsSegmented.vue'
import EnvComponentPicker from './EnvComponentPicker.vue'
import EnvMachineLoreFields from './EnvMachineLoreFields.vue'
import EnvTerminal from './EnvTerminal.vue'

/**
 * Add machine: any Linux machine reached over SSH, used either as one environment of its own (set up
 * like a container: the agent user, the components picked, and a Lore server with where it listens and
 * who may sign in) or as an Incus server for many environments. Mango looks at it first when SSH keys
 * get in, and suggests the Incus server when it has Incus.
 *
 * One environment: the machine is saved (with a key Mango makes for it), then set up in a terminal here,
 * where ssh and sudo ask for their passwords themselves (`env_machine_setup`); the Lore server, when
 * picked, follows in a second terminal as the agent user (`env_machine_lore`) and joins Settings > Version control > Lore.
 * An Incus server is saved and its page takes over (the Incus setup, then a Lore server when that was asked).
 */
const { t } = useI18n()
const envs = useEnvironments()
const lore = useLore()

const open = computed(() => envs.dialog?.kind === 'machine')
const preset = ref<'lore-server' | null>(null)

type Auth = 'keys' | 'keyFile' | 'password'
type Use = 'single' | 'incus'
const ssh = ref('')
const sshPort = ref('')
const auth = ref<Auth>('keys')
const identityFile = ref('')
const name = ref('')
const use = ref<Use>('single')
/** The user picked how to use it: a look no longer decides. */
const useChosen = ref(false)
const picked = ref<Set<EnvComponentId>>(new Set())
const versions = ref<EnvVersions>({})
const loreDraft = ref<MachineLoreDraft>(machineLoreDraft(null))

type Phase = 'form' | 'adding' | 'setup' | 'lore' | 'saving' | 'done' | 'failed'
const phase = ref<Phase>('form')
const touched = ref(false)
const notice = ref<string | null>(null)
/** The machine once saved, and what its run installs. */
const machine = ref<EnvHost | null>(null)
const running = ref<{ components: EnvComponentId[]; versions: EnvVersions; lore: MachineLoreDraft | null } | null>(null)
/** Which terminal failed (its output stays on screen). */
const failedStep = ref<'setup' | 'lore' | null>(null)
/** The step to run again: the one that failed, or the one stopped (whose terminal is gone). */
const retryStep = ref<'setup' | 'lore' | null>(null)
let attempt = 0
const runKey = ref(0)


/* ---------- reaching it ---------- */

const authOptions = computed(() => [
  { value: 'keys' as const, label: t('lore.machine.authKeys') },
  { value: 'keyFile' as const, label: t('lore.machine.authKeyFile') },
  { value: 'password' as const, label: t('lore.machine.authPassword') },
])
const useOptions = computed(() => [
  { value: 'single' as const, label: t('envs.machine.useSingle'), icon: Box },
  { value: 'incus' as const, label: t('envs.machine.useIncus'), icon: Server, disabled: auth.value === 'password', title: auth.value === 'password' ? t('envs.machine.incusNeedsKeys') : undefined },
])
watch(auth, (a) => { if (a === 'password' && use.value === 'incus') use.value = 'single' })
const setUse = (v: Use) => { use.value = v; useChosen.value = true }

const canBrowse = isTauri()
async function browseKey() {
  const [file] = await pickFiles(t('envs.host.chooseKey'))
  if (file) identityFile.value = file
}

const host = computed(() => machineHost(ssh.value))
const shownName = computed(() => name.value.trim() || host.value)
const sshError = computed(() => {
  if (!ssh.value.trim()) return t('envs.host.sshEmpty')
  return validSshDest(ssh.value) ? null : t('envs.host.sshInvalid')
})
const sshPortError = computed(() => {
  const p = sshPort.value.trim()
  if (!p) return null
  return /^\d{1,5}$/.test(p) && Number(p) >= 1 && Number(p) <= 65535 ? null : t('lore.machine.sshPortInvalid')
})
const keyError = computed(() => (auth.value === 'keyFile' && !identityFile.value.trim() ? t('lore.machine.keyMissing') : null))
const accessInvalid = computed(() => !!(sshError.value || sshPortError.value || keyError.value))
const access = () => ({
  ssh: ssh.value.trim(),
  port: sshPort.value.trim() ? Number(sshPort.value) : null,
  identityFile: auth.value === 'keyFile' ? identityFile.value.trim() : null,
  password: auth.value === 'password',
})

/* ---------- a look at it (keys only) ---------- */

const look = ref<EnvMachineLook | null>(null)
const lookError = ref<string | null>(null)
const looking = ref(false)
const lookedFor = ref('')
const accessKey = computed(() => [ssh.value.trim(), sshPort.value.trim(), auth.value, identityFile.value.trim()].join('\n'))
watch(accessKey, (k) => { if (look.value && k !== lookedFor.value) look.value = null })

async function lookAt() {
  touched.value = true
  if (accessInvalid.value || auth.value === 'password' || looking.value) return
  looking.value = true
  lookError.value = null
  const k = accessKey.value
  try {
    const l = await envs.lookMachine(access())
    if (accessKey.value !== k) return
    look.value = l
    lookedFor.value = k
    if (!useChosen.value) use.value = l.incus ? 'incus' : 'single'
  } catch (e) {
    lookError.value = (e instanceof Error ? e.message : String(e)).trim()
  } finally {
    looking.value = false
  }
}

/** What the look found, as one line. */
const found = computed(() => {
  const l = look.value
  if (!l) return ''
  const has = [
    l.docker ? (l.dockerImage ? t('lore.machine.hasDocker') : t('lore.machine.hasDockerArch', { arch: l.arch })) : null,
    l.incus ? 'Incus' : null,
    l.systemd ? 'systemd' : null,
  ].filter(Boolean).join(', ')
  return [l.os || l.arch, has || t('lore.machine.hasNothing'), t(`lore.machine.sudo.${l.sudo}`)].join(' · ')
})

/** What stands in the way of setting it up as one environment, from the look. */
const lookWarning = computed(() => {
  const l = look.value
  if (!l || use.value !== 'single') return null
  if (!l.apt) return t('envs.machine.noApt', { os: l.os || t('envs.machine.thisSystem') })
  if (l.sudo === 'none') return t('envs.machine.noSudo')
  return null
})

/* ---------- one environment: what goes on it ---------- */

const components = computed(() => effectiveComponents(picked.value))
const withLore = computed(() => components.value.includes('lore-server'))
const instance = computed(() => machineInstanceName(shownName.value))
const loreProblem = computed(() => (withLore.value ? machineLoreProblem(loreDraft.value, lore.servers ?? [], null) : null))
const taken = computed(() => envs.machines.find(h => h.ssh === ssh.value.trim() && (h.port ?? null) === access().port) ?? null)

const invalid = computed(() => accessInvalid.value || !!taken.value || (use.value === 'single' && !!loreProblem.value))

/* ---------- submit ---------- */

async function submit() {
  touched.value = true
  notice.value = null
  if (invalid.value || phase.value !== 'form') return
  if (use.value === 'incus') return addIncusServer()
  running.value = {
    // The Lore server is set up on its own, with where it listens: everything else in one run.
    components: components.value.filter(id => id !== 'lore-server'),
    versions: Object.fromEntries(Object.entries(versions.value).filter(([id]) => components.value.includes(id as EnvComponentId))),
    lore: withLore.value ? structuredClone(toRaw(loreDraft.value)) : null,
  }
  phase.value = 'adding'
  try {
    machine.value = await envs.addMachine({ ...access(), name: name.value.trim() })
    startStep('setup')
  } catch (e) {
    phase.value = 'form'
    notice.value = e instanceof Error ? e.message : String(e)
  }
}

/** An Incus server: saved, then its page leads with the Incus setup (and a Lore server environment when asked). */
async function addIncusServer() {
  phase.value = 'adding'
  try {
    const a = access()
    const saved = await envs.saveHost({ id: '', name: shownName.value, ssh: a.ssh, port: a.port, identityFile: a.identityFile, incusRemote: null, tailscale: null })
    envs.dialog = null
    envs.select(saved.id)
    if (preset.value && look.value?.incus) {
      envs.dialog = { kind: 'create', hostId: saved.id, preset: 'lore-server' }
    } else {
      envs.intents[saved.id] = 'setup-incus'
    }
    void envs.refreshHost(saved.id)
  } catch (e) {
    phase.value = 'form'
    notice.value = e instanceof Error ? e.message : String(e)
  }
}

function startStep(step: 'setup' | 'lore') {
  failedStep.value = null
  retryStep.value = null
  notice.value = null
  runKey.value = ++attempt
  phase.value = step
}

const startSetup = (cols: number, rows: number) =>
  envs.setupMachine(machine.value!.id, running.value!.components, cols, rows, running.value!.versions)

const startLore = (cols: number, rows: number) => {
  const d = running.value!.lore!
  return envs.machineLore(machine.value!.id, setupFromDraft(d), 'setup', cols, rows, { email: d.signInOn ? firstUserOf(d.signIn) : null })
}

async function onSetupExit(code: number | null) {
  if (code !== 0) {
    phase.value = 'failed'
    failedStep.value = retryStep.value = 'setup'
    // Its page shows what the machine still needs (the setup, or why it can't be reached).
    void envs.refreshHost(machine.value!.id)
    return
  }
  void envs.refreshHost(machine.value!.id)
  if (running.value?.lore) startStep('lore')
  else phase.value = 'done'
}

async function onLoreExit(code: number | null) {
  if (code !== 0) {
    phase.value = 'failed'
    failedStep.value = retryStep.value = 'lore'
    return
  }
  phase.value = 'saving'
  const m = machine.value!
  const d = running.value!.lore!
  try {
    await envs.saveMachineLore(m.id, setupFromDraft(d))
    const saved = await lore.upsert({
      name: d.name.trim(),
      url: d.url.trim(),
      insideUrl: null,
      origin: { hostId: m.id, instance: m.machine!.instance },
    })
    if (saved) void lore.check(saved.url)
    phase.value = 'done'
  } catch (e) {
    phase.value = 'failed'
    failedStep.value = 'lore'
    notice.value = t('lore.machine.saveFailed', { message: e instanceof Error ? e.message : String(e) })
  }
}

function stop() {
  // Unmounting the terminal ends ssh.
  retryStep.value = phase.value === 'lore' ? 'lore' : 'setup'
  failedStep.value = null
  phase.value = 'failed'
  notice.value = t('envs.machine.stopped')
  if (machine.value) void envs.refreshHost(machine.value.id)
}

function close() {
  if (phase.value === 'adding' || phase.value === 'setup' || phase.value === 'lore' || phase.value === 'saving') return
  envs.dialog = null
  // Saved already: its page is where to go on (and where a failed setup is run again).
  const m = machine.value
  if (m) envs.select(m.id)
}

/** Leave for the machine's page, with a next step for it to start. */
function finish(intent: 'login-claude' | 'open-project' | null) {
  const m = machine.value
  envs.dialog = null
  if (!m) return
  if (intent) envs.intents[instanceKey(m.id, m.machine!.instance)] = intent
  envs.select(m.id)
}

const title = computed(() => (preset.value ? t('envs.machine.loreTitle') : t('envs.machine.title')))
const stepTitles = computed(() => {
  const n = shownName.value
  const two = !!running.value?.lore
  return {
    setup: [two ? t('envs.machine.settingUpStep', { name: n }) : t('envs.machine.settingUp', { name: n }), t('envs.machine.setUp', { name: n })],
    lore: [t('envs.machine.loreStep', { name: n }), t('lore.machine.done', { host: n })],
  }
})
const busy = computed(() => phase.value === 'adding' || phase.value === 'setup' || phase.value === 'lore' || phase.value === 'saving')

/* Each request to open it starts from its own values (last: it reads everything above). */
watch(() => envs.dialog, (d) => {
  if (d?.kind !== 'machine') return
  preset.value = d.preset ?? null
  ssh.value = ''
  sshPort.value = ''
  auth.value = 'keys'
  identityFile.value = ''
  name.value = ''
  use.value = 'single'
  useChosen.value = false
  picked.value = new Set<EnvComponentId>(preset.value ? ['base', 'lore-server'] : ['base', 'claude', 'gh'])
  versions.value = {}
  loreDraft.value = machineLoreDraft(null)
  phase.value = 'form'
  touched.value = false
  notice.value = null
  machine.value = null
  running.value = null
  failedStep.value = null
  retryStep.value = null
  look.value = null
  lookError.value = null
  if (!lore.servers) void lore.loadServers()
}, { immediate: true })
</script>

<template>
  <UiDialog :open="open" :title="title" :width="600" :dismissible="!busy" @close="close">
    <form v-if="phase === 'form' || phase === 'adding'" id="env-machine-form" class="md" novalidate @submit.prevent="submit">
      <p class="md__lede">{{ preset ? t('envs.machine.loreLede') : t('envs.machine.lede') }}</p>

      <div class="md__row">
        <UiField :label="t('envs.host.ssh')" for="md-ssh" :error="touched ? sshError ?? (taken ? t('envs.machine.taken', { name: taken.name }) : null) : null">
          <input
            id="md-ssh"
            v-model="ssh"
            class="input md__mono"
            type="text"
            placeholder="you@build-box"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            :aria-invalid="(touched && !!sshError) || undefined"
          >
        </UiField>
        <UiField :label="t('envs.host.port')" for="md-ssh-port" :error="touched ? sshPortError : null">
          <input id="md-ssh-port" v-model="sshPort" class="input tabular" type="text" inputmode="numeric" placeholder="22" autocomplete="off">
        </UiField>
      </div>

      <div class="md__group">
        <span id="md-auth-label" class="md__label">{{ t('lore.machine.auth') }}</span>
        <SettingsSegmented v-model="auth" :options="authOptions" labelledby="md-auth-label" describedby="md-auth-hint" />
        <UiField v-if="auth === 'keyFile'" :label="t('envs.host.keyFile')" for="md-key" :error="touched ? keyError : null">
          <div class="md__picker">
            <input id="md-key" v-model="identityFile" class="input md__mono" type="text" placeholder="~/.ssh/id_ed25519" autocomplete="off" spellcheck="false">
            <UiButton v-if="canBrowse" @click="browseKey">{{ t('envs.host.browse') }}</UiButton>
          </div>
        </UiField>
        <p id="md-auth-hint" class="md__hint">
          {{ auth === 'password' ? t('envs.machine.passwordHint') : auth === 'keys' ? t('lore.machine.keysHint') : t('lore.machine.keyFileHint') }}
        </p>
      </div>

      <div v-if="auth !== 'password'" class="md__look">
        <div class="md__look-head">
          <UiButton size="sm" :loading="looking" :disabled="looking" @click="lookAt">{{ look ? t('lore.machine.lookAgain') : t('lore.machine.look') }}</UiButton>
          <span v-if="look" class="md__found selectable" role="status">
            <Server aria-hidden="true" />
            <span>{{ found }}</span>
          </span>
          <span v-else-if="!lookError" class="md__hint md__hint--inline">{{ t('envs.machine.lookHint') }}</span>
        </div>
        <p v-if="lookError" class="md__error selectable" role="alert">{{ lookError }}</p>
      </div>

      <div class="md__group md__use">
        <span id="md-use-label" class="md__label">{{ t('envs.machine.use') }}</span>
        <SettingsSegmented :model-value="use" :options="useOptions" labelledby="md-use-label" describedby="md-use-hint" @update:model-value="setUse" />
        <p id="md-use-hint" class="md__hint">
          {{ use === 'incus' ? t('envs.machine.incusHint') : t('envs.machine.singleHint') }}
          <template v-if="use === 'incus' && look && !look.incus"> {{ t('envs.machine.incusInstall') }}</template>
          <template v-if="use === 'single' && look?.incus"> {{ t('envs.machine.hasIncus') }}</template>
        </p>
      </div>

      <UiField :label="t('envs.common.name')" for="md-name" :hint="use === 'single' && shownName ? t('envs.machine.nameHint', { instance }) : undefined">
        <input id="md-name" v-model="name" class="input" type="text" :placeholder="host || t('envs.host.namePlaceholder')" autocomplete="off" spellcheck="false">
      </UiField>

      <template v-if="use === 'single'">
        <p class="md__caution">
          <TriangleAlert aria-hidden="true" />
          <span>{{ t('envs.machine.agentNote') }}</span>
        </p>
        <p v-if="lookWarning" class="md__error" role="alert">{{ lookWarning }}</p>

        <EnvComponentPicker
          v-model:picked="picked"
          v-model:versions="versions"
          :legend="t('envs.create.install')"
          :descriptions="{ 'lore-server': t('envs.machine.loreComponent') }"
          machine
        />

        <template v-if="withLore">
          <h3 class="md__h3">{{ envComponentName('lore-server') }}</h3>
          <EnvMachineLoreFields
            v-model:draft="loreDraft"
            id-prefix="md-lore"
            :ssh="ssh"
            :look="look"
            :touched="touched"
            :others="lore.servers ?? []"
            :self="null"
          />
        </template>
      </template>

      <p v-if="notice" class="md__notice" role="status">
        <CircleAlert aria-hidden="true" />
        <span class="selectable">{{ notice }}</span>
      </p>
    </form>

    <div v-else class="md__run">
      <EnvTerminal
        v-if="phase === 'setup' || (phase === 'failed' && failedStep === 'setup')"
        :key="`setup-${runKey}`"
        :start="startSetup"
        :title="stepTitles.setup[0]!"
        :done-title="stepTitles.setup[1]"
        :failed-title="t('envs.machine.setupFailed')"
        :label="t('envs.machine.terminal', { name: shownName })"
        :rows="14"
        flat
        :closable="false"
        :retryable="false"
        @exit="onSetupExit"
      >
        <template #hint>{{ auth === 'password' ? t('lore.machine.runHintPassword') : t('lore.machine.runHint') }}</template>
      </EnvTerminal>
      <EnvTerminal
        v-else-if="phase === 'lore' || (phase === 'failed' && failedStep === 'lore')"
        :key="`lore-${runKey}`"
        :start="startLore"
        :title="stepTitles.lore[0]!"
        :done-title="stepTitles.lore[1]"
        :failed-title="t('lore.machine.failed')"
        :label="t('lore.machine.terminal', { host: shownName })"
        :rows="14"
        flat
        :closable="false"
        :retryable="false"
        @exit="onLoreExit"
      >
        <template v-if="running?.lore?.signInOn" #hint>{{ t('lore.signIn.runHint') }}</template>
      </EnvTerminal>

      <p v-if="phase === 'failed' && notice" class="md__error selectable" role="alert">{{ notice }}</p>
      <p v-if="phase === 'failed'" class="md__hint">{{ t('envs.machine.failedHint', { name: shownName }) }}</p>

      <div v-if="phase === 'done'" class="md__next">
        <p class="md__next-lede">{{ running?.lore ? t('envs.machine.doneLore', { name: shownName }) : t('envs.create.next') }}</p>
        <div class="md__next-actions">
          <UiButton v-if="running?.components.includes('claude')" @click="finish('login-claude')">
            <LogIn />{{ t('envs.create.signInClaude') }}
          </UiButton>
          <UiButton @click="finish('open-project')"><FolderOpen />{{ t('envs.instance.openProject') }}</UiButton>
        </div>
      </div>
    </div>

    <template #footer>
      <template v-if="phase === 'form' || phase === 'adding'">
        <UiButton variant="ghost" :disabled="phase === 'adding'" @click="close">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="primary" type="submit" form="env-machine-form" :loading="phase === 'adding'">
          {{ use === 'incus' ? t('envs.common.addServer') : t('envs.machine.submit') }}
        </UiButton>
      </template>
      <UiButton v-else-if="phase === 'setup' || phase === 'lore'" variant="ghost" @click="stop">{{ t('envs.common.stop') }}</UiButton>
      <template v-else-if="phase === 'failed'">
        <UiButton variant="ghost" @click="close">{{ t('common.actions.close') }}</UiButton>
        <UiButton v-if="retryStep" @click="startStep(retryStep)">{{ t('envs.machine.runAgain') }}</UiButton>
      </template>
      <UiButton v-else-if="phase === 'done'" variant="primary" data-autofocus @click="finish(null)">{{ t('common.actions.done') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.md { display: grid; border: 0; }
.md__mono { font-family: var(--font-mono); }
.md .input.md__mono { font-size: var(--text-xs); }
.md__lede { margin: 0 0 var(--space-4); max-width: 62ch; font-size: var(--text-sm); color: var(--fg-muted); text-wrap: pretty; }
.md__label { padding: 0; font-size: var(--text-xs); font-weight: 560; color: var(--fg-muted); }
.md__hint { margin: 0; max-width: 62ch; font-size: var(--text-xs); line-height: var(--leading-tight); color: var(--fg-subtle); text-wrap: pretty; }
.md__hint--inline { align-self: center; }
.md__error { margin: 0; font-size: var(--text-xs); color: var(--ripe-error-fg); text-wrap: pretty; white-space: pre-line; }
.md__h3 { margin: var(--space-6) 0 0; font-size: var(--text-sm); font-weight: 620; color: var(--fg); }

.md__row { display: grid; grid-template-columns: 1fr 96px; gap: var(--space-3); align-items: start; }
.md__row :deep(.field + .field) { margin-top: 0; }
.md__group { display: grid; gap: 6px; margin-top: var(--space-4); justify-items: start; }
.md__group :deep(.field) { width: 100%; margin-top: var(--space-1); }
.md__use { margin-bottom: var(--space-3); }
.md__picker { display: flex; gap: var(--space-2); }

.md__look { display: grid; gap: var(--space-2); margin-top: var(--space-4); }
.md__look-head { display: flex; align-items: center; gap: var(--space-3); min-height: 28px; min-width: 0; }
.md__found { display: inline-flex; align-items: center; gap: 6px; min-width: 0; font-size: var(--text-xs); color: var(--fg-muted); }
.md__found svg { flex: none; width: 13px; height: 13px; color: var(--fg-subtle); }
.md__found span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.md__caution {
  display: flex;
  gap: var(--space-2);
  margin: var(--space-4) 0 0;
  max-width: 62ch;
  font-size: var(--text-xs);
  line-height: var(--leading-tight);
  color: var(--fg-muted);
  text-wrap: pretty;
}
.md__caution svg { flex: none; width: 13px; height: 13px; margin-top: 1px; color: var(--ripe-waiting); }
.md__caution + .md__error { margin-top: var(--space-2); }

.md__notice {
  display: flex;
  gap: var(--space-2);
  margin: var(--space-4) 0 0;
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  color: var(--ripe-waiting);
}
.md__notice :deep(svg) { width: 15px; height: 15px; margin-top: 2px; flex: none; }
.md__notice span { color: var(--fg); }

.md__run { display: grid; gap: var(--space-3); padding-top: var(--space-2); }
.md__next { display: grid; gap: var(--space-3); }
.md__next-lede { margin: 0; font-size: var(--text-sm); color: var(--fg-muted); }
.md__next-actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
</style>
