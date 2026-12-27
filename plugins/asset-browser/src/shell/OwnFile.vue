<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useAssets } from '../context.ts'
import type { Entry } from '../model.ts'
import { strings } from '../strings.ts'
import { createActions } from './actions.ts'
import FilePage from './FilePage.vue'
import FilesSkeleton from './FilesSkeleton.vue'
import ProgressStrip from './ProgressStrip.vue'
import { useSession } from './session.ts'
import { useWidth } from './width.ts'

/** The tab of one file. It reads the collection from the window's own store, and leaves what the list shows alone. */
const props = defineProps<{ collectionKey: string; file: string }>()
const emit = defineEmits<{ title: [title: string]; close: [] }>()
const { go } = useAssets()
const session = useSession()
const { host, store } = session
const { Button } = host.components

const actions = createActions({ session, key: () => props.collectionKey, ask: async () => null })
const contents = computed(() => store.contentsOf(props.collectionKey))
const entry = computed(() => {
  const e = contents.value?.entry(props.file)
  return e?.kind === 'file' ? e : null
})
const among = computed(() => (entry.value ? contents.value!.children(entry.value.parent, { sort: store.sort.value }).filter(e => e.kind === 'file') : []))

const error = shallowRef<string | null>(null)
const loading = ref(false)
async function load() {
  if (loading.value) return
  loading.value = true
  error.value = null
  try {
    await store.load(props.collectionKey)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}
/** Where it is kept can be reached: signed in, and heard from. */
const source = computed(() => store.sourceOf(props.collectionKey))
watch([contents, source], ([has, from]) => { if (!has && from) void load() })
onMounted(() => { if (source.value) void load() })
const waiting = computed(() => !entry.value && !error.value && (loading.value || !source.value))

watch(() => entry.value?.name, (name) => { if (name) emit('title', name) }, { immediate: true })
const stop = store.onIds((key, ids) => {
  const now = key === props.collectionKey ? ids.get(props.file) : undefined
  if (now) go({ file: now })
})
onBeforeUnmount(stop)

const root = ref<HTMLElement | null>(null)
const width = useWidth(root)
function back() {
  const e = entry.value
  const folder = e?.parent ?? null
  if (e) session.places.set(`${props.collectionKey}/${folder ?? ''}`, { top: 0, active: e.id, anchor: { id: e.id, dy: 96 } })
  session.openTab?.({ collection: props.collectionKey, folder }, strings.title)
}
const removed = (next: Entry | null) => (next ? go({ file: next.id }) : emit('close'))
</script>

<template>
  <div ref="root" class="ab-own">
    <FilePage v-if="entry" class="ab-own__page" :collection-key="collectionKey" :entry="entry" :among="among" own :width="width" :actions="actions" @go="e => go({ file: e.id })" @back="back" @removed="removed" />
    <FilesSkeleton v-else-if="waiting" head />
    <div v-else class="ab-state" :role="error ? 'alert' : undefined">
      <h2 class="ab-state__title">{{ error ? strings.failed : strings.fileGone }}</h2>
      <p class="ab-state__body selectable">{{ error ?? strings.fileGoneBody }}</p>
      <component :is="Button" @click="error ? load() : back()">{{ error ? strings.retry : strings.showInCollection }}</component>
    </div>
    <ProgressStrip v-if="session.saving.value" />
  </div>
</template>

<style scoped>
.ab-own { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; background: var(--bg-canvas); }
.ab-own__page { flex: 1; }
</style>
