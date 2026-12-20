<script setup lang="ts">
import { ChevronRight, Network } from 'lucide-vue-next'
import { AGENTS, hasUnreadResult, type Thread } from '~/types/chat'
import { isOrchestratorTab, orchestratorTabId } from '~/utils/orchestratorTabs'
import { personaRipeness, runHeader, runMatches, runState, runTone } from '~/utils/orchestratorView'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { openOrchestrator, useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * A project's Orchestrator in the sidebar, above its chats: one row (the run's title, its state in words and
 * a quiet meter) that opens the Orchestrator tab, and under it, folding, the team's chats. Those are listed
 * only here while the run exists (`chatsByProject` leaves them out of the sections). A filter shows the block
 * when it finds the run or one of its chats, and then only the team rows it found.
 */
const props = defineProps<{ projectPath: string; query: string }>()

const orch = useOrchestrator()
const threads = useThreads()
const ws = useWorkspace()
const { t, stateText, personaName, roleText, roleShown } = useOrchestratorWords()

const run = computed(() => orch.current(props.projectPath))
const title = computed(() => run.value && runHeader(run.value).title)
const stats = computed(() => (run.value ? orch.statsOf(run.value.id) : null))
const awaiting = computed(() => run.value?.decisions?.find(d => d.status === 'pending'))
const state = computed(() => (run.value ? runState(run.value, stats.value, !!orch.pausing[run.value.id]) : null))
const tabId = computed(() => orchestratorTabId(props.projectPath))

/** The team's chats, each with its persona, in the team's order. */
const team = computed(() => {
  const o = run.value
  if (!o) return []
  return orch.chatsOf(o.id).map((chat) => {
    const persona = o.personas.find(p => p.id === chat.team?.persona || o.chats[p.id] === chat.id)
    const state = stats.value?.personas.find(s => s.id === persona?.id)?.state
    // The same mark the overview gives it (`personaRipeness`): its state in the run, not its chat's resting status.
    return { chat, persona, name: personaName(persona), dot: personaRipeness(state, o.status, threads.shown(chat).status) }
  })
})
const shownTeam = computed(() => {
  if (!props.query || !run.value) return team.value
  const q = props.query
  // The run itself matched: its whole team; else only the rows that did.
  if (runMatches(run.value, [], q)) return team.value
  return team.value.filter(x => x.name.toLocaleLowerCase().includes(q) || x.chat.title.toLocaleLowerCase().includes(q))
})
const visible = computed(() => !!run.value && (!props.query || runMatches(run.value, team.value.map(x => x.chat), props.query, team.value.map(x => x.name))))

/* Folding: the person's choice, kept per run; otherwise open while a team chat works, needs them or is on screen. */
const FOLD_KEY = 'mango.sidebar.orchestrator.v1'
const folds = useState<Record<string, boolean>>('orchestrator-sidebar-folds', () => {
  try { return JSON.parse(localStorage.getItem(FOLD_KEY) || '{}') ?? {} } catch { return {} }
})
const shownIds = computed(() => new Set(threads.panes.map(p => p.threadId)))
const open = computed(() => {
  if (props.query) return true
  const chosen = run.value ? folds.value[run.value.id] : undefined
  if (chosen !== undefined) return chosen
  return team.value.some(x => x.chat.status === 'running' || x.chat.status === 'queued' || x.chat.status === 'waiting' || shownIds.value.has(x.chat.id))
})
function toggle() {
  if (!run.value) return
  folds.value = { ...folds.value, [run.value.id]: !open.value }
  try { localStorage.setItem(FOLD_KEY, JSON.stringify(folds.value)) } catch { /* not remembered */ }
}

const current = computed(() => isOrchestratorTab(threads.activePane.threadId) && threads.activePane.threadId === tabId.value)
const shownTab = computed(() => shownIds.value.has(tabId.value))
const phases = computed(() => (run.value?.phases.length ? t('orchestrator.sidebar.phases', { done: stats.value?.phasesDone ?? 0, total: run.value.phases.length }, run.value.phases.length) : ''))

function openChat(chat: Thread) {
  if (chat.projectPath !== ws.activeProjectPath) ws.setActiveProject(chat.projectPath)
  threads.show(chat.id)
}
</script>

<template>
  <div v-if="run && state && visible" class="sbo">
    <div
      class="sbo__run"
      :class="{ 'is-current': current, 'is-visible': shownTab && !current }"
      role="button"
      tabindex="0"
      :aria-current="current || undefined"
      :title="t('orchestrator.sidebar.open', { title: title || t('orchestrator.untitled') })"
      @click="openOrchestrator(projectPath)"
      @keydown.enter.prevent="openOrchestrator(projectPath)"
    >
      <button
        v-if="team.length"
        type="button"
        class="sbo__fold"
        :aria-expanded="open"
        :aria-label="open ? t('orchestrator.sidebar.hideTeam') : t('orchestrator.sidebar.showTeam')"
        :title="open ? t('orchestrator.sidebar.hideTeam') : t('orchestrator.sidebar.showTeam')"
        @click.stop="toggle"
        @keydown.enter.stop
      >
        <ChevronRight class="sbo__caret" :class="{ 'is-open': open }" aria-hidden="true" />
      </button>
      <Network v-else class="sbo__icon" aria-hidden="true" />
      <span class="sbo__titleline">
        <Network v-if="team.length" class="sbo__icon sbo__icon--inline" aria-hidden="true" />
        <span class="sbo__title">{{ title || t('orchestrator.name') }}</span>
      </span>
      <span class="sbo__subline">
        <span class="sbo__state" :class="awaiting ? 'is-waiting' : runTone(state) && `is-${runTone(state)}`">{{ awaiting ? t(awaiting.kind === 'plan' ? 'runUI.awaiting' : 'runUI.needs') : stateText(state) }}</span>
        <span v-if="phases" class="sbo__meter" :title="phases">
          <OrchestratorMeter :run="run" :stats="stats" :state="state" size="sm" :max-segments="8" />
        </span>
      </span>
    </div>

    <ul v-if="open && shownTeam.length" class="sbo__team" role="list">
      <li v-for="x in shownTeam" :key="x.chat.id">
        <div
          class="sbo__member"
          :class="{ 'is-current': x.chat.id === threads.activePane.threadId, 'is-visible': shownIds.has(x.chat.id) }"
          role="button"
          tabindex="0"
          :title="t('orchestrator.sidebar.persona', { name: x.name, role: x.persona ? roleText(x.persona.role) : '', agent: AGENTS[x.chat.agent].name })"
          @click="openChat(x.chat)"
          @keydown.enter.prevent="openChat(x.chat)"
        >
          <UiRipenessDot :status="x.dot" :size="10" :unseen="hasUnreadResult(x.chat) || (!x.chat.seen && x.chat.status === 'waiting')" />
          <span class="sbo__name">{{ x.name }}</span>
          <span class="sbo__role">{{ [roleShown(x.persona), AGENTS[x.chat.agent].name].filter(Boolean).join(' · ') }}</span>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.sbo { flex: none; padding-top: var(--space-1); }
/* The run's row: a thread row's shape (two lines, 44px), its mark the Orchestrator's icon. */
.sbo__run {
  display: grid;
  grid-template-columns: 12px minmax(0, 1fr);
  align-items: center;
  column-gap: 9px;
  row-gap: 1px;
  min-height: 44px;
  padding: 6px var(--space-2) 6px 9px;
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
}
.sbo__run:hover, .sbo__run.is-visible { background: var(--bg-hover); }
.sbo__run.is-current { background: var(--bg-active); }
.sbo__run:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.sbo__fold {
  grid-column: 1;
  grid-row: 1;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  margin-left: -3px;
  border-radius: var(--radius-xs);
  color: var(--fg-faint);
}
.sbo__fold:hover { color: var(--fg); background: var(--bg-hover); }
.sbo__fold:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -1px; }
.sbo__caret { width: 13px; height: 13px; transition: transform var(--dur-fast) var(--ease-out); }
.sbo__caret.is-open { transform: rotate(90deg); }
.sbo__icon { grid-column: 1; grid-row: 1; width: 13px; height: 13px; stroke-width: 1.85; color: var(--accent-ink); }
.sbo__icon--inline { flex: none; }
.sbo__titleline { grid-column: 2; grid-row: 1; display: flex; align-items: center; gap: 6px; min-width: 0; }
.sbo__title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-sm); font-weight: 560; color: var(--fg); line-height: 1.35; }
.sbo__subline { grid-column: 2; grid-row: 2; display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
.sbo__state { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-xs); line-height: 1.35; color: var(--fg-subtle); }
.sbo__state.is-running { color: var(--ripe-running-fg); }
.sbo__state.is-waiting { color: var(--ripe-waiting-fg); font-weight: 560; }
.sbo__state.is-done { color: var(--ripe-done-fg); }
.sbo__state.is-error { color: var(--ripe-error-fg); }
.sbo__meter { flex: none; display: flex; width: 48px; margin-left: auto; }

/* The team: compact rows under the run, lined up with its title. */
.sbo__team { list-style: none; margin: 1px 0 0; padding: 0; display: grid; gap: 1px; }
.sbo__member {
  display: grid;
  grid-template-columns: 10px minmax(0, 1fr) minmax(0, auto);
  align-items: center;
  column-gap: var(--space-2);
  height: 28px;
  padding: 0 var(--space-2) 0 30px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
}
.sbo__member:hover, .sbo__member.is-visible { background: var(--bg-hover); }
.sbo__member.is-current { background: var(--bg-active); }
.sbo__member:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.sbo__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-sm); color: var(--fg-muted); }
.sbo__member:hover .sbo__name, .sbo__member.is-current .sbo__name { color: var(--fg); }
.sbo__role { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-2xs); color: var(--fg-faint); }
</style>
