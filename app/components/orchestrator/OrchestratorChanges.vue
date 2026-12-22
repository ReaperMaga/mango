<script setup lang="ts">
import { ChevronRight, MessageSquarePlus } from 'lucide-vue-next'
import { baseName } from '~/utils/paths'
import type { Phase, PhaseTask, RunChanges } from '~/types/orchestration'
import type { RunData } from '~/composables/runWorkspace'
import { changeSnapshot, splitPatch } from '~/utils/runWorkspace'
import { graphTitle } from '~/utils/runGraph'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { useOrchestrator } from '~/stores/orchestrator'
import { useGitLog } from '~/stores/gitLog'

/** What a run, a phase or one worker changed: each file's saved diff, where a line can take a comment. */
const props = defineProps<{ data: RunData }>()
const { t, personaName, phaseName } = useOrchestratorWords()
const orch = useOrchestrator()
const log = useGitLog()
const run = computed(() => props.data.run)
const ui = runView(run.value)
const on = computed(() => ui.dialog === 'changes')
/** `''` the whole run, `p:<phase>`, or `<phase>/<task>`. */
const scope = ref('')
const target = ref<string>()
const open = reactive(new Set<string>())
const list = ref<HTMLElement>()
watch([on, () => ui.changes], async () => {
  if (!on.value) return
  const at = ui.changes ?? {}
  scope.value = at.phase ? at.task ? `${at.phase}/${at.task}` : `p:${at.phase}` : ''
  target.value = at.path
  open.clear()
  if (at.path) for (const e of entries.value) open.add(e.phase + '/' + at.path)
  else if (entries.value.length === 1 && entries.value[0]!.files.length === 1) open.add(entries.value[0]!.phase + '/' + entries.value[0]!.files[0]!.file)
  await nextTick()
  if (at.path) list.value?.querySelector('.is-on')?.scrollIntoView({ block: 'start' })
}, { immediate: true })
const scopes = computed(() => [
  { value: '', label: t('runUI.entire') },
  ...run.value.phases.flatMap((p, i) => !p.changes && !p.tasks?.some(x => x.changes) ? [] : [
    { value: 'p:' + p.id, label: phaseName(p), aside: t('runUI.integrated'), group: t('orchestrator.overview.position', { n: i + 1, total: run.value.phases.length }) },
    ...(p.tasks ?? []).map(x => ({ value: `${p.id}/${x.id}`, label: graphTitle(x.title), aside: t(x.changes ? 'runUI.proposal' : 'runUI.integrated') })),
  ]),
])
const picked = computed(() => {
  const [phase, task] = scope.value.startsWith('p:') ? [scope.value.slice(2)] : scope.value.split('/')
  return { phase: run.value.phases.find(p => p.id === phase), task }
})
const hashes = computed(() => {
  const phases = picked.value.phase ? [picked.value.phase] : run.value.phases
  const bases = phases.flatMap(p => p.tasks?.filter(x => !picked.value.task || picked.value.task === x.id).map(x => x.workspace?.head) ?? [])
  return [...new Set([run.value.source?.revision, ...bases].filter((h): h is string => typeof h === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(h)))]
})
const writable = computed(() => !!run.value.format && orch.canMessage(run.value.id))
const owners = (p: Phase, task?: PhaseTask) => task ? personaName(run.value.personas.find(x => x.id === task.persona))
  : t((p.tasks?.length ?? 0) > 1 ? 'runUI.multiple' : 'runUI.unknown')
function snapshot(p: Phase, c: RunChanges, task?: PhaseTask) {
  const files = splitPatch(c)
  return { phase: p.id, title: task ? graphTitle(task.title) : phaseName(p), task: task?.id, changes: c, files, owners: owners(p, task) }
}
const entries = computed(() => {
  if (!on.value) return []
  const { phase: p, task } = picked.value
  if (!p) return run.value.phases.flatMap(x => (x.changes ? [snapshot(x, x.changes)] : []))
  const found = changeSnapshot(p, task ?? 'phase')
  return found ? [snapshot(p, found.changes, found.task)] : []
})
const total = computed(() => {
  const files = entries.value.flatMap(e => e.files)
  return {
    files: new Set(entries.value.flatMap(e => e.changes.files)).size || files.length,
    added: files.reduce((n, f) => n + f.added, 0), deleted: files.reduce((n, f) => n + f.deleted, 0),
  }
})
const notes = computed(() => [...ui.drafts, ...(run.value.batches ?? []).flatMap(b => b.items)])
const fileNotes = (phase: string, file?: string) => file ? notes.value.filter(n => n.phase === phase && n.path === file) : []
const folder = (file: string) => file.slice(0, -baseName(file).length).replace(/[\\/]$/, '')
const kind = (patch: string) => /^new file mode /m.test(patch) ? 'A' : /^deleted file mode /m.test(patch) ? 'D' : 'M'
const tone = { A: 'is-done', D: 'is-fail', M: 'is-run' } as Record<string, string>
function toggle(key: string) { if (!open.delete(key)) open.add(key) }
function anchor(entry: ReturnType<typeof snapshot>, file: string | undefined, line: { side: 'before' | 'after'; text: string; n: number }) {
  const prior = ui.reattach
  feedback(run.value, {
    phase: entry.phase, task: entry.task, path: file, side: line.side,
    revision: line.side === 'before' ? entry.changes.base : entry.changes.current,
    start: line.n, end: line.n, context: line.text.slice(0, 320),
    ...(prior ? { text: prior.text, priority: prior.priority, attachments: prior.attachments?.slice() } : {}),
    ...(prior && ui.drafts.some(d => d.id === prior.id) ? { id: prior.id } : {}),
  })
  ui.reattach = null
}
function close() { ui.dialog = ''; ui.reattach = null }
</script>

<template>
  <UiDialog :open="on" :title="t('runUI.changes')" :width="960" :height="760" @close="close">
    <div v-if="ui.reattach" class="chg__bar"><span class="m-grow is-wait">{{ t('runUI.pickLine') }} {{ ui.reattach.text }}</span><UiButton size="sm" @click="ui.reattach = null">{{ t('common.actions.cancel') }}</UiButton></div>
    <div class="chg__bar">
      <UiSelect v-model="scope" class="chg__s" :label="t('runUI.scope')" :options="scopes" />
      <span class="m-second tabular">{{ t('git.commit.filesChanged', total.files) }}<span v-if="total.added" class="is-done"> +{{ total.added }}</span><span v-if="total.deleted" class="is-fail"> −{{ total.deleted }}</span></span>
      <span v-if="hashes.length" class="m-small m-quiet chg__c">{{ t('runUI.baseCommits') }}
        <button v-for="hash in hashes" :key="hash" type="button" class="m-mono" :title="hash" @click="log.show(run.projectPath, hash)">{{ hash.slice(0, 10) }}</button></span>
    </div>
    <OrchestratorSource v-if="run.source?.kind === 'ci' || run.source?.kind === 'issue'" :source="run.source" />
    <p v-if="!entries.length" class="m-quiet">{{ t('runUI.snapshot') }}</p>
    <div ref="list" class="chg">
      <section v-for="entry in entries" :key="[scope, entry.phase, entry.task].join('/')">
        <div class="m-head"><h3 class="m-cut">{{ entry.title }}</h3><span class="m-head__e m-small m-quiet selectable" :title="`${entry.changes.base} → ${entry.changes.current}`">{{ entry.owners }} ·&nbsp;<span class="m-mono">{{ entry.changes.base.slice(0, 10) }} → {{ entry.changes.current.slice(0, 10) }}</span></span></div>
        <p v-if="target && !entry.files.some(f => f.file === target)" class="m-note is-wait">{{ t('runUI.unavailableFile') }}</p>
        <p v-if="!entry.files.length" class="m-note">{{ t(entry.changes.files.length ? 'runUI.snapshot' : 'runUI.noChanges') }}</p>
        <template v-for="(file, i) in entry.files" :key="file.file ?? i">
          <div class="m-row chg__f" :class="{ 'is-on': target && file.file === target }">
            <button type="button" class="chg__o" :aria-expanded="open.has(entry.phase + '/' + file.file)" :title="file.file" @click="toggle(entry.phase + '/' + file.file)">
              <ChevronRight aria-hidden="true" /><span class="chg__n">{{ file.file ? baseName(file.file) : t('runUI.unavailable') }}</span><span class="m-small m-quiet m-cut">{{ file.file && folder(file.file) }}</span>
            </button>
            <span class="m-row__e tabular">
              <button v-if="fileNotes(entry.phase, file.file).length" type="button" @click="ui.editing = null; ui.dialog = 'review'">{{ t('teamUI.side.notes', { n: fileNotes(entry.phase, file.file).length }, fileNotes(entry.phase, file.file).length) }}</button>
              <span v-if="file.added" class="is-done">+{{ file.added }}</span><span v-if="file.deleted" class="is-fail">−{{ file.deleted }}</span><span :class="tone[kind(file.patch)]">{{ kind(file.patch) }}</span>
              <span v-if="writable && file.file" class="m-row__hover"><UiIconButton :label="t('runUI.add')" @click="feedback(run, { phase: entry.phase, task: entry.task, path: file.file, revision: entry.changes.current })"><MessageSquarePlus /></UiIconButton></span>
            </span>
          </div>
          <div v-if="open.has(entry.phase + '/' + file.file)" class="chg__d">
            <GitDiff :text="file.patch" :comments="writable && !!file.file" @comment="line => anchor(entry, file.file, line)" />
            <button v-for="note in fileNotes(entry.phase, file.file)" :key="note.id" type="button" class="m-row m-row--flat" @click="ui.editing = null; ui.dialog = 'review'">
              <span class="m-row__t"><span v-if="note.start" class="m-quiet tabular">{{ note.start }}{{ note.end && note.end !== note.start ? '–' + note.end : '' }}</span><span class="m-cut">{{ note.text }}</span></span>
              <span class="m-row__e">{{ t(note.revision && note.revision !== (note.side === 'before' ? entry.changes.base : entry.changes.current) ? 'runUI.outdated' : 'runUI.' + note.status) }}</span>
            </button>
          </div>
        </template>
      </section>
    </div>
  </UiDialog>
</template>

<style scoped>
.chg__bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; }
.chg__s { width: 280px; }
.chg__c { margin-left: auto; }
.chg__c button { margin-left: 4px; }
.chg__c button:hover { color: var(--fg); }
.chg { margin: 0 -8px; }
.chg section + section { margin-top: 16px; }
.chg__f { grid-template-columns: minmax(0, 1fr) auto; }
.chg__o { display: flex; align-items: center; gap: 8px; min-width: 0; height: var(--h-row); text-align: left; }
.chg__o svg { flex: none; width: 16px; height: 16px; color: var(--fg-subtle); }
.chg__o[aria-expanded='true'] svg { transform: rotate(90deg); }
.chg__n { flex: none; max-width: 70%; overflow: hidden; text-overflow: ellipsis; color: var(--fg); }
.chg__d { padding: 4px 8px 12px 32px; }
</style>
