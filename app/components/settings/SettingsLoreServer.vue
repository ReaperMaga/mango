<script setup lang="ts">
import { Ellipsis, Pencil, RefreshCw, Server, Trash2, LogOut } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import type { LoreServer, LoreServerCheck } from '~/types/ipc'
import { call } from '~/composables/useBackend'
import { useLore } from '~/stores/lore'
import { useEnvironments } from '~/stores/environments'
import LoreLoginJob from './LoreLoginJob.vue'
import SettingsItem from './SettingsItem.vue'
import SettingsStatus from './SettingsStatus.vue'
import SettingsLoreForm from './SettingsLoreForm.vue'

/**
 * One saved Lore server in Settings > Version control > Lore: how it answered this computer (TCP, UDP,
 * sign-in), signing in and out through the CLI (in a terminal under the row), and changing or removing the
 * entry. One Mango set up (in an environment, or on a machine) links to its page in Environments, where it is
 * updated and changed.
 */
const props = defineProps<{ server: LoreServer; cliInstalled: boolean }>()

const { t } = useI18n()
const lore = useLore()
const envs = useEnvironments()

const state = computed(() => lore.checkOf(props.server.url))
const check = computed<LoreServerCheck | null>(() => state.value?.check ?? null)
const checking = computed(() => !!state.value?.loading)
const place = computed(() => (props.server.origin ? envLabels(props.server.origin.hostId, props.server.origin.instance) : null))

type Tone = 'good' | 'warn' | 'bad' | 'idle' | 'busy'
/** What the row says: a tone and a word at its right, and the details under its name. */
const status = computed<{ tone: Tone; word: string; details: string[] }>(() => {
  const c = check.value
  if (!c) {
    if (state.value?.error && !checking.value) return { tone: 'bad', word: t('lore.state.checkFailed'), details: [state.value.error] }
    return { tone: 'busy', word: t('lore.state.checking'), details: [] }
  }
  const said = (tone: Tone, word: string, details: Array<string | null | false>) => ({
    tone: checking.value ? 'busy' as const : tone,
    word: checking.value ? t('lore.state.checking') : word,
    details: details.filter((d): d is string => !!d),
  })
  switch (c.reach) {
    case 'noCli': return said('idle', t('lore.state.noCli'), [c.message])
    case 'udp': return said('warn', t('lore.state.udp'), [c.message])
    case 'error': return said('bad', t('lore.state.error'), [c.message])
    case 'dns': case 'refused': case 'timeout': case 'notLore':
      return said('bad', t('lore.state.unreachable'), [c.message])
  }
  if (c.auth === 'signedOut') return said('warn', t('lore.state.signInNeeded'), [])
  return said('good', t('lore.state.ready'), [
    c.auth === 'signedIn' && c.user ? t('lore.state.signedInAs', { user: c.user }) : null,
    c.auth === 'notRequired' ? t('lore.state.noSignIn') : null,
    c.repositories ? t('lore.state.repos', { n: c.repositories.length }) : null,
    c.dataChecked ? null : t('lore.state.dataUnchecked'),
  ])
})
const canSignIn = computed(() => props.cliInstalled && check.value?.auth === 'signedOut')
const canSignOut = computed(() => props.cliInstalled && check.value?.auth === 'signedIn')

const item = ref<{ $el: HTMLElement } | null>(null)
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

function startEdit() {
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

/** `lore login` runs under the row (`LoreLoginJob`), which closes itself once the server lets this computer in. */
const signingIn = ref(false)

function signIn() {
  actionError.value = null
  signingIn.value = true
}

async function signInClosed() {
  signingIn.value = false
  await nextTick()
  item.value?.$el.querySelector<HTMLElement>('[data-land]')?.focus()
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

const moreItems = computed<MenuItem[]>(() => [
  { label: t('lore.servers.check'), icon: RefreshCw, disabled: checking.value, onSelect: () => void recheck() },
  ...(canSignOut.value ? [{ label: t('common.actions.signOut'), icon: LogOut, disabled: signingOut.value, onSelect: () => void signOut() }] : []),
  { label: t('lore.servers.edit'), icon: Pencil, disabled: editing.value, onSelect: startEdit },
  { label: t('lore.servers.remove'), icon: Trash2, danger: true, divider: true, disabled: removing.value, onSelect: () => void remove() },
])

onMounted(() => { if (!state.value) void lore.check(props.server.url) })
</script>

<template>
  <SettingsItem ref="item" :name="server.name" :meta="[server.url, ...status.details]">
    <template #icon><Server /></template>
    <template #meta>
      <code class="url selectable">{{ server.url }}</code>
      <span v-for="(d, i) in status.details" :key="i" class="selectable">{{ d }}</span>
      <button
        v-if="place"
        type="button"
        class="origin"
        :title="server.insideUrl ? t('lore.servers.insideUrl', { url: server.insideUrl }) : t('lore.servers.openOrigin')"
        @click="openOrigin"
      >
        {{ t('lore.servers.setUpIn', { place: place.label }) }}
      </button>
    </template>

    <SettingsStatus :tone="status.tone" role="status">{{ status.word }}</SettingsStatus>
    <UiButton v-if="canSignIn && !signingIn" size="sm" data-land @click="signIn">{{ t('lore.servers.signIn') }}</UiButton>
    <UiMenu :items="moreItems" placement="bottom-end" :width="200" :label="t('lore.servers.more', { name: server.name })">
      <template #default="{ toggle, open }">
        <UiIconButton
          size="sm"
          data-land
          :label="t('lore.servers.more', { name: server.name })"
          :active="open"
          aria-haspopup="menu"
          :aria-expanded="open"
          @click="toggle"
        ><Ellipsis /></UiIconButton>
      </template>
    </UiMenu>

    <template v-if="editing || actionError || signingIn" #below>
      <div class="below">
        <SettingsLoreForm
          v-if="editing"
          :server="server"
          :list="lore.servers ?? []"
          :saving="saving"
          :error="saveError"
          @edit="saveError = null"
          @save="save"
          @cancel="editing = false"
        />
        <p v-if="actionError" class="err selectable" role="alert">{{ actionError }}</p>
        <LoreLoginJob v-if="signingIn" :url="server.url" :name="server.name" @close="signInClosed" />
      </div>
    </template>
  </SettingsItem>
</template>

<style scoped>
.url { font-size: 11px; color: var(--fg-subtle); overflow-wrap: anywhere; }
.origin {
  font: inherit;
  color: var(--fg-subtle);
  border-radius: var(--radius-xs);
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 2px;
  transition: color var(--dur-fast) var(--ease-out), text-decoration-color var(--dur-fast) var(--ease-out);
}
.origin:hover { color: var(--fg-muted); text-decoration-color: currentColor; }
.below { display: grid; gap: var(--space-2); }
.below :deep(.job) { margin: 0; }
.err { margin: 0; font-size: var(--text-xs); color: var(--ripe-error-fg); text-wrap: pretty; }
</style>
