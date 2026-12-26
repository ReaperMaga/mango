<script setup lang="ts">
import { api } from '@/api/http'
import type { Account } from '@/api/types'
import { useSession } from '@/stores/session'

/** The first owner, proven by the code only the server's own terminal shows. */
definePageMeta({ layout: 'plain', open: true })
const { t } = useI18n()
useTitle(() => t('dashboard.setup.title'))
const session = useSession()
const account = useNewAccount()
const code = ref('')
const tried = ref(false)
const codeError = computed(() => (tried.value && !code.value.trim() ? t('dashboard.setup.codeEmpty') : null))
const { busy, error, run } = useDo()

async function submit() {
  tried.value = true
  if (!account.check() || codeError.value) return
  if (await run('setup', async () => {
    const { me } = await api<{ me: Account }>('POST', '/api/setup', { code: code.value.trim(), handle: account.handle, name: account.name.trim(), password: account.password })
    session.entered(me)
  })) await navigateTo('/', { replace: true })
}
</script>

<template>
  <PlainPage :title="t('dashboard.setup.title')" :text="t('dashboard.setup.text')" @submit="submit">
    <UiField :label="t('dashboard.setup.code')" for="code" :hint="t('dashboard.setup.codeHint')" :error="codeError">
      <UiInput id="code" v-model="code" mono autocomplete="one-time-code" autocapitalize="none" :invalid="!!codeError" />
    </UiField>
    <NameFields :account="account" />
    <UiField :label="t('dashboard.fields.password')" for="password" :hint="t('dashboard.fields.passwordHint')" :error="account.passwordError">
      <UiInput id="password" v-model="account.password" type="password" autocomplete="new-password" :invalid="!!account.passwordError" />
    </UiField>
    <FormError :text="error" />
    <UiButton type="submit" variant="primary" block :loading="!!busy">{{ t('dashboard.setup.action') }}</UiButton>
  </PlainPage>
</template>
