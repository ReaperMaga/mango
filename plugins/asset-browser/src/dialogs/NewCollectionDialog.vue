<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { useAssets } from '../context.ts'
import { keyOf, type PlaceId } from '../model.ts'
import { reasonOf, usePlaces } from './places.ts'
import ShareDialog from './ShareDialog.vue'
import { useShown } from './shown.ts'
import { strings } from './strings.ts'

/**
 * A new collection: its name, where it is kept, who can use it. One for chosen people goes on to adding them: who there is to add,
 * the server tells only for a collection that exists. `start`: the place chosen first.
 */
const props = defineProps<{ open: boolean; start?: PlaceId }>()
const emit = defineEmits<{ close: []; made: [key: string] }>()
const { host, store } = useAssets()
const shown = useShown(() => props.open)
const { Button, Dialog, Field, IconButton, Icon, Input, Segmented, Select } = host.components
const { cloud, local, cloudHost } = usePlaces()

const PLACE = 'newPlace'
const form = useId()
const name = ref('')
const place = ref<PlaceId>('cloud')
const who = ref<'chosen' | 'view' | 'edit'>('chosen')
const dir = ref<string | null>(null)
/** The name is still the folder's, so another folder may change it. */
const named = ref('')
const busy = ref(false)
/** The person said where. */
const chosen = ref(false)
const problem = ref<string | null>(null)
/** Made, and people are being added to it. */
const sharing = ref<string | null>(null)

const places = computed(() => [
  ...(cloud.value ? [{ value: 'cloud', label: strings.cloud, disabled: !cloud.value.online, title: cloud.value.message ?? undefined }] : []),
  ...(local.value ? [{ value: 'local', label: strings.local }] : []),
])
const whoOptions = computed(() => [
  { value: 'chosen', label: strings.whoChosen },
  { value: 'view', label: strings.whoView },
  { value: 'edit', label: strings.whoEdit },
])
const ready = computed(() => !!name.value.trim() && (place.value === 'cloud' ? !!cloud.value?.online : !!local.value))

/** The place wanted first of those there are: what was asked for, the one of the last time, Mango Cloud. */
function choose() {
  const can = (id: PlaceId) => (id === 'cloud' ? !!cloud.value?.online : !!local.value)
  const last = host.storage.get<unknown>(PLACE)
  const wanted = [props.start, last, 'cloud', 'local'].filter((id): id is PlaceId => id === 'cloud' || id === 'local')
  place.value = wanted.find(can) ?? (cloud.value ? 'cloud' : 'local')
}
watch(() => props.open, (open) => {
  if (!open) return
  choose()
  name.value = named.value = ''
  who.value = 'chosen'
  dir.value = problem.value = sharing.value = null
  busy.value = chosen.value = false
}, { immediate: true })
// It was still connecting. Once something was filled in, nothing moves any more.
watch(() => cloud.value?.online, () => { if (props.open && !busy.value && !sharing.value && !chosen.value && !name.value && !dir.value) choose() })
function setPlace(to: PlaceId) {
  place.value = to
  chosen.value = true
}

async function useFolder() {
  problem.value = null
  try {
    const picked = await host.pickFolder?.()
    if (!picked) return
    dir.value = picked
    if (!name.value.trim() || name.value === named.value) name.value = named.value = picked.split(/[/\\]/).filter(Boolean).pop() ?? ''
  } catch (e) {
    problem.value = reasonOf(e)
  }
}

async function create() {
  if (busy.value || !ready.value) return
  busy.value = true
  problem.value = null
  const title = name.value.trim()
  try {
    const made = place.value === 'cloud'
      ? await store.createCollection('cloud', { name: title, everyone: who.value === 'chosen' ? null : who.value })
      : await store.createCollection('local', { name: title, ...(dir.value ? { dir: dir.value } : {}) })
    host.storage.set(PLACE, place.value)
    if (place.value === 'cloud' && who.value === 'chosen') sharing.value = keyOf(made)
    else emit('made', keyOf(made))
  } catch (e) {
    problem.value = reasonOf(e)
  } finally {
    busy.value = false
  }
}
/** It may have been deleted again in there. */
function shared() {
  const key = sharing.value!
  sharing.value = null
  if (store.collectionOf(key)) emit('made', key)
  else emit('close')
}
</script>

<template>
  <component :is="Dialog" :open="shown && !sharing" :title="strings.newCollection" :width="440" :dismissible="!busy" @close="emit('close')">
    <form :id="form" class="ab-new" @submit.prevent="create">
      <component :is="Field" :label="strings.name" for="ab-new-name">
        <component :is="Input" id="ab-new-name" v-model="name" :placeholder="strings.namePlaceholder" :maxlength="place === 'cloud' ? 100 : 200" />
      </component>
      <component :is="Field" v-if="places.length > 1" :label="strings.place">
        <component :is="Segmented" :model-value="place" :options="places" :label="strings.place" @update:model-value="setPlace" />
      </component>
      <component :is="Field" v-if="place === 'cloud'" :label="strings.who" for="ab-new-who" :hint="who === 'chosen' ? undefined : strings.whoHint(cloudHost)">
        <component :is="Select" id="ab-new-who" v-model="who" :options="whoOptions" :label="strings.who" />
      </component>
      <component :is="Field" v-else :label="strings.folder">
        <div class="ab-new__dir">
          <span class="ab-new__path" :class="{ 'm-mono': dir }" :title="dir ?? undefined">{{ dir ?? strings.folderMade }}</span>
          <component :is="IconButton" v-if="dir" :label="strings.notThisFolder" @click="dir = null"><component :is="Icon" icon="x" /></component>
          <component :is="Button" v-else-if="host.pickFolder" size="sm" @click="useFolder">{{ strings.useFolder }}</component>
        </div>
      </component>
      <p v-if="problem" class="ab-new__bad" role="alert">{{ problem }}</p>
    </form>
    <template #footer>
      <component :is="Button" variant="ghost" :disabled="busy" @click="emit('close')">{{ strings.cancel }}</component>
      <component :is="Button" variant="primary" type="submit" :form="form" :loading="busy" :disabled="!ready || busy">
        {{ place === 'cloud' && who === 'chosen' ? strings.createAndAdd : strings.create }}
      </component>
    </template>
  </component>
  <ShareDialog v-if="sharing" :open="open" :collection-key="sharing" @close="shared" />
</template>

<style scoped>
.ab-new { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.ab-new__dir { display: flex; align-items: center; gap: 8px; min-height: var(--h-ctl); }
.ab-new__dir > .icon-btn { margin-right: -6px; }
.ab-new__path { flex: 1; min-width: 0; color: var(--fg-muted); overflow-wrap: anywhere; }
.ab-new__bad { margin: 0; color: var(--ripe-error-fg); overflow-wrap: anywhere; }
</style>
