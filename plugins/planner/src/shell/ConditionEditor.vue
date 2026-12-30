<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { usePlanner } from '../context.ts'
import {
  conditionValueKind, localDate, ME, operatorsFor, propertyOf, TITLE, type Collection, type Condition, type Operator,
} from '../model.ts'
import { strings } from '../strings.ts'
import Icon from '../ui/Icon.vue'
import OptionTag from '../ui/OptionTag.vue'
import { peopleRows, personView } from '../ui/people.ts'
import PersonTag from '../ui/PersonTag.vue'
import { operatorText, propertyName } from './filters.ts'
import PickList, { type PickRow } from './PickList.vue'
import { shell } from './strings.ts'

/** One filter: how it compares, and with what. */
const props = defineProps<{ collection: Collection; condition: Condition }>()
const emit = defineEmits<{ change: [change: Partial<Condition>, typing?: boolean]; remove: []; done: [] }>()
const { store, mango } = usePlanner()
const { Button, IconButton, Input } = mango.ui.components

const property = computed(() => propertyOf(props.collection, props.condition.propertyId))
const type = computed(() => property.value?.type ?? TITLE)
const operators = computed<PickRow[]>(() => operatorsFor(type.value).map(o => ({ id: o, label: operatorText(o, type.value), checked: o === props.condition.operator })))
const kind = computed(() => conditionValueKind(type.value, props.condition.operator))
const choosing = ref(false)
const field = ref<{ focus(): void; select(): void } | null>(null)

const value = computed(() => props.condition.value)
/** A number as it is typed: `-` and `1.` are on the way to one. */
const draft = ref(typeof props.condition.value === 'number' ? String(props.condition.value) : '')
const chosen = computed(() => (Array.isArray(value.value) ? (value.value as readonly string[]) : []))
const options = computed<PickRow[]>(() => (property.value?.options ?? []).map(o => ({ id: o.id, label: o.name, checked: chosen.value.includes(o.id) })))
const optionOf = (id: string) => property.value!.options.find(o => o.id === id)!
/** Me first: a view that shows "my" items shows each person theirs. Then the people, and any named that are not now. */
const people = computed(() => (kind.value === 'people' ? store.people(props.collection.id) : null))
const persons = computed<PickRow[]>(() => [
  ...(people.value?.me ? [{ id: ME, label: shell.me, checked: chosen.value.includes(ME) }] : []),
  ...peopleRows(people.value, [
    ...(store.placeOf(props.collection.id) === 'local' ? Object.keys(property.value?.people ?? {}) : []),
    ...chosen.value.filter(n => n !== ME),
  ])
    .map(id => ({ id, label: personView(id, property.value!, people.value).name, checked: chosen.value.includes(id) })),
])
const personOf = (id: string) => personView(id, property.value!, people.value)
const checks = computed<PickRow[]>(() => [
  { id: 'true', label: strings.checked, checked: value.value === true },
  { id: 'false', label: strings.unchecked, checked: value.value === false },
])

function setOperator(id: string) {
  const operator = id as Operator
  choosing.value = false
  const next = conditionValueKind(type.value, operator)
  if (next !== kind.value) draft.value = ''
  emit('change', next === kind.value ? { operator } : { operator, value: next === 'checkbox' ? true : null })
  void nextTick(() => field.value?.focus())
}
function toggle(id: string) {
  const now = chosen.value
  const next = now.includes(id) ? now.filter(i => i !== id) : [...now, id]
  emit('change', { value: next.length ? next : null })
}
function setText(text: string) {
  emit('change', { value: text === '' ? null : text }, true)
}
function setNumber(text: string) {
  draft.value = text
  const n = Number(text.trim().replace(',', '.'))
  emit('change', { value: text.trim() === '' || !Number.isFinite(n) ? null : n }, true)
}
function setDate(text: string) {
  emit('change', { value: text || null }, true)
}
onMounted(() => void nextTick(() => field.value?.select()))
</script>

<template>
  <div class="pl-cond">
    <div class="pl-cond__head">
      <span class="pl-cond__name">{{ propertyName(collection, condition.propertyId) }}</span>
      <button
        type="button"
        class="btn btn--ghost btn--sm pl-cond__op"
        :aria-label="`${shell.condition}: ${operatorText(condition.operator, type)}`"
        :aria-expanded="choosing"
        :data-autofocus="kind === 'none' ? '' : undefined"
        @click="choosing = !choosing"
      >
        <span>{{ operatorText(condition.operator, type) }}</span><Icon name="chevron-down" class="btn__chev" />
      </button>
      <component :is="IconButton" class="pl-cond__remove" :label="shell.removeFilter" @click="emit('remove')"><Icon name="trash-2" /></component>
    </div>

    <PickList v-if="choosing" :rows="operators" :label="shell.condition" :search="false" @pick="setOperator" />

    <template v-else-if="kind === 'options'">
      <p v-if="!options.length" class="pl-panel__note">{{ shell.noOptions }}</p>
      <PickList v-else :rows="options" :label="shell.value" :placeholder="shell.findOption" :search="options.length > 7" :max-height="260" multi @pick="toggle">
        <template #default="{ row }"><span class="pl-cond__option"><OptionTag row :option="optionOf(row.id)" /></span></template>
      </PickList>
    </template>

    <template v-else-if="kind === 'people'">
      <p v-if="!persons.length" class="pl-panel__note">{{ shell.noPeople }}</p>
      <PickList v-else :rows="persons" :label="shell.value" :placeholder="shell.findPerson" :search="persons.length > 7" :max-height="260" multi @pick="toggle">
        <template #default="{ row }">
          <span class="pl-cond__option">
            <span v-if="row.id === ME" class="pl-cond__me">{{ row.label }}</span>
            <PersonTag v-else :person="personOf(row.id)" :former-word="shell.formerPerson" />
          </span>
        </template>
      </PickList>
    </template>

    <PickList v-else-if="kind === 'checkbox'" :rows="checks" :label="shell.value" :search="false" @pick="id => emit('change', { value: id === 'true' })" />

    <div v-else-if="kind !== 'none'" class="pl-cond__field">
      <component
        :is="Input"
        v-if="kind === 'date'"
        ref="field"
        type="date"
        data-autofocus
        :model-value="typeof value === 'string' ? value.slice(0, 10) : ''"
        :aria-label="shell.value"
        @update:model-value="setDate"
        @keydown.enter.prevent="emit('done')"
      />
      <component
        :is="Input"
        v-else-if="kind === 'number'"
        ref="field"
        inputmode="decimal"
        data-autofocus
        :model-value="draft"
        :placeholder="type === 'number' ? shell.value : shell.days"
        :aria-label="type === 'number' ? shell.value : shell.days"
        @update:model-value="setNumber"
        @keydown.enter.prevent="emit('done')"
      />
      <component
        :is="Input"
        v-else
        ref="field"
        data-autofocus
        :model-value="value ?? ''"
        :placeholder="shell.value"
        :aria-label="shell.value"
        @update:model-value="setText"
        @keydown.enter.prevent="emit('done')"
      />
      <component :is="Button" v-if="kind === 'date'" @click="setDate(localDate(store.now.value))">{{ shell.today }}</component>
    </div>
  </div>
</template>

<style scoped>
.pl-cond { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; }
.pl-cond__head { display: flex; align-items: center; gap: 2px; min-width: 0; padding-left: 8px; }
.pl-cond__name { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-xs); font-weight: var(--strong); color: var(--fg-muted); }
.pl-cond__op { margin: 0; color: var(--fg); }
.pl-cond__op:focus-visible { outline-offset: -2px; }
.pl-cond__remove { margin-left: auto; }
.pl-cond__field { display: flex; align-items: center; gap: 8px; }
.pl-cond__option { flex: 1; min-width: 0; display: flex; }
.pl-cond__me { display: inline-flex; align-items: center; }
</style>
