<script setup lang="ts">
import {
  Activity, ChevronDown, ChevronUp, CircleCheck, Eye, FlaskConical, GitCommitHorizontal, GitMerge, ListFilter,
  MessageCircleQuestion, MessageSquare, Pause, Play, Square, Terminal, Undo2,
} from 'lucide-vue-next'
import type { SliceEventKind, SliceRun } from '~/types/slices'
import { formatLocale } from '~/i18n'
import { plannerOf, sliceOf } from '~/slices/record'
import { eventRows, type EventRow } from '~/slices/view'

/** The newest events below the map. Only a slice still in the plan can be opened there. */
const props = defineProps<{ run: SliceRun; selected: string | null; now: number }>()
const emit = defineEmits<{ select: [id: string]; events: [] }>()
const { t, event } = useSliceWords(() => props.run.projectPath)
// In a split pane or above a terminal, give the map room first. An explicit choice wins on resize.
const feed = ref<HTMLElement>()
const short = ref(false)
const folded = ref<boolean>()
const collapsed = computed(() => folded.value ?? short.value)
let observer: ResizeObserver
onMounted(() => {
  observer = new ResizeObserver(([box]) => { if (box) short.value = box.contentRect.height < 360 })
  observer.observe(feed.value!.parentElement!)
})
onBeforeUnmount(() => observer.disconnect())
const filtered = ref(false)
const selectedSlice = computed(() => sliceOf(props.run, props.selected ?? undefined))
const scope = computed(() => filtered.value ? selectedSlice.value?.id : undefined)
const filterLabel = computed(() => scope.value ? t('slices.map.selectedSlice') : t('slices.map.allSlices'))
const events = computed(() => {
  const rows = eventRows(props.run)
  return scope.value ? rows.filter(r => r.event.slice === scope.value) : rows
})
const FEW = 60
const icons: Partial<Record<SliceEventKind, typeof Activity>> = {
  landed: GitCommitHorizontal, undone: Undo2, conflict: GitMerge, aside: MessageCircleQuestion, said: MessageSquare,
  passed: FlaskConical, failed: FlaskConical, tried: FlaskConical, command: Terminal, looked: Eye,
  paused: Pause, held: Pause, stopped: Square, resumed: Play, again: Play, approved: CircleCheck, done: CircleCheck,
}

function agentFor(kind: SliceEventKind) {
  switch (kind) {
    case 'started': case 'planned': case 'corrected': return plannerOf(props.run).agent
    case 'opened': case 'built': return props.run.settings.builder.agent
    case 'reviewed': case 'last': return props.run.settings.reviewer.agent
  }
}

/** The full log puts the title before the action. Here it already has a column. */
function action(row: EventRow) {
  const title = row.title ?? row.event.slice
  const label = event({ ...row, title })
  const prefix = `${title}: `
  if (!title || !label.startsWith(prefix)) return label
  const text = label.slice(prefix.length)
  return text.charAt(0).toLocaleUpperCase(formatLocale()) + text.slice(1)
}

const clock = computed(() => new Intl.DateTimeFormat(formatLocale(), { timeStyle: 'medium', hourCycle: 'h23' }))
const shown = computed(() => events.value.slice(0, FEW).map((row, i) => {
  const { event: e, at } = row
  const slice = sliceOf(props.run, e.slice)
  const name = slice?.title ?? e.slice ?? t('slices.side.run')
  const commit = e.kind === 'landed' && slice?.landed?.at === at && slice.landed.commit
  const label = commit ? t('slices.map.landedCommit', { commit: commit.slice(0, 7) }) : action(row)
  const time = clock.value.format(at)
  return {
    key: `${at} ${e.kind} ${events.value.length - i}`, id: slice?.id, name, label, time,
    title: [time, name, label, e.detail].filter(Boolean).join(' · '),
    agent: agentFor(e.kind), icon: icons[e.kind] ?? Activity,
    wait: e.kind === 'aside' && slice?.state === 'aside', done: e.kind === 'landed', failed: e.kind === 'failed',
  }
}))
</script>

<template>
  <section ref="feed" class="feed" :class="{ folded: collapsed }" :aria-label="t('slices.map.activity')">
    <div class="m-bar feed__head">
      <UiButton class="feed__title" variant="ghost" size="sm" :aria-expanded="!collapsed" @click="folded = !collapsed">
        <Activity aria-hidden="true" /><strong class="m-name">{{ t('slices.map.activity') }}</strong>
        <span v-if="scope" class="m-cut">{{ selectedSlice?.title }}</span>
      </UiButton>
      <div class="m-grow" />
      <UiButton v-if="!collapsed" variant="ghost" size="sm" :disabled="!selectedSlice" :aria-pressed="!!scope"
        :aria-label="filterLabel"
        :title="scope ? t('slices.map.allSlices') : t('slices.map.selectedSlice')" @click="filtered = !filtered">
        <ListFilter aria-hidden="true" /><span class="feed__filter">{{ filterLabel }}</span>
      </UiButton>
      <UiIconButton :label="collapsed ? t('slices.map.showActivity') : t('slices.map.collapseActivity')" :aria-expanded="!collapsed" @click="folded = !collapsed">
        <ChevronUp v-if="collapsed" /><ChevronDown v-else />
      </UiIconButton>
    </div>
    <div v-if="!collapsed" :key="scope ?? run.id" class="m-scroll feed__events">
      <button v-for="r in shown" :key="r.key" type="button" class="m-row feed__event" :title="r.title" @click="r.id ? emit('select', r.id) : emit('events')">
        <time class="m-small m-quiet">{{ r.time }}</time>
        <span class="feed__icon" aria-hidden="true">
          <UiAgentIcon v-if="r.agent" :agent="r.agent" />
          <component :is="r.icon" v-else :class="{ 'is-wait': r.wait, 'is-done': r.done, 'is-fail': r.failed }" />
        </span>
        <span class="m-cut">{{ r.name }}</span>
        <span class="m-cut m-second">{{ r.label }}</span>
      </button>
      <p v-if="!shown.length" class="m-second">{{ t('slices.map.noActivity') }}</p>
      <UiButton v-if="shown.length < events.length" variant="ghost" size="sm" @click="emit('events')">{{ t('slices.menu.happened') }}</UiButton>
    </div>
  </section>
</template>

<style scoped>
.feed {
  --edge: var(--space-4);
  --bar: var(--h-two);
  display: flex;
  flex-direction: column;
  flex: none;
  height: clamp(97px, 28cqh, 256px);
  border-top: 1px solid var(--line-soft);
}
.feed.folded { height: var(--bar); }
.feed__head { height: var(--bar); border: 0; gap: var(--space-2); padding-inline: var(--edge); }
.feed__title { min-width: 0; flex: 0 1 auto; }
.feed__title strong { color: var(--fg); }
.feed__events { padding: 0 var(--edge) var(--space-2); }
.feed__events p { margin: var(--space-2); }
.feed__event {
  grid-template-columns: 64px 16px 128px minmax(0, 1fr);
  column-gap: var(--space-3);
  height: var(--h-ctl);
  color: var(--fg);
}
.feed__icon { display: flex; }
.feed__icon > .lucide { width: 16px; height: 16px; stroke-width: 1.75; }
@container (max-width: 720px) or (max-height: 560px) {
  .feed { --edge: var(--space-2); --bar: var(--h-bar); }
  .feed__event { height: var(--h-row); grid-template-columns: 60px 16px 106px minmax(0, 1fr); column-gap: var(--space-2); }
}
@container (max-width: 520px) {
  .feed__event { grid-template-columns: 56px 16px 98px minmax(0, 1fr); font-size: var(--text-xs); }
}
@container (max-width: 400px) {
  .feed__event { grid-template-columns: 16px minmax(0, 1fr) minmax(0, 1.5fr); }
  .feed__event time { display: none; }
}
@container (max-width: 320px) {
  .feed__filter { display: none; }
}
</style>
