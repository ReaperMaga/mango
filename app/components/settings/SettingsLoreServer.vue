<script setup lang="ts">
import { CircleAlert, CircleCheck, CircleDashed, Pencil, RefreshCw, Server, TriangleAlert, X } from 'lucide-vue-next'
import type { LoreServer, LoreServerCheck } from '~/types/ipc'
import { call } from '~/composables/useBackend'
import { useLore } from '~/stores/lore'
import { useEnvironments } from '~/stores/environments'
import LoreLoginJob from './LoreLoginJob.vue'
import SettingsLoreForm from './SettingsLoreForm.vue'

/**
 * One saved Lore server in Settings > Version control system > Lore: how it answered this computer (TCP, UDP, sign-in), signing in
 * and out through the CLI (in a terminal inside the row), and changing or removing the entry. One Mango set
 * up (in an environment, or on a machine) leads to its page in Environments, where it is updated and changed.
 */
const props = defineProps<{ server: LoreServer; cliInstalled: boolean }>()

const { t } = useI18n()
const lore = useLore()
const envs = useEnvironments()

const state = computed(() => lore.checkOf(props.server.url))
const check = computed<LoreServerCheck | null>(() => state.value?.check ?? null)
const checking = computed(() => !!state.value?.loading)
const place = computed(() => (props.server.origin ? envLabels(props.server.origin.hostId, props.server.origin.instance) : null))

type Tone = 'ok' | 'warn' | 'error' | 'idle' | 'checking'
/** What the row says: a tone (icon + colour), a word, and the detail after it. */
const status = computed<{ tone: Tone; word: string; detail: string | null }>(() => {
  const c = check.value
  if (!c) {
    if (state.value?.error) return { tone: 'error', word: t('lore.state.checkFailed'), detail: state.value.error }
    return { tone: 'checking', word: t('lore.state.checking'), detail: null }
  }
  switch (c.reach) {
    case 'noCli': return { tone: 'idle', word: t('lore.state.noCli'), detail: c.message }
    case 'udp': return { tone: 'warn', word: t('lore.state.udp'), detail: c.message }
    case 'error': return { tone: 'error', word: t('lore.state.error'), detail: c.message }
    case 'dns': case 'refused': case 'timeout': case 'notLore':
      return { tone: 'error', word: t('lore.state.unreachable'), detail: c.message }
  }
  if (c.auth === 'signedOut') return { tone: 'warn', word: t('lore.state.signInNeeded'), detail: null }
  const parts = [
    c.auth === 'signedIn' && c.user ? t('lore.state.signedInAs', { user: c.user }) : null,
    c.auth === 'notRequired' ? t('lore.state.noSignIn') : null,
    c.repositories ? t('lore.state.repos', { n: c.repositories.length }) : null,
    c.dataChecked ? null : t('lore.state.dataUnchecked'),
  ].filter(Boolean)
  return { tone: 'ok', word: t('lore.state.ready'), detail: parts.join(' · ') || null }
})
const canSignIn = computed(() => props.cliInstalled && check.value?.auth === 'signedOut')
const canSignOut = computed(() => props.cliInstalled && check.value?.auth === 'signedIn')

const root = ref<HTMLElement | null>(null)
const actionError = ref<string | null>(null)

async function recheck() {
  actionError.value = null
  await lore.check(props.server.url)
}

/* ---------- edit, remove ---------- */

const editing = ref(false)
const saving = ref(false)
const saveError = ref<string | null>(null)
const removing = ref(false)

async function startEdit() {
  saveError.value = null
  editing.value = true
}

async function save(name: string, url: string) {
  saving.value = true
  saveError.value = null
  try {
    const saved = await lore.upsert({ id: props.server.id, name, url, insideUrl: props.server.insideUrl, origin: props.server.origin })
    editing.value = false
    if (saved) void lore.check(saved.url)
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : String(e)
  } finally {
    saving.value = false
  }
}

async function remove() {
  if (removing.value) return
  removing.value = true
  actionError.value = null
  try {
    await lore.remove(props.server.id)
  } catch (e) {
    actionError.value = t('lore.servers.removeFailed', { name: props.server.name, message: e instanceof Error ? e.message : String(e) })
    removing.value = false
  }
}

/* ---------- sign in, sign out ---------- */

/** `lore login` runs in the row (`LoreLoginJob`), which closes itself once the server lets this computer in. */
const signingIn = ref(false)

function signIn() {
  actionError.value = null
  signingIn.value = true
}

async function signInClosed() {
  signingIn.value = false
  await nextTick()
  root.value?.querySelector<HTMLElement>('[data-land]')?.focus()
}

/* The New project dialog's "Sign in" lands here and starts it for this server. */
watch(() => lore.signInAsked, (url) => {
  if (!url || url !== props.server.url) return
  lore.signInAsked = null
  if (!signingIn.value) signIn()
}, { immediate: true })

/** Where Mango set it up: its page in Environments. */
function openOrigin() {
  const o = props.server.origin
  if (o) envs.openInstance(o.hostId, o.instance)
}

const signingOut = ref(false)
async function signOut() {
  if (signingOut.value) return
  signingOut.value = true
  actionError.value = null
  try {
    await call('lore_logout', { url: props.server.url })
    await lore.check(props.server.url)
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e)
    actionError.value = t('lore.servers.signOutFailed', { name: props.server.name, why: why.replace(/\.$/, '') })
  } finally {
    signingOut.value = false
  }
}

onMounted(() => { if (!state.value) void lore.check(props.server.url) })
</script>

<template>
  <li ref="root" class="srv" :class="`srv--${status.tone}`">
    <SettingsLoreForm
      v-if="editing"
      class="srv__form"
      :server="server"
      :list="lore.servers ?? []"
      :saving="saving"
      :error="saveError"
      @edit="saveError = null"
      @save="save"
      @cancel="editing = false"
    />
    <template v-else>
      <div class="srv__head">
        <span class="srv__lead" aria-hidden="true"><Server class="srv__mark" /></span>
        <h5 class="srv__name">{{ server.name }}</h5>
        <code class="srv__url selectable" :title="server.url">{{ server.url }}</code>
        <button
          v-if="place"
          type="button"
          class="srv__origin srv__origin--link"
          :title="server.insideUrl ? t('lore.servers.insideUrl', { url: server.insideUrl }) : t('lore.servers.openOrigin')"
          @click="openOrigin"
        >
          {{ t('lore.servers.setUpIn', { place: place.label }) }}
        </button>
        <span class="srv__grow" />
        <span class="srv__actions">
          <UiButton v-if="canSignIn" size="sm" :disabled="signingIn" data-land @click="signIn">{{ t('lore.servers.signIn') }}</UiButton>
          <UiButton v-if="canSignOut" size="sm" variant="ghost" :loading="signingOut" @click="signOut">{{ t('common.actions.signOut') }}</UiButton>
          <UiIconButton size="sm" :label="t('lore.servers.check', { name: server.name })" :disabled="checking" @click="recheck">
            <RefreshCw :class="{ 'is-turning': checking }" />
          </UiIconButton>
          <UiIconButton size="sm" :label="t('lore.servers.edit', { name: server.name })" @click="startEdit"><Pencil /></UiIconButton>
          <UiIconButton size="sm" :label="t('lore.servers.remove', { name: server.name })" :disabled="removing" @click="remove"><X /></UiIconButton>
        </span>
      </div>

      <p class="srv__state" role="status">
        <span class="srv__lead" aria-hidden="true">
          <span v-if="status.tone === 'checking'" class="ring" />
          <CircleCheck v-else-if="status.tone === 'ok'" class="srv__icon srv__icon--ok" />
          <CircleAlert v-else-if="status.tone === 'warn'" class="srv__icon srv__icon--warn" />
          <CircleDashed v-else-if="status.tone === 'idle'" class="srv__icon srv__icon--idle" />
          <TriangleAlert v-else class="srv__icon srv__icon--error" />
        </span>
        <span class="srv__word">{{ status.word }}</span>
        <span v-if="status.detail" class="srv__detail selectable">{{ status.detail }}</span>
      </p>
    </template>

    <p v-if="actionError" class="srv__error selectable" role="alert">{{ actionError }}</p>

    <LoreLoginJob v-if="signingIn" :url="server.url" :name="server.name" @close="signInClosed" />
  </li>
</template>

<style scoped>
.srv {
  padding: var(--space-2) 0;
  border-bottom: 1px solid var(--line-soft);
}
.srv__form { padding: var(--space-1) 0; }
.srv__lead {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 14px;
  height: 14px;
}
.srv__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 28px;
  min-width: 0;
}
.srv__mark { width: 14px; height: 14px; stroke-width: 1.75; color: var(--fg-subtle); }
.srv__name {
  margin: 0;
  flex: none;
  max-width: 30%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--fg);
}
.srv__url {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-xs);
  color: var(--fg-subtle);
}
.srv__origin {
  flex: none;
  font-size: var(--text-xs);
  color: var(--fg-subtle);
  white-space: nowrap;
}
.srv__origin--link {
  border-radius: var(--radius-xs);
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 2px;
  transition: color var(--dur-fast) var(--ease-out), text-decoration-color var(--dur-fast) var(--ease-out);
}
.srv__origin--link:hover { color: var(--fg-muted); text-decoration-color: currentColor; }
.srv__grow { flex: 1; }
.srv__actions { flex: none; display: inline-flex; align-items: center; gap: var(--space-1); }
.is-turning { animation: srv-turn 0.8s linear infinite; }
@keyframes srv-turn { to { transform: rotate(360deg); } }

.srv__state {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  min-height: 24px;
  margin: 0;
  min-width: 0;
  font-size: var(--text-sm);
}
.srv__state .srv__lead { align-self: flex-start; height: 20px; }
.srv__icon { width: 14px; height: 14px; stroke-width: 1.85; }
.srv__icon--ok { color: var(--ripe-queued); }
.srv__icon--warn { color: var(--ripe-waiting); }
.srv__icon--error { color: var(--ripe-error); }
.srv__icon--idle { color: var(--ripe-idle); }
.srv__word { flex: none; font-weight: 560; color: var(--fg-muted); }
.srv--ok .srv__word { color: var(--ripe-queued-fg); }
.srv--warn .srv__word { color: var(--ripe-waiting-fg); }
.srv--error .srv__word { color: var(--ripe-error-fg); }
.srv__detail {
  min-width: 0;
  font-size: var(--text-xs);
  color: var(--fg-muted);
  text-wrap: pretty;
}
.srv__error {
  margin: var(--space-1) 0 0 22px;
  font-size: var(--text-xs);
  color: var(--ripe-error-fg);
  text-wrap: pretty;
}

.ring {
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1.75px solid var(--fg-subtle);
  border-right-color: transparent;
  animation: srv-turn 0.7s linear infinite;
}
.ring--work { border-color: var(--ripe-running); border-right-color: transparent; }
</style>
