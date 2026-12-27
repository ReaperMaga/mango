<script setup lang="ts">
import { api, ApiError } from '@/api/http'
import { leaveTo } from '@/api/leave'
import { reason } from '@/api/errors'
import type { Account, InviteLook } from '@/api/types'
import { useSession } from '@/stores/session'
import { cap } from '@/utils/account'

/** An invite's link: `/invite#<token>`. The token stays behind the #, so it reaches no server log. */
definePageMeta({ layout: 'plain', open: true })
const { t } = useI18n()
useTitle(() => t('dashboard.invite.title'))
const session = useSession()
const route = useRoute()
const token = computed(() => route.hash.slice(1))

const look = ref<InviteLook | null>(null)
const bad = ref(false)
const lookError = ref<string | null>(null)
async function read() {
  look.value = null
  bad.value = false
  lookError.value = null
  if (session.me) return
  if (!token.value) { bad.value = true; return }
  try {
    look.value = await api<InviteLook>('POST', '/api/invites/look', { token: token.value })
  } catch (e) {
    if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429) bad.value = true
    else lookError.value = reason(e)
  }
}
watch([token, () => session.back, () => session.me?.id], read, { immediate: true })

const account = useNewAccount()
const { busy, error, run } = useDo()
const who = () => ({ token: token.value, handle: account.handle, name: account.name.trim() })
async function submit() {
  if (!account.check(true)) return
  if (await run('accept', async () => {
    const { me } = await api<{ me: Account }>('POST', '/api/invites/accept', { ...who(), password: account.password })
    session.entered(me)
  })) await navigateTo('/', { replace: true })
}
async function github() {
  if (!account.check(false)) return
  await run('github', async () => leaveTo((await api<{ url: string }>('POST', '/api/auth/github/invite', who())).url))
}
const signOut = () => run('out', () => session.signOut())
</script>

<template>
  <PlainPage v-if="session.me" :title="t('dashboard.invite.title')" :text="t('dashboard.invite.signedInAs', { name: session.me.name })" @submit="signOut">
    <FormError :text="error" />
    <UiButton type="submit" block :loading="!!busy">{{ t('dashboard.nav.signOut') }}</UiButton>
    <NuxtLink to="/" class="btn btn--ghost btn--md btn--block">{{ t('dashboard.state.toOverview') }}</NuxtLink>
  </PlainPage>
  <PlainPage v-else-if="bad" :title="t('dashboard.invite.badTitle')" :text="t('dashboard.invite.badText')">
    <NuxtLink to="/login" class="btn btn--secondary btn--md btn--block">{{ t('dashboard.invite.toLogin') }}</NuxtLink>
  </PlainPage>
  <PlainPage v-else-if="lookError" :title="t('dashboard.state.loadFailed')" :text="lookError" @submit="read">
    <UiButton type="submit" block>{{ t('common.actions.retry') }}</UiButton>
  </PlainPage>
  <PlainPage v-else-if="!look" :title="t('dashboard.invite.title')" :text="t('dashboard.invite.checking')" />
  <PlainPage v-else :title="t('dashboard.invite.title')" :text="t('dashboard.invite.text', { host: session.host, role: t(`dashboard.roles.as${cap(look.role)}`) })" @submit="submit">
    <NameFields :account="account" />
    <template v-if="session.state?.github">
      <div>
        <UiButton block :loading="busy === 'github'" :disabled="!!busy" aria-describedby="gh-hint" @click="github"><GithubMark />{{ t('dashboard.invite.github') }}</UiButton>
        <p id="gh-hint" class="iv__h">{{ t('dashboard.invite.githubHint') }}</p>
      </div>
      <OrLine :text="t('dashboard.invite.or')" />
    </template>
    <UiField :label="t('dashboard.fields.password')" for="password" :hint="t('dashboard.fields.passwordHint')" :error="account.passwordError">
      <UiInput id="password" v-model="account.password" type="password" autocomplete="new-password" :invalid="!!account.passwordError" />
    </UiField>
    <FormError :text="error" />
    <UiButton type="submit" variant="primary" block :loading="busy === 'accept'" :disabled="!!busy">{{ t('dashboard.invite.action') }}</UiButton>
  </PlainPage>
</template>

<style scoped>
.iv__h { margin: 4px 0 0; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); text-wrap: pretty; }
</style>
