<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useAssets } from '../context.ts'
import { formatSize } from '../ui/format.ts'
import { reasonOf } from './places.ts'
import SharePeople from './SharePeople.vue'
import { useShown } from './shown.ts'
import { strings } from './strings.ts'

/**
 * Everything about a collection: who is in, what it is called, and how to be rid of it. Changes are kept at once. What cannot be
 * taken back is asked in here, as a second dialog would close this one with it.
 */
const props = defineProps<{ open: boolean; collectionKey: string; /** Opened for its name and the rest, not for its people. */ settings?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const { host, store } = useAssets()
const shown = useShown(() => props.open)
const { Button, Checkbox, Dialog, Field, Input, Textarea } = host.components

const collection = computed(() => store.collectionOf(props.collectionKey))
const cloud = computed(() => collection.value?.place === 'cloud')
const manages = computed(() => collection.value?.access === 'manage')

type Step = 'main' | 'leave' | 'remove'
const step = ref<Step>('main')
const busy = ref(false)
const problem = ref<string | null>(null)
const trash = ref(false)
const lastManager = ref(false)
/** Kept while it closes. */
const asSettings = ref(false)
const cancelBox = ref<HTMLElement | null>(null)

/* ---- name and description: kept when the field is left */

const name = ref('')
const description = ref('')
const nameProblem = ref<string | null>(null)
const descriptionProblem = ref<string | null>(null)
/** What is on its way: not sent twice, and what others change meanwhile does not take it back. */
const sending = ref({ name: false, description: false })

const editing = { name: false, description: false }
function reset() {
  const c = collection.value
  if (!c) return
  if (!editing.name && !sending.value.name) name.value = c.name
  if (!editing.description && !sending.value.description) description.value = c.description
}
watch(() => [props.collectionKey, props.open] as const, ([, open]) => {
  if (!open) return
  step.value = 'main'
  asSettings.value = !!props.settings
  busy.value = trash.value = editing.name = editing.description = false
  problem.value = nameProblem.value = descriptionProblem.value = null
  reset()
}, { immediate: true })
watch(collection, (c) => {
  if (c) return reset()
  // Deleted or taken away by someone else while it was open.
  if (props.open && !busy.value) emit('close')
})

function typed(what: 'name' | 'description', text: string | number) {
  editing[what] = true
  if (what === 'name') name.value = String(text)
  else description.value = String(text)
}
async function save(what: 'name' | 'description') {
  const c = collection.value
  if (!editing[what] || !c) return
  editing[what] = false
  const value = (what === 'name' ? name : description).value.trim()
  const said = what === 'name' ? nameProblem : descriptionProblem
  said.value = null
  if (value === c[what] || (what === 'name' && !value)) return reset()
  sending.value = { ...sending.value, [what]: true }
  try {
    await store.updateCollection(props.collectionKey, { [what]: value })
  } catch (e) {
    if (props.open) said.value = reasonOf(e)
    else host.toast({ title: strings.notSaved(c.name), body: reasonOf(e), kind: 'error' })
  } finally {
    sending.value = { ...sending.value, [what]: false }
    reset()
  }
}

function close() {
  void save('name')
  void save('description')
  emit('close')
}

/* ---- leaving, deleting */

const what = computed(() => {
  const c = collection.value
  return c?.files == null || !c.files ? null : strings.sized(c.files, formatSize(c.bytes ?? 0))
})
const admin = ref(false)
const title = computed(() => {
  const c = collection.value
  if (!c) return ''
  if (step.value === 'leave') return strings.leaveTitle(c.name)
  if (step.value === 'remove') return cloud.value ? strings.deleteTitle(c.name) : strings.unlistTitle(c.name)
  if (!cloud.value || asSettings.value) return c.name
  return manages.value ? strings.share(c.name) : strings.peopleIn(c.name)
})
const removeBody = computed(() => {
  const c = collection.value
  if (cloud.value) return what.value ? strings.deleteBody(what.value) : strings.deleteEmpty
  if (!trash.value) return strings.unlistBody
  return c?.files == null ? strings.unlistTrashAny : strings.unlistTrashBody(strings.sized(c.files, formatSize(c.bytes ?? 0)))
})
const leaveBody = computed(() => {
  if (admin.value) return strings.leaveAdmin
  const everyone = collection.value?.everyone
  return [everyone ? strings.leaveEveryone[everyone] : strings.leaveGone, lastManager.value ? strings.leaveLast : ''].filter(Boolean).join(' ')
})

async function ask(next: Step) {
  problem.value = null
  trash.value = false
  step.value = next
  await nextTick()
  cancelBox.value?.querySelector('button')?.focus()
}
async function askLeave(last: boolean) {
  const role = await store.sourceOf(props.collectionKey)?.hello?.().then(h => h.me.role, () => '')
  admin.value = role === 'owner' || role === 'admin'
  lastManager.value = last && !admin.value
  await ask('leave')
}
function back() {
  if (!busy.value) step.value = 'main'
}

async function go() {
  const c = collection.value
  if (!c || busy.value) return
  busy.value = true
  problem.value = null
  try {
    if (step.value === 'remove') await store.removeCollection(props.collectionKey, cloud.value ? undefined : { files: trash.value })
    else {
      const me = host.cloud?.()?.me.id
      const people = store.sourceOf(props.collectionKey)?.people
      if (me && people) await people.remove(c.id, me)
      host.toast({ title: strings.left(c.name), kind: 'info' })
      await store.reload(c.place)
    }
    emit('close')
  } catch (e) {
    problem.value = reasonOf(e)
  } finally {
    busy.value = false
  }
}

async function reveal() {
  const c = collection.value
  if (!c) return
  problem.value = null
  try {
    await host.reveal?.(c, null)
  } catch (e) {
    problem.value = reasonOf(e)
  }
}
</script>

<template>
  <component :is="Dialog" :open="shown && !!collection" :title="title" :width="520" :dismissible="!busy" @close="close">
    <!-- Escape goes back to the dialog, not out of it. -->
    <div v-if="step !== 'main'" data-own-escape class="ab-sure" @keydown.esc="back">
      <p>{{ step === 'leave' ? leaveBody : removeBody }}</p>
      <component :is="Checkbox" v-if="step === 'remove' && !cloud && !collection?.missing" v-model="trash" :label="strings.unlistTrash" :disabled="busy" />
      <p v-if="problem" class="ab-sure__bad" role="alert">{{ problem }}</p>
    </div>

    <template v-else-if="collection">
      <SharePeople v-if="cloud" :key="collectionKey" :collection-key="collectionKey" :collection="collection" @leave="askLeave" />

      <template v-if="manages">
        <component :is="Field" :label="strings.name" for="ab-share-name" :note="sending.name ? strings.saving : undefined" :error="nameProblem">
          <component
            :is="Input"
            id="ab-share-name"
            :model-value="name"
            :maxlength="cloud ? 100 : 200"
            @update:model-value="typed('name', $event)"
            @blur="save('name')"
            @keydown.enter.prevent="save('name')"
          />
        </component>
        <component :is="Field" v-if="cloud" :label="strings.description" for="ab-share-about" :note="sending.description ? strings.saving : undefined" :error="descriptionProblem">
          <component
            :is="Textarea"
            id="ab-share-about"
            :model-value="description"
            :rows="2"
            maxlength="1000"
            @update:model-value="typed('description', $event)"
            @blur="save('description')"
          />
        </component>
      </template>
      <p v-else-if="collection.description" class="ab-about selectable">{{ collection.description }}</p>

      <component :is="Field" v-if="!cloud" :label="strings.folder" :error="problem ?? (collection.missing ? strings.dirMissing : null)">
        <div class="ab-dir">
          <span class="ab-dir__path m-mono selectable" :title="collection.dir">{{ collection.dir }}</span>
          <component :is="Button" v-if="host.reveal" size="sm" :disabled="collection.missing" @click="reveal">{{ strings.reveal }}</component>
        </div>
      </component>

      <div v-if="manages">
        <component :is="Button" :variant="cloud ? 'danger' : 'secondary'" @click="ask('remove')">{{ cloud ? strings.deleteCollection : strings.unlist }}</component>
      </div>
    </template>

    <template #footer>
      <component :is="Button" v-if="step === 'main'" variant="primary" @click="close">{{ strings.done }}</component>
      <div v-else ref="cancelBox" class="m-acts" data-own-escape @keydown.esc="back">
        <component :is="Button" variant="ghost" :disabled="busy" @click="back">{{ strings.cancel }}</component>
        <component :is="Button" :variant="step === 'remove' && !cloud && !trash ? 'primary' : 'danger'" :loading="busy" @click="go">
          {{ step === 'leave' ? strings.leave : cloud ? strings.deleteCollection : trash ? strings.unlistTrashDo : strings.unlistDo }}
        </component>
      </div>
    </template>
  </component>
</template>

<style scoped>
.ab-sure { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.ab-sure p { margin: 0; color: var(--fg-muted); text-wrap: pretty; overflow-wrap: anywhere; }
.ab-sure .ab-sure__bad { color: var(--ripe-error-fg); }
.ab-about { color: var(--fg-muted); white-space: pre-line; overflow-wrap: anywhere; }
.ab-dir { display: flex; align-items: center; gap: 16px; min-height: var(--h-row); }
.ab-dir__path { flex: 1; min-width: 0; color: var(--fg-muted); overflow-wrap: anywhere; }
</style>
