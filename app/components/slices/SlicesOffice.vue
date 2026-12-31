<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import { desksOf, handoffOf, PLANNER, seatsOf, type Desk } from '~/slices/office'
import { plain } from '~/slices/words'
import { officeAgents, type OfficeLabels } from '~/utils/officeLayout'

/**
 * A run while it is built, as an office in the list's place: a desk for each builder that can work at once, its reviewer's
 * beside, and the planner's. A click on a desk opens the slice it is at.
 */
const props = defineProps<{ run: SliceRun; active: boolean; asking: string[]; now: number }>()
const { t, row } = useSliceWords(() => props.run.projectPath)
const { open, close, openSlice } = useSliceActs(() => props.run)

const seats = computed<(string | null)[]>(before => seatsOf(props.run, before))
const desks = computed(() => desksOf(props.run, seats.value, props.asking))
function nameOf(d: Desk): string {
  if (d.role === 'lead') return t('slices.planner')
  if (d.role === 'reviewer') return t('slices.side.reviewer')
  return d.row?.title ?? t('slices.side.builder')
}
function activityOf(d: Desk): string {
  if (d.does) return t(d.does === 'plan' ? 'slices.head.planning' : 'slices.head.last')
  if (!d.row) return t('slices.office.free')
  return [d.role === 'reviewer' ? d.row.title : '', plain(row(d.row, props.now))].filter(Boolean).join(' · ')
}
const people = computed(() => desks.value.map(d => ({ id: d.id, name: nameOf(d), activity: activityOf(d), dot: d.dot })))
/* The room is only built again when there are more or fewer desks. */
const crew = computed<ReturnType<typeof officeAgents>>(before => (before?.length === desks.value.length ? before : officeAgents(desks.value)))
const labels = computed<OfficeLabels>(() => ({
  workers: t('slices.office.builders'), reviewers: t('teamUI.office.reviewers'), plan: t('teamUI.office.plan'), build: t('teamUI.office.build'), review: t('teamUI.office.review'),
}))

/* ---------- the desk in focus: that of the slice whose details are shown ---------- */
const desk = ref<string | null>(null)
watch([openSlice, desks], () => {
  const at = desks.value.find(d => d.id === desk.value)
  if (openSlice.value) {
    if (at?.row?.id !== openSlice.value) desk.value = desks.value.find(d => d.row?.id === openSlice.value)?.id ?? null
  } else if (at?.row || (desk.value && !at)) desk.value = null
}, { immediate: true })
function choose(id: string | null) {
  const d = desks.value.find(x => x.id === id)
  desk.value = id
  if (d?.row) open(d.row.id)
  else if (openSlice.value) close()
}

const room = ref<{ handoff(from: string, to: string): void }>()
watch(desks, (after, before) => {
  const moved = handoffOf(before, after)
  if (moved) room.value?.handoff(moved.from, moved.to)
}, { flush: 'post' })
</script>

<template>
  <OrchestratorOfficeRoom
    ref="room" :active="active" :paused="!active || run.status !== 'running'" :crew="crew" :labels="labels" :people="people" :chosen="desk"
    :show="t('slices.office.show')" :hide="t('slices.office.hide')" @choose="choose" @gone="desk = null"
  >
    <template #instead>
      <UiButton @click="slicesView.look = 'list'">{{ t('slices.office.list') }}</UiButton>
    </template>
  </OrchestratorOfficeRoom>
</template>
