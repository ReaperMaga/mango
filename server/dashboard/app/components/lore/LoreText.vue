<script setup lang="ts">
import { linesOf } from '@/utils/loreText'

/** A text file with its line numbers. Two texts side by side, not a row per line: a megabyte is drawn at once, and what is copied has no numbers. */
const props = defineProps<{ text: string; label: string }>()
const lines = computed(() => linesOf(props.text))
const numbers = computed(() => Array.from({ length: lines.value.count }, (_, i) => i + 1).join('\n'))
</script>

<template>
  <div class="ltx" tabindex="0" role="region" :aria-label="label">
    <pre class="ltx__n" aria-hidden="true">{{ numbers }}</pre>
    <!-- One node, no line break of the template's own. -->
    <pre class="ltx__t selectable"><code>{{ lines.text }}</code></pre>
  </div>
</template>

<style scoped>
.ltx { display: flex; max-height: max(360px, calc(100dvh - 200px)); overflow: auto; background: var(--bg-inset); border: 1px solid var(--line-soft); border-radius: var(--radius-lg); }
.ltx pre { margin: 0; padding: 12px 0; font: 400 var(--text-code)/var(--lh-sm) var(--font-mono); tab-size: 4; white-space: pre; }
.ltx code { font: inherit; }
/* It stays while the text is scrolled sideways. */
.ltx .ltx__n { position: sticky; left: 0; z-index: 1; flex: none; height: max-content; min-width: 48px; padding: 12px 16px 12px 12px; background: var(--bg-inset); color: var(--fg-subtle); text-align: right; }
.ltx .ltx__t { flex: 1 0 auto; height: max-content; padding-right: 24px; }
</style>
