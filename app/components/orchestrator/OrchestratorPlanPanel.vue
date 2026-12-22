<script setup lang="ts">
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Split, Trash2 } from 'lucide-vue-next'
import type { Phase, PhaseTask } from '~/types/orchestration'
import type { RunData } from '~/composables/runWorkspace'
import type { MenuItem } from '~/types/ui'
import { useStepWords } from '~/composables/runStepWords'
import { recordId } from '~/utils/runWorkflow'
import { canOverlapPhases } from '~/utils/orchestration'
import { graphError } from '~/utils/runWorkspace'
import { validProposal } from '~/utils/runDecisions'
import { phaseStepId } from '~/utils/runSteps'
import { useOrchestrator } from '~/stores/orchestrator'

/**
 * The plan while it waits for the person: one phase with its goal, checks and tasks, changed in place. All changes are
 * one proposal, saved together on the revision they started from; saving keeps the plan waiting for approval.
 */
const props = defineProps<{ data: RunData; phaseId: string | null }>()
const orch = useOrchestrator()
const { t, personaName, phaseName, doer } = useStepWords(() => props.data)
const run = computed(() => props.data.run)
const ui = runView(run.value)
const id = useId()
const MAX_PHASES = 24
const MAX_TASKS = 8

const decision = computed(() => run.value.decisions?.find(d => d.status === 'pending' && d.kind === 'plan'))
const writable = computed(() => !!decision.value && orch.canMessage(run.value.id))
const phases = computed(() => ui.plan?.phases ?? run.value.phases)
const index = computed(() => Math.max(0, phases.value.findIndex(p => p.id === props.phaseId)))
const phase = computed(() => phases.value[index.value])
const locked = computed(() => !writable.value || phase.value?.status !== 'pending')
const openTask = ref<string | null>(null)
const task = computed(() => phase.value?.tasks?.find(x => x.id === openTask.value))
const sending = ref(false)
const error = ref('')
const changed = computed(() => !!ui.plan && JSON.stringify(ui.plan.phases) !== JSON.stringify(run.value.phases))
const stale = computed(() => !!ui.plan && ui.plan.revision !== decision.value?.revision)
const broken = computed(() => graphError(phase.value?.tasks ?? []))
const invalid = computed(() => !validProposal(run.value, phases.value) || phases.value.some(p => (p.checks?.length ?? 0) > 4 || p.checks?.some(x => !x.trim() || x.length > 240)))

/** The first change starts a proposal of its own; the record stays as it is until Save. */
function edit(change: (p: Phase, all: Phase[]) => void) {
  if (locked.value || sending.value) return
  ui.plan ??= { revision: decision.value!.revision, phases: JSON.parse(JSON.stringify(run.value.phases)) }
  error.value = ''
  change(ui.plan.phases[index.value]!, ui.plan.phases)
}
const editTask = (change: (x: PhaseTask, p: Phase) => void) => edit(p => { const x = p.tasks?.find(v => v.id === openTask.value); if (x) change(x, p) })
function move<T>(items: T[], from: number, by: number) { items.splice(from + by, 0, items.splice(from, 1)[0]!) }
/** Lines as typed: a blank one is only refused on saving, so Enter works while writing. */
const setChecks = (value: string) => edit(p => {
  p.checks = value ? value.split('\n') : []
  const kept = p.criteria?.filter(c => p.checks?.includes(c.description))
  for (const x of p.tasks ?? []) x.criteria = x.criteria?.filter(c => kept?.some(k => k.id === c))
})
function addPhase(split: boolean) {
  const next: Phase = { id: recordId('p'), title: '', goal: '', tasks: [], rounds: [], status: 'pending' }
  edit((p, all) => {
    if (split) {
      next.title = p.title
      next.goal = p.goal
      const last = p.tasks?.pop()
      if (last) next.tasks!.push({ ...last, dependsOn: [], criteria: [] })
    }
    all.splice(split ? index.value + 1 : all.length, 0, next)
  })
  if (ui.plan) selectStep(run.value, phaseStepId(next.id))
}
function addTask(from?: PhaseTask) {
  const key = recordId('t')
  edit(p => {
    const tasks = p.tasks ??= []
    tasks.splice(from ? tasks.findIndex(x => x.id === from.id) + 1 : tasks.length, 0, {
      id: key, key, title: from?.title ?? '', brief: from?.brief ?? '', persona: '', status: 'pending', dependsOn: from ? [from.id] : [],
    })
  })
  openTask.value = key
}
function removePhase() {
  const next = phases.value[index.value + 1] ?? phases.value[index.value - 1]
  edit((_, all) => { all.splice(index.value, 1) })
  selectStep(run.value, next ? phaseStepId(next.id) : null)
}
const menu = computed<MenuItem[]>(() => [
  { label: t('runUI.up'), icon: ArrowUp, disabled: phases.value[index.value - 1]?.status !== 'pending', onSelect: () => edit((_, all) => move(all, index.value, -1)) },
  { label: t('runUI.down'), icon: ArrowDown, disabled: !phases.value[index.value + 1], onSelect: () => edit((_, all) => move(all, index.value, 1)) },
  { label: t('runUI.split'), icon: Split, disabled: phases.value.length >= MAX_PHASES, onSelect: () => addPhase(true) },
  { label: t('runUI.addPhase'), icon: Plus, divider: true, disabled: phases.value.length >= MAX_PHASES, onSelect: () => addPhase(false) },
])
const at = computed(() => phase.value?.tasks?.findIndex(x => x.id === openTask.value) ?? -1)
const taskMenu = computed<MenuItem[]>(() => [
  { label: t('runUI.up'), icon: ArrowUp, disabled: at.value <= 0, onSelect: () => edit(p => move(p.tasks!, at.value, -1)) },
  { label: t('runUI.down'), icon: ArrowDown, disabled: at.value < 0 || !phase.value?.tasks?.[at.value + 1], onSelect: () => edit(p => move(p.tasks!, at.value, 1)) },
  { label: t('runUI.split'), icon: Split, disabled: (phase.value?.tasks?.length ?? 0) >= MAX_TASKS, onSelect: () => addTask(task.value) },
  { label: t('runUI.remove'), icon: Trash2, divider: true, danger: true, onSelect: () => { const gone = openTask.value; edit(p => { p.tasks = p.tasks?.filter(x => x.id !== gone); for (const x of p.tasks ?? []) x.dependsOn = x.dependsOn?.filter(d => d !== gone) }); openTask.value = null } },
])
const paths = (value: string) => value.split(/[\n,]/).map(x => x.trim()).filter(Boolean)
const mayOverlap = computed(() => index.value > 0 && canOverlapPhases(run.value) && !phases.value[index.value - 1]?.signOff)
const whose = (x: PhaseTask) => {
  const step = [...props.data.steps.all.values()].find(s => s.task === x.id)
  return step ? personaName(run.value.personas.find(p => p.id === doer(step))) : ''
}

async function save() {
  if (!ui.plan || sending.value || stale.value || invalid.value) return
  sending.value = true
  error.value = ''
  try {
    if (await orch.savePlan(run.value.id, ui.plan.revision, ui.plan.phases)) ui.plan = null
    else error.value = t('runUI.invalid')
  } catch (e) { error.value = String(e) } finally { sending.value = false }
}
function drop() {
  ui.plan = null
  openTask.value = null
  if (!run.value.phases.some(p => p.id === props.phaseId)) ui.selected = null
}
</script>

<template>
  <div class="m-tool">
    <div class="m-tool__b">
      <button v-if="task" type="button" class="m-row m-row--end0" @click="openTask = null"><ArrowLeft /><span class="m-cut">{{ phaseName(phase) || t('runUI.phase') }}</span></button>
      <button v-else type="button" class="m-row m-row--end0" @click="ui.selected = null"><ArrowLeft /><span>{{ t('orchestrator.overview.team') }}</span></button>
      <div v-if="task" class="plan">
        <UiField :label="t('runUI.task')" :for="id + 'tn'">
          <template v-if="!locked" #action><OrchestratorMore :items="taskMenu" :label="t('teamUI.side.taskMenu')" /></template>
          <UiInput :id="id + 'tn'" :model-value="task.title" maxlength="120" :disabled="locked" @update:model-value="v => editTask(x => { x.title = String(v) })" />
        </UiField>
        <UiField :label="t('runUI.brief')" :for="id + 'tb'"><UiTextarea :id="id + 'tb'" :model-value="task.brief" :rows="6" maxlength="3000" :disabled="locked" @update:model-value="v => editTask(x => { x.brief = v })" /></UiField>
        <UiField v-for="f in (['reads', 'writes'] as const)" :key="f" :label="t('runUI.' + f)" :for="id + f" :hint="f === 'writes' ? t('teamUI.side.paths') : undefined">
          <UiTextarea :id="id + f" :model-value="task[f]?.join('\n') ?? ''" :rows="2" mono :disabled="locked" @change="(e: Event) => editTask(x => { x[f] = paths((e.target as HTMLTextAreaElement).value) })" />
        </UiField>
        <UiField v-if="phase!.tasks!.length > 1" :label="t('runUI.deps')">
          <div class="plan__c">
            <UiCheckbox v-for="dep in phase!.tasks!.filter(x => x.id !== task!.id)" :key="dep.id" :model-value="!!task.dependsOn?.includes(dep.id)" :label="dep.title || t('runUI.task')" :disabled="locked"
              @update:model-value="(on: boolean) => editTask(x => { x.dependsOn = [...(x.dependsOn ?? []).filter(d => d !== dep.id), ...(on ? [dep.id] : [])] })" />
          </div>
        </UiField>
        <p v-if="broken" class="m-note is-fail" role="alert">{{ t('runUI.' + broken) }}</p>
      </div>
      <template v-else-if="phase">
        <div class="plan">
          <UiField :label="t('runUI.phase')" :for="id + 'n'">
            <template v-if="!locked" #action><OrchestratorMore :items="menu" :label="t('teamUI.side.phaseMenu')" /></template>
            <UiInput :id="id + 'n'" :model-value="phase.title" maxlength="120" :disabled="locked" @update:model-value="v => edit(p => { p.title = String(v) })" />
          </UiField>
          <UiField :label="t('orchestrator.overview.goal')" :for="id + 'g'"><UiTextarea :id="id + 'g'" :model-value="phase.goal" :rows="2" :grow="6" maxlength="1500" :disabled="locked" @update:model-value="v => edit(p => { p.goal = v })" /></UiField>
          <UiField :label="t('teamUI.side.doneWhen')" :for="id + 'c'" :hint="t('teamUI.side.oneCheck')"><UiTextarea :id="id + 'c'" :model-value="phase.checks?.join('\n') ?? ''" :rows="4" :disabled="locked" @update:model-value="setChecks" /></UiField>
        </div>
        <div class="m-head plan__h"><h3>{{ t('orchestrator.overview.tasks') }}</h3><span class="tabular">{{ phase.tasks?.length ?? 0 }}</span><span class="m-head__e"><UiIconButton v-if="!locked" :label="t('runUI.addTask')" :disabled="(phase.tasks?.length ?? 0) >= MAX_TASKS" @click="addTask()"><Plus /></UiIconButton></span></div>
        <button v-for="x in phase.tasks" :key="x.id" type="button" class="m-row m-row--flat" :title="x.brief" @click="openTask = x.id"><span class="m-cut">{{ x.title || t('runUI.task') }}</span><span class="m-row__e">{{ whose(x) }}</span></button>
        <p v-if="!phase.tasks?.length" class="m-note">{{ t('runUI.noTasks') }}</p>
        <p v-if="broken" class="m-note is-fail" role="alert">{{ t('runUI.' + broken) }}</p>
        <div class="m-gap" />
        <div class="m-head"><h3>{{ t('teamUI.side.order') }}</h3></div>
        <div class="plan__c plan__c--in">
          <UiCheckbox :model-value="!!(phase.signOff || run.settings.signOff)" :label="t('teamUI.side.askFirst')" :disabled="locked || run.settings.signOff" @update:model-value="(on: boolean) => edit(p => { p.signOff = on })" />
          <UiCheckbox v-if="mayOverlap" :model-value="!!phase.independent" :label="t('teamUI.side.overlap')" :title="t('runUI.independent')" :disabled="locked" @update:model-value="(on: boolean) => edit(p => { p.independent = on })" />
        </div>
      </template>
      <p v-if="stale || error || changed && invalid" class="m-note is-fail" role="alert">{{ error || t(stale ? 'runUI.stale' : 'runUI.invalid') }}</p>
      <p v-else-if="changed" class="m-note m-small m-quiet">{{ t('runUI.planFiles') }}</p>
    </div>
    <div v-if="!locked" class="m-tool__f plan__f">
      <UiButton class="m-grow" :loading="sending" :disabled="!changed || stale || invalid" @click="save">{{ t('runUI.save') }}</UiButton>
      <UiButton v-if="changed" variant="ghost" :disabled="sending" @click="drop">{{ t('teamUI.side.discard') }}</UiButton>
      <UiButton v-else-if="!task" variant="ghost" :disabled="phases.length < 2" @click="removePhase">{{ t('teamUI.side.removePhase') }}</UiButton>
    </div>
  </div>
</template>

<style scoped>
.plan { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 8px 0 0; }
.plan :deep(:is(.field__l, .field__h)) { padding-inline: 8px; }
.plan__h { margin-top: 16px; }
.plan__c { display: grid; gap: 4px; }
.plan .plan__c, .plan__c--in { padding: 0 8px; }
.plan__f > .m-grow { flex: 1; }
.m-tool__f.plan__f { display: flex; gap: 8px; }
</style>
