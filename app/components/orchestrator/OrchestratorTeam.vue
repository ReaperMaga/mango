<script setup lang="ts">
import { ArrowLeft, ArrowRight, ChevronDown, Plus, Sparkles, Trash2, UserRound } from 'lucide-vue-next'
import type { Orchestration, OrchestrationDefaults, Persona, WorkerGroup } from '~/types/orchestration'
import type { MenuItem } from '~/types/ui'
import { MAX_REVIEW_ROUNDS, PERSONA_TEMPLATES, domainExpert, type TeamProblem } from '~/utils/orchestration'
import { MAX_WORKERS, suggestedGroups } from '~/utils/runWorkflow'
import { useOrchestrator } from '~/stores/orchestrator'
import { templateIcon, useOrchestratorWords } from '~/composables/orchestratorWords'
import { isListed, useRunWires, type Wire } from '~/composables/runWires'

/** The team as the graph every phase will follow: who works, that the lead puts it together, who reviews, and what happens then. Each card opens what that member runs on. */
const props = defineProps<{ run: Orchestration; problems: TeamProblem[]; attaching: boolean }>()
const emit = defineEmits<{ generate: [] }>()
const orch = useOrchestrator()
const { t, personaName, personaFocus, strictnessText, modelText } = useOrchestratorWords()
const MAX_REVIEWERS = 11
const SHOWN = 4

const lead = computed(() => props.run.personas.find(p => p.role === 'lead'))
const reviewers = computed(() => props.run.personas.filter(p => p.role === 'reviewer'))
const problemOf = (id: string | undefined) => {
  const found = id && props.problems.find(p => p.persona === id)
  return found ? t(`orchestrator.problems.${found.code}`) : ''
}

/* ---------- workers: slots of groups that run on the same model ---------- */
interface Slot { agent: WorkerGroup['agent']; model: string; effort?: string | null; group: string }
const groups = computed(() => props.run.workerGroups ?? [])
const workers = computed<Slot[]>(() => groups.value.flatMap(g => Array.from({ length: g.count }, () => ({ agent: g.agent, model: g.model, effort: g.effort, group: g.id }))))
const workerIds = computed(() => props.run.personas.filter(p => p.role === 'worker').map(p => p.id))
const defaults = computed<OrchestrationDefaults>(() => props.run.defaults ?? workers.value.at(-1) ?? lead.value ?? { agent: 'claude', model: 'default', effort: null })
/** Neighbours on the same model are one group again; a group keeps its id, so its workers keep their chats. */
function saveWorkers(slots: Slot[]) {
  const next: WorkerGroup[] = []
  for (const s of slots) {
    const last = next.at(-1)
    if (last && last.agent === s.agent && last.model === s.model && (last.effort ?? null) === (s.effort ?? null)) last.count++
    else next.push({ id: next.some(g => g.id === s.group) ? crypto.randomUUID() : s.group, agent: s.agent, model: s.model, effort: s.effort ?? null, count: 1 })
  }
  orch.setGroups(props.run.id, next)
}
const addWorker = () => saveWorkers([...workers.value, { agent: defaults.value.agent, model: defaults.value.model, effort: defaults.value.effort, group: crypto.randomUUID() }])
const setWorker = (i: number, v: OrchestrationDefaults) => saveWorkers(workers.value.map((s, n) => (n === i ? { ...s, ...v } : s)))

/* ---------- reviewers ---------- */
const root = ref<HTMLElement | null>(null)
async function openCard(id: string) {
  await nextTick()
  root.value?.querySelector<HTMLElement>(`[data-persona-row="${CSS.escape(id)}"]`)?.click()
}
function add(template?: string | ReturnType<typeof domainExpert>) {
  const p = orch.addPersona(props.run.id, 'reviewer', template)
  if (p) void openCard(p.id)
}
const expert = ref(false)
const field = ref('')
function addExpert() {
  const name = field.value.trim()
  if (!name) return
  expert.value = false
  field.value = ''
  // Its brief stays the agent's English; the name and focus are the person's words.
  add({ ...domainExpert(name), name: t('orchestrator.setup.expertName', { field: name }).slice(0, 40), focus: t('orchestrator.setup.expertFocus', { field: name }) })
}
const addItems = computed<MenuItem[]>(() => [
  ...PERSONA_TEMPLATES.filter(x => x.role === 'reviewer').map((x): MenuItem => ({
    label: t(`orchestrator.templates.${x.id}.name`), icon: markRaw(templateIcon(x.id)), hint: t(`orchestrator.templates.${x.id}.focus`), onSelect: () => add(x.id),
  })),
  { label: t('orchestrator.setup.expert'), icon: markRaw(templateIcon('domain-expert')), onSelect: () => { expert.value = true } },
  { label: t('orchestrator.setup.blank.reviewer'), icon: UserRound, onSelect: () => add() },
  { label: t('teamUI.set.suggest'), icon: Sparkles, divider: true, disabled: props.attaching, onSelect: () => emit('generate') },
])
function move(p: Persona, by: number) {
  const other = reviewers.value[reviewers.value.indexOf(p) + by]
  if (!other) return
  orch.movePersona(props.run.id, p.id, props.run.personas.indexOf(other))
  void nextTick(() => root.value?.querySelector<HTMLElement>(`[data-persona-row="${CSS.escape(p.id)}"]`)?.focus())
}
const rounds = computed(() => props.run.settings.reviewRounds)
const roundItems = computed<MenuItem[]>(() => [
  ...Array.from({ length: MAX_REVIEW_ROUNDS + 1 }, (_, n): MenuItem => ({
    label: n ? t('teamUI.set.rounds', { n }, n) : t('teamUI.set.noRounds'), check: 'radio', checked: rounds.value === n,
    onSelect: () => orch.update(props.run.id, { settings: { reviewRounds: n } }),
  })),
])

/* ---------- a draft of the old format ---------- */
const proposal = computed(() => (props.run.format ? [] : suggestedGroups(props.run)))

/* ---------- the lines ---------- */
const keysOf = (n: number, k: string) => Array.from({ length: n }, (_, i) => `${k}${i}`)
const wires = computed<Wire[]>(() => [
  ...keysOf(workers.value.length, 'w').map(from => ({ from, to: 'join', kind: 'done' as const })),
  ...(reviewers.value.length ? reviewers.value.flatMap((_, i) => [{ from: 'join', to: 'r' + i, kind: 'done' as const }, { from: 'r' + i, to: 'fix', kind: 'done' as const }]) : [{ from: 'join', to: 'fix', kind: 'done' as const }]),
])
const { width, drawn } = useRunWires(root, () => wires.value)
/** The place to add one more takes a card's room, or only a plus once there are many. */
const cols = (n: number, max: number) => n + (n < Math.min(max, SHOWN) ? 1 : 0)
const layer = (n: number, max: number) => ({
  class: { 'is-list': isListed(cols(n, max), width.value, 170), 'is-full': n >= SHOWN && n < max },
  style: { '--n': cols(n, max) },
})
</script>

<template>
  <div v-if="!run.format" class="old">
    <p class="m-second">{{ t('setupUI.legacy') }}</p>
    <p v-for="g in proposal" :key="g.id" class="m-second">{{ g.count }} × {{ modelText(g.agent, g.model, run.projectPath) }}</p>
    <UiButton @click="orch.setGroups(run.id, proposal, true)">{{ t('setupUI.convert') }}</UiButton>
  </div>
  <div v-else ref="root" class="tg" role="group" :aria-label="t('orchestrator.setup.team')">
    <svg class="tg__w" aria-hidden="true"><path v-for="(w, i) in drawn" :key="i" :d="w.d" /></svg>
    <div class="lay" v-bind="layer(workers.length, MAX_WORKERS)">
      <OrchestratorPopup v-for="(w, i) in workers" :key="i" data-card :data-n="'w' + i" :label="t('teamUI.set.worker', { n: i + 1 })">
        <template #default="{ toggle, open }">
          <button type="button" class="card" :class="{ on: open }" :data-persona-row="workerIds[i]" aria-haspopup="dialog" :aria-expanded="open" @click="toggle">
            <UiAgentIcon :agent="w.agent" /><span class="card__t m-cut">{{ t('teamUI.set.worker', { n: i + 1 }) }}</span><ChevronDown class="card__c" />
            <span class="card__s m-cut" :class="{ 'is-fail': problemOf(workerIds[i]) }">{{ problemOf(workerIds[i]) || modelText(w.agent, w.model, run.projectPath) }}</span>
          </button>
        </template>
        <template #panel="{ close }">
          <div class="ed">
            <span class="m-name ed__n">{{ t('teamUI.set.worker', { n: i + 1 }) }}</span>
            <OrchestratorRunPicker :project-path="run.projectPath" :agent="w.agent" :model="w.model" :effort="w.effort" @change="v => setWorker(i, v)" />
          </div>
          <div class="pop-sep" />
          <button type="button" class="pop-row" @click="close(false); saveWorkers(workers.filter((_, n) => n !== i))"><span class="pop-ic"><Trash2 /></span><span class="pop-label">{{ t('teamUI.set.remove') }}</span></button>
        </template>
      </OrchestratorPopup>
      <button v-if="workers.length < MAX_WORKERS" type="button" class="card card--add" :title="t('teamUI.set.addWorker')" @click="addWorker"><Plus /><span class="card__t">{{ t('teamUI.set.addWorker') }}</span><span class="card__s m-cut">{{ t('teamUI.set.addWorkerHint') }}</span></button>
    </div>
    <OrchestratorPopup v-if="lead" data-n="join" :label="personaName(lead)">
      <template #default="{ toggle, open }">
        <button type="button" class="card card--w" :class="{ on: open }" :data-persona-row="lead.id" aria-haspopup="dialog" :aria-expanded="open" @click="toggle">
          <UiAgentIcon :agent="lead.agent" /><span class="card__t m-cut">{{ t(workers.length ? 'teamUI.set.leadJoins' : 'teamUI.set.leadBuilds') }}</span>
          <span class="card__e" :class="{ 'is-fail': problemOf(lead.id) }"><span class="m-cut">{{ problemOf(lead.id) || modelText(lead.agent, lead.model, run.projectPath) }}</span><ChevronDown /></span>
        </button>
      </template>
      <template #panel><div class="ed"><OrchestratorPersonaEditor :run="run" :persona="lead" /></div></template>
    </OrchestratorPopup>
    <UiButton v-else @click="orch.addPersona(run.id, 'lead', 'lead')">{{ t('orchestrator.setup.blank.lead') }}</UiButton>
    <div class="lay" v-bind="layer(reviewers.length, MAX_REVIEWERS)">
      <OrchestratorPopup v-for="(p, i) in reviewers" :key="p.id" data-card :data-n="'r' + i" :label="personaName(p)">
        <template #default="{ toggle, open }">
          <button type="button" class="card" :class="{ on: open }" :data-persona-row="p.id" :title="personaFocus(p)" aria-haspopup="dialog" :aria-expanded="open" @click="toggle" @keydown.alt.left.prevent="move(p, -1)" @keydown.alt.right.prevent="move(p, 1)" @keydown.alt.up.prevent="move(p, -1)" @keydown.alt.down.prevent="move(p, 1)">
            <UiAgentIcon :agent="p.agent" /><span class="card__t m-cut">{{ personaName(p) }}</span><ChevronDown class="card__c" />
            <span class="card__s m-cut" :class="{ 'is-fail': problemOf(p.id) }">{{ problemOf(p.id) || [modelText(p.agent, p.model, run.projectPath), strictnessText(p)].join(' · ') }}</span>
          </button>
        </template>
        <template #panel="{ close }">
          <div class="ed"><OrchestratorPersonaEditor :run="run" :persona="p" /></div>
          <div class="pop-sep" />
          <button v-if="i" type="button" class="pop-row" @click="close(false); move(p, -1)"><span class="pop-ic"><ArrowLeft /></span><span class="pop-label">{{ t('orchestrator.setup.moveUp') }}</span></button>
          <button v-if="i < reviewers.length - 1" type="button" class="pop-row" @click="close(false); move(p, 1)"><span class="pop-ic"><ArrowRight /></span><span class="pop-label">{{ t('orchestrator.setup.moveDown') }}</span></button>
          <button type="button" class="pop-row" @click="close(false); orch.removePersona(run.id, p.id)"><span class="pop-ic"><Trash2 /></span><span class="pop-label">{{ t('teamUI.set.remove') }}</span></button>
        </template>
      </OrchestratorPopup>
      <UiMenu v-if="reviewers.length < MAX_REVIEWERS" class="tg__add" :items="addItems" :width="304" :label="t('setupUI.add')">
        <template #default="{ toggle, open }"><button type="button" class="card card--add" :title="t('teamUI.set.addReviewer')" :class="{ on: open }" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><Plus /><span class="card__t">{{ t('teamUI.set.addReviewer') }}</span><span class="card__s m-cut">{{ t('teamUI.set.addReviewerHint') }}</span></button></template>
      </UiMenu>
    </div>
    <UiMenu v-if="reviewers.length && lead" data-n="fix" :items="roundItems" placement="bottom-end" :width="264" :label="t('setupUI.rounds')">
      <template #default="{ toggle, open }">
        <button type="button" class="card card--w" :class="{ on: open }" aria-haspopup="menu" :aria-expanded="open" :title="t('teamUI.set.roundsHint')" @click="toggle">
          <UiAgentIcon :agent="lead.agent" /><span class="card__t m-cut">{{ t('teamUI.set.leadFixes') }}</span><span class="card__e">{{ rounds ? t('teamUI.set.upTo', { n: rounds }, rounds) : t('teamUI.set.noRounds') }}<ChevronDown /></span>
        </button>
      </template>
    </UiMenu>
    <div v-else-if="lead" data-n="fix" class="card card--w is-still"><UiAgentIcon :agent="lead.agent" /><span class="card__t m-cut">{{ t(run.settings.commit ? 'teamUI.set.leadCommits' : 'teamUI.set.leadChecks') }}</span><span class="card__e">{{ t('teamUI.set.every') }}</span></div>
    <UiDialog :open="expert" :title="t('orchestrator.setup.expert').replace('…', '')" :width="440" @close="expert = false">
      <form id="orc-expert" @submit.prevent="addExpert"><UiField :label="t('orchestrator.setup.expertField')" for="orc-expert-field"><UiInput id="orc-expert-field" v-model="field" maxlength="60" :placeholder="t('orchestrator.setup.expertPlaceholder')" /></UiField></form>
      <template #footer>
        <UiButton variant="ghost" @click="expert = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="primary" type="submit" form="orc-expert" :disabled="!field.trim()">{{ t('orchestrator.setup.expertAdd') }}</UiButton>
      </template>
    </UiDialog>
  </div>
</template>

<style scoped>
.tg { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; }
.tg__w { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
.tg__w path { fill: none; stroke: var(--line-strong); stroke-width: 1.5; }
.tg__add :deep(.menu), .tg__add { display: grid; min-width: 0; }
.lay { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 12px; }
.lay.is-full { grid-template-columns: repeat(var(--n), minmax(0, 1fr)) 32px; }
.lay.is-full:not(.is-list) .card--add { grid-template-columns: 16px; }
.lay.is-full:not(.is-list) .card--add span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.lay.is-list { grid-template-columns: repeat(auto-fill, minmax(176px, 1fr)); gap: 8px; }
.card { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: 8px; align-content: center; align-items: center; width: 100%; min-width: 0; min-height: var(--h-two); padding: 5px 7px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--bg-canvas); color: var(--fg); text-align: left; font-size: var(--text-sm); line-height: var(--lh-sm); }
.card:is(button):hover { border-color: var(--line-strong); background: color-mix(in oklab, var(--bg-canvas), var(--fg) 4%); }
.card.on { border-color: var(--fg-subtle); background: color-mix(in oklab, var(--bg-canvas), var(--fg) 8%); }
.card > svg { width: 16px; height: 16px; stroke-width: 1.75; }
.card > .card__c, .card__e svg { width: 14px; height: 14px; color: var(--fg-subtle); }
.card__s { grid-column: 2 / 4; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.card__s.is-fail, .card__e.is-fail { color: var(--ripe-error-fg); }
.card--add { border-style: dashed; color: var(--fg-muted); }
/* Alone in its row it stands on the main line, like the lead. */
.lay > .card--add:only-child, .lay > .tg__add:only-child .card--add { padding-inline: 23px; }
.card--w { min-height: var(--h-ctl); padding: 0 23px; }
.card__e { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.old { display: grid; justify-items: start; gap: 8px; padding: 0 24px; }
.ed { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; padding: 4px; }
.ed__n { padding: 0 4px; }
</style>
