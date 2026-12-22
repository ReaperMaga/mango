<script setup lang="ts">
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GripVertical, Plus, Trash2 } from 'lucide-vue-next'
import type { Orchestration, Workflow } from '~/types/orchestration'
import type { MenuItem } from '~/types/ui'
import { STAGES, WORKFLOWS, validateWorkflow } from '~/utils/runWorkflow'
import { useOrchestrator } from '~/stores/orchestrator'
import { call } from '~/composables/useBackend'

/** Which steps a run follows: a ready-made, saved or project workflow from the menu, and a dialog to change the steps. */
const props = defineProps<{ run: Orchestration }>()
const { t } = useI18n()
const orch = useOrchestrator()
const id = useId()
const key = 'mango.orchestrator.workflows.v1'
const MAX_STAGES = 12
const current = computed(() => props.run.workflow ?? WORKFLOWS[0]!)
const edited = ref<Workflow | null>(null)
const valid = computed(() => validateWorkflow(edited.value))
const saved = ref<Workflow[]>([])
const project = ref<Workflow[]>([])
const invalid = ref<string[]>([])
const fromProject = ref(false)
const save = ref(false)
const failed = ref(false)
const open = reactive(new Set<string>())
const exists = computed(() => save.value && saved.value.some(w => w.name === edited.value?.name))
const list = ref<HTMLElement | null>(null)
const builtIn = (w: Workflow) => WORKFLOWS.some(b => b.id === w.id && b.name === w.name)
const label = (w: Workflow) => builtIn(w) ? t('setupUI.' + w.id) : w.name
const stageName = (type: string) => t('setupUI.' + (['plan', 'fix', 'review'].includes(type) ? type + 'Stage' : type.replace(/-([a-z])/g, (_, c) => c.toUpperCase())))
const options = computed(() => STAGES.filter(type => !edited.value?.stages.some(s => s.type === type) &&
  WORKFLOWS.some(w => w.readOnly === edited.value?.readOnly && w.stages.some(s => s.type === type))))
function edit(w: Workflow, project = false) {
  edited.value = JSON.parse(JSON.stringify(w))
  fromProject.value = project
  failed.value = save.value = false
  open.clear()
  for (const s of w.stages) if (project || s.instructions || s.checks?.length) open.add(s.type)
}
const same = (w: Workflow) => current.value.id === w.id && current.value.name === w.name
const use = (w: Workflow) => { orch.update(props.run.id, { workflow: JSON.parse(JSON.stringify(w)) }) }
const row = (w: Workflow, onSelect: () => void, group?: string): MenuItem => ({ label: label(w), check: 'radio', checked: same(w), group, onSelect })
const items = computed<MenuItem[]>(() => [
  ...(builtIn(current.value) || saved.value.some(same) || project.value.some(same) ? [] : [row(current.value, () => {})]),
  ...WORKFLOWS.map(w => row(w, () => use(w))),
  ...saved.value.map((w, i) => row(w, () => use(w), i ? undefined : t('setupUI.localFlows'))),
  // A project's own workflow brings instructions with it: they are read before it is used.
  ...project.value.map((w, i) => row(w, () => edit(w, true), i ? undefined : t('setupUI.project'))),
  { label: t('teamUI.set.steps'), divider: true, onSelect: () => edit(current.value) },
])
function local() {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(data) ? data.slice(0, 60).map(validateWorkflow).filter((w): w is Workflow => !!w) : []
  } catch { return [] }
}
let reading = 0
async function read() {
  const seq = ++reading
  saved.value = local()
  const found: Workflow[] = [], bad: string[] = []
  const root = props.run.projectPath, dir = '.mango/workflows'
  try {
    const listing = await call('fs_list_dir', { root, dir })
    for (const entry of listing.entries.filter(e => !e.isDir && /^[\w.-]+\.json$/i.test(e.name)).slice(0, 32)) {
      let w: Workflow | null = null
      try {
        const input = await call('fs_read_file', { root, file: dir + '/' + entry.name, limit: 65536 })
        w = validateWorkflow(JSON.parse(input.text ?? ''))
      } catch { /* A bad definition must not hide the rest. */ }
      if (seq !== reading) return
      if (w) found.push(w)
      else bad.push(entry.name)
    }
  } catch { /* Optional directory. */ }
  if (seq !== reading) return
  project.value = found
  invalid.value = bad
}
onMounted(read)
function apply() {
  const workflow = valid.value
  if (!workflow || exists.value) return
  const known = WORKFLOWS.some(w => JSON.stringify(w) === JSON.stringify(workflow))
  if (!known || save.value) workflow.id = crypto.randomUUID()
  if (save.value) {
    try {
      const entries = local()
      if (entries.length >= 60 || entries.some(w => w.name === workflow.name)) { failed.value = true; return }
      localStorage.setItem(key, JSON.stringify([workflow, ...entries]))
      saved.value = local()
    } catch { failed.value = true; return }
  }
  if (orch.update(props.run.id, { workflow })) edited.value = null
}
function move(from: number, to: number) {
  const stages = edited.value?.stages
  if (!stages || !stages[from] || !stages[to] || from === to) return
  stages.splice(to, 0, stages.splice(from, 1)[0]!)
  void nextTick(() => list.value?.querySelectorAll<HTMLButtonElement>('.wf__h')[to]?.focus())
}
function drag(e: PointerEvent) {
  if (e.button === 0) (e.currentTarget as HTMLButtonElement).setPointerCapture(e.pointerId)
}
function over(e: PointerEvent, index: number) {
  if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return
  const row = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-stage]')
  if (row && list.value?.contains(row)) move(index, Number(row.getAttribute('data-stage')))
}
const toggle = (type: string) => { if (!open.delete(type)) open.add(type) }
const checks = (e: Event, stage: Workflow['stages'][number]) => { stage.checks = (e.target as HTMLTextAreaElement).value.split('\n').map(s => s.trim()).filter(Boolean) }
</script>

<template>
  <UiMenu :items="items" :width="264" :label="t('setupUI.workflow')">
    <template #default="{ toggle: show, open: shown }"><UiButton variant="ghost" size="sm" :title="t('setupUI.workflow')" aria-haspopup="menu" :aria-expanded="shown" @click="read(); show()">{{ label(current) }}<ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
  </UiMenu>
  <UiDialog :open="!!edited" :title="t('teamUI.set.stepsTitle')" :width="600" @close="edited = null">
    <template v-if="edited">
      <p v-if="fromProject" class="is-wait">{{ t('setupUI.sourceWarning') }}</p>
      <p v-for="file in invalid" :key="file" class="is-wait">{{ t('setupUI.invalidFile', { file }) }}</p>
      <UiField :label="t('setupUI.flowName')" :for="id + 'n'"><UiInput :id="id + 'n'" v-model="edited.name" maxlength="80" /></UiField>
      <UiField :label="t('setupUI.stages')" :hint="`${t(edited.readOnly ? 'setupUI.onlyCodex' : 'setupUI.write')}${edited.readOnly ? '' : '.'} ${t('setupUI.output')}`">
        <ol ref="list" class="wf" :aria-label="t('setupUI.stages')">
          <li v-for="(stage, i) in edited.stages" :key="stage.type" :data-stage="i">
            <div class="wf__r">
              <button type="button" class="wf__h" :aria-label="t('setupUI.reorder')" :title="t('setupUI.reorder')" @keydown.alt.up.prevent="move(i, i - 1)" @keydown.alt.down.prevent="move(i, i + 1)" @pointerdown="drag" @pointermove="over($event, i)"><GripVertical /></button>
              <button type="button" class="wf__t" :aria-expanded="open.has(stage.type)" @click="toggle(stage.type)"><span class="m-cut">{{ i + 1 }}. {{ stageName(stage.type) }}<span v-if="stage.signOff" class="m-quiet"> · {{ t('setupUI.sign') }}</span></span><ChevronRight /></button>
              <UiIconButton :label="t('orchestrator.setup.moveUp')" :disabled="i === 0" @click="move(i, i - 1)"><ArrowUp /></UiIconButton>
              <UiIconButton :label="t('orchestrator.setup.moveDown')" :disabled="i === edited.stages.length - 1" @click="move(i, i + 1)"><ArrowDown /></UiIconButton>
              <UiIconButton :label="t('common.actions.delete')" @click="edited.stages.splice(i, 1)"><Trash2 /></UiIconButton>
            </div>
            <div v-if="open.has(stage.type)" class="wf__b">
              <UiField :label="t('setupUI.instructions')" :for="id + stage.type"><UiTextarea :id="id + stage.type" :model-value="stage.instructions ?? ''" :rows="2" maxlength="1200" @update:model-value="v => (stage.instructions = v)" /></UiField>
              <UiField :label="t('setupUI.checks')" :for="id + stage.type + 'c'"><UiTextarea :id="id + stage.type + 'c'" :model-value="stage.checks?.join('\n') ?? ''" :rows="2" @change="checks($event, stage)" /></UiField>
              <UiCheckbox :model-value="!!stage.signOff" :label="t('setupUI.sign')" @update:model-value="(v: boolean) => (stage.signOff = v)" />
            </div>
          </li>
        </ol>
      </UiField>
      <div v-if="options.length && edited.stages.length < MAX_STAGES">
        <UiMenu :items="options.map(type => ({ label: stageName(type), onSelect: () => { edited!.stages.push({ type }) } }))" :label="t('setupUI.stage')"><template #default="{ toggle: show, open: shown }"><UiButton size="sm" aria-haspopup="menu" :aria-expanded="shown" @click="show"><Plus /> {{ t('setupUI.stage') }}</UiButton></template></UiMenu>
      </div>
      <p v-if="!valid || exists || failed" class="is-fail" role="alert">{{ t(!valid ? 'setupUI.invalid' : exists ? 'setupUI.exists' : 'setupUI.storeFailed') }}</p>
    </template>
    <template #note><UiCheckbox v-model="save" :label="t('setupUI.saveLocal')" /></template>
    <template #footer>
      <UiButton variant="ghost" @click="edited = null">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" :disabled="!valid || exists" @click="apply">{{ t('setupUI.use') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.wf { margin: 0; padding: 0; list-style: none; border: 1px solid var(--line); border-radius: var(--radius-sm); }
.wf li + li { border-top: 1px solid var(--line-soft); }
.wf__r { display: flex; align-items: center; height: var(--h-ctl); padding: 0 2px 0 4px; }
.wf__h { display: grid; place-items: center; width: 20px; height: 24px; color: var(--fg-subtle); cursor: grab; touch-action: none; }
.wf__h svg, .wf__t svg { width: 14px; height: 14px; flex: none; }
.wf__t { flex: 1; display: flex; align-items: center; gap: 6px; min-width: 0; height: 100%; padding: 0 4px; text-align: left; }
.wf__t svg { color: var(--fg-subtle); }
.wf__t[aria-expanded='true'] svg { transform: rotate(90deg); }
.wf__b { display: grid; gap: 12px; padding: 4px 12px 12px 28px; }
</style>
