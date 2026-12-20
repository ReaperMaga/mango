<script setup lang="ts">
import type { Orchestration, Persona, PersonaRole } from '~/types/orchestration'
import { useOrchestrator, type PersonaPatch } from '~/stores/orchestrator'
import { STRICTNESS_LEVELS, clampStrictness, strictnessOf } from '~/utils/orchestration'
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
/* A reviewer's strictness: the level's name beside the slider and what it means in practice under it. */
const level = computed(() => strictnessOf(props.persona))
const levelId = computed(() => STRICTNESS_LEVELS.find(l => l.level === level.value)!.id)
function setStrictness(n: number) {
  const s = clampStrictness(n)
  if (s && s !== level.value) set({ strictness: s })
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
      <UiField v-if="!run.format" :label="t('orchestrator.setup.role')" :hint="draft ? t(`orchestrator.roleHints.${persona.role}`) : t('orchestrator.setup.roleLocked')">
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
    <div v-if="persona.role === 'reviewer'" class="pe__strict">
      <span :id="`${id}-strict`" class="pe__strict-label">{{ t('orchestrator.strictness.label') }}</span>
      <div class="pe__strict-row">
        <UiSlider
          class="pe__slider"
          :model-value="level"
          :min="1"
          :max="5"
          :step="1"
          :labelledby="`${id}-strict`"
          :describedby="`${id}-strict-what`"
          :value-text="t(`orchestrator.strictness.levels.${levelId}.name`)"
          @update:model-value="setStrictness"
        />
        <span class="pe__strict-name" aria-hidden="true">{{ t(`orchestrator.strictness.levels.${levelId}.name`) }}</span>
      </div>
      <p :id="`${id}-strict-what`" class="pe__strict-what" aria-live="polite">{{ t(`orchestrator.strictness.levels.${levelId}.what`) }}</p>
    </div>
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
.pe { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-4); padding: var(--space-3) var(--space-3) var(--space-3) var(--space-8); }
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
/* Strictness: the field label, the slider with the level's name beside it, one line of what that means under it. */
.pe__strict { display: grid; gap: 6px; }
.pe__strict-label { font-size: var(--text-xs); font-weight: 560; color: var(--fg-muted); }
.pe__strict-row { display: grid; grid-template-columns: minmax(120px, 260px) auto; align-items: center; gap: var(--space-3); justify-content: start; }
.pe__strict-name { min-width: 10ch; font-size: var(--text-sm); font-weight: 560; color: var(--fg); }
.pe__strict-what { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); max-width: 70ch; }
@container (max-width: 560px) {
  .pe { padding-left: var(--space-3); }
  .pe__row { grid-template-columns: minmax(0, 1fr); }
}
</style>
