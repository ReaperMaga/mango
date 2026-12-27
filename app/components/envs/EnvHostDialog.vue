<script setup lang="ts">
import { isTauri, pickFiles } from '~/composables/useBackend'
import { sshHostName, sshUser, useEnvironments } from '~/stores/environments'
import type { EnvHost } from '~/types/ipc'
import { SURFACE } from '~/utils/surface'

/**
 * Add or edit a master server: how to reach it over SSH, which Incus remote
 * holds the instances, and whether instances join a tailnet. "Save and check"
 * saves and probes it, so the remotes the server knows can be offered and the
 * state of Incus shows. The server needs only SSH (and sudo): Mango can install
 * Incus from the server's page, where adding a server that needs it leads.
 */
const { t } = useI18n()
const envs = useEnvironments()

const open = computed(() => envs.dialog?.kind === 'host')
/** '' while adding; the id once saved (also after "Save and check"). */
const hostId = ref('')
const editing = computed(() => !!hostId.value)
/** Opened to add a server (it may already be saved by "Save and check"). */
const adding = ref(true)

/** Renaming an environment joined from a link: its name is all that is the user's to change. */
const direct = computed(() => (hostId.value ? envs.host(hostId.value)?.direct ?? null : null))
/** Editing a single machine: how Mango reaches the user's own account there (setting it up), and its name. */
const machine = computed(() => (hostId.value ? envs.host(hostId.value)?.machine ?? null : null))
/** A machine whose setup signs in with a password, which ssh asks for in the terminal. */
const password = ref(false)

const name = ref('')
const ssh = ref('')
const port = ref('')
const identityFile = ref('')
const incusRemote = ref('')
/** Once the server said which remotes it has, one of them is picked; until then the name is typed. */
const remoteOptions = computed(() => {
  const found = probe.value?.ok ? probe.value.remotes : []
  if (!found.length) return null
  const names = incusRemote.value && !found.includes(incusRemote.value) ? [incusRemote.value, ...found] : found
  return [{ value: '', label: t('envs.common.default') }, ...names.map(r => ({ value: r, label: r }))]
})
const publicAddress = ref('')
const tsOn = ref(false)
const tsTags = ref('')
const tsKeyFile = ref('')

const touched = ref(false)
const busy = ref<null | 'save' | 'check'>(null)
type Field = 'name' | 'ssh' | 'port' | 'identityFile' | 'incusRemote' | 'publicAddress' | 'tags' | 'authKeyFile' | 'general'
const serverError = ref<{ field: Field; message: string } | null>(null)
const canBrowse = isTauri()

const probe = computed(() => (hostId.value ? envs.probes[hostId.value] ?? null : null))
const probing = computed(() => !!hostId.value && !!envs.probing[hostId.value])

/** Incus needs work Mango can do: a new server's next step is its setup on the server's page. */
const setupNext = computed(() => {
  const p = probe.value
  if (!adding.value || !p?.reachable || p.ok || !p.canSetup) return null
  return p.incus === 'missing' ? t('envs.common.installIncus') : t('envs.common.setUpIncus')
})

/** What the check found about Incus, when the server answered but Incus isn't ready. */
const incusNote = computed(() => {
  const p = probe.value
  if (!p?.reachable || p.ok) return null
  // "Save and check" has saved it already: the next page is the server's.
  const where = adding.value ? t('envs.host.nextPage') : t('envs.host.serverPage')
  const user = sshUser(ssh.value.trim())
  if (!p.canSetup) return p.setupNote ?? t('envs.host.cantSetUp')
  switch (p.incus) {
    case 'missing': return t('envs.host.missing', { where })
    case 'uninitialised': return t('envs.host.uninitialised', { where })
    case 'no-access': return user ? t('envs.host.noAccessUser', { user, where }) : t('envs.host.noAccess', { where })
    default: return t('envs.host.notReady')
  }
})

watch(open, (isOpen) => {
  if (!isOpen) return
  const id = envs.dialog?.kind === 'host' ? envs.dialog.id : ''
  const h = id ? envs.host(id) : null
  hostId.value = h?.id ?? ''
  adding.value = !h
  name.value = h?.name ?? ''
  ssh.value = h?.ssh ?? ''
  port.value = h?.port ? String(h.port) : ''
  identityFile.value = h?.identityFile ?? ''
  incusRemote.value = h?.incusRemote ?? ''
  publicAddress.value = h?.publicAddress ?? ''
  tsOn.value = !!h?.tailscale
  tsTags.value = h?.tailscale?.tags.join(' ') ?? 'tag:mango'
  tsKeyFile.value = h?.tailscale?.authKeyFile ?? ''
  password.value = !!h?.machine?.password
  touched.value = false
  busy.value = null
  serverError.value = null
})

/* ---------- checks the backend also makes, so most mistakes show before a round trip ---------- */

const tags = computed(() => tsTags.value.split(/[\s,]+/).map(tag => tag.trim()).filter(Boolean))

const sshError = computed(() => {
  const s = ssh.value.trim()
  if (!s) return t('envs.host.sshEmpty')
  if (s.startsWith('-') || !/^[\w.@%+:-]+$/.test(s)) return t('envs.host.sshInvalid')
  return null
})
const portError = computed(() => {
  const p = port.value.trim()
  if (!p) return null
  const n = Number(p)
  return Number.isInteger(n) && n > 0 && n < 65536 ? null : t('envs.host.portInvalid')
})
const tagsError = computed(() => {
  if (!tsOn.value) return null
  const bad = tags.value.find(tag => !/^tag:[a-z0-9][a-z0-9-]{0,59}$/.test(tag))
  return bad ? t('envs.host.tagInvalid', { tag: bad }) : null
})
const keyFileError = computed(() => {
  const p = tsKeyFile.value.trim()
  if (!tsOn.value || !p) return null
  return /^(\/|~\/)/.test(p) && !p.split('/').includes('..') ? null : t('envs.host.keyFileInvalid')
})

const publicError = computed(() => {
  const a = publicAddress.value.trim()
  if (!a) return null
  return /^[\w.:-]+$/.test(a) && !a.startsWith('-') ? null : t('envs.host.publicInvalid')
})
/** What a share over the internet uses when no public address is set. */
const publicPlaceholder = computed(() => (ssh.value.trim() ? sshHostName(ssh.value.trim()) : 'build-box.example.com'))
const nameError = computed(() => (direct.value && touched.value && !name.value.trim() ? t('envs.host.nameEmpty') : null))

const clientError = computed(() => (direct.value
  ? nameError.value
  : sshError.value ?? portError.value ?? publicError.value ?? tagsError.value ?? keyFileError.value))

function errorFor(field: Field): string | null {
  if (serverError.value?.field === field) return serverError.value.message
  if (!touched.value) return null
  if (field === 'name') return nameError.value
  if (field === 'ssh') return sshError.value
  if (field === 'port') return portError.value
  if (field === 'publicAddress') return publicError.value
  if (field === 'tags') return tagsError.value
  if (field === 'authKeyFile') return keyFileError.value
  return null
}

/** The backend refuses with one sentence; put it under the field it is about. */
function fieldOf(message: string): Field {
  const m = message.toLowerCase()
  if (m.includes('ssh destination')) return 'ssh'
  if (m.includes('key file')) return 'identityFile'
  if (m.includes('incus remote')) return 'incusRemote'
  if (m.includes('public address')) return 'publicAddress'
  if (m.includes('tailscale tag')) return 'tags'
  if (m.includes('path on the server')) return 'authKeyFile'
  if (m.includes('name')) return 'name'
  return 'general'
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

function build(): EnvHost {
  const saved = hostId.value ? envs.host(hostId.value) : null
  // A joined environment keeps everything from its link; only the name changes.
  if (saved?.direct) return { ...saved, name: name.value.trim() }
  // A machine keeps its environment name, Mango's key and its Lore server; it has no Incus.
  if (saved?.machine) {
    return {
      ...saved,
      name: name.value.trim(),
      ssh: ssh.value.trim(),
      port: port.value.trim() ? Number(port.value) : null,
      identityFile: password.value ? null : identityFile.value.trim() || null,
      tailscale: tsOn.value ? { tags: tags.value, authKeyFile: null } : null,
      // Where share links point, when not where Mango reaches it.
      publicAddress: publicAddress.value.trim() || null,
      machine: { ...saved.machine, password: password.value },
    }
  }
  return {
    publicAddress: publicAddress.value.trim() || null,
    id: hostId.value,
    name: name.value.trim(),
    ssh: ssh.value.trim(),
    port: port.value.trim() ? Number(port.value) : null,
    identityFile: identityFile.value.trim() || null,
    incusRemote: incusRemote.value.trim().replace(/:$/, '') || null,
    tailscale: tsOn.value ? { tags: tags.value, authKeyFile: tsKeyFile.value.trim() || null } : null,
  }
}

async function save(): Promise<boolean> {
  touched.value = true
  serverError.value = null
  if (clientError.value) return false
  try {
    const saved = await envs.saveHost(build())
    hostId.value = saved.id
    return true
  } catch (e) {
    const message = errorText(e)
    serverError.value = { field: fieldOf(message), message }
    return false
  }
}

async function submit() {
  if (busy.value) return
  busy.value = 'save'
  const ok = await save()
  busy.value = null
  if (!ok) return
  const id = hostId.value
  envs.dialog = null
  // A new server that needs Incus: its page leads with the setup, focused.
  if (adding.value && !machine.value) envs.intents[id] = 'setup-incus'
  envs.select(id)
  // Fresh settings: look again.
  envs.refreshHost(id)
}

async function check() {
  if (busy.value) return
  busy.value = 'check'
  const ok = await save()
  if (ok) await envs.probe(hostId.value)
  busy.value = null
}

async function browseKey() {
  const [file] = await pickFiles(t('envs.host.chooseKey'))
  if (file) identityFile.value = file
}

function close() {
  if (busy.value) return
  envs.dialog = null
}
</script>

<template>
  <UiDialog :open="open" :title="direct ? t('common.actions.rename') : machine ? t('envs.machine.editTitle') : adding ? t('envs.common.addServer') : t('envs.host.titleEdit')" :width="direct ? 480 : 560" @close="close">
    <form v-if="direct" id="env-host-form" class="f" novalidate @submit.prevent="submit">
      <UiField :label="t('envs.common.name')" for="hf-name" :hint="t('envs.host.joinedHint', { from: direct.sharedFrom, name: direct.instance })" :error="errorFor('name')">
        <UiInput id="hf-name" v-model="name" data-autofocus :placeholder="direct.instance" :invalid="!!errorFor('name')" autocomplete="off" spellcheck="false" />
      </UiField>
      <p v-if="serverError?.field === 'general'" class="f__bad selectable" role="alert">{{ serverError.message }}</p>
    </form>
    <form v-else id="env-host-form" class="f" novalidate @submit.prevent="submit">
      <p v-if="machine" class="f__say">{{ t('envs.machine.editLede', { instance: machine.instance }) }}</p>
      <div class="hf__two">
        <UiField :label="t('envs.host.ssh')" for="hf-ssh" :hint="t('envs.host.sshHint', { config: '~/.ssh/config' })" :error="errorFor('ssh')">
          <UiInput id="hf-ssh" v-model="ssh" placeholder="you@build-box" :invalid="!!errorFor('ssh')" autocomplete="off" autocapitalize="off" spellcheck="false" @blur="ssh && (touched = true)" />
        </UiField>
        <UiField :label="t('envs.host.port')" for="hf-port" :error="errorFor('port')">
          <UiInput id="hf-port" v-model="port" inputmode="numeric" placeholder="22" :invalid="!!errorFor('port')" autocomplete="off" />
        </UiField>
      </div>
      <UiField :label="t('envs.common.name')" for="hf-name" :error="errorFor('name')">
        <UiInput id="hf-name" v-model="name" :placeholder="publicPlaceholder" :invalid="!!errorFor('name')" autocomplete="off" spellcheck="false" />
      </UiField>
      <component :is="SURFACE.keyNote" v-if="SURFACE.keyNote && !password" />
      <UiField v-if="SURFACE.keyFiles" :label="t('envs.host.keyFile')" for="hf-key" :hint="t('envs.host.keyFileHint')" :error="errorFor('identityFile')">
        <template v-if="canBrowse" #action><UiButton size="sm" variant="ghost" :disabled="password" @click="browseKey">{{ t('envs.host.browse') }}</UiButton></template>
        <UiInput id="hf-key" v-model="identityFile" mono placeholder="~/.ssh/id_ed25519" :invalid="!!errorFor('identityFile')" autocomplete="off" spellcheck="false" :disabled="password" />
      </UiField>
      <UiCheckbox v-if="machine" v-model="password" :hint="t('envs.machine.passwordHint')">{{ t('envs.machine.passwordLabel') }}</UiCheckbox>
      <UiField v-else :label="t('envs.host.remote')" for="hf-remote" :hint="t('envs.host.remoteHint')" :error="errorFor('incusRemote')">
        <UiSelect v-if="remoteOptions" id="hf-remote" v-model="incusRemote" :options="remoteOptions" :label="t('envs.host.remote')" />
        <UiInput v-else id="hf-remote" v-model="incusRemote" mono :placeholder="t('envs.common.default')" :invalid="!!errorFor('incusRemote')" autocomplete="off" spellcheck="false" />
      </UiField>
      <UiField :label="t('envs.common.publicAddress')" for="hf-public" :hint="machine ? t('envs.machine.publicHint') : t('envs.host.publicHint')" :error="errorFor('publicAddress')">
        <UiInput id="hf-public" v-model="publicAddress" :placeholder="publicPlaceholder" :invalid="!!errorFor('publicAddress')" autocomplete="off" autocapitalize="off" spellcheck="false" />
      </UiField>

      <div class="hf__switch">
        <span class="m-grow"><span id="hf-ts-label">Tailscale</span><span class="hf__hint">{{ t('envs.host.tailscaleHint') }}</span></span>
        <UiSwitch v-model="tsOn" labelledby="hf-ts-label" />
      </div>
      <template v-if="tsOn">
        <UiField :label="t('envs.host.tags')" for="hf-tags" :hint="t('envs.host.tagsHint')" :error="errorFor('tags')">
          <UiInput id="hf-tags" v-model="tsTags" mono placeholder="tag:mango" :invalid="!!errorFor('tags')" autocomplete="off" spellcheck="false" />
        </UiField>
        <UiField :label="t('envs.host.authKey')" for="hf-tskey" :hint="t('envs.host.authKeyHint')" :error="errorFor('authKeyFile')">
          <UiInput id="hf-tskey" v-model="tsKeyFile" mono placeholder="~/.config/tailscale/authkey" :invalid="!!errorFor('authKeyFile')" autocomplete="off" spellcheck="false" />
        </UiField>
      </template>

      <p v-if="serverError?.field === 'general'" class="f__bad selectable" role="alert">{{ serverError.message }}</p>
      <div v-if="probe && !probing" role="status">
        <UiStatus :tone="probe.reachable ? 'good' : 'bad'">{{ probe.reachable ? t('envs.state.connected') : t('envs.state.cantReach') }}</UiStatus>
        <span class="hf__hint selectable">{{ probe.reachable ? [probe.os, probe.incusVersion && `Incus ${probe.incusVersion}`, incusNote].filter(Boolean).join(' · ') : probe.error ?? t('envs.common.noAnswer') }}</span>
      </div>
    </form>

    <template v-if="!direct" #note>
      <UiButton class="hf__check" variant="ghost" :loading="busy === 'check' || probing" :disabled="!!busy" :title="t('envs.host.checkTitle')" @click="check">{{ t('envs.host.check') }}</UiButton>
    </template>
    <template #footer>
      <UiButton variant="ghost" :disabled="!!busy" @click="close">{{ adding && editing ? t('common.actions.close') : t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="env-host-form" :loading="busy === 'save'" :disabled="busy === 'check'">
        {{ adding ? (editing ? (setupNext ?? t('common.actions.done')) : t('envs.common.addServer')) : t('common.actions.save') }}
      </UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.f { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.f p { margin: 0; text-wrap: pretty; }
.f__say { color: var(--fg-muted); }
.f__bad { color: var(--ripe-error-fg); font-size: var(--text-xs); line-height: var(--lh-xs); }
.hf__check { margin-left: -12px; }
.hf__two { display: grid; grid-template-columns: minmax(0, 1fr) 88px; gap: 16px; }
.hf__switch { display: flex; align-items: flex-start; gap: 16px; }
.hf__hint { display: block; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); text-wrap: pretty; }
</style>
