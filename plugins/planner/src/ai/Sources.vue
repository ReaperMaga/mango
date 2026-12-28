<script setup lang="ts">
import { computed, ref } from 'vue'
import { usePlanner } from '../context.ts'
import Icon from '../ui/Icon.vue'
import { savedTranscripts } from './plan.ts'
import { nodeName } from '../workspace.ts'

const model = defineModel<{ name: string; text: string }[]>({ required: true })
const { mango, store } = usePlanner()
const { Select, Button, IconButton, Textarea } = mango.ui.components
const error = ref('')
const busy = ref(false)
const options = computed(() => [
  ...(store.projectPath.value ? mango.chat.list(store.projectPath.value).map(c => ({
    label: c.title || 'Untitled', value: 'chat/' + c.id, aside: 'Chat',
  })) : []),
  ...store.workspace.value.filter(c => c.workspace?.kind === 'page').map(c => ({
    label: nodeName(c), value: 'page/' + c.id, aside: 'Page transcript',
  })),
])
function add(name: string, text: string) {
  if (!text.trim()) throw Error('No text to attach.')
  model.value = [...model.value, { name, text }]
}
async function attach(key?: string) {
  error.value = ''
  busy.value = true
  try {
    if (!key) {
      const paths = await mango.files.pick({ from: store.projectPath.value ?? undefined, title: 'Choose project text files' })
      for (const path of paths) add(path.replace(/^.*[\\/]/,''), await mango.files.read(path))
    } else if (key.startsWith('chat/')) {
      const chat = mango.chat.get(key.slice(5))
      if (chat) add(chat.title, chat.messages.flatMap(m => m.parts.flatMap(p => p.type === 'text' ? [m.role + ' · ' + p.text] : [])).join('\n\n'))
    } else {
      const page = store.collection(key.slice(5))
      if (!page || !await store.loadItems(page.id)) throw Error('Could not read the page.')
      const body = store.items(page.id).items[0]?.body ?? ''
      const transcripts = savedTranscripts(body)
      if (!transcripts.length) throw Error('This page has no saved transcript. Choose another page.')
      add(nodeName(page),transcripts.join('\n\n'))
    }
  } catch (e) {
    error.value = String(e)
  } finally { busy.value = false }
}
</script>

<template>
  <div class="sources">
    <div class="row">
      <Button size="sm" variant="ghost" :disabled="busy" @click="attach()"><Icon name="paperclip" />Project file</Button>
      <Select v-if="options.length" row :disabled="busy" search :options="options" label="Add source"
        placeholder="Chat or saved transcript…" @update:model-value="attach" />
    </div>
    <div v-for="(file,i) in model" :key="i" class="row">
      <details>
        <summary>{{ file.name }} · {{ file.text.length }} characters</summary>
        <Textarea v-model="file.text" :aria-label="file.name" :rows="5" />
      </details>
      <IconButton label="Remove source" @click="model.splice(i,1)"><Icon name="x" /></IconButton>
    </div>
    <span v-if="error" role="alert">{{ error }}</span>
  </div>
</template>

<style scoped>
.sources { display: grid; gap: 4px; }
.row { display: flex; align-items: start; gap: 8px; }
details { flex: 1; min-width: 0; overflow-wrap: anywhere; }
summary { line-height: 28px; cursor: pointer; }
[role=alert] { color: var(--ripe-error-fg); }
</style>
