<script setup lang="ts">
import { Check, Copy, ExternalLink, TriangleAlert } from 'lucide-vue-next'
import { openExternal } from '~/composables/useBackend'
import { copyToClipboard } from '~/utils/agentCli'
import LoginTerminal from './LoginTerminal.vue'

/**
 * An installer or a sign-in running in a terminal under its row in Settings > Version control (the GitHub and
 * GitLab CLIs' install and sign-in, the Lore CLI's install): what it is doing, its terminal, and Retry / Close.
 * The row owns the job; this only shows it. `attempt` restarts the terminal.
 */
const props = defineProps<{
  phase: 'running' | 'checking' | 'failed'
  title: string
  /** Why it failed, when it did. */
  note?: string
  /** The panel's accessible name. */
  label: string
  /** The terminal's accessible name. */
  termLabel: string
  start: (cols: number, rows: number) => Promise<string>
  attempt: number
  rows: number
  /** Offer "How to install" when it failed (an installer). */
  help?: boolean
}>()
const emit = defineEmits<{ exit: [code: number | null]; failed: [message: string]; retry: []; close: []; help: [] }>()

const { t } = useI18n()
const el = ref<HTMLElement | null>(null)
const focused = ref(false)
const link = ref<string | null>(null)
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
  <section ref="el" class="job" :class="[`job--${phase}`, { 'is-focused': focused }]" :aria-label="label">
    <header class="job__head">
      <span class="job__status" role="status">
        <TriangleAlert v-if="phase === 'failed'" class="job__warn" aria-hidden="true" />
        <span v-else class="ring" :class="{ 'ring--work': phase === 'running' }" aria-hidden="true" />
        <span class="job__title">{{ title }}</span>
      </span>
      <span v-if="phase !== 'checking'" class="job__actions">
        <template v-if="phase === 'running' && link">
          <UiButton variant="ghost" size="sm" :title="link" @click="openExternal(link)"><ExternalLink />{{ t('agents.hosting.openPage') }}</UiButton>
          <UiButton variant="ghost" size="sm" @click="copyLink"><Check v-if="copied" /><Copy v-else />{{ copied ? t('common.actions.copied') : t('agents.cli.copyLink') }}</UiButton>
        </template>
        <template v-if="phase === 'failed'">
          <UiButton size="sm" @click="emit('retry')">{{ t('common.actions.retry') }}</UiButton>
          <UiButton v-if="help" size="sm" variant="ghost" @click="emit('help')"><ExternalLink />{{ t('agents.cli.howToInstall') }}</UiButton>
        </template>
        <UiButton size="sm" variant="ghost" @click="emit('close')">{{ phase === 'running' ? t('common.actions.cancel') : t('common.actions.close') }}</UiButton>
      </span>
    </header>
    <p v-if="phase === 'failed'" class="job__note selectable" role="alert">{{ note }} {{ t('agents.cli.outputKept') }}</p>
    <div class="job__term" @focusin="focused = true" @focusout="focused = false">
      <LoginTerminal
        :key="attempt"
        :start="start"
        :label="termLabel"
        :rows="rows"
        @exit="emit('exit', $event)"
        @failed="emit('failed', $event)"
        @link="link = $event"
      />
    </div>
    <p v-if="phase === 'running' && $slots.hint" class="job__hint"><slot name="hint" /></p>
  </section>
</template>

<style scoped>
.job {
  scroll-margin: var(--space-4);
  background: var(--bg-inset);
  border-radius: var(--radius-md);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  overflow: hidden;
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.job.is-focused { box-shadow: inset 0 0 0 1px var(--accent-line); }
.job--failed, .job--failed.is-focused { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ripe-error) 45%, transparent); }
.job__head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); min-height: 38px; padding: var(--space-1) var(--space-2) var(--space-1) var(--space-3); }
.job__status { flex: 1 1 200px; min-width: 0; display: flex; align-items: center; gap: var(--space-2); }
.job__title { min-width: 0; font-size: var(--text-sm); font-weight: 560; overflow-wrap: anywhere; }
.job__warn { flex: none; width: 14px; height: 14px; stroke-width: 1.85; color: var(--ripe-error); }
.job__actions { flex: none; display: inline-flex; align-items: center; gap: var(--space-1); margin-left: auto; }
.job__note { margin: 0; padding: 0 var(--space-3) var(--space-2); font-size: var(--text-xs); color: var(--ripe-error-fg); text-wrap: pretty; }
.job__term { border-top: 1px solid var(--line-soft); background: var(--term-bg); }
.job__hint { margin: 0; padding: var(--space-2) var(--space-3); border-top: 1px solid var(--line-soft); font-size: var(--text-xs); color: var(--fg-subtle); text-wrap: pretty; }
.job__hint :deep(kbd) { margin: 0 1px; vertical-align: 1px; }

.ring {
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1.75px solid var(--fg-subtle);
  border-right-color: transparent;
  animation: job-turn 0.7s linear infinite;
}
.ring--work { border-color: var(--ripe-running); border-right-color: transparent; }
@keyframes job-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ring { animation: none; } }
</style>
