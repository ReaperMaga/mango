<script setup lang="ts">
import { computed } from 'vue'
import { usePlanner } from '../context.ts'
import { calculate } from '../formula.ts'
import { AGGREGATES, isNumeric, propertyOf, type Collection, type Property } from '../model.ts'
import type { PropertyChange } from '../store.ts'
import { strings as shared } from '../strings.ts'
import { strings } from './strings.ts'

const props = defineProps<{ collection: Collection; property: Property; readonly: boolean }>()
const { store, mango } = usePlanner()
const { Input, Select, Field } = mango.ui.components
const option = (p: { id: string; name: string }) => ({ label: p.name || shared.untitled, value: p.id })
const databases = computed(() => store.collections.value.filter(c => store.placeOf(c.id) === store.placeOf(props.collection.id)).map(option))
const relations = computed(() => props.collection.properties.filter(p => p.type === 'relation').map(option))
const related = computed(() => {
  const p = propertyOf(props.collection, props.property.relation ?? '')
  if (p?.type !== 'relation') return null
  return store.collections.value.find(c => c.id === (p.target || props.collection.id) && store.placeOf(c.id) === store.placeOf(props.collection.id))
})
const fields = computed(() => (related.value?.properties ?? []).filter(p => p !== props.property && (isNumeric(p.type) || p.type === 'checkbox')).map(option))
const aggregates = computed(() => AGGREGATES.map(value => ({ value, label: strings.aggregates[value] })))
const invalid = computed(() => {
  const expr = props.property.formula
  return expr && calculate(expr, name => {
    const p = props.collection.properties.find(f => f.name.toLowerCase() === name.toLowerCase())
    return p && p.id !== props.property.id && (isNumeric(p.type) || p.type === 'checkbox') ? 1 : null
  }) === null
})
function update(change: PropertyChange) {
  store.updateProperty(props.collection.id, props.property.id, change, { defer: change.formula !== undefined })
}
</script>

<template>
  <template v-if="property.type === 'relation'">
    <component :is="Field" :label="strings.target" for="pl-relation">
      <component :is="Select" id="pl-relation" :model-value="property.target || collection.id" :options="databases"
        :disabled="readonly" @update:model-value="(id: string) => update({ target: id === collection.id ? '' : id })" />
    </component>
  </template>
  <template v-else-if="property.type === 'formula'">
    <component :is="Field" :label="shared.propertyTypes.formula" for="pl-formula">
      <component :is="Input" id="pl-formula" :model-value="property.formula" :readonly="readonly" maxlength="1024"
        :placeholder="strings.example" @update:model-value="(formula: string) => update({ formula })" />
    </component>
    <p class="pl-help">{{ strings.formulaHelp }}</p>
    <p v-if="invalid" class="pl-help is-error" role="status">{{ strings.checkFormula }}</p>
  </template>
  <template v-else-if="property.type === 'rollup'">
    <p v-if="!relations.length" class="pl-help">{{ strings.addRelation }}</p>
    <template v-else>
      <component :is="Field" :label="shared.propertyTypes.relation" for="pl-rollup">
        <component :is="Select" id="pl-rollup" :model-value="property.relation" :options="relations" :placeholder="strings.choose"
          :disabled="readonly" @update:model-value="(relation: string) => update({ relation, field: '' })" />
      </component>
      <component :is="Field" :label="strings.calculate" for="pl-aggregate">
        <component :is="Select" id="pl-aggregate" :model-value="property.aggregate" :options="aggregates"
          :disabled="readonly" @update:model-value="(aggregate: Property['aggregate']) => update({ aggregate })" />
      </component>
      <template v-if="property.aggregate !== 'count' && related">
        <component v-if="fields.length" :is="Field" :label="strings.propertyName" for="pl-field">
          <component :is="Select" id="pl-field" :model-value="property.field" :options="fields" :placeholder="strings.choose"
            :disabled="readonly" @update:model-value="(field: string) => update({ field })" />
        </component>
        <p v-else class="pl-help">{{ strings.addNumber }}</p>
      </template>
    </template>
  </template>
</template>

<style scoped>
.pl-help { margin: 0; color: var(--fg-muted); font-size: var(--text-sm); }
.pl-help.is-error { color: var(--ripe-error-fg); }
</style>
