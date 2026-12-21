<script setup lang="ts">
import { ArrowDown, ArrowUp, ChevronDown, GripVertical, Plus, Trash2, Workflow as FlowIcon } from 'lucide-vue-next'
import type { Orchestration, Workflow } from '~/types/orchestration'
import { STAGES, WORKFLOWS, validateWorkflow } from '~/utils/runWorkflow'
import { useOrchestrator } from '~/stores/orchestrator'
import { call } from '~/composables/useBackend'

const props = defineProps<{ run: Orchestration }>()
const { t } = useI18n()
const orch = useOrchestrator()
const id = useId()
const key = 'mango.orchestrator.workflows.v1'
const current = computed(() => props.run.workflow ?? WORKFLOWS[0]!)
const edited = ref<Workflow | null>(null)
const valid = computed(() => validateWorkflow(edited.value))
const saved = ref<Workflow[]>([])
const project = ref<Workflow[]>([])
const invalid = ref<string[]>([])
const origin = ref('')
const draft = ref('')
const save = ref(false)
const failed = ref(false)
const exists = computed(() => save.value && saved.value.some(w => w.name === edited.value?.name))
const list = ref<HTMLElement | null>(null)
const label = (w: Workflow) => WORKFLOWS.some(b => b.id === w.id && b.name === w.name) ? t('setupUI.' + w.id) : w.name
const stageName = (type: string) => t('setupUI.' + (['plan', 'fix', 'review'].includes(type) ? type + 'Stage' : type.replace(/-([a-z])/g, (_, c) => c.toUpperCase())))
const options = computed(() => STAGES.filter(type => !edited.value?.stages.some(s => s.type === type) &&
  WORKFLOWS.some(w => w.readOnly === edited.value?.readOnly && w.stages.some(s => s.type === type))))
function choose(w: Workflow, from: string) {
  edited.value = JSON.parse(JSON.stringify(w))
  origin.value = from
  draft.value = ''
  failed.value = save.value = false
}
const builtinIndex = computed(() => WORKFLOWS.findIndex(w => w.id === current.value.id && w.name === current.value.name))
const choices = computed(() => [
  ...(builtinIndex.value < 0 ? [{ value: 'current', label: label(current.value) }] : []),
  ...WORKFLOWS.map((w, i) => ({ value: 'builtin:' + i, label: label(w), group: i === 0 && builtinIndex.value < 0 ? t('setupUI.workflow') : undefined })),
  ...saved.value.map((w, i) => ({ value: 'local:' + i, label: w.name, group: i === 0 ? t('setupUI.localFlows') : undefined })),
  ...project.value.map((w, i) => ({ value: 'project:' + i, label: w.name, group: i === 0 ? t('setupUI.project') : undefined })),
])
function select(value: string) {
  const [kind, index] = value.split(':')
  const flow = (kind === 'project' ? project.value : kind === 'local' ? saved.value : WORKFLOWS)[Number(index)]
  choose(flow ?? current.value, value)
}
function local() {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(data) ? data.slice(0, 60).map(validateWorkflow).filter((w): w is Workflow => !!w) : []
  } catch { return [] }
}
let reading = 0
async function open() {
  const seq = ++reading
  saved.value = local()
  project.value = []
  invalid.value = []
  choose(current.value, builtinIndex.value < 0 ? 'current' : 'builtin:' + builtinIndex.value)
  const root = props.run.projectPath
  const dir = '.mango/workflows'
  try {
    const listing = await call('fs_list_dir', { root, dir })
    for (const entry of listing.entries.filter(e => !e.isDir && /^[\w.-]+\.json$/i.test(e.name)).slice(0, 32)) {
      if (seq !== reading || !edited.value) return
      let w: Workflow | null = null
      try {
        const input = await call('fs_read_file', { root, file: dir + '/' + entry.name, limit: 65536 })
        w = validateWorkflow(JSON.parse(input.text ?? ''))
      } catch { /* A bad definition must not hide the rest. */ }
      if (seq !== reading) return
      if (w) project.value.push(w)
      else invalid.value.push(entry.name)
    }
  } catch { /* Optional directory. */ }
}
function apply() {
  const workflow = valid.value
  if (!workflow || exists.value) return
  const builtIn = WORKFLOWS.some(w => JSON.stringify(w) === JSON.stringify(workflow))
  if (!builtIn || save.value) workflow.id = crypto.randomUUID()
  if (save.value) {
    try {
      const entries = local()
      if (entries.length >= 60 || entries.some(w => w.name === workflow.name)) { failed.value = true; return }
      localStorage.setItem(key, JSON.stringify([workflow, ...entries]))
    } catch { failed.value = true; return }
  }
  if (orch.update(props.run.id, { workflow })) edited.value = null
}
function move(from: number, to: number) {
  const stages = edited.value?.stages
  if (!stages || !stages[from] || !stages[to] || from === to) return
  stages.splice(to, 0, stages.splice(from, 1)[0]!)
  nextTick(() => list.value?.querySelectorAll<HTMLButtonElement>('.handle')[to]?.focus())
}
function drag(e: PointerEvent) {
  if (e.button !== 0) return
  const handle = e.currentTarget as HTMLButtonElement
  handle.setPointerCapture(e.pointerId)
}
function over(e: PointerEvent, index: number) {
  if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return
  const row = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-stage]')
  if (row && list.value?.contains(row)) move(index, Number(row.getAttribute('data-stage')))
}
function checks(e: Event, stage: Workflow['stages'][number]) {
  const lines = (e.target as HTMLTextAreaElement).value.split('\n').map(s => s.trim()).filter(Boolean)
  stage.checks = lines
}
</script>

<template>
  <div>
    <UiField :for="id" :label="t('setupUI.workflow')">
      <button :id="id" type="button" class="input input-select select" :title="t('setupUI.chooseWorkflow')" aria-haspopup="dialog" :aria-expanded="!!edited" @click="open">
        <FlowIcon :size="15" /><span>{{ label(current) }}</span><ChevronDown class="select-caret" aria-hidden="true" />
      </button>
    </UiField>
    <UiDialog :open="!!edited" :title="t('setupUI.chooseWorkflow')" :width="660" @close="edited = null">
      <div v-if="edited" class="editor">
        <UiField :for="id + '-choice'" :label="t('setupUI.workflow')">
          <OrchestratorSelect :id="id + '-choice'" size="field" :label="t('setupUI.workflow')"
            :model-value="origin" :options="choices" @update:model-value="select" />
        </UiField>
        <p v-for="file in invalid" :key="file">{{ t('setupUI.invalidFile', { file }) }}</p>
        <p v-if="origin.startsWith('project:')">{{ t('setupUI.sourceWarning') }}</p>
        <p>{{ t(edited.readOnly ? 'setupUI.onlyCodex' : 'setupUI.write') }} {{ t('setupUI.output') }}</p>
        <UiField :for="id + '-name'" :label="t('setupUI.flowName')">
          <input :id="id + '-name'" v-model="edited.name" class="input" maxlength="80">
        </UiField>
        <ol ref="list" :aria-label="t('setupUI.stages')">
          <li v-for="(stage, i) in edited.stages" :key="stage.type" :data-stage="i">
            <button type="button" class="handle" :aria-label="t('setupUI.reorder')" :title="t('setupUI.reorder')"
              @keydown.alt.up.prevent="move(i, i - 1)" @keydown.alt.down.prevent="move(i, i + 1)" @pointerdown="drag" @pointermove="over($event, i)">
              <GripVertical :size="14" />
            </button>
            <details :open="origin.startsWith('project:') || !!stage.instructions || !!stage.checks?.length">
              <summary>{{ i + 1 }}. {{ stageName(stage.type) }} <small v-if="stage.signOff">· {{ t('setupUI.sign') }}</small></summary>
              <label>{{ t('setupUI.instructions') }}<textarea v-model="stage.instructions" rows="2" maxlength="1200" /></label>
              <label>{{ t('setupUI.checks') }}<textarea :value="stage.checks?.join('\n')" rows="2" @change="checks($event, stage)" /></label>
              <label><input v-model="stage.signOff" type="checkbox"> {{ t('setupUI.sign') }}</label>
            </details>
            <UiIconButton size="sm" :label="t('orchestrator.setup.moveUp')" :disabled="i === 0" @click="move(i, i - 1)"><ArrowUp /></UiIconButton>
            <UiIconButton size="sm" :label="t('orchestrator.setup.moveDown')" :disabled="i === edited.stages.length - 1" @click="move(i, i + 1)"><ArrowDown /></UiIconButton>
            <UiIconButton size="sm" :label="t('common.actions.delete')" @click="edited.stages.splice(i, 1)"><Trash2 /></UiIconButton>
          </li>
        </ol>
        <div v-if="options.length && edited.stages.length < 12" class="row">
          <OrchestratorSelect v-model="draft" class="stage" :label="t('setupUI.stage')"
            :options="options.map(value => ({ value, label: stageName(value) }))" />
          <UiButton :disabled="!draft" @click="edited.stages.push({ type: draft }); draft = ''"><Plus />{{ t('common.actions.add') }}</UiButton>
        </div>
        <label><input v-model="save" type="checkbox"> {{ t('setupUI.saveLocal') }}</label>
        <p v-if="!valid" role="alert">{{ t('setupUI.invalid') }}</p>
        <p v-if="exists" role="alert">{{ t('setupUI.exists') }}</p>
        <p v-if="failed" role="alert">{{ t('setupUI.storeFailed') }}</p>
      </div>
      <template #footer>
        <UiButton variant="ghost" @click="edited = null">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="primary" :disabled="!valid || exists" @click="apply">{{ t('setupUI.use') }}</UiButton>
      </template>
    </UiDialog>
  </div>
</template>

<style scoped>
.row, li { display: flex; align-items: center; gap: var(--space-2); }
.stage { flex: 1; }
.select svg:first-child { flex: none; color: var(--accent-ink); }
.select span { flex: 1; text-align: left; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.editor { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-3); }
ol, p { margin: 0; padding: 0; }
p, small, .handle { color: var(--fg-subtle); }
p[role="alert"] { color: var(--ripe-error-fg); }
li { align-items: start; padding-block: var(--space-1); border-bottom: 1px solid var(--line-soft); }
.handle { height: 28px; touch-action: none; cursor: grab; }
.handle:active { cursor: grabbing; color: var(--accent-ink); }
details { flex: 1; min-width: 0; }
summary { line-height: 28px; cursor: pointer; }
details label { display: block; margin-block: var(--space-2); color: var(--fg-muted); }
textarea { width: 100%; display: block; resize: vertical; background: var(--bg-inset); color: var(--fg); border: 1px solid var(--line); padding: var(--space-2); font: inherit; border-radius: var(--radius-sm); }
</style>
