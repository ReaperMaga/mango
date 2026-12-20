<script setup lang="ts">
import { FileCode2, FileMinus2, FilePlus2, GitCommitHorizontal, GitCompare, MessageSquare, MessageSquarePlus } from 'lucide-vue-next'
import { baseName } from '~/utils/paths'
import type { Orchestration, Phase, PhaseTask, RunChanges } from '~/types/orchestration'
import { splitPatch } from '~/utils/runWorkspace'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { useOrchestrator } from '~/stores/orchestrator'
import { useGitLog } from '~/stores/gitLog'

const props = defineProps<{ run: Orchestration; phase: Phase }>()
const { t, personaName } = useOrchestratorWords()
const orch = useOrchestrator()
const log = useGitLog()
const ui = useRunWorkspace()
const scope = ref(ui.current.task ?? 'phase')
const scopes = computed(() => [
  { value: 'entire', label: t('runUI.entire') },
  { value: 'phase', label: props.phase.title, aside: t('runUI.integrated') },
  ...(props.phase.tasks ?? []).map(task => ({
    value: task.id, label: task.title, aside: t(task.changes ? 'runUI.proposal' : 'runUI.integrated'),
  })),
])
const hashes = computed(() => {
  const phases = scope.value === 'entire' ? props.run.phases : [props.phase]
  const bases = phases.flatMap(p => p.tasks?.filter(task =>
    scope.value === 'entire' || scope.value === 'phase' || scope.value === task.id).map(task => task.workspace?.head) ?? [])
  return [...new Set([props.run.source?.revision, ...bases].filter((h): h is string =>
    typeof h === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(h)))]
})
const writable = computed(() => !!props.run.format && orch.canMessage(props.run.id))
const owners = (p: Phase, task?: PhaseTask) => {
  if (!task) return (p.tasks?.length ?? 0) > 1 ? t('runUI.multiple') : t('runUI.unknown')
  return personaName(props.run.personas.find(x => x.id === task.persona))
}
function snapshot(p: Phase, c: RunChanges, task?: PhaseTask) {
  const files = splitPatch(c)
  return {
    phase: p.id, title: task?.title ?? p.title, task: task?.id, changes: c, files, owners: owners(p, task),
    added: files.reduce((total, file) => total + file.added, 0),
    deleted: files.reduce((total, file) => total + file.deleted, 0),
  }
}
const entries = computed(() => {
  if (scope.value === 'entire') return props.run.phases.flatMap(p => p.changes ? [snapshot(p, p.changes)] : [])
  const p = props.phase
  const task = p.tasks?.find(task => task.id === scope.value)
  if (task?.changes) return [snapshot(p, task.changes, task)]
  return p.changes ? [snapshot(p, p.changes)] : []
})
const summary = computed(() => {
  const paths = new Set(entries.value.flatMap(e => e.changes.files))
  const added = entries.value.reduce((sum, e) => sum + e.added, 0)
  const deleted = entries.value.reduce((sum, e) => sum + e.deleted, 0)
  return { files: paths.size || entries.value.reduce((sum, e) => sum + e.files.length, 0), added, deleted }
})
function anchor(entry: ReturnType<typeof snapshot>, file: string | undefined, line: { side: 'before' | 'after'; text: string; n: number }) {
  const prior = ui.reattach
  ui.feedback({ phase: entry.phase, task: entry.task, path: file, side: line.side,
    revision: line.side === 'before' ? entry.changes.base : entry.changes.current,
    start: line.n, end: line.n, context: line.text.slice(0, 320),
    ...(prior ? { text: prior.text, priority: prior.priority, attachments: prior.attachments?.slice() } : {}),
    ...(prior && ui.drafts.some(d => d.id === prior.id) ? { id: prior.id } : {}),
  })
  ui.reattach = null
}
const notes = computed(() => [...ui.drafts, ...(props.run.batches ?? []).flatMap(b => b.items)])
const target = ref(ui.current.path)
watch(scope, () => { target.value = undefined })
const folder = (file: string) => file.slice(0, -baseName(file).length).replace(/[\\/]$/, '')
const fileIcon = (patch: string) => /^new file mode /m.test(patch) ? FilePlus2 : /^deleted file mode /m.test(patch) ? FileMinus2 : FileCode2
const fileNotes = (phase: string, file?: string) => file ? notes.value.filter(n => n.phase === phase && n.path === file) : []

// A review or task can link to a file deep in the list. Keep the saved order.
const root = ref<HTMLElement>()
onMounted(async () => {
  if (!target.value) return
  await nextTick()
  const row = root.value?.querySelector('.linked-file button')
  if (row && ui.scroll && row.getBoundingClientRect().bottom > ui.scroll.getBoundingClientRect().bottom)
    row.scrollIntoView({ block: 'center' })
})
</script>

<template>
  <div ref="root" class="changes phase-content">
    <div v-if="ui.reattach" class="run-row">
      <span class="run-grow run-warning">{{ t('runUI.pickLine') }} {{ ui.reattach.text }}</span>
      <UiButton size="sm" @click="ui.reattach = null">{{ t('common.actions.cancel') }}</UiButton>
    </div>
    <div class="phase-summary run-stack">
      <div v-if="entries.length" class="run-row">
        <h4 class="run-title"><GitCompare /> {{ t('git.commit.filesChanged', summary.files) }}</h4>
        <span class="delta tabular">
          <span v-if="summary.added" class="run-ok">+{{ summary.added }}</span>
          <span v-if="summary.deleted" class="run-error">−{{ summary.deleted }}</span>
        </span>
      </div>
      <OrchestratorSelect v-model="scope" :label="t('runUI.scope')" :options="scopes" />
      <OrchestratorSource v-if="run.source?.kind === 'ci' || run.source?.kind === 'issue'" :source="run.source" />
      <p v-if="!entries.length" class="run-row run-muted"><GitCompare :size="15" /> {{ t('runUI.snapshot') }}</p>
      <div v-if="hashes.length" class="run-row">
        <span class="run-muted">{{ t('runUI.baseCommits') }}</span>
        <button v-for="hash in hashes" :key="hash" type="button" class="run-link" :title="hash" @click="log.show(run.projectPath, hash)">
          <code>{{ hash.slice(0, 10) }}</code>
        </button>
      </div>
    </div>
    <section v-for="entry in entries" :key="[scope, entry.phase, entry.task].join('/')">
      <div v-if="scope === 'entire'" class="result-heading">
        <h4>{{ entry.title }}</h4>
        <span class="result-count tabular">{{ entry.changes.files.length || entry.files.length }}</span>
      </div>
      <p v-if="target && !entry.files.some(f => f.file === target)" class="run-note run-warning">{{ t('runUI.unavailableFile') }}</p>
      <p v-if="!entry.files.length" class="run-muted">{{ t(entry.changes.files.length ? 'runUI.snapshot' : 'runUI.noChanges') }}</p>
      <div v-else class="result-list">
        <OrchestratorResultRow v-for="(file, index) in entry.files" :key="file.file ?? index"
          :class="{ 'linked-file': target && file.file === target }"
          :default-open="target ? file.file === target : entries.length === 1 && entry.files.length === 1"
          :icon="fileIcon(file.patch)" :title="file.file ? baseName(file.file) : t('runUI.unavailable')" :subtitle="file.file && folder(file.file)">
          <template #meta>
            <span v-if="fileNotes(entry.phase, file.file).length" class="note-count"><MessageSquare />{{ fileNotes(entry.phase, file.file).length }}</span>
            <span class="delta tabular">
              <span v-if="file.added" class="run-ok">+{{ file.added }}</span>
              <span v-if="file.deleted" class="run-error">−{{ file.deleted }}</span>
            </span>
          </template>
          <GitDiff :text="file.patch" :comments="writable && !!file.file" @comment="line => anchor(entry, file.file, line)" />
          <template v-if="file.file">
            <div class="run-row">
              <UiButton v-if="writable" size="sm" @click="ui.feedback({ phase: entry.phase, task: entry.task, path: file.file, revision: entry.changes.current })">
                <MessageSquarePlus /> {{ t('runUI.add') }}
              </UiButton>
              <button type="button" class="run-link" @click="ui.go({ view: 'results', phase: entry.phase })">{{ t('runUI.evidence') }}</button>
            </div>
            <button v-for="note in fileNotes(entry.phase, file.file)" :key="note.id" type="button" class="note run-row" @click="ui.dialog = 'review'">
              <span v-if="note.start" class="run-muted tabular">{{ note.start }}<template v-if="note.end && note.end !== note.start">–{{ note.end }}</template></span>
              <span class="run-grow">{{ note.text }}</span>
              <span class="run-muted">{{ t(note.revision && note.revision !== (note.side === 'before' ? entry.changes.base : entry.changes.current) ? 'runUI.outdated' : 'runUI.' + note.status) }}</span>
            </button>
          </template>
        </OrchestratorResultRow>
      </div>
      <div class="revision run-row run-muted">
        <GitCommitHorizontal :size="14" aria-hidden="true" />
        <code class="selectable" :title="entry.changes.base + ' → ' + entry.changes.current">{{ entry.changes.base.slice(0, 10) }} → {{ entry.changes.current.slice(0, 10) }}</code>
        <span>{{ entry.owners }}</span>
      </div>
    </section>
  </div>
</template>

<style scoped>
.changes { font-size: var(--text-sm); --row-indent: var(--space-3); }
.result-list :deep(.label), .result-list :deep(.subtitle) { font-family: var(--font-mono); }
.result-list :deep(.gd) { margin: 0; min-width: 0; }
.delta, .note-count { display: inline-flex; gap: var(--space-2); align-items: center; }
.delta { font-weight: 560; }
.phase-summary .delta { margin-left: auto; }
.note-count { gap: var(--space-1); margin-right: var(--space-2); }
.revision { margin-top: var(--space-2); }
.revision span { margin-left: auto; }
.run-note { margin: var(--space-2) 0; }
.note { text-align: left; padding: var(--space-2); border-radius: var(--radius-sm); background: var(--bg-panel); }
.note:hover { background: var(--bg-hover); }
</style>
