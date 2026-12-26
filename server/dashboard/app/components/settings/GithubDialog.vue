<script setup lang="ts">
import { api } from '@/api/http'
import type { GithubApp } from '@/api/types'
import { orgsFrom } from '@/utils/github'

/** The OAuth app's values. The secret only goes in: saved ones are said to be there, never shown. */
const props = defineProps<{ open: boolean; app: GithubApp }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const { t } = useI18n()
const id = ref('')
const secret = ref('')
const orgs = ref('')
const tried = ref(false)
const { busy, error, run } = useDo()
watch(() => props.open, () => {
  id.value = props.app.clientId
  secret.value = ''
  orgs.value = props.app.orgs.join(', ')
  tried.value = false
  error.value = null
})
/** Another app has another secret. */
const keeps = computed(() => props.app.hasSecret && id.value.trim() === props.app.clientId)
const idError = computed(() => (tried.value && !id.value.trim() ? t('dashboard.settings.clientIdEmpty') : null))
const secretError = computed(() => (tried.value && !keeps.value && !secret.value.trim() ? t('dashboard.settings.secretEmpty') : null))
const orgsError = computed(() => (tried.value && !orgsFrom(orgs.value) ? t('dashboard.settings.orgsBad') : null))
async function save() {
  tried.value = true
  if (idError.value || secretError.value || orgsError.value) return
  const typed = secret.value.trim()
  if (await run('github', () => api('PUT', '/api/github', { clientId: id.value.trim(), orgs: orgsFrom(orgs.value), ...(typed ? { clientSecret: typed } : {}) }))) {
    emit('saved')
    emit('close')
  }
}
</script>

<template>
  <UiDialog :open="open" :title="t('dashboard.settings.githubSignIn')" :width="520" :dismissible="!busy" @close="emit('close')">
    <form id="github-form" class="gd" novalidate @submit.prevent="save">
      <div class="gd__app">
        <p>{{ t('dashboard.settings.githubStep') }}</p>
        <CopyBox :value="app.callbackUrl" :what="t('dashboard.settings.callback')" />
        <a class="gd__go" href="https://github.com/settings/applications/new" target="_blank" rel="noopener noreferrer">{{ t('dashboard.settings.githubRegister') }}</a>
      </div>
      <UiField :label="t('dashboard.settings.clientId')" for="gh-id" :error="idError">
        <UiInput id="gh-id" v-model="id" mono :invalid="!!idError" />
      </UiField>
      <UiField :label="t('dashboard.settings.secret')" for="gh-secret" :hint="keeps ? t('dashboard.settings.secretKeep') : t('dashboard.settings.secretHint')" :error="secretError">
        <UiInput id="gh-secret" v-model="secret" type="password" mono autocomplete="new-password" :invalid="!!secretError" />
      </UiField>
      <UiField :label="t('dashboard.settings.orgs')" for="gh-orgs" :hint="t('dashboard.settings.orgsHint')" :error="orgsError">
        <UiInput id="gh-orgs" v-model="orgs" autocapitalize="none" placeholder="acme" :invalid="!!orgsError" />
      </UiField>
      <FormError :text="error" />
    </form>
    <template #footer>
      <UiButton variant="ghost" :disabled="!!busy" @click="emit('close')">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="github-form" :loading="!!busy">{{ t('dashboard.settings.save') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.gd { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.gd__app { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.gd__app p { margin: 0; color: var(--fg-muted); text-wrap: pretty; }
.gd__go { justify-self: start; color: var(--accent-ink); }
</style>
