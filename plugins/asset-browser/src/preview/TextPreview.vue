<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { formatSize } from '../ui/format.ts'
import type { KindEvents, KindProps, PreviewFile } from './file.ts'
import { strings } from './strings.ts'

/** The beginning of a text file, as it is: never as HTML, whatever is in it. */
const props = defineProps<KindProps>()
const emit = defineEmits<KindEvents>()

const LIMIT = 512 * 1024
const text = ref('')
const cut = ref(false)
const stage = ref<HTMLElement | null>(null)
const lines = computed(() => (text.value ? text.value.split('\n').length - (text.value.endsWith('\n') ? 1 : 0) : 0))

function decode(bytes: Uint8Array): string {
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  // `stream`: a character the limit cut in half is left out, not shown broken.
  return new TextDecoder(wide).decode(bytes, { stream: true })
}

async function open(file: PreviewFile) {
  try {
    const bytes = new Uint8Array(await file.blob.slice(0, LIMIT).arrayBuffer())
    if (file.signal.aborted) return
    text.value = decode(bytes)
    cut.value = file.blob.size > LIMIT
    stage.value?.scrollTo(0, 0)
    emit('ready', file, null)
  } catch (e) {
    if (!file.signal.aborted) emit('failed', file, (e instanceof Error && e.message) || strings.failed, false)
  }
}
onMounted(() => open(props.file))
watch(() => props.file, open)
</script>

<template>
  <div class="ab-kind">
    <div ref="stage" class="ab-stage ab-text" tabindex="0" role="region" :aria-label="file.name">
      <pre class="selectable">{{ text }}</pre>
    </div>
    <footer class="ab-foot">
      <span class="m-cut tabular">{{ cut ? strings.cut(formatSize(LIMIT), formatSize(file.size)) : `${strings.lines(lines)} · ${formatSize(file.size)}` }}</span>
    </footer>
  </div>
</template>

<style scoped>
.ab-text { overflow: auto; }
.ab-text pre { width: max-content; min-width: 100%; min-height: 100%; margin: 0; padding: 12px 16px; color: var(--fg); font-family: var(--font-mono); font-size: var(--text-code); line-height: var(--lh-sm); tab-size: 4; }
</style>
