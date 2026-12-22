<script setup lang="ts">
import { useEnvironments } from '~/stores/environments'

/**
 * Rename an instance. Incus renames only stopped instances, so a running one
 * is stopped and started again; Mango's projects and chats in it move along.
 */
const props = defineProps<{ open: boolean; hostId: string; name: string; running: boolean }>()
const emit = defineEmits<{ close: []; renamed: [name: string, note: string | null] }>()

const { t } = useI18n()
const envs = useEnvironments()
const value = ref('')
const touched = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)

watch(() => props.open, (o) => {
  if (!o) return
  value.value = props.name
  touched.value = false
  busy.value = false
  error.value = null
  nextTick(() => (document.getElementById('ren-name') as HTMLInputElement | null)?.select())
})

const next = computed(() => value.value.trim())
const nameError = computed(() => {
  const n = next.value
  if (!n) return t('envs.rename.empty')
  if (!/^[A-Za-z][A-Za-z0-9-]{0,62}$/.test(n) || n.endsWith('-')) return t('envs.common.nameRule')
  if (n !== props.name && (envs.instances[props.hostId] ?? []).some(i => i.name === n)) return t('envs.common.nameTaken', { name: n })
  return null
})
const unchanged = computed(() => next.value === props.name)

async function submit() {
  touched.value = true
  if (nameError.value || unchanged.value || busy.value) return
  busy.value = true
  error.value = null
  try {
    const note = await envs.rename(props.hostId, props.name, next.value)
    emit('renamed', next.value, note)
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
  <UiDialog :open="open" :title="t('envs.rename.title', { name })" :width="480" :dismissible="!busy" @close="close">
    <form id="env-rename-form" class="f" novalidate @submit.prevent="submit">
      <UiField :label="t('envs.common.name')" for="ren-name" :error="touched ? nameError : null">
        <UiInput id="ren-name" v-model="value" :invalid="touched && !!nameError" autocomplete="off" autocapitalize="off" spellcheck="false" :disabled="busy" />
      </UiField>
      <p class="f__say">{{ running ? t('envs.rename.running', { name }) : t('envs.rename.stopped') }} {{ t('envs.rename.moves') }}</p>
      <p v-if="error" class="f__bad selectable" role="alert">{{ t('envs.rename.failed', { error }) }}</p>
    </form>
    <template #footer>
      <UiButton variant="ghost" :disabled="busy" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" form="env-rename-form" :disabled="unchanged" :loading="busy">{{ running ? t('envs.rename.stopAndRename') : t('common.actions.rename') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.f { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.f p { margin: 0; text-wrap: pretty; }
.f__say { color: var(--fg-muted); }
.f__bad { color: var(--ripe-error-fg); font-size: var(--text-xs); line-height: var(--lh-xs); }
</style>
