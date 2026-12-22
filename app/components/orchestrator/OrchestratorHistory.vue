<script setup lang="ts">
import { History, Eye, RotateCcw, Trash2 } from 'lucide-vue-next'
import { titleOf } from '~/utils/orchestration'
import { graphTitle } from '~/utils/runGraph'
import { runOutcomeView, runState, runTone } from '~/utils/orchestratorView'
import type { Orchestration } from '~/types/orchestration'
import { fullDateTime, shortAgo, useNow } from '~/utils/time'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * A project's earlier (archived) runs, accessible from the header: look at one, put it back as the
 * current run (the current one is archived in its place), or delete it, asked twice, with or without the
 * team's chats.
 */
const props = defineProps<{ projectPath: string; viewing: string | null }>()
const emit = defineEmits<{ view: [id: string | null] }>()

const orch = useOrchestrator()
const threads = useThreads()
const now = useNow()
const { t, stateText } = useOrchestratorWords()

const runs = computed(() => orch.archivedFor(props.projectPath))
const entries = computed(() => runs.value.map(run => ({ run, result: ending(run) })))
/** Each earlier run's ending as the saved record proves it, and the first reason when it is not simply done. */
function ending(r: Orchestration) {
  const state = runState(r, null)
  const v = runOutcomeView(r, null)
  const why = v?.reasons.find(x => x !== 'outstanding') ?? v?.reasons[0]
  return { text: stateText(state), tone: runTone(state), why: why ? t(`runUI.why_${why}`) : '' }
}
const current = computed(() => orch.current(props.projectPath))
const open = ref(false)
function view(id: string | null) {
  open.value = false
  deleting.value = null
  emit('view', id)
}

const blocked = computed(() => current.value?.status === 'running')
function restore(id: string) {
  if (blocked.value) return
  if (current.value) orch.archive(current.value.id)
  orch.unarchive(id)
  view(null)
}

const deleting = ref<string | null>(null)
const withChats = ref(false)
const chatCount = (id: string) => Object.values(orch.byId(id)?.chats ?? {}).filter(c => threads.byId(c)).length
function askDelete(id: string) {
  deleting.value = id
  withChats.value = false
}
function remove(id: string) {
  orch.remove(id, { removeChats: withChats.value })
  deleting.value = null
  if (!runs.value.length) open.value = false
  if (props.viewing === id) emit('view', null)
}
</script>

<template>
  <section v-if="runs.length" class="hist">
    <UiButton size="sm" variant="ghost" :title="t('orchestrator.history.title')" :aria-label="t('orchestrator.history.title')" @click="open = true">
      <History /><span class="secondary-label">{{ t('orchestrator.history.title') }}</span>
    </UiButton>
    <UiDialog :open="open" :title="t('orchestrator.history.title')" :width="620" @close="open = false; deleting = null">
      <ul class="hist__list" role="list">
        <li v-for="{ run: r, result } in entries" :key="r.id" class="hist__item" :class="{ 'is-viewing': viewing === r.id }">
          <div class="hist__row">
            <div class="hist__main">
              <span class="hist__title" :title="graphTitle(titleOf(r))">{{ graphTitle(titleOf(r)) || t('orchestrator.untitled') }}</span>
              <span class="hist__meta tabular" :title="fullDateTime(r.createdAt)"><span :class="result.tone && `is-${result.tone}`">{{ result.text }}</span> · {{ shortAgo(r.updatedAt, now) }}</span>
              <span v-if="result.why" class="hist__why" :title="graphTitle(result.why)">{{ graphTitle(result.why) }}</span>
            </div>
            <div class="hist__tools">
              <UiButton size="sm" variant="ghost" :aria-pressed="viewing === r.id" @click="view(viewing === r.id ? null : r.id)"><Eye /> {{ t('orchestrator.history.view') }}</UiButton>
              <UiButton size="sm" variant="ghost" :disabled="blocked" :title="blocked ? t('orchestrator.history.restoreBlocked') : undefined" @click="restore(r.id)"><RotateCcw /> {{ t('orchestrator.history.restore') }}</UiButton>
              <UiIconButton size="sm" :label="t('orchestrator.history.delete')" @click="askDelete(r.id)"><Trash2 /></UiIconButton>
            </div>
          </div>
          <div v-if="deleting === r.id" class="hist__confirm" role="group" :aria-label="t('orchestrator.history.delete')">
            <label v-if="chatCount(r.id)" class="hist__check">
              <input v-model="withChats" type="checkbox">
              {{ t('orchestrator.history.alsoChats', chatCount(r.id)) }}
            </label>
            <span class="hist__spacer" />
            <UiButton size="sm" variant="ghost" @click="deleting = null">{{ t('common.actions.cancel') }}</UiButton>
            <UiButton size="sm" variant="danger" @click="remove(r.id)"><Trash2 /> {{ t('orchestrator.history.deleteConfirm') }}</UiButton>
          </div>
        </li>
      </ul>
    </UiDialog>
  </section>
</template>

<style scoped>
.hist__list { list-style: none; margin: 0; padding: 0; display: grid; gap: 1px; }
.hist__item { border-radius: var(--radius-sm); }
.hist__item.is-viewing { background: var(--bg-active); }
.hist__row { display: flex; align-items: center; gap: var(--space-2); min-height: 40px; padding: var(--space-2); }
.hist__main { flex: 1; min-width: 0; display: grid; }
.hist__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-sm); font-weight: 520; color: var(--fg-muted); }
.hist__meta { font-size: var(--text-xs); color: var(--fg-faint); }
.hist__meta .is-waiting { color: var(--ripe-waiting-fg); }
.hist__meta .is-done { color: var(--ripe-done-fg); }
.hist__meta .is-error { color: var(--ripe-error-fg); }
.hist__why { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-xs); color: var(--fg-subtle); }
.hist__tools { display: flex; align-items: center; gap: 2px; }
.hist__confirm { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); padding: var(--space-1) var(--space-1) var(--space-2) var(--space-5); }
.hist__check { display: inline-flex; align-items: center; gap: 6px; font-size: var(--text-xs); color: var(--fg-muted); }
.hist__check input { accent-color: var(--accent); }
.hist__spacer { flex: 1; }
</style>
