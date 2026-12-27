<script setup lang="ts">
import type { EnvGuest, EnvGuests, EnvGuestsChange } from '~/types/mangoCloud'

/**
 * Who may use an environment on a Mango Cloud: everyone who has an account there, each with a switch. Only its owner
 * sees this. `load` and `letIn` ask the server: the desktop through its backend, the dashboard by itself.
 */
const props = defineProps<{
  /** The environment, as the switches and messages name it. */
  name: string
  load: () => Promise<EnvGuests>
  letIn: (person: string, allow: boolean) => Promise<EnvGuestsChange>
}>()

const { t } = useI18n()
const say = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Everyone, in the order they were read in: a switch does not move its row. Null until then. */
const rows = ref<EnvGuest[] | null>(null)
const inside = ref(new Set<string>())
const busy = ref<string | null>(null)
const error = ref<string | null>(null)
const left = ref<string | null>(null)
const query = ref('')

async function read() {
  error.value = null
  try {
    const all = await props.load()
    rows.value = [...all.people, ...all.others]
    inside.value = new Set(all.people.map(p => p.id))
  } catch (e) {
    error.value = say(e)
  }
}
onMounted(read)

const found = computed(() => {
  const q = query.value.trim().toLowerCase()
  return (rows.value ?? []).filter(p => !q || p.name.toLowerCase().includes(q) || p.handle.toLowerCase().includes(q))
})

async function change(p: EnvGuest, allow: boolean) {
  if (busy.value) return
  busy.value = p.id
  error.value = left.value = null
  try {
    const now = await props.letIn(p.id, allow)
    inside.value = new Set(now.people.map(x => x.id))
    if (now.unreachable?.length) left.value = t('envs.access.left', { person: p.name, names: now.unreachable.join(', ') })
  } catch (e) {
    error.value = say(e)
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <div class="access">
    <p class="access__say">{{ t('envs.access.text') }}</p>
    <UiSearch v-if="(rows?.length ?? 0) > 8" v-model="query" :label="t('envs.access.find')" />
    <ul v-if="found.length" class="access__list" :aria-label="t('envs.access.list', { name })">
      <li v-for="p in found" :key="p.id" class="access__row">
        <span class="m-cut">{{ p.name }}</span>
        <span class="access__at m-cut">@{{ p.handle }}</span>
        <UiSwitch :model-value="inside.has(p.id)" :label="t('envs.access.of', { person: p.name })" :disabled="!!busy" @update:model-value="change(p, $event)" />
      </li>
    </ul>
    <p v-else-if="rows" class="access__say">{{ t(rows.length ? 'envs.access.noneFound' : 'envs.access.nobody') }}</p>
    <UiStatus v-else-if="!error" tone="busy" role="status">{{ t('envs.access.loading') }}</UiStatus>
    <p v-if="left" class="access__say selectable" role="status">{{ left }}</p>
    <p v-if="error" class="access__bad selectable" role="alert">
      {{ error }} <button v-if="!rows" type="button" class="access__again" @click="read">{{ t('envs.access.again') }}</button>
    </p>
  </div>
</template>

<style scoped>
.access { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.access__say { max-width: 60ch; margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-muted); text-wrap: pretty; }
.access__list { max-height: 320px; margin: 0; padding: 0; overflow-y: auto; list-style: none; }
.access__row { display: grid; grid-template-columns: 176px minmax(0, 1fr) auto; column-gap: 8px; align-items: center; min-height: var(--h-bar); border-top: 1px solid var(--line-soft); }
.access__at { color: var(--fg-subtle); }
.access__bad { max-width: 60ch; margin: 0; color: var(--ripe-error-fg); text-wrap: pretty; }
.access__again { font: inherit; color: var(--fg); border-radius: var(--radius-xs); text-decoration: underline; text-underline-offset: 3px; }
</style>
