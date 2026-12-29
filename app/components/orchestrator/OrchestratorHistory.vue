<script setup lang="ts">
import { Eye, RotateCcw, Trash2 } from 'lucide-vue-next'
import { titleOf } from '~/utils/orchestration'
import { graphTitle } from '~/utils/runGraph'
import { runOutcomeView, runRipeness, runState, type PersonaRipeness } from '~/utils/orchestratorView'
import { fullDateTime, shortAgo, useNow } from '~/utils/time'
import { useOrchestrator } from '~/stores/orchestrator'
import { useSlices } from '~/stores/slices'
import { useThreads } from '~/stores/threads'
import { lineOf } from '~/slices/view'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * A project's earlier (archived) runs, of slices and of the earlier kind: look at one, put it back as the current run (the
 * current one is archived in its place), or delete it, asked twice. A run of slices takes its chats along.
 */
const props = defineProps<{ open: boolean; projectPath: string; viewing: string | null }>()
const emit = defineEmits<{ view: [id: string | null]; close: [] }>()
const orch = useOrchestrator()
const threads = useThreads()
const now = useNow()
const { t, stateText } = useOrchestratorWords()

const slices = useSlices()
const { line } = useSliceWords(() => props.projectPath)

interface Row { id: string; slices: boolean; at: number; updatedAt: number; dot: PersonaRipeness; title: string; says: string }
/** Each earlier run in the words of its kind; one of the earlier kind with its ending as the saved record proves it. */
const rows = computed<Row[]>(() => [
  ...slices.earlier(props.projectPath).map((run): Row => {
    const l = lineOf(run)
    // A finished run's line already says when.
    const when = 'at' in l.says ? '' : shortAgo(run.updatedAt, now.value)
    return { id: run.id, slices: true, at: run.createdAt, updatedAt: run.updatedAt, dot: l.dot, title: run.title || graphTitle(run.goal) || t('slices.untitled'), says: [line(l, now.value), when].filter(Boolean).join(' · ') }
  }),
  ...orch.archivedFor(props.projectPath).map((run): Row => {
    const state = runState(run, null)
    const v = runOutcomeView(run, null)
    const why = v?.reasons.find(x => x !== 'outstanding') ?? v?.reasons[0]
    const dot = runRipeness(state)
    return {
      id: run.id, slices: false, at: run.createdAt, updatedAt: run.updatedAt, dot: dot === 'working' ? 'idle' : dot, title: graphTitle(titleOf(run)) || t('orchestrator.untitled'),
      says: [stateText(state), why ? graphTitle(t(`runUI.why_${why}`)) : '', shortAgo(run.updatedAt, now.value)].filter(Boolean).join(' · '),
    }
  }),
].sort((a, b) => b.at - a.at))

const error = ref('')
/** One thing at a time: putting a run back or deleting one may take a moment. */
const busy = ref(false)
watch(() => props.open, () => { error.value = '' })
function close() { deleting.value = null; emit('close') }
function view(id: string | null) { emit('view', id); close() }
async function tryTo(work: () => unknown): Promise<boolean> {
  if (busy.value) return false
  busy.value = true
  error.value = ''
  try {
    await work()
    return true
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    return false
  } finally { busy.value = false }
}

const current = computed(() => orch.current(props.projectPath))
const blocked = computed(() => current.value?.status === 'running' || slices.current(props.projectPath)?.status === 'running')
async function restore(row: Row) {
  if (blocked.value) return
  const back = await tryTo(async () => {
    // The tab shows one run of either kind, so the one there now makes room for the one that is put back.
    if (row.slices) {
      await slices.restore(row.id)
      if (current.value) orch.archive(current.value.id)
      return
    }
    const there = slices.current(props.projectPath)
    if (there && there.status !== 'draft' && !slices.putAway(there.id)) throw new Error(t('orchestrator.history.restoreBlocked'))
    if (current.value) orch.archive(current.value.id)
    orch.unarchive(row.id)
  })
  if (back) view(null)
}

const deleting = ref<Row | null>(null)
const withChats = ref(false)
const chatsOf = (row: Row) => Object.values((row.slices ? slices : orch).byId(row.id)?.chats ?? {}).filter(c => threads.byId(c)).length
/** The person chooses for a run of the earlier kind. Those of a run of slices always go with it, which is said. */
const chats = computed(() => (deleting.value && !deleting.value.slices ? chatsOf(deleting.value) : 0))
const going = computed(() => (deleting.value?.slices ? chatsOf(deleting.value) : 0))
async function remove() {
  const row = deleting.value!
  if (!await tryTo(() => (row.slices ? slices.remove(row.id) : orch.remove(row.id, { removeChats: withChats.value })))) return
  deleting.value = null
  if (props.viewing === row.id) emit('view', null)
  if (!rows.value.length) emit('close')
}
</script>

<template>
  <UiDialog :open="open" :title="t('orchestrator.history.title')" :width="600" @close="close">
    <div class="hist">
      <div v-for="r in rows" :key="r.id" class="m-row is-two" :class="{ 'is-on': viewing === r.id }">
        <UiRipenessDot :status="r.dot" />
        <button type="button" class="m-row__m hist__m" :title="[r.title, fullDateTime(r.at)].join('\n')" @click="view(viewing === r.id ? null : r.id)">
          <span class="hist__t m-cut">{{ r.title }}</span><span class="m-row__s">{{ r.says }}</span>
        </button>
        <span class="m-row__e hist__e">
          <UiIconButton :label="t('orchestrator.history.view')" :active="viewing === r.id" @click="view(r.id)"><Eye /></UiIconButton>
          <UiIconButton :label="t(blocked ? 'orchestrator.history.restoreBlocked' : 'orchestrator.history.restore')" :disabled="blocked || busy" @click="restore(r)"><RotateCcw /></UiIconButton>
          <UiIconButton :label="t('orchestrator.history.delete')" @click="withChats = false; error = ''; deleting = r"><Trash2 /></UiIconButton>
        </span>
      </div>
      <p v-if="!rows.length" class="m-note">{{ t('teamUI.side.noEarlier') }}</p>
      <p v-if="error" class="m-note is-fail" role="alert">{{ error }}</p>
    </div>
    <template v-if="deleting" #note>
      <UiCheckbox v-if="chats" v-model="withChats" :label="t('orchestrator.history.alsoChats', { n: chats }, chats)" />
      <span v-else class="hist__d"><span class="m-cut">{{ deleting.title }}</span><span v-if="going" class="m-cut m-small m-quiet">{{ t('slices.chatsGo', { n: going }, going) }}</span></span>
    </template>
    <template v-if="deleting" #footer>
      <UiButton variant="ghost" @click="deleting = null">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="danger" :loading="busy" @click="remove">{{ t('orchestrator.history.deleteConfirm') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.hist { margin: 0 -8px; }
.hist__m { text-align: left; }
.hist__t { display: block; color: var(--fg); }
.hist__e { align-self: center; height: auto; }
.hist__d { display: grid; min-width: 0; }
</style>
