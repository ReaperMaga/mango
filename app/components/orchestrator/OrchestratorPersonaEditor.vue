<script setup lang="ts">
import type { Orchestration, Persona, PersonaRole } from '~/types/orchestration'
import { useOrchestrator, type PersonaPatch } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * One persona, opened in place under its row: name, role, focus, brief and what it runs on. The role
 * changes only in a draft (tasks and reviews refer to it once the run has started).
 */
const props = defineProps<{ run: Orchestration; persona: Persona }>()
const emit = defineEmits<{ done: [] }>()

const orch = useOrchestrator()
const { t, personaName, personaFocus, roleText } = useOrchestratorWords()
const id = useId()

const draft = computed(() => props.run.status === 'draft')
const otherLead = computed(() => props.run.personas.some(p => p.role === 'lead' && p.id !== props.persona.id))
const roles = computed(() => (['lead', 'worker', 'reviewer'] as const).map(r => ({
  value: r,
  label: roleText(r),
  disabled: !draft.value || (r === 'lead' && otherLead.value),
  title: t(`orchestrator.roleHints.${r}`),
})))

const set = (patch: PersonaPatch) => orch.updatePersona(props.run.id, props.persona.id, patch)
/** Editing a ready-made persona's name or focus keeps the other as it was shown (the translation), not the English. */
function setText(patch: { name?: string; focus?: string }) {
  set(props.persona.template ? { name: personaName(props.persona), focus: personaFocus(props.persona), ...patch } : patch)
}
const nameField = ref<HTMLInputElement | null>(null)
onMounted(() => nextTick(() => nameField.value?.focus()))
</script>

<template>
  <div class="pe" @keydown.esc.stop="emit('done')">
    <div class="pe__row">
      <UiField :label="t('orchestrator.setup.name')" :for="`${id}-name`" class="pe__name">
        <input
          :id="`${id}-name`"
          ref="nameField"
          class="pe__input"
          type="text"
          maxlength="40"
          :value="persona.name || persona.template ? personaName(persona) : ''"
          spellcheck="false"
          autocomplete="off"
          @input="setText({ name: ($event.target as HTMLInputElement).value })"
        >
      </UiField>
      <UiField :label="t('orchestrator.setup.role')" :hint="draft ? t(`orchestrator.roleHints.${persona.role}`) : t('orchestrator.setup.roleLocked')">
        <SettingsSegmented :model-value="persona.role" :options="roles" :label="t('orchestrator.setup.role')" @update:model-value="(r: PersonaRole) => set({ role: r })" />
      </UiField>
    </div>
    <UiField :label="t('orchestrator.setup.focus')" :hint="t('orchestrator.setup.focusHint')" :for="`${id}-focus`">
      <input
        :id="`${id}-focus`"
        class="pe__input"
        type="text"
        maxlength="160"
        :value="personaFocus(persona)"
        autocomplete="off"
        @input="setText({ focus: ($event.target as HTMLInputElement).value })"
      >
    </UiField>
    <UiField :label="t('orchestrator.setup.brief')" :hint="t('orchestrator.setup.briefHint')" :for="`${id}-brief`">
      <textarea
        :id="`${id}-brief`"
        class="pe__input pe__brief"
        rows="6"
        maxlength="4000"
        :value="persona.brief"
        @input="set({ brief: ($event.target as HTMLTextAreaElement).value })"
      />
    </UiField>
    <UiField :label="t('orchestrator.setup.runsOn')">
      <OrchestratorRunPicker
        :project-path="run.projectPath"
        :agent="persona.agent"
        :model="persona.model"
        :effort="persona.effort"
        @change="v => set(v)"
      />
    </UiField>
    <div class="pe__foot">
      <UiButton size="sm" @click="emit('done')">{{ t('common.actions.done') }}</UiButton>
    </div>
  </div>
</template>

<style scoped>
.pe { display: grid; gap: var(--space-4); padding: var(--space-3) var(--space-3) var(--space-3) var(--space-8); }
.pe :deep(.field + .field) { margin-top: 0; }
.pe__row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-4); align-items: start; }
.pe__input {
  width: 100%;
  height: 32px;
  padding: 0 var(--space-3);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  color: var(--fg);
  font: inherit;
  font-size: var(--text-sm);
  transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.pe__input:focus { outline: none; border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
.pe__brief { height: auto; min-height: 120px; padding: var(--space-2) var(--space-3); line-height: var(--leading-normal); resize: vertical; }
.pe__foot { display: flex; justify-content: flex-end; }
@container orc (max-width: 560px) {
  .pe { padding-left: var(--space-3); }
  .pe__row { grid-template-columns: minmax(0, 1fr); }
}
</style>
