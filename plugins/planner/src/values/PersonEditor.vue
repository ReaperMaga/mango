<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { usePlanner } from '../context.ts'
import { isPersonName, valueOf, type Item, type Property, type Value } from '../model.ts'
import Icon from '../ui/Icon.vue'
import { peopleRows, personView } from '../ui/people.ts'
import PersonTag from '../ui/PersonTag.vue'
import { strings } from './strings.ts'

/**
 * Assigns people by typing: the planner server's people, whoever is looking first. Names assigned before that are
 * no longer among them stay listed, to be taken off. Several at once; Backspace takes the last one off.
 */
const props = defineProps<{
  collectionId: string
  property: Property
  items: readonly Item[]
  set: (next: Value | null | ((item: Item) => Value | null)) => void
}>()
const { store, mango } = usePlanner()
const { Search } = mango.ui.components

const people = computed(() => store.people(props.collectionId))
// Someone may have been given a token since it was last asked.
onMounted(() => store.refreshPeople(props.collectionId))

const query = ref('')
const active = ref(0)
const input = ref<{ focus(): void } | null>(null)
const list = ref<HTMLElement | null>(null)

const namesOf = (item: Item): readonly string[] => {
  const v = valueOf(item, props.property)
  return Array.isArray(v) ? v as readonly string[] : []
}
const counts = computed(() => {
  const out = new Map<string, number>()
  for (const i of props.items) for (const n of namesOf(i)) out.set(n, (out.get(n) ?? 0) + 1)
  return out
})
const has = (name: string) => props.items.length > 0 && counts.value.get(name) === props.items.length
const some = (name: string) => !has(name) && counts.value.has(name)

const local = computed(() => store.placeOf(props.collectionId) === 'local')
const known = computed(() => local.value ? Object.keys(props.property.people) : [])
const all = computed(() => peopleRows(people.value, [...known.value, ...counts.value.keys()]).map(id => personView(id, props.property, people.value)))
const rows = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  return all.value.filter(p => words.every(w => p.name.toLowerCase().includes(w))).map(p => p.id)
})
const createName = computed(() => {
  const name = query.value.trim()
  return local.value && isPersonName(name) && !all.value.some(p => p.name.toLowerCase() === name.toLowerCase()) ? name : ''
})
function addPerson() {
  const id = store.addLocalPerson(props.collectionId, props.property.id, createName.value)
  if (id) toggle(id)
}
const viewOf = (id: string) => all.value.find(p => p.id === id)!
const canClear = computed(() => counts.value.size > 0)
const note = computed(() => {
  if (rows.value.length || createName.value) return null
  if (local.value && !query.value) return strings.addPerson
  if (query.value.trim()) return strings.noPeople
  return people.value ? strings.noPeopleYet : strings.noPeopleHere
})

active.value = Math.max(0, all.value.findIndex(p => has(p.id)))
void nextTick(reveal)
watch(query, () => { active.value = 0 })
watch(() => rows.value.length, n => { active.value = Math.max(0, Math.min(active.value, n - 1)) })

const uid = `pl-people-${props.property.id}`
const rowId = (i: number) => `${uid}-${i}`
function reveal() {
  list.value?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' })
}
function move(by: number) {
  const n = rows.value.length
  if (n) active.value = (active.value + by + n) % n
  void nextTick(reveal)
}

function toggle(name: string | undefined) {
  if (!name || !props.items.length) return
  const remove = has(name)
  props.set((item) => {
    const now = namesOf(item)
    const next = remove ? now.filter(n => n !== name) : now.includes(name) ? now : [...now, name]
    return next.length ? [...next] : null
  })
  query.value = ''
  input.value?.focus()
}
function clear() {
  props.set(null)
  input.value?.focus()
}

function onKey(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'ArrowDown') move(1)
  else if (e.key === 'ArrowUp') move(-1)
  else if (e.key === 'Enter' && !rows.value.length && createName.value) addPerson()
  else if (e.key === 'Enter') toggle(rows.value[active.value])
  else if (e.key === 'Backspace' && !query.value && props.items.length === 1) {
    const last = namesOf(props.items[0]!).at(-1)
    if (!last) return
    props.set((item) => {
      const next = namesOf(item).filter(n => n !== last)
      return next.length ? next : null
    })
  } else return
  e.preventDefault()
}
</script>

<template>
  <div>
    <component
      :is="Search"
      ref="input"
      v-model="query"
      class="pop-search"
      data-autofocus
      role="combobox"
      aria-expanded="true"
      aria-autocomplete="list"
      :aria-controls="`${uid}-list`"
      :aria-activedescendant="rows[active] !== undefined ? rowId(active) : undefined"
      :label="strings.findPerson"
      @keydown="onKey"
    />
    <div :id="`${uid}-list`" ref="list" class="pl-pp__rows" role="listbox" :aria-label="property.name" aria-multiselectable="true">
      <div
        v-for="(name, i) in rows"
        :id="rowId(i)"
        :key="name"
        class="pl-panel__row"
        :class="{ 'is-active': i === active }"
        role="option"
        :aria-selected="has(name)"
        @pointermove="active = i"
        @click="toggle(name)"
      >
        <span class="pl-pp__who">
          <PersonTag :person="viewOf(name)" :you-word="strings.you" :former-word="strings.formerPerson" />
        </span>
        <Icon v-if="has(name)" name="check" class="pl-panel__check" />
        <Icon v-else-if="some(name)" name="minus" />
      </div>
      <button v-if="createName" type="button" class="pl-panel__row" @click="addPerson"><Icon name="plus" />{{ strings.create(createName) }}</button>
      <p v-if="note" class="pl-panel__note">{{ note }}</p>
    </div>
    <div v-if="canClear" class="pop-foot">
      <button type="button" class="pl-panel__row" @click="clear"><Icon name="x" />{{ strings.clear }}</button>
    </div>
  </div>
</template>

<style scoped>
.pl-pp__rows { max-height: 280px; overflow-y: auto; }
.pl-pp__rows > .pl-panel__row { cursor: pointer; }
.pl-pp__who { flex: 1; min-width: 0; display: flex; }
</style>
