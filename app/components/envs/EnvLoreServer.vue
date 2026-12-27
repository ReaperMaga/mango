<script setup lang="ts">
import { Copy, Ellipsis, KeyRound, Pencil, PowerOff, RefreshCw, Unplug, UserPlus } from 'lucide-vue-next'
import type { LoreSignInAction } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { loreSignIn } from '~/composables/envActions'
import { instanceKey, useEnvironments } from '~/stores/environments'
import { useEnvJobs } from '~/stores/envJobs'
import { useLore } from '~/stores/lore'
import { copyText } from '~/utils/clipboard'
import { ALL_V4, LORE_PORT, defaultLoreAddress, validListenAddress, validPublishPort } from '~/utils/lorePublish'
import { type LoreSignInDraft, draftFrom, draftValid, firstUserOf, signInFrom, signInWays, validEmail } from '~/utils/loreSignIn'
import { SURFACE } from '~/utils/surface'
import EnvFact from './EnvFact.vue'
import EnvLoreJob from './EnvLoreJob.vue'
import EnvLorePublishFields from './EnvLorePublishFields.vue'
import LoreSignInFields from '~/components/settings/LoreSignInFields.vue'
import LoreLoginJob from '~/components/settings/LoreLoginJob.vue'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'

/**
 * The Lore server in an instance (the `lore-server` component), on its page (a settings group): whether it runs,
 * the URL the other environments on the same server use, and the one this computer and anyone
 * outside use once it is published (UDP and TCP, on an address of the Incus host the user picks),
 * with what a host firewall needs. "Use as Lore server" hands both URLs to the saved Lore servers
 * (`envs.useAsLoreServer`). A joined environment shows its state, without publishing.
 *
 * Once published it can require sign-in (`env_lore_auth`, `lore_auth.rs`): Dex and Caddy inside the
 * instance, ports 80 and 443 published beside it, and clients on `lores://<domain>`. Setting it up,
 * turning it off and each user change run as a job shown here, where passwords and the GitHub secret
 * are typed on the server. With sign-in on, the row also says whether this computer is signed in, and
 * "Sign in on this computer" saves the server (as "Use as Lore server") and runs `lore login` right here.
 */
const props = defineProps<{ hostId: string; instance: string; running: boolean }>()

const { t } = useI18n()
const envs = useEnvironments()
const loreServers = useLore()
const key = computed(() => instanceKey(props.hostId, props.instance))
const host = computed(() => envs.host(props.hostId))
const lore = computed(() => envs.lore[key.value] ?? null)
const loading = computed(() => !!envs.loadingLore[key.value])
const readError = computed(() => envs.loreErrors[key.value] ?? null)
const published = computed(() => lore.value?.published ?? null)

function load(force = false) {
  if (!props.running) return
  if (force || (!lore.value && !loading.value)) envs.refreshLore(props.hostId, props.instance)
}
watch(() => props.running, (r) => { if (r) load(true) })
onMounted(() => load())
onActivated(() => load(true))

/* ---------- publish / stop ---------- */

const editing = ref(false)
const address = ref('')
const port = ref(String(LORE_PORT))
const touched = ref(false)
const busy = ref<'publish' | 'unpublish' | null>(null)
const actionError = ref<string | null>(null)
/** Which action `actionError` is about. */
const failed = ref<'publish' | 'unpublish'>('publish')

function startEdit() {
  const l = lore.value
  const p = l?.published
  address.value = p ? p.address.replace(/^\[(.*)\]$/, '$1') : defaultLoreAddress(l?.addresses ?? [])
  port.value = String(p?.port ?? LORE_PORT)
  touched.value = false
  actionError.value = null
  editing.value = true
}

async function publish() {
  touched.value = true
  if (!validListenAddress(address.value) || !validPublishPort(port.value) || busy.value) return
  busy.value = 'publish'
  actionError.value = null
  try {
    await envs.publishLore(props.hostId, props.instance, address.value.trim(), Number(port.value.trim()))
    editing.value = false
  } catch (e) {
    actionError.value = (e instanceof Error ? e.message : String(e)).replace(/\.$/, '')
    failed.value = busy.value ?? 'publish'
  } finally {
    busy.value = null
  }
}

async function unpublish() {
  busy.value = 'unpublish'
  actionError.value = null
  try {
    await envs.unpublishLore(props.hostId, props.instance)
  } catch (e) {
    actionError.value = (e instanceof Error ? e.message : String(e)).replace(/\.$/, '')
    failed.value = busy.value ?? 'publish'
  } finally {
    busy.value = null
  }
}

/* ---------- hand it over ---------- */

const using = ref(false)
const useError = ref<string | null>(null)
/** Saves it as a Lore server; `show` moves on to Settings > Version control > Lore. Answers the saved entry. */
async function use(show = true) {
  const l = lore.value
  if (!l || !host.value) return null
  using.value = true
  useError.value = null
  try {
    // With sign-in, every client uses the domain (the CLI only sends its token to the host the token names).
    return await envs.useAsLoreServer({
      name: t('envs.lore.entryName', { instance: props.instance, host: host.value.name }),
      url: l.published?.url ?? null,
      insideUrl: l.auth?.on ? null : l.insideUrl ?? l.insideIpUrl,
      origin: { hostId: props.hostId, instance: props.instance },
    }, show)
  } catch (e) {
    useError.value = e instanceof Error ? e.message : String(e)
    return null
  } finally {
    using.value = false
  }
}

const where = computed(() => {
  const p = published.value
  if (!p) return ''
  const all = p.address === ALL_V4 || p.address === '[::]'
  return t('envs.lore.publishedAt', { port: p.port, address: all ? t('envs.lore.allAddresses') : p.address })
})
const canPublish = computed(() => !!lore.value && !lore.value.publishNote)

/* ---------- sign-in ---------- */

const auth = computed(() => lore.value?.auth ?? null)
const signedIn = computed(() => !!auth.value?.on)
const ways = computed(() => (auth.value
  ? signInWays(auth.value, { passwords: t('lore.signIn.waysPasswords'), github: t('lore.signIn.waysGithub') })
  : ''))

type SignInForm = 'setup' | 'user' | null
const signInForm = ref<SignInForm>(null)
const draft = ref<LoreSignInDraft>(draftFrom(null))
const draftTouched = ref(false)
const email = ref('')
const emailTouched = ref(false)

function startSignIn() {
  draft.value = draftFrom(auth.value)
  draftTouched.value = false
  signInForm.value = 'setup'
  editing.value = false
}
function startUser() {
  email.value = ''
  emailTouched.value = false
  signInForm.value = 'user'
}

const jobs = useEnvJobs()
const jobRunning = computed(() => !!jobs.running(key.value, 'lore'))
function run(action: LoreSignInAction, who: string | null = null) {
  if (jobRunning.value) return
  // After a setup or turning it off, the saved entry follows the new address; the page stays, where signing in comes next.
  void loreSignIn({ hostId: props.hostId, instance: props.instance }, action, { signIn: action === 'setup' ? signInFrom(draft.value) : null, email: who, saved: () => (SURFACE.loreClient ? use(false) : null) })
  signInForm.value = null
}

function submitSignIn() {
  draftTouched.value = true
  if (!draftValid(draft.value)) return
  run('setup', firstUserOf(draft.value))
}
function submitUser() {
  emailTouched.value = true
  if (!validEmail(email.value)) return
  run('user-add', email.value.trim().toLowerCase())
}

/* ---------- this computer's sign-in ---------- */

/** The address this computer signs in to: the published one, once sign-in is on. */
const hereUrl = computed(() => (SURFACE.loreClient && signedIn.value ? published.value?.url ?? null : null))
const hereState = computed(() => (hereUrl.value ? loreServers.checkOf(hereUrl.value) : null))
watch(hereUrl, (url) => { if (url && !loreServers.checkOf(url)) void loreServers.check(url) }, { immediate: true })
/** What the row says about this computer, and whether it offers to sign in. */
const here = computed<{ text: string; wait: boolean; signIn: boolean } | null>(() => {
  const s = hereState.value
  if (!hereUrl.value || !s) return null
  const c = s.check
  if (!c) {
    if (s.loading) return { text: t('lore.signIn.hereChecking'), wait: false, signIn: false }
    return s.error ? { text: t('lore.signIn.hereUnreachable', { message: s.error }), wait: true, signIn: false } : null
  }
  if (c.auth === 'signedIn') return { text: c.user ? t('lore.signIn.hereSignedInAs', { user: c.user }) : t('lore.signIn.hereSignedIn'), wait: false, signIn: false }
  if (c.auth === 'signedOut') return { text: t('lore.signIn.hereSignedOut'), wait: true, signIn: true }
  if (c.reach === 'noCli') return { text: t('lore.signIn.hereNoCli'), wait: true, signIn: false }
  if (c.reach !== 'ok') return { text: t('lore.signIn.hereUnreachable', { message: c.message ?? t('lore.state.unreachable') }), wait: true, signIn: false }
  return null
})
/** The saved entry `lore login` runs for, while it runs. */
const login = ref<{ url: string; name: string } | null>(null)
async function signInHere() {
  if (login.value) return
  const saved = await use(false)
  if (saved) login.value = { url: saved.url, name: saved.name }
}
/** The address ports 80 and 443 are published at, as people read it. */
const webAddress = computed(() => {
  const p = published.value
  if (!p) return ''
  return p.address === ALL_V4 || p.address === '[::]' ? t('envs.lore.allAddresses') : p.address
})
const emailError = computed(() => (emailTouched.value && !validEmail(email.value) ? t('lore.signIn.emailBad') : null))
/** What sign-in offers besides signing this computer in: a menu, so the row stays one line. */
const signInItems = computed<MenuItem[]>(() => {
  const a = auth.value
  const off = !props.running || jobRunning.value
  return [
    ...(a?.passwords ? [{ label: t('lore.signIn.addUser'), icon: UserPlus, disabled: off, onSelect: startUser }] : []),
    ...(a?.github ? [{ label: t('lore.signIn.newSecret'), icon: KeyRound, disabled: off, onSelect: () => run('github-secret') }] : []),
    { label: t('lore.signIn.change'), icon: Pencil, disabled: off, onSelect: startSignIn },
    { label: t('lore.signIn.turnOff'), icon: PowerOff, danger: true, divider: true, disabled: off, onSelect: () => run('off') },
  ]
})
/** What the server page's heading leaves to its menu. */
const moreItems = computed<MenuItem[]>(() => [
  { label: t('envs.common.checkAgain'), icon: RefreshCw, disabled: !props.running || loading.value, onSelect: () => load(true) },
  ...(published.value && canPublish.value ? [{ label: t('envs.lore.unpublish'), icon: Unplug, danger: true, divider: true, disabled: !!busy.value || jobRunning.value, onSelect: unpublish }] : []),
])
const insideUrl = computed(() => lore.value?.insideUrl ?? lore.value?.insideIpUrl ?? null)

/** Everything there is to say about where it is published, one thing a line. */
const outsideLines = computed(() => {
  const p = published.value
  const l = lore.value
  if (!l) return []
  return [
    p && { text: p.reachable === true ? `${where.value}. ${t('envs.lore.reachable')}.` : `${where.value}.` },
    p?.reachable === false && { text: t('envs.lore.unreachable'), wait: true },
    p && !p.complete && { text: t('envs.lore.incomplete'), wait: true },
    p?.urlNote && { text: p.urlNote },
    l.publishNote && { text: l.publishNote },
    p && !l.firewall && { text: t('envs.lore.cloud', { port: p.port }) },
  ].filter((x): x is { text: string; wait?: boolean } => !!x)
})
const signInLines = computed(() => {
  const a = auth.value
  const l = lore.value
  if (!l) return []
  if (!signedIn.value || !a) return !published.value && !l.publishNote ? [{ text: t('lore.signIn.needsPublish') }] : []
  return [
    here.value && { text: here.value.text, wait: here.value.wait },
    !a.certificate && { text: t('lore.signIn.noCert', { domain: a.domain }), wait: true },
    a.github && !a.githubSecret && { text: t('lore.signIn.noSecret'), wait: true },
    a.passwords && !a.users.length && { text: t('lore.signIn.noUsers') },
  ].filter((x): x is { text: string; wait?: boolean } => !!x)
})

const outsideAddress = computed(() => {
  const p = published.value
  if (!p) return null
  if (p.address !== ALL_V4 && p.address !== '[::]') return p.address
  return lore.value?.addresses.find(a => a.kind === 'public')?.address ?? null
})
</script>

<template>
  <SettingsGroup :title="t('envs.lore.title')">
    <template #actions>
      <UiButton v-if="SURFACE.loreClient" variant="ghost" size="sm" :disabled="!lore?.installed || using" :loading="using" :title="t('envs.lore.useTitle')" @click="use()">{{ t('envs.lore.use') }}</UiButton>
      <UiMenu :items="moreItems" placement="bottom-end" :width="220" :label="t('envs.machine.loreMore')">
        <template #default="{ toggle, open }">
          <UiIconButton class="ls__menu" size="sm" :label="t('envs.machine.loreMore')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><Ellipsis /></UiIconButton>
        </template>
      </UiMenu>
    </template>

    <EnvFact v-if="!lore" :label="t('envs.lore.state')" :value="readError ? t('envs.lore.readFailed') : running ? t('envs.state.checking') : t('envs.lore.startToSee')">
      <template v-if="readError" #below><p class="ls__line is-fail selectable" role="alert">{{ readError }}</p></template>
    </EnvFact>

    <template v-else>
      <EnvFact :label="t('envs.lore.state')" :value="lore.version ? `Lore ${lore.version}` : ''">
        <template #end>
          <UiStatus :tone="lore.running ? 'good' : lore.installed ? 'warn' : 'idle'">{{ lore.running ? t('envs.lore.running') : lore.installed ? t('envs.lore.stopped') : t('envs.lore.notInstalled') }}</UiStatus>
        </template>
        <template v-if="lore.installed && !lore.running" #below><p class="ls__line">{{ t('envs.lore.stoppedHint') }}</p></template>
      </EnvFact>

      <!-- from the other environments on the same server -->
      <EnvFact :label="t('envs.lore.inside')" :value="signedIn ? t('lore.signIn.insideSame') : insideUrl ?? '–'">
        <template v-if="insideUrl && !signedIn" #end>
          <UiIconButton size="sm" :label="t('envs.lore.copy', { what: insideUrl })" @click="copyText(insideUrl)"><Copy /></UiIconButton>
        </template>
        <template v-if="!signedIn && lore.insideUrl && lore.insideIpUrl" #below><p class="ls__line selectable">{{ t('envs.lore.insideIp', { url: lore.insideIpUrl }) }}</p></template>
      </EnvFact>

      <!-- from this computer and elsewhere: published on the Incus host -->
      <EnvFact :label="t('envs.lore.outside')" :value="published ? published.url ?? where : t('envs.lore.notPublished', { host: host?.name ?? '' })">
        <template #end>
          <UiIconButton v-if="published?.url" size="sm" :label="t('envs.lore.copy', { what: published.url })" @click="copyText(published.url)"><Copy /></UiIconButton>
          <UiButton v-if="!lore.publishNote && !editing" variant="ghost" size="sm" :disabled="!running || !!busy || jobRunning" @click="startEdit">{{ published ? t('envs.lore.change') : t('envs.lore.publish') }}</UiButton>
        </template>
        <template #below>
          <form v-if="editing && canPublish" class="ls__form" novalidate @submit.prevent="publish">
            <EnvLorePublishFields v-model:address="address" v-model:port="port" id-prefix="lore-pub" :addresses="lore.addresses" :touched="touched" />
            <p class="ls__hint">{{ t('envs.create.publishHint', { host: host?.name ?? '' }) }} {{ t('envs.lore.cloud', { port: port || LORE_PORT }) }}</p>
            <span class="ls__acts">
              <UiButton variant="ghost" :disabled="!!busy" @click="editing = false">{{ t('common.actions.cancel') }}</UiButton>
              <UiButton variant="primary" type="submit" :loading="busy === 'publish'">{{ t('envs.lore.publishAction') }}</UiButton>
            </span>
          </form>
          <template v-else>
            <p v-for="l in outsideLines" :key="l.text" class="ls__line selectable" :class="{ 'is-wait': l.wait }">{{ l.text }}</p>
            <template v-if="published && lore.firewall">
              <p class="ls__line">{{ t(`envs.lore.firewall.${lore.firewall.kind}`, { host: host?.name ?? '', port: published.port }) }}</p>
              <div v-for="c in lore.firewall.commands" :key="c" class="m-box is-mono ls__cmd">
                <code class="m-box__v selectable">{{ c }}</code>
                <UiIconButton size="sm" :label="t('envs.lore.copy', { what: c })" @click="copyText(c)"><Copy /></UiIconButton>
              </div>
            </template>
          </template>
          <p v-if="actionError" class="ls__line is-fail selectable" role="alert">{{ failed === 'unpublish' ? t('envs.lore.unpublishFailed') : t('envs.lore.publishFailed') }} {{ actionError }}.</p>
        </template>
      </EnvFact>

      <!-- who may use it, and this computer's own sign-in -->
      <EnvFact v-if="lore.installed" :label="t('lore.signIn.title')" :value="signedIn ? t('lore.signIn.onText', { ways }) : auth ? t('lore.signIn.offBefore') : t('lore.signIn.offText')">
        <template v-if="!lore.publishNote && published && !signInForm" #end>
          <template v-if="signedIn && auth">
            <UiButton v-if="here?.signIn" size="sm" :loading="using" :disabled="!!login || jobRunning" @click="signInHere">{{ t('lore.signIn.signInHere') }}</UiButton>
            <UiMenu :items="signInItems" placement="bottom-end" :width="220" :label="t('envs.lore.signInMore')">
              <template #default="{ toggle, open }">
                <UiIconButton class="ls__menu" size="sm" :label="t('envs.lore.signInMore')" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><Ellipsis /></UiIconButton>
              </template>
            </UiMenu>
          </template>
          <UiButton v-else variant="ghost" size="sm" :disabled="!running || jobRunning || !!busy" @click="startSignIn">{{ t('lore.signIn.turnOn') }}</UiButton>
        </template>
        <template #below>
          <p v-for="l in signInLines" :key="l.text" class="ls__line selectable" :class="{ 'is-wait': l.wait }">{{ l.text }}</p>
          <form v-if="signInForm === 'setup'" class="ls__form" novalidate @submit.prevent="submitSignIn">
            <LoreSignInFields v-model="draft" id-prefix="lore-auth" :touched="draftTouched" :address="outsideAddress" :first-user="!signedIn || !auth?.users.length" />
            <p class="ls__hint">{{ t('lore.signIn.requireHint') }} {{ t('lore.signIn.portsHint', { address: webAddress, host: host?.name ?? '' }) }}</p>
            <span class="ls__acts">
              <UiButton variant="ghost" @click="signInForm = null">{{ t('common.actions.cancel') }}</UiButton>
              <UiButton variant="primary" type="submit">{{ signedIn ? t('lore.signIn.changeAction') : t('lore.signIn.turnOnAction') }}</UiButton>
            </span>
          </form>
          <form v-else-if="signInForm === 'user'" class="ls__form" novalidate @submit.prevent="submitUser">
            <UiField :label="t('lore.signIn.email')" for="lore-auth-email" :error="emailError" :hint="t('lore.signIn.firstUserHint')">
              <UiInput id="lore-auth-email" v-model="email" type="email" placeholder="you@example.com" :invalid="!!emailError" autocomplete="off" spellcheck="false" />
            </UiField>
            <span class="ls__acts">
              <UiButton variant="ghost" @click="signInForm = null">{{ t('common.actions.cancel') }}</UiButton>
              <UiButton variant="primary" type="submit">{{ t('lore.signIn.add') }}</UiButton>
            </span>
          </form>
        </template>
      </EnvFact>
      <template v-if="signedIn && auth?.passwords">
        <EnvFact v-for="u in auth.users" :key="u" :label="u" :value="t('lore.signIn.withPassword')">
          <template #end>
            <UiButton variant="ghost" size="sm" :aria-label="t('lore.signIn.removeUser', { email: u })" :disabled="!running || jobRunning || !!lore.publishNote" @click="run('user-remove', u)">{{ t('lore.signIn.remove') }}</UiButton>
          </template>
        </EnvFact>
      </template>

      <EnvLoreJob :place="key" />
      <LoreLoginJob v-if="login" :url="login.url" :name="login.name" @close="login = null" />
      <p v-if="useError" class="ls__line is-fail selectable" role="alert">{{ t('envs.lore.useFailed') }} {{ useError }}</p>
    </template>
  </SettingsGroup>
</template>

<style scoped>
.ls__menu { margin-right: -6px; }
/* What there is to say about a row, under its value. */
.ls__line { margin: 0; padding: 0 24px 4px 208px; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); text-wrap: pretty; overflow-wrap: anywhere; }
.ls__line.is-wait { color: var(--ripe-waiting-fg); }
.ls__line.is-fail { color: var(--ripe-error-fg); }
.ls__cmd { width: auto; margin: 0 24px 8px 208px; }
.ls__form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 4px 24px 16px; }
.ls__acts { display: flex; justify-content: flex-end; gap: 8px; }
.ls__hint { margin: 0; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); text-wrap: pretty; }
</style>
