<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import { partsOf, type SliceCheck, type SliceDetail } from '~/slices/detail'
import { underOf } from '~/slices/view'
import { useThreads } from '~/stores/threads'

/** One slice: what is wrong with it now, what it has to make true, and behind one row each everything else about it. */
const props = defineProps<{ run: SliceRun; slice: SliceDetail; now: number }>()
const threads = useThreads()
const { t, row, checked } = useSliceWords(() => props.run.projectPath)
/** How it stands, unless its row in the list says that already. */
const silent = computed(() => !underOf(props.run, props.slice.row))
const { open, items } = useSliceActs(() => props.run)
const more = computed(() => items(props.slice.buttons))

/** How a check stands, only where that is more than "not yet": its page says the rest. */
const TONES: Partial<Record<SliceCheck['state'], 'is-fail' | 'is-wait'>> = { failed: 'is-fail', wrong: 'is-fail', accepted: 'is-wait' }
const checks = computed(() => props.slice.checks.map(c => ({
  ...c, done: (c.state === 'passed' || c.state === 'looked') && !c.old, tone: c.old ? undefined : TONES[c.state],
  note: TONES[c.state] || c.state === 'left' ? checked(c, props.now) : undefined,
})))

const parts = computed(() => partsOf(props.slice, props.slice.chats.filter(c => threads.byId(c.id)).length))
</script>

<template>
  <div>
    <SlicesPanelHead :title="slice.title" :dot="slice.row.dot">
      <template v-if="more.length" #end><OrchestratorMore :items="more" :label="t('slices.moreFor', { title: slice.title })" /></template>
      <p v-if="silent" class="tabular"><SlicesText :said="row(slice.row, now)" /></p>
    </SlicesPanelHead>

    <SlicesPanelPart v-if="slice.problems.length" :title="t('slices.side.problems')">
      <SlicesPanelFinding v-for="f in slice.problems" :key="f.finding.id" :run="run" :slice="slice.id" :row="f" />
    </SlicesPanelPart>

    <SlicesPanelPart v-if="checks.length" :title="t('slices.mustBeTrue')">
      <SlicesPanelRow v-for="c in checks" :key="c.id" :title="c.text" :note="c.note" :tone="c.tone" :done="c.done" @press="open(`check:${c.id}`)" />
    </SlicesPanelPart>

    <SlicesPanelPart v-if="parts.front.length || parts.rest.length" :title="t('slices.side.more')">
      <SlicesPanelMore v-for="p in parts.front" :key="p" :part="p" :run="run" :slice="slice" :now="now" />
      <SlicesPanelRow v-if="parts.rest.length" :title="t('slices.side.details')"><SlicesPanelMore v-for="p in parts.rest" :key="p" :part="p" :run="run" :slice="slice" :now="now" /></SlicesPanelRow>
    </SlicesPanelPart>
  </div>
</template>
