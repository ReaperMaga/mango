<script setup lang="ts">
import { Clock3, Files, Gauge, Layers, SquareTerminal } from 'lucide-vue-next'
import { contextPercent, formatTokens } from '~/agents/context'
import { useGit } from '~/stores/git'
import { useThreads } from '~/stores/threads'
import { useUsage } from '~/stores/usage'
import { useWorkspace } from '~/stores/workspace'
import { AGENTS } from '~/types/chat'
import { summarize } from '~/utils/usageSummary'

const { t, locale } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const git = useGit()
const usage = useUsage()

// Read only the data already collected by Mango. A widget never starts an agent or polls a repository.
const agent = computed(() => threads.activeThread?.agent ?? threads.defaultAgent)
const entry = computed(() => usage.entries[agent.value])
const balance = computed(() => entry.value.usage?.balance)
const meter = computed(() => balance.value ? null : summarize(entry.value.usage?.windows ?? [], now.value))
const context = computed(() => threads.activeThread?.context)
const percent = computed(() => contextPercent(context.value))
const changes = computed(() => {
  const status = git.status(threads.workdir ?? ws.activeProjectPath)
  return status?.isRepo ? status.files.length : null
})
const terminals = computed(() => ws.terminalTabs.filter(tab => tab.ptyId && !tab.exited).length)

// Align the clock and limit countdown to the next minute, even after sleep.
const now = ref(Date.now())
let timer: ReturnType<typeof setTimeout>
function tick() {
  now.value = Date.now()
  timer = setTimeout(tick, 60_000 - now.value % 60_000)
}
onMounted(tick)
onBeforeUnmount(() => clearTimeout(timer))
const time = computed(() => new Date(now.value).toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' }))
const missing = computed(() => t('appearance.builder.noData'))
</script>

<template>
  <footer class="status-bar tabular" :class="{ 'at-top': ws.placement.statusBar === 'top' }" :aria-label="t('appearance.builder.statusBar')">
    <template v-for="id in ws.placement.widgets" :key="id">
      <button
        v-if="id === 'usage'"
        type="button"
        :title="meter?.long ?? balance?.text ?? (entry.loading ? t('shell.usage.reading') : missing)"
        :data-tone="balance?.low ? 'full' : meter?.tone"
        @click="ws.openUsage()"
      >
        <Gauge aria-hidden="true" />
        {{ AGENTS[agent].name }}
        <span v-if="meter" class="meter" aria-hidden="true"><i :style="{ width: meter.percent + '%' }" /></span>
        {{ balance?.text ?? meter?.text ?? (entry.loading ? '…' : '—') }}
      </button>
      <span v-else-if="id === 'context'" :title="context ? t('chat.context.tokens', { used: formatTokens(context.used) }) : missing">
        <Layers aria-hidden="true" />
        {{ t('appearance.builder.context') }}
        {{ percent !== null ? percent + '%' : context ? formatTokens(context.used) : '—' }}
      </span>
      <button v-else-if="id === 'changes'" type="button" :title="t('shell.tools.changes')" @click="ws.openTool('changes')">
        <Files aria-hidden="true" />
        {{ t('appearance.builder.changes') }} {{ changes ?? '—' }}
      </button>
      <span v-else-if="id === 'terminals'" :title="t('appearance.builder.running')">
        <SquareTerminal aria-hidden="true" />
        {{ t('appearance.builder.terminals') }} {{ terminals }}
      </span>
      <span v-else-if="id === 'clock'"><Clock3 aria-hidden="true" />{{ time }}</span>
    </template>
  </footer>
</template>

<style scoped>
.status-bar { display: flex; align-items: center; flex: none; gap: 4px; height: var(--h-row); margin-top: -4px; padding: 0 8px 4px; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); white-space: nowrap; overflow-x: auto; scrollbar-width: none; }
.at-top { order: -1; margin: 0; }
.status-bar > * { display: inline-flex; align-items: center; gap: 8px; height: 24px; padding: 0 8px; border-radius: var(--radius-xs); }
button:hover { color: var(--fg); background: var(--bg-hover); }
svg { width: 14px; height: 14px; stroke-width: 1.75; }
.meter { width: 64px; height: 4px; background: var(--line); border-radius: 2px; overflow: hidden; }
.meter i { display: block; height: 100%; background: var(--fg-muted); }
[data-tone="high"] { color: var(--ripe-running-fg); }
[data-tone="high"] .meter i { background: var(--ripe-running); }
[data-tone="full"] { color: var(--ripe-error-fg); }
[data-tone="full"] .meter i { background: var(--ripe-error); }
</style>
