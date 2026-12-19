<script setup lang="ts">
import { ChevronRight, Eye, RotateCcw, Trash2 } from 'lucide-vue-next'
import { titleOf } from '~/utils/orchestration'
import { runState } from '~/utils/orchestratorView'
import { fullDateTime, shortAgo, useNow } from '~/utils/time'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * A project's earlier (archived) runs, folded away under the current one: look at one, put it back as the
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
const current = computed(() => orch.current(props.projectPath))
const open = ref(false)
watch(() => props.viewing, (id) => { if (id) open.value = true }, { immediate: true })

const blocked = computed(() => current.value?.status === 'running')
function restore(id: string) {
  if (blocked.value) return
  if (current.value) orch.archive(current.value.id)
  orch.unarchive(id)
  emit('view', null)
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
  if (props.viewing === id) emit('view', null)
}
</script>

<template>
  <section v-if="runs.length" class="hist">
    <button type="button" class="hist__head" :aria-expanded="open" @click="open = !open">
      <ChevronRight class="hist__caret" :class="{ 'is-open': open }" aria-hidden="true" />
      <span>{{ t('orchestrator.history.title') }}</span>
      <span class="hist__count tabular">{{ runs.length }}</span>
    </button>
    <ul v-if="open" class="hist__list" role="list">
      <li v-for="r in runs" :key="r.id" class="hist__item" :class="{ 'is-viewing': viewing === r.id }">
        <div class="hist__row">
          <div class="hist__main">
            <span class="hist__title">{{ titleOf(r) || t('orchestrator.untitled') }}</span>
            <span class="hist__meta tabular" :title="fullDateTime(r.createdAt)">{{ stateText(runState(r, null)) }} · {{ shortAgo(r.updatedAt, now) }}</span>
          </div>
          <div class="hist__tools">
            <UiButton size="sm" variant="ghost" :aria-pressed="viewing === r.id" @click="emit('view', viewing === r.id ? null : r.id)"><Eye /> {{ t('orchestrator.history.view') }}</UiButton>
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
  </section>
</template>

<style scoped>
.hist { border-top: 1px solid var(--line-soft); padding-top: var(--space-2); }
.hist__head { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 var(--space-1); border-radius: var(--radius-sm); font-size: var(--text-xs); font-weight: 600; color: var(--fg-subtle); }
.hist__head:hover { color: var(--fg); }
.hist__head:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.hist__caret { width: 13px; height: 13px; transition: transform var(--dur-fast) var(--ease-out); }
.hist__caret.is-open { transform: rotate(90deg); }
.hist__count { font-weight: 500; color: var(--fg-faint); }
.hist__list { list-style: none; margin: 0; padding: 0; display: grid; gap: 1px; }
.hist__item { border-radius: var(--radius-sm); }
.hist__item.is-viewing { background: var(--bg-active); }
.hist__row { display: flex; align-items: center; gap: var(--space-2); min-height: 40px; padding: 2px var(--space-1) 2px var(--space-5); }
.hist__main { flex: 1; min-width: 0; display: grid; }
.hist__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-sm); font-weight: 520; color: var(--fg-muted); }
.hist__meta { font-size: var(--text-xs); color: var(--fg-faint); }
.hist__tools { display: flex; align-items: center; gap: 2px; }
.hist__confirm { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); padding: var(--space-1) var(--space-1) var(--space-2) var(--space-5); }
.hist__check { display: inline-flex; align-items: center; gap: 6px; font-size: var(--text-xs); color: var(--fg-muted); }
.hist__check input { accent-color: var(--accent); }
.hist__spacer { flex: 1; }
</style>
