<script setup lang="ts">
import { api } from '@/api/http'
import type { Account } from '@/api/types'
import { useSession } from '@/stores/session'
import { validPassword } from '@/utils/account'

/** Changing the password, or setting the first one for someone who came by GitHub (there is none to ask for then). */
const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const { t } = useI18n()
const session = useSession()
const current = ref('')
const fresh = ref('')
const tried = ref(false)
const has = ref(true)
const { busy, error, run } = useDo()
watch(() => props.open, (o) => {
  current.value = fresh.value = ''
  tried.value = false
  error.value = null
  if (o) has.value = session.me?.password ?? true
})
const currentError = computed(() => (tried.value && has.value && !current.value ? t('dashboard.settings.currentEmpty') : null))
const freshError = computed(() => (tried.value && !validPassword(fresh.value) ? t('dashboard.fields.passwordShort') : null))
async function save() {
  tried.value = true
  if (currentError.value || freshError.value) return
  if (await run('password', async () => session.setMe((await api<{ me: Account }>('PATCH', '/api/me', { password: fresh.value, ...(has.value ? { currentPassword: current.value } : {}) })).me))) {
    emit('saved')
    emit('close')
  }
}
</script>

<template>
  <UiDialog :open="open" :title="has ? t('dashboard.settings.changePassword') : t('dashboard.settings.setPassword')" :width="440" :dismissible="!busy" @close="emit('close')">
    <form id="password-form" class="pw" novalidate @submit.prevent="save">
      <!-- For the browser's password list: whose password this is. -->
      <UiInput class="pw__who" :model-value="session.me?.handle" autocomplete="username" tabindex="-1" aria-hidden="true" readonly />
      <UiField v-if="has" :label="t('dashboard.settings.current')" for="pw-current" :error="currentError">
        <UiInput id="pw-current" v-model="current" type="password" autocomplete="current-password" :invalid="!!currentError" />
      </UiField>
      <UiField :label="t('dashboard.fields.passwordNew')" for="pw-new" :hint="t('dashboard.fields.passwordHint')" :error="freshError">
        <UiInput id="pw-new" v-model="fresh" type="password" autocomplete="new-password" :invalid="!!freshError" />
      </UiField>
      <FormError :text="error" />
    </form>
    <template #footer>
      <UiButton variant="ghost" :disabled="!!busy" @click="emit('close')">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="password-form" :loading="!!busy">{{ t('dashboard.settings.save') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.pw { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.pw__who { display: none; }
</style>
