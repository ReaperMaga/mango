<script setup lang="ts">
import { Eye, RotateCcw, Trash2 } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import { titleOf } from '~/utils/orchestration'
import { graphTitle } from '~/utils/runGraph'
import { runOutcomeView, runRipeness, runState } from '~/utils/orchestratorView'
import { fullDateTime, shortAgo, useNow } from '~/utils/time'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * A project's earlier (archived) runs: look at one, put it back as the current run (the current one is archived in its
 * place), or delete it, asked twice, with or without the team's chats.
 */
const props = defineProps<{ open: boolean; projectPath: string; viewing: string | null }>()
const emit = defineEmits<{ view: [id: string | null]; close: [] }>()
const orch = useOrchestrator()
const threads = useThreads()
const now = useNow()
const { t, stateText } = useOrchestratorWords()

const runs = computed(() => orch.archivedFor(props.projectPath))
/** Each earlier run's ending as the saved record proves it, and the first reason when it is not simply done. */
const rows = computed(() => runs.value.map(run => {
  const state = runState(run, null)
  const v = runOutcomeView(run, null)
  const why = v?.reasons.find(x => x !== 'outstanding') ?? v?.reasons[0]
  const dot = runRipeness(state)
  return { run, dot: dot === 'working' ? 'idle' as const : dot, title: graphTitle(titleOf(run)) || t('orchestrator.untitled'), text: stateText(state), why: why ? graphTitle(t(`runUI.why_${why}`)) : '' }
}))
const current = computed(() => orch.current(props.projectPath))
function close() { deleting.value = null; emit('close') }
function view(id: string | null) { emit('view', id); close() }

const blocked = computed(() => current.value?.status === 'running')
function restore(id: string) {
  if (blocked.value) return
  if (current.value) orch.archive(current.value.id)
  orch.unarchive(id)
  view(null)
}

const deleting = ref<Orchestration | null>(null)
const withChats = ref(false)
const chats = computed(() => Object.values(deleting.value?.chats ?? {}).filter(c => threads.byId(c)).length)
function remove() {
  const id = deleting.value!.id
  orch.remove(id, { removeChats: withChats.value })
  deleting.value = null
  if (props.viewing === id) emit('view', null)
  if (!runs.value.length) emit('close')
}
</script>

<template>
  <UiDialog :open="open" :title="t('orchestrator.history.title')" :width="600" @close="close">
    <div class="hist">
      <div v-for="r in rows" :key="r.run.id" class="m-row is-two" :class="{ 'is-on': viewing === r.run.id }">
        <UiRipenessDot :status="r.dot" />
        <button type="button" class="m-row__m hist__m" :title="[r.title, r.why, fullDateTime(r.run.createdAt)].filter(Boolean).join('\n')" @click="view(viewing === r.run.id ? null : r.run.id)">
          <span class="hist__t m-cut">{{ r.title }}</span><span class="m-row__s">{{ [r.text, r.why, shortAgo(r.run.updatedAt, now)].filter(Boolean).join(' · ') }}</span>
        </button>
        <span class="m-row__e hist__e">
          <UiIconButton :label="t('orchestrator.history.view')" :active="viewing === r.run.id" @click="view(r.run.id)"><Eye /></UiIconButton>
          <UiIconButton :label="t(blocked ? 'orchestrator.history.restoreBlocked' : 'orchestrator.history.restore')" :disabled="blocked" @click="restore(r.run.id)"><RotateCcw /></UiIconButton>
          <UiIconButton :label="t('orchestrator.history.delete')" @click="withChats = false; deleting = r.run"><Trash2 /></UiIconButton>
        </span>
      </div>
      <p v-if="!rows.length" class="m-note">{{ t('teamUI.side.noEarlier') }}</p>
    </div>
    <template v-if="deleting" #note>
      <UiCheckbox v-if="chats" v-model="withChats" :label="t('orchestrator.history.alsoChats', { n: chats }, chats)" />
      <span v-else class="m-cut">{{ graphTitle(titleOf(deleting)) || t('orchestrator.untitled') }}</span>
    </template>
    <template v-if="deleting" #footer>
      <UiButton variant="ghost" @click="deleting = null">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="danger" @click="remove">{{ t('orchestrator.history.deleteConfirm') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.hist { margin: 0 -8px; }
.hist__m { text-align: left; }
.hist__t { display: block; color: var(--fg); }
.hist__e { align-self: center; height: auto; }
</style>
