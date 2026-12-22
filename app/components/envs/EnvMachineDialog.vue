<script setup lang="ts">
import type { EnvComponentId, EnvMachineLook, EnvVersions } from '~/types/ipc'
import { setupMachine } from '~/composables/envActions'
import { listNames, TOOL_ORDER } from '~/composables/envView'
import { isTauri, pickFiles } from '~/composables/useBackend'
import { effectiveComponents, envComponentName, useEnvironments } from '~/stores/environments'
import { useLore } from '~/stores/lore'
import { machineHost, machineInstanceName, validSshDest } from '~/utils/loreMachine'
import { type MachineLoreDraft, machineLoreDraft, machineLoreProblem } from '~/utils/machineLore'
import EnvFold from './EnvFold.vue'
import EnvMachineLoreFields from './EnvMachineLoreFields.vue'
import EnvToolPicker from './EnvToolPicker.vue'

/**
 * Add machine: any Linux machine reached over SSH, used as one environment of its own, or as an Incus server for
 * several. It is saved (one environment gets a key Mango makes for it) and the dialog closes: its page shows the setup,
 * where ssh and sudo ask for their passwords themselves, and then its Lore server's when one was picked. Mango can look
 * at the machine first when SSH keys get in, and suggests the server when it has Incus.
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

const adding = ref(false)
const touched = ref(false)
const notice = ref<string | null>(null)
const toolsOpen = ref(false)

/* ---------- reaching it ---------- */

const authOptions = computed(() => [
  { value: 'keys' as const, label: t('lore.machine.authKeys') },
  { value: 'keyFile' as const, label: t('lore.machine.authKeyFile') },
  { value: 'password' as const, label: t('lore.machine.authPassword') },
])
const useOptions = computed(() => [
  { value: 'single' as const, label: t('envs.machine.useSingle') },
  { value: 'incus' as const, label: t('envs.machine.useIncus'), disabled: auth.value === 'password', title: auth.value === 'password' ? t('envs.machine.incusNeedsKeys') : undefined },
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

const tools = computed(() => {
  const names = TOOL_ORDER.filter(id => components.value.includes(id)).map(envComponentName)
  return names.length ? listNames(names) : t('envs.create.noTools')
})

/* ---------- submit ---------- */

async function submit() {
  touched.value = true
  notice.value = null
  if (invalid.value || adding.value) return
  adding.value = true
  try {
    await (use.value === 'incus' ? addServer() : addSingle())
  } catch (e) {
    notice.value = e instanceof Error ? e.message : String(e)
  } finally {
    adding.value = false
  }
}
async function addSingle() {
  const draft = withLore.value ? structuredClone(toRaw(loreDraft.value)) : null
  const picks = Object.fromEntries(Object.entries(versions.value).filter(([id]) => components.value.includes(id as EnvComponentId)))
  const ids = components.value
  const h = await envs.addMachine({ ...access(), name: name.value.trim() })
  envs.dialog = null
  envs.select(h.id)
  void setupMachine(h.id, ids, picks, draft)
}
/** An Incus server: saved, then its page leads with the Incus setup (and a Lore server environment when asked). */
async function addServer() {
  const a = access()
  const h = await envs.saveHost({ id: '', name: shownName.value, ssh: a.ssh, port: a.port, identityFile: a.identityFile, incusRemote: null, tailscale: null })
  envs.dialog = null
  envs.select(h.id)
  if (preset.value && look.value?.incus) envs.dialog = { kind: 'create', hostId: h.id, preset: 'lore-server' }
  else envs.intents[h.id] = 'setup-incus'
  void envs.refreshHost(h.id)
}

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
  picked.value = new Set<EnvComponentId>(preset.value ? ['base', 'lore-server'] : ['base', 'claude', 'gh', 'node'])
  versions.value = {}
  loreDraft.value = machineLoreDraft(null)
  toolsOpen.value = !!preset.value
  touched.value = false
  notice.value = null
  look.value = null
  lookError.value = null
  if (!lore.servers) void lore.loadServers()
}, { immediate: true })
</script>

<template>
  <UiDialog :open="open" :title="preset ? t('envs.machine.loreTitle') : t('envs.machine.title')" :width="560" :dismissible="!adding" @close="envs.dialog = null">
    <form id="env-machine-form" class="md" novalidate @submit.prevent="submit">
      <p class="md__say">{{ preset ? t('envs.machine.loreLede') : t('envs.machine.lede') }}</p>

      <div class="md__two">
        <UiField :label="t('envs.host.ssh')" for="md-ssh" :error="touched ? sshError ?? (taken ? t('envs.machine.taken', { name: taken.name }) : null) : null">
          <UiInput id="md-ssh" v-model="ssh" data-autofocus placeholder="you@build-box" :invalid="touched && !!(sshError || taken)" autocomplete="off" autocapitalize="off" spellcheck="false" />
        </UiField>
        <UiField :label="t('envs.host.port')" for="md-ssh-port" :error="touched ? sshPortError : null">
          <UiInput id="md-ssh-port" v-model="sshPort" inputmode="numeric" placeholder="22" :invalid="touched && !!sshPortError" autocomplete="off" />
        </UiField>
      </div>

      <UiField :label="t('lore.machine.auth')">
        <template #hint>{{ auth === 'password' ? t('envs.machine.passwordHint') : auth === 'keys' ? t('lore.machine.keysHint') : t('lore.machine.keyFileHint') }}</template>
        <UiSegmented v-model="auth" :options="authOptions" :label="t('lore.machine.auth')" />
      </UiField>
      <UiField v-if="auth === 'keyFile'" :label="t('envs.host.keyFile')" for="md-key" :error="touched ? keyError : null">
        <template v-if="canBrowse" #action><UiButton size="sm" variant="ghost" @click="browseKey">{{ t('envs.host.browse') }}</UiButton></template>
        <UiInput id="md-key" v-model="identityFile" mono placeholder="~/.ssh/id_ed25519" :invalid="touched && !!keyError" autocomplete="off" spellcheck="false" />
      </UiField>

      <UiField :label="t('envs.machine.use')">
        <template v-if="auth !== 'password' && host" #action>
          <UiButton size="sm" variant="ghost" :loading="looking" :title="t('envs.machine.lookHint')" @click="lookAt">{{ look ? t('lore.machine.lookAgain') : t('lore.machine.look') }}</UiButton>
        </template>
        <template #hint>
          {{ use === 'incus' ? t('envs.machine.incusHint') : t('envs.machine.singleHint') }}
          <template v-if="use === 'incus' && look && !look.incus"> {{ t('envs.machine.incusInstall') }}</template>
          <template v-if="use === 'single' && look?.incus"> {{ t('envs.machine.hasIncus') }}</template>
          <span v-if="look" class="md__line selectable" role="status">{{ found }}</span>
        </template>
        <UiSegmented :model-value="use" :options="useOptions" :label="t('envs.machine.use')" @update:model-value="setUse" />
      </UiField>
      <p v-if="lookError" class="md__bad selectable" role="alert">{{ lookError }}</p>

      <UiField v-if="host" :label="t('envs.common.name')" for="md-name" :hint="use === 'single' && shownName ? t('envs.machine.nameHint', { instance }) : undefined">
        <UiInput id="md-name" v-model="name" :placeholder="host" autocomplete="off" spellcheck="false" />
      </UiField>

      <template v-if="use === 'single'">
        <EnvFold v-model:open="toolsOpen" :label="t('envs.create.tools')" :summary="tools">
          <EnvToolPicker v-model:picked="picked" v-model:versions="versions" machine />
        </EnvFold>
        <template v-if="withLore">
          <h3 class="md__h">{{ envComponentName('lore-server') }}</h3>
          <EnvMachineLoreFields v-model:draft="loreDraft" id-prefix="md-lore" :ssh="ssh" :look="look" :touched="touched" :others="lore.servers ?? []" :self="null" />
        </template>
        <p v-if="lookWarning" class="md__bad" role="alert">{{ lookWarning }}</p>
        <p class="md__warn">{{ t('envs.machine.agentNote') }}</p>
      </template>
      <p v-if="notice" class="md__bad selectable" role="alert">{{ notice }}</p>
    </form>

    <template #footer>
      <UiButton variant="ghost" :disabled="adding" @click="envs.dialog = null">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="env-machine-form" :loading="adding">{{ use === 'incus' ? t('envs.common.addServer') : t('envs.machine.submit') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.md { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.md p { margin: 0; text-wrap: pretty; }
.md__say { color: var(--fg-muted); }
.md__two { display: grid; grid-template-columns: minmax(0, 1fr) 88px; gap: 16px; }
.md__line { display: block; }
.md__h { margin: 8px 0 0; font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); }
.md__warn, .md__bad { font-size: var(--text-xs); line-height: var(--lh-xs); }
.md__warn { color: var(--ripe-waiting-fg); }
.md__bad { color: var(--ripe-error-fg); white-space: pre-line; }
</style>
