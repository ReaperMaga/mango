<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import { desksOf, handoffOf, PLANNER, seatsOf, type Desk } from '~/slices/office'
import type { Need } from '~/slices/view'
import { plain } from '~/slices/words'
import { useSlices } from '~/stores/slices'
import { useWorkspace } from '~/stores/workspace'
import { officeAgents, type OfficeLabels } from '~/utils/officeLayout'

/** A run while it is built, as an office: a desk for each builder that can work at once, its reviewer's beside, and the planner's. */
const props = defineProps<{ run: SliceRun; active: boolean; needs: Need[]; asking: string[]; numbers: string; now: number }>()
const slices = useSlices()
const ws = useWorkspace()
const { t, row } = useSliceWords(() => props.run.projectPath)
const { open } = useSliceActs(() => props.run)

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
const chosen = computed(() => slices.selected[props.run.id]?.slice ?? null)
watch([chosen, desks], () => {
  const at = desks.value.find(d => d.id === desk.value)
  if (chosen.value) {
    if (at?.row?.id !== chosen.value) desk.value = desks.value.find(d => d.row?.id === chosen.value)?.id ?? null
  } else if (at?.row || (desk.value && !at)) desk.value = null
}, { immediate: true })
function choose(id: string | null) {
  const d = desks.value.find(x => x.id === id)
  desk.value = id
  if (d?.row) return open({ slice: d.row.id })
  slices.select(props.run.id, null)
  if (d) ws.openTool('run')
}

const room = ref<{ handoff(from: string, to: string): void }>()
watch(desks, (after, before) => {
  const moved = handoffOf(before, after)
  if (moved) room.value?.handoff(moved.from, moved.to)
}, { flush: 'post' })

/* ---------- what needs the person ---------- */
const { need } = useSliceWords(() => props.run.projectPath)
const wants = computed(() => props.needs.filter(n => !n.quiet))
const first = computed(() => { const n = wants.value[0]; return n ? n.title ?? plain(need(n, props.now).said) : '' })
</script>

<template>
  <OrchestratorOfficeRoom
    ref="room" :active="active" :paused="!active || run.status !== 'running'" :crew="crew" :labels="labels" :people="people" :chosen="desk"
    :title="run.title || t('slices.untitled')" :line="numbers" :show="t('slices.office.show')" :hide="t('slices.office.hide')" @choose="choose" @gone="desk = null"
  >
    <template #options><SlicesLook /><span class="so__rule" aria-hidden="true" /></template>
    <template #below>
      <button v-if="wants.length" type="button" class="so__need" :title="t('slices.side.toPage')" @click="slicesView.look = 'list'">
        <UiRipenessDot status="waiting" aria-hidden="true" /><span class="m-cut"><b>{{ t('slices.needsYou') }}</b> {{ first }}</span><span v-if="wants.length > 1" class="m-quiet so__more">{{ t('slices.office.others', { n: wants.length - 1 }, wants.length - 1) }}</span>
      </button>
    </template>
    <template #instead>
      <UiButton @click="slicesView.look = 'list'">{{ t('slices.office.list') }}</UiButton>
    </template>
  </OrchestratorOfficeRoom>
</template>

<style scoped>
/* One line, or what needs the person is pushed over the room. */
.office :deep(.office__heading .m-h1) { white-space: nowrap; }
.office :deep(.office__fallback) > .so__need { margin: 0 8px 8px; max-width: calc(100% - 16px); }
.so__rule { width: 1px; height: 16px; margin: 0 6px; background: var(--line); }
.so__need { display: flex; align-items: center; gap: 8px; max-width: 100%; height: var(--h-ctl); margin-top: 8px; padding: 0 11px 0 9px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--bg-canvas); box-shadow: var(--shadow-soft); }
.so__need:hover { border-color: var(--line-strong); }
.so__need b { font-weight: var(--strong); color: var(--ripe-waiting-fg); }
.so__more { flex: none; }
/* Beside a narrow title there is no room for a name: the line goes under the buttons, over the whole width. */
@container office (max-width: 660px) {
  .so__need { width: max-content; max-width: calc(100cqw - 16px); margin-top: 16px; }
}
</style>
