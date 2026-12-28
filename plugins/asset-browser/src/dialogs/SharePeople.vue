<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from 'vue'
import { useAssets } from '../context.ts'
import type { Access, Collection, Person } from '../model.ts'
import { useMembers, type MemberRow } from './members.ts'
import PersonName from './PersonName.vue'
import PersonPicker from './PersonPicker.vue'
import { reasonOf, usePlaces } from './places.ts'
import { strings } from './strings.ts'

/** Who can use a shared collection: a field that adds people, a row for each, and everyone else at the end. Every change is kept at once. */
const props = defineProps<{ collectionKey: string; collection: Collection }>()
const emit = defineEmits<{ leave: [last: boolean] }>()
const { host, store } = useAssets()
const { Button, Select } = host.components
const { cloudHost } = usePlaces()

const LEVELS: readonly Access[] = ['view', 'edit', 'manage']
const RANK: Record<Access, number> = { view: 0, edit: 1, manage: 2 }
const REMOVE = 'remove'
const NOBODY = 'none'
const AS = 'shareAs'

// eslint-disable-next-line vue/no-setup-props-reactivity-loss -- another collection is another instance (`key`)
const members = useMembers(props.collectionKey)
const { rows, others, error, refused } = members
const manages = computed(() => props.collection.access === 'manage')
const me = computed(() => host.cloud?.()?.me.id ?? null)

const list = ref<HTMLElement | null>(null)
const picker = shallowRef<{ focus(): void } | null>(null)
const levels = LEVELS.map(value => ({ value, label: strings.access[value], hint: strings.accessHint[value] }))
const rowOptions = [...levels, { value: REMOVE, label: strings.remove, divider: true }]
const everyoneOptions = [
  { value: NOBODY, label: strings.noAccess },
  { value: 'view', label: strings.access.view },
  { value: 'edit', label: strings.access.edit },
]

const kept = host.storage.get<unknown>(AS)
const as = ref<Access>(LEVELS.find(l => l === kept) ?? 'edit')
function setAs(to: Access) {
  as.value = to
  // Managing is given on purpose, not because it was the last time.
  if (to !== 'manage') host.storage.set(AS, to)
}

const rowOf = (id: string) => list.value?.querySelector<HTMLElement>(`[data-person="${CSS.escape(id)}"]`) ?? null

function add(person: Person) {
  void members.set(person, as.value)
  void nextTick(() => rowOf(person.id)?.scrollIntoView({ block: 'nearest' }))
}
function find(person: Person) {
  const row = rowOf(person.id)
  row?.scrollIntoView({ block: 'nearest' })
  row?.querySelector('button')?.focus()
}
function change(row: MemberRow, to: string) {
  const person: Person = { id: row.id, name: row.name, handle: row.handle }
  if (to !== REMOVE) {
    if (to !== row.access) void members.set(person, to as Access)
    return
  }
  // The row goes with the focus in it: the field above can bring the person back.
  void members.remove(person)
  void nextTick(() => picker.value?.focus())
}

/* Everyone with an account there. */
const everyoneNow = shallowRef<{ to: 'view' | 'edit' | null } | null>(null)
const everyoneProblem = ref<string | null>(null)
const everyone = computed(() => (everyoneNow.value ? everyoneNow.value.to : props.collection.everyone))
async function setEveryone(to: string) {
  const next = to === 'view' || to === 'edit' ? to : null
  if (next === everyone.value) return
  everyoneNow.value = { to: next }
  everyoneProblem.value = null
  try {
    await store.updateCollection(props.collectionKey, { everyone: next })
  } catch (e) {
    everyoneProblem.value = reasonOf(e)
  } finally {
    everyoneNow.value = null
  }
}

/** What they were given is less than what everyone has: that is what counts. */
const lifted = (row: MemberRow) => (everyone.value && RANK[everyone.value] > RANK[row.access] ? strings.everyoneCan[everyone.value] : null)
const alone = computed(() => !others.value.length && !rows.value?.some(r => r.id !== me.value))
const dashboard = computed(() => { const url = host.cloud?.()?.url; return url ? `${url.replace(/\/+$/, '')}/people` : null })
const leave = (row: MemberRow) => emit('leave', row.access === 'manage' && !rows.value?.some(r => r.id !== row.id && r.access === 'manage'))
</script>

<template>
  <section class="ab-share">
    <template v-if="manages">
      <!-- There from the start: this is what the dialog is opened for, and it takes the focus. -->
      <div v-if="!rows || !alone" class="ab-share__add">
        <PersonPicker ref="picker" :others="others" :inside="rows ?? []" :loading="!rows" :label="strings.addPeople" @pick="add" @find="find" />
        <component :is="Select" class="ab-share__level" :model-value="as" :options="levels" :label="strings.addAs" placement="bottom-end" @update:model-value="setAs" />
      </div>
      <p v-else class="ab-share__say">
        {{ strings.nobodyElse }}
        <span v-if="dashboard && host.where === 'desktop'" class="ab-share__at selectable">{{ dashboard }}</span>
        <component :is="Button" v-if="host.invite" size="sm" class="ab-share__invite" @click="host.invite()">{{ strings.invite }}</component>
      </p>
      <p v-if="refused" class="ab-share__bad" role="alert">{{ strings.notAdded(refused.person.name, refused.why) }}</p>
    </template>
    <p v-if="!rows" class="ab-share__say" role="status">
      <template v-if="error">{{ strings.peopleFailed }}: {{ error }}</template>
      <template v-else>{{ strings.loading }}</template>
      <component :is="Button" v-if="error" variant="ghost" size="sm" @click="members.read()">{{ strings.retry }}</component>
    </p>
    <template v-else>
      <p v-if="!rows.length && !alone" class="ab-share__say">{{ strings.nobodyIn }}</p>
      <ul v-if="rows.length" ref="list" class="ab-share__list" :aria-label="strings.people">
        <li v-for="row in rows" :key="row.id" class="ab-share__row" :data-person="row.id" :aria-busy="row.busy || undefined">
          <span class="ab-share__who">
            <PersonName :person="row" :you="row.id === me" />
            <span v-if="row.problem" class="ab-share__bad" role="alert">{{ row.problem }}</span>
            <span v-else-if="lifted(row)" class="ab-share__more">{{ lifted(row) }}</span>
          </span>
          <template v-if="row.id === me">
            <span class="ab-share__can">{{ strings.access[row.access] }}</span>
            <component :is="Button" variant="ghost" size="sm" class="ab-share__leave" :disabled="row.busy" @click="leave(row)">{{ strings.leave }}</component>
          </template>
          <component
            :is="Select"
            v-else-if="manages"
            class="ab-share__level"
            :model-value="row.access"
            :options="rowOptions"
            :label="strings.accessOf(row.name)"
            :disabled="row.busy"
            placement="bottom-end"
            @update:model-value="change(row, $event)"
          />
          <span v-else class="ab-share__can">{{ strings.access[row.access] }}</span>
        </li>
      </ul>
      <div v-if="manages || everyone" class="ab-share__row" :aria-busy="!!everyoneNow || undefined">
        <span class="ab-share__who">
          <span class="ab-share__all">{{ strings.everyoneOn(cloudHost) }}</span>
          <span v-if="everyoneProblem" class="ab-share__bad" role="alert">{{ everyoneProblem }}</span>
        </span>
        <component
          :is="Select"
          v-if="manages"
          class="ab-share__level"
          :model-value="everyone ?? NOBODY"
          :options="everyoneOptions"
          :label="strings.accessOf(strings.everyoneOn(cloudHost))"
          :disabled="!!everyoneNow"
          placement="bottom-end"
          @update:model-value="setEveryone"
        />
        <span v-else-if="everyone" class="ab-share__can">{{ strings.access[everyone] }}</span>
      </div>
      <p class="ab-share__note">{{ strings.adminsCan }}</p>
    </template>
  </section>
</template>

<style scoped>
.ab-share { display: grid; grid-template-columns: minmax(0, 1fr); }
.ab-share p { margin: 0; }
.ab-share__add { display: flex; gap: 8px; margin-bottom: 8px; }
.ab-share__level { flex: none; width: 128px; }
/* Five people and half of the next, which says that it scrolls. The bar stands in the dialog's own margin, so the ends stay on one line. */
.ab-share__list { max-height: 220px; margin: 0 -12px 0 0; padding: 0 4px 0 0; overflow: hidden auto; scrollbar-gutter: stable; list-style: none; }
.ab-share__row { display: flex; align-items: center; gap: 8px; min-height: var(--h-bar); padding: 3px 0 4px; border-top: 1px solid var(--line-soft); }
.ab-share__list > .ab-share__row:first-child { border-top-color: transparent; }
.ab-share__who { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; }
.ab-share__all { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ab-share__can { flex: none; color: var(--fg-muted); }
.ab-share__leave { margin-right: -8px; }
.ab-share__say { color: var(--fg-muted); text-wrap: pretty; }
/* On a line of its own. */
.ab-share__invite { display: flex; margin-top: 8px; }
.ab-share__at { display: block; color: var(--fg); overflow-wrap: anywhere; }
.ab-share__more, .ab-share__bad, .ab-share__note { font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); overflow-wrap: anywhere; }
.ab-share__bad { color: var(--ripe-error-fg); }
.ab-share__note { padding-top: 4px; }
</style>
