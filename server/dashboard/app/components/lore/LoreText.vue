<script setup lang="ts">
import { formatLocale } from '~/i18n'
import { linesOf } from '@/utils/loreText'

/** A text file with its line numbers. Two texts side by side, not a row per line: a long text is drawn at once, and what is copied has no numbers. */
const { t } = useI18n()
const props = defineProps<{ text: string; label: string }>()
/** Drawn at once; the rest is asked for. A megabyte of empty lines would hold the page up for many seconds. */
const PART = 50_000
const all = computed(() => linesOf(props.text))
const count = ref(PART)
watch(() => props.text, () => { count.value = PART })
const rest = computed(() => Math.max(0, all.value.count - count.value))
const lines = computed(() => (rest.value ? { text: all.value.text.split('\n', count.value).join('\n'), count: count.value } : all.value))
const numbers = computed(() => Array.from({ length: lines.value.count }, (_, i) => i + 1).join('\n'))
</script>

<template>
  <div class="ltx" tabindex="0" role="region" :aria-label="label">
    <pre class="ltx__n" aria-hidden="true">{{ numbers }}</pre>
    <!-- One node, no line break of the template's own. -->
    <pre class="ltx__t selectable"><code>{{ lines.text }}</code></pre>
  </div>
  <UiButton v-if="rest" class="ltx__more" @click="count += PART">{{ t('dashboard.repos.showMore', { n: Math.min(rest, PART).toLocaleString(formatLocale()) }) }}</UiButton>
</template>

<style scoped>
.ltx { display: flex; max-height: max(360px, calc(100dvh - 200px)); overflow: auto; background: var(--bg-inset); border: 1px solid var(--line-soft); border-radius: var(--radius-lg); }
.ltx__more { margin: 8px 24px; }
.ltx pre { margin: 0; padding: 12px 0; font: 400 var(--text-code)/var(--lh-sm) var(--font-mono); tab-size: 4; white-space: pre; }
.ltx code { font: inherit; }
/* It stays while the text is scrolled sideways. */
.ltx .ltx__n { position: sticky; left: 0; z-index: 1; flex: none; height: max-content; min-width: 48px; padding: 12px 16px 12px 12px; background: var(--bg-inset); color: var(--fg-subtle); text-align: right; }
.ltx .ltx__t { flex: 1 0 auto; height: max-content; padding-right: 24px; }
</style>
