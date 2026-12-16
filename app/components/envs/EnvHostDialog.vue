<script setup lang="ts">
import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-vue-next'
import { isTauri, pickFiles } from '~/composables/useBackend'
import { sshHostName, sshUser, useEnvironments } from '~/stores/environments'
import type { EnvHost } from '~/types/ipc'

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
  <UiDialog :open="open" :title="direct ? t('common.actions.rename') : machine ? t('envs.machine.editTitle') : adding ? t('envs.common.addServer') : t('envs.host.titleEdit')" :width="direct ? 420 : 520" @close="close">
    <form v-if="direct" id="env-host-form" class="hf" novalidate @submit.prevent="submit">
      <UiField
        :label="t('envs.common.name')"
        for="hf-name"
        :hint="t('envs.host.joinedHint', { from: direct.sharedFrom, name: direct.instance })"
        :error="errorFor('name')"
      >
        <input id="hf-name" v-model="name" class="input" type="text" :placeholder="direct.instance" autocomplete="off" spellcheck="false">
      </UiField>
      <p v-if="serverError?.field === 'general'" class="hf__error" role="alert">
        <CircleAlert aria-hidden="true" />
        <span class="selectable">{{ serverError.message }}</span>
      </p>
    </form>
    <form v-else id="env-host-form" class="hf" novalidate @submit.prevent="submit">
      <p v-if="machine" class="hf__lede">{{ t('envs.machine.editLede', { instance: machine.instance }) }}</p>
      <i18n-t v-else keypath="envs.host.lede" tag="p" class="hf__lede" scope="global">
        <template #ssh><code>ssh</code></template>
        <template #sudo><code>sudo</code></template>
      </i18n-t>

      <div class="hf__pair">
        <UiField :label="t('envs.host.ssh')" for="hf-ssh" :error="errorFor('ssh')">
          <input
            id="hf-ssh"
            v-model="ssh"
            class="input hf__mono"
            type="text"
            placeholder="you@build-box"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            :aria-invalid="!!errorFor('ssh') || undefined"
            @blur="ssh && (touched = true)"
          >
        </UiField>
        <UiField :label="t('envs.host.port')" for="hf-port" :error="errorFor('port')">
          <input
            id="hf-port"
            v-model="port"
            class="input tabular"
            type="text"
            inputmode="numeric"
            placeholder="22"
            autocomplete="off"
            :aria-invalid="!!errorFor('port') || undefined"
          >
        </UiField>
      </div>
      <i18n-t keypath="envs.host.sshHint" tag="p" class="hf__hint" scope="global">
        <template #config><code>~/.ssh/config</code></template>
      </i18n-t>

      <UiField :label="t('envs.common.name')" for="hf-name" :hint="t('envs.host.nameHint')" :error="errorFor('name')">
        <input id="hf-name" v-model="name" class="input" type="text" :placeholder="t('envs.host.namePlaceholder')" autocomplete="off" spellcheck="false">
      </UiField>

      <UiField
        :label="t('envs.host.keyFile')"
        for="hf-key"
        :hint="t('envs.host.keyFileHint')"
        :error="errorFor('identityFile')"
      >
        <div class="hf__picker">
          <input
            id="hf-key"
            v-model="identityFile"
            class="input hf__mono"
            type="text"
            placeholder="~/.ssh/id_ed25519"
            autocomplete="off"
            spellcheck="false"
            :disabled="password"
          >
          <UiButton v-if="canBrowse" :disabled="password" @click="browseKey">{{ t('envs.host.browse') }}</UiButton>
        </div>
      </UiField>

      <label v-if="machine" class="hf__password">
        <input v-model="password" type="checkbox">
        <span class="hf__password-text">
          <span class="hf__password-label">{{ t('envs.machine.passwordLabel') }}</span>
          <span class="hf__hint">{{ t('envs.machine.passwordHint') }}</span>
        </span>
      </label>

      <UiField
        v-if="!machine"
        :label="t('envs.host.remote')"
        for="hf-remote"
        :hint="t('envs.host.remoteHint')"
        :error="errorFor('incusRemote')"
      >
        <input
          id="hf-remote"
          v-model="incusRemote"
          class="input hf__mono"
          type="text"
          :placeholder="t('envs.common.default')"
          autocomplete="off"
          spellcheck="false"
        >
      </UiField>

      <UiField
        :label="t('envs.common.publicAddress')"
        for="hf-public"
        :hint="machine ? t('envs.machine.publicHint') : t('envs.host.publicHint')"
        :error="errorFor('publicAddress')"
      >
        <input
          id="hf-public"
          v-model="publicAddress"
          class="input hf__mono"
          type="text"
          :placeholder="publicPlaceholder"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          :aria-invalid="!!errorFor('publicAddress') || undefined"
        >
      </UiField>

      <div v-if="probe && !probing" class="hf__probe" role="status">
        <template v-if="probe.reachable">
          <p class="hf__probe-line">
            <CircleCheck class="hf__probe-icon hf__probe-icon--ok" aria-hidden="true" />
            <span class="hf__probe-word hf__probe-word--ok">{{ t('envs.state.connected') }}</span>
            <span v-if="probe.os" class="hf__probe-more">{{ probe.os }}</span>
            <span v-if="probe.ok && probe.incusVersion" class="hf__probe-more">· Incus {{ probe.incusVersion }}</span>
          </p>
          <p v-if="incusNote" class="hf__probe-note">{{ incusNote }}</p>
          <div v-if="probe.ok && probe.remotes.length" class="hf__remotes" role="group" :aria-label="t('envs.host.remotes')">
            <span class="hf__remotes-label">{{ t('envs.host.remotes') }}</span>
            <button
              v-for="r in probe.remotes"
              :key="r"
              type="button"
              class="hf__remote"
              :aria-pressed="incusRemote.trim() === r"
              @click="incusRemote = r"
            >
              {{ r }}
            </button>
          </div>
        </template>
        <p v-else class="hf__probe-line hf__probe-line--bad">
          <TriangleAlert class="hf__probe-icon hf__probe-icon--bad" aria-hidden="true" />
          <span class="selectable">{{ probe.error ?? t('envs.common.noAnswer') }}</span>
        </p>
      </div>

      <div class="hf__ts">
        <div class="hf__switch-row">
          <span class="hf__switch-text">
            <span id="hf-ts-label" class="hf__switch-label">Tailscale</span>
            <span class="hf__switch-hint">{{ t('envs.host.tailscaleHint') }}</span>
          </span>
          <button
            type="button"
            class="switch"
            role="switch"
            aria-labelledby="hf-ts-label"
            :aria-checked="tsOn"
            @click="tsOn = !tsOn"
          >
            <span class="switch__thumb" />
          </button>
        </div>

        <template v-if="tsOn">
          <UiField :label="t('envs.host.tags')" for="hf-tags" :hint="t('envs.host.tagsHint')" :error="errorFor('tags')">
            <input id="hf-tags" v-model="tsTags" class="input hf__mono" type="text" placeholder="tag:mango" autocomplete="off" spellcheck="false">
          </UiField>
          <UiField
            :label="t('envs.host.authKey')"
            for="hf-tskey"
            :hint="t('envs.host.authKeyHint')"
            :error="errorFor('authKeyFile')"
          >
            <input
              id="hf-tskey"
              v-model="tsKeyFile"
              class="input hf__mono"
              type="text"
              placeholder="~/.config/tailscale/authkey"
              autocomplete="off"
              spellcheck="false"
            >
          </UiField>
        </template>
      </div>

      <p v-if="serverError?.field === 'general'" class="hf__error" role="alert">
        <CircleAlert aria-hidden="true" />
        <span class="selectable">{{ serverError.message }}</span>
      </p>
    </form>

    <template #footer>
      <UiButton
        v-if="!direct"
        class="hf__check"
        :loading="busy === 'check' || probing"
        :disabled="!!busy"
        :title="t('envs.host.checkTitle')"
        @click="check"
      >
        {{ t('envs.host.check') }}
      </UiButton>
      <UiButton variant="ghost" :disabled="!!busy" @click="close">{{ adding && editing ? t('common.actions.close') : t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="env-host-form" :loading="busy === 'save'" :disabled="busy === 'check'">
        {{ adding ? (editing ? (setupNext ?? t('common.actions.done')) : t('envs.common.addServer')) : t('common.actions.save') }}
      </UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.hf { display: grid; }
.hf__lede {
  margin: 0 0 var(--space-4);
  font-size: var(--text-sm);
  color: var(--fg-subtle);
  text-wrap: pretty;
}
.hf code, .hf__hint code { font-size: var(--text-2xs); color: var(--fg-muted); }
.hf__mono { font-family: var(--font-mono); }
.hf .input.hf__mono { font-size: var(--text-xs); }

.hf__pair {
  display: grid;
  grid-template-columns: 1fr 88px;
  gap: var(--space-2);
  align-items: start;
}
/* The pair shares one hint below both fields. */
.hf__pair :deep(.field + .field) { margin-top: 0; }
.hf__hint {
  margin: 6px 0 var(--space-4);
  font-size: var(--text-xs);
  color: var(--fg-subtle);
  line-height: var(--leading-tight);
}
.hf__picker { display: flex; gap: var(--space-2); }
.hf__password { display: flex; align-items: flex-start; gap: var(--space-2); margin-top: var(--space-3); cursor: pointer; }
.hf__password input { flex: none; margin-top: 3px; accent-color: var(--accent); }
.hf__password-text { display: grid; gap: 2px; min-width: 0; }
.hf__password-label { font-size: var(--text-sm); color: var(--fg); }
/* Checks the whole server, not one field: it leads the footer. */
.hf__check { margin-right: auto; }
.hf__picker .input { flex: 1; min-width: 0; }

/* ---- check result ---- */
.hf__probe {
  display: grid;
  gap: var(--space-2);
  margin-top: var(--space-3);
}
.hf__probe-line {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin: 0;
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
}
.hf__probe-line--bad { color: var(--fg); }
.hf__probe-icon { flex: none; width: 14px; height: 14px; margin-top: 2px; stroke-width: 1.85; }
.hf__probe-icon--ok { color: var(--ripe-queued); }
.hf__probe-icon--bad { color: var(--ripe-error); }
.hf__probe-word { font-weight: 560; }
.hf__probe-word--ok { color: var(--ripe-queued-fg); }
.hf__probe-more { color: var(--fg-subtle); }
.hf__probe-note { margin: 0; padding-left: 22px; font-size: var(--text-sm); color: var(--fg-muted); text-wrap: pretty; }
.hf__remotes { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1); }
.hf__remotes-label { margin-right: var(--space-1); font-size: var(--text-xs); color: var(--fg-subtle); }
.hf__remote {
  height: 22px;
  padding: 0 var(--space-2);
  font-family: var(--font-mono);
  font-size: var(--text-2xs);
  color: var(--fg-muted);
  background: var(--bg-hover);
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-xs);
  transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.hf__remote:hover { color: var(--fg); border-color: var(--line-strong); }
.hf__remote[aria-pressed='true'] { color: var(--fg); background: var(--bg-active); border-color: var(--line-strong); }

/* ---- tailscale ---- */
.hf__ts {
  display: grid;
  margin-top: var(--space-5);
  padding-top: var(--space-4);
  border-top: 1px solid var(--line-soft);
}
.hf__ts > :deep(.field) { margin-top: var(--space-4); }
.hf__switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
}
.hf__switch-text { display: grid; gap: 2px; }
.hf__switch-label { font-size: var(--text-sm); font-weight: 560; color: var(--fg); }
.hf__switch-hint { font-size: var(--text-xs); color: var(--fg-subtle); }

.switch {
  position: relative;
  flex: none;
  width: 30px;
  height: 18px;
  border-radius: var(--radius-pill);
  background: var(--bg-active);
  box-shadow: inset 0 0 0 1px var(--line-strong);
  transition: background var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.switch__thumb {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--fg-muted);
  transition: translate var(--dur-med) var(--ease-out), background var(--dur-fast) var(--ease-out);
}
.switch[aria-checked='true'] { background: var(--paint-accent); box-shadow: inset 0 0 0 1px var(--accent); }
.switch[aria-checked='true'] .switch__thumb { translate: 12px 0; background: var(--accent-fg); }
.switch:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--radius-pill); }

.hf__error {
  display: flex;
  gap: var(--space-2);
  margin: var(--space-4) 0 0;
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  color: var(--ripe-error);
}
.hf__error :deep(svg) { width: 15px; height: 15px; margin-top: 2px; flex: none; }
.hf__error span { color: var(--fg); }
</style>
