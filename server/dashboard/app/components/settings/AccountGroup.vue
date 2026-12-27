<script setup lang="ts">
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsRow from '~/components/settings/SettingsRow.vue'
import EnvFact from '~/components/envs/EnvFact.vue'
import { useWorkspace } from '~/stores/workspace'
import { api } from '@/api/http'
import { leaveTo } from '@/api/leave'
import type { Account } from '@/api/types'
import { useSession } from '@/stores/session'
import { validName } from '@/utils/account'
import { githubError } from '@/utils/github'

/** The person's own: their name, how they sign in. */
const { t } = useI18n()
const session = useSession()
const ws = useWorkspace()
const route = useRoute()
const me = computed(() => session.me!)

const name = ref(session.me?.name ?? '')
const tried = ref(false)
const nameError = computed(() => (tried.value && !validName(name.value) ? t('dashboard.fields.nameEmpty') : null))
const { busy, error, run } = useDo()
const saved = ref(false)
watch(name, () => { saved.value = false; error.value = null })
async function saveName() {
  tried.value = true
  if (nameError.value || name.value.trim() === me.value.name) return
  saved.value = await run('name', async () => session.setMe((await api<{ me: Account }>('PATCH', '/api/me', { name: name.value.trim() })).me))
}

const password = ref(false)
const passwordSaved = ref(false)

/* ---------- GitHub ---------- */
const { busy: linking, error: linkFailed, run: runLink } = useDo()
const linkError = computed(() => linkFailed.value ?? (linking.value ? null : githubError(route.query.error)))
const link = () => runLink('link', async () => leaveTo((await api<{ url: string }>('POST', '/api/auth/github/link')).url))
function unlink() {
  ws.confirm = {
    title: t('dashboard.settings.unlinkTitle'),
    body: t('dashboard.settings.unlinkBody'),
    label: t('dashboard.settings.unlink'),
    danger: true,
    run: () => void runLink('unlink', async () => {
      await api('DELETE', '/api/auth/github/link')
      session.setMe({ ...me.value, github: null })
    }),
  }
}
</script>

<template>
  <SettingsGroup v-if="session.me" :title="t('dashboard.settings.account')">
    <form novalidate @submit.prevent="saveName">
      <SettingsRow v-slot="{ labelId }" :label="t('dashboard.fields.name')" :hint="t('dashboard.fields.nameHint')">
        <UiInput v-model="name" :aria-labelledby="labelId" autocomplete="name" maxlength="64" :invalid="!!nameError || !!error" />
        <UiButton v-if="name.trim() !== me.name" type="submit" :loading="!!busy">{{ t('dashboard.settings.save') }}</UiButton>
        <span v-else-if="saved" class="m-small ac__ok" role="status">{{ t('dashboard.settings.saved') }}</span>
      </SettingsRow>
      <FormError class="ac__e" :text="nameError ?? error" />
    </form>
    <SettingsRow :label="t('dashboard.fields.handle')"><span class="m-second selectable">{{ me.handle }}</span></SettingsRow>
    <SettingsRow :label="t('dashboard.fields.password')" :hint="passwordSaved ? t('dashboard.settings.passwordSaved') : me.password ? t('dashboard.settings.passwordSet') : t('dashboard.settings.passwordNone')">
      <UiButton @click="password = true">{{ me.password ? t('dashboard.settings.changePassword') : t('dashboard.settings.setPassword') }}</UiButton>
    </SettingsRow>
    <template v-if="session.state?.github || me.github">
      <SettingsRow :label="t('dashboard.settings.github')" :hint="me.github ? `${t('dashboard.settings.linked', { login: me.github.login })}${me.password ? '' : `. ${t('dashboard.settings.unlinkNeedsPassword')}`}` : t('dashboard.settings.notLinked')">
        <UiButton v-if="me.github" :disabled="!me.password" :loading="!!linking" @click="unlink">{{ t('dashboard.settings.unlink') }}</UiButton>
        <UiButton v-else :loading="!!linking" @click="link">{{ t('dashboard.settings.link') }}</UiButton>
      </SettingsRow>
      <FormError class="ac__e" :text="linkError" />
    </template>
    <PasswordDialog :open="password" @close="password = false" @saved="passwordSaved = true" />
  </SettingsGroup>
</template>

<style scoped>
.ac__ok { color: var(--ripe-done-fg); }
.ac__e { padding: 0 24px 12px; }
@media (max-width: 720px) { .ac__e { padding: 0 16px 12px; } }
</style>
