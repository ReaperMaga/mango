<script setup lang="ts">
import type { RunData } from '~/composables/runWorkspace'
import { useRunPeople } from '~/composables/runPeople'
import { useStepWords } from '~/composables/runStepWords'
import { useWorkspace } from '~/stores/workspace'
import { useOrchestrator } from '~/stores/orchestrator'
import { officeAgents, type OfficeLabels } from '~/utils/officeLayout'
import { officeHandoff } from '~/utils/officeActivity'
import { runBrief } from '~/utils/runBrief'
import { runHeader } from '~/utils/orchestratorView'
import { graphTitle } from '~/utils/runGraph'

/** The office of a run of the earlier kind: one desk for each member of its team. */
const props = defineProps<{ data: RunData; active: boolean }>()
const ws = useWorkspace()
const orch = useOrchestrator()
const ui = runView(props.data.run)
const run = computed(() => props.data.run)
const { t, who, doer, stateText, phaseName } = useStepWords(() => props.data)
const title = computed(() => graphTitle(runHeader(run.value).title))
const stats = computed(() => orch.statsOf(run.value.id))
const brief = computed(() => stats.value && runBrief(run.value, stats.value, !!orch.pausing[run.value.id]))
const progress = computed(() => {
  const phase = stats.value?.phase
  const label = phase == null ? '' : phaseName(run.value.phases[phase])
  return [brief.value && stateText(brief.value.state), label].filter(Boolean).join(' · ')
})
const people = useRunPeople(() => props.data, () => stats.value)
const seated = computed(() => people.value.map(p => ({ id: p.id, name: who(p.id), activity: p.activity, dot: p.dot })))
const paused = computed(() => !props.active || run.value.status !== 'running' || !!run.value.archived ||
  ['remote-stale', 'unknown'].includes(props.data.projection.live.freshness))
const labels = computed<OfficeLabels>(() => ({
  workers: t('teamUI.office.workers'), reviewers: t('teamUI.office.reviewers'),
  plan: t('teamUI.office.plan'), build: t('teamUI.office.build'), review: t('teamUI.office.review'),
}))
// Remote snapshots replace the record. Only rebuild the scene if the seating changes.
const crew = computed<ReturnType<typeof officeAgents>>(previous => {
  const team = run.value.personas
  if (previous && previous.length === team.length && team.every((p, i) => previous[i]?.id === p.id && previous[i]?.role === p.role)) return previous
  return officeAgents(team)
})
const room = ref<{ handoff(from: string, to: string): void }>()

function select(desk: string | null) {
  ui.desk = desk
  ui.selected = null
  if (desk) ws.openTool('run')
}
watch(() => new Set([...props.data.steps.all.values()].filter(s => s.state === 'run').map(s => s.id)), (active, previous) => {
  if (!props.active || paused.value || !active.size) return
  const transfer = officeHandoff(props.data.steps, previous, doer)
  if (transfer) room.value?.handoff(transfer.from, transfer.to)
}, { flush: 'post' })
</script>

<template>
  <OrchestratorOfficeRoom
    ref="room" :active="active" :paused="paused" :crew="crew" :labels="labels" :people="seated" :chosen="ui.desk" :title="title" :line="progress"
    :percent="brief?.percent" :show="t('teamUI.office.showTeam')" :hide="t('teamUI.office.hideTeam')" @choose="select" @gone="ui.desk = null"
  >
    <template #instead><UiButton @click="ui.look = 'graph'">{{ t('teamUI.look.graph') }}</UiButton></template>
  </OrchestratorOfficeRoom>
</template>
