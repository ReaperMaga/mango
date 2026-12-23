<script setup lang="ts">
import type { Orchestration } from '~/types/orchestration'
import type { MenuItem } from '~/types/ui'
import { openExternal } from '~/composables/useBackend'
import { isEnvPath } from '~/utils/envPath'
import { graphNote } from '~/utils/runGraph'
import { followUpNeeded, recoveryAdvice, recoveryFailure } from '~/utils/orchestratorView'
import { useOrchestrator } from '~/stores/orchestrator'
import { useWorkspace } from '~/stores/workspace'

/** A run in its tab: the graph, the timeline or the results in the reading column, and the box that writes to the team under it. */
const props = defineProps<{ run: Orchestration; paneId: string; active: boolean }>()
const emit = defineEmits<{ history: []; back: [] }>()
const orch = useOrchestrator()
const ws = useWorkspace()
const { t } = useI18n()
const { data } = useRunData(props.run)
const stats = computed(() => orch.statsOf(props.run.id))
const ui = runView(props.run)
const host = useDialogHost(props.run)
const archived = computed(() => !!props.run.archived)
const elsewhere = computed(() => orch.drivenElsewhere(props.run.id))
const pending = computed(() => props.run.decisions?.filter(d => d.status === 'pending') ?? [])
const graph = ref<{ foldAll(value: boolean): void }>()
const scroll = ref<HTMLElement>()
watch(() => ui.look, () => { if (scroll.value) scroll.value.scrollTop = 0 })

/* The Run tool window belongs to a run that is open: shown with it once, then where the person leaves it. */
watch(() => props.active, on => {
  if (!on || ui.shown || ws.toolPanel === 'run') return
  ui.shown = true
  ws.openTool('run')
}, { immediate: true })
watchEffect(() => {
  const target = decisionTarget.value
  if (!target || !props.active || target.run !== props.run.id) return
  decisionTarget.value = null
  void nextTick(() => {
    if (target.phase) selectPhase(props.run, target.phase)
    else if (target.view === 'plan' && props.run.phases[0]) selectPhase(props.run, props.run.phases[0].id)
    else ui.look = 'graph'
  })
})

/**
 * Why it paused or failed, in the person's language (the engine's note). The incomplete completion gate's own note is
 * the engine's English hold text: the end of the graph lists its reasons translated, so it never shows here. Once a
 * follow-up is saved for it, the note says it waits for Resume instead.
 */
const diagnostic = computed(() => {
  const o = props.run
  const advice = recoveryAdvice(o, stats.value?.job)
  const failure = recoveryFailure(o)
  if (failure !== null && (o.outcome?.kind === 'incomplete' || advice === 'queued')) {
    return [t(`runUI.${failure.message}`), failure.detail].filter(Boolean).join(' ')
  }
  if (advice === 'queuedHeld') return t('runUI.queuedHeld')
  if (advice === 'queued') return t('runUI.followUpQueued')
  if (advice === 'reviewCap' || advice === 'mandatoryCap' || advice === 'reviewLimit') return t(`runUI.${advice === 'reviewLimit' ? 'reviewLimitHint' : advice}`)
  if (o.outcome?.kind === 'incomplete' && !o.noteCode) return null
  // A stop, a closed Mango or a lost coordinator on top of the incomplete gate: their notes advise Resume, which would only
  // hold again.
  if (followUpNeeded(o) && ['stopped', 'closed', 'coordinatorGone'].includes(o.noteCode?.code ?? '')) return null
  return orch.noteOf(o.id)
})
/** A remote project's run that stopped while it ran: Resume here drives it from this computer. */
const takeOver = computed(() => isEnvPath(props.run.projectPath) && props.run.settings.where !== 'environment'
  && props.run.status === 'paused' && props.run.noteCode?.code === 'closed')
/* Engine notes and tracker problems can quote agent or tool output: they pass the graph's privacy boundary. */
const note = computed(() => archived.value ? null : [
  props.run.waiting && pending.value.length ? '' : graphNote(diagnostic.value),
  graphNote(props.run.tracker?.problem),
  takeOver.value ? t('orchestrator.overview.takeOver') : '',
  props.run.format ? '' : t('runUI.legacy'),
].filter(Boolean).join('\n') || null)

/* ---------- the menu ---------- */
const stopping = ref(false)
let calm: ReturnType<typeof setTimeout> | undefined
/** Stop asks once more, in place, for a few seconds. */
function stop() {
  clearTimeout(calm)
  if (stopping.value) { stopping.value = false; void orch.stop(props.run.id); return }
  stopping.value = true
  calm = setTimeout(() => (stopping.value = false), 4000)
}
onBeforeUnmount(() => clearTimeout(calm))
function newRun() {
  if (props.run.status === 'running') return
  if (!archived.value) orch.archive(props.run.id)
  viewedRuns.delete(props.run.projectPath)
  orch.newRun(props.run.projectPath)
}
const menu = computed<MenuItem[]>(() => {
  const o = props.run
  const mine = !archived.value && !elsewhere.value
  const resting = o.status === 'paused' || o.status === 'failed'
  const issue = o.tracker?.issue
  return [
    { label: t('teamUI.menu.goal'), onSelect: () => { ui.dialog = 'goal' } },
    { label: t('teamUI.menu.settings'), hint: resting ? undefined : t('teamUI.menu.settingsHint'), disabled: !mine || !resting, onSelect: () => { ui.dialog = 'settings' } },
    { label: t('teamUI.menu.name'), disabled: !mine, onSelect: () => { ui.dialog = 'name' } },
    ...(o.format === 2 ? [{ label: t('teamUI.menu.review'), aside: ui.drafts.length ? String(ui.drafts.length) : undefined, onSelect: () => { ui.editing = null; ui.dialog = 'review' } }] : []),
    { label: t('teamUI.menu.log'), onSelect: () => { ui.dialog = 'log' } },
    ...(o.plan?.history.length ? [{ label: t('teamUI.menu.plans'), onSelect: () => { ui.dialog = 'plans' } }] : []),
    ...(issue ? [{ label: t('orchestrator.overview.issue', { n: issue.number }), aside: o.tracker?.repo, onSelect: () => { if (/^https:\/\//i.test(issue.url)) openExternal(issue.url).catch(() => {}) } }] : []),
    { label: t('teamUI.menu.unfold'), divider: true, disabled: !o.phases.length || ui.look !== 'graph', onSelect: () => graph.value?.foldAll(true) },
    { label: t('teamUI.menu.fold'), disabled: !o.phases.length || ui.look !== 'graph', onSelect: () => graph.value?.foldAll(false) },
    { label: t('orchestrator.overview.newRun'), divider: true, hint: archived.value ? undefined : t('orchestrator.overview.newRunHint'), disabled: o.status === 'running' && !archived.value, onSelect: newRun },
    { label: t('teamUI.menu.earlier'), aside: String(orch.archivedFor(o.projectPath).length || ''), disabled: !orch.archivedFor(o.projectPath).length, onSelect: () => emit('history') },
    ...(o.status === 'running' && !archived.value && (!elsewhere.value || orch.drivenByEnvironment(o.id))
      ? [{ label: t(stopping.value ? 'orchestrator.overview.stopConfirm' : 'teamUI.menu.stop'), hint: t('orchestrator.overview.stopHint'), divider: true, danger: true, keepOpen: !stopping.value, onSelect: stop }]
      : mine ? [{ label: t('orchestrator.overview.archive'), divider: true, onSelect: () => orch.archive(o.id) }] : []),
  ]
})
</script>

<template>
  <div class="orun">
    <OrchestratorFind v-if="run.phases.length" :data="data" :pane-id="paneId" :active="active" />
    <div ref="scroll" class="orun__b" tabindex="-1">
      <div class="m-col">
        <OrchestratorBrief v-if="stats" :run="run" :stats="stats" />
        <OrchestratorTimeline v-if="ui.look === 'time'" :data="data" />
        <OrchestratorMade v-else-if="ui.look === 'made'" :data="data" />
        <OrchestratorRunGraph v-else ref="graph" :data="data" :menu="menu" />
      </div>
    </div>
    <div class="orun__f">
      <div class="m-col"><OrchestratorDock :data="data" :archived="archived" :note="note" :menu="menu" @back="emit('back')" @new-run="newRun" /></div>
    </div>
    <OrchestratorDialogs v-if="host" :data="data" />
  </div>
</template>

<style scoped>
.orun { position: relative; flex: 1; display: flex; flex-direction: column; min-height: 0; }
.orun__b { flex: 1; min-height: 0; overflow: auto; scrollbar-gutter: stable both-edges; container: run / inline-size; outline: 0; }
/* The scrollbar's 8px on both sides come off the 16 the column keeps: its boxes line up with the composer's. */
.orun__b > .m-col { width: min(var(--col), calc(100% - 16px)); }
.orun__f { flex: none; padding-bottom: 16px; }
</style>
