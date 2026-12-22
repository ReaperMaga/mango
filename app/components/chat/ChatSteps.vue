<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { Part, ToolKind } from '~/types/chat'
import { formatDuration } from '~/utils/time'

type Step = Extract<Part, { type: 'thinking' } | { type: 'tool' }>

/**
 * Consecutive thinking and tool steps behind one line that says them all ("Thought for 7s, ran 3 commands,
 * read 2 files"); it opens to a row for each. A step still under way (`live`) is named in the composer's box
 * (ChatWorking) and shows here only while the list is open; the line counts it once it ends.
 */
const props = defineProps<{ steps: Step[]; live?: boolean }>()
const { t } = useI18n()
const open = ref(false)

const ended = computed(() => (props.live ? props.steps.filter(s => (s.type === 'tool' ? s.status !== 'running' : s.seconds > 0)) : props.steps))

const summary = computed(() => {
  // Phrases in order of first appearance; each tool kind counted on its own.
  const counts = new Map<ToolKind | 'thinking' | 'browser', number>()
  let seconds = 0
  for (const s of ended.value) {
    // Steps in Mango's browser (labelled so by the adapters) are counted as browser use, not page fetches.
    const key = s.type === 'thinking' ? 'thinking' : s.label === 'Browser' ? 'browser' : s.tool
    counts.set(key, (counts.get(key) ?? 0) + 1)
    if (s.type === 'thinking') seconds += s.seconds
  }
  const bits = [...counts].map(([key, n]) => {
    if (key === 'thinking') return seconds > 0 ? t('chat.steps.thoughtFor', { time: formatDuration(seconds * 1000) }) : t('chat.steps.thought')
    return t(`chat.steps.${key}`, n)
  })
  const text = bits.join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
})

const failed = computed(() => ended.value.filter(s => s.type === 'tool' && s.status === 'error').length)
</script>

<template>
  <div v-if="ended.length" class="steps">
    <button type="button" class="steps__head" :aria-expanded="open" @click="open = !open">
      <span class="m-cut">{{ summary }}<span v-if="failed" class="is-fail"> · {{ t('chat.steps.failed', { n: failed }) }}</span></span>
      <ChevronRight aria-hidden="true" />
    </button>
    <div v-if="open" class="steps__body">
      <template v-for="(s, i) in steps" :key="s.id ?? i">
        <ChatThinking v-if="s.type === 'thinking'" :text="s.text" :seconds="s.seconds" />
        <ChatTool v-else :part="s" />
      </template>
    </div>
  </div>
</template>

<style scoped>
/* Its words on the text edge (24), the hover fill 8px around them. */
.steps__head { display: flex; align-items: center; gap: 4px; max-width: calc(100% - 32px); height: var(--h-row); margin-left: 16px; padding: 0 8px; border-radius: var(--radius-sm); color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); text-align: left; }
.steps__head:hover { background: var(--bg-hover); color: var(--fg); }
.steps__head svg { flex: none; width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.steps__head[aria-expanded='true'] svg { transform: rotate(90deg); }
.steps__body { margin-top: 4px; }
</style>
