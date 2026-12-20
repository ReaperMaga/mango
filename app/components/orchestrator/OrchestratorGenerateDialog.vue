<script setup lang="ts">
import { Minus, Plus } from 'lucide-vue-next'
import type { AgentId, Attachment } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'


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

const setCount = (n: number) => { count.value = Math.max(1, Math.min(11, n)) }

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
  <UiDialog :open="open" :title="t('setupUI.generate')" :width="540" :dismissible="!busy" @close="emit('close')">
    <div v-if="reviewing" class="gen">
      <details v-for="person in suggestions" :open="suggestions.length <= 3" :key="person.id">
        <summary>{{ person.name }}<template v-if="person.focus && person.focus !== person.name"> · {{ person.focus }}</template></summary>
        <p>{{ person.brief }}</p>
      </details>
      <p v-if="full">{{ t('setupUI.limit') }}</p>
      <p v-if="failed" role="alert">{{ failed }}</p>
    </div>
    <form v-else-if="open" class="gen" @submit.prevent="generate">
      <UiField :label="t('orchestrator.generate.description')" :hint="t('setupUI.quota')" for="orc-gen-desc">
        <OrchestratorComposer id="orc-gen-desc" v-model="description" v-model:attachments="files" v-model:busy="preparing"
          :run="run" :rows="5" :disabled="busy" :maxlength="20000" @submit="generate" />
      </UiField>
      <div class="gen__row">
        <UiField :label="t('setupUI.count')">
          <div class="gen__step">
            <UiIconButton size="sm" :label="t('orchestrator.setup.fewer')" :disabled="busy || count <= 1" @click="setCount(count - 1)"><Minus /></UiIconButton>
            <span class="gen__n tabular" aria-live="polite">{{ count }}</span>
            <UiIconButton size="sm" :label="t('orchestrator.setup.more')" :disabled="busy || count >= 11" @click="setCount(count + 1)"><Plus /></UiIconButton>
          </div>
        </UiField>
      </div>
      <UiField :label="t('orchestrator.generate.writer')" :hint="t('orchestrator.generate.writerHint')">
        <OrchestratorRunPicker :project-path="run.projectPath" :agent="pick.agent" :model="pick.model" :effort="pick.effort" :disabled="busy" @change="v => (pick = v)" />
      </UiField>
      <p v-if="busy" class="gen__status" role="status"><span class="gen__spin" aria-hidden="true" />{{ t('setupUI.working') }} <span class="gen__quiet">{{ t('orchestrator.generate.runningHint') }}</span></p>
      <p v-else-if="failed" class="gen__error" role="alert">{{ failed }}</p>
    </form>
    <template #footer>
      <!-- While it writes, the way out stops it (the engine stops the "Team setup" turn); the team stays as it was. -->
      <UiButton v-if="busy" variant="ghost" @click="orch.stop(run.id)">{{ t('orchestrator.overview.stop') }}</UiButton>
      <UiButton v-else variant="ghost" @click="emit('close')">{{ t('common.actions.cancel') }}</UiButton>
      <template v-if="reviewing">
        <UiButton variant="ghost" @click="reviewing = false">{{ t('common.actions.back') }}</UiButton>
        <UiButton v-if="existing.length" @click="apply(false)">{{ t('setupUI.replace') }}</UiButton>
        <UiButton variant="primary" :disabled="full" @click="apply(true)">{{ t('common.actions.add') }}</UiButton>
      </template>
      <UiButton v-else variant="primary" :loading="busy" :disabled="preparing || !description.trim()" @click="generate">{{ t('orchestrator.generate.run') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.gen { display: grid; gap: var(--space-4); }
.gen :deep(.field + .field) { margin-top: 0; }
.gen__row { display: flex; flex-wrap: wrap; gap: var(--space-4) var(--space-6); align-items: start; }
details { overflow-wrap: anywhere; }
summary { cursor: pointer; }
.gen__step { display: inline-flex; align-items: center; gap: var(--space-1); height: 30px; }
.gen__n { min-width: 2ch; text-align: center; font-size: var(--text-md); font-weight: 560; color: var(--fg); }
.gen__status { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px var(--space-2); margin: 0; font-size: var(--text-sm); color: var(--ripe-running-fg); }
.gen__quiet { color: var(--fg-subtle); font-size: var(--text-xs); }
.gen__spin {
  align-self: center;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1.5px solid var(--line-strong);
  border-top-color: var(--ripe-running);
  animation: gen-spin 0.9s linear infinite;
}
@keyframes gen-spin { to { transform: rotate(360deg); } }
.gen__error { margin: 0; padding: var(--space-2) var(--space-3); border-radius: var(--radius-sm); font-size: var(--text-sm); color: var(--ripe-error-fg); background: color-mix(in oklch, var(--ripe-error) 10%, transparent); }
</style>
