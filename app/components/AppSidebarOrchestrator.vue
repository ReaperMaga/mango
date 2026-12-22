<script setup lang="ts">
import { CircleCheck, Network, Undo2, X } from 'lucide-vue-next'
import { orchestratorTabId } from '~/utils/orchestratorTabs'
import { redactCredentials } from '~/utils/runRedaction'
import { runHeader, runState, runTone } from '~/utils/orchestratorView'
import { sidebarTeam } from '~/utils/sidebar'
import { shortAgo } from '~/utils/time'
import type { TreeLine } from '~/utils/treeLines'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'
import { openOrchestrator, useOrchestratorWords } from '~/composables/orchestratorWords'
import { useSidebarRows } from '~/composables/sidebarRows'

/** A project's Orchestrator run: one row that says how far it is. Its team's chats are on the run's own page. */
const props = defineProps<{ projectPath: string; depth: number; lines: TreeLine[] }>()

const orch = useOrchestrator()
const threads = useThreads()
const rows = useSidebarRows()
const { t, stateText } = useOrchestratorWords()

const run = computed(() => orch.current(props.projectPath))
const title = computed(() => (run.value && redactCredentials(runHeader(run.value).title)) || t('orchestrator.name'))
const awaiting = computed(() => run.value?.decisions?.find(d => d.status === 'pending'))
const tabId = computed(() => orchestratorTabId(props.projectPath))
const settled = computed(() => !!run.value && sidebarTeam(orch.chatsOf(run.value.id), run.value.status).groupSettled)

const TONES: Record<string, string> = { waiting: 'is-wait', error: 'is-fail', running: 'is-run' }
/** How far it is, short: "Phase 3 of 5", "Plan to approve", "Done · 2h". */
const state = computed(() => {
  const o = run.value
  if (!o) return null
  if (awaiting.value) return { text: t(awaiting.value.kind === 'plan' ? 'runUI.awaiting' : 'runUI.needs'), tone: 'is-wait' }
  const s = runState(o, orch.statsOf(o.id), !!orch.pausing[o.id])
  const text = s.key === 'phase' ? t('shell.sidebar.phase', { n: s.n, total: s.total }) : stateText(s)
  if (o.status === 'done' && o.updatedAt) return { text: `${text} · ${shortAgo(o.updatedAt, rows.now.value)}`, tone: TONES[runTone(s)] ?? '' }
  return { text, tone: o.status === 'running' && s.key !== 'pausing' ? TONES[runTone(s)] ?? 'is-run' : TONES[runTone(s)] ?? '' }
})
const current = computed(() => threads.activePane.threadId === tabId.value)
</script>

<template>
  <div
    v-if="run && state"
    class="m-row is-two sbo"
    :class="{ 'is-kid': depth, 'is-on': current, 'is-beside': !current && rows.visible.value.has(tabId) }"
    :style="{ '--d': depth }"
    role="button"
    tabindex="0"
    :aria-current="current || undefined"
    :title="t('orchestrator.sidebar.open', { title })"
    @click="openOrchestrator(projectPath)"
    @keydown.enter.self.prevent="openOrchestrator(projectPath)"
  >
    <Network aria-hidden="true" />
    <span class="m-row__m">
      <span class="m-row__t"><span class="m-cut">{{ title }}</span></span>
      <span class="m-row__s" :class="state.tone">{{ state.text }}</span>
    </span>
    <span class="m-row__e sbo__e" @click.stop @keydown.stop>
      <span class="m-row__hover">
        <UiIconButton v-if="run.status === 'draft'" :label="t('shell.tabs.closeTab', { title })" @click="threads.closeTab(tabId)"><X /></UiIconButton>
        <UiIconButton v-else-if="orch.canSettleTeam(run.id)" :label="t(settled ? 'shell.chat.markWorking' : 'shell.chat.markSettled')" @click="orch.setTeamStatus(run.id, settled ? 'working' : 'done')">
          <Undo2 v-if="settled" /><CircleCheck v-else />
        </UiIconButton>
      </span>
    </span>
    <UiTreeLines v-if="depth" :lines="lines" />
  </div>
</template>

<style scoped>
.is-beside { background: var(--bg-hover); }
.sbo > .m-row__m { grid-column: 2 / -1; }
.sbo__e { display: none; }
.sbo:is(:hover, :focus-within) .sbo__e:has(.icon-btn) { display: flex; }
.sbo:is(:hover, :focus-within):has(.icon-btn) > .m-row__m { grid-column: 2; }
</style>
