<script setup lang="ts">
import { call } from '~/composables/useBackend'
import { useLore } from '~/stores/lore'
import SettingsCliJob from './SettingsCliJob.vue'

/**
 * Signing this computer in to one Lore server: `lore login` in a terminal (the CLI opens the browser and
 * keeps its own token; Mango never sees it), then a check. It starts when it shows and closes itself
 * once the server lets this computer in. Settings > Version control > Lore and a Lore server's environment page use it.
 */
const props = defineProps<{ url: string; name: string }>()
const emit = defineEmits<{ close: [signedIn: boolean] }>()

const { t } = useI18n()
const lore = useLore()

type Phase = 'running' | 'checking' | 'failed'
const phase = ref<Phase>('running')
const note = ref('')
const attempt = ref(0)
const start = (cols: number, rows: number) => call('lore_login', { url: props.url, cols, rows })

const title = computed(() => (phase.value === 'checking'
  ? t('lore.servers.checkingSignIn')
  : phase.value === 'failed' ? t('lore.servers.signInUnfinished') : t('lore.servers.signingIn', { name: props.name })))

function retry() {
  note.value = ''
  phase.value = 'running'
  attempt.value++
}

async function onExit(code: number | null) {
  if (phase.value !== 'running') return
  phase.value = 'checking'
  const at = attempt.value
  const now = await lore.check(props.url)
  if (at !== attempt.value) return
  if (now?.auth === 'signedIn' || now?.auth === 'notRequired') {
    emit('close', true)
    return
  }
  note.value = code === 0 || code === null ? t('lore.servers.loginClosed', { name: props.name }) : t('lore.servers.loginExited', { code })
  phase.value = 'failed'
}

function onFailed(message: string) {
  note.value = t('agents.cli.cantStart', { message: message.replace(/\.$/, '') })
  phase.value = 'failed'
}

function close() {
  // Stopped halfway: the CLI may still have finished, so the row asks again.
  if (phase.value === 'running') void lore.check(props.url)
  emit('close', false)
}
</script>

<template>
  <SettingsCliJob
    class="lore-job"
    :phase="phase"
    :title="title"
    :note="note"
    :label="t('lore.servers.signInTerminal', { name })"
    :term-label="t('lore.servers.signInTerminal', { name })"
    :start="start"
    :attempt="attempt"
    :rows="12"
    @exit="onExit"
    @failed="onFailed"
    @retry="retry"
    @close="close"
  >
    <template #hint>{{ t('lore.servers.loginHint') }}</template>
  </SettingsCliJob>
</template>

<style scoped>
.lore-job { margin: var(--space-2) 0 var(--space-1); }
</style>
