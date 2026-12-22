<script setup lang="ts">
import type { Orchestration, Persona, PersonaRole } from '~/types/orchestration'
import { useOrchestrator, type PersonaPatch } from '~/stores/orchestrator'
import { STRICTNESS_LEVELS, clampStrictness, strictnessOf } from '~/utils/orchestration'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/** One member of the team: name, what it runs on, and for a reviewer how strict it is and what it looks for. The role changes only in a draft of the old format. */
const props = defineProps<{ run: Orchestration; persona: Persona }>()
const orch = useOrchestrator()
const { t, personaName, personaFocus, roleText } = useOrchestratorWords()
const id = useId()
const draft = computed(() => props.run.status === 'draft')
const otherLead = computed(() => props.run.personas.some(p => p.role === 'lead' && p.id !== props.persona.id))
const roles = computed(() => (['lead', 'worker', 'reviewer'] as const).map(r => ({
  value: r, label: roleText(r), disabled: !draft.value || (r === 'lead' && otherLead.value), title: t(`orchestrator.roleHints.${r}`),
})))
const set = (patch: PersonaPatch) => orch.updatePersona(props.run.id, props.persona.id, patch)
/** Editing a ready-made persona's name or focus keeps the other as it was shown (the translation), not the English. */
function setText(patch: { name?: string; focus?: string }) {
  set(props.persona.template ? { name: personaName(props.persona), focus: personaFocus(props.persona), ...patch } : patch)
}
const levelId = computed(() => STRICTNESS_LEVELS.find(l => l.level === strictnessOf(props.persona))!.id)
const levels = computed(() => STRICTNESS_LEVELS.map(l => ({ value: l.level as number, label: t(`orchestrator.strictness.levels.${l.id}.name`) })))
</script>

<template>
  <div class="pe">
    <UiField :label="t('orchestrator.setup.name')" :for="id + 'n'">
      <UiInput :id="id + 'n'" :model-value="persona.name || persona.template ? personaName(persona) : ''" maxlength="40" spellcheck="false" autocomplete="off" @update:model-value="v => setText({ name: String(v) })" />
    </UiField>
    <UiField v-if="!run.format" :label="t('orchestrator.setup.role')" :hint="draft ? t(`orchestrator.roleHints.${persona.role}`) : t('orchestrator.setup.roleLocked')">
      <UiSegmented :model-value="persona.role" :options="roles" :label="t('orchestrator.setup.role')" @update:model-value="(r: PersonaRole) => set({ role: r })" />
    </UiField>
    <OrchestratorRunPicker :project-path="run.projectPath" :agent="persona.agent" :model="persona.model" :effort="persona.effort" @change="v => set(v)" />
    <UiField v-if="persona.role === 'reviewer'" :label="t('orchestrator.strictness.label')" :hint="t(`orchestrator.strictness.levels.${levelId}.what`)">
      <UiSelect :label="t('orchestrator.strictness.label')" :model-value="strictnessOf(persona) as number" :options="levels" @update:model-value="n => set({ strictness: clampStrictness(n) })" />
    </UiField>
    <UiField :label="t(persona.role === 'reviewer' ? 'teamUI.set.looksFor' : 'orchestrator.setup.focus')" :for="id + 'f'">
      <UiInput :id="id + 'f'" :model-value="personaFocus(persona)" maxlength="160" autocomplete="off" :placeholder="t('setupUI.optional')" @update:model-value="v => setText({ focus: String(v) })" />
    </UiField>
    <UiField :label="t('teamUI.set.instructions')" :for="id + 'b'">
      <UiTextarea :id="id + 'b'" :model-value="persona.brief" :rows="4" maxlength="4000" :placeholder="t('setupUI.optional')" @update:model-value="v => set({ brief: v })" />
    </UiField>
  </div>
</template>

<style scoped>
.pe { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
</style>
