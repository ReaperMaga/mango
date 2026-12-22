<script setup lang="ts">
import { Network, Plus } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { displayStatus, hasUnreadResult, type Thread } from '~/types/chat'
import { useOrchestrator } from '~/stores/orchestrator'
import { orchestratorTabId } from '~/utils/orchestratorTabs'
import { sidebarRun } from '~/utils/sidebar'
import { runRipeness, runState } from '~/utils/orchestratorView'
import { openOrchestrator, useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * Focus mode's rail (AppWorkspace): on the window's ground at the left, in place of the sidebar. A
 * ripeness dot per chat of the active project that
 * is in play (what the sidebar's top section lists, plus the chat on screen), then New chat.
 * A project with the Orchestrator on gets its button first, in the colour of the
 * run's state. The team's chats stay off the rail (they would crowd it): only the one on screen sits under that
 * button, so the rail still marks where you are.
 */
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()

const current = computed(() => threads.activePane.threadId)
const chats = computed(() => {
  const path = ws.activeProjectPath
  if (!path) return []
  return threads.forProject(path).filter(c => c.status !== 'done' || c.id === current.value)
})

const orch = useOrchestrator()
const { stateText, personaName } = useOrchestratorWords()
const run = computed(() => ws.activeProjectPath ? sidebarRun(orch.current(ws.activeProjectPath), threads.tabs) : null)
const runMark = computed(() => (run.value ? runState(run.value, orch.statsOf(run.value.id), !!orch.pausing[run.value.id]) : null))
const orchCurrent = computed(() => !!ws.activeProjectPath && current.value === orchestratorTabId(ws.activeProjectPath))
/** The team chat on screen, if any. */
const teamChat = computed(() => {
  const c = threads.byId(current.value)
  return c?.team && run.value && c.team.run === run.value.id ? c : null
})
function teamLabel(c: Thread) {
  const p = run.value?.personas.find(x => x.id === c.team?.persona)
  return t('shell.focusRail.chat', { title: personaName(p), status: t(`shell.status.${displayStatus(c)}`) })
}

function label(c: Thread) {
  return t('shell.focusRail.chat', { title: c.title, status: t(`shell.status.${displayStatus(c)}`) })
}

function newChat() {
  if (ws.activeProjectPath) threads.create(ws.activeProjectPath)
}
</script>

<template>
  <nav class="focus-rail" :aria-label="t('shell.focusRail.label')">
    <template v-if="run && runMark">
      <button
        type="button"
        class="focus-rail__btn focus-rail__chat focus-rail__orc"
        :class="{ 'is-current': orchCurrent }"
        :aria-label="t('orchestrator.rail.button', { state: stateText(runMark) })"
        :aria-current="orchCurrent ? 'page' : undefined"
        :title="t('orchestrator.rail.button', { state: stateText(runMark) })"
        @click="openOrchestrator()"
      >
        <Network aria-hidden="true" :class="{ 'is-run': runRipeness(runMark) === 'running', 'is-wait': runRipeness(runMark) === 'waiting', 'is-fail': runRipeness(runMark) === 'error' }" />
      </button>
      <button
        v-if="teamChat"
        type="button"
        class="focus-rail__btn focus-rail__chat is-current"
        :aria-label="teamLabel(teamChat)"
        aria-current="page"
        :title="teamLabel(teamChat)"
        @click="threads.show(teamChat.id)"
      >
        <UiRipenessDot :status="teamChat.status" />
      </button>
      <span class="focus-rail__sep" aria-hidden="true" />
    </template>
    <div class="focus-rail__chats">
      <button
        v-for="c in chats"
        :key="c.id"
        type="button"
        class="focus-rail__btn focus-rail__chat"
        :class="{ 'is-current': c.id === current }"
        :aria-label="label(c)"
        :aria-current="c.id === current ? 'page' : undefined"
        :title="label(c)"
        @click="threads.show(c.id)"
      >
        <UiRipenessDot :status="c.status" :unseen="hasUnreadResult(c) || (!c.seen && c.status === 'waiting')" />
      </button>
    </div>
    <span class="focus-rail__sep" aria-hidden="true" />
    <button
      type="button"
      class="focus-rail__btn"
      :aria-label="t('shell.chat.new')"
      :title="ws.withKey(t('shell.chat.new'), 'new-chat')"
      @click="newChat"
    >
      <Plus aria-hidden="true" />
    </button>
  </nav>
</template>

<style scoped>
.focus-rail { flex: none; display: flex; flex-direction: column; align-items: center; gap: 1px; width: 44px; min-height: 0; padding: 4px 0 8px; }
.focus-rail__chats { display: flex; flex-direction: column; align-items: center; gap: 1px; min-height: 0; overflow-y: auto; scrollbar-width: none; }
.focus-rail__btn { position: relative; flex: none; display: grid; place-items: center; width: 28px; height: 28px; border-radius: var(--radius-sm); color: var(--fg-subtle); transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out); }
.focus-rail__btn > svg { width: 16px; height: 16px; stroke-width: 1.75; }
.focus-rail__btn:hover { background: var(--bg-hover); color: var(--fg); }
.focus-rail__btn:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
.focus-rail__chat.is-current { background: var(--bg-active); color: var(--fg); }
/* The button carries the title and the name: the dot's own tooltip (its status alone) stays out of the way. */
.focus-rail__chat :deep(.ripe) { pointer-events: none; }
.focus-rail__sep { flex: none; width: 16px; height: 1px; margin: 6px 0; background: var(--line); }
</style>
