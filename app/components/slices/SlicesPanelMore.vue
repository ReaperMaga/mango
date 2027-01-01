<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import { brokenOn, ranOn, type SliceDetail } from '~/slices/detail'

/** What else was checked, fixed or shown for this slice. */
const props = defineProps<{ run: SliceRun; slice: SliceDetail; now: number }>()
const { t } = useI18n()
const commands = computed(() => ranOn(props.slice))
const failed = computed(() => brokenOn(props.slice).length)
</script>

<template>
  <SlicesPanelRow v-if="commands.length" :title="t('slices.side.commands')" :count="commands.length" :aside="failed ? t('slices.side.someFailed', { n: failed }, failed) : undefined" aside-tone="is-fail">
    <SlicesPanelCommand v-for="c in commands" :key="`${c.kind} ${c.command}`" :run="run" :row="c" :now="now" />
  </SlicesPanelRow>
  <SlicesPanelRow v-if="slice.over.length" :title="t('slices.side.fixedBefore')" :count="slice.over.length">
    <SlicesPanelFinding v-for="f in slice.over" :key="f.finding.id" :run="run" :slice="slice.id" :row="f" />
  </SlicesPanelRow>
  <SlicesPanelRow v-if="slice.pictures.length" :title="t('slices.side.pictures')" :count="slice.pictures.length"><ChatAttachmentList class="pm__p" :attachments="slice.pictures" /></SlicesPanelRow>
</template>

<style scoped>
.pm__p { padding: 4px 8px; }
</style>
