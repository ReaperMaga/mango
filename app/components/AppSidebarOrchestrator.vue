<script setup lang="ts">
import { CircleCheck, Network, Undo2, X } from 'lucide-vue-next'
import { orchestratorTabId } from '~/utils/orchestratorTabs'
import type { TreeLine } from '~/utils/treeLines'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'
import { listedRun, openRun, putRunAway, runLine } from '~/composables/projectRun'
import { useSidebarRows } from '~/composables/sidebarRows'

/** A project's Orchestrator run: one row that says how far it is. Its chats are on the run's own page. */
const props = defineProps<{ projectPath: string; depth: number; lines: TreeLine[] }>()

const orch = useOrchestrator()
const threads = useThreads()
const rows = useSidebarRows()
const { t } = useI18n()

const listed = computed(() => listedRun(props.projectPath))
const run = computed(() => listed.value && runLine(listed.value.at, rows.now.value))
const settled = computed(() => !!listed.value?.settled)
const tabId = computed(() => orchestratorTabId(props.projectPath))
const current = computed(() => threads.activePane.threadId === tabId.value)
const open = () => { if (listed.value) openRun(listed.value.at) }

/** Out of the way once it is over: a team's chats are marked settled (and back), a run of slices goes to the earlier ones. */
const away = computed(() => (listed.value?.at.kind === 'slices' ? t('slices.shell.putAway') : t(settled.value ? 'shell.chat.markWorking' : 'shell.chat.markSettled')))
function putAway() {
  const at = listed.value?.at
  if (at?.kind === 'slices') void putRunAway(at.run)
  else if (at) orch.setTeamStatus(at.run.id, settled.value ? 'working' : 'done')
}
</script>

<template>
  <div
    v-if="run"
    class="m-row is-two sbo"
    :class="{ 'is-kid': depth, 'is-on': current, 'is-beside': !current && rows.visible.value.has(tabId) }"
    :style="{ '--d': depth }"
    role="button"
    tabindex="0"
    :aria-current="current || undefined"
    :title="t('orchestrator.sidebar.open', { title: run.title })"
    @click="open"
    @keydown.enter.self.prevent="open"
  >
    <Network aria-hidden="true" />
    <span class="m-row__m">
      <span class="m-row__t"><span class="m-cut">{{ run.title }}</span></span>
      <span class="m-row__s" :class="run.tone">{{ run.text }}</span>
    </span>
    <span class="m-row__e sbo__e" @click.stop @keydown.stop>
      <span class="m-row__hover">
        <UiIconButton v-if="run.draft" :label="t('shell.tabs.closeTab', { title: run.title })" @click="threads.closeTab(tabId)"><X /></UiIconButton>
        <UiIconButton v-else-if="run.over" :label="away" @click="putAway">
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
