<script setup lang="ts">
import { computed, ref } from 'vue'
import { usePlanner } from '../context.ts'
import Icon from '../ui/Icon.vue'
import { savedTranscripts } from './plan.ts'
import { nodeName } from '../workspace.ts'
import { strings } from './strings.ts'

const model = defineModel<{ name: string; text: string }[]>({ required: true })
const { mango, store } = usePlanner()
const { Select, Button, IconButton, Textarea } = mango.ui.components
const words = strings.sources
const error = ref('')
const busy = ref(false)
const options = computed(() => [
  ...(store.projectPath.value ? mango.chat.list(store.projectPath.value).map(c => ({
    label: c.title || words.untitled, value: 'chat/' + c.id, aside: words.chat,
  })) : []),
  ...store.workspace.value.filter(c => c.workspace?.kind === 'page').map(c => ({
    label: nodeName(c), value: 'page/' + c.id, aside: words.page,
  })),
])
function add(name: string, text: string) {
  if (!text.trim()) throw Error(strings.errors.noText)
  model.value = [...model.value, { name, text }]
}
async function attach(key?: string) {
  error.value = ''
  busy.value = true
  try {
    if (!key) {
      const paths = await mango.files.pick({ from: store.projectPath.value ?? undefined, title: words.pick })
      for (const path of paths) add(path.replace(/^.*[\\/]/,''), await mango.files.read(path))
    } else if (key.startsWith('chat/')) {
      const chat = mango.chat.get(key.slice(5))
      if (chat) add(chat.title, chat.messages.flatMap(m => m.parts.flatMap(p => p.type === 'text' ? [words.roles[m.role] + ' · ' + p.text] : [])).join('\n\n'))
    } else {
      const page = store.collection(key.slice(5))
      if (!page || !await store.loadItems(page.id)) throw Error(strings.errors.pageNotRead)
      const body = store.items(page.id).items[0]?.body ?? ''
      const transcripts = savedTranscripts(body)
      if (!transcripts.length) throw Error(strings.errors.noTranscript)
      add(nodeName(page),transcripts.join('\n\n'))
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally { busy.value = false }
}
</script>

<template>
  <div class="sources">
    <div class="row">
      <Button size="sm" variant="ghost" :disabled="busy" @click="attach()"><Icon name="paperclip" />{{ words.file }}</Button>
      <Select v-if="options.length" row :disabled="busy" search :options="options" :label="words.add"
        :placeholder="words.placeholder" @update:model-value="attach" />
    </div>
    <div v-for="(file,i) in model" :key="i" class="row">
      <details>
        <summary>{{ words.size(file.name, file.text.length) }}</summary>
        <Textarea v-model="file.text" :aria-label="file.name" :rows="5" />
      </details>
      <IconButton :label="words.remove" @click="model.splice(i,1)"><Icon name="x" /></IconButton>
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
