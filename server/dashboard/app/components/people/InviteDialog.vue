<script setup lang="ts">
import { api } from '@/api/http'
import type { Invite, Role } from '@/api/types'

/** An invite: whom it is for and as what, then its link, which only this moment knows. */
const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: []; made: [] }>()
const { t } = useI18n()
const label = ref('')
const role = ref<Exclude<Role, 'owner'>>('member')
const days = ref(7)
const url = ref<string | null>(null)
const tried = ref(false)
const { busy, error, run } = useDo()
watch(() => props.open, (o) => { if (o) { label.value = ''; role.value = 'member'; days.value = 7; url.value = null; tried.value = false; error.value = null } })

const bad = computed(() => (tried.value && !label.value.trim() ? t('dashboard.people.labelEmpty') : null))
const roles = computed(() => (['member', 'admin'] as const).map(value => ({ value, label: t(`dashboard.roles.${value}`) })))
const spans = computed(() => [1, 7, 30].map(value => ({ value, label: t('dashboard.people.days', value) })))
const roleId = useId()
async function create() {
  tried.value = true
  if (bad.value) return
  await run('invite', async () => {
    url.value = (await api<{ invite: Invite; url: string }>('POST', '/api/invites', { label: label.value.trim(), role: role.value, expiresInDays: days.value })).url
    emit('made')
  })
}
</script>

<template>
  <!-- With the link on screen a click beside the dialog must not lose it. -->
  <UiDialog :open="open" :title="url ? t('dashboard.people.linkTitle') : t('dashboard.people.dialogTitle')" :width="480" :dismissible="!busy && !url" @close="emit('close')">
    <template v-if="url">
      <p class="iv">{{ t('dashboard.people.linkText', { label: label.trim() }) }}</p>
      <CopyBox :value="url" :what="t('dashboard.people.link')" />
    </template>
    <form v-else id="invite-form" class="iv__f" novalidate @submit.prevent="create">
      <UiField :label="t('dashboard.people.label')" for="invite-label" :hint="t('dashboard.people.labelHint')" :error="bad">
        <UiInput id="invite-label" v-model="label" maxlength="64" :invalid="!!bad" />
      </UiField>
      <div>
        <span :id="roleId" class="iv__l">{{ t('dashboard.roles.one') }}</span>
        <UiSegmented v-model="role" :options="roles" :labelledby="roleId" :describedby="`${roleId}-h`" />
        <p :id="`${roleId}-h`" class="iv__h">{{ t(`dashboard.roles.${role}Text`) }}</p>
      </div>
      <UiField :label="t('dashboard.people.expiresIn')" for="invite-days">
        <UiSelect id="invite-days" v-model="days" :options="spans" />
      </UiField>
      <FormError :text="error" />
    </form>
    <template #footer>
      <UiButton v-if="url" variant="primary" @click="emit('close')">{{ t('dashboard.people.done') }}</UiButton>
      <template v-else>
        <UiButton variant="ghost" :disabled="!!busy" @click="emit('close')">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="primary" type="submit" form="invite-form" :loading="!!busy">{{ t('dashboard.people.create') }}</UiButton>
      </template>
    </template>
  </UiDialog>
</template>

<style scoped>
.iv { color: var(--fg-muted); text-wrap: pretty; }
.iv__f { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.iv__l { display: block; margin-bottom: 4px; }
.iv__h { margin: 4px 0 0; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
</style>
