<script setup lang="ts">
import { Clock3, GitBranch, MessageSquare, Pause, SlidersHorizontal } from 'lucide-vue-next'
import type { SliceRun } from '~/types/slices'
import { LAST, PLAN } from '~/slices/contract'
import { factsOf, rowsOf, workOf } from '~/slices/view'
import { plain } from '~/slices/words'
import { useThreads } from '~/stores/threads'
import { useSlices } from '~/stores/slices'
import { baseName } from '~/utils/paths'

/** One strip across the graph and its inspector. The progress marks follow plan order. */
const props = defineProps<{ run: SliceRun; asking: string[]; now: number; needs: number }>()
defineEmits<{ pause: []; needs: [] }>()
const threads = useThreads()
const slices = useSlices()
const { t, facts, span, work } = useSliceWords(() => props.run.projectPath)
const { go, open, tryTo } = useSliceActs(() => props.run)
const title = computed(() => props.run.title || t('slices.untitled'))
const branch = computed(() => props.run.target?.branch || props.run.settings.newBranch)
const busy = computed(() => slices.busy[props.run.id])
const rows = computed(() => rowsOf(props.run, props.asking).filter(r => r.does.code !== 'dropped' && r.does.code !== 'undone'))
const progress = computed(() => factsOf(props.run, props.now))
const progressLine = computed(() => facts(progress.value))
const landed = computed(() => t('slices.map.progress', { done: progress.value.landed, n: progress.value.slices }))
const planner = computed(() => threads.byId(props.run.chats[PLAN] ?? ''))
// The last review and work at the planner don't have a node.
const other = computed(() => {
  const doing = workOf(props.run)
  if (!doing) return null
  const chat = threads.byId(props.run.chats[doing.code === 'last' ? LAST : PLAN] ?? '')
  const { title, said } = work(doing, props.now)
  return { chat, label: [title, plain(said)].filter(Boolean).join(' · ') }
})
</script>

<template>
  <header class="mh">
    <div class="mh__title">
      <h1 class="m-h1 m-cut" :title="title">{{ title }}</h1>
      <div class="mh__where m-small m-second">
        <span class="m-cut" :title="run.projectPath">{{ baseName(run.projectPath) }}</span>
        <template v-if="branch"><GitBranch aria-hidden="true" /><code class="m-cut" :title="branch">{{ branch }}</code></template>
      </div>
    </div>
    <div class="mh__facts m-second tabular" :title="progressLine">
      <div v-if="rows.length" class="mh__marks" :class="{ 'is-many': rows.length > 20 }" aria-hidden="true">
        <span v-for="r in rows" :key="r.id" :class="r.dot" :title="r.title" />
      </div>
      <span class="m-cut">{{ landed }}</span>
      <span class="mh__time"><Clock3 aria-hidden="true" />{{ span(progress.ms) }}</span>
    </div>
    <div class="mh__actions">
      <UiButton v-if="needs" class="mh__needs" variant="ghost" size="sm" :aria-label="t('shell.activity.needs', { n: needs }, needs)" @click="$emit('needs')">
        <UiRipenessDot status="waiting" aria-hidden="true" /><span>{{ t('shell.activity.needs', { n: needs }, needs) }}</span>
      </UiButton>
      <UiButton v-if="busy === 'pausing'" size="sm" @click="tryTo(() => slices.resume(run.id))">{{ t('slices.button.goOn') }}</UiButton>
      <UiButton v-else-if="run.status === 'running' && !busy" size="sm" :title="t('slices.pauseHint')" :aria-label="t('slices.pause')" @click="$emit('pause')">
        <Pause aria-hidden="true" /><span>{{ t('slices.pause') }}</span>
      </UiButton>
      <UiIconButton v-if="planner" class="mh__chat" :label="t('slices.plannerChat')" @click="go({ do: 'chat', who: PLAN })"><MessageSquare /></UiIconButton>
      <UiIconButton :label="t('slices.menu.whole')" @click="open(':run')"><SlidersHorizontal /></UiIconButton>
      <slot />
    </div>
    <p v-if="busy && busy !== 'sending'" class="mh__note m-small m-second">{{ t(`slices.head.${busy}`) }}</p>
    <div v-else-if="other" class="mh__note">
      <component :is="other.chat ? 'button' : 'span'" :type="other.chat ? 'button' : undefined" class="mh__other" :title="other.chat && t('slices.planning.open')" @click="other.chat && threads.show(other.chat.id)">
        <UiRipenessDot status="running" /><span class="m-cut">{{ other.label }}</span>
      </component>
    </div>
    <p v-else-if="progress.fixed && (progress.stage === 'done' || progress.slices === progress.landed)" class="mh__note m-small m-second">{{ t('slices.fact.fixed', { n: progress.fixed }, progress.fixed) }}</p>
  </header>
</template>

<style scoped>
.mh { display: grid; grid-template-columns: minmax(0, max-content) max-content minmax(max-content, 1fr); align-items: center; column-gap: var(--space-6); row-gap: var(--space-1); padding: 16px 18px 16px 24px; border-bottom: 1px solid var(--line-soft); }
.mh__title { min-width: 0; }
.mh__title h1 { text-wrap: nowrap; }
.mh__where, .mh__facts, .mh__time, .mh__actions, .mh__other { display: flex; align-items: center; min-width: 0; gap: var(--space-2); }
.mh__where { margin-top: 4px; }
.mh__where code { font-size: inherit; }
.mh__where svg, .mh__time svg { width: 14px; height: 14px; stroke-width: 1.75; }
.mh__where > span { flex-shrink: 2; }
.mh__facts { padding-left: 20px; border-left: 1px solid var(--line); min-height: var(--h-ctl); }
.mh__marks { display: flex; gap: 3px; max-width: 128px; margin-right: 4px; }
.mh__marks.is-many { gap: 1px; }
.mh__marks span { width: 13px; height: 6px; border-radius: var(--radius-xs); background: var(--line-strong); }
.mh__marks .done { background: var(--ripe-done); }
.mh__marks .waiting { background: var(--ripe-waiting); }
.mh__marks .running { background: var(--ripe-running); }
.mh__time { margin-left: 8px; white-space: nowrap; }
.mh__actions { margin-left: auto; gap: 2px; }
.mh__actions .btn { margin-right: 6px; }
.mh__actions .mh__needs { color: var(--ripe-waiting-fg); }
.mh__note { grid-column: 1 / -1; margin: 0; min-width: 0; }
.mh__other { max-width: 100%; color: var(--fg-muted); }
button.mh__other:hover { color: var(--fg); }
@container run-page (max-width: 980px) or (max-height: 640px) {
  .mh { padding: 8px 10px 8px 16px; column-gap: var(--space-3); }
  .mh__where { margin-top: 0; }
  .mh__facts { padding-left: 12px; }
}
@container run-page (max-width: 880px) {
  .mh__marks { display: none; }
}
@container run-page (max-width: 680px) {
  .mh { grid-template-columns: minmax(0, 1fr) max-content; }
  .mh__where, .mh__chat { display: none; }
  .mh__title h1 { font-size: var(--text-lg); }
  .mh__facts { order: 2; grid-column: 1 / -1; min-height: 0; padding: 0; border: 0; font-size: var(--text-xs); }
  .mh__marks { display: flex; }
  .mh__note { order: 3; }
}
@container run-page (max-width: 480px) {
  .mh__actions .btn { gap: 0; padding: 0 6px; margin: 0; }
  .mh__actions .btn span:not(.ripe) { display: none; }
}
</style>
