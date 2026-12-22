<script setup lang="ts">
import { useEnvironments } from '~/stores/environments'
import type { EnvKind } from '~/types/ipc'

/**
 * Delete an instance, after typing its name: it takes everything inside with
 * it (projects, sign-ins, installed tools) and can't be undone.
 */
const props = defineProps<{ open: boolean; hostId: string; name: string; kind: EnvKind }>()
const emit = defineEmits<{ close: []; deleted: [] }>()

const { t } = useI18n()
const envs = useEnvironments()
const typed = ref('')
const busy = ref(false)
const error = ref<string | null>(null)

watch(() => props.open, (o) => {
  if (!o) return
  typed.value = ''
  busy.value = false
  error.value = null
})

const matches = computed(() => typed.value.trim() === props.name)

async function submit() {
  if (!matches.value || busy.value) return
  busy.value = true
  error.value = null
  try {
    await envs.act(props.hostId, props.name, 'delete')
    emit('deleted')
  } catch (e) {
    error.value = (e instanceof Error ? e.message : String(e)).replace(/\.$/, '')
  } finally {
    busy.value = false
  }
}

function close() {
  if (!busy.value) emit('close')
}
</script>

<template>
  <UiDialog :open="open" :title="t('envs.delete.title', { name })" :width="480" :dismissible="!busy" @close="close">
    <form id="env-delete-form" class="f" novalidate @submit.prevent="submit">
      <p class="f__say">{{ kind === 'vm' ? t('envs.delete.ledeVm') : t('envs.delete.ledeContainer') }}</p>
      <UiField :label="t('envs.delete.confirm', { name })" for="del-name">
        <UiInput id="del-name" v-model="typed" data-autofocus autocomplete="off" autocapitalize="off" spellcheck="false" :disabled="busy" />
      </UiField>
      <p v-if="error" class="f__bad selectable" role="alert">{{ t('envs.delete.failed', { error }) }}</p>
    </form>
    <template #footer>
      <UiButton variant="ghost" :disabled="busy" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="danger-solid" type="submit" form="env-delete-form" :disabled="!matches" :loading="busy">{{ t('envs.delete.action') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.f { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.f p { margin: 0; text-wrap: pretty; }
.f__say { color: var(--fg-muted); }
.f__bad { color: var(--ripe-error-fg); font-size: var(--text-xs); line-height: var(--lh-xs); }
</style>
