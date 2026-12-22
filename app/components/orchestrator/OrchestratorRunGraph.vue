<script setup lang="ts">
import { ChevronDown, ChevronRight, Copy, Ellipsis, GitPullRequest, ListChecks, MessageSquare, MessageSquareText, Target } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import type { TeamMessage } from '~/types/orchestration'
import { useRunWires, isListed, type Wire } from '~/composables/runWires'
import type { RunData } from '~/composables/runWorkspace'
import { stepDot, useStepWords } from '~/composables/runStepWords'
import { openExternal } from '~/composables/useBackend'
import { phaseAt, phaseStepId, stepBeside, stepOrder, type PhaseSteps, type Step, type StepState } from '~/utils/runSteps'
import { graphTitle } from '~/utils/runGraph'
import { leadOf } from '~/utils/orchestration'
import { formatCost } from '~/utils/orchestratorView'
import { redactCredentials } from '~/utils/runRedaction'
import { copyText } from '~/utils/clipboard'
import { formatDuration } from '~/utils/time'
import { useOrchestrator } from '~/stores/orchestrator'

/**
 * A run as a graph that reads like a page: the goal is the person's message, down is later, side by side is at the same
 * time. A phase is a header on the main line; the one under way is open, with its steps layer by layer.
 */
const props = defineProps<{ data: RunData; menu: MenuItem[] }>()
const orch = useOrchestrator()
const run = computed(() => props.data.run)
const steps = computed(() => props.data.steps)
const ui = runView(run.value)
const { t, personaName, who, agent, doer, title, says, phaseName, phaseSays, endSays } = useStepWords(() => props.data)

const planning = computed(() => run.value.decisions?.some(d => d.kind === 'plan' && d.status === 'pending') ?? false)
/** The phase the work is in is open; while a plan waits, its first ones are. */
function isOpen(p: PhaseSteps) {
  if (!p.layers.length) return false
  return ui.folds[p.id] ?? (planning.value ? p.index < 2 : !['done', 'plan', 'skip'].includes(p.state))
}
const open = computed(() => new Set(steps.value.phases.filter(isOpen).map(p => p.id)))
function foldAll(value: boolean) {
  for (const p of steps.value.phases) ui.folds[p.id] = value
}
defineExpose({ foldAll })

/* ---------- what was said ---------- */
interface Note { id: string; icon: typeof Target; text: string; under: string; state: StepState; act?: () => void; step?: string; files: NonNullable<TeamMessage['attachments']> }
const lead = computed(() => personaName(leadOf(run.value)))
const plan = computed<Note | null>(() => {
  const step = steps.value.before.find(s => s.kind === 'plan')
  if (!run.value.phases.length || step && step.state !== 'done') return null
  const d = run.value.decisions?.findLast(x => x.kind === 'plan')
  if (d?.status === 'pending') return null
  const tasks = steps.value.phases.reduce((n, p) => n + p.tasks, 0)
  const phases = run.value.phases.length
  return {
    id: 'plan', icon: ListChecks, state: 'done', files: [],
    text: d?.status === 'answered' ? t(d.auto ? 'teamUI.mangoApproved' : 'teamUI.youApproved') : t('teamUI.leadPlanned', { lead: lead.value }),
    under: [t('teamUI.phases', { n: phases }, phases), tasks ? t('teamUI.tasks', { n: tasks }, tasks) : ''].filter(Boolean).join(', '),
    act: step ? () => selectStep(run.value, step.id) : undefined, step: step?.id,
  }
})
const notes = computed(() => {
  const out = new Map<string | null, Note[]>()
  const said = [...(run.value.messages ?? []).map(m => ({ m, sending: false })),
    ...orch.outboxOf(run.value.id).map(m => ({ m: m as TeamMessage, sending: true }))]
  for (const { m, sending } of said) {
    const at = phaseAt(run.value.phases, m.at)
    const from = m.sender ? personaName(run.value.personas.find(p => p.id === m.sender)) : t('orchestrator.messages.you')
    const to = m.recipient === 'team' ? t('runUI.announcement') : m.recipient ? personaName(run.value.personas.find(p => p.id === m.recipient)) : lead.value
    const text = m.goal ? t('teamUI.youChangedGoal') : m.batch ? t('teamUI.yourReview') : redactCredentials(`${m.recipient || m.sender ? `${from} → ${to}` : from}: ${m.text}`)
    const under = m.answer ? redactCredentials(`${to}: ${m.answer}`)
      : m.delivered?.length ? `${t('runUI.delivered')} · ${m.delivered.map(id => personaName(run.value.personas.find(p => p.id === id))).join(', ')}`
        : sending ? t('orchestrator.messages.state.sending')
          : m.recipient ? t('runUI.direct')
            : m.steered && m.answered === undefined ? t('teamUI.readingNow', { lead: lead.value })
              : m.answered !== undefined ? t('orchestrator.messages.state.answered', { lead: lead.value })
                : run.value.status === 'running' ? t('teamUI.readsAfter', { lead: lead.value }) : t('orchestrator.messages.hintPaused', { lead: lead.value })
    const note: Note = {
      id: m.id, icon: m.goal ? Target : m.batch ? MessageSquareText : MessageSquare, text, under, state: 'done', files: m.attachments ?? [],
      act: m.batch ? () => { ui.dialog = 'review' } : m.goal ? () => { ui.dialog = 'goal' } : undefined,
    }
    if (!out.has(at)) out.set(at, [])
    out.get(at)!.push(note)
  }
  return out
})
const unfolded = reactive(new Set<string>())
const toggle = (id: string) => { if (!unfolded.delete(id)) unfolded.add(id) }
const longGoal = computed(() => run.value.goal.length > 600 || run.value.goal.split('\n').length > 8)

/* ---------- lines ---------- */
const root = ref<HTMLElement | null>(null)
const lineOf = (s: StepState): Wire['kind'] => (s === 'run' || s === 'wait' ? 'run' : s === 'done' || s === 'fail' ? 'done' : 'plan')
const wires = computed<Wire[]>(() => {
  void unfolded.size
  const out: Wire[] = []
  for (const p of steps.value.phases) {
    if (!open.value.has(p.id)) continue
    const led = new Set(p.edges.map(e => e[1]))
    const at = new Map(p.layers.flat().map(s => [s.id, s]))
    for (const s of at.values()) if (!led.has(s.id)) out.push({ from: phaseStepId(p.id), to: s.id, kind: lineOf(s.state) })
    for (const [from, to] of p.edges) {
      const s = at.get(to)
      if (s) out.push({ from, to, kind: lineOf(s.state), on: ui.selected === from || ui.selected === to })
    }
  }
  return out
})
const { width, drawn, schedule } = useRunWires(root, () => wires.value)
watch([() => ui.look, notes, unfolded], schedule, { flush: 'post' })

/** Where a layer with fewer cards than one above puts them: under the task they follow, or the first look of the same reviewer. */
function columns(p: PhaseSteps, at: number): { n: number; of: number[] } {
  const layer = p.layers[at]!
  const own = { n: layer.length, of: layer.map((_, i) => i + 1) }
  if (layer[0]!.wide) return own
  const kind = layer[0]!.kind
  for (let i = at - 1; i >= 0; i--) {
    const above = p.layers[i]!
    if (above.length <= layer.length || (kind === 'again' ? above[0]!.kind !== 'review' : above[0]!.kind !== kind)) continue
    const of = layer.map(s => above.findIndex(a => kind === 'again' ? a.who === s.who : p.edges.some(e => e[0] === a.id && e[1] === s.id)) + 1)
    if (of.every(Boolean) && new Set(of).size === of.length) return { n: above.length, of }
    if (kind !== 'again') return own
  }
  return own
}

/* ---------- steps ---------- */
const taken = (s: Step) => props.data.taken.get(s.id) ?? []
const names = computed(() => Object.fromEntries(run.value.personas.map(p => [p.id, who(p.id)])))
/** The newest picture of a phase that is folded. */
const newest = (p: PhaseSteps) => p.layers.flat().flatMap(taken).filter(s => s.file && !s.stale).at(-1)
function pick(id: string) {
  selectStep(run.value, ui.selected === id ? null : id)
}
function toggleFold(p: PhaseSteps) {
  const now = open.value.has(p.id)
  ui.folds[p.id] = !now
  selectStep(run.value, phaseStepId(p.id))
}
function click(e: MouseEvent) {
  const id = (e.target as Element).closest<HTMLElement>('.st')?.dataset.step
  if (id) pick(id)
}

/* ---------- keys ---------- */
const order = computed(() => stepOrder(steps.value, open.value).filter(id => id !== steps.value.before.find(s => s.kind === 'plan')?.id || !plan.value))
const tabbed = computed(() => (ui.selected && order.value.includes(ui.selected) ? ui.selected : order.value.find(id => {
  const s = steps.value.all.get(id)
  return s?.state === 'run' || s?.state === 'wait'
}) ?? order.value[0]))
const el = (id: string) => root.value?.querySelector<HTMLElement>(`[data-step="${CSS.escape(id)}"]`)
function keys(e: KeyboardEvent) {
  if (e.altKey || e.ctrlKey || e.metaKey) return
  const at = (e.target as Element).closest<HTMLElement>('[data-step]')?.dataset.step
  if (!at) return
  const arrows = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] as const
  let next: string | null | undefined
  if (e.key === 'Escape' && ui.selected) { ui.selected = null; e.preventDefault(); return }
  if (e.key === 'Home') next = order.value[0]
  else if (e.key === 'End') next = order.value.at(-1)
  else if ((arrows as readonly string[]).includes(e.key)) {
    const phase = steps.value.phases.find(p => phaseStepId(p.id) === at)
    if (phase && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const want = e.key === 'ArrowRight'
      if (open.value.has(phase.id) !== want) ui.folds[phase.id] = want
      e.preventDefault()
      return
    }
    const inside = steps.value.phases.find(p => p.layers.some(l => l.some(s => s.id === at)))
    next = inside && stepBeside(inside, at, e.key as typeof arrows[number])
    if (!next && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      // Past the last layer: on along the main line.
      const layer = inside?.layers.find(l => l.some(s => s.id === at))
      const edge = layer ? (e.key === 'ArrowUp' ? layer[0] : layer.at(-1))!.id : at
      next = order.value[order.value.indexOf(edge) + (e.key === 'ArrowUp' ? -1 : 1)]
    }
  } else return
  e.preventDefault()
  if (next) el(next)?.focus()
}

/** Bring a step into view: its phase opens for it. */
async function bring() {
  const id = ui.reveal.id
  if (!id) return
  ui.reveal.id = ''
  const phase = steps.value.phases.find(p => p.layers.some(l => l.some(s => s.id === id)))
  if (phase) ui.folds[phase.id] = true
  await nextTick()
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  el(id)?.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' })
}
watch(() => ui.reveal.n, bring)
// Asked for from the timeline or the results: the graph is only there now.
onMounted(bring)

/* ---------- the end ---------- */
const stats = computed(() => orch.statsOf(run.value.id))
const over = computed(() => run.value.status === 'done' && !!run.value.summary)
const lastShots = computed(() => props.data.groups.map(g => g.at(-1)!).filter(s => s.file).slice(-4).reverse())
const pull = computed(() => run.value.phases.findLast(p => p.delivery?.pull)?.delivery?.pull)
const copied = ref(false)
async function copy() {
  await copyText(redactCredentials(run.value.summary ?? ''))
  copied.value = true
  setTimeout(() => (copied.value = false), 1500)
}
const openIssue = (url: string) => { if (/^https:\/\//i.test(url)) openExternal(url).catch(() => {}) }
</script>

<template>
  <div ref="root" class="g" role="group" :aria-label="t('teamUI.graph')" @click="click" @keydown="keys">
    <svg class="g__w" aria-hidden="true"><path v-for="(w, i) in drawn" :key="i" class="w" :class="['w--' + w.kind, { on: w.on }]" :d="w.d" /></svg>

    <div class="m-me g__goal" data-main="goal" data-n="goal">
      <p class="g__goaltext selectable" :class="{ 'is-short': longGoal && !unfolded.has('goal') }">{{ redactCredentials(run.goal) }}</p>
      <button v-if="longGoal" type="button" class="g__more m-small" :aria-expanded="unfolded.has('goal')" @click.stop="toggle('goal')">{{ t(unfolded.has('goal') ? 'orchestrator.messages.showLess' : 'orchestrator.messages.showAll') }}</button>
      <ChatAttachmentList v-if="run.goalAttachments?.length" class="g__files" :attachments="run.goalAttachments" />
      <OrchestratorSource v-if="run.source" class="g__files" :source="run.source" />
    </div>

    <component :is="plan.act ? 'button' : 'div'" v-if="plan" :type="plan.act ? 'button' : undefined" class="sp sp--two" :class="{ on: plan.step && ui.selected === plan.step }" data-main="done" :data-step="plan.step" @click="plan.act?.()">
      <span class="sp__i"><ListChecks /></span>
      <span class="sp__m"><span class="sp__t">{{ plan.text }}</span><span class="m-row__s">{{ plan.under }}</span></span>
    </component>
    <template v-for="s in steps.before" :key="s.id">
      <button v-if="s.kind !== 'plan' || !plan && !planning" type="button" class="sp sp--two" :class="{ on: ui.selected === s.id }" :data-main="lineOf(s.state)" :data-step="s.id" :tabindex="tabbed === s.id ? 0 : -1" :aria-pressed="ui.selected === s.id" @click="pick(s.id)">
        <UiRipenessDot :status="stepDot(s.state)" />
        <span class="sp__m"><span class="sp__t m-cut">{{ title(s) }}</span><span class="m-row__s"><template v-for="(x, i) in says(s)" :key="i"><template v-if="i"> · </template><span :class="x.tone">{{ x.text }}</span></template></span></span>
      </button>
    </template>
    <template v-for="n in notes.get(null)" :key="n.id"><OrchestratorNote :note="n" :open="unfolded.has(n.id)" @toggle="toggle(n.id)" /></template>

    <template v-for="p in steps.phases" :key="p.id">
      <section :aria-label="phaseName(p)">
        <button
          type="button"
          class="sp ph"
          :class="['s-' + p.state, { 'is-open': open.has(p.id), on: ui.selected === phaseStepId(p.id) }]"
          :data-main="p.state === 'hold' || p.state === 'rest' ? 'done' : lineOf(p.state)"
          :data-n="phaseStepId(p.id)"
          :data-step="phaseStepId(p.id)"
          :aria-expanded="open.has(p.id)"
          :tabindex="tabbed === phaseStepId(p.id) ? 0 : -1"
          @click="toggleFold(p)"
        >
          <UiRipenessDot :status="stepDot(p.state)" />
          <span class="ph__t"><span class="m-name m-cut">{{ phaseName(p) || t('runUI.phase') }}</span><span class="m-cut" :class="phaseSays(p).tone ?? 'm-quiet'">{{ phaseSays(p).text }}</span></span>
          <span class="m-row__e">
            <OrchestratorThumb v-if="!open.has(p.id) && newest(p)" :run="run" :shot="newest(p)!" small nested @open="ui.shot = newest(p)!.id" />
            <span v-if="p.ms !== null && p.state !== 'plan'" class="ph__d tabular">{{ formatDuration(p.ms) }}</span>
            <component :is="open.has(p.id) ? ChevronDown : ChevronRight" class="ph__c" aria-hidden="true" />
          </span>
        </button>
        <div v-if="open.has(p.id)" class="ph__b" data-main="body">
          <div
            v-for="(layer, i) in p.layers"
            :key="i"
            class="lay"
            :class="{ 'is-list': isListed(layer.length, width), 'is-half': width > 520 }"
            :style="{ '--n': columns(p, i).n }"
          >
            <OrchestratorStep
              v-for="(s, j) in layer"
              :key="s.id"
              :style="isListed(layer.length, width) ? undefined : { gridColumn: columns(p, i).of[j], gridRow: 1 }"
              :run="run"
              :step="s"
              :title="title(s)"
              :says="says(s)"
              :agent="agent(doer(s))"
              :selected="ui.selected === s.id"
              :tabbable="tabbed === s.id"
              :shots="taken(s)"
              :names="names"
              @shot="ui.shot = $event"
            />
          </div>
        </div>
      </section>
      <button v-for="s in steps.after.get(p.id)" :key="s.id" type="button" class="sp sp--two" :class="{ on: ui.selected === s.id }" :data-main="lineOf(s.state)" :data-step="s.id" :tabindex="tabbed === s.id ? 0 : -1" :aria-pressed="ui.selected === s.id" @click="pick(s.id)">
        <UiRipenessDot :status="stepDot(s.state)" />
        <span class="sp__m"><span class="sp__t m-cut">{{ title(s) }}</span><span class="m-row__s"><template v-for="(x, i) in says(s)" :key="i"><template v-if="i"> · </template><span :class="x.tone">{{ x.text }}</span></template></span></span>
      </button>
      <OrchestratorNote v-for="n in notes.get(p.id)" :key="n.id" :note="n" :open="unfolded.has(n.id)" @toggle="toggle(n.id)" />
    </template>

    <button v-if="steps.end && run.phases.length" type="button" class="sp sp--two sp--end" :class="{ on: ui.selected === steps.end.id }" :data-main="lineOf(steps.end.state)" :data-step="steps.end.id" :tabindex="tabbed === steps.end.id ? 0 : -1" :aria-pressed="ui.selected === steps.end.id" @click="pick(steps.end.id)">
      <UiRipenessDot :status="stepDot(steps.end.state)" />
      <span class="sp__m"><span class="sp__t m-name">{{ title(steps.end) }}</span><span class="g__why">{{ graphTitle(endSays()) }}</span></span>
    </button>

    <template v-if="over">
      <ChatMarkdown class="g__sum selectable" :text="redactCredentials(run.summary!)" :base="run.projectPath" />
      <div v-if="lastShots.length" class="g__pics"><OrchestratorThumb v-for="s in lastShots" :key="s.id" :run="run" :shot="s" @open="ui.shot = s.id" /></div>
      <div class="g__all"><UiButton variant="ghost" size="sm" @click="ui.look = 'made'">{{ data.shots.length ? t('teamUI.allMade', { n: data.shots.length }, data.shots.length) : t('teamUI.allReports') }}</UiButton></div>
      <div class="g__foot">
        <span class="m-grow m-small m-quiet tabular">{{ [stats && stats.activeMs >= 1000 ? formatDuration(stats.activeMs) : '', stats && formatCost(stats.costUsd)].filter(Boolean).join(' · ') }}</span>
        <UiIconButton :label="copied ? t('common.actions.copied') : t('teamUI.copySummary')" @click="copy"><Copy /></UiIconButton>
        <UiIconButton v-if="pull" :label="t('teamUI.openPull', { n: pull.number })" @click="openIssue(pull.url)"><GitPullRequest /></UiIconButton>
        <UiMenu :items="menu" :width="264" placement="bottom-end" :label="t('teamUI.more')">
          <template #default="{ toggle: show, open: shown }"><UiIconButton :label="t('teamUI.more')" :active="shown" aria-haspopup="menu" :aria-expanded="shown" @click="show"><Ellipsis /></UiIconButton></template>
        </UiMenu>
      </div>
    </template>
  </div>
</template>

<style scoped>
.g { position: relative; padding: 24px 0 16px; }
.g__w { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
.w { fill: none; stroke: var(--line-strong); stroke-width: 1.5; }
.w--plan { stroke-dasharray: 1.5 4; stroke-linecap: round; }
.w--run { stroke: var(--ripe-running); stroke-dasharray: 5 4; animation: g-flow 0.7s linear infinite; }
.w.on { stroke: var(--fg-muted); }
@keyframes g-flow { to { stroke-dashoffset: -9; } }
@media (prefers-reduced-motion: reduce) { .w--run { animation: none; } }

.g__goal { margin-bottom: 20px; }
.g__goaltext { margin: 0; white-space: pre-wrap; }
.g__goaltext.is-short { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 6; overflow: hidden; }
.g__more { color: var(--fg-muted); }
.g__more:hover { color: var(--fg); }
.g__files { margin-top: 8px; }

.ph__t { display: flex; gap: 8px; min-width: 0; color: var(--fg); }
/* Its name goes last when there is no room for both. */
.ph__t > * { flex: 0 1000 auto; }
.ph__t > .m-name { flex-shrink: 1; }
.ph.s-plan .m-name, .ph.s-skip .m-name { color: var(--fg-muted); }
.ph.is-open, .ph.is-open:hover { margin-bottom: 0; background: var(--bg-raised); box-shadow: inset 0 0 0 1px var(--line); }
.ph.is-open { position: sticky; top: 0; z-index: 2; }
.is-measured .ph.is-open { position: relative; }
.ph.on:not(.is-open) { background: var(--bg-active); }
.ph.is-open.on { box-shadow: inset 0 0 0 1px var(--fg-subtle); }
.ph .ph__c { width: 14px; height: 14px; }
.ph__d { min-width: 48px; text-align: right; }
.ph__b { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; margin: 20px 0; }

.lay { position: relative; display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 12px; }
.lay.is-list { grid-template-columns: minmax(0, 1fr); gap: 0; padding: 3px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--bg-canvas); }
.lay.is-list.is-half { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); column-gap: 8px; }

.g__why { display: block; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); overflow-wrap: anywhere; }
.sp--end { margin-bottom: 0; }
.g :deep(.g__sum) { margin-top: 4px; padding: 0 24px; font-size: var(--text-lg); line-height: var(--lh-lg); }
.g__pics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-top: 12px; padding: 0 24px; }
.g__all { margin-bottom: 8px; padding: 6px 16px 0; }
.g__foot { display: flex; align-items: center; gap: 2px; margin-top: 4px; padding: 0 18px 0 24px; }
@container run (max-width: 520px) { .g__pics { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
<style>
/* On the main line: a phase, a message, the end. Mark at 24, text at 48, as everywhere in the column. */
.g .sp { position: relative; display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: 8px; align-items: center; width: 100%; min-height: var(--h-ctl); margin-bottom: 16px; padding: 0 24px; border-radius: var(--radius-sm); color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); text-align: left; }
.g .sp--two { align-items: start; min-height: var(--h-two); padding-block: 6px; }
.g .sp--two > :first-child { margin-top: 2px; }
.g button.sp:hover { background: var(--bg-hover); }
.g button.sp.on:not(.is-open) { background: var(--bg-active); }
.g .sp__m { min-width: 0; }
.g .sp__t { display: block; color: var(--fg); overflow-wrap: anywhere; }
.g .sp__i { display: grid; color: var(--fg-subtle); }
.g .sp__i svg { width: 16px; height: 16px; stroke-width: 1.75; }
</style>
