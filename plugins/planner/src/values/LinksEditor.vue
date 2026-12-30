<script setup lang="ts">
import { computed, ref } from 'vue'
import { attachment, fileInfo } from '../attachments.ts'
import { usePlanner } from '../context.ts'
import { relatedDatabase, safeUrl, valueOf, type Item, type Property, type Value } from '../model.ts'
import { strings as shared } from '../strings.ts'
import Icon from '../ui/Icon.vue'
import { strings } from './strings.ts'

const props = defineProps<{
  collectionId: string
  property: Property
  items: readonly Item[]
  set: (next: (item: Item) => Value | null) => void
}>()
const { mango, store } = usePlanner()
const { Button, Input, Search } = mango.ui.components
const query = ref('')
const error = ref<'' | 'tooLarge' | 'badLink' | 'readFailed'>('')
const urls = (i: Item) => (valueOf(i, props.property) ?? []) as readonly string[]
const picked = computed(() => new Set(props.items.flatMap(urls)))
const loading = computed(() => {
  const target = props.property.target || props.collectionId
  return store.collections.value.some(c => c.id === target) && store.placeOf(target) === store.placeOf(props.collectionId)
    && store.items(target).status === 'loading'
})
const db = computed(() => relatedDatabase(props.property))
const choices = computed(() => {
  const all = db.value?.items
  const ids = new Set([...picked.value, ...(all?.keys() ?? [])])
  const needle = query.value.toLowerCase()
  return [...ids].flatMap(id => {
    const row = all?.get(id)
    const name = row ? row.title || shared.untitled : strings.missing
    return name.toLowerCase().includes(needle) ? [{ id, name }] : []
  })
})
function toggle(id: string) {
  const remove = props.items.every(i => urls(i).includes(id))
  props.set(i => remove ? urls(i).filter(k => k !== id) : [...new Set([...urls(i), id])])
}
function add(ids: string[]) {
  // Both storage backends allow 1 MiB per document. Leave room for notes and other fields.
  const next = (item: Item) => [...new Set([...urls(item), ...ids])]
  if (props.items.some(i => new Blob([JSON.stringify({ ...i, values: { ...i.values, [props.property.id]: next(i) } })]).size > 960 * 1024)) {
    error.value = 'tooLarge'
    return
  }
  props.set(next)
  error.value = ''
  query.value = ''
}
function link() {
  const url = safeUrl(query.value)
  if (url) add([url])
  else error.value = 'badLink'
}
function upload() {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  input.onchange = async () => {
    const files = Array.from(input.files ?? [])
    if (files.reduce((size, f) => size + f.size, 0) > 700 * 1024) {
      error.value = 'tooLarge'
      return
    }
    try {
      const ids = await Promise.all(files.map(async file => attachment(file.name, new Uint8Array(await file.arrayBuffer()))))
      add(ids)
    } catch { error.value = 'readFailed' }
  }
  input.click()
}
</script>

<template>
  <template v-if="property.type === 'relation'">
    <component :is="Search" v-model="query" data-autofocus :placeholder="strings.findRecord" :aria-label="strings.findRecord" />
    <p v-if="!db" class="pl-panel__note">{{ loading ? strings.loading : strings.missing }}</p>
    <p v-else-if="!choices.length" class="pl-panel__note">{{ strings.noRecords }}</p>
    <button v-for="row in choices" :key="row.id" type="button" class="pl-panel__row" role="checkbox" :aria-checked="picked.has(row.id)" @click="toggle(row.id)">
      <Icon name="file-text" /><span class="pl-panel__label">{{ row.name }}</span><Icon v-if="picked.has(row.id)" name="check" />
    </button>
  </template>
  <template v-else>
    <form class="pl-links" @submit.prevent="link">
      <component :is="Input" v-model="query" data-autofocus placeholder="https://" :aria-label="shared.propertyTypes.url" />
      <component :is="Button" type="submit" :disabled="!query.trim()">{{ strings.attach }}</component>
    </form>
    <button class="pl-panel__row" type="button" @click="upload"><Icon name="upload" />{{ strings.upload }}</button>
    <p v-if="error" class="pl-panel__note" role="alert">{{ strings[error] }}</p>
    <button v-for="(id, i) in [...picked]" :key="i" type="button" class="pl-panel__row" :title="strings.removeFile" @click="set(item => urls(item).filter(k => k !== id))">
      <Icon name="paperclip" /><span class="pl-panel__label">{{ fileInfo(id)?.name ?? id }}</span><Icon name="x" />
    </button>
  </template>
</template>

<style scoped>
.pl-links { display: flex; padding: 4px; gap: 4px; }
.pl-links > :first-child { min-width: 0; flex: 1; }
</style>
