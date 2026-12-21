<script setup lang="ts">
import { ArrowDown, ArrowUp, Plus, Split, X } from 'lucide-vue-next'
import type { DecisionAction, Orchestration, Phase, PhaseTask } from '~/types/orchestration'
import type { Attachment } from '~/types/chat'
import { useOrchestrator } from '~/stores/orchestrator'
import { recordId } from '~/utils/runWorkflow'
import { canOverlapPhases } from '~/utils/orchestration'
import { taskState } from '~/utils/runTasks'
import { graphError } from '~/utils/runWorkspace'
import { validProposal } from '~/utils/runDecisions'

const props = defineProps<{ run: Orchestration }>()
const { t } = useI18n()
const ui = useRunWorkspace()
const orch = useOrchestrator()
const decision = computed(() => props.run.decisions?.find(d => d.status === 'pending' && d.kind === 'plan'))
const writable = computed(() => !!decision.value && (!orch.drivenElsewhere(props.run.id) || orch.drivenByEnvironment(props.run.id)))
const revision = ref(0)
const edit = ref<Phase[] | null>(null)
const phases = computed(() => edit.value ?? props.run.phases)
const preparing = reactive(new Set<string>())
function preparingField(id: string, value: boolean) {
  if (value) preparing.add(id)
  else preparing.delete(id)
}
const busy = computed(() => preparing.size > 0)
const sending = ref(false)
const error = ref('')
const reason = ref('')
const revisionInput = ref<{ focus: () => void }>()
const files = ref<Attachment[]>([])
const saved = ref<number>()
const stale = computed(() => !!edit.value && revision.value !== decision.value?.revision)
const invalid = computed(() => !validProposal(props.run, phases.value) || phases.value.some(p => (p.checks?.length ?? 0) > 4 || p.checks?.some(x => !x.trim() || x.length > 240)))
const pending = computed(() => busy.value || sending.value || saved.value !== undefined)
watch(() => decision.value?.revision, () => { saved.value = undefined })
function begin() {
  revision.value = decision.value!.revision
  edit.value = JSON.parse(JSON.stringify(props.run.phases))
  error.value = ''
}
function move<T>(items: T[], index: number, delta: number) {
  items.splice(index + delta, 0, items.splice(index, 1)[0]!)
}
function addPhase(p?: Phase) {
  if (!edit.value) return
  const next: Phase = { id: recordId('p'), title: p?.title ?? '', goal: p?.goal ?? '', tasks: [], rounds: [], status: 'pending' }
  if (p?.tasks?.length) {
    const task = p.tasks.pop()!
    task.dependsOn = []
    task.criteria = []
    next.tasks!.push(task)
  }
  edit.value.splice(p ? edit.value.indexOf(p) + 1 : edit.value.length, 0, next)
}
function addTask(p: Phase, task?: PhaseTask) {
  const tasks = p.tasks ??= []
  const id = recordId('t')
  tasks.splice(task ? tasks.indexOf(task) + 1 : tasks.length, 0, {
    id, key: id, title: task?.title ?? '', brief: task?.brief ?? '', persona: '', status: 'pending',
    dependsOn: task ? [task.id] : [],
  })
}
function updateChecks(p: Phase, value: string) {
  p.checks = value ? value.split('\n') : []
  const kept = p.criteria?.filter(c => p.checks?.includes(c.description))
  for (const task of p.tasks ?? []) task.criteria = task.criteria?.filter(id => kept?.some(c => c.id === id))
}
async function submit(action: DecisionAction | 'save') {
  const d = decision.value
  if (!d || pending.value || stale.value || !writable.value) return
  sending.value = true
  error.value = ''
  try {
    if (action === 'save' && edit.value && !invalid.value) {
      const ok = await orch.savePlan(props.run.id, revision.value, edit.value)
      if (!ok) { error.value = t('runUI.invalid'); return }
      edit.value = null
      if (decision.value?.revision === revision.value) saved.value = revision.value
    } else if (!edit.value) {
      const ok = await orch.answer(props.run.id, d.id, d.revision, reason.value, action as DecisionAction, files.value)
      if (!ok) { error.value = t('runUI.stale'); return }
      reason.value = ''
      files.value = []
      if (action !== 'draft') ui.go({ view: 'tasks' })
    }
  } catch (e) { error.value = String(e) }
  finally { sending.value = false }
}
</script>

<template>
  <div class="run-stack">
    <div class="run-row">
      <h3 class="run-title run-grow">{{ t('runUI.plan') }}</h3>
      <span v-if="run.plan">{{ t('runUI.revision', { n: run.plan.revision }) }}</span>
      <span v-if="decision" class="run-warning">{{ t('runUI.awaiting') }}</span>
      <UiButton v-if="writable && !edit" size="sm" :disabled="pending" @click="begin">{{ t('runUI.edit') }}</UiButton>
    </div>
    <p v-if="edit" class="run-muted">{{ t('runUI.planFiles') }}</p>
    <p v-if="!phases.length">{{ t('orchestrator.overview.notPlanned') }}</p>
    <section v-for="(p, index) in phases" :key="p.id" class="run-section run-stack">
      <template v-if="edit && p.status === 'pending'">
        <div class="run-row">
          {{ index + 1 }}
          <input v-model="p.title" class="run-input run-grow" maxlength="120" :aria-label="t('runUI.name')" :placeholder="t('runUI.name')">
          <UiIconButton :label="t('runUI.up')" :disabled="phases[index - 1]?.status !== 'pending'" @click="move(phases, index, -1)"><ArrowUp /></UiIconButton>
          <UiIconButton :label="t('runUI.down')" :disabled="!phases[index + 1]" @click="move(phases, index, 1)"><ArrowDown /></UiIconButton>
          <UiIconButton :label="t('runUI.split')" :disabled="phases.length >= 24" @click="addPhase(p)"><Split /></UiIconButton>
          <UiIconButton :label="t('runUI.remove')" @click="phases.splice(index, 1)"><X /></UiIconButton>
        </div>
        <OrchestratorComposer v-model="p.goal" v-model:attachments="files" :run="run" :rows="2" :maxlength="1500" :label="t('orchestrator.overview.goal')" :placeholder="t('orchestrator.overview.goal')" :disabled="sending || busy && !preparing.has(p.id)" @update:busy="preparingField(p.id, $event)" />
        <label>{{ t('runUI.checks') }} · {{ t('runUI.checksHint') }}</label>
        <OrchestratorComposer :model-value="p.checks?.join('\n') ?? ''" v-model:attachments="files" :run="run" :rows="3" :label="t('runUI.checks')" :disabled="sending || busy && !preparing.has(p.id + '-checks')" @update:model-value="updateChecks(p, $event)" @update:busy="preparingField(p.id + '-checks', $event)" />
        <label v-if="index && canOverlapPhases(run) && !phases[index - 1]?.signOff">
          <input v-model="p.independent" type="checkbox">{{ t('runUI.independent') }}
        </label>
        <label><input v-model="p.signOff" type="checkbox">{{ t('runUI.signOff') }}</label>
        <div v-for="(task, i) in p.tasks" :key="task.id" class="run-stack run-section">
          <div class="run-row">
            <input v-model="task.title" class="run-input run-grow" maxlength="120" :aria-label="t('runUI.task')" :placeholder="t('runUI.task')">
            <UiIconButton :label="t('runUI.up')" :disabled="i === 0" @click="move(p.tasks!, i, -1)"><ArrowUp /></UiIconButton>
            <UiIconButton :label="t('runUI.down')" :disabled="!p.tasks?.[i+1]" @click="move(p.tasks!, i, 1)"><ArrowDown /></UiIconButton>
            <UiIconButton :label="t('runUI.split')" :disabled="p.tasks!.length >= 8" @click="addTask(p, task)"><Split /></UiIconButton>
            <UiIconButton :label="t('runUI.remove')" @click="p.tasks!.splice(i, 1)"><X /></UiIconButton>
          </div>
          <OrchestratorComposer v-model="task.brief" v-model:attachments="files" :run="run" :rows="2" :maxlength="3000" :label="t('runUI.brief')" :placeholder="t('runUI.brief')" :disabled="sending || busy && !preparing.has(task.id)" @update:busy="preparingField(task.id, $event)" />
          <label v-for="field in ['reads', 'writes'] as const" :key="field">
            {{ t('runUI.' + field) }}
            <input class="run-input run-grow" :value="task[field]?.join(', ')" @change="task[field] = ($event.target as HTMLInputElement).value.split(',').map(path => path.trim()).filter(Boolean)">
          </label>
          <div v-if="p.tasks!.length > 1 || task.dependsOn?.length" class="run-row">
            {{ t('runUI.deps') }}
            <label v-for="dep in p.tasks!.filter(x => x !== task)" :key="dep.id">
              <input type="checkbox" :checked="task.dependsOn?.includes(dep.id)" @change="task.dependsOn = task.dependsOn?.includes(dep.id) ? task.dependsOn.filter(x => x !== dep.id) : [...(task.dependsOn ?? []), dep.id]">{{ dep.title }}
            </label>
            <button v-for="id in task.dependsOn?.filter(id => !p.tasks?.some(x => x.id === id))" :key="id" class="run-link" @click="task.dependsOn = task.dependsOn?.filter(x => x !== id)">{{ t('runUI.remove') }} · {{ id }}</button>
          </div>
        </div>
        <p v-if="graphError(p.tasks ?? [])" class="run-error" role="alert">{{ t('runUI.' + graphError(p.tasks ?? [])) }}</p>
        <UiButton size="sm" :disabled="(p.tasks?.length ?? 0) >= 8" @click="addTask(p)"><Plus /> {{ t('runUI.addTask') }}</UiButton>
      </template>
      <template v-else>
        <button type="button" class="run-link" @click="ui.go({ view: 'tasks', phase: p.id })">{{ index + 1 }} · {{ p.title }}</button>
        <p class="run-note selectable">{{ p.goal }}</p>
        <span v-if="p.independent && index && canOverlapPhases(run) && !phases[index - 1]?.signOff" class="run-muted">{{ t('runUI.independent') }}</span>
        <span v-if="p.signOff || run.settings.signOff" class="run-warning">{{ t('runUI.signOff') }}</span>
        <div v-for="check in p.checks" :key="check">{{ check }}</div>
        <div v-for="task in p.tasks" :key="task.id">
          <button class="run-link" @click="ui.go({ view: 'tasks', phase: p.id, task: task.id })">{{ task.title }}</button>
          <p class="run-note selectable">{{ task.brief }}</p>
          <span v-if="task.dependsOn?.length" class="run-muted">{{ t('runUI.deps') }} · {{ task.dependsOn.map(id => p.tasks?.find(x => x.id === id)?.title).join(', ') }}</span>
          <div v-for="field in ['reads', 'writes'] as const" :key="field">
            <span v-if="task[field]?.length">{{ t('runUI.' + field) }} · <code>{{ task[field]?.join(', ') }}</code></span>
          </div>
          <span class="run-warning">{{ taskState(run, p, task).reason }}</span>
        </div>
      </template>
    </section>
    <div v-if="edit" class="run-row plan-actions">
      <UiButton size="sm" :disabled="phases.length >= 24" @click="addPhase()"><Plus /> {{ t('runUI.addPhase') }}</UiButton>
      <UiButton size="sm" :disabled="pending" @click="edit = null">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" :disabled="pending || stale || invalid" @click="submit('save')">{{ t('runUI.savePlan') }}</UiButton>
      <p v-if="invalid || stale" class="run-error" role="alert">{{ t(stale ? 'runUI.stale' : 'runUI.invalid') }}</p>
    </div>
    <p v-if="saved != null">{{ t('runUI.changesPending') }}</p>
    <details v-for="entry in run.plan?.history.slice().reverse()" :key="entry.revision">
      <summary>{{ t('runUI.revision', { n: entry.revision }) }}</summary>
      <div v-for="p in entry.phases" :key="p.id" class="run-section">
        <b>{{ p.title }}</b>
        <span v-if="JSON.stringify(p) !== JSON.stringify(phases.find(x => x.id === p.id))" class="run-warning"> · {{ t('runUI.changed') }}</span>
        <p>{{ p.goal }}</p><p v-for="c in p.checks" :key="c">{{ c }}</p>
        <p v-for="x in p.tasks" :key="x.id">{{ x.title }} · {{ x.brief }} · {{ x.dependsOn?.map(id => p.tasks?.find(task => task.id === id)?.title).join(', ') }}</p>
      </div>
    </details>
    <template v-if="writable && !edit">
      <OrchestratorComposer ref="revisionInput" v-model="reason" v-model:attachments="files" @update:busy="preparingField('revision', $event)" :run="run" :placeholder="t('runUI.revise')" :maxlength="4000" :rows="2" :disabled="sending" />
      <div class="run-row plan-actions">
        <UiButton v-if="!phases.some(p => p.status !== 'pending' || p.issue)" size="sm" variant="ghost" :disabled="pending" @click="submit('draft')">{{ t('runUI.draft') }}</UiButton>
        <UiButton size="sm" :disabled="pending" @click="reason.trim() ? submit('changes') : revisionInput?.focus()">{{ t('runUI.changesRequest') }}</UiButton>
        <UiButton variant="primary" :disabled="pending || invalid" @click="submit('approve')">{{ t('runUI.approve') }}</UiButton>
      </div>
    </template>
    <p v-if="error" role="alert" class="run-error">{{ error }}</p>
  </div>
</template>

<style scoped>
.plan-actions { position: sticky; bottom: calc(-1 * var(--orc-pad)); background: var(--paint-island); padding-block: var(--space-3); border-top: 1px solid var(--line); justify-content: flex-end; z-index: 1; }
@container orc (max-height: 430px) {
  .plan-actions { position: static; }
}
</style>
