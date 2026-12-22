<script setup lang="ts">
import { Check, Copy } from 'lucide-vue-next'
import { copyText } from '~/utils/clipboard'
import { type LoreSignInDraft, MAX_ORGS, draftProblems, githubCallback, sslipName } from '~/utils/loreSignIn'

/**
 * A Lore server's sign-in as a form (`utils/loreSignIn.ts` checks it as the backend does): the domain
 * that points at the server, who may sign in (password users, members of GitHub organisations), the
 * GitHub OAuth app's client ID and callback URL, and optionally a first password user. Used by
 * Settings > Version control > Lore > Set up a server and by an environment's Lore server. The secret and passwords
 * are never fields: the terminal on the server asks for them.
 */
const props = defineProps<{
  idPrefix: string
  /** Show what is wrong (after a first try). */
  touched?: boolean
  /** Where the server listens: a public IPv4 address gets an sslip.io name offered. */
  address?: string | null
  /** Offer a first password user (a new sign-in). */
  firstUser?: boolean
}>()
const draft = defineModel<LoreSignInDraft>({ required: true })

const { t } = useI18n()
const problems = computed(() => draftProblems(draft.value))

const domainError = computed(() => {
  const d = props.touched ? problems.value.domain : null
  return d ? t(d === 'missing' ? 'lore.signIn.domainMissing' : 'lore.signIn.domainBad') : null
})
const clientIdError = computed(() => {
  const c = props.touched ? problems.value.clientId : null
  return c ? t(c === 'missing' ? 'lore.signIn.clientIdMissing' : 'lore.signIn.clientIdBad') : null
})
const orgsError = computed(() => {
  const o = props.touched ? problems.value.orgs : null
  if (!o) return null
  return o === 'missing' ? t('lore.signIn.orgsMissing') : o === 'bad' ? t('lore.signIn.orgsBad') : t('lore.signIn.orgsMany', { max: MAX_ORGS })
})
const firstUserError = computed(() => (props.touched && problems.value.firstUser ? t('lore.signIn.emailBad') : null))

const sslip = computed(() => (props.address ? sslipName(props.address) : null))
const callback = computed(() => githubCallback(draft.value.domain))

// The parent's value comes back on its next render: several changes in one tick (a paste, then a
// click) build on the last one sent, not on the value still shown.
let latest = draft.value
watch(draft, (v) => { latest = v })
function set<K extends keyof LoreSignInDraft>(k: K, v: LoreSignInDraft[K]) {
  latest = { ...latest, [k]: v }
  draft.value = latest
}

const copied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
async function copyCallback() {
  if (!(await copyText(callback.value))) return
  copied.value = true
  clearTimeout(timer)
  timer = setTimeout(() => { copied.value = false }, 1600)
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="lsf">
    <div>
      <UiField :label="t('lore.signIn.domain')" :for="`${idPrefix}-domain`" :error="domainError" :hint="t('lore.signIn.domainHint')">
        <UiInput :id="`${idPrefix}-domain`" :model-value="draft.domain" mono placeholder="lore.example.com" autocapitalize="off" :invalid="!!domainError" @update:model-value="set('domain', String($event))" />
      </UiField>
      <p v-if="sslip && draft.domain.trim() !== sslip" class="lsf__hint">
        {{ t('lore.signIn.sslipHint', { name: sslip, address }) }}
        <button type="button" class="link" @click="set('domain', sslip)">{{ t('lore.signIn.useSslip', { name: sslip }) }}</button>
      </p>
    </div>

    <fieldset class="lsf__who" :aria-describedby="touched && problems.pick ? `${idPrefix}-pick` : undefined">
      <legend>{{ t('lore.signIn.who') }}</legend>
      <UiCheckbox :model-value="draft.passwords" :label="t('lore.signIn.passwords')" :hint="t('lore.signIn.passwordsHint')" @update:model-value="set('passwords', $event)" />
      <UiField
        v-if="draft.passwords && firstUser"
        class="lsf__inner"
        :label="t('lore.signIn.firstUser')"
        :for="`${idPrefix}-first`"
        :error="firstUserError"
        :hint="t('lore.signIn.firstUserHint')"
      >
        <UiInput :id="`${idPrefix}-first`" :model-value="draft.firstUser" type="email" placeholder="you@example.com" :invalid="!!firstUserError" @update:model-value="set('firstUser', String($event))" />
      </UiField>
      <UiCheckbox :model-value="draft.github" :label="t('lore.signIn.github')" :hint="t('lore.signIn.githubHint')" @update:model-value="set('github', $event)" />
      <div v-if="draft.github" class="lsf__inner lsf__gh">
        <UiField :label="t('lore.signIn.orgs')" :for="`${idPrefix}-orgs`" :error="orgsError">
          <UiInput :id="`${idPrefix}-orgs`" :model-value="draft.orgs" placeholder="fruit-co" :invalid="!!orgsError" @update:model-value="set('orgs', String($event))" />
        </UiField>
        <UiField :label="t('lore.signIn.clientId')" :for="`${idPrefix}-client`" :error="clientIdError">
          <UiInput :id="`${idPrefix}-client`" :model-value="draft.clientId" mono placeholder="Ov23li…" :invalid="!!clientIdError" @update:model-value="set('clientId', String($event))" />
        </UiField>
        <UiField class="is-wide" :label="t('lore.signIn.callback')" :hint="t('lore.signIn.githubApp')">
          <span class="m-box is-mono">
            <span class="m-box__v selectable" :title="callback">{{ callback }}</span>
            <UiIconButton :label="t('envs.lore.copy', { what: callback })" size="sm" @click="copyCallback"><Check v-if="copied" /><Copy v-else /></UiIconButton>
          </span>
        </UiField>
      </div>
      <p v-if="touched && problems.pick" :id="`${idPrefix}-pick`" class="lsf__hint is-bad" role="alert">{{ t('lore.signIn.pickOne') }}</p>
    </fieldset>
  </div>
</template>

<style scoped>
.lsf { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.lsf__hint { margin: 4px 0 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); text-wrap: pretty; }
.lsf__hint.is-bad { color: var(--ripe-error-fg); }
.lsf__who { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; min-width: 0; margin: 0; padding: 0; border: 0; }
.lsf__who legend { float: left; width: 100%; padding: 0; }
/* Under its option, on the option's text (the 16px box and its gap). */
.lsf__inner { margin-left: 24px; }
.lsf__gh { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; }
.is-wide { grid-column: 1 / -1; }
.link { font: inherit; color: var(--fg); border-radius: var(--radius-xs); text-decoration: underline; text-underline-offset: 3px; }
</style>
