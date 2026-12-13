<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { Part, ToolKind } from '~/types/chat'
import { formatDuration } from '~/utils/time'

type Step = Extract<Part, { type: 'thinking' } | { type: 'tool' }>

/**
 * A run of consecutive thinking and tool rows, folded under one summary line
 * ("Thought for 7s, ran 3 commands, read 2 files"), opening to an indented list. Only finished
 * steps are here: the one under way is named in the status line over the composer (ChatWorking)
 * and joins the list when it ends.
 */
const props = defineProps<{ steps: Step[] }>()
const { t } = useI18n()
const open = ref(false)

const summary = computed(() => {
  // Phrases in order of first appearance; each tool kind counted on its own.
  const counts = new Map<ToolKind | 'thinking' | 'browser', number>()
  let seconds = 0
  for (const s of props.steps) {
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

const failed = computed(() => props.steps.filter(s => s.type === 'tool' && s.status === 'error').length)
</script>

<template>
  <div class="steps" :class="{ 'is-open': open }">
    <button type="button" class="steps__head" :aria-expanded="open" @click="open = !open">
      <ChevronRight class="steps__caret" aria-hidden="true" />
      <span class="steps__sum">{{ summary }}</span>
      <span v-if="failed" class="steps__failed">· {{ t('chat.steps.failed', { n: failed }) }}</span>
    </button>
    <UiReveal>
      <div v-if="open" class="steps__body">
        <template v-for="(s, i) in steps" :key="s.id ?? i">
          <ChatThinking v-if="s.type === 'thinking'" :text="s.text" :seconds="s.seconds" />
          <ChatTool v-else :part="s" />
        </template>
      </div>
    </UiReveal>
  </div>
</template>

<style scoped>
.steps { display: flex; flex-direction: column; font-size: var(--text-sm); }
.steps__head {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 4px;
  max-width: 100%;
  min-height: 28px;
  color: var(--fg-subtle);
  border-radius: var(--radius-xs);
  text-align: left;
}
.steps__head:hover { color: var(--fg-muted); }
.steps__head:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.steps__caret { width: 13px; height: 13px; flex: none; transition: transform var(--dur-fast) var(--ease-out); }
.steps.is-open .steps__caret { transform: rotate(90deg); }
.steps__sum { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.steps__failed { flex: none; color: var(--ripe-error-fg); }
/* Opened: the steps as an indented list on a hairline. */
.steps__body {
  display: flex;
  flex-direction: column;
  margin: 2px 0 4px 6px;
  padding-left: var(--space-4);
  border-left: 1px solid var(--line);
}
</style>
