<script setup lang="ts">
import { openExternal } from '~/composables/useBackend'
import { copyToClipboard } from '~/utils/agentCli'
import LoginTerminal from './LoginTerminal.vue'

/**
 * An installer or a sign-in running in a terminal under its row in Settings (an agent's sign-in and update, a
 * language server, the GitHub, GitLab and Lore CLIs): what it is doing, its terminal, and Retry / Close. The row
 * owns the job; this only shows it. It runs `start`, or `command`; `attempt` restarts the terminal.
 */
const props = defineProps<{
  phase: 'running' | 'checking' | 'done' | 'failed'
  title: string
  /** Why it failed, when it did. */
  note?: string
  /** The panel's accessible name. */
  label: string
  /** The terminal's accessible name. */
  termLabel: string
  start?: (cols: number, rows: number) => Promise<string>
  command?: string[]
  attempt: number
  rows: number
  /** Offer "How to install" when it failed (an installer). */
  help?: boolean
}>()
const emit = defineEmits<{ exit: [code: number | null]; failed: [message: string]; retry: []; close: []; help: [] }>()

const { t } = useI18n()
const el = ref<HTMLElement | null>(null)
const link = ref<string | null>(null)
const tone = computed(() => (props.phase === 'failed' ? 'bad' : props.phase === 'done' ? 'good' : 'busy'))
const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

watch(() => props.attempt, () => { link.value = null })

async function copyLink() {
  if (!link.value) return
  await copyToClipboard(link.value)
  copied.value = true
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => { copied.value = false }, 1600)
}

onMounted(() => nextTick(() => el.value?.scrollIntoView({ block: 'nearest' })))
onBeforeUnmount(() => clearTimeout(copiedTimer))
</script>

<template>
  <section ref="el" class="job" :aria-label="label">
    <header class="job__head">
      <UiStatus :tone="tone" role="status" class="job__state">{{ title }}</UiStatus>
      <template v-if="phase === 'running' && link">
        <UiButton variant="ghost" size="sm" @click="copyLink">{{ copied ? t('common.actions.copied') : t('agents.cli.copyLink') }}</UiButton>
        <UiButton size="sm" :title="link" @click="openExternal(link)">{{ t('agents.hosting.openPage') }}</UiButton>
      </template>
      <UiButton v-if="phase === 'failed' && help" size="sm" variant="ghost" @click="emit('help')">{{ t('agents.cli.howToInstall') }}</UiButton>
      <UiButton v-if="phase !== 'checking'" size="sm" variant="ghost" @click="emit('close')">{{ phase === 'running' ? t('common.actions.cancel') : t('common.actions.close') }}</UiButton>
      <UiButton v-if="phase === 'failed'" size="sm" @click="emit('retry')">{{ t('common.actions.retry') }}</UiButton>
    </header>
    <p v-if="phase === 'failed'" class="job__note is-bad selectable" role="alert">{{ note }} {{ t('agents.cli.outputKept') }}</p>
    <p v-else-if="phase === 'running' && $slots.hint" class="job__note"><slot name="hint" /></p>
    <div class="job__term">
      <LoginTerminal
        :key="attempt"
        :start="start"
        :command="command"
        :label="termLabel"
        :rows="rows"
        @exit="emit('exit', $event)"
        @failed="emit('failed', $event)"
        @link="link = $event"
      />
    </div>
  </section>
</template>

<style scoped>
.job { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; scroll-margin: 16px; }
.job__head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-height: var(--h-row); }
.job__state { flex: 1 1 200px; min-width: 0; white-space: normal; }
.job__note { margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); text-wrap: pretty; }
.job__note.is-bad { color: var(--ripe-error-fg); }
.job__term { overflow: hidden; border: 1px solid var(--line-soft); border-radius: var(--radius-sm); }
.job__term:focus-within { border-color: var(--focus-ring); }
</style>
