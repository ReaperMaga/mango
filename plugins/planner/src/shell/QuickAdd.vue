<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { usePlanner } from '../context.ts'
import type { Collection, Item } from '../model.ts'
import { keyLabel } from './keys.ts'
import { strings } from '../strings.ts'
import { shell } from './strings.ts'

/** A new item from anywhere: a title and the collection it goes into. Enter adds it, Mod+Enter opens it too. */
const props = defineProps<{ collectionId: string }>()
const emit = defineEmits<{ added: [collection: Collection, item: Item, open: boolean]; cancel: [] }>()
const { store, mango } = usePlanner()
const { Button, Field, Input, Select } = mango.ui.components

const title = ref('')
const id = ref(props.collectionId)
const busy = ref(false)
const input = ref<{ focus(o?: FocusOptions): void } | null>(null)
onMounted(() => input.value?.focus({ preventScroll: true }))
const collection = computed(() => store.collection(id.value) ?? store.collections.value[0] ?? null)
const choices = computed(() => store.collections.value.map(c => ({ value: c.id, label: c.name || shell.unnamed, icon: c.icon })))

async function add(open: boolean) {
  const c = collection.value
  const text = title.value.trim()
  if (!c || busy.value || (!text && !open)) return
  busy.value = true
  const item = await store.createItem(c.id, { title: text }).finally(() => { busy.value = false })
  if (item) emit('added', c, item, open)
}
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.isComposing) return
  e.preventDefault()
  void add(true)
}
</script>

<template>
  <form class="pl-quick" @submit.prevent="add(false)" @keydown="onKey">
    <component :is="Field" :label="shell.quickAddTitle" for="pl-quick-title">
      <component :is="Input" id="pl-quick-title" ref="input" v-model="title" spellcheck="true" />
    </component>
    <component :is="Field" v-if="choices.length > 1" :label="strings.collection" for="pl-quick-in">
      <component :is="Select" id="pl-quick-in" :model-value="collection?.id" :options="choices" :label="shell.switchCollection" :search="choices.length > 9 ? shell.findCollection : false" @update:model-value="(picked: string) => { id = picked }" />
    </component>
    <footer class="pl-quick__foot">
      <component :is="Button" variant="ghost" @click="emit('cancel')">{{ shell.cancel }}</component>
      <component :is="Button" :disabled="busy" :title="keyLabel(mango, 'Enter')" @click="add(true)">{{ shell.addAndOpen }}</component>
      <component :is="Button" variant="primary" type="submit" :loading="busy" :disabled="!title.trim()" title="Enter">{{ shell.add }}</component>
    </footer>
  </form>
</template>

<style scoped>
.pl-quick { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.pl-quick__foot { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
</style>
