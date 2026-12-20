<script setup lang="ts">
import { plainLine } from '~/utils/orchestratorView'

const props = defineProps<{ text: string; base: string; plain?: boolean }>()
const { t } = useI18n()
const expanded = ref(false)
const preview = computed(() => {
  const text = props.text.trim()
  if (!text || text.length <= 220 && text.split('\n').length <= 3) return ''
  const first = plainLine(text.split(/\n\s*\n/, 1)[0] ?? '')
  const line = first.length > 45 ? first : plainLine(text)
  if (line.length <= 200) return line
  const excerpt = line.slice(0, 200)
  const boundary = Math.max(excerpt.lastIndexOf('. '), excerpt.lastIndexOf('! '), excerpt.lastIndexOf('? '))
  if (boundary > 70) return excerpt.slice(0, boundary + 1)
  const space = excerpt.lastIndexOf(' ')
  return (space > 120 ? excerpt.slice(0, space) : excerpt) + '…'
})
</script>

<template>
  <div class="excerpt">
    <p v-if="preview && !expanded" class="selectable">{{ preview }}</p>
    <p v-else-if="plain" class="run-note selectable">{{ text }}</p>
    <ChatMarkdown v-else :text="text" :base="base" />
    <button v-if="preview" type="button" class="run-link" :aria-expanded="expanded" @click="expanded = !expanded">
      {{ t(expanded ? 'orchestrator.messages.showLess' : 'orchestrator.messages.showAll') }}
    </button>
  </div>
</template>

<style scoped>
.excerpt { min-width: 0; max-width: min(100%, 72ch); color: var(--fg); font-size: var(--text-md); line-height: var(--leading-chat); }
.excerpt p { margin: 0; }
.excerpt .run-link { margin-top: var(--space-2); font-size: var(--text-sm); }
</style>
