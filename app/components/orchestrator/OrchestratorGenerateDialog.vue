<script setup lang="ts">
import type { AgentId, Attachment } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'

/** Reviewers suggested by an agent for the goal: written, looked at, then added to the team or put in place of the ones there. */
const props = defineProps<{ open: boolean; run: Orchestration }>()
const emit = defineEmits<{ close: [] }>()

const orch = useOrchestrator()
const { t } = useI18n()

const description = ref('')
const count = ref(2)
const files = ref<Attachment[]>([])
const preparing = ref(false)
const reviewing = ref(false)
const existing = computed(() => props.run.personas.filter(p => p.role === 'reviewer'))
const suggestions = computed(() => orch.suggestions[props.run.id] ?? [])
const full = computed(() => suggestions.value.length + existing.value.length > 11)
function apply(append: boolean) {
  if (preparing.value || !suggestions.value.length) return
  const next = append ? [...existing.value, ...suggestions.value] : suggestions.value
  if (orch.setReviewers(props.run.id, next)) emit('close')
  else failed.value = reasonOf()
}
const pick = ref<{ agent: AgentId; model: string; effort: string | null }>({ agent: 'claude', model: 'default', effort: null })
const failed = ref<string | null>(null)
const busy = computed(() => !!orch.generating[props.run.id])
/* A generation still under way when the dialog opens again (or one that failed meanwhile) shows as it is. */
watch(busy, (now, before) => { if (before && !now && orch.generateError[props.run.id]) failed.value = reasonOf() })

watch(() => props.open, (open) => {
  if (!open) return
  description.value = props.run.goal
  failed.value = null
  files.value = [...(props.run.goalAttachments ?? [])]
  reviewing.value = false
  const lead = props.run.personas.find(p => p.role === 'lead')
  if (lead) pick.value = { agent: lead.agent, model: lead.model, effort: lead.effort ?? null }
}, { immediate: true })

const counts = Array.from({ length: 11 }, (_, i) => ({ value: i + 1, label: String(i + 1) }))
const id = useId()

/** The engine's reason, in the person's language; else a plain failure. */
const reasonOf = () => orch.generateError[props.run.id]?.trim() || t('orchestrator.generate.failed')

async function generate() {
  if (busy.value || preparing.value || reviewing.value || !description.value.trim()) return
  failed.value = null
  const ok = await orch.generateTeam(props.run.id, {
    description: description.value.trim(),
    count: count.value,
    agent: pick.value.agent,
    model: pick.value.model,
    effort: pick.value.effort,
    attachments: files.value,
  })
  if (ok) reviewing.value = true
  else failed.value = reasonOf()
}
</script>

<template>
  <UiDialog :open="open" :title="t('setupUI.generate')" :width="560" :dismissible="!busy" @close="emit('close')">
    <template v-if="reviewing">
      <article v-for="person in suggestions" :key="person.id" class="gen selectable">
        <h3>{{ person.name }}</h3>
        <p v-if="person.focus && person.focus !== person.name">{{ person.focus }}</p>
        <p class="m-second">{{ person.brief }}</p>
      </article>
      <p v-if="full || failed" class="is-fail" role="alert">{{ failed || t('setupUI.limit') }}</p>
    </template>
    <template v-else-if="open">
      <UiField :label="t('orchestrator.generate.description')" :hint="t('setupUI.quota')" :for="id"><OrchestratorComposer :id="id" v-model="description" v-model:attachments="files" v-model:busy="preparing" :run="run" :label="t('orchestrator.generate.description')" :rows="5" :disabled="busy" :maxlength="20000" @submit="generate" /></UiField>
      <UiField :label="t('setupUI.count')"><UiSelect v-model="count" :label="t('setupUI.count')" :options="counts" :disabled="busy" /></UiField>
      <OrchestratorRunPicker :project-path="run.projectPath" :agent="pick.agent" :model="pick.model" :effort="pick.effort" :disabled="busy" @change="v => (pick = v)" @leave="emit('close')" />
      <p v-if="busy" role="status"><span class="is-run">{{ t('setupUI.working') }}</span> <span class="m-quiet">{{ t('orchestrator.generate.runningHint') }}</span></p>
      <p v-else-if="failed" class="is-fail" role="alert">{{ failed }}</p>
    </template>
    <template #footer>
      <!-- While it writes, the way out stops it (the engine stops the "Team setup" turn); the team stays as it was. -->
      <UiButton v-if="busy" variant="ghost" @click="orch.stop(run.id)">{{ t('orchestrator.overview.stop') }}</UiButton>
      <UiButton v-else variant="ghost" @click="reviewing ? reviewing = false : emit('close')">{{ t(reviewing ? 'common.actions.back' : 'common.actions.cancel') }}</UiButton>
      <template v-if="reviewing">
        <UiButton v-if="existing.length" @click="apply(false)">{{ t('setupUI.replace') }}</UiButton>
        <UiButton variant="primary" :disabled="full" @click="apply(true)">{{ t('common.actions.add') }}</UiButton>
      </template>
      <UiButton v-else variant="primary" :loading="busy" :disabled="preparing || !description.trim()" @click="generate">{{ t('orchestrator.generate.run') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.gen { display: grid; gap: 4px; overflow-wrap: anywhere; }
.gen + .gen { padding-top: 16px; border-top: 1px solid var(--line-soft); }
.gen :is(h3, p) { margin: 0; white-space: pre-wrap; }
.gen h3 { font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); }
</style>
