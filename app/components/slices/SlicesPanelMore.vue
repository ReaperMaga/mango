<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import { brokenOn, ranOn, type SliceDetail, type SlicePart } from '~/slices/detail'
import { useThreads } from '~/stores/threads'
import { commitDiffTabId } from '~/utils/commitDiffTabs'

/** One row of what else there is about a slice (`partsOf`), with what is behind it. */
const props = defineProps<{ part: SlicePart; run: SliceRun; slice: SliceDetail; now: number }>()
const threads = useThreads()
const { t } = useI18n()
const commands = computed(() => ranOn(props.slice))
const failed = computed(() => brokenOn(props.slice).length)
const chats = computed(() => props.slice.chats.filter(c => threads.byId(c.id)))
const talks = computed(() => props.slice.words.map(n => ({ at: n.at, said: [n] })))
function showFile(path: string) {
  if (props.slice.change) threads.show(commitDiffTabId(props.run.projectPath, props.slice.change.commit, path))
}
</script>

<template>
  <SlicesPanelRow v-if="part === 'commands'" :title="t('slices.side.commands')" :count="commands.length" :aside="failed ? t('slices.side.someFailed', { n: failed }, failed) : undefined" aside-tone="is-fail">
    <SlicesPanelCommand v-for="c in commands" :key="`${c.kind} ${c.command}`" :run="run" :row="c" :now="now" />
  </SlicesPanelRow>
  <SlicesPanelRow v-else-if="part === 'fixed'" :title="t('slices.side.fixedBefore')" :count="slice.over.length">
    <SlicesPanelFinding v-for="f in slice.over" :key="f.finding.id" :run="run" :slice="slice.id" :row="f" />
  </SlicesPanelRow>
  <SlicesPanelRow v-else-if="part === 'files' && slice.change" :title="t('slices.side.files')" :count="slice.counts.files"><SlicesPanelFiles :change="slice.change" @open="showFile" /></SlicesPanelRow>
  <SlicesPanelRow v-else-if="part === 'pictures'" :title="t('slices.side.pictures')" :count="slice.pictures.length"><ChatAttachmentList class="pm__p" :attachments="slice.pictures" /></SlicesPanelRow>
  <SlicesPanelRow v-else-if="part === 'chats'" :title="t('slices.side.chats')" :count="chats.length">
    <SlicesPanelRow v-for="c in chats" :key="c.who" :title="t(`slices.side.${c.role}`)" @press="threads.show(c.id)" />
  </SlicesPanelRow>
  <SlicesPanelRow v-else-if="part === 'said'" :title="t('slices.side.yours')" :count="talks.length"><SlicesPanelTalk :run="run" :talks="talks" :now="now" here /></SlicesPanelRow>
  <SlicesPanelRow v-else :title="t(part === 'did' ? 'slices.side.did' : 'slices.side.told')"><div class="m-note pm__md selectable"><ChatMarkdown :text="part === 'did' ? slice.did : slice.brief" /></div></SlicesPanelRow>
</template>

<style scoped>
.pm__md :deep(.md) { font-size: var(--text-sm); line-height: var(--lh-sm); }
.pm__p { padding: 4px 8px; }
</style>
