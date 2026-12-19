<script setup lang="ts">
import { Minus, Plus } from 'lucide-vue-next'
import type { AgentId } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { MAX_GENERATED } from '~/utils/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'

/**
 * Generate the team: an agent writes personas for what the person describes (prefilled from the goal), how
 * many, on which agent and model, replacing the team or adding to it. It spends that agent's quota, so it
 * runs only from here. While it writes the dialog shows so and cannot be dismissed; a failure says why and
 * leaves the team as it was.
 */
const props = defineProps<{ open: boolean; run: Orchestration }>()
const emit = defineEmits<{ close: [] }>()

const orch = useOrchestrator()
const { t } = useI18n()

const description = ref('')
const count = ref(4)
const how = ref<'replace' | 'add'>('replace')
const pick = ref<{ agent: AgentId; model: string; effort: string | null }>({ agent: 'claude', model: 'default', effort: null })
const failed = ref<string | null>(null)
const busy = computed(() => !!orch.generating[props.run.id])
/* A generation still under way when the dialog opens again (or one that failed meanwhile) shows as it is. */
watch(busy, (now, before) => { if (before && !now && orch.generateError[props.run.id]) failed.value = reasonOf() })

watch(() => props.open, (open) => {
  if (!open) return
  description.value = props.run.goal
  failed.value = null
  // Only the lead so far: replace it; a team someone built: add to it.
  how.value = props.run.personas.length > 1 ? 'add' : 'replace'
  const lead = props.run.personas.find(p => p.role === 'lead')
  if (lead) pick.value = { agent: lead.agent, model: lead.model, effort: lead.effort ?? null }
}, { immediate: true })

const setCount = (n: number) => { count.value = Math.max(1, Math.min(MAX_GENERATED, n)) }

/** The engine's reason, in the person's language; else a plain failure. */
const reasonOf = () => orch.generateError[props.run.id]?.trim() || t('orchestrator.generate.failed')

async function generate() {
  if (busy.value || !description.value.trim()) return
  failed.value = null
  const ok = await orch.generateTeam(props.run.id, {
    description: description.value.trim(),
    count: count.value,
    agent: pick.value.agent,
    model: pick.value.model,
    effort: pick.value.effort,
    merge: how.value,
  })
  if (ok) emit('close')
  else failed.value = reasonOf()
}
</script>

<template>
  <UiDialog :open="open" :title="t('orchestrator.generate.title')" :width="540" :dismissible="!busy" @close="emit('close')">
    <form class="gen" @submit.prevent="generate">
      <UiField :label="t('orchestrator.generate.description')" :hint="t('orchestrator.generate.descriptionHint')" for="orc-gen-desc">
        <textarea id="orc-gen-desc" v-model="description" class="gen__input gen__desc" rows="5" :disabled="busy" />
        <ChatAttachmentList v-if="run.goalAttachments?.length" :attachments="run.goalAttachments" />
      </UiField>
      <div class="gen__row">
        <UiField :label="t('orchestrator.generate.count')">
          <div class="gen__step">
            <UiIconButton size="sm" :label="t('orchestrator.setup.fewer')" :disabled="busy || count <= 1" @click="setCount(count - 1)"><Minus /></UiIconButton>
            <span class="gen__n tabular" aria-live="polite">{{ count }}</span>
            <UiIconButton size="sm" :label="t('orchestrator.setup.more')" :disabled="busy || count >= MAX_GENERATED" @click="setCount(count + 1)"><Plus /></UiIconButton>
          </div>
        </UiField>
        <UiField :label="t('orchestrator.generate.how')">
          <SettingsSegmented
            v-model="how"
            :label="t('orchestrator.generate.how')"
            :options="[{ value: 'replace', label: t('orchestrator.generate.replace'), disabled: busy }, { value: 'add', label: t('orchestrator.generate.add'), disabled: busy }]"
          />
        </UiField>
      </div>
      <UiField :label="t('orchestrator.generate.writer')" :hint="t('orchestrator.generate.writerHint')">
        <OrchestratorRunPicker :project-path="run.projectPath" :agent="pick.agent" :model="pick.model" :effort="pick.effort" :disabled="busy" @change="v => (pick = v)" />
      </UiField>
      <p v-if="busy" class="gen__status" role="status"><span class="gen__spin" aria-hidden="true" />{{ t('orchestrator.generate.running') }} <span class="gen__quiet">{{ t('orchestrator.generate.runningHint') }}</span></p>
      <p v-else-if="failed" class="gen__error" role="alert">{{ failed }}</p>
    </form>
    <template #footer>
      <!-- While it writes, the way out stops it (the engine stops the "Team setup" turn); the team stays as it was. -->
      <UiButton v-if="busy" variant="ghost" @click="orch.stop(run.id)">{{ t('orchestrator.overview.stop') }}</UiButton>
      <UiButton v-else variant="ghost" @click="emit('close')">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" :loading="busy" :disabled="!description.trim()" @click="generate">{{ t('orchestrator.generate.run') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.gen { display: grid; gap: var(--space-4); }
.gen :deep(.field + .field) { margin-top: 0; }
.gen__row { display: flex; flex-wrap: wrap; gap: var(--space-4) var(--space-6); align-items: start; }
.gen__input {
  width: 100%;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  color: var(--fg);
  font: inherit;
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
}
.gen__input:focus { outline: none; border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
.gen__desc { resize: vertical; min-height: 96px; }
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
