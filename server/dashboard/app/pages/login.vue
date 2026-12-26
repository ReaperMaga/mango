<script setup lang="ts">
import { api } from '@/api/http'
import { leaveTo } from '@/api/leave'
import type { Account } from '@/api/types'
import { useSession } from '@/stores/session'
import { localPath } from '@/utils/next'
import { githubError } from '@/utils/github'

definePageMeta({ layout: 'plain', open: true })
const { t } = useI18n()
useTitle(() => t('dashboard.login.title'))
const session = useSession()
const route = useRoute()

const next = computed(() => localPath(route.query.next))
const text = computed(() => (next.value.startsWith('/device') ? t('dashboard.login.forDevice') : session.ended ? t('dashboard.login.ended') : null))

const handle = ref('')
const password = ref('')
const tried = ref(false)
const handleError = computed(() => (tried.value && !handle.value.trim() ? t('dashboard.login.handleEmpty') : null))
const passwordError = computed(() => (tried.value && !password.value ? t('dashboard.fields.passwordEmpty') : null))
const { busy, error, run } = useDo()
/** What came back from GitHub, until something else is tried. */
const said = computed(() => (error.value || busy.value ? null : githubError(route.query.error)))

async function submit() {
  tried.value = true
  if (handleError.value || passwordError.value) return
  if (await run('login', async () => {
    const { me } = await api<{ me: Account }>('POST', '/api/login', { handle: handle.value.trim().toLowerCase(), password: password.value })
    session.entered(me)
  })) await navigateTo(next.value, { replace: true })
}
const github = () => leaveTo(`/api/auth/github?next=${encodeURIComponent(next.value)}`)
</script>

<template>
  <PlainPage :title="t('dashboard.login.title')" :text="text" @submit="submit">
    <FormError :text="said" />
    <template v-if="session.state?.github">
      <UiButton block @click="github"><GithubMark />{{ t('dashboard.login.github') }}</UiButton>
      <OrLine :text="t('dashboard.login.or')" />
    </template>
    <UiField :label="t('dashboard.fields.handle')" for="handle" :error="handleError">
      <UiInput id="handle" v-model="handle" autocomplete="username" autocapitalize="none" :invalid="!!handleError" />
    </UiField>
    <UiField :label="t('dashboard.fields.password')" for="password" :error="passwordError">
      <UiInput id="password" v-model="password" type="password" autocomplete="current-password" :invalid="!!passwordError" />
    </UiField>
    <FormError :text="error" />
    <UiButton type="submit" variant="primary" block :loading="!!busy">{{ t('dashboard.login.action') }}</UiButton>
    <p class="li__no">{{ t('dashboard.login.noAccount') }}</p>
  </PlainPage>
</template>

<style scoped>
.li__no { margin: 0; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); text-wrap: pretty; }
</style>
