<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import type { Talk } from '~/slices/detail'

/** What was said, newest first, each answer under what it answers. */
const props = defineProps<{ run: SliceRun; talks: Talk[]; now: number; /** Whom it was for is clear from where it stands. */ here?: boolean }>()
defineEmits<{ open: [slice: string] }>()
const { t, ago } = useSliceWords(() => props.run.projectPath)
const all = ref(false)
const shown = computed(() => (all.value ? props.talks : props.talks.slice(0, 5)))
</script>

<template>
  <ol class="ta">
    <li v-for="talk in shown" :key="(talk.answer ?? talk.said[0])!.id">
      <div v-for="n in talk.said" :key="n.id">
        <p class="ta__h m-small"><b>{{ t(n.by === 'person' ? 'slices.you' : 'slices.planner') }}</b><span class="m-quiet">{{ n.taken || run.archived ? ago(n.at, now) : t('slices.waitsToRead') }}</span><button v-if="talk.slice && !here" type="button" class="ta__to m-cut" :title="talk.slice.title" @click="$emit('open', talk.slice.id)">{{ t('slices.toSlice', { title: talk.slice.title }) }}</button></p>
        <SlicesFold v-if="n.text" :text="n.text" :lines="4" />
        <ChatAttachmentList v-if="n.attachments?.length" class="ta__f" :attachments="n.attachments" />
      </div>
      <div v-if="talk.answer">
        <p class="ta__h m-small"><b>{{ t('slices.planner') }}</b><span class="m-quiet">{{ ago(talk.answer.at, now) }}</span></p>
        <SlicesFold :text="talk.answer.text" :lines="6" markdown />
      </div>
    </li>
  </ol>
  <button v-if="shown.length < talks.length" type="button" class="m-row m-row--flat m-row--end0 m-quiet" @click="all = true">{{ t('slices.allOfIt') }}</button>
</template>

<style scoped>
.ta { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; margin: 0; padding: 4px 8px; list-style: none; --fold-line: var(--lh-sm); }
.ta li { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.ta__h { display: flex; gap: 8px; margin: 0 0 2px; }
.ta__h b { font-weight: var(--strong); }
.ta__h > :not(.ta__to) { flex: none; }
.ta__to { color: var(--fg-subtle); }
.ta__to:hover { color: var(--fg); }
.ta__f { margin-top: 4px; }
.ta :deep(.md) { font-size: var(--text-sm); line-height: var(--lh-sm); }
</style>
