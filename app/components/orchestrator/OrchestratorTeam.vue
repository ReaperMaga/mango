<script setup lang="ts">
import { ArrowDown, ArrowUp, ClipboardCheck, Crown, Ellipsis, Pencil, SlidersHorizontal, GraduationCap, Plus, Sparkles, Trash2, UserRound } from 'lucide-vue-next'
import type { Orchestration, Persona, PersonaRole } from '~/types/orchestration'
import type { MenuItem } from '~/types/ui'
import { PERSONA_TEMPLATES, domainExpert, type TeamProblem } from '~/utils/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'
import { templateIcon, useOrchestratorWords } from '~/composables/orchestratorWords'


const props = defineProps<{ run: Orchestration; problems: TeamProblem[]; attaching: boolean }>()
const emit = defineEmits<{ generate: [] }>()

const orch = useOrchestrator()
const { t, personaName, personaFocus, roleText, strictnessText } = useOrchestratorWords()

const editing = ref<string | null>(null)
const lead = computed(() => props.run.personas.find(p => p.role === 'lead'))
const reviewers = computed(() => props.run.personas.filter(p => p.role === 'reviewer'))
const full = computed(() => reviewers.value.length >= 11)
const showDefaults = ref(false)

function add(role: PersonaRole, template?: string | ReturnType<typeof domainExpert>) {
  const p = orch.addPersona(props.run.id, role, template)
  if (p) editing.value = p.id
}

const addItems = computed<MenuItem[]>(() => [
  { label: t('orchestrator.setup.blank.reviewer'), icon: UserRound, onSelect: () => add('reviewer') },
  ...PERSONA_TEMPLATES.filter(tpl => tpl.role === 'reviewer').map((tpl, i): MenuItem => ({
    label: t(`orchestrator.templates.${tpl.id}.name`),
    icon: markRaw(templateIcon(tpl.id)),
    hint: t(`orchestrator.templates.${tpl.id}.focus`),
    aside: roleText(tpl.role),
    group: i === 0 ? t('orchestrator.setup.fromTemplate') : undefined,
    divider: i === 0,
    onSelect: () => add(tpl.role, tpl.id),
  })),
  { label: t('orchestrator.setup.expert'), aside: roleText('reviewer'), icon: markRaw(templateIcon('domain-expert')), onSelect: () => { expertOpen.value = true; nextTick(() => expertField.value?.focus()) } },
])

/* A domain expert needs its field first. */
const expertOpen = ref(false)
const expertName = ref('')
const expertField = ref<HTMLInputElement | null>(null)
function addExpert() {
  if (!expertName.value.trim()) return
  const field = expertName.value.trim()
  // Its brief stays the agent's English; the name and focus are the person's words.
  add('reviewer', { ...domainExpert(field), name: t('orchestrator.setup.expertName', { field }).slice(0, 40), focus: t('orchestrator.setup.expertFocus', { field }) })
  expertName.value = ''
  expertOpen.value = false
}

/* ---------- team defaults: what new personas start on, and putting the whole team on them ---------- */
const threads = useThreads()
const defaults = computed(() => {
  const d = props.run.defaults ?? props.run.personas.find(p => p.role === 'lead') ?? threads.defaultsFor(props.run.projectPath)
  return { agent: d.agent, model: d.model, effort: d.effort ?? null }
})
/** Personas not on the defaults now: those "Apply to all" would change. */
const differing = computed(() => props.run.personas.filter(p =>
  p.agent !== defaults.value.agent || p.model !== defaults.value.model || (p.effort ?? null) !== defaults.value.effort).length)
/* It asks once (for a few seconds) when it would change personas set up otherwise. */
const confirming = ref(false)
let confirmTimer: ReturnType<typeof setTimeout> | undefined
function applyAll() {
  if (!differing.value) return
  if (!confirming.value) {
    confirming.value = true
    clearTimeout(confirmTimer)
    confirmTimer = setTimeout(() => (confirming.value = false), 4000)
    return
  }
  clearTimeout(confirmTimer)
  confirming.value = false
  // A run whose defaults were never chosen shows its lead's (or the project's): those become its defaults first.
  if (!props.run.defaults) orch.setDefaults(props.run.id, defaults.value)
  orch.applyDefaults(props.run.id)
}
onBeforeUnmount(() => clearTimeout(confirmTimer))

function focus(id: string) {
  nextTick(() => document.querySelector<HTMLElement>(`[data-persona-row="${CSS.escape(id)}"]`)?.focus())
}
function done(p: Persona) {
  editing.value = null
  focus(p.id)
}
function move(p: Persona, by: number) {
  const other = reviewers.value[reviewers.value.indexOf(p) + by]
  if (!other) return
  orch.movePersona(props.run.id, p.id, props.run.personas.indexOf(other))
  focus(p.id)
}
function actions(p: Persona, index: number): MenuItem[] {
  return [
    { label: t('common.actions.edit'), icon: Pencil, onSelect: () => { editing.value = p.id } },
    { label: t('orchestrator.setup.moveUp'), icon: ArrowUp, disabled: index === 0, onSelect: () => move(p, -1) },
    { label: t('orchestrator.setup.moveDown'), icon: ArrowDown, disabled: index === reviewers.value.length - 1, onSelect: () => move(p, 1) },
    { label: t('orchestrator.setup.remove', { name: personaName(p) }), icon: Trash2, onSelect: () => orch.removePersona(props.run.id, p.id) },
  ]
}
</script>

<template>
  <section class="team" :aria-label="t('orchestrator.setup.team')">
    <header>
      <h3>{{ t('orchestrator.setup.team') }}</h3>
      <span class="count tabular" aria-live="polite">{{ run.personas.length === 1 ? t('setupUI.oneAgent') : t('setupUI.agents', { n: run.personas.length }) }}</span>
      <UiButton size="sm" variant="ghost" :aria-expanded="showDefaults" @click="showDefaults = !showDefaults"><SlidersHorizontal /> {{ t('orchestrator.setup.defaults') }}</UiButton>
    </header>
    <div v-if="showDefaults">
      <div class="team__picks">
        <OrchestratorRunPicker
          :project-path="run.projectPath"
          :agent="defaults.agent"
          :model="defaults.model"
          :effort="defaults.effort"
          :aria-label="t('orchestrator.setup.defaults')"
          @change="v => orch.setDefaults(run.id, v)"
        />
        <UiButton
          size="sm"
          :variant="confirming ? 'secondary' : 'ghost'"
          class="team__apply"
          :disabled="!differing"
          @click="applyAll"
        >{{ confirming ? t('orchestrator.setup.applyConfirm', differing) : t('orchestrator.setup.applyAll') }}</UiButton>
      </div>
    </div>
    <template v-for="role in (['lead', 'reviewer'] as const)" :key="role">
      <OrchestratorWorkers v-if="role === 'reviewer'" :run="run" :defaults="defaults" />
      <section>
        <header v-if="role === 'reviewer'">
          <ClipboardCheck :size="16" /><h4>{{ t('setupUI.reviewers') }}</h4>
          <span class="count tabular">{{ reviewers.length }}</span>
          <div class="reviewer-actions">
            <UiButton size="sm" variant="ghost" :disabled="attaching || !run.format" :aria-label="t('setupUI.generate')" :title="t('setupUI.generate')" @click="emit('generate')">
              <Sparkles /><span class="generate">{{ t('setupUI.generate') }}</span><span class="short">{{ t('orchestrator.setup.generate') }}</span>
            </UiButton>
            <UiMenu :items="addItems" placement="bottom-end" :width="300" :max-width="420" :label="t('setupUI.add')">
              <template #default="{ toggle, open }">
                <UiButton size="sm" :disabled="full || !run.format" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><Plus /> {{ t('setupUI.add') }}</UiButton>
              </template>
            </UiMenu>
          </div>
        </header>
        <UiButton v-if="role === 'lead' && !lead" @click="add('lead', 'lead')">{{ t('orchestrator.setup.blank.lead') }}</UiButton>
        <template v-for="(p, i) in run.personas.filter(p => p.role === role)" :key="p.id">
          <div class="row" :class="{ reviewer: role === 'reviewer' }">
            <Crown v-if="role === 'lead'" :size="16" />
            <button type="button" class="who" :data-persona-row="p.id" :aria-expanded="editing === p.id"
              :aria-label="t('orchestrator.setup.edit', { name: personaName(p) })"
              @click="editing = editing === p.id ? null : p.id" @keydown.alt.up.prevent="move(p, -1)" @keydown.alt.down.prevent="move(p, 1)">
              <strong>{{ personaName(p) }}</strong>
              <small v-if="strictnessText(p)">{{ t('orchestrator.strictness.label') }} · {{ strictnessText(p) }}</small>
              <span :title="personaFocus(p)">{{ personaFocus(p) }}</span>
            </button>
            <OrchestratorRunPicker :project-path="run.projectPath" :agent="p.agent" :model="p.model" :effort="p.effort" @change="orch.updatePersona(run.id, p.id, $event)" />
            <UiIconButton v-if="role === 'lead'" size="sm" :label="t('common.actions.edit')" @click="editing = editing === p.id ? null : p.id"><Pencil /></UiIconButton>
            <UiMenu v-else :items="actions(p, i)" placement="bottom-end" :label="personaName(p)">
              <template #default="{ toggle }"><UiIconButton size="sm" :label="personaName(p)" @click="toggle"><Ellipsis /></UiIconButton></template>
            </UiMenu>
          </div>
          <p v-for="problem in problems.filter(x => x.persona === p.id)" :key="problem.code" role="note">{{ t(`orchestrator.problems.${problem.code}`) }}</p>
          <Transition name="run-swap">
            <OrchestratorPersonaEditor v-if="editing === p.id" :run="run" :persona="p" @done="done(p)" />
          </Transition>
        </template>
      </section>
    </template>
    <form v-if="expertOpen" class="team__expert" @submit.prevent="addExpert">
      <GraduationCap class="team__expert-icon" aria-hidden="true" />
      <input
        ref="expertField"
        v-model="expertName"
        class="team__expert-field"
        type="text"
        maxlength="60"
        :aria-label="t('orchestrator.setup.expertField')"
        :placeholder="t('orchestrator.setup.expertPlaceholder')"
        @keydown.esc.stop="expertOpen = false"
      >
      <UiButton size="sm" type="submit" :disabled="!expertName.trim()">{{ t('orchestrator.setup.expertAdd') }}</UiButton>
      <UiButton size="sm" variant="ghost" @click="expertOpen = false">{{ t('common.actions.cancel') }}</UiButton>
    </form>
  </section>
</template>

<style scoped>
.team { container-type: inline-size; min-width: 0; }
header, .row, .team__picks, .reviewer-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
.short { display: none; }
header, .row { color: var(--fg-subtle); }
h3, h4 { margin: 0; color: var(--fg); font-weight: 620; }
h3 { font-size: var(--text-xl); }
h4 { font-size: var(--text-md); }
.count, .team__picks { margin-right: auto; font-size: var(--text-sm); }
.team__picks { margin-top: var(--space-2); }
.team > section { margin-top: var(--space-3); padding-block: var(--space-3) var(--space-1); border-top: 1px solid var(--line-soft); }
.row { min-height: 44px; }
.reviewer { position: relative; margin: var(--space-2) 0 0 var(--space-5); }
.reviewer::before { content: ''; position: absolute; top: -8px; left: -14px; height: 30px; width: 10px; border-left: 1px solid var(--line-strong); border-bottom: 1px solid var(--line-strong); border-bottom-left-radius: var(--radius-sm); }
.who { flex: 1 1 150px; min-width: 0; text-align: left; }
.who:hover strong { color: var(--accent-ink); }
.who strong { font-size: var(--text-md); color: var(--fg); overflow-wrap: anywhere; transition: color var(--dur-fast) var(--ease-out); }
.who small { margin-left: var(--space-2); }
.who span { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; overflow: hidden; }
.who small, .who span { color: var(--fg-subtle); font-size: var(--text-xs); }
p[role="note"] { margin: 0; color: var(--ripe-error-fg); font-size: var(--text-xs); }
.team :deep(.picks) { display: grid; width: min(390px, 100%); grid-template-columns: minmax(0, 1.08fr) minmax(0, 1.06fr) minmax(0, 1fr); }
@container (max-width: 410px) {
  .generate { display: none; }
  .short { display: inline; }
  .team :deep(.picks) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .team :deep(.picks > .menu:first-child) { grid-column: 1 / -1; }
}
@container (max-width: 510px) {
  .reviewer-actions { flex-basis: 100%; justify-content: flex-end; gap: var(--space-1); }
  .reviewer-actions .btn { padding-inline: var(--space-1); gap: var(--space-1); }
}
@container (max-width: 295px) {
  .short { display: none; }
}
@container (500px <= width <= 630px) {
  .workers :deep(.row .picks) { flex: 0 1 370px; min-width: 0; width: auto; }
}
@container (max-width: 630px) {
  .team :deep(.picks) { width: calc(100% - 36px); }
  .who { flex-basis: calc(100% - 32px); }
}
.team__expert { display: flex; align-items: center; gap: var(--space-2); margin-top: var(--space-2); padding: var(--space-2); border-radius: var(--radius-md); background: var(--bg-panel); box-shadow: inset 0 0 0 1px var(--line-soft); }
.team__expert-icon { width: 15px; height: 15px; flex: none; color: var(--fg-subtle); }
.team__expert-field {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 var(--space-2);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  color: var(--fg);
  font: inherit;
  font-size: var(--text-sm);
}
.team__expert-field:focus { outline: none; border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }

</style>
