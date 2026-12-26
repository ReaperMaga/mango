<script setup lang="ts">
import { api, ApiError } from '@/api/http'
import { reason } from '@/api/errors'
import type { Account, Joining } from '@/api/types'
import { useSession } from '@/stores/session'
import { localPath } from '@/utils/next'

/** Someone an organisation let in, on their first sign-in: their handle is theirs for good, so they pick it. */
definePageMeta({ layout: 'plain', open: true })
const { t } = useI18n()
useTitle(() => t('dashboard.join.title'))
const session = useSession()
const account = useNewAccount(false)
const joining = ref<Joining | null>(null)
const readError = ref<string | null>(null)
const { busy, error, run } = useDo()

const over = (e: unknown) => e instanceof ApiError && [401, 404, 410].includes(e.status)
async function read() {
  readError.value = null
  try {
    const j = await api<Joining>('GET', '/api/auth/github/join')
    joining.value = j
    account.own = true
    account.name = j.name || j.login
    account.handle = j.handle
  } catch (e) {
    readError.value = over(e) ? t('dashboard.join.expired') : reason(e)
  }
}
onMounted(read)

async function submit() {
  if (!account.check()) return
  if (await run('join', async () => {
    const { me } = await api<{ me: Account }>('POST', '/api/auth/github/join', { handle: account.handle, name: account.name.trim() })
    session.entered(me)
  })) await navigateTo(localPath(joining.value?.next), { replace: true })
}
</script>

<template>
  <PlainPage v-if="readError" :title="t('dashboard.join.title')" :text="readError">
    <NuxtLink to="/login" class="btn btn--secondary btn--md btn--block">{{ t('dashboard.login.title') }}</NuxtLink>
  </PlainPage>
  <PlainPage v-else :title="t('dashboard.join.title')" :text="joining ? t('dashboard.join.text', { login: joining.login }) : t('dashboard.state.loading')" @submit="submit">
    <template v-if="joining">
      <NameFields :account="account" />
      <FormError :text="error" />
      <UiButton type="submit" variant="primary" block :loading="!!busy">{{ t('dashboard.join.action') }}</UiButton>
    </template>
  </PlainPage>
</template>
