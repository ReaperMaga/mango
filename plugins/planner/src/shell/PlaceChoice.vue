<script setup lang="ts">
import { computed } from 'vue'
import { usePlanner } from '../context.ts'
import { shell } from './strings.ts'

/** Where a new collection lives: this computer or the planner server. Shown only while a server is connected. */
const model = defineModel<string>({ required: true })
const { store, mango } = usePlanner()

const { Segmented } = mango.ui.components
const options = computed(() => store.places.value.map(p => ({
  value: p.id,
  label: p.label,
  icon: p.id === 'local' ? 'monitor' : p.status.online ? 'cloud' : 'cloud-off',
  title: p.status.online && !p.status.readonly ? undefined : p.status.message,
  // Read only: nothing new can go there.
  disabled: p.status.readonly && !p.status.state,
})))
</script>

<template>
  <component :is="Segmented" v-if="options.length > 1" v-model="model" :options="options" :label="shell.place" />
</template>
